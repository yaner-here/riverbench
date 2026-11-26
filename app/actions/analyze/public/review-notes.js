// Notes intentionally live outside hand objects, storage, URLs and export payloads.
const limit=1000;
export function createAnalysisReviewNotes(){
  let notes=new WeakMap(),drafts=new WeakMap();
  return {
    read:hand=>notes.get(hand)??'',
    draft:hand=>drafts.get(hand)??null,
    edit(hand){if(!drafts.has(hand))drafts.set(hand,notes.get(hand)??'');},
    update(hand,value){if(drafts.has(hand))drafts.set(hand,String(value).slice(0,limit));},
    cancel(hand){drafts.delete(hand);},
    save(hand){
      if(!drafts.has(hand))return false;
      const value=drafts.get(hand).trim();
      if(value)notes.set(hand,value);
      else notes.delete(hand);
      drafts.delete(hand);return true;
    },
    transfer(before,after){
      if(notes.has(before))notes.set(after,notes.get(before));
      notes.delete(before);drafts.delete(before);
    },
    reset(){notes=new WeakMap();drafts=new WeakMap();},
  };
}

function el(tag,text){
  const node=document.createElement(tag);
  if(text!=null)node.textContent=text;
  return node;
}
function button(text,type='button'){
  const result=el('button',text);result.type=type;return result;
}

export function renderAnalysisReviewNotes(notes,hand){
  const panel=el('section');panel.className='analysis-review-note';
  panel.setAttribute('aria-label','手牌复盘备注');
  const content=el('div');content.className='analysis-note-main';
  const status=el('p');status.setAttribute('role','status');status.className='muted';
  panel.append(content,status);
  function draw(focus='',announcement=''){
    const heading=el('h3','手牌复盘备注');
    const privacy=el('p','仅保存在当前导入的内存中，不会导出。刷新或更换牌谱来源时清除；同一来源重新评分可保留已保存备注。');
    privacy.className='muted';
    const existing=notes.read(hand),draft=notes.draft(hand);
    if(draft===null){
      const value=el('p',existing||'尚无备注。');value.className=existing?'analysis-note-content':'muted';
      const edit=button(existing?'编辑备注':'添加备注');
      edit.onclick=()=>{notes.edit(hand);draw('editor');};
      content.replaceChildren(heading,privacy,value,edit);
      status.textContent=announcement;
      if(focus==='action')edit.focus();
      return;
    }
    const form=el('form');
    const label=el('label','复盘备注');
    const input=el('textarea');input.rows=3;input.maxLength=limit;input.value=draft;
    input.spellcheck=false;input.setAttribute('autocomplete','off');
    label.append(input);
    const hint=el('p','最多 1000 字。保存空白可清除原备注；Esc 取消。');hint.className='muted';
    const controls=el('div');controls.className='toolbar';
    const save=button('保存备注','submit'),cancel=button('取消备注编辑');
    save.className='primary';
    controls.append(save,cancel);form.append(label,hint,controls);
    const finish=()=>{
      notes.update(hand,input.value);
      if(notes.save(hand))draw('action',notes.read(hand)?'备注已保存。':'备注已清除。');
    };
    const discard=()=>{notes.cancel(hand);draw('action','已取消备注编辑。');};
    input.oninput=()=>notes.update(hand,input.value);
    form.onsubmit=event=>{event.preventDefault();finish();};
    cancel.onclick=discard;
    form.onkeydown=event=>{
      if(event.isComposing||event.keyCode===229||event.defaultPrevented)return;
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();discard();
      }
    };
    content.replaceChildren(heading,privacy,form);status.textContent=announcement;
    if(focus==='editor')input.focus();
  }
  draw();
  return panel;
}
