import {expect,test} from 'bun:test';
import {createAnalysisReviewNotes,renderAnalysisReviewNotes} from '../app/actions/analyze/public/review-notes.js';
import {analysisFilterDefaults,sharedAnalysisFilters} from '../app/actions/analyze/public/analysis-stats.js';

test('notes and drafts stay on the exact hand object and are excluded from source serialization',()=>{
  const notes=createAnalysisReviewNotes(), first=Object.freeze({id:'41'}),sameId=Object.freeze({id:'41'}),other=Object.freeze({id:'42'});
  notes.edit(first);notes.update(first,'  first line\nsecond line  ');
  expect(notes.read(first)).toBe('');
  expect(notes.draft(sameId)).toBeNull();
  expect(notes.save(other)).toBe(false);
  expect(notes.save(first)).toBe(true);
  expect(notes.read(first)).toBe('first line\nsecond line');
  expect(notes.read(sameId)).toBe('');
  expect(JSON.stringify([first,other])).toBe('[{"id":"41"},{"id":"42"}]');
  expect(sharedAnalysisFilters({...analysisFilterDefaults,note:notes.read(first)})).not.toHaveProperty('note');
  notes.edit(first);notes.update(first,'x'.repeat(1003));expect(notes.draft(first).length).toBe(1000);
  notes.reset();expect(notes.draft(first)).toBeNull();expect(notes.read(first)).toBe('');
});

class Element {
  constructor(tag){this.tag=tag;this.children=[];this.attributes={};}
  append(...children){this.children.push(...children);}
  replaceChildren(...children){this.children=children;}
  setAttribute(key,value){this.attributes[key]=value;}
  focus(){this.focused=true;}
  find(text){return this.textContent===text?this:this.children.map(child=>child.find(text)).find(Boolean);}
  findTag(tag){return this.tag===tag?this:this.children.map(child=>child.findTag(tag)).find(Boolean);}
}
function withDocument(fn){
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:tag=>new Element(tag)}});
  try{fn();}
  finally{if(prior)Object.defineProperty(globalThis,'document',prior);else delete globalThis.document;}
}

test('the note editor saves plain text, survives a detail redraw, and Escape restores the saved note and focus',()=>withDocument(()=>{
  const hand={id:'1'},other={id:'2'},notes=createAnalysisReviewNotes();
  let panel=renderAnalysisReviewNotes(notes,hand);
  panel.find('添加备注').onclick();
  let input=panel.findTag('textarea');
  expect(input.focused).toBe(true);
  input.value='<img src=x>\nfirst line';input.oninput();
  expect(renderAnalysisReviewNotes(notes,other).find('尚无备注。')).toBeDefined();
  panel=renderAnalysisReviewNotes(notes,hand);
  input=panel.findTag('textarea');expect(input.value).toBe('<img src=x>\nfirst line');
  const event={preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;}};
  panel.findTag('form').onsubmit(event);
  expect(event.defaultPrevented).toBe(true);
  expect(panel.find('<img src=x>\nfirst line').tag).toBe('p');
  expect(panel.findTag('img')).toBeUndefined();
  expect(panel.find('编辑备注').focused).toBe(true);
  panel.find('编辑备注').onclick();
  const changed=panel.findTag('textarea');changed.value='must not keep';changed.oninput();
  const escape={...event,defaultPrevented:false,key:'Escape'};
  panel.findTag('form').onkeydown(escape);
  expect(escape.stopped).toBe(true);
  expect(panel.find('<img src=x>\nfirst line')).toBeDefined();
  expect(panel.find('编辑备注').focused).toBe(true);
  panel.find('编辑备注').onclick();panel.findTag('textarea').value='  ';
  panel.findTag('form').onsubmit(event);
  expect(notes.read(hand)).toBe('');
  expect(panel.find('备注已清除。')).toBeDefined();
  expect(panel.find('添加备注').focused).toBe(true);
}));

test('Hands detail scopes notes to their hand and successful imports clear notes after validation',async()=>{
  const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  expect(source).toContain('renderAnalysisReviewNotes(analysisNotes,hand)');
  const install=source.slice(source.indexOf('function installAnalysis('),source.indexOf('function requestAnalysis('));
  expect(install.indexOf('renderAnalysis();return;')).toBeLessThan(install.indexOf('analysisNotes.reset();'));
  expect(install.indexOf('analysisNotes.reset();')).toBeLessThan(install.indexOf('analysis.data=data;'));
});
