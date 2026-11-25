import {expect,test} from 'bun:test';

async function railHarness(street){
  const source=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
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
