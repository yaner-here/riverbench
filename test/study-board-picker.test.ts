import {test,expect} from 'bun:test';
import {changeBoardCard,mountStudyBoardPicker} from '../app/actions/study/public/board-picker.ts';

test('the board picker only appends contiguous slots; editing keeps street order',()=>{
  const flop=['As','Kd','7c'];
  expect(changeBoardCard(flop,4,'Th')).toEqual(flop);
  const turn=changeBoardCard(flop,3,'Th');
  expect(turn).toEqual(['As','Kd','7c','Th']);
  expect(changeBoardCard(turn,1,'9d')).toEqual(['As','9d','7c','Th']);
  expect(changeBoardCard(turn,4,'2s')).toEqual(['As','Kd','7c','Th','2s']);
  expect(flop).toEqual(['As','Kd','7c']);
});

test('the board picker rejects duplicate physical cards, invalid codes and a sixth slot',()=>{
  const river=['As','Kd','7c','4h','2s'];
  expect(changeBoardCard(river,4,'As')).toEqual(river);
  expect(changeBoardCard(river,0,'As')).toEqual(river);
  expect(changeBoardCard(river,0,'Ad')).toEqual(['Ad','Kd','7c','4h','2s']);
  expect(changeBoardCard(river,0,'Xs')).toEqual(river);
  expect(changeBoardCard(river,5,'Ah')).toEqual(river);
});

class FakeElement {
  children: FakeElement[] = [];
  attributes: Record<string,string> = {};
  dataset: Record<string,string> = {};
  name = '';
  onclick?: () => void;
  onclose?: () => void;
  received: Event[] = [];
  value = '';
  disabled = false;
  open = false;
  sibling?: FakeElement;
  constructor(readonly tagName: string){}
  static focused: FakeElement | null = null;
  append(...items: FakeElement[]){this.children.push(...items);}
  replaceChildren(...items: FakeElement[]){this.children = items;}
  setAttribute(name: string, value: string){this.attributes[name]=value;}
  addEventListener(name: string, listener: () => void){if(name==='close')this.onclose=listener;}
  querySelectorAll(name: string){return this.children.filter(child=>child.tagName===name);}
  querySelector(){return this.children.find(child=>!child.disabled);}
  closest(){return this;}
  after(sibling: FakeElement){this.sibling=sibling;}
  focus(){FakeElement.focused=this;}
  showModal(){this.open=true;}
  close(){this.open=false;this.onclose?.();}
  dispatchEvent(event: Event){this.received.push(event);}
}

test('Classic Study visual selection is a cancellable draft, with one input event only on commit',()=>{
  const old=globalThis.document, body=new FakeElement('body');
  globalThis.document={body,createElement:(tag:string)=>new FakeElement(tag)} as unknown as Document;
  try{
    const input=new FakeElement('input');input.value='As Kd 7c 4h 2s';
    mountStudyBoardPicker(input as unknown as HTMLInputElement,value=>value.split(' '),()=>({name:'河牌',minimum:5}));
    const open=input.sibling!, dialog=body.children[0], [,content,footer]=dialog.children;
    const [,,,,ranks]=content.children, suits=content.children[3];
    const [remove,cancel,apply]=footer.children;
    const byName=(group:FakeElement,name:string)=>group.children.find(child=>child.attributes['aria-label']===name)!;
    open.onclick!();
    expect(dialog.open).toBe(true);
    expect(byName(ranks,'黑桃 A').disabled).toBe(true);
    suits.children[2].onclick!();
    byName(ranks,'方片 3').onclick!();
    expect(input.value).toBe('As Kd 7c 4h 2s');
    expect(input.received).toHaveLength(0);
    cancel.onclick!();
    expect(FakeElement.focused).toBe(open);
    open.onclick!();
    remove.onclick!();
    expect(apply.disabled).toBe(true);
    suits.children[2].onclick!();
    byName(ranks,'方片 3').onclick!();
    apply.onclick!();
    expect(dialog.open).toBe(false);
    expect(input.value).toBe('As Kd 7c 4h 3d');
    expect(input.received.map(event=>[event.type,event.bubbles])).toEqual([['input',true]]);
    open.onclick!();
    input.value='As Kd 7c 4h 3c';
    apply.onclick!();
    expect(dialog.open).toBe(true);
    expect(input.value).toBe('As Kd 7c 4h 3c');
    expect(input.received).toHaveLength(1);
  }finally{globalThis.document=old;FakeElement.focused=null;}
});
