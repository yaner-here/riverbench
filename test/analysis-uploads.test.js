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

test('opening Hands must refer to the active batch, not another row with identical metadata',()=>{
  const {connect}=storage(), uploads=connect();
  const first=uploads.record(parseHistory(fixture(22)),'仅解析');
  expect(uploads.canOpen(first)).toBe(true);
  uploads.record(parseHistory('invalid'),'仅解析');
  expect(uploads.canOpen(first)).toBe(true);
  const second=uploads.record(parseHistory(fixture(23)),'仅解析');
  expect(first).toEqual(second);
  expect(uploads.canOpen(first)).toBe(false);
  expect(uploads.canOpen(second)).toBe(true);
  expect(uploads.canOpen({...second})).toBe(false);
  expect(connect().canOpen(second)).toBe(false);
});

test('ledger cap retains the active import even after many empty attempts',()=>{
  const {connect}=storage(), uploads=connect();
  const active=uploads.record(parseHistory(fixture(12)),'仅解析');
  const invalid=parseHistory('');
  for(let i=0;i<110;i++)uploads.record(invalid,'仅解析');
  expect(uploads.list()).toHaveLength(100);
  expect(uploads.list().at(-1)).toEqual({row:active,state:'current'});
});

test('import drawer handles Escape and closing, drops a file without parsing, and declines stale reads',async()=>{
  const dialog=Object.assign(new EventTarget(),{
    open:false,showModal(){this.open=true;},close(){this.open=false;},
  });
  let focus=0;
  const trigger={isConnected:true,focus(){focus++;}}, closeButton={}, file={value:''};
  const input=Object.assign(new EventTarget(),{value:''});
  const drop={setAttribute(){},removeAttribute(){}};
  const messages=[];
  const {mountAnalysisImport}=await import('../app/client/analyze/analysis-uploads.ts');
  const ui=mountAnalysisImport({dialog,trigger,closeButton,file,input,drop,notice:(...x)=>messages.push(x)});
  trigger.onclick();
  expect(dialog.open).toBe(true);
  const event=new Event('cancel',{cancelable:true});
  dialog.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(dialog.open).toBe(false);
  expect(focus).toBe(1);
  let triggerFromList=0;
  ui.open({isConnected:true,focus(){triggerFromList++;}});
  let resolve;
  const delay=new Promise(r=>{resolve=r;});
  const dropEvent=files=>({preventDefault(){},dataTransfer:{files,getData:()=>''}});
  drop.ondrop(dropEvent([{size:10,text:()=>delay}]));
  input.value='pasted after selecting a file';
  input.dispatchEvent(new Event('input'));
  resolve('late file');
  await delay;
  expect(input.value).toBe('pasted after selecting a file');
  drop.ondrop(dropEvent([{size:1_000_001,text:()=>{throw Error('must not read');}}]));
  expect(messages.at(-1)).toEqual(['文件太大，请拆成不超过 1 MB 的文本。',true]);
  drop.ondrop(dropEvent([{size:10,text:async()=>fixture(1213)}]));
  await Promise.resolve();
  expect(input.value).toContain('PokerStars Hand #1213');
  expect(messages.at(-1)).toEqual(['文本已载入，尚未求解。']);
  expect(dialog.open).toBe(true);
  closeButton.onclick();
  expect(dialog.open).toBe(false);
  expect(triggerFromList).toBe(1);
  ui.open();
  let resolveAfterClose;
  drop.ondrop(dropEvent([{size:10,text:()=>new Promise(r=>{resolveAfterClose=r;})}]));
  ui.close({restoreFocus:false});
  ui.open();
  resolveAfterClose('closed file');
  await Promise.resolve();
  expect(input.value).toContain('PokerStars Hand #1213');
  expect(focus).toBe(1);
});

test('standalone template exposes a single closed and labeled import form',async()=>{
  // The standalone shell must remain compatible with the same Analyze controller.
  const legacy=await Bun.file(new URL('../public/index.html',import.meta.url)).text();
  expect(legacy).toMatch(/id="showImport" aria-haspopup="dialog" aria-controls="analysisImportDrawer"/);
  expect(legacy).toMatch(/<dialog id="analysisImportDrawer" aria-labelledby="analysisImportTitle"[^>]*>/);
  expect(legacy).not.toMatch(/<dialog[^>]*\sopen[\s=>]/);
  expect(legacy.match(/id="importForm"/g)).toHaveLength(1);
  expect(legacy).toMatch(/id="analysisImportNote"[^>]*role="status"/);
});

test('blank and oversized paste never becomes an import batch; meaningful invalid text can be diagnosed',async()=>{
  const {analysisImportInput}=await import('../app/client/analyze/analysis-uploads.ts');
  for(const input of ['', ' \r\n\t'])expect(analysisImportInput(input)).toEqual({error:'请选择文件或粘贴牌谱。'});
  expect(analysisImportInput(fixture(123))).toEqual({text:fixture(123)});
  expect(analysisImportInput('not a hand history')).toEqual({text:'not a hand history'});
  expect(analysisImportInput('A'.repeat(1_000_000)).text).toHaveLength(1_000_000);
  expect(analysisImportInput('A'.repeat(1_000_001))).toEqual({error:'文本太大，请拆成不超过 1 MB 的文本。'});
});

test('narrow import feedback remains visible in its scrollable drawer without enlarging desktop controls',async()=>{
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  expect(css).toMatch(/@media\(max-width:600px\)\s*\{\s*\.analysis-import-drawer\{[^}]*height:100dvh[^}]*\}[\s\S]*?#analysisImportNote:not\(:empty\)\{[^}]*position:sticky;bottom:0[^}]*overflow-wrap:anywhere/);
  expect(css).toMatch(/analysis-import-header button\{min-width:44px;min-height:44px\}/);
  const legacy=await Bun.file(new URL('../public/index.html',import.meta.url)).text();
  const ui=await Bun.file(new URL('../app/ui/analyze.tsx',import.meta.url)).text();
  for (const doc of [legacy,ui]) expect(doc).toMatch(/id="analysisImportDrawer"[\s\S]*?<p id="analysisImportNote"[^>]*role="status"[\s\S]*?<\/dialog>/);
});

test('replacement files prevent parsing older text until a new source is ready',async()=>{
  const dialog=Object.assign(new EventTarget(),{
    open:false,showModal(){this.open=true;},close(){this.open=false;},
  });
  const trigger={isConnected:true,focus(){}}, closeButton={};
  const attrs=new Map();
  const file={value:'',files:null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k)};
  const input=Object.assign(new EventTarget(),{value:fixture(111)});
  const drop={setAttribute(){},removeAttribute(){}};
  const notices=[];
  const {mountAnalysisImport}=await import('../app/client/analyze/analysis-uploads.ts');
  const ui=mountAnalysisImport({dialog,trigger,closeButton,file,input,drop,notice:(...a)=>notices.push(a)});
  ui.open();
  let resolve;
  file.files=[{size:10,text:()=>new Promise(r=>{resolve=r;})}];file.onchange();
  expect(attrs.get('aria-busy')).toBe('true');
  expect(ui.currentInput().error).toContain('正在读取');
  expect(input.value).toBe(fixture(111));
  expect(notices.at(-1)).toEqual(['正在读取文件，尚未解析…']);
  file.files=[{size:4,text:async()=>{throw Error('private local path');}}];file.onchange();
  await Promise.resolve();
  expect(ui.currentInput().error).toContain('未载入');
  expect(attrs.has('aria-busy')).toBe(false);
  expect(notices.at(-1)).toEqual(['无法读取此文件。请重新选择可读取的文本文件。',true]);
  resolve(fixture(112));await Promise.resolve();
  expect(ui.currentInput().error).toContain('未载入');
  expect(input.value).toBe(fixture(111));
  input.value=fixture(113);input.dispatchEvent(new Event('input'));
  expect(ui.currentInput()).toEqual({text:fixture(113)});
  file.files=[{size:3,text:async()=>''}];file.onchange();
  await Promise.resolve();
  expect(ui.currentInput().error).toContain('未载入');
  expect(notices.at(-1)).toEqual(['文件没有可解析的文本。',true]);
  file.files=[new File([fixture(114)],'synthetic.txt',{type:'text/plain'})];file.onchange();
  await Bun.sleep(1);
  expect(ui.currentInput()).toEqual({text:fixture(114)});
  expect(file.value).toBe('');
});

test('paste limit measures bytes rather than JavaScript character count',async()=>{
  const {analysisImportInput}=await import('../app/client/analyze/analysis-uploads.ts');
  const fits='牌'.repeat(333_333)+'!';
  const exceeds=fits+'!';
  expect(analysisImportInput(fits).text).toBe(fits);
  expect(analysisImportInput(exceeds).error).toContain('1 MB');
});

test('current-batch status counts and drilldown are exact and never expose superseded or persisted hands',async()=>{
  const {analyzerSample,analyzeHistory}=await import('../src/analyzer.js');
  const {matchAnalysisHands}=await import('../app/client/analyze/analysis-stats.js');
  const {connect,raw}=storage(),uploads=connect();
  const sample=analyzerSample.text;
  const malformedSettlement=sample.replace('#876543210','#876543211').replace('Total pot $12','Total pot $13');
  const analyzed=analyzeHistory({...analyzerSample,text:[sample,malformedSettlement].join('\n')});
  const batch=uploads.record(analyzed,'求解评估');
  // A previously selected global status or search must not restrict the exact batch status.
  expect(matchAnalysisHands(analyzed.hands,{analysisStatus:'graded',analysisSearch:'#876543210'})).toHaveLength(1);
  expect(uploads.hands(batch,'unsupported').map(h=>String(h.id))).toEqual(['876543211']);
  expect(uploads.hands(batch,'graded').map(h=>String(h.id))).toEqual(['876543210']);
  expect(uploads.counts(batch)).toEqual({graded:1,unsupported:1,ungraded:0});
  expect(uploads.hands(batch,'ungraded')).toEqual([]);
  uploads.record(parseHistory('empty attempt'),'仅解析');
  expect(uploads.counts(batch)).toEqual({graded:1,unsupported:1,ungraded:0});
  const parsed=parseHistory(fixture(741));
  const replaced=uploads.record({...parsed,hands:parsed.hands.map(h=>({...h,analysis:{status:'ungraded'}}))},'仅解析');
  expect(uploads.counts(batch)).toBeNull();
  expect(uploads.hands(batch,'graded')).toEqual([]);
  expect(uploads.counts(replaced)).toEqual({graded:0,unsupported:0,ungraded:1});
  expect(uploads.hands(replaced,'ungraded').map(h=>String(h.id))).toEqual(['741']);
  expect(connect().counts(replaced)).toBeNull();
  expect(raw()).not.toMatch(/876543210|876543211|741|PrivatePlayer|unsupported|ungraded/);
});

test('changing or leaving the import draft prevents old reviews from installing or masking actionable errors',async()=>{
  const {createAnalysisRequestGate,mountAnalysisImport}=await import('../app/client/analyze/analysis-uploads.ts');
  const dialog=Object.assign(new EventTarget(),{open:false,showModal(){this.open=true;},close(){this.open=false;}});
  const input=Object.assign(new EventTarget(),{value:fixture(111)});
  const events=[], data=[], failures=[];
  const defer=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
  const gate=createAnalysisRequestGate(x=>events.push(x));
  const ui=mountAnalysisImport({
    dialog,input,trigger:{isConnected:true,focus(){}},closeButton:{},drop:{},file:{},notice(){},
    onDraftChange:gate.cancel,
  });
  ui.open();
  const begin=(work)=>gate.run(work,value=>data.push(value),error=>failures.push(error.message));
  const old1=defer(), old2=defer(), current=defer();
  const first=begin(()=>old1.promise);
  input.value=fixture(112);input.dispatchEvent(new Event('input'));
  expect(events).toEqual([true,false]);
  const second=begin(()=>old2.promise);
  ui.close();ui.open();
  const third=begin(()=>current.promise);
  old1.resolve('first stale payload');
  old2.reject(new Error('stale failure'));
  await Promise.all([first,second]);
  expect(events).toEqual([true,false,true,false,true]);
  expect(data).toEqual([]);expect(failures).toEqual([]);
  current.resolve('exact newest source');await third;
  expect(events).toEqual([true,false,true,false,true,false]);
  expect(data).toEqual(['exact newest source']);
  const bad=begin(async()=>{throw new Error('current failure');});
  await bad;
  expect(failures).toEqual(['current failure']);

  const deferredExample=defer();
  let gradeCalls=0;
  const preview=begin(async active=>{
    const sample=await deferredExample.promise;
    if(!active())return;
    ui.replaceText(sample);
    gradeCalls++;
  });
  input.value=fixture(113);input.dispatchEvent(new Event('input'));
  deferredExample.resolve(fixture(114));
  await preview;
  expect(gradeCalls).toBe(0);
  expect(ui.currentInput()).toEqual({text:fixture(113)});
});

test('Analyze wires source, model settings and navigation into the same request cancellation gate',async()=>{
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  expect(js).toMatch(/function page\([\s\S]*?analysisRequests\.cancel\(\)[\s\S]*?analysisImport\.close\(/);
  expect(js).toMatch(/mountAnalysisImport\(\{[\s\S]*?onDraftChange:cancelAnalysisDraft/);
  expect(js).toMatch(/'#analysisOop','#analysisIp','#analysisBet','#analysisTurnBet','#analysisModel'[\s\S]*?cancelAnalysisDraft\('edit'\)/);
  expect(js).toMatch(/api\('analyze-sample'\);\s+if\(!active\(\)\)return;[\s\S]*?analysisImport\.replaceText/);
});

test('same-tab diagnostics separate duplicates, malformed headers, warnings and scoring failures without persisting details',async()=>{
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const text=analyzerSample.text+'\n'+analyzerSample.text+'\nPokerStars Hand #99113 missing delimiters\n'+
    analyzerSample.text.replace('876543210','99114').split('*** SUMMARY ***')[0];
  const data=analyzeHistory({...analyzerSample,text,oop:'AhQc',ip:'AsKd'});
  const {connect,raw}=storage(), uploads=connect();
  const row=uploads.record(data,'求解评估');
  const diag=uploads.diagnostics(row);
  expect(diag).toMatchObject({recognized:2,duplicates:1,skippedHeaders:1,warnedHands:1,
    grade:{graded:1,unsupported:1,ungraded:0}});
  expect(diag.reasonGroups).toHaveLength(1);
  expect(diag.reasonGroups[0][1]).toBe(1);
  expect(diag.notices).toHaveLength(2);
  const invalid=uploads.record(parseHistory('unrelated private input'),'仅解析');
  expect(uploads.diagnostics(invalid)).toMatchObject({recognized:0,skippedHeaders:0,warnedHands:0,grade:{ungraded:0}});
  expect(uploads.canOpen(row)).toBe(true);
  expect(uploads.diagnostics({...row})).toBeNull();
  const reopened=connect();
  expect(reopened.diagnostics(reopened.list()[1].row)).toBeNull();
  expect(raw()).not.toMatch(/AhQc|99113|99114|SUMMARY|未识别到|unrelated private input/);
  const view=await Bun.file('public/app.js').text();
  expect(view).toContain("analysisImport.open(opener)");
  expect(view).toContain("编辑按钮打开的是当前草稿");
  expect(view).toContain('if(diagnosticsOpener?.isConnected)diagnosticsOpener.focus({preventScroll:true})');
});

test('same-source rescoring preserves only exact source and matched hand identities in memory',async()=>{
  const {analysisRescorePairs,fingerprintAnalysisInput}=await import('../app/client/analyze/analysis-uploads.ts');
  const {createAnalysisReviewNotes}=await import('../app/client/analyze/review-notes.js');
  const text=fixture(99114)+fixture(99115);
  const first=await fingerprintAnalysisInput(text);
  const exact=await fingerprintAnalysisInput((' '+text).slice(1));
  const changed=await fingerprintAnalysisInput(text.replace('PrivatePlayer','NewPlayer'));
  expect(first).toMatch(/^[\da-f]{64}$/);
  expect(exact).toBe(first);
  expect(changed).not.toBe(first);
  expect(await fingerprintAnalysisInput(text,{digest:async()=>{throw Error('unavailable');}})).toBeNull();
  const before=parseHistory(text).hands,after=parseHistory(text).hands;
  expect(analysisRescorePairs(before,after,first,changed)).toBeNull();
  expect(analysisRescorePairs(before,after.slice().reverse(),first,exact)).toBeNull();
  expect(analysisRescorePairs(before,after,null,null)).toBeNull();
  const notes=createAnalysisReviewNotes();
  notes.edit(before[1]);notes.update(before[1],'River note');notes.save(before[1]);
  notes.edit(before[1]);notes.update(before[1],'unsaved edits');
  for(const [old,next] of analysisRescorePairs(before,after,first,exact))notes.transfer(old,next);
  expect(notes.read(after[1])).toBe('River note');
  expect(notes.draft(after[1])).toBeNull();
  expect(notes.read(after[0])).toBe('');
  expect(notes.read(before[1])).toBe('');
  expect(JSON.stringify(after)).not.toContain('River note');
  const js=await Bun.file('public/app.js').text();
  expect(js).toContain('preserveReview:!example');
  expect(js).toContain('analysisReplaySteps.set(after,analysisReplaySteps.get(before))');
  expect(js).toContain("if(pairs&&destination.tab==='hands')($('#analysisDetailTitle')");
});


test('a header-only replacement is diagnosed without losing the current replayable batch',async()=>{
  const {analyzeHistory,analyzerSample}=await import('../src/analyzer.js');
  const stub=analyzerSample.text.split('\n',1)[0]+'\n*** SUMMARY ***\n';
  const options={...analyzerSample,oop:'AhQc',ip:'AsKd'};
  // When the complete record follows a stub with the same id, the scorer must
  // use source details from the complete block, not from the ignored header.
  const corrected=analyzeHistory({...options,text:stub+analyzerSample.text});
  expect(corrected.summary).toMatchObject({handCount:1,graded:1,duplicateCount:0,nonReplayableCount:1});
  expect(corrected.hands[0].analysis).toMatchObject({status:'graded',pot:6,resultBB:6});
  const {connect,raw}=storage(), uploads=connect();
  const current=uploads.record(corrected,'求解评估');
  const empty=analyzeHistory({...options,text:stub});
  expect(empty.hands).toEqual([]);
  const attempt=uploads.record(empty,'求解评估');
  expect(uploads.list().map(entry=>entry.state)).toEqual(['empty','current']);
  expect(uploads.canOpen(current)).toBe(true);
  expect(uploads.diagnostics(attempt)).toMatchObject({recognized:0,duplicates:0,skippedHeaders:0,nonReplayable:1});
  expect(raw()).not.toMatch(/876543210|SUMMARY|回放/);
  const js=await Bun.file('public/app.js').text();
  const importResult=js.slice(js.indexOf('function installAnalysis('),js.indexOf('async function requestAnalysis('));
  expect(importResult).toMatch(/if\(!data\.hands\.length\)[\s\S]*?已保留当前批次和复盘进度。[\s\S]*?return;[\s\S]*?analysisReview\.reset\(/);
});

test('manual parse of the same source retains review identity without retaining solver results',async()=>{
  const {analysisRescorePairs,fingerprintAnalysisInput}=await import('../app/client/analyze/analysis-uploads.ts');
  const {analyzerSample,analyzeHistory}=await import('../src/analyzer.js');
  const {createAnalysisReviewNotes}=await import('../app/client/analyze/review-notes.js');
  const request={...analyzerSample,oop:'AhQc',ip:'AsKd'};
  const scored=analyzeHistory(request);
  const parsed=parseHistory(request.text);
  expect(scored.hands[0].analysis.status).toBe('graded');
  expect(parsed.hands[0].analysis).toBeUndefined();
  const key=await fingerprintAnalysisInput(request.text);
  const notes=createAnalysisReviewNotes();
  const [old]=scored.hands,[next]=parsed.hands;
  notes.edit(old);notes.update(old,'Synthetic review');notes.save(old);
  const pairs=analysisRescorePairs(scored.hands,parsed.hands,key,key);
  expect(pairs).toEqual([[old,next]]);
  for(const [bookmarked,parsedHand] of pairs)notes.transfer(bookmarked,parsedHand);
  expect(notes.read(next)).toBe('Synthetic review');
  expect(next.analysis).toBeUndefined();
  expect(analysisRescorePairs(scored.hands,parsed.hands,key,await fingerprintAnalysisInput(request.text+'\n'))).toBeNull();
  const js=await Bun.file('public/app.js').text();
  const parseAction=js.slice(js.indexOf("$('#parseOnly').onclick"),js.indexOf('importForm.onsubmit'));
  expect(parseAction).toContain('data:annotateParse(parseHistory(input.text)),fingerprint:await fingerprintAnalysisInput(input.text),preserveReview:true');
  expect(js).toContain("currentAnalysisRiverSnapshot=riverSnapshot;currentAnalysisFingerprint=fingerprint;");
  expect(js).toContain("?'同一牌谱重新评分':'同一牌谱仅重新解析'");
});

test('file dialog and drag-drop accept an ordered, atomic batch without silently consuming a prefix',async()=>{
  const {mountAnalysisImport}=await import('../app/client/analyze/analysis-uploads.ts');
  const dialog=Object.assign(new EventTarget(),{open:false,showModal(){this.open=true;},close(){this.open=false;}});
  const original=fixture(30001);
  const input=Object.assign(new EventTarget(),{value:original});
  const file={files:[],value:'chosen'},notices=[];
  const drop={setAttribute(){},removeAttribute(){}};
  const ui=mountAnalysisImport({dialog,trigger:{isConnected:true,focus(){}},closeButton:{},file,input,drop,notice:(...x)=>notices.push(x)});
  const dropFiles=(...files)=>drop.ondrop({preventDefault(){},dataTransfer:{files}});
  const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
  const makeFile=(text)=>new File([text],'synthetic.txt');
  ui.open();

  const first=fixture(30003).trimEnd(),second=fixture(30002).trimEnd();
  file.files=[makeFile(first),makeFile(second),makeFile(first)];
  file.onchange();
  expect(file.value).toBe('');
  expect(ui.currentInput().error).toContain('正在读取');
  expect(input.value).toBe(original);
  await pause();
  expect(notices.at(-1)).toEqual(['3 个文件已合并到草稿，尚未解析。']);
  const combined=first+'\n\n'+second+'\n\n'+first;
  expect(ui.currentInput()).toEqual({text:combined});
  const parsed=parseHistory(combined);
  expect(parsed.hands.map(hand=>String(hand.id))).toEqual(['30003','30002']);
  expect(parsed.summary.duplicateCount).toBe(1);

  dropFiles(makeFile(first),makeFile(' \t'));
  await pause();
  expect(notices.at(-1)[0]).toContain('有空文本');
  expect(input.value).toBe(combined);
  expect(ui.currentInput().error).toContain('未载入');

  dropFiles(makeFile(first),{size:3,text:async()=>{throw Error('failure');}});
  await pause();
  expect(notices.at(-1)[0]).toContain('无法读取所选文件');
  expect(input.value).toBe(combined);
  expect(ui.currentInput().error).toContain('未载入');

  const noRead={size:500_000,text(){throw Error('must not read');}};
  dropFiles(noRead,noRead);
  expect(notices.at(-1)[0]).toContain('合计超过 1 MB');
  expect(ui.currentInput().error).toContain('未载入');

  let resolveLate;
  dropFiles(makeFile(second),{size:100,text:()=>new Promise(r=>{resolveLate=r;})});
  await pause();
  input.value=original;
  input.dispatchEvent(new Event('input'));
  resolveLate(first);
  await pause();
  expect(ui.currentInput()).toEqual({text:original});
});

test('Remix and standalone Analyze import forms allow selecting multiple local files',async()=>{
  for(const name of ['../app/ui/analyze.tsx','../public/index.html']){
    const markup=await Bun.file(new URL(name,import.meta.url)).text();
    expect(markup).toMatch(/type="file" id="file" accept="\.txt,text\/plain" multiple/);
    expect(markup).toContain('合计不超过 1 MB');
  }
});

test('parser warning drilldown includes retained warned hands only and never leaks across batches',()=>{
  const {connect,raw}=storage(),uploads=connect();
  const warned=fixture(995901).replace('*** SUMMARY ***','');
  const base=fixture(995900)+warned+fixture(995902);
  const data=parseHistory(base);
  expect(data.hands.map(h=>[h.id,h.warnings.length])).toEqual([['995900',0],['995901',1],['995902',0]]);
  const first=uploads.record(data,'仅解析');
  expect(uploads.diagnostics(first).warnedHands).toBe(1);
  expect(uploads.warnedHands(first).map(h=>h.id)).toEqual(['995901']);
  uploads.record(parseHistory('bad header'),'仅解析');
  expect(uploads.warnedHands(first)).toHaveLength(1);
  const replacement=uploads.record(parseHistory(fixture(995901)),'仅解析');
  expect(uploads.warnedHands(first)).toEqual([]);
  expect(uploads.warnedHands(replacement)).toEqual([]);
  expect(connect().warnedHands(replacement)).toEqual([]);
  expect(raw()).not.toMatch(/995901|PrivatePlayer|SUMMARY/);
});
