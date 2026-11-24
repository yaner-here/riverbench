const menus={
  study:{name:'Study',zh:'研究',default:'study',rows:[
    ['study','Study','策略网格、决策线路和自定义求解','grid'],
    ['reports','Reports','按牌面和动作比较本地策略','chart'],
    ['plans','Plans','组织自己的学习计划','calendar'],
    ['coaching','Coaching','按主题复习，跟踪学习进度','book'],
    ['spot','Weekly Practice','研究本周精选的独立局面','spark'],
  ]},
  practice:{name:'Practice',zh:'练习',default:'play',rows:[
    ['trainer','Trainer','在训练桌上模拟决策','cards'],
    ['range','Range Builder','构建自己的范围并比较动作频率','grid'],
    ['sessions','Sessions','回顾最近的训练会话','history'],
    ['stats','Stats','查看决策表现与误差分布','chart'],
    ['drills','Drills','保存和重用训练设置','target'],
    ['hands','Hands','查看与筛选已练手牌','clipboard'],
  ]},
  analyze:{name:'Analyze',zh:'分析',default:'hands',rows:[
    ['hands','Hands','打开牌谱，逐街查看决策','cards'],
    ['stats','Stats','筛选并统计导入的手牌','chart'],
    ['uploads','Uploads','管理本机导入记录','upload'],
    ['results','Results','回顾真实盈亏与模型差异','history'],
    ['reports','GTO Reports','比较模型覆盖与动作偏差','clipboard'],
  ]},
};
const icons={
  grid:'M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5ZM9 3.5v17m6-17v17M3.5 9h17m-17 6h17',
  chart:'M4 19.5h16M6 16v-4m4 4V7m4 9v-6m4 6V4',
  calendar:'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-12A1.5 1.5 0 0 1 5 5Zm2.5-2v4m9-4v4M4 9.5h16m-13 4.5h3m3 0h3m-9 3h3',
  book:'M3.5 5.5c3.2-.8 6.1-.7 8.5 1.3v13c-2.4-2-5.3-2.2-8.5-1.4V5.5Zm17 0c-3.2-.8-6.1-.7-8.5 1.3v13c2.4-2 5.3-2.2 8.5-1.4V5.5Z',
  spark:'M12 2.5 13.9 9l6.6 3-6.6 2.6-1.9 6.9-2.4-6.9L3 12l6.6-3L12 2.5Z',
  cards:'m5 7.5 8-3a1.2 1.2 0 0 1 1.5.7l1.1 2.6M5.3 7.9a1.4 1.4 0 0 0-.8 1.7l3.2 9m-.6-9.2 9.8-1.6a1.4 1.4 0 0 1 1.6 1.1l1.4 8.6a1.4 1.4 0 0 1-1.2 1.6l-9.8 1.6a1.4 1.4 0 0 1-1.6-1.2l-1.4-8.5a1.4 1.4 0 0 1 1.2-1.6Zm6.4 2.2 2.4 2.3-1.6 3-2.4-2.4 1.6-2.9Z',
  history:'M4 11a8.1 8.1 0 1 1 2 6.2M4 7v4.5h4.5m3.5-4v5l3 2',
  target:'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 4a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm0 3.9a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2Z',
  clipboard:'M8 5H6A1.5 1.5 0 0 0 4.5 6.5v13A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 18 5h-2m-8-1a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4Zm0 7h8m-8 4h8',
  upload:'M12 15V3m-4 4 4-4 4 4M4 14v5.5c0 .6.4 1 1 1h14c.6 0 1-.4 1-1V14',
  gear:'M10 4h4l.6 2.4 2.2 1.3L19 7l2 3.4-1.8 1.6v2L21 15.6 19 19l-2.2-.7-2.2 1.3-.6 2.4h-4l-.6-2.4-2.2-1.3L5 19l-2-3.4L4.8 14v-2L3 10.4 5 7l2.2.7 2.2-1.3L10 4Zm2 5.7a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6Z',
  user:'M12 4.3a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Zm-6 15c.2-3.6 2.6-5.2 6-5.2s5.8 1.6 6 5.2',
  arrow:'M5 12h13m-5-5 5 5-5 5',
  down:'m7 10 5 5 5-5',
};
const ns='http://www.w3.org/2000/svg';
function icon(name){const svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');
  for(const [k,v] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.55','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'}))svg.setAttribute(k,v);
  p.setAttribute('d',icons[name]??icons.spark);svg.append(p);return svg;}
const el=(tag,text=null,cls=null)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
function button(text,action,cls){const n=el('button',text,cls);n.type='button';n.addEventListener('click',action);return n;}
function div(cls,...kids){const n=el('div',null,cls);n.append(...kids);return n;}
function read(key){try{const x=JSON.parse(localStorage.getItem(key));return Array.isArray(x)?x:[];}catch{return [];}}
const playRows=[
  ['practice','trainer','Trainer','在训练桌上练习任意街道的决策。','cards','lilac'],
  ['practice','range','Range Builder','构建一组手牌的动作频率。','grid','lime'],
  ['practice','drills','Drills','保存和重用专练场景。','target','blue'],
  ['study','study','Study','浏览自算策略、权益与决策线路。','book','violet'],
  ['analyze','hands','Analyze','导入本机牌谱，按决策筛选复盘。','clipboard','teal'],
  ['practice','sessions','Sessions','查看已保存的训练会话与手牌。','history','amber'],
];
const cardArt=()=>div('rwn-art',div('rwn-felt',
  ...['24','18','100','32','76','40'].map((x,i)=>div('rwn-seat rwn-seat-'+i,el('span','●'),el('small',x+' BB'))),
  div('rwn-deal',...['A♠','K♦','7♣'].map((rank,i)=>el('b',rank,i===1?'red':''))),
  el('span','♣','rwn-chip')
));
export function mountNavigation({root,home,onNavigate,onMode=()=>{},getMode=()=> 'holdem'}){
  if(!root||!home||typeof onNavigate!=='function')throw Error('Missing navigation mount points');
  root.classList.add('rwn');
  home.classList.add('rwn-home');
  const nav=el('nav',null,'rwn-links');nav.setAttribute('aria-label','主导航');
  const layer=div('rwn-overlay',div('rwn-panel'));layer.hidden=true;
  const panel=layer.firstElementChild;
  let opened=null, closeTimer, page='home';
  const triggers=new Map(), disclosures=new Map();
  let returnTo;
  function expanded(){
    for(const [key,b] of [...triggers,...disclosures])if(b.hasAttribute('aria-expanded'))b.setAttribute('aria-expanded',String(key===opened));
  }
  function restoreFocus(){
    const origin=returnTo;
    (origin?.getClientRects().length?origin:triggers.get(opened))?.focus({preventScroll:true});
  }
  const stopPending=()=>clearTimeout(closeTimer);
  function close(){stopPending();opened=null;returnTo=undefined;layer.hidden=true;expanded();}
  function delayed(){stopPending();closeTimer=setTimeout(()=>{if(!layer.matches(':focus-within')&&!nav.matches(':hover'))close();},155);}
  function syncMode(){
    const mode=getMode();
    for(const b of variants.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.game===mode));
  }
  function navigate(next,sub){close();onNavigate(next,sub);sync(next,sub);}
  function sync(next='home'){
    page=next;
    for(const [key,b] of triggers){if(key===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
    syncMode();
    if(next==='home')refreshStats();
  }
  function popup(group,focus,origin){
    stopPending();
    const m=menus[group];if(!m)return;
    if(opened!==group||origin)returnTo=origin??triggers.get(group);
    if(opened!==group){
      opened=group;
      const rows=div('rwn-pop-grid', ...m.rows.map(([sub,title,desc,glyph])=>{
        const tile=button(null,()=>navigate(group,sub),'rwn-tile');
        tile.append(div('rwn-icon',icon(glyph)),div('rwn-tile-label',el('strong',title),el('span',desc)));
        return tile;
      }));
      const guide=button(null,()=>navigate(group,'guide'),'rwn-guide-button');
      guide.append(icon('book'),el('span',m.name+' guide'),icon('arrow'));
      panel.replaceChildren(rows,div('rwn-guide',guide));
      layer.hidden=false;
      expanded();
    }
    if(focus){
      const buttons=Array.from(panel.querySelectorAll('button'));
      buttons.at(focus==='last'?-1:0)?.focus();
    }
  }
  const brand=button(null,()=>navigate('home'),'rwn-brand');
  brand.setAttribute('aria-label','River Workbench 首页');
  brand.append(el('span','♠','rwn-emblem'),el('span','RIVER WORKBENCH','rwn-word'));
  const variants=div('rwn-variants');
  variants.setAttribute('aria-label','牌局类型');
  for(const [key,title] of [['holdem','Hold’em'],['plo','PLO']]){
    const b=button(title,()=>{close();onMode(key);syncMode();},'rwn-variant');
    b.dataset.game=key;variants.append(b);
  }
  const play=button('Play',()=>navigate('home'),'rwn-trigger');
  triggers.set('home',play);nav.append(play);
  play.addEventListener('pointerenter',close);
  for(const [key,m] of Object.entries(menus)){
    const b=button(m.name,()=>navigate(key,m.default),'rwn-trigger');
    b.title=m.zh;
    b.setAttribute('aria-expanded','false');
    b.setAttribute('aria-controls','rwn-menu');
    b.addEventListener('pointerenter',ev=>{if(ev.pointerType==='mouse')popup(key);});
    b.addEventListener('keydown',ev=>{
      if((ev.key==='ArrowDown'||ev.key==='ArrowUp')&&!ev.altKey&&!ev.ctrlKey&&!ev.metaKey&&!ev.shiftKey){
        ev.preventDefault();popup(key,ev.key==='ArrowUp'?'last':'first',b);
      }
    });
    const disclosure=button(null,()=>{
      if(opened===key&&returnTo===disclosure){restoreFocus();close();}else popup(key,'first',disclosure);
    },'rwn-disclosure');
    disclosure.setAttribute('aria-label',m.name+' menu');
    disclosure.setAttribute('aria-expanded','false');
    disclosure.setAttribute('aria-controls','rwn-menu');
    disclosure.append(icon('down'));
    triggers.set(key,b);disclosures.set(key,disclosure);nav.append(div('rwn-group',b,disclosure));
  }
  nav.addEventListener('pointerleave',delayed);
  panel.id='rwn-menu';
  panel.addEventListener('pointerenter',stopPending);
  panel.addEventListener('pointerleave',delayed);
  panel.addEventListener('keydown',ev=>{
    if(ev.altKey||ev.ctrlKey||ev.metaKey||ev.shiftKey)return;
    const buttons=Array.from(panel.querySelectorAll('button')), index=buttons.indexOf(ev.target);
    if(index<0)return;
    const n=buttons.length;
    const target={Home:0,End:n-1,ArrowDown:(index+1)%n,ArrowUp:(index+n-1)%n}[ev.key];
    if(typeof target!=='number')return;
    ev.preventDefault();buttons[target].focus();
  });
  layer.addEventListener('pointerdown',ev=>{
    if(ev.target!==layer||!opened)return;
    if(panel.contains(document.activeElement)){ev.preventDefault();restoreFocus();}
    close();
  });
  root.addEventListener('focusout',()=>setTimeout(()=>{if(!root.contains(document.activeElement))close();},0));
  root.addEventListener('keydown',ev=>{
    if(ev.key!=='Escape'||!opened)return;
    restoreFocus();close();ev.preventDefault();
  });
  const tools=button(null,()=>navigate('tools'),'rwn-utility');
  tools.append(icon('gear'));tools.title='本地工具 / Local tools';tools.setAttribute('aria-label','本地工具');
  const local=el('span',null,'rwn-local');local.title='离线工作区';
  local.append(el('i'),icon('user'));
  root.replaceChildren(div('rwn-inner',brand,div('rwn-center',variants,nav),div('rwn-right',tools,local)),layer);

  const stats=div('rwn-stat-grid');
  function refreshStats(){
    const sessions=read('rw-v02-drill-history'), presets=read('rw-v02-drill-presets');
    const counts=new Set(sessions.map(x=>x.run).filter(Boolean)).size;
    stats.replaceChildren(...[
      ['训练手牌',sessions.length],['训练会话',counts],['保存的练习',presets.length],
    ].map(([label,value])=>div('rwn-stat',el('span',label),el('strong',value))));
  }
  const start=button(null,()=>navigate('practice','trainer'),'rwn-start');
  start.append(el('span','Start practicing'),icon('arrow'));
  const landing=div('rwn-hero',
    div('rwn-copy',el('h1','Practice Poker'),el('p','在本地扑克工作台研究策略、训练决策并复盘手牌。'),start),
    cardArt()
  );
  const shortcuts=div('rwn-shortcuts',...playRows.map(([p,s,title,desc,name,color])=>{
    const b=button(null,()=>navigate(p,s),'rwn-shortcut rwn-color-'+color);
    b.append(div('rwn-icon',icon(name)),div('rwn-tile-label',el('strong',title),el('span',desc)),icon('arrow'));return b;
  }));
  const statsTitle=el('h2','Your training stats');
  const info=el('p','翻前至转牌为启发式练习；河牌策略由本机计算。未使用外部策略数据。','rwn-caption');
  home.replaceChildren(landing,shortcuts,div('rwn-stats',statsTitle,stats,info));
  sync(page);
  return {sync,close};
}
