import {expect,test} from 'bun:test';
import {analysisGroupHands,analysisHandsCsv,matchAnalysisHands,renderAnalysisCsvExport} from '../app/actions/analyze/public/analysis-stats.js';

test('export serializes all exact matches in order, with derived metrics only and missing values distinct from zero',()=>{
  const wanted=Array.from({length:1001},(_,i)=>({
    id:'source-player-id-'+i,hero:'Alice',hole:['As','Kh'],board:['Qc'],actions:[{player:'Bob',amount:32}],
    analysis:{status:i===1000?'unsupported':'graded',position:'IP',potType:'SRP',streetActions:{river:['call']},
      finalPotBB:12.75,resultBB:i===0?0:-3.125,loss:i===0?0:42,model:i===0?'turn-river':undefined,
      reason:'=HYPERLINK("untrusted")',decisions:[{player:'Bob'}]},
  }));
  const all=[...wanted,
    {analysis:{status:'graded',position:'OOP',potType:'SRP',streetActions:{river:['call']}}},
    {analysis:{status:'graded',position:'IP',potType:'3-bet pot',streetActions:{river:['call']}}},
    {analysis:{status:'graded',position:'IP',potType:'SRP',streetActions:{river:['fold']}}},
  ];
  const matched=matchAnalysisHands(all,{analysisAction:'call'},()=>[]);
  const group=analysisGroupHands(matched,JSON.stringify(['IP','SRP']));
  const csv=analysisHandsCsv(group);
  const lines=csv.trimEnd().split('\r\n');
  expect(lines).toHaveLength(1002);
  expect(lines[0]).toBe('row,status,position,pot_type,final_pot_bb,verified_net_bb,model_loss_bb,model_scope');
  expect(lines[1]).toBe('1,graded,IP,SRP,12.75,0,0,turn-river-cfr');
  expect(lines[2]).toBe('2,graded,IP,SRP,12.75,-3.125,42,river-cfr');
  expect(lines.at(-1)).toBe('1001,unsupported,IP,SRP,12.75,-3.125,,');
  expect(csv).not.toMatch(/source-player|Alice|Bob|As|Kh|Qc|HYPERLINK/);
  expect(analysisHandsCsv([{analysis:{position:'=unsafe',potType:'+unsafe',resultBB:'42',loss:99}}]).trimEnd().split('\r\n').at(-1)).toBe('1,ungraded,,,,,,');
  expect(analysisHandsCsv([]).trimEnd().split('\r\n')).toHaveLength(1);
});

test('export button disables empty results and downloads exactly one local blob for filtered rows',async()=>{
  let click=0,append=0,remove=0,blob,link,revoke;
  const docs=Object.getOwnPropertyDescriptor(globalThis,'document');
  const create=URL.createObjectURL,release=URL.revokeObjectURL,timer=globalThis.setTimeout;
  Object.defineProperty(globalThis,'document',{configurable:true,value:{
    body:{append(a){append++;link=a;}},
    createElement:tag=>({tag,click(){click++;},remove(){remove++;}}),
  }});
  try{
    URL.createObjectURL=b=>{blob=b;return 'blob:local-only';};
    URL.revokeObjectURL=u=>{revoke=u;};
    globalThis.setTimeout=fn=>fn();
    const empty=renderAnalysisCsvExport([]);
    expect(empty.disabled).toBeTrue();empty.onclick();
    expect(append).toBe(0);
    const button=renderAnalysisCsvExport([{analysis:{status:'ungraded',resultBB:-5}}]);
    expect(button.disabled).toBeFalse();button.onclick();
    expect([append,click,remove]).toEqual([1,1,1]);
    expect(link).toMatchObject({tag:'a',download:'river-workbench-analyze-metrics.csv',href:'blob:local-only'});
    expect(blob.type).toBe('text/csv;charset=utf-8');
    expect(revoke).toBe('blob:local-only');
  }finally{
    globalThis.setTimeout=timer;URL.createObjectURL=create;URL.revokeObjectURL=release;
    if(docs)Object.defineProperty(globalThis,'document',docs);else delete globalThis.document;
  }
  expect(await blob.text()).toContain('1,ungraded,,,,-5,,');
});
