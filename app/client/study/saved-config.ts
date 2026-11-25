import { reportOrigin } from './tree-study.ts';

const key='rw-v1-study-saved-configs';
const limit=30;
const maxName=60;
type Entry={name:string; config:string; street:string; board:string; pot:number; bet:number; locked:boolean};
type StorageAccess=()=>Pick<Storage,'getItem'|'setItem'>;
type Candidate=Omit<Entry,'name'>;

function validate(name:string,value:Candidate){
  if(!name||name!==name.trim()||name.length>maxName||/[\p{Cc}]/u.test(name)||
    typeof value.locked!=='boolean')return null;
  return reportOrigin({
    key:value.config,mode:'custom',street:value.street,board:value.board,
    pot:value.pot,bet:value.bet,locked:value.locked,
  },'oop');
}

/** Store only effective inputs; do not store strategy, reports, or draft fields. */
export function createSavedStudyConfigs(storage:StorageAccess){
  function read():Entry[]{
    const raw=storage().getItem(key);
    if(raw===null)return [];
    const data:unknown=JSON.parse(raw);
    if(!Array.isArray(data)||data.length>limit)throw Error('无法读取本机局面预设。');
    const names=new Set<string>();
    return data.map((value:Entry)=>{
      if(!value||typeof value.name!=='string'||names.has(value.name)||!validate(value.name,value))
        throw Error('无法读取本机局面预设。');
      names.add(value.name);
      return value;
    });
  }
  return {
    names:()=>read().map(entry=>entry.name),
    load(name:string){
      const entry=read().find(entry=>entry.name===name);
      return entry?validate(name,entry):null;
    },
    remove(name:string){
      const current=read();
      if(!current.some(entry=>entry.name===name))return false;
      storage().setItem(key,JSON.stringify(current.filter(entry=>entry.name!==name)));
      return true;
    },
    save(rawName:string,value:Candidate){
      const name=rawName.trim();
      if(!validate(name,value))throw Error('请输入有效名称（最多 60 个字符），并先应用有效局面。');
      const current=read();
      if(current.some(entry=>entry.name===name))throw Error('名称已存在；请为此局面取一个不同的名称。');
      if(current.length>=limit)throw Error('已保存 30 个局面，无法继续添加。');
      const {config,street,board,pot,bet,locked}=value;
      storage().setItem(key,JSON.stringify([...current,{name,config,street,board,pot,bet,locked}]));
      return name;
    },
  };
}

export async function resolveSavedStudyConfig<T>(request:()=>Promise<T>,isCurrent:()=>boolean,apply:(result:T)=>void){
  const result=await request();
  if(!isCurrent())return false;
  apply(result);
  return true;
}
