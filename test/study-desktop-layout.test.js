import {expect,test} from 'bun:test';

test('River Workbench Study CSS geometry defines 13x13 matrix, desktop workspace split, and felt box',async()=>{
  const css=await Bun.file(new URL('../app/ui/public/styles/pages.css',import.meta.url)).text();
  expect(css).toContain('.rw-study-workspace');
  expect(css).toContain('.rw-matrix-13x13');
  expect(css).toContain('grid-template-columns: repeat(13, minmax(0, 1fr))');
  expect(css).toContain('.rw-felt-box');
});

test('Study route exposes top spot bar, street action rail, 169-hand matrix, and inspector panels',async()=>{
  const {router}=await import('../app/router.ts');
  const html=await (await router.fetch(new Request('http://127.0.0.1/study/study'))).text();
  for(const token of ['rw-spot-bar','rw-action-rail','rw-matrix-13x13','rw-felt-box','策略','范围','明细','聚合报告']){
    expect(html).toContain(token);
  }
});

test('Study view renders accessible tablist and GMF modal dialog in study-view.tsx',async()=>{
  const markup=await Bun.file(new URL('../app/actions/study/public/study-view.tsx',import.meta.url)).text();
  expect(markup).toContain('role="tablist" aria-label="Study Views"');
  expect(markup).toContain('aria-label="选择解算结果库"');
});

test('fresh Study or direct Reports can retry a missing calculation without losing the current route or focus',async()=>{
  const app=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const helpers=app.slice(app.indexOf('async function retryMissingStudy('),app.indexOf('function renderStudy(){'));
  const harness=new Function(`
    const study={busy:false};let node=null,run=0,navEpoch=1,calls=0,pending;
    const document={activeElement:null};
    const el=(tag,text,cls)=>({tag,text,cls,children:[],attrs:{},append(...xs){this.children.push(...xs)},setAttribute(k,v){this.attrs[k]=v},focus(){document.activeElement=this}});
    const e=el,flex=(cls)=>el('div',null,cls),btn=(text,onclick)=>Object.assign(el('button',text),{onclick});
    const controls=Object.fromEntries(['#studyStatus','#studyBody [data-study-retry]','#studyTabs [aria-pressed="true"]'].map(s=>[s,el(s)]));
    const $=selector=>controls[selector],getNode=()=>node,returnToClassicStudy=()=>{};
    const loadStudy=async()=>{calls++;run++;study.busy=true;await new Promise(resolve=>pending=resolve);study.busy=false;};
    ${helpers}
    return {retryMissingStudy,missingStudy,study,calls:()=>calls,
      focus:()=>document.activeElement?.tag,changeFocus:()=>el('other').focus(),navigate:()=>navEpoch++,
      finish:value=>{node=value;pending();}};
  `);
  for(const view of ['strategy','reports']){
    const h=harness(),body=h.missingStudy(view);
    if(view==='reports')expect(body.children.some(e=>e.text==='返回原研究视图')).toBe(true);
    const retry=body.children.find(e=>e.attrs['data-study-retry']==='');
    expect(retry?.text).toBe('重试计算当前局面');
    const failed=retry.onclick();
    expect(h.focus()).toBe('#studyStatus');
    expect(h.missingStudy(view).children.some(e=>e.attrs['data-study-retry']==='')).toBe(false);
    await h.retryMissingStudy();
    expect(h.calls()).toBe(1);
    h.finish(null);await failed;
    expect(h.focus()).toBe('#studyBody [data-study-retry]');
    const succeeded=retry.onclick();h.finish({id:'oop'});await succeeded;
    expect(h.focus()).toBe('#studyTabs [aria-pressed="true"]');
  }
  const h=harness(), stale=h.retryMissingStudy();h.navigate();h.changeFocus();h.finish({id:'oop'});await stale;
  expect(h.focus()).toBe('other');
  const select=app.slice(app.indexOf("$('#preset').onchange"),app.indexOf("$('#practiceFromStudy').onclick"));
  expect(select).toContain("if(studyRoute!=='study')page('study','study')");
  expect(select).not.toContain("studyRoute='study'");
  const route=app.slice(app.indexOf('const wasReports'),app.indexOf('syncStudySection();',app.indexOf('const wasReports')));
  expect(route.indexOf("studyRoute=sub??'study'")).toBeLessThan(route.indexOf('loadStudy()'));
});


test('global Study Reports preserves composed workspaces and identifies the separate Classic data',async()=>{
  const app=await Bun.file(new URL('../app/actions/public/workbench.js',import.meta.url)).text();
  const route=app.slice(app.indexOf('const wasReports'),app.indexOf('syncStudySection();',app.indexOf('const wasReports')));
  expect(route).not.toMatch(/study\.mode\s*=/);
  expect(route).not.toContain("$('#preset').value");
  const source=app.slice(app.indexOf('function composedStudyReport(){'),app.indexOf('function renderAux(){'));
  for(const [mode,root,focusTarget] of [
    ['tree','treeStudy','#treeStudy .rwt-crumbs .rwt-selected'],
    ['turnTree','turnStudy','#turnStudy .rw-turn-crumb [aria-current="step"]'],
    ['flopSample','flopStudy','#flopStudy input[type="checkbox"]'],
  ]){
    for(const hasNode of [true,false]){
      const node={id:'oop'}, study={mode,config:hasNode?{street:'preflop'}:null};
      const mounted={studyClassic:{},treeStudy:{},turnStudy:{},flopStudy:{},studyAux:{},settingsBtn:{},practiceFromStudy:{}};
      const seen={};
      for(const [id,elem] of Object.entries(mounted))seen['#'+id]=elem;
      let scoped,pane,focus,rerenders=0;
      seen[focusTarget]={focus(){expect(mounted[root].hidden).toBe(false);focus=focusTarget;}};
      const element=(_,text)=>({text,children:[],append(...children){this.children.push(...children)}});
      const renderReport=(actual,params)=>{expect(actual).toBe(node);scoped=params;return element('div','Classic report fixture')};
      const button=(text,onclick)=>({text,onclick});
      const harness=new Function('study','$','e','btn','getNode','reportPane','replace','syncClassicConfigNotice','renderAux',`
        let studyRoute='reports';
        const composedStudyModes=new Set(['tree','turnTree','flopSample']);
        function page(view,sub){if(view!=='study')throw Error(view);studyRoute=sub;syncStudySection();}
        ${source}
        syncStudySection();
      `);
      harness(study,s=>seen[s],element,button,()=>node,renderReport,
        (selector,value)=>{expect(selector).toBe('#studyAux');pane=value;rerenders++;},()=>{},()=>{throw Error('unexpected aux render')});
      expect(mounted.studyAux.hidden).toBe(false);
      expect(mounted.studyClassic.hidden).toBe(true);
      expect(mounted[root].hidden).toBe(true);
      expect(study.mode).toBe(mode);
      expect(pane.children[0].text).toContain('当前所选求解方案、节点和草稿保留');
      if(hasNode){expect(scoped.title).toBe('经典局面报告');scoped.onReturn();}
      else {expect(pane.children.some(x=>x.text==='尚无可查看的经典决策节点。')).toBe(true);pane.children.at(-1).onclick();}
      expect(mounted.studyAux.hidden).toBe(true);
      expect(mounted[root].hidden).toBe(false);
      expect(focus).toBe(focusTarget);
      expect(study.mode).toBe(mode);
      expect(rerenders).toBe(1);
    }
  }
});
