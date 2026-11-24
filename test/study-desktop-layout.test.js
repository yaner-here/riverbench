import {expect,test} from 'bun:test';

function rulesFor(sheet,breakpoint){
  const start=sheet.indexOf(breakpoint);
  if(start<0)throw Error('missing desktop breakpoint');
  const open=sheet.indexOf('{',start);
  let depth=1,i=open+1;
  for(;depth&&i<sheet.length;i++){
    if(sheet[i]==='{')depth++;
    if(sheet[i]==='}')depth--;
  }
  return sheet.slice(open+1,i-1);
}

test('compact Study geometry stays scoped and retains usable authored controls',async()=>{
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  const desktop=rulesFor(css,'@media (min-width: 1100px)');
  expect(desktop).toMatch(/#studyClassic\[data-compact-matrix\]:not\(\[hidden\]\)\s*\{[^}]*59fr[^}]*41fr/);
  expect(desktop).toMatch(/#studyClassic\[data-compact-matrix\] #studyBody > \.matrix\s*\{[^}]*width: 100%[^}]*max-height: max\(560px, calc\(100dvh - 133px\)\)/);
  expect(desktop).toMatch(/#studyClassic\[data-compact-matrix\] \.street-rail button\s*\{[^}]*min-height: 24px/);
  expect(desktop).toMatch(/#studyClassic\[data-compact-matrix\] \.action-chunk button\s*\{[^}]*min-height: 24px/);
  expect(desktop).toMatch(/#studyClassic\[data-compact-matrix\] \.detail\s*\{[^}]*grid-area: 2 \/ 2 \/ span 2 \/ 3[^}]*margin-block-start/);
  expect(css.replace(desktop,'')).not.toContain('calc(100dvh - 133px)');
});

test('Study review layout leaves a separate blocker control and does not hide it on narrow screens',async()=>{
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const nav=js.slice(js.indexOf("const controls=flex('study-review-nav'"),js.indexOf("controls.setAttribute('role','group')"));
  expect(nav).toMatch(/flex\('study-review-segments',detailSection\('hands','手牌'\),detailSection\('summary','摘要'\),detailSection\('filters','筛选'\)\),\s*detailSection\('blockers','阻断牌'\)/);
  expect(css).toMatch(/\.study-review-nav\s*\{[^}]*flex-wrap: wrap/);
  expect(css).not.toMatch(/\.study-review-nav\s*\{[^}]*display:\s*none/);
});

test('phone classic Study keeps large enough cells and scopes horizontal scroll to existing controls',async()=>{
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  const phone=rulesFor(css.slice(css.indexOf('/* Keep 13 visible columns')),'@media (max-width: 700px)');
  expect(phone).toMatch(/matrix\[data-classic-matrix\]\s*\{[^}]*repeat\(13, minmax\(24px, 1fr\)\)[^}]*overflow-x: auto/);
  expect(phone).toMatch(/matrix\[data-classic-matrix\] > \.cell\s*\{[^}]*min-height: 25px/);
  expect(phone).toMatch(/\.study-mobile-combo-jump\s*\{[^}]*display: block[^}]*min-height: 44px/);
  expect(css.replace(phone,'')).toContain('.study-mobile-combo-jump { display: none; }');
  expect(rulesFor(css,'@media (max-width: 359px)')).toMatch(/#studyClassic #detailBody \.combo-grid\s*\{[^}]*minmax\(0,1fr\)/);
});

test('Study combo shortcut measures the sticky bar and reserves space above focused content',async()=>{
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  expect(css).toContain('scroll-margin-top: calc(var(--study-top-bar-height, 85px) + 8px)');
  expect(js).toMatch(/btn\('查看 '\+study\.chosen\+' 组合',[\s\S]*?study\.detail='table';renderStudy\(\)/);
  expect(js).toMatch(/topBar=\$\('header\.top'\)[\s\S]*?setProperty\('--study-top-bar-height',Math\.ceil\(topBar\.getBoundingClientRect\(\)\.height\)\+'px'\)[\s\S]*?detail\.scrollIntoView\(\{block:'start'\}\)/);
});

test('compact desktop matrix calibration leaves the narrow styles unaffected',async()=>{
  const css=await Bun.file(new URL('../public/style.css',import.meta.url)).text();
  const desktop=rulesFor(css,'@media (min-width: 1100px)');
  expect(desktop).toMatch(/#studyClassic\[data-compact-matrix\] \.stage > \.panel-top\s*\{[^}]*min-height: 21px/);
  expect(desktop).toMatch(/\.stage > \.panel-top :is\(\.inline-tabs button, \.badge\)\s*\{[^}]*padding-block: 1px[^}]*line-height: 16px/);
  expect(desktop).toMatch(/#studyBody > \.matrix\s*\{[^}]*width: 100%[^}]*inset-inline-start: -1px[^}]*aspect-ratio: 0\.96/);
  expect(css.replace(desktop,'')).not.toContain('inset-inline-start: -1px');
});


test('compact Study repositions the existing live note and restores its narrow reading order',async()=>{
  const legacy=await Bun.file(new URL('../public/index.html',import.meta.url)).text();
  const js=await Bun.file(new URL('../public/app.js',import.meta.url)).text();
  const classic=legacy.slice(legacy.indexOf('id="studyClassic"'),legacy.indexOf('id="studyAux"'));
  const ids=['studyStatus','detailTabs','studyDesktopContext','studyDesktopActions','detailBody'];
  const offsets=ids.map(id=>classic.indexOf('id="'+id+'"'));
  expect(offsets.every((v,i)=>v>=0&&(i===0||v>offsets[i-1]))).toBe(true);

  // Exercise the layout transition logic rendered by both the Remix and legacy entry points.
  const move=(node,parent)=>{node.parentNode=parent;};
  const context={hidden:true,append:note=>move(note,context)};
  const outer={};
  const note={parentNode:outer};
  const grid={before:node=>move(node,outer)};
  const wide={matches:true};
  let compact=true;
  const elements={'#studyDesktopContext':context,'#studyStatus':note,'#studyClassic > .study-grid':grid,
    '#studyClassic':{hasAttribute:attr=>attr==='data-compact-matrix'&&compact}};
  const source=js.slice(js.indexOf('function syncStudySidebar(){'),js.indexOf('studyWideLayout.addEventListener'));
  const sync=new Function('$','studyWideLayout',source+';return syncStudySidebar;')(selector=>elements[selector],wide);
  sync();
  expect(context.hidden).toBe(false);
  expect(note.parentNode).toBe(context);
  wide.matches=false;
  sync();
  expect(note.parentNode).toBe(outer);
  expect(context.hidden).toBe(true);
  wide.matches=true;
  sync();
  expect(note.parentNode).toBe(context);
  compact=false;
  sync();
  expect(note.parentNode).toBe(outer);
  expect(context.hidden).toBe(true);
});
