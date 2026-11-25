import {expect,test} from 'bun:test';
import {classicTableState} from '../app/actions/study/public/study-table.js';
import {studyStreet} from '../app/data/street.js';
import {solve} from '../app/data/solver.js';

const board=['As','Kd','7c','4h','2s'];
const cfg={board:board.join(' '),pot:20,stack:35,bet:15,iterations:20,oop:'99,AA',ip:'QQ,JJ'};
test('classic river table projects equal-local-stack decision amounts using actual solver node identifiers',()=>{
  const result=solve(cfg);
  const forNode=id=>classicTableState({street:'river',cfg:result.cfg,id:result.nodes.find(n=>n.id===id).id,board});
  expect(forNode('oop')).toMatchObject({
    board,openingPot:20,currentPot:20,effective:35,call:null,potOdds:null,
    seats:[{label:'OOP',active:true,committed:0,remaining:35},{label:'IP',active:false,committed:0,remaining:35}],
  });
  expect(forNode('ipAfterCheck')).toMatchObject({actor:'ip',currentPot:20,potOdds:null});
  expect(forNode('ipFacingBet')).toMatchObject({
    openingPot:20,currentPot:35,call:15,potOdds:0.3,
    seats:[{label:'OOP',active:false,committed:15,remaining:20},{label:'IP',active:true,committed:0,remaining:35}],
  });
  expect(forNode('oopFacingBet')).toMatchObject({
    openingPot:20,currentPot:35,call:15,potOdds:0.3,
    seats:[{label:'OOP',active:true,committed:0,remaining:35},{label:'IP',active:false,committed:15,remaining:20}],
  });
});
test('flop/turn show only revealed cards and commitments, not inferred individual stacks',()=>{
  for(const street of ['flop','turn']){
    const count=street==='flop'?3:4;
    const result=studyStreet({...cfg,street,board:board.slice(0,count).join(' '),samples:16});
    const id=result.nodes.find(n=>n.id==='ipFacingBet').id;
    const got=classicTableState({cfg:result.cfg,street,id,board});
    expect(got.board).toEqual(board.slice(0,count));
    expect(got.seats.map(x=>[x.committed,x.remaining])).toEqual([[15,null],[0,null]]);
  }
});
test('blind assignment, terminated lines and incomplete nodes never invent amounts or reveal future cards',()=>{
  const preflop=classicTableState({street:'preflop',cfg:{...cfg,pot:1.5,position:'BTN',bet:2.5},id:'ipFacingBet',board});
  expect(preflop).toMatchObject({board:[],openingPot:1.5,currentPot:null,call:null,potOdds:null,seats:[
    {label:'BTN',active:false,committed:null,remaining:null},{label:'另一方',active:true,committed:null,remaining:null},
  ]});
  expect(classicTableState({street:'turn',cfg,id:'ipFacingBet',board:board.slice(0,3),terminal:true})).toMatchObject({
    board:[],openingPot:20,currentPot:null,potOdds:null,actor:null,terminal:true,
  });
  expect(classicTableState({street:'river',cfg:{...cfg,bet:36},id:'ipFacingBet',board})).toMatchObject({currentPot:null,call:null,potOdds:null});
  expect(classicTableState({street:'flop',cfg,id:'toString',board})).toMatchObject({currentPot:null,call:null,potOdds:null});
});
test('classic modern and legacy routes offer a separate table and retain combo and equity tabs',async()=>{
  const read=p=>Bun.file(new URL(p,import.meta.url)).text();
  for(const file of ['../app/actions/study/page.tsx']){
    const html=await read(file);
    expect(html).toMatch(/id="detailTabs"[^>]*>[\s\S]*?<button data-detail="overview">概览<\/button>[\s\S]*?<button data-detail="felt">牌桌<\/button>[\s\S]*?<button data-detail="equity">权益<\/button>[\s\S]*?<button data-detail="table">组合表<\/button>/);
  }
  expect(await read('../app/actions/public/workbench.js')).toMatch(/if\(study.detail==='felt'\)return \[showStudyTable\(n\)\];/);
});
