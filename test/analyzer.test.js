import {describe,expect,test} from 'bun:test';
import {analyzeHistory,analyzerSample} from '../src/analyzer.js';

const base=analyzerSample;
const analyze=(text=base.text,opts={})=>analyzeHistory({...base,text,iterations:800,...opts});
const first=(text,opts)=>analyze(text,opts).hands[0].analysis;
describe('imported hand reconstruction and grading',()=>{
  test('canonical PokerStars sample, 6 BB pot before river, 97 BB remaining, Hero on button',()=>{
    const res=analyze();
    expect(res.summary).toMatchObject({handCount:1,graded:1,unsupported:0});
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
