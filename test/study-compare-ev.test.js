import {expect,test} from 'bun:test';
import {compareClassicComboEV,formatClassicDelta} from '../app/actions/study/public/compare-ev.ts';
test('action delta uses the two exact values, not probability, equity or reached weight',()=>{
  expect(compareClassicComboEV({p:.9,equity:.75,reach:0.001,ev:[-2,1.25]})).toEqual({left:-2,right:1.25,delta:3.25});
  expect(compareClassicComboEV({ev:[0,-1.5678]})).toEqual({left:0,right:-1.5678,delta:-1.5678});
  expect(formatClassicDelta(3.25)).toBe('+3.250 BB');
  expect(formatClassicDelta(-1.5678)).toBe('−1.568 BB');
  expect(formatClassicDelta(-.00001)).toBe('0.000 BB');
});
test('an unknown action value is not zero or a valid delta',()=>{
  expect(compareClassicComboEV({ev:[null,0]})).toEqual({left:null,right:0,delta:null});
  expect(compareClassicComboEV({ev:[2,NaN]})).toEqual({left:2,right:null,delta:null});
  expect(compareClassicComboEV({ev:[-Number.MAX_VALUE,Number.MAX_VALUE]}).delta).toBeNull();
  expect(formatClassicDelta(null)).toBe('—');
});
