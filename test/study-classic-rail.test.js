import {expect,test} from 'bun:test';
import {applyStudyActionRailKeys,studyActionRailKeysChange,studyActionRailKeysTarget,studyActionRailKeysKey} from '../app/ui/public/settings-hotkeys.ts';
import {bindStudyActionRailKeys,replaceStudyRail,syncStudyActionRailTabStop} from '../app/actions/study/public/tree-study.ts';

async function railHarness(street){
  const source=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const rail=source.slice(source.indexOf('const roles='),source.indexOf('function freqBar('));
  const container=new Map();
  const $=id=>{if(!container.has(id))container.set(id,{});return container.get(id);};
  const btn=(label,onclick)=>({label,onclick,dataset:{},setAttribute(name,value){this[name]=value;}});
  const study={street,nodeId:'oop',terminal:'',route:{},config:{board:'As Kd 7c 4h 2s',pot:20,stack:45,bet:8},result:{nodes:
    ['oop','ipAfterCheck','ipFacingBet','oopFacingBet'].map((id,i)=>({id,title:id,actions:i>=2?['弃牌','跟注']:street==='preflop'?['弃牌','加注']:['过牌','下注']}))}};
  const make=new Function('study','$','btn',`
    const stopOpeningSavedStudy=()=>{}, tone=x=>x, actionColor={}, streetLabel={river:'河牌',preflop:'翻前'};
    const streets=[['preflop','翻前',0],['river','河牌',5]],setStreet=()=>{};
    const aria=(b,pressed)=>b.pressed=pressed;
    const e=(_tag,label)=>({label}),flex=(kind,...children)=>({kind,children}),cardRow=()=>null;
    const replace=()=>{},replaceStudyRail=(el,_scope,...children)=>{el.children=children;};
    const syncStudyActionRailTabStop=()=>{};
    function renderStudy(){renderRail();}
    ${rail}
    return {renderRail};
  `);
  const {renderRail}=make(study,$,btn);
  renderRail();
  const buttons=()=>$('#actionRail').children.flatMap(x=>x.children??[]);
  return {study,renderRail,
    click:key=>buttons().find(b=>b.dataset.railKey===key).onclick(),
    picked:()=>buttons().filter(b=>b.dataset.railKey.includes(':')&&b.pressed).map(b=>b.dataset.railKey),
  };
}

test('Classic river rail highlights only the chosen branch and removes terminal picks when reopening its decision',async()=>{
  const h=await railHarness('river');
  h.click('oop:0');h.click('ipAfterCheck:1');h.click('oopFacingBet:1');
  expect(h.picked()).toEqual(['oop:0','ipAfterCheck:1','oopFacingBet:1']);
  expect(h.study.terminal).toBe('摊牌');
  h.click('oop:1');
  expect(h.picked()).toEqual(['oop:1']);
  expect(h.study.nodeId).toBe('ipFacingBet');
  expect(h.study.terminal).toBe('');
  h.click('oopFacingBet:0');
  expect(h.picked()).toEqual(['oop:0','ipAfterCheck:1','oopFacingBet:0']);
  expect(h.study.nodeId).toBe('oopFacingBet');
  expect(h.study.terminal).toBe('弃牌结束');
  h.click('oopFacingBet');
  expect(h.picked()).toEqual(['oop:0','ipAfterCheck:1']);
  h.click('oop');
  expect(h.picked()).toEqual([]);
});

test('Classic preflop independent openers cannot leak selected actions into each other',async()=>{
  const h=await railHarness('preflop');
  h.click('oop:1');h.click('ipFacingBet:1');
  expect(h.picked()).toEqual(['oop:1','ipFacingBet:1']);
  h.click('ipAfterCheck:1');h.click('oopFacingBet:0');
  expect(h.picked()).toEqual(['ipAfterCheck:1','oopFacingBet:0']);
  h.click('ipFacingBet');
  expect(h.picked()).toEqual(['oop:1']);
  expect(h.study.terminal).toBe('');
});

test('action toolbar roves one tab stop, reveals controls inside the strip and leaves activation to native buttons',()=>{
  const oldStyle=globalThis.getComputedStyle;
  const oldDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  const oldWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
  globalThis.getComputedStyle=()=>({direction:'ltr'});
  try {
    const handlers={};
    const ownerDocument={activeElement:null};
    let buttons=[];
    const attributes=new Map();
    const rail={ownerDocument,dataset:{},scrollLeft:0,addEventListener(name,fn){handlers[name]=fn;},
      querySelectorAll(){return buttons;},
      setAttribute(name,value){attributes.set(name,value);},
      removeAttribute(name){attributes.delete(name);},
      dispatchEvent(event){handlers[event.type]?.(event);},
      contains(el){return buttons.includes(el);},
      replaceChildren(...nodes){buttons=nodes;ownerDocument.activeElement=null;},
      getBoundingClientRect(){return {left:0,right:125};}};
    const button=(railKey,x)=>({dataset:{railKey},disabled:false,hidden:false,tabIndex:-1,
      getAttribute(name){return name==='data-rail-key'?railKey:null;},
      focus(){ownerDocument.activeElement=this;handlers.focusin({target:this});},
      getBoundingClientRect(){return {left:x-rail.scrollLeft,right:x+50-rail.scrollLeft};}});
    const controls=[button('oop',0),button('oop:0',60),button('oop:1',120),button('ipFacingBet',180)];
    const key=(from,key,modifiers={})=>{
      const event={target:from,key,defaultPrevented:false,...modifiers,preventDefault(){this.defaultPrevented=true;}};
      handlers.keydown(event);return event.defaultPrevented;
    };
    const tabs=()=>buttons.filter(btn=>btn.tabIndex===0).map(btn=>btn.dataset.railKey);
    bindStudyActionRailKeys(rail);
    replaceStudyRail(rail,'river',...controls);
    syncStudyActionRailTabStop(rail,'oop');
    expect(tabs()).toEqual(['oop']);
    controls[0].focus();
    expect(key(controls[0],'ArrowRight')).toBe(true);
    expect(ownerDocument.activeElement).toBe(controls[1]);
    expect(key(controls[1],'ArrowRight')).toBe(true);
    expect(tabs()).toEqual(['oop:1']);
    expect(rail.scrollLeft).toBe(45);
    expect(key(controls[2],'Enter')).toBe(false);
    expect(key(controls[2],' ',{})).toBe(false);
    expect(key(controls[2],'ArrowRight',{ctrlKey:true})).toBe(false);
    expect(key(controls[2],'End')).toBe(true);
    expect(tabs()).toEqual(['ipFacingBet']);
    expect(rail.scrollLeft).toBe(105);
    const refreshed=controls.map(btn=>button(btn.dataset.railKey,controls.indexOf(btn)*60));
    replaceStudyRail(rail,'river',...refreshed);
    syncStudyActionRailTabStop(rail,'oop');
    expect(ownerDocument.activeElement).toBe(refreshed[3]);
    expect(tabs()).toEqual(['ipFacingBet']);
    expect(rail.scrollLeft).toBe(105);
    expect(key(refreshed[3],'Home')).toBe(true);
    expect(tabs()).toEqual(['oop']);
    expect(rail.scrollLeft).toBe(0);
    const turn=[button('oop',0),button('ipAfterCheck',56)];
    replaceStudyRail(rail,'turn',...turn);
    syncStudyActionRailTabStop(rail,'ipAfterCheck');
    expect(tabs()).toEqual(['ipAfterCheck']);
    const preferences=new Map();
    const storage={getItem:key=>preferences.get(key)??null,setItem:(key,value)=>preferences.set(key,value)};
    Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:storage}});
    Object.defineProperty(globalThis,'document',{configurable:true,value:{querySelectorAll(selector){
      expect(selector).toBe(studyActionRailKeysTarget);return [rail];
    }}});
    turn[0].focus();
    expect(applyStudyActionRailKeys(false)).toBe(true);
    expect(preferences.get(studyActionRailKeysKey)).toBe('off');
    expect(attributes.get('role')).toBe('group');
    expect(attributes.has('aria-orientation')).toBe(false);
    expect(tabs()).toEqual(['oop','ipAfterCheck']);
    expect(key(turn[0],'ArrowRight')).toBe(false);
    expect(key(turn[0],'End')).toBe(false);
    expect(ownerDocument.activeElement).toBe(turn[0]);
    expect(key(turn[0],'Enter')).toBe(false);
    replaceStudyRail(rail,'turn',...turn);
    syncStudyActionRailTabStop(rail,'ipAfterCheck');
    expect(tabs()).toEqual(['oop','ipAfterCheck']);
    rail.dispatchEvent(new CustomEvent(studyActionRailKeysChange,{detail:'invalid'}));
    expect(tabs()).toEqual(['oop','ipAfterCheck']);
    expect(applyStudyActionRailKeys(true)).toBe(true);
    expect(preferences.get(studyActionRailKeysKey)).toBe('on');
    expect(attributes.get('role')).toBe('toolbar');
    expect(attributes.get('aria-orientation')).toBe('horizontal');
    expect(tabs()).toEqual(['oop']);
    expect(key(turn[0],'ArrowRight')).toBe(true);
    expect(ownerDocument.activeElement).toBe(turn[1]);
  } finally {
    globalThis.getComputedStyle=oldStyle;
    if(oldDocument)Object.defineProperty(globalThis,'document',oldDocument);else delete globalThis.document;
    if(oldWindow)Object.defineProperty(globalThis,'window',oldWindow);else delete globalThis.window;
  }
});
