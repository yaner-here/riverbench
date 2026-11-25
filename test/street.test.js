import {test,expect} from 'bun:test';
import {studyStreet,normalizeStreet} from '../app/data/street.js';
import {cards} from '../app/data/public/poker.js';
const config={street:'turn',board:'As Kd 7c 4h',oop:'AhAd AhKh:0.5 QsJs',ip:'AdKc 4s4d:0.2 QsTs',pot:20,stack:35,bet:15,samples:96};
test('valid distinct streets; preflop position adjustment and legal action names',()=>{
  const cfg={...config,street:'preflop',board:'',bet:2.5,position:'UTG'};
  const e=studyStreet(cfg), l=studyStreet({...cfg,position:'BTN'});
  expect(e.street).toBe('preflop');
  expect(e.nodes.map(x=>x.actionKeys[1])).toEqual(['raise','raise','call','call']);
  expect(e.nodes[0].frequency).toBeLessThan(l.nodes[0].frequency);
  expect(e.nodes[1].reach).toBeCloseTo(1);
  expect(e.nodes[3].reach).toBeCloseTo(e.nodes[1].frequency);
  expect(()=>normalizeStreet({...cfg,street:'flop'})).toThrow();
  expect(()=>normalizeStreet({...cfg,street:'turn',board:'As As Kd 4h'})).toThrow();
  expect(()=>normalizeStreet({...cfg,position:'invalid'})).toThrow();
  expect(()=>normalizeStreet({...cfg,street:'river'})).toThrow();
});
test('repeatable weighted legal turn samples, mutually exclusive nodes, conditional weights',()=>{
  const res=studyStreet(config);
  expect(res).toEqual(studyStreet(config));
  expect(res.provenance).toContain('非 GTO');
  expect(res.nashConv).toBeNull();
  expect(res.matchups).toBe(7);
  expect(res.nodes[0].reach).toBeCloseTo(1);
  expect(res.nodes[1].reach+res.nodes[2].reach).toBeCloseTo(1);
  expect(res.nodes[3].reach).toBeCloseTo(res.nodes[1].reach*res.nodes[1].frequency);
  for(const n of res.nodes)for(const h of n.hands){
    expect(new Set([...cards(config.board),...cards(h.combo)]).size).toBe(6);
    expect(h.ev.length).toBe(2);
    expect(h.equity>=0&&h.equity<=1&&h.p>=0&&h.p<=1).toBe(true);
    expect(h.samples).toBeLessThanOrEqual(96);
    expect(h.samples).toBeGreaterThanOrEqual(44);
  }
});
test('remove blocked combos; no legal opponent pairs must not emit a strategy',()=>{
  expect(studyStreet({...config,oop:'AsAc AhAd',ip:'QhQs'}).nodes[0].hands.map(h=>h.combo)).toEqual(['AhAd']);
  expect(()=>studyStreet({...config,oop:'AsAc',ip:'QhQs'})).toThrow();
  expect(()=>studyStreet({...config,oop:'AhAd',ip:'AhQh'})).toThrow();
});
test('blocked-card enumeration proxy samples correctly show certain loss and actual changing boards',()=>{
  const locked={...config,oop:'2h2d',ip:'As8s',board:'Ks Qs Js Ts',samples:128};
  const res=studyStreet(locked);
  expect(res.nodes[0].hands[0].equity).toBe(0);
  expect(res.nodes[1].hands[0].equity).toBeCloseTo(1);
  expect(res.nodes[0].hands[0].exact).toBe(true);
  expect(res.nodes[0].hands[0].samples).toBe(44);
  const reverse=studyStreet({...locked,oop:locked.ip,ip:locked.oop});
  expect(reverse.nodes[0].hands[0].equity).toBeCloseTo(1);
  const changed=studyStreet({...locked,board:'Kh Qh Jh Th'});
  expect(changed.nodes[0].hands[0].equity).toBeGreaterThan(0);
});
test('all 169 preflop classes populated by local computation under the explicit cap',()=>{
  const res=studyStreet({street:'preflop',samples:16});
  expect(res.nodes[0].hands.length).toBe(1326);
  expect(new Set(res.nodes[0].hands.map(h=>h.hand)).size).toBe(169);
  expect(res.matchups).toBe(1624350);
  expect(()=>studyStreet({street:'preflop',samples:129})).toThrow();
});
