import {expect,test} from 'bun:test';
import {parseHistory} from '../src/history.js';
import {createAnalysisUploads} from '../app/client/analyze/analysis-uploads.ts';

const fixture=i=>`PokerStars Hand #${i}: Holdem No Limit (1/2)
*** HOLE CARDS ***
Dealt to PrivatePlayer [As Qh]
*** SUMMARY ***
`;
function storage(){
  let saved='[]';
  const connect=()=>createAnalysisUploads({read:()=>JSON.parse(saved),write:rows=>{saved=JSON.stringify(rows);},now:()=>'2026-11-24T01:00:00.000Z'});
  return {connect,raw:()=>saved};
}

test('current import can be opened despite a newer invalid attempt; replacement and reload cannot open older hands',()=>{
  const {connect,raw}=storage();
  const uploads=connect();
  const data=parseHistory(fixture(981223)+fixture(981223));
  const first=uploads.record(data,'仅解析');
  expect(uploads.list()).toEqual([{row:first,state:'current'}]);
  expect(first).toMatchObject({count:1,duplicates:1});
  uploads.record(parseHistory('unrelated private input'),'仅解析');
  expect(uploads.list().map(x=>x.state)).toEqual(['empty','current']);
  // Same timestamps and identical persisted fields must not qualify old rows.
  uploads.record(parseHistory(fixture(981224)+fixture(981224)),'仅解析');
  expect(uploads.list().map(x=>x.state)).toEqual(['current','empty','unavailable']);
  expect(connect().list().map(x=>x.state)).toEqual(['unavailable','empty','unavailable']);
  expect(JSON.parse(raw()).map(Object.keys)).toEqual(Array(3).fill(['at','mode','count','graded','duplicates','warnings']));
  expect(raw()).not.toMatch(/PrivatePlayer|private input|981223|981224|As|Qh/);
});

test('ledger cap retains the active import even after many empty attempts',()=>{
  const {connect}=storage(), uploads=connect();
  const active=uploads.record(parseHistory(fixture(12)),'仅解析');
  const invalid=parseHistory('');
  for(let i=0;i<110;i++)uploads.record(invalid,'仅解析');
  expect(uploads.list()).toHaveLength(100);
  expect(uploads.list().at(-1)).toEqual({row:active,state:'current'});
});
