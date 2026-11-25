import {expect,test} from 'bun:test';

test('tables and replays share the same suit backgrounds',async()=>{
  const read=async path=>(await Bun.file(new URL('../'+path,import.meta.url)).text()).replace(/\s+/g,'');
  const sheet=await read('app/ui/public/styles/base.css');
  const practice=await read('app/actions/practice/public/practice.js');
  const connected=await read('app/actions/practice/public/turn-session-ui.js');
  const suits=[['h','heart','#9c333c'],['d','diamond','#286692'],['c','club','#326346'],['s','spade','#f3ca52']];
  for(const [code,name,color] of suits){
    expect(sheet).toContain(`--${name}-face:${color}`);
    expect(sheet).toContain(`.card[data-suit=${code}]{background:var(--${name}-face)`);
    expect(practice).toContain(`.rw-p-card[data-suit=${code}]{background:var(--${name}-face,${color})`);
    expect(connected).toContain(`.rws-card[data-suit=${code}]{background:var(--${name}-face,${color})`);
  }
});
