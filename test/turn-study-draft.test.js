import {test,expect} from 'bun:test';
import {mountTurnStudy} from '../app/actions/study/public/turn-study.js';
import {cards,cardText} from '../app/data/public/poker.js';
import {solveTurn} from '../app/data/solver-turn.js';

class Node{
  constructor(tag){
    this.tag=tag;this.children=[];this.text='';
    this.classList={toggle(){}};
    this.style={setProperty(){}};
  }
  append(...c){this.children.push(...c);}
  replaceChildren(...c){this.children=c;}
  set textContent(value){this.text=value;this.children=[];}
  get textContent(){return this.text+this.children.map(c=>c.textContent).join('');}
  setAttribute(){}
  get elements(){return Object.fromEntries(walk(this).filter(n=>n.name).map(n=>[n.name,n]));}
}
function walk(n){return [n,...n.children.flatMap(walk)];}
const deferred=()=>{let resolve,reject;const promise=new Promise((y,n)=>{resolve=y;reject=n;});return {promise,resolve,reject};};

test('joint Study keeps dirty applied context explicit and ignores superseded solve/posterior responses',async()=>{
  const oldDoc=globalThis.document, oldData=globalThis.FormData;
  globalThis.document={head:new Node('head'),createElement:name=>new Node(name),querySelector:()=>null};
  globalThis.FormData=class{constructor(form){this.fields=form.elements;}get(k){return this.fields[k]?.value;}};
  try{
    const root=new Node('main'), calls=[], launched=[];
    mountTurnStudy(root,{poker:{cards,cardText,grid:[]},api:(route,config)=>{
      const job={route,config,...deferred()};calls.push(job);return job.promise;
    },captureOrigin:(node,out)=>({node:node.id,pot:out.cfg.pot}),
    onPracticeDecision:({origin})=>launched.push(origin),onPractice:()=>launched.push('connected')});
    const form=root.children[0], btn=t=>walk(root).find(n=>n.tag==='button'&&n.text===t), apply=()=>form.onsubmit({preventDefault(){}});
    const edit=(key,value)=>{form.elements[key].value=value;form.oninput();};
    edit('oop','AhAd');edit('ip','KsKc');edit('iterations','20');
    const first=apply();
    calls.at(-1).resolve(solveTurn(calls.at(-1).config));await first;
    btn('练习当前联合节点').onclick();
    expect(launched).toEqual([{node:'r',pot:12}]);
    const connected=btn('从此处开始连贯训练').onclick();
    expect(calls.at(-1).route).toBe('turn-posterior');
    const stalePosterior=calls.at(-1);
    edit('pot','17');const oldSolve=apply(), oldCall=calls.at(-1);
    edit('pot','19');
    expect(root.textContent).toContain('设置已更改，可提交新的联合求解。');
    expect(root.textContent).toContain('上一次求解（起始底池 12.000 BB');
    expect(btn('练习当前联合节点')).toBeUndefined();
    expect(btn('从此处开始连贯训练')).toBeUndefined();
    stalePosterior.reject(Error('过期的抽牌请求'));await connected;
    expect(root.textContent).not.toContain('过期的抽牌请求');
    const retry=apply();calls.at(-1).resolve(solveTurn(calls.at(-1).config));await retry;
    oldCall.resolve(solveTurn(oldCall.config));await oldSolve;
    expect(form.elements.pot.value).toBe('19');
    expect(root.textContent).not.toContain('设置尚未应用');
    btn('练习当前联合节点').onclick();
    expect(launched.at(-1)).toEqual({node:'r',pot:19});
  }finally{globalThis.document=oldDoc;globalThis.FormData=oldData;}
});

test('joint history restore waits for the destination draft and rejects a late response after new edits',async()=>{
  const js=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const src=js.slice(js.indexOf('async function restoreStudyOrigin('),js.indexOf("$('#settingsBtn').onclick="));
  const makeRestore=new Function('turnStudy','study','api','page',`
    let navEpoch=0; const preset={};const $=()=>preset;
    const resolveJointStudyNode=(origin,out)=>out.nodes.find(n=>n.id===origin.nodeId);
    ${src}
    return restoreStudyOrigin;
  `);
  const oldDoc=globalThis.document,oldData=globalThis.FormData;
  globalThis.document={head:new Node('head'),createElement:name=>new Node(name),querySelector:()=>null};
  globalThis.FormData=class{constructor(form){this.fields=form.elements;}get(k){return this.fields[k]?.value;}};
  try{
    const root=new Node('main'),calls=[],lookups=[],pages=[];
    const mounted=mountTurnStudy(root,{poker:{cards,cardText,grid:[]},api:(route,config)=>{
      const job={route,config,...deferred()};calls.push(job);return job.promise;
    }});
    const study={mode:'cash'};
    const restore=makeRestore(mounted,study,(route,config)=>{
      const job={route,config,...deferred()};lookups.push(job);return job.promise;
    },(view,sub)=>pages.push(view+':'+sub));
    const form=root.children[0],apply=()=>form.onsubmit({preventDefault(){}});
    const edit=(key,value)=>{form.elements[key].value=value;form.oninput();};
    expect(mounted.restoreBlocker()).toBeNull();
    edit('oop','AhAd');edit('ip','KsKc');edit('iterations','20');
    const first=apply(),initial=solveTurn(calls.at(-1).config);
    const origin={kind:'custom-turn-river-v1',config:initial.cfg,nodeId:'r'};
    await expect(restore(origin,()=>true)).rejects.toThrow('正在计算转河联合局面');
    expect(lookups).toHaveLength(0);
    calls.at(-1).resolve(initial);await first;
    expect(mounted.restoreBlocker()).toBeNull();

    edit('pot','19');
    await expect(restore(origin,()=>true)).rejects.toThrow('有未应用的转河联合参数');
    expect(lookups).toHaveLength(0);
    expect(form.elements.pot.value).toBe('19');
    expect(root.textContent).toContain('起始底池 12.000 BB');
    expect(study.mode).toBe('cash');
    expect(pages).toEqual([]);

    edit('pot','12');
    const pending=restore(origin,()=>true);
    expect(lookups[0].route).toBe('solve-turn');
    edit('pot','18');
    lookups[0].resolve(initial);
    await expect(pending).rejects.toThrow('本次恢复已取消');
    expect(form.elements.pot.value).toBe('18');
    expect(pages).toEqual([]);

    const current=apply();
    calls.at(-1).resolve(solveTurn(calls.at(-1).config));await current;
    expect(form.elements.pot.value).toBe('18');
    const success=restore(origin,()=>true);
    lookups[1].resolve(initial);await success;
    expect(form.elements.pot.value).toBe('12');
    expect(mounted.restoreBlocker()).toBeNull();
    expect(study.mode).toBe('turnTree');
    expect(pages).toEqual(['study:study']);
  }finally{globalThis.document=oldDoc;globalThis.FormData=oldData;}
});
