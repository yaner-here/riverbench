/** @jsxImportSource remix/component */
import { expect, test } from 'bun:test';
import { renderToStream } from 'remix/component/server';
import { WorkbenchNavigation } from '../app/ui/public/navigation.tsx';
import { defaultAppearance, parseAppearance, settingsMenu, settingsSections } from '../app/ui/public/settings-model.ts';

test('profile and drawer expose the observed section order without opening by default',async()=>{
  const resolveClientEntry=async (_id:string, component:{name:string})=>({
    href:'/test/navigation.js', exportName:component.name, importMap:{imports:{}}, preloads:[],
  });
  const html=await new Response(renderToStream(<WorkbenchNavigation page="study"/>,{resolveClientEntry})).text();
  const profile=html.match(/<details class="rwsettings-disclosure"[^>]*>(.*?)<\/details>/s);
  expect(profile?.[0]).toBeDefined();
  expect(profile?.[0]).not.toMatch(/^<details[^>]*\sopen\b/);
  expect(profile?.[1]).toContain('aria-label="个人菜单"');
  expect(Array.from(profile?.[1].matchAll(/<button[^>]*>([^<]*)<\/button>/g)??[],m=>m[1]))
    .toEqual([...settingsMenu.map(([,name])=>name),'Log Out']);
  expect(profile?.[1]).toMatch(/<button[^>]*disabled[^>]*>Log Out/);
  const drawer=html.match(/<dialog id="rwn-settings"[^>]*>(.*?)<\/dialog>/s);
  expect(drawer?.[0]).not.toMatch(/^<dialog[^>]*\sopen\b/);
  expect(drawer?.[0]).toContain('aria-labelledby="rwn-settings-title"');
  const nav=drawer?.[1].match(/<nav[^>]*aria-label="设置分类"[^>]*>(.*?)<\/nav>/s)?.[1];
  expect(Array.from(nav?.matchAll(/<button[^>]*>([^<]*)<\/button>/g)??[],m=>m[1]))
    .toEqual(settingsSections.map(([,name])=>name));
  expect(nav).toMatch(/<button[^>]*aria-current="true">Account<\/button>/);
  expect(html).toContain('href="/tools"');
});

test('appearance profile accepts exactly the supported model and rejects injected or partial data',()=>{
  const fixture=defaultAppearance();
  fixture.theme='light';
  fixture.colors.call='#ABCDEF';
  expect(parseAppearance(JSON.stringify(fixture))).toEqual({...fixture,colors:{...fixture.colors,call:'#abcdef'}});
  expect(parseAppearance(JSON.stringify({...fixture,theme:'sepia'}))).toBeNull();
  expect(parseAppearance(JSON.stringify({...fixture,version:2}))).toBeNull();
  expect(parseAppearance(JSON.stringify({...fixture,sendTo:'https://example.com'}))).toBeNull();
  expect(parseAppearance(JSON.stringify({...fixture,colors:{...fixture.colors,call:'url(example)'}}))).toBeNull();
  expect(parseAppearance(JSON.stringify({...fixture,colors:{call:'#abcdef'}}))).toBeNull();
  expect(parseAppearance(JSON.stringify({...fixture,colors:{...fixture.colors,pog:'#abcdef'}}))).toBeNull();
  expect(parseAppearance(' '.repeat(8193)+JSON.stringify(fixture))).toBeNull();
  expect(defaultAppearance().colors.call).not.toBe(fixture.colors.call);
});

test('replay arrow preference alone persists in local storage, defaults on, and handles stale values',async()=>{
  const {loadReplayArrowKeys,saveReplayArrowKeys,replayArrowKeysKey}=await import('../app/ui/public/settings-hotkeys.ts');
  const values=new Map<string,string>();
  const storage={
    getItem:(key:string)=>values.get(key)??null,
    setItem:(key:string,value:string)=>values.set(key,value),
  };
  expect(loadReplayArrowKeys(storage)).toBe(true);
  saveReplayArrowKeys(storage,false);
  expect(loadReplayArrowKeys(storage)).toBe(false);
  expect([...values.keys()]).toEqual([replayArrowKeysKey]);
  saveReplayArrowKeys(storage,true);
  expect(loadReplayArrowKeys(storage)).toBe(true);
  values.set(replayArrowKeysKey,'invalid');
  expect(loadReplayArrowKeys(storage)).toBe(true);
});


test('Classic action-line setting persists independently of Analyze and defaults enabled',async()=>{
  const {loadReplayArrowKeys,saveReplayArrowKeys,loadStudyActionRailKeys,saveStudyActionRailKeys,studyActionRailKeysKey}=await import('../app/ui/public/settings-hotkeys.ts');
  const values=new Map<string,string>();
  const storage={
    getItem:(key:string)=>values.get(key)??null,
    setItem:(key:string,value:string)=>values.set(key,value),
  };
  expect(loadStudyActionRailKeys(storage)).toBe(true);
  saveStudyActionRailKeys(storage,false);
  expect(loadStudyActionRailKeys(storage)).toBe(false);
  expect(loadReplayArrowKeys(storage)).toBe(true);
  saveReplayArrowKeys(storage,false);
  saveStudyActionRailKeys(storage,true);
  expect(loadStudyActionRailKeys(storage)).toBe(true);
  expect(loadReplayArrowKeys(storage)).toBe(false);
  values.set(studyActionRailKeysKey,'obsolete');
  expect(loadStudyActionRailKeys(storage)).toBe(true);
});
