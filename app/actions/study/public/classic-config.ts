// Compare the same effective fields used for the Study request, not a raw
// form diff: future cards and a disabled lock's frequency may be irrelevant.
interface ClassicConfig {
  street:string;board:string;position:string;pot:number;stack:number;bet:number;
  iterations:number;oop:string;ip:string;lock?:{node:string;freq:number}|null;
}
const fields=[
  ['board','公共牌'],['position','起始位置'],['pot','底池'],['stack','有效筹码'],
  ['bet','下注尺寸'],['iterations','CFR 迭代'],['oop','OOP 范围'],['ip','IP 范围'],
] as const;

export function classicStudyConfigChanges(mode:string,applied:ClassicConfig|null,readDraft:()=>ClassicConfig):string[]{
  if(mode!=='custom'||!applied)return [];
  try{
    const draft=readDraft();
    if(draft.street!==applied.street)return ['街道'];
    const changes:string[]=fields.filter(([key])=>
      (key!=='iterations'||applied.street==='river')&&
      (key==='oop'||key==='ip'?draft[key].trim()!==applied[key].trim():draft[key]!==applied[key])
    ).map(([,label])=>label);
    if(applied.street==='river'&&
      (draft.lock?.node!==applied.lock?.node||draft.lock?.freq!==applied.lock?.freq)){
      changes.push('河牌节点锁');
    }
    return changes;
  }catch{
    return ['参数尚未完整或格式不正确'];
  }
}
