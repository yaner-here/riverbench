import {expect,test} from 'bun:test';
import {mountNavigation} from '../public/nav-ui.js';

class Element extends EventTarget {
  children=[]; attributes=new Map(); classList={add(){}};
  dataset={};
  constructor(tag){super();this.tagName=tag;}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=items;}
  get firstElementChild(){return this.children[0];}
  setAttribute(key,value){this.attributes.set(key,value);}
  getAttribute(key){return this.attributes.get(key);}
  hasAttribute(key){return this.attributes.has(key);}
  removeAttribute(key){this.attributes.delete(key);}
  querySelectorAll(tag){return this.children.flatMap(child=>[...(child.tagName===tag?[child]:[]),...child.querySelectorAll(tag)]);}
  querySelector(tag){return this.querySelectorAll(tag)[0];}
  focus(){this.focused=true;globalThis.document.activeElement=this;}
  getClientRects(){return this.invisible?[]:[{}];}
  contains(node){return node===this||this.children.some(child=>child.contains(node));}
}

test('legacy Analyze click activates Hands, while arrow and hover keep the menu',()=>{
  const old=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)};
  try{
    const root=new Element('header'),home=new Element('main'),calls=[];
    mountNavigation({root,home,onNavigate:(...args)=>calls.push(args)});
    const analyze=root.querySelectorAll('button').find(button=>button.textContent==='Analyze');
    const emit=(type,attrs={})=>analyze.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),attrs));
    for(const source of [{detail:0},{detail:1,pointerType:'touch'},{detail:1,pointerType:'mouse'}]){
      emit('click',source);
      expect(calls.at(-1)).toEqual(['analyze','hands']);
      expect(analyze.getAttribute('aria-expanded')).toBe('false');
    }
    emit('keydown',{key:'ArrowDown'});
    expect(analyze.getAttribute('aria-expanded')).toBe('true');
    assertMenuFirstButtonFocused(root);
    expect(calls).toHaveLength(3);
    emit('click',{detail:0});
    emit('pointerenter',{pointerType:'mouse'});
    expect(analyze.getAttribute('aria-expanded')).toBe('true');
    expect(calls).toHaveLength(4);
  }finally{globalThis.document=old;}
});

function assertMenuFirstButtonFocused(root){
  const first=root.children[1].querySelector('button');
  expect(first.focused).toBe(true);
}

test('legacy Study activates strategy from mouse, Enter and touch; arrows focus either menu boundary',()=>{
  const old=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)};
  try{
    const root=new Element('header'),home=new Element('main'),calls=[];
    mountNavigation({root,home,onNavigate:(...args)=>calls.push(args)});
    const study=root.querySelectorAll('button').find(button=>button.textContent==='Study');
    const emit=(type,attrs={})=>study.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),attrs));
    for(const attrs of [{detail:0},{detail:1,pointerType:'touch'},{detail:1,pointerType:'mouse'}]){
      emit('click',attrs);
      expect(calls.at(-1)).toEqual(['study','study']);
      expect(study.getAttribute('aria-expanded')).toBe('false');
    }
    emit('pointerenter',{pointerType:'mouse'});
    expect(study.getAttribute('aria-expanded')).toBe('true');
    emit('keydown',{key:'ArrowDown'});assertMenuFirstButtonFocused(root);
    emit('keydown',{key:'ArrowUp'});
    expect(root.children[1].querySelectorAll('button').at(-1).focused).toBe(true);
    expect(calls).toHaveLength(3);
  }finally{globalThis.document=old;}
});


test('legacy touch disclosure opens a secondary route independently, closes and restores focus',()=>{
  const old=globalThis.document;
  globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)};
  try{
    const root=new Element('header'),home=new Element('main'),calls=[];
    mountNavigation({root,home,onNavigate:(...args)=>calls.push(args)});
    const layer=root.children[1];
    const find=(match)=>root.querySelectorAll('button').find(match);
    const named=name=>find(button=>button.getAttribute('aria-label')===name+' menu');
    const main=name=>find(button=>button.textContent===name);
    const emit=(target,type,attrs={})=>target.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),attrs));
    for(const [name,group,sub] of [['Study','study','study'],['Practice','practice','play'],['Analyze','analyze','hands']]){
      const trigger=main(name), disclosure=named(name);
      expect(disclosure.getAttribute('aria-controls')).toBe('rwn-menu');
      emit(trigger,'pointerenter',{pointerType:'touch'});
      expect(layer.hidden).toBe(true);
      const before=calls.length;
      emit(disclosure,'click',{pointerType:'touch'});
      expect(layer.hidden).toBe(false);
      expect(disclosure.getAttribute('aria-expanded')).toBe('true');
      expect(globalThis.document.activeElement).toBe(layer.querySelector('button'));
      expect(calls).toHaveLength(before);
      // DOM test doubles do not bubble: dispatch the descendant's Escape on the header listener.
      emit(root,'keydown',{key:'Escape'});
      expect(layer.hidden).toBe(true);
      expect(disclosure.getAttribute('aria-expanded')).toBe('false');
      expect(globalThis.document.activeElement).toBe(disclosure);
      emit(trigger,'click',{pointerType:'touch'});
      expect(calls.at(-1)).toEqual([group,sub]);
    }

    const practice=named('Practice'), analyze=named('Analyze');
    emit(practice,'click',{pointerType:'touch'});
    emit(analyze,'click',{pointerType:'touch'});
    expect(practice.getAttribute('aria-expanded')).toBe('false');
    expect(analyze.getAttribute('aria-expanded')).toBe('true');
    const count=calls.length;
    emit(layer,'pointerdown',{pointerType:'touch'});
    expect(layer.hidden).toBe(true);
    expect(globalThis.document.activeElement).toBe(analyze);
    expect(calls).toHaveLength(count);

    emit(practice,'click',{pointerType:'touch'});
    emit(practice,'click',{pointerType:'touch'});
    expect(layer.hidden).toBe(true);
    expect(globalThis.document.activeElement).toBe(practice);
    emit(practice,'click',{pointerType:'touch'});
    practice.invisible=true;
    emit(root,'keydown',{key:'Escape'});
    expect(globalThis.document.activeElement).toBe(main('Practice'));
    expect(calls).toHaveLength(count);

    emit(analyze,'click',{pointerType:'touch'});
    emit(layer.querySelectorAll('button')[1],'click',{pointerType:'touch'});
    expect(calls.at(-1)).toEqual(['analyze','stats']);
    expect(layer.hidden).toBe(true);
  }finally{globalThis.document=old;}
});
