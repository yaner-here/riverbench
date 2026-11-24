import {expect,test} from 'bun:test';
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
  expect(refresh).toContain('grid.scrollLeft=left;grid.scrollTop=top');
  expect(refresh).not.toMatch(/renderAnalysis|analysis\.active|analysisReplaySteps/);
  expect(app).toContain('const keys=analysisColumns.columns()');
  expect(app).toContain('return keys.map(key=>cols[key])');
  expect(app).toContain('renderAnalysisCsvExport(filtered)');
});
