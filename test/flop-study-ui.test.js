import {test,expect} from 'bun:test';
import {mountFlopStudy} from '../app/client/study/flop-study.ts';
import {requireFixedFlopSample,solveFlopStudySample} from '../src/flop-study-sample.js';

class FakeNode{
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.text='';this.classList={add(){},remove(){}};}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  set textContent(v){this.text=v;this.children=[];}
  get textContent(){return this.text+this.children.map(c=>c.textContent).join('');}
  setAttribute(k,v){this.attrs[k]=v;}
  focus(){}
}
const find=(root,fn)=>fn(root)?root:root.children.reduce((n,c)=>n??find(c,fn),null);
function click(root,prefix){
  const btn=find(root,n=>n.tag==='button'&&n.text.startsWith(prefix));
  expect(btn).not.toBeNull();
  expect(!!btn.disabled).toBe(false);
  return btn.onclick();
}
test('a real sample drives Flop, Turn, River, bet response, back and failed retry in the Study component',async()=>{
  const prev=globalThis.document;globalThis.document={createElement:t=>new FakeNode(t)};
  try{
    const root=new FakeNode('main');let loads=0;
    mountFlopStudy(root,{api:async(route,body)=>{
      expect(route).toBe('solve-flop-sample');
      if(loads++===1){expect(body).toEqual({});throw Error('临时错误');}
      if(body.variant==='turn-river-bet')await Promise.resolve();
      return solveFlopStudySample(requireFixedFlopSample(body));
    }});
    await click(root,'求解三街示例');
    expect(root.textContent).toContain('翻牌 · OOP 行动');
    expect(root.textContent).not.toContain('3♣');
    await click(root,'过牌');await click(root,'过牌');
    expect(root.textContent).toContain('发出 3♣ · 2.22%');
    await click(root,'发出 3♣');
    expect(root.textContent).toContain('转牌 · OOP 行动');
    expect(root.textContent).toContain('3♣');
    expect(root.textContent).not.toContain('Q♦');
    await click(root,'过牌');await click(root,'过牌');await click(root,'发出 Q♦');
    expect(root.textContent).toContain('河牌 · OOP 行动');
    expect(root.textContent).toContain('Q♦');
    expect(root.textContent).toContain('频率 / EV');
    await click(root,'下注 5');
    expect(root.textContent).toContain('河牌 · IP 行动');
    expect(root.textContent).toContain('QsQh');
    expect(root.textContent).toContain('10.000 BB');
    await click(root,'求解三街示例');
    expect(root.textContent).toContain('仍显示上一次成功结果');
    expect(root.textContent).toContain('河牌 · IP 行动');
    await click(root,'回到翻牌起点');
    expect(root.textContent).toContain('翻牌 · OOP 行动');
    await click(root,'求解三街示例 · 转牌下注');
    expect(root.textContent).toContain('当前解：转牌下注 4 BB，河牌过牌');
    await click(root,'过牌');await click(root,'过牌');await click(root,'发出 3♣');
    await click(root,'下注 4');
    expect(root.textContent).toContain('转牌 · IP 行动');
    expect(root.textContent).toContain('-8.182 BB');
    await click(root,'跟注');
    expect(root.textContent).toContain('结算本街后底池 18.000 BB · 有效筹码 21.000 BB');
    await click(root,'发出 Q♦');
    expect(root.textContent).toContain('河牌 · OOP 行动');
    expect(find(root,n=>n.tag==='button'&&n.text.startsWith('下注 5'))).toBeNull();
    await click(root,'过牌');
    expect(root.textContent).toContain('100.00% / 9.000 BB');
    const pending=click(root,'求解三街示例 · 转河双街下注');
    const buttons=['河牌下注','转牌下注','转河双街下注'].map(label=>
      find(root,n=>n.tag==='button'&&n.text==='求解三街示例 · '+label));
    for(const b of buttons){expect(b.disabled).toBe(true);void b.onclick();}
    await pending;
    for(const b of buttons)expect(b.disabled).toBe(false);
    expect(root.textContent).toContain('当前解：转牌下注 4 BB，河牌下注 5 BB');
    expect(root.textContent).toContain('35 次迭代');
    await click(root,'过牌');await click(root,'过牌');await click(root,'发出 3♣');
    await click(root,'下注 4');await click(root,'跟注');await click(root,'发出 Q♦');
    expect(root.textContent).toContain('本街起始底池 18.000 BB · 有效筹码 21.000 BB');
    await click(root,'下注 5');
    expect(root.textContent).toContain('-14.000 BB');
    expect(root.textContent).toContain(' / 14.000 BB');
    await click(root,'跟注');
    expect(root.textContent).toContain('9.000 BB / 9.000 BB');
    expect(root.textContent).toContain('摊牌结束');
    expect(loads).toBe(4);
  }finally{globalThis.document=prev;}
},12000);
