// Persist counts only. Identity is by object reference, and only in this tab.
type ImportRow={
  at:string; mode:string; count:number; graded:number|null; duplicates?:number; warnings:number;
};
export const analysisUploadStatuses={graded:'已评分',unsupported:'不支持评分',ungraded:'未评估'} as const;
export type AnalysisUploadStatus=keyof typeof analysisUploadStatuses;
type ImportData<T>={
  hands:readonly T[];
  summary:{graded?:number;duplicateCount?:number;skippedHeaderCount?:number;nonReplayableCount?:number};
  warnings?:readonly unknown[];
};
type ImportStore={read:()=>ImportRow[];write:(rows:ImportRow[])=>void;now?:()=>string};
export function createAnalysisUploads<T extends {analysis?:{status?:string;reason?:string};warnings?:readonly unknown[]}>({read,write,now=()=>new Date().toISOString()}:ImportStore){
  const rows=read();
  type Diagnostics={recognized:number;duplicates:number;skippedHeaders:number|null;nonReplayable:number|null;warnedHands:number;
    grade:{graded:number;unsupported:number;ungraded:number};reasonGroups:[string,number][];additionalReasons:number;notices:string[]};
  const diagnostics=new WeakMap<ImportRow,Diagnostics>();
  function getDiagnostics(data:ImportData<T>,row:ImportRow):Diagnostics{
    const grade={graded:0,unsupported:0,ungraded:0}, reasons=new Map<string,number>();
    let warnedHands=0;
    for(const hand of data.hands){
      if(hand.warnings?.length)warnedHands++;
      const state=hand.analysis?.status;
      if(state==='graded')grade.graded++;
      else if(state==='unsupported'){
        grade.unsupported++;
        const reason=hand.analysis?.reason?.slice(0,240)||'未提供具体原因。';
        reasons.set(reason,(reasons.get(reason)??0)+1);
      }else grade.ungraded++;
    }
    const groups=[...reasons].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
    return {recognized:row.count,duplicates:row.duplicates??0,skippedHeaders:data.summary.skippedHeaderCount??null,nonReplayable:data.summary.nonReplayableCount??null,warnedHands,grade,
      reasonGroups:groups.slice(0,8),additionalReasons:Math.max(0,groups.length-8),
      notices:(data.warnings??[]).filter((line):line is string=>typeof line==='string').slice(0,8).map(line=>line.slice(0,240))};
  }
  let current:ImportRow|null=null;
  let currentHands:readonly T[]=[];
  function record(data:ImportData<T>,mode:string){
    const row={
      at:now(), mode,
      count:data.hands.length,
      graded:data.summary.graded??null,
      duplicates:data.summary.duplicateCount??0,
      warnings:data.warnings?.length??0,
    };
    if(row.count>0){current=row;currentHands=data.hands;}
    diagnostics.set(row,getDiagnostics(data,row));
    rows.unshift(row);
    if(rows.length>100)rows.splice(rows.at(-1)===current?-2:-1,1);
    write(rows);
    return row;
  }
  return {
    record,
    canOpen:(row:ImportRow)=>row===current,
    diagnostics:(row:ImportRow)=>diagnostics.get(row)??null,
    counts:(row:ImportRow)=>{
      if(row!==current)return null;
      const counts={graded:0,unsupported:0,ungraded:0};
      for(const h of currentHands){
        const status=h.analysis?.status;
        if(status==='graded'||status==='unsupported'||status==='ungraded')counts[status]++;
      }
      return counts;
    },
    warnedHands:(row:ImportRow)=>row===current?currentHands.filter(h=>!!h.warnings?.length):[],
    hands:(row:ImportRow,status:AnalysisUploadStatus)=>
      row===current?currentHands.filter(h=>h.analysis?.status===status):[],
    list:()=>rows.map(row=>({
      row,
      state:row===current?'current':row.count>0?'unavailable':'empty',
    })),
  };
}

/** A replacement draft or navigation releases the UI immediately. Late work
 * may finish on the local server but may not touch the current interface. */
export function createAnalysisRequestGate(onBusy:(busy:boolean)=>void){
  let revision=0,busy=false;
  function setBusy(next:boolean){
    if(busy===next)return;
    busy=next;
    onBusy(next);
  }
  function cancel(){
    ++revision;
    const wasBusy=busy;
    setBusy(false);
    return wasBusy;
  }
  async function run<T>(work:(active:()=>boolean)=>Promise<T>,apply:(data:T)=>void,reject:(error:unknown)=>void){
    const id=++revision,active=()=>id===revision;
    setBusy(true);
    try{
      const data=await work(active);
      if(active()){
        setBusy(false);
        apply(data);
      }
    }catch(error){
      if(active())reject(error);
    }finally{
      if(active())setBusy(false);
    }
  }
  return {run,cancel};
}

/** Identify the exact accepted source within this tab without retaining extra raw text. */
export async function fingerprintAnalysisInput(text:string,subtle=globalThis.crypto?.subtle){
  if(!subtle)return null;
  try{
    const value=await subtle.digest('SHA-256',new TextEncoder().encode(text));
    return Array.from(new Uint8Array(value),n=>n.toString(16).padStart(2,'0')).join('');
  }catch{return null;}
}

export function analysisRescorePairs<T extends {id:string}>(before:readonly T[],after:readonly T[],previous:string|null,next:string|null){
  if(!previous||next!==previous||!before.length||before.length!==after.length||
     before.some((hand,i)=>hand.id!==after[i].id))return null;
  return after.map((hand,i)=>[before[i],hand] as const);
}

const importByteLimit=1_000_000;
const oversized=(value:string)=>value.length>importByteLimit||new TextEncoder().encode(value).byteLength>importByteLimit;

export function analysisImportInput(value:string){
  if(oversized(value))return {error:'文本太大，请拆成不超过 1 MB 的文本。'};
  if(!value.trim())return {error:'请选择文件或粘贴牌谱。'};
  return {text:value};
}

export function mountAnalysisImport({dialog,trigger,closeButton,drop,file,input,notice,onDraftChange=()=>false,fallback=()=>trigger}:{
  dialog:HTMLDialogElement;trigger:HTMLButtonElement;closeButton:HTMLButtonElement;
  drop:HTMLElement;file:HTMLInputElement;input:HTMLTextAreaElement;
  notice:(text:string,bad?:boolean)=>void;onDraftChange?:(kind:'edit'|'open'|'close')=>boolean;fallback?:()=>HTMLElement;
}){
  let readId=0,pending=false,invalid=false;
  function invalidate(){
    ++readId;
    pending=false;invalid=false;
    file.removeAttribute?.('aria-busy');
  }
  function currentInput(){
    if(pending)return {error:'文件正在读取，请稍候再解析。'};
    if(invalid)return {error:'所选文件未载入。请重新选择文件，或编辑下方文本再解析。'};
    return analysisImportInput(input.value);
  }
  let opener:HTMLElement|null=null;
  function open(button:HTMLElement=trigger){
    if(dialog.open)return;
    onDraftChange('open');
    opener=button;
    dialog.showModal();
  }
  function close({restoreFocus=true}={}){
    if(!dialog.open)return;
    if(pending){invalidate();invalid=true;}
    onDraftChange('close');
    const previous=opener;
    opener=null;
    dialog.close();
    if(restoreFocus)(previous?.isConnected?previous:fallback()).focus();
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  closeButton.onclick=()=>close();
  trigger.onclick=()=>open(trigger);
  input.addEventListener('input',()=>{
    const cancelled=onDraftChange('edit');
    const interrupted=pending||invalid||cancelled;
    invalidate();
    if(interrupted)notice('使用当前文本，尚未求解。');
  });
  async function readFiles(files:FileList|null){
    if(!files?.length||!dialog.open)return;
    onDraftChange('edit');
    invalidate();
    invalid=true;
    const request=readId;
    const items=Array.from(files);
    const separator='\n\n';
    const totalBytes=items.reduce((total,item)=>total+item.size,separator.length*(items.length-1));
    if(totalBytes>importByteLimit){notice(items.length===1?'文件太大，请拆成不超过 1 MB 的文本。':'所选文件合计超过 1 MB，请分批导入。',true);return;}
    pending=true;file.setAttribute?.('aria-busy','true');
    notice(items.length===1?'正在读取文件，尚未解析…':'正在读取 '+items.length+' 个文件，尚未解析…');
    try{
      const contents:string[]=[];
      for(const item of items){
        const value=await item.text();
        if(request!==readId||!dialog.open)return;
        if(!value.trim()){notice(items.length===1?'文件没有可解析的文本。':'所选文件中有空文本；没有替换当前草稿。',true);return;}
        contents.push(value);
      }
      const value=contents.join(separator);
      const result=analysisImportInput(value);
      if(result.error){notice(result.error,true);return;}
      input.value=value;
      invalid=false;
      notice(items.length===1?'文本已载入，尚未求解。':items.length+' 个文件已合并到草稿，尚未解析。');
    }catch{
      if(request===readId&&dialog.open)notice(items.length===1?'无法读取此文件。请重新选择可读取的文本文件。':'无法读取所选文件。当前草稿未替换，请重新选择。',true);
    }finally{
      if(request===readId){pending=false;file.removeAttribute?.('aria-busy');}
    }
  }
  file.onchange=()=>{const selected=file.files;void readFiles(selected);file.value='';};
  drop.ondragover=event=>{event.preventDefault();drop.setAttribute('data-drag','');};
  drop.ondragleave=()=>drop.removeAttribute('data-drag');
  drop.ondrop=event=>{
    event.preventDefault();drop.removeAttribute('data-drag');
    const data=event.dataTransfer;
    if(data?.files.length){void readFiles(data.files);return;}
    const value=data?.getData('text/plain');
    if(value&&dialog.open){
      onDraftChange('edit');
      invalidate();
      const result=analysisImportInput(value);
      if(result.error){invalid=true;notice(result.error,true);return;}
      input.value=value;notice('文本已载入，尚未求解。');
    }
  };
  return {open,close,currentInput,replaceText:(value:string)=>{invalidate();input.value=value;}};
}
