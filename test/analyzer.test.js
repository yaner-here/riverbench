import {describe,expect,test} from 'bun:test';
import {analyzeHistory,analyzerSample} from '../app/data/analyzer.js';
import {solveTurn} from '../app/data/solver-turn.js';

const base=analyzerSample;
const analyze=(text=base.text,opts={})=>analyzeHistory({...base,text,iterations:800,...opts});
const first=(text,opts)=>analyze(text,opts).hands[0].analysis;
describe('imported hand reconstruction and grading',()=>{
  test('canonical PokerStars sample, 6 BB pot before river, 97 BB remaining, Hero on button',()=>{
    const res=analyze();
    expect(res.summary).toMatchObject({handCount:1,graded:1,unsupported:0});
    expect(res.hands[0].recordedAt).toEqual({date:'2025/02/08',time:'19:01:00',zone:'ET'});
    expect(res.hands[0].analysis).toMatchObject({position:'IP',potType:'SRP',pot:6,stack:97,bet:3,betSource:'recorded',resultBB:6,finalPotBB:12,status:'graded'});
    expect(res.hands[0].analysis.decisions[0]).toMatchObject({node:'ipFacingBet',action:'call'});
    expect(res.hands[0].analysis.streetActions).toEqual({preflop:['raise'],flop:['check'],turn:['check'],river:['call']});
  });
  test('a fully matchable bad call agrees with hand-calculated fold/call EV: -3 vs -6 BB',()=>{
    const text=base.text.replaceAll('As Kd','Qs Js').replace('Hero collected $12','Villain collected $12').replace('showed [Qs Js] and won ($12)','showed [Qs Js] and lost').replace('showed [Ah Qc] and lost','showed [Ah Qc] and won ($12)');
    const a=first(text,{oop:'AhQc',ip:'QsJs'});
    expect(a).toMatchObject({status:'graded',loss:3,resultBB:-6});
    expect(a.decisions[0]).toMatchObject({node:'ipFacingBet',action:'call',ev:-6,bestEv:-3,loss:3});
  });
  test('ante excluded from paid-to; record dead money and fold refunds before summary',()=>{
    const text=base.text
      .replace('2-max','3-max').replace('Seat 2: Villain ($100 in chips)','Seat 2: Other ($100 in chips)\nSeat 3: Villain ($100 in chips)')
      .replace('Hero: posts small blind $0.50','Other: posts the ante $0.25\nOther: posts small blind $0.50').replace('Hero: raises $2 to $3','Hero: raises $2 to $3\nOther: folds')
      .replace(/Hero: calls \$3[\s\S]*Hero collected \$12 from pot/,'Hero: folds\nUncalled bet ($3) returned to Villain\nVillain collected $6.75 from pot')
      .replace('Total pot $12','Total pot $6.75');
    const a=first(text);
    expect(a).toMatchObject({status:'graded',pot:6.75,stack:97,finalPotBB:6.75,resultBB:-3,bet:3});
    expect(a.decisions[0]).toMatchObject({node:'ipFacingBet',action:'fold'});
    expect(first(text.replace('returned to Villain','returned to Hero')).status).toBe('unsupported');
  });
  test('check-check sizing is explicitly illustrative or configured, never observed',()=>{
    const text=base.text.replace('Villain: bets $3\nHero: calls $3','Villain: checks\nHero: checks')
      .replaceAll('$12','$6');
    expect(first(text)).toMatchObject({status:'graded',observedBet:null,betSource:'configured',bet:3});
    expect(first(text,{bet:null})).toMatchObject({status:'graded',observedBet:null,betSource:'illustrative',bet:4.5});
  });
  test('reject missing range, malformed earlier street order, no-close earlier street, river raise and broken summary',()=>{
    expect(first(undefined,{ip:'77'}).reason).toContain('英雄底牌');
    const badOrder=base.text.replace('Villain: checks\nHero: checks','Hero: checks\nVillain: checks');
    const omitted=base.text.replace('Villain: checks\nHero: checks','Villain: checks');
    const raised=base.text.replace('Hero: calls $3','Hero: raises $3 to $6\nVillain: calls $3').replaceAll('$12','$18');
    const badLedger=base.text.replace('Total pot $12','Total pot $13');
    for(const h of [badOrder,omitted,raised,badLedger]){
      const a=first(h);expect(a.status).toBe('unsupported');expect(a.reason).toBeTruthy();expect(a.decisions).toBeUndefined();
    }
  });
  test('ongoing mixed input preserves matched result and rejects an unsupported tournament',()=>{
    const tournament=base.text.replace('#876543210: Hold\'em','#876543211: Tournament #42, Hold\'em');
    const out=analyze(base.text+'\n'+tournament);
    expect(out.summary).toMatchObject({graded:1,unsupported:1});
    expect(out.hands.map(h=>h.analysis.status)).toEqual(['graded','unsupported']);
  });
});

describe('joint turn–river imported replay',()=>{
  const opts={model:'turn-river',oop:'AhQc',ip:'AsKd',iterations:80};
  test('matches live turn pot/stack and scores both streets without peeking at river',()=>{
    const original=first(base.text,opts);
    const riverChanged=first(base.text.replaceAll('Ac','Ad'),opts);
    expect(original).toMatchObject({status:'graded',model:'turn-river',turnPot:6,turnStack:97,bet:3,betSource:'configured',turnBetSource:'illustrative'});
    expect(original.decisions.map(x=>[x.street,x.action])).toEqual([['turn','check'],['river','call']]);
    expect(riverChanged.status).toBe('graded');
    expect(riverChanged.decisions[0]).toEqual(original.decisions[0]);
    expect(riverChanged.decisions[1].node).not.toBe(original.decisions[1].node);
  });
  test('visible demo uses full local tree EV and frequency, not a river-only recalculation',()=>{
    const sample=base.joint;
    const a=first(base.text,{...sample,model:'turn-river',iterations:80});
    expect(a.status).toBe('graded');
    const result=solveTurn({board:'7c 4h 2s Jd',pot:6,stack:97,oop:sample.oop,ip:sample.ip,
      turnBets:[sample.turnBet],riverBets:[sample.bet],iterations:80});
    expect(result.riverCandidates).toBe(48);
    expect(a.nashConv).toBe(result.nashConv);
    for(const d of a.decisions){
      const node=result.nodes.find(n=>n.id===d.node), row=node.hands.find(h=>h.combo==='AsKd');
      const k=node.actions.findIndex(x=>x.key===d.action);
      expect(d.ev).toBe(row.ev[k]);
      expect(d.frequency).toBe(row.frequencies[k]);
      expect(d.bestEv).toBe(Math.max(...row.ev));
    }
  });
  test('feeds prior turn actions and new pot/stack through the exact river branch',()=>{
    const text=base.text.replace('[Jd]\nVillain: checks\nHero: checks','[Jd]\nVillain: bets $3\nHero: calls $3').replaceAll('$12','$18');
    const scored=first(text,opts);
    expect(scored).toMatchObject({status:'graded',turnPot:6,turnStack:97,pot:12,stack:94});
    expect(scored.decisions.map(x=>[x.street,x.action])).toEqual([['turn','call'],['river','call']]);
    expect(scored.decisions[1].node).not.toBe(first(base.text,opts).decisions[1].node);
  });
  test('refuses size mismatches, low work budget, absent turn range and raises without river fallback',()=>{
    const invalid=[
      [base.text,{bet:4},'河牌实录动作或尺寸'],
      [base.text,{ip:'7s7d'},'英雄底牌'],
      [base.text,{oop:'AA KK QQ JJ TT',ip:'AKo AQo AJo ATo KQo',iterations:10_000},'工作量'],
      [base.text.replace('Hero: calls $3','Hero: raises $3 to $6\nVillain: calls $3').replaceAll('$12','$18'),{},'不支持加注'],
      [base.text.replace('Hero ($100 in chips)','Hero ($99 in chips)'),{},'剩余筹码相同'],
    ];
    for(const [text,params,reason] of invalid){
      const a=first(text,{...opts,...params});
      expect(a.status).toBe('unsupported');
      expect(a.reason).toContain(reason);
      expect(a.decisions).toBeUndefined();
      expect(a.loss).toBeUndefined();
    }
  });
});
