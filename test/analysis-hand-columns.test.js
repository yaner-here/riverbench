import {expect,test} from 'bun:test';
import {createHandsColumnScroll} from '../app/client/analyze/hand-replay.ts';
import {analysisHandColumns,createAnalysisHandColumns} from '../app/client/analyze/analysis-stats.js';

function memory(initial){
  let value=initial;
  return {storage:()=>({getItem:()=>value,setItem:(key,text)=>{expect(key).toBe('rw-v1-analysis-hands-columns');value=text;}}),
    get value(){return value;}};
}

test('hiding cannot remove hand keys or affect other filter or hand data; new instances restore valid settings',()=>{
  const m=memory(), columns=createAnalysisHandColumns(m.storage);
  expect(columns.columns()).toEqual(Object.keys(analysisHandColumns));
  columns.show('hand',false);
  columns.show('board',false);
  columns.show('madeUp',false);
  expect(columns.columns()).toEqual(Object.keys(analysisHandColumns).filter(key=>key!=='board'));
  const refreshed=createAnalysisHandColumns(m.storage);
  expect(refreshed.visible('board')).toBe(false);
  expect(refreshed.visible('hand')).toBe(true);
  expect(JSON.parse(m.value)).toEqual({hidden:['board'],left:null,right:null,order:Object.keys(analysisHandColumns)});
  refreshed.show('board',true);
  expect(refreshed.columns()).toEqual(Object.keys(analysisHandColumns));
});

test('pinning reorders one column per side and moving or hiding removes its old pin',()=>{
  const m=memory(), columns=createAnalysisHandColumns(m.storage);
  columns.pin('finalPotBB','left');columns.pin('loss','right');
  expect(columns.columns().at(0)).toBe('finalPotBB');
  expect(columns.columns().at(-1)).toBe('loss');
  columns.pin('loss','left');
  expect(columns.side('finalPotBB')).toBeNull();
  expect(columns.side('loss')).toBe('left');
  columns.show('loss',false);
  columns.pin('loss','right'); // hidden columns cannot be pinned
  columns.show('loss',true);
  expect(columns.side('loss')).toBeNull();
  expect(columns.columns()).toEqual(Object.keys(analysisHandColumns));
});

test('corrupt storage and obsolete preference keys safely collapse to usable defaults',()=>{
  const m=memory(JSON.stringify({hidden:['hand','old','flop','flop'],left:'flop',right:'win'}));
  const columns=createAnalysisHandColumns(m.storage);
  expect(columns.visible('flop')).toBe(false);
  expect(columns.visible('hand')).toBe(true);
  expect(columns.side('flop')).toBeNull();
  columns.reset();
  expect(columns.columns()).toEqual(Object.keys(analysisHandColumns));
  const denied=createAnalysisHandColumns(()=>{throw Error('blocked');});
  denied.show('turn',false);
  expect(denied.visible('turn')).toBe(false);
});

test('reorder skips hidden/pinned columns, persists keys, and gives the user a reset',()=>{
  const m=memory(), columns=createAnalysisHandColumns(m.storage);
  columns.pin('potType','left');
  columns.show('position',false);
  columns.move('hand',1);
  expect(columns.columns().slice(0,3)).toEqual(['potType','recordedAt','hand']);
  expect(columns.canMove('potType',1)).toBe(false);
  expect(columns.canMove('recordedAt',-1)).toBe(false);
  expect(createAnalysisHandColumns(m.storage).columns()).toEqual(columns.columns());
  columns.reset();
  expect(columns.columns()).toEqual(Object.keys(analysisHandColumns));
});

test('column display changes rebuild only the grid and do not replace replay or import state',async()=>{
  const app=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const refresh=app.slice(app.indexOf('const refreshGrid=(key)'),app.indexOf('const openColumn=(key'));
  expect(refresh).toContain('grid.replaceWith(next)');
  expect(refresh).toContain('analysisColumnScroll.restore(grid,analysis.data);grid.scrollTop=top');
  expect(refresh).not.toMatch(/renderAnalysis|analysis\.active|analysisReplaySteps/);
  expect(app).toContain('const keys=analysisColumns.columns()');
  expect(app).toContain('return keys.map(key=>cols[key])');
  expect(app).toContain('renderAnalysisCsvExport(filtered)');
});


test('column scroll survives rebuilds and leaving Hands within this batch, never leaks into a replacement',()=>{
  const restore=createHandsColumnScroll(), first={}, second={};
  const grid=(clientWidth=280)=>({clientWidth,scrollLeft:0});
  const handList=grid();restore.restore(handList,first);
  handList.scrollLeft=387;restore.capture(handList,first);
  const afterMark=grid();restore.restore(afterMark,first);
  expect(afterMark.scrollLeft).toBe(387);
  afterMark.scrollLeft=440;restore.capture(afterMark,first);
  restore.restore(null,first); // navigating away or no matching rows
  const hiddenOldGrid=Object.assign(afterMark,{clientWidth:0,scrollLeft:0});
  restore.capture(hiddenOldGrid,first);
  const afterReturn=grid();restore.restore(afterReturn,first);
  expect(afterReturn.scrollLeft).toBe(440);
  restore.capture(handList,first); // a detached render cannot overwrite the active grid
  restore.capture(afterReturn,second); // nor can an old batch
  const afterReplace=grid();restore.restore(afterReplace,second);
  expect(afterReplace.scrollLeft).toBe(0);
  const afterSecondRefresh=grid();restore.restore(afterSecondRefresh,second);
  expect(afterSecondRefresh.scrollLeft).toBe(0);
});

test('Hands restoration runs once the new table is mounted and captures before a workspace is hidden',async()=>{
  const app=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const page=app.slice(app.indexOf('function page('),app.indexOf('function page(')+1300);
  expect(page.indexOf('captureAnalysisColumnScroll();')).toBeGreaterThan(-1);
  expect(page.indexOf('captureAnalysisColumnScroll();')).toBeLessThan(page.indexOf("el.hidden=!!guide"));
  expect(app).toContain('function renderAnalysis(){\n  captureAnalysisColumnScroll();');
  const mountDetail=app.indexOf("replace('#analysisDetail',detail);");
  const restoreMounted=app.indexOf('analysisColumnScroll.restore(analysisScrollGrid(),analysis.data);',mountDetail);
  expect(mountDetail).toBeGreaterThan(-1);
  expect(restoreMounted).toBeGreaterThan(mountDetail);
  // Desktop shrinks the Hands table only after the sidecar is present.
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  expect(css).toContain('.analysis-main:has(.analysis-replay-sidecar){display:grid');
});

test('narrow results pane keeps configured column order while disabling horizontal stickiness',async()=>{
  const app=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  expect(app).toContain("view=flex('analysis-hands-grid',settings,pinNotice,grid,options)");
  expect(css).toMatch(/\.analysis-hands-grid\{[^}]*container-type:inline-size;container-name:analysis-hands/);
  expect(css).toMatch(/\.analysis-hands-table \[data-pinned=left\]\{left:0;/);
  expect(css).toMatch(/\.analysis-hands-table \[data-pinned=right\]\{right:0;/);
  const narrow=css.split('@container analysis-hands (max-width:480px)')[1]?.split('\n}')[0]??'';
  expect(narrow).toContain('.analysis-hands-grid:has(.analysis-hands-table th[data-pinned]) > .analysis-pin-width-note{display:block}');
  expect(narrow).toContain('.analysis-hands-table [data-pinned]{left:auto;right:auto;box-shadow:none}');
  expect(css).toContain('.analysis-hands-table td[data-column="board"]>.cards{display:inline-flex;inline-size:max-content;flex-wrap:nowrap');
});
