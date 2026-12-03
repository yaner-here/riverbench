import {test,expect} from 'bun:test';
import {cards,score,grid,parseRange,equity,showdownEquity,icm} from '../../../app/data/public/poker.js';
test('169 classes and 1326 combos; remove blockers, override and remove weights',()=>{
  expect(new Set(grid).size).toBe(169);
  expect(parseRange('*').length).toBe(1326);
  expect(parseRange('77+').length).toBe(48);
  expect(parseRange('AQs+').length).toBe(8);
  expect(parseRange('KTs+').length).toBe(12);
  expect(parseRange('AQo+').length).toBe(24);
  const weightedOffsuit=parseRange('J9o+:0.5');
  expect(weightedOffsuit).toHaveLength(24);
  expect(weightedOffsuit.every(x=>x.w===0.5)).toBe(true);
  expect(parseRange('AKs AKo',cards('As')).length).toBe(12);
  const overriddenPairs=parseRange('QQ QQ:0.5 QsQc:0');
  expect(overriddenPairs).toHaveLength(5);
  expect(overriddenPairs.every(x=>x.w===0.5)).toBe(true);
  expect(()=>parseRange('foo')).toThrow();
  expect(()=>parseRange('QAs+')).toThrow();
  expect(()=>parseRange('AAs+')).toThrow();
  expect(()=>parseRange('AKs:1.01')).toThrow();
});
test('score orders every category and wheel below six-high',()=>{
  const hands=[
    'As Jd 9d 7s 2h','As Ah 9d 7s 2h','As Ah 9d 9s 2h','As Ah Ad 7s 2h','As 2s 3h 4c 5s','2s 4s 6s 8s Ts',
    'As Ad Ah 2d 2s','2h 2s 2d 2c As','2s 3s 4s 5s 6s',
  ].map(x=>score(cards(x)));
  expect([...hands].sort((a,b)=>a-b)).toEqual(hands);
  expect(score(cards('2h 3h 4d 5d 6s'))).toBeGreaterThan(score(cards('Ah 2h 3d 4d 5s')));
});
test('four of a kind only compares one kicker; full house with two trips',()=>{
  expect(equity({hero:'2s 3s',villain:'4s 5s',board:'Ks Kh Kd Kc As'})).toEqual({wins:0,ties:1,losses:0,total:1,exact:true,equity:0.5});
  expect(score(cards('3h 3d 3s 9h 9d 9c As'))).toBe(score(cards('9h 9d 9c 3h 3d')));
});
test('equity enumerates every legal runout and reversed equity adds to one',()=>{
  const input={hero:'As Kc',villain:'Qh Qd',board:'Ts 7s 2h'};
  const out=equity(input);
  const rev=equity({...input,hero:input.villain,villain:input.hero});
  expect(out.total).toBe(990);
  expect(out.wins).toBe(rev.losses);
  expect(out.equity+rev.equity).toBeCloseTo(1);
  expect(()=>equity({...input,hero:'Ts Qc'})).toThrow();
});
test('shuffle produces repeatable sampled result before flop',()=>{
  const input={hero:'As Kc',villain:'Qh Qd',samples:200,seed:467};
  const result=equity(input);
  expect(result).toMatchObject({exact:false,total:200});
  expect(equity(input)).toEqual(result);
});
test('multiway showdown divides a shared board exactly and samples unknown cards without collisions',()=>{
  const input={hero:'2s 3s',opponents:['4s 5s','6d 7d'],board:'As Ks Qs Js Ts'};
  expect(showdownEquity(input)).toEqual({wins:0,ties:1,losses:0,total:1,exact:true,equity:1/3});
  const sampled=showdownEquity({...input,opponents:['4s 5s',null],samples:200});
  expect(sampled).toMatchObject({wins:0,ties:200,losses:0,total:200,exact:false});
  expect(sampled.equity).toBeCloseTo(1/3,10);
});
test('ICM award conservation, ties and safe scaling',()=>{
  const out=icm({stacks:[20,10],payouts:[100,0]});
  expect(out[0]).toBeCloseTo(100*2/3,9);
  expect(out[1]).toBeCloseTo(100/3,9);
  expect(icm({stacks:[1e308,1e308],payouts:[100,0]})).toEqual([50,50]);
  expect(icm({stacks:[40,30,20,10],payouts:[80,40,15]}).reduce((a,b)=>a+b)).toBeCloseTo(135,9);
  expect(()=>icm({stacks:[40,0],payouts:[80]})).toThrow();
});
