// Persist counts only. Identity is by object reference, and only in this tab.
type ImportRow={
  at:string; mode:string; count:number; graded:number|null; duplicates?:number; warnings:number;
};
type ImportData={
  hands:readonly unknown[];
  summary:{graded?:number;duplicateCount?:number};
  warnings?:readonly unknown[];
};
type ImportStore={read:()=>ImportRow[];write:(rows:ImportRow[])=>void;now?:()=>string};
export function createAnalysisUploads({read,write,now=()=>new Date().toISOString()}:ImportStore){
  const rows=read();
  let current:ImportRow|null=null;
  function record(data:ImportData,mode:string){
    const row={
      at:now(), mode,
      count:data.hands.length,
      graded:data.summary.graded??null,
      duplicates:data.summary.duplicateCount??0,
      warnings:data.warnings?.length??0,
    };
    if(row.count>0)current=row;
    rows.unshift(row);
    if(rows.length>100)rows.splice(rows.at(-1)===current?-2:-1,1);
    write(rows);
    return row;
  }
  return {
    record,
    list:()=>rows.map(row=>({
      row,
      state:row===current?'current':row.count>0?'unavailable':'empty',
    })),
  };
}

export function analysisImportInput(value:string){
  if(value.length>1_000_000)return {error:'文本太大，请拆成不超过 1 MB 的文本。'};
  if(!value.trim())return {error:'请选择文件或粘贴牌谱。'};
  return {text:value};
}

export function mountAnalysisImport({dialog,trigger,closeButton,drop,file,input,notice,fallback=()=>trigger}:{
  dialog:HTMLDialogElement;trigger:HTMLButtonElement;closeButton:HTMLButtonElement;
  drop:HTMLElement;file:HTMLInputElement;input:HTMLTextAreaElement;
  notice:(text:string,bad?:boolean)=>void;fallback?:()=>HTMLElement;
}){
  let readId=0;
  let opener:HTMLElement|null=null;
  function open(button:HTMLElement=trigger){
    if(dialog.open)return;
    opener=button;
    dialog.showModal();
  }
  function close({restoreFocus=true}={}){
    if(!dialog.open)return;
    ++readId;
    const previous=opener;
    opener=null;
    dialog.close();
    if(restoreFocus)(previous?.isConnected?previous:fallback()).focus();
  }
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  closeButton.onclick=()=>close();
  trigger.onclick=()=>open(trigger);
  input.addEventListener('input',()=>{++readId;});
  async function readFiles(files:FileList|null){
    const request=++readId;
    if(!files?.length)return;
    if(files.length!==1){notice('请一次选择一个文本文件。',true);return;}
    const item=files[0];
    if(item.size>1_000_000){notice('文件太大，请拆成不超过 1 MB 的文本。',true);return;}
    try{
      const value=await item.text();
      if(request!==readId||!dialog.open)return;
      input.value=value;
      notice('文本已载入，尚未求解。');
    }catch(error){if(request===readId&&dialog.open)notice(error instanceof Error?error.message:'无法读取此文件。',true);}
  }
  file.onchange=()=>{const selected=file.files;void readFiles(selected);file.value='';};
  drop.ondragover=event=>{event.preventDefault();drop.setAttribute('data-drag','');};
  drop.ondragleave=()=>drop.removeAttribute('data-drag');
  drop.ondrop=event=>{
    event.preventDefault();drop.removeAttribute('data-drag');
    const data=event.dataTransfer;
    if(data?.files.length){void readFiles(data.files);return;}
    const value=data?.getData('text/plain');
    if(value){
      ++readId;
      if(value.length>1_000_000){notice('文本太大，请拆成不超过 1 MB 的文本。',true);return;}
      input.value=value;notice('文本已载入，尚未求解。');
    }
  };
  return {open,close};
}
