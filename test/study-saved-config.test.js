import {expect,test} from 'bun:test';
import {createSavedStudyConfigs,resolveSavedStudyConfig} from '../app/actions/study/public/saved-config.ts';

const river={street:'river', board:'As Kd 7c 4h 2s', position:'CO', pot:38, stack:45, bet:9, iterations:1000,
  oop:'77,QQ',ip:'AKs,JJ',lock:{node:'oop',freq:0.45}};
const flop={...river,street:'flop',board:'As Kd 7c',lock:undefined,samples:48};
const candidate=cfg=>({config:JSON.stringify(cfg),street:cfg.street,board:cfg.board,pot:cfg.pot,bet:cfg.bet,locked:!!cfg.lock});
function browser(){
  let value=null,fail=false;
  const storage={getItem:()=>value,setItem:(_,next)=>{if(fail)throw Error('存储不可用');value=next;}};
  return {model:()=>createSavedStudyConfigs(()=>storage),denied:()=>{fail=true;},raw:()=>value};
}

test('saved Classic Study parameters round-trip after remount without copying strategies or overwriting an existing name',()=>{
  const db=browser();
  expect(db.model().save('  河牌节点锁  ',{...candidate(river),result:{frequencies:[0.5]}})).toBe('河牌节点锁');
  expect(db.model().save('翻牌',candidate(flop))).toBe('翻牌');
  expect(db.model().names()).toEqual(['河牌节点锁','翻牌']);
  expect(db.model().load('河牌节点锁')).toMatchObject({nodeId:'oop',mode:'custom',cfg:river});
  expect(db.model().load('翻牌').cfg).toEqual(JSON.parse(JSON.stringify(flop)));
  expect(db.raw()).not.toContain('frequencies');
  expect(()=>db.model().save('翻牌',candidate(river))).toThrow('名称已存在');
  expect(db.model().load('翻牌').cfg.street).toBe('flop');
  expect(db.model().remove('翻牌')).toBe(true);
  expect(db.model().names()).toEqual(['河牌节点锁']);
});

test('invalid names/configuration and a denied write do not alter successfully saved inputs',()=>{
  const db=browser();
  db.model().save('保留原值',candidate(river));
  const original=db.raw();
  expect(()=>db.model().save('',candidate(river))).toThrow();
  expect(()=>db.model().save('底池缺失',{...candidate(river),pot:0})).toThrow();
  expect(()=>db.model().save('重复公共牌',candidate({...river,board:'As As 7c 4h 2s'}))).toThrow();
  db.denied();
  expect(()=>db.model().save('不会写入',candidate(river))).toThrow('存储不可用');
  expect(()=>db.model().remove('保留原值')).toThrow('存储不可用');
  expect(db.raw()).toBe(original);
});

test('current config remains while reopening and only the latest successful response can replace it',async()=>{
  let form=river, revision=0, resolve;
  const same=revision;
  const pending=resolveSavedStudyConfig(()=>new Promise(done=>{resolve=done;}),()=>same===revision,cfg=>{form=cfg;});
  expect(form).toBe(river);
  revision++;
  expect(await resolveSavedStudyConfig(async()=>({...river,pot:24}),()=>true,cfg=>{form=cfg;})).toBe(true);
  resolve(flop);
  expect(await pending).toBe(false);
  expect(form.pot).toBe(24);
  await expect(resolveSavedStudyConfig(async()=>{throw Error('无结果');},()=>true,cfg=>{form=cfg;})).rejects.toThrow('无结果');
  expect(form.pot).toBe(24);
});
