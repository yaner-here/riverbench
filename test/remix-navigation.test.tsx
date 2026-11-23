/** @jsxImportSource remix/component */
import { test, expect } from 'bun:test';
import { renderToString } from 'remix/component/server';
import { WorkbenchNavigation, WorkbenchHome, routeHref } from '../app/client/navigation.tsx';

const resolveClientEntry=async (_id:string, component:Function)=>({
  href:'/test/navigation.js', exportName:component.name, importMap:{imports:{}}, preloads:[],
});

test('Remix SSR owns the top nav, selected link and no-script fallback routes',async()=>{
  const html=await renderToString(<WorkbenchNavigation page="practice" subpage="sessions"/>,{resolveClientEntry});
  expect(html).toContain('<header');
  expect(html).toContain('href="/study/study"');
  expect(html).toContain('href="/play"');
  expect(html).toContain('href="/tools"');
  expect(html).toMatch(/href="\/practice\/trainer"[^>]*aria-current="page"/);
  expect(html).not.toMatch(/href="\/analyze\/hands"[^>]*aria-current="page"/);
  expect(html).toContain('aria-expanded="false"');
});
test('Remix SSR renders every Play shortcut as an actual URL',async()=>{
  const html=await renderToString(<WorkbenchHome/>,{resolveClientEntry});
  expect(html).toContain('Practice Poker');
  for(const [page,sub] of [['practice','trainer'],['practice','range'],['practice','drills'],['study','study'],['analyze','hands'],['practice','sessions']] as const){
    expect(html).toContain('href="'+routeHref(page,sub)+'"');
  }
  expect(html).toContain('Your training stats');
});
