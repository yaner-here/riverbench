import {expect,test} from 'bun:test';
import {localReportRows} from '../app/client/study/tree-study';

const snapshots=[
  {street:'flop',board:'As Kd 7c',pot:10,bet:2,locked:true,nodes:[{id:'r',frequency:0}]},
  {street:'flop',board:'As Qd 4c',pot:11,bet:4,nashConv:0,nodes:[{id:'r',frequency:1},{id:'other',frequency:.7}]},
  {street:'flop',board:'As Kd 7c',pot:10,bet:4,nodes:[{id:'r',frequency:.5}]},
  {street:'turn',board:'As Kd 7c 5d',pot:10,bet:6,nodes:[{id:'r',frequency:.2}]},
  {street:'flop',board:'As 2d 7h',pot:10,bet:6,nodes:[{id:'other',frequency:.9}]},
  {street:'flop',board:'As 8d 2h',pot:10,bet:6,nodes:[{id:'r',frequency:null}]},
];
test('local Report filters and equal-weight mean share the exact scoped result',()=>{
  const all=localReportRows(snapshots,'flop','r');
  expect(all.count).toBe(3);
  expect(all.sizes).toEqual([2,4]);
  expect(all.rows.map(r=>r.frequency)).toEqual([.5,1,0]);
  expect(all.mean).toBe(.5);
  const filtered=localReportRows(snapshots,'flop','r',{board:'  AS   kd ',bet:2});
  expect(filtered.count).toBe(3);
  expect(filtered.sizes).toEqual([2,4]);
  expect(filtered.rows).toEqual([{board:'As Kd 7c',pot:10,bet:2,locked:true,nashConv:null,frequency:0}]);
  expect(filtered.mean).toBe(0);
  expect(localReportRows(snapshots,'flop','r',{board:'2h'}).mean).toBeNull();
  expect(localReportRows(snapshots,'river','r')).toEqual({count:0,sizes:[],rows:[],mean:null});
  expect(localReportRows(snapshots,'flop','other').rows.map(r=>r.frequency)).toEqual([.9,.7]);
});
