const ranks = 'AKQJT98765432';
const suits = [
  ['s','♠','黑桃'],['h','♥','红桃'],['d','♦','方片'],['c','♣','梅花'],
] as const;
const slotLabels = ['翻牌 1','翻牌 2','翻牌 3','转牌','河牌'];
const names = new Map<string,string>(suits.flatMap(([key,,name])=>[...ranks].map(rank=>[rank+key,name+' '+rank] as const)));
const faces = new Map<string,string>(suits.flatMap(([key,glyph])=>[...ranks].map(rank=>[rank+key,rank+glyph] as const)));

export function changeBoardCard(board: readonly string[], slot: number, card: string): string[] {
  if (!Number.isInteger(slot) || slot < 0 || slot > board.length || slot >= slotLabels.length ||
      !names.has(card) || board.some((c,i)=>c===card && i!==slot)) return [...board];
  const draft = [...board];
  draft[slot] = card;
  return draft;
}

function element<K extends keyof HTMLElementTagNameMap>(kind: K, content = '', className = '') {
  const node = document.createElement(kind);
  node.className = className;
  node.textContent = content;
  return node;
}

function button(text: string, pressed: () => void, className = '') {
  const node = element('button',text,className);
  node.type = 'button';
  node.onclick = pressed;
  return node;
}

export function mountStudyBoardPicker(
  input: HTMLInputElement,
  parse: (value: string) => string[],
  street: () => {name: string; minimum: number},
) {
  const dialog = element('dialog','','rw-board-picker');
  dialog.setAttribute('aria-labelledby','rw-board-picker-title');
  dialog.setAttribute('aria-describedby','rw-board-picker-help');
  const head = element('header','','rw-board-picker-head'), heading = element('h3','选择公共牌');
  heading.id = 'rw-board-picker-title';
  const close = button('关闭',()=>dialog.close());
  head.append(heading,close);

  const content = element('div','','rw-board-picker-content');
  const help = element('p','','muted');
  help.id = 'rw-board-picker-help';
  const initialError = element('p','','muted');
  const slots = element('div','','rw-board-picker-slots');
  const suitRow = element('div','','rw-board-picker-suits');
  const cards = element('div','','rw-board-picker-ranks');
  slots.setAttribute('role','group');slots.setAttribute('aria-label','公共牌位置');
  suitRow.setAttribute('role','group');suitRow.setAttribute('aria-label','选择花色');
  cards.setAttribute('role','group');cards.setAttribute('aria-label','选择牌面');
  content.append(help,initialError,slots,suitRow,cards);

  let original = '', draft: string[] = [], position = 0, suit: string = 's', minimum = 0;
  const cancel = button('取消',()=>dialog.close());
  const apply = button('填入局面设置',()=>{
    if (input.value !== original || street().minimum !== minimum) {
      initialError.hidden=false;
      initialError.textContent='底层输入已变化，请关闭选牌后重新打开。';
      return;
    }
    if (draft.length < minimum) return;
    const value = draft.join(' ');
    dialog.close();
    if (value===input.value) return;
    input.value = value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  },'primary');
  const remove = button('移除最后一张',()=>{
    if (!draft.length) return;
    draft.pop();
    position = Math.min(draft.length,position);
    render();
    if(remove.disabled) slots.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  });
  const footer = element('footer','','rw-board-picker-footer');
  footer.append(remove,cancel,apply);
  dialog.append(head,content,footer);
  document.body.append(dialog);

  function render() {
    slots.replaceChildren(...slotLabels.map((label,i)=>{
      const card = draft[i];
      const control = button('',()=>{
        position = i;
        if(card) suit = card[1];
        render();
        slots.querySelectorAll('button')[i].focus();
      });
      const face = element('span',faces.get(card)??'＋','rw-board-picker-face');
      if(card) face.dataset.suit=card[1];
      control.append(element('small',label),face);
      control.setAttribute('aria-label',label+(card?'：'+names.get(card):'：添加'));
      control.setAttribute('aria-pressed',String(i===position));
      control.disabled = i>draft.length;
      return control;
    }));
    suitRow.replaceChildren(...suits.map(([key,glyph,name],i)=>{
      const control = button(glyph+' '+name,()=>{
        suit = key;render();suitRow.querySelectorAll('button')[i].focus();
      });
      control.dataset.suit=key;
      control.setAttribute('aria-pressed',String(key===suit));
      return control;
    }));
    cards.replaceChildren(...[...ranks].map(rank=>{
      const code=rank+suit;
      const control=button(faces.get(code)??rank,()=>{
        const adding = position===draft.length;
        draft=changeBoardCard(draft,position,code);
        if(adding) position=Math.min(draft.length,slotLabels.length-1);
        render();
        slots.querySelectorAll('button')[position].focus();
      },'rw-board-picker-face');
      control.dataset.suit=suit;
      control.disabled=draft.some((card,i)=>card===code&&i!==position);
      control.setAttribute('aria-label',names.get(code)??rank);
      if(draft[position]===code) control.setAttribute('aria-pressed','true');
      return control;
    }));
    remove.disabled=!draft.length;
    apply.disabled=draft.length<minimum;
  }
  const open=button('点选公共牌',()=>{
    original=input.value;
    initialError.hidden=true;
    try {
      draft=parse(original);
      if(draft.length>slotLabels.length) throw Error('公共牌不能超过五张。');
    }catch{
      draft=[];
      initialError.textContent='当前文本不是有效的公共牌。只有确认填入才会替换原文本。';
      initialError.hidden=false;
    }
    const current=street();
    minimum=current.minimum;
    help.textContent=(minimum?current.name+'至少需要 '+minimum+' 张公共牌。':'可提前准备翻后的公共牌。')+
      ' 先选位置，再选牌。这里只填写草稿，不会启动计算。';
    position=draft.length>=slotLabels.length?slotLabels.length-1:draft.length;
    suit=draft[position]?.[1]??'s';
    render();
    dialog.showModal();
    slots.querySelectorAll('button')[position].focus();
  },'rw-board-picker-open');
  open.setAttribute('aria-haspopup','dialog');
  dialog.addEventListener('close',()=>open.focus());
  // Keep the button outside the text input's wrapping label.
  input.closest('label')?.after(open);
}
