/** @jsxImportSource remix/component */
import { clientEntry, on, ref } from 'remix/component';
import type { Handle } from 'remix/component';
import {
  appearanceKey,colorGroups,defaultAppearance,parseAppearance,settingsMenu,settingsSections,
} from './settings-model.ts';
import type { Appearance,SettingsSection } from './settings-model.ts';

const hotkeyScopes=['Global','Study','Range Builder','Trainer'] as const;
type HotkeyScope=typeof hotkeyScopes[number];
const localShortcuts: Record<HotkeyScope, ReadonlyArray<readonly [string,string]>>={
  Global:[['Tab / Shift+Tab','移动焦点'],['Escape','关闭当前设置窗口或导航菜单']],
  Study:[['↑ ↓ ← →','在经典策略矩阵中移动焦点'],['Enter / Space','选择聚焦的手牌']],
  'Range Builder':[],
  Trainer:[],
};

function PersonIcon(){
  return ()=><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M12 4.3a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2Zm-6 15c.2-3.6 2.6-5.2 6-5.2s5.8 1.6 6 5.2"/></svg>;
}

export const WorkbenchSettings=clientEntry(import.meta.url,function WorkbenchSettings(handle:Handle){
  let disclosure:HTMLElement|undefined, control:HTMLElement|undefined;
  let dialog:HTMLDialogElement|undefined;
  let section:SettingsSection='account';
  let theme=defaultAppearance();
  let scope:HotkeyScope='Global';
  let feedback='';
  let openIntent=0, editIntent=0;
  let focusBack:HTMLElement|undefined;

  function closeMenu(returnFocus=false){
    const wasOpen=disclosure?.hasAttribute('open');
    disclosure?.removeAttribute('open');
    if(wasOpen&&returnFocus) control?.focus();
  }
  handle.queueTask(()=>{
    if(handle.signal.aborted)return;
    try{
      const value=window.localStorage.getItem(appearanceKey);
      if(value){theme=parseAppearance(value)??defaultAppearance();void handle.update();}
    }catch{}
    document.addEventListener('pointerdown',event=>{
      const target=event.target;
      if(target instanceof Node&&!disclosure?.contains(target))closeMenu();
    },{signal:handle.signal});
    window.addEventListener('workbench:route',()=>closeMenu(),{signal:handle.signal});
  });

  function select(next:SettingsSection){
    section=next;
    ++editIntent;
    feedback='';
    void handle.update();
  }
  async function open(next:SettingsSection){
    const request=++openIntent;
    focusBack=control;
    section=next;
    feedback='';
    ++editIntent;
    closeMenu();
    const signal=await handle.update();
    if(signal.aborted||request!==openIntent||!dialog?.isConnected)return;
    if(!dialog.open)dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-settings-close]')?.focus();
  }
  function closed(){
    ++openIntent;++editIntent;
    focusBack?.focus();
  }
  function apply(next:Appearance, message='已在此浏览器保存预览。'){
    theme=next;
    ++editIntent;
    try{window.localStorage.setItem(appearanceKey,JSON.stringify(next));feedback=message;}
    catch{feedback='预览已更新，但浏览器未允许保存。';}
    void handle.update();
  }
  async function loadFile(input:HTMLInputElement){
    const file=input.files?.[0];
    input.value='';
    if(!file)return;
    const request=++editIntent;
    let decoded:Appearance|null=null;
    try{if(file.size<=8192)decoded=parseAppearance(await file.text());}catch{}
    if(request!==editIntent||!dialog?.open||section!=='appearance')return;
    if(decoded){apply(decoded,'已读入并保存此浏览器的预览配色。');return;}
    feedback='无法导入：请选择由工作台导出的外观 JSON。现有配色未更改。';
    void handle.update();
  }
  function exportTheme(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(theme,null,2)],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;
    a.download='river-workbench-appearance.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  function appearance(){
    return <>
      <p>主题和颜色只应用于下方的外观预览，保存在这个浏览器中。不会改变已求解的策略或发送到其他服务。</p>
      <div class="rwsettings-toolbar flex flex-wrap items-center gap-2">
        <label>预览主题 <select name="preview-theme" mix={on('change',e=>apply({...theme,theme:e.currentTarget.value==='light'?'light':'dark'}))}>
          <option value="dark" selected={theme.theme==='dark'}>Dark</option>
          <option value="light" selected={theme.theme==='light'}>Light</option>
        </select></label>
        <button type="button" mix={on('click',exportTheme)}>导出</button>
        <label class="rwsettings-file">导入 <input type="file" accept="application/json,.json" aria-label="导入外观 JSON" mix={on('change',e=>{void loadFile(e.currentTarget);})}/></label>
        <button type="button" mix={on('click',()=>apply(defaultAppearance(),'已恢复预览默认值。'))}>恢复预览默认值</button>
      </div>
      <div class="rwsettings-appearance grid gap-3">
        <div class="rwsettings-groups">
          {colorGroups.map(([heading,fields])=><fieldset key={heading}><legend>{heading}</legend>
            <div class="rwsettings-swatches grid">
            {fields.map(([id,label])=><label class="rwsettings-color" key={id}><span>{label}</span>
              <input aria-label={label} type="color" value={theme.colors[id]} mix={on('change',e=>apply({...theme,colors:{...theme.colors,[id]:e.currentTarget.value}}))}/>
            </label>)}
            </div>
          </fieldset>)}
        </div>
        <section class="rwsettings-preview" aria-label="配色预览" data-theme={theme.theme}>
          <h4>实时预览</h4>
          <p>示意色块，不表示真实策略。</p>
          {colorGroups.filter(([name])=>name!=='范围与渐变').map(([name,fields])=><div key={name} class="rwsettings-preview-group">
            {fields.map(([id,label])=><span key={id} class="rwsettings-chip"><i style={{background:theme.colors[id]}}/>{label}</span>)}
          </div>)}
          <div class="rwsettings-preview-gradient" style={{background:'linear-gradient(90deg, '+theme.colors.gradientStart+', '+theme.colors.gradientEnd+')'}}></div>
          <span class="rwsettings-chip"><i style={{background:theme.colors.range}}/>范围</span>
        </section>
      </div>
      <p class="rwsettings-feedback" role="status">{feedback}</p>
    </>;
  }
  function panel(){
    switch(section){
      case 'account':return <><p>这是 River Workbench 离线工作区。没有登录账户或远程同步。</p><div class="rwsettings-row"><strong>工作区</strong><span>本地浏览器 · Offline</span></div></>;
      case 'subscriptions':return <><p>本地工作台不提供订阅、支付或 River Workbench 账户授权。</p><div class="rwsettings-row"><strong>当前模式</strong><span>离线工作区</span></div></>;
      case 'analyzer':return <>
        <p>分析器按本机可用的模型与牌局配置匹配；不会连接其他服务的参考库。</p>
        <div class="rwsettings-row"><strong>Cash</strong><span>本地德州扑克现金局</span></div>
        <div class="rwsettings-row"><strong>Spins</strong><span>未接入 Spins 参考策略</span></div>
        <p>原版的 General / Simple 与 NL50、NL500 等抽水方案未接入，不能在此切换。</p>
      </>;
      case 'appearance':return appearance();
      case 'hotkeys':return <>
        <div class="rwsettings-scopes flex flex-wrap gap-2" aria-label="快捷键分类">
          {hotkeyScopes.map(item=><button key={item} type="button" aria-pressed={scope===item} mix={on('click',()=>{scope=item;void handle.update();})}>{item}</button>)}
        </div>
        {localShortcuts[scope].length>0
          ?<dl>{localShortcuts[scope].map(([key,label])=><div key={key} class="rwsettings-row"><dt>{label}</dt><dd><kbd>{key}</kbd></dd></div>)}</dl>
          :<p>此工作区目前没有可自定义的快捷键。</p>}
        <p>这里列出工作台现有键盘操作，不会更改快捷键。</p>
      </>;
      case 'languages':return <><div class="rwsettings-row"><strong>界面语言</strong><span>简体中文</span></div><p>英文保留在参考导航名称和扑克术语中；暂不提供整站语言切换。</p></>;
      case 'insider':return <p>本机版本不连接 Insider 会员或活动服务。</p>;
    }
  }
  return ()=><div class="rwsettings-root">
    <details class="rwsettings-disclosure" mix={[
      ref(el=>{disclosure=el;}),
      on('keydown',e=>{if(e.key==='Escape'&&disclosure?.hasAttribute('open')){e.stopPropagation();e.preventDefault();closeMenu(true);}}),
      on('focusout',e=>{if(e.relatedTarget instanceof Node&&!disclosure?.contains(e.relatedTarget))closeMenu();}),
    ]}>
      <summary class="rwn-local rwsettings-trigger" aria-label="个人菜单" title="离线工作区设置" mix={ref(el=>{control=el;})}><i/><PersonIcon/></summary>
      <div class="rwsettings-menu grid" aria-label="个人菜单选项">
        {settingsMenu.map(([key,label])=><button type="button" key={key} aria-haspopup="dialog" mix={on('click',()=>{void open(key);})}>{label}</button>)}
        <button type="button" disabled title="离线工作区没有账户可退出">Log Out</button>
      </div>
    </details>
    <dialog id="rwn-settings" class="rwsettings-drawer" aria-labelledby="rwn-settings-title" mix={[
      ref(el=>{dialog=el;}),
      on('close',closed),
      on('click',e=>{if(e.target===e.currentTarget)dialog?.close();}),
    ]}>
      <div class="rwsettings-body">
        <header class="rwsettings-heading flex items-center justify-between"><h2 id="rwn-settings-title">Settings</h2>
          <button type="button" aria-label="关闭设置" data-settings-close="" mix={on('click',()=>dialog?.close())}>×</button>
        </header>
        <div class="rwsettings-content grid">
          <nav class="rwsettings-nav" aria-label="设置分类">
            {settingsSections.map(([key,label])=><button type="button" key={key} aria-current={section===key?'true':undefined} mix={on('click',()=>select(key))}>{label}</button>)}
          </nav>
          <section class="rwsettings-panel" aria-labelledby="rwn-settings-section">
            <h3 id="rwn-settings-section">{settingsSections.find(([key])=>key===section)?.[1]}</h3>
            {panel()}
          </section>
        </div>
      </div>
    </dialog>
  </div>;
});
