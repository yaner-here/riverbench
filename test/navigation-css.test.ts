import { test,expect } from 'bun:test';

test('built navigation CSS keeps phone routes above the overlay and caps menus in the live viewport',async()=>{
  // This is the output application routes serve, not a mock style.
  const css=await Bun.file(new URL('../public/.generated/workbench.css',import.meta.url)).text();
  const mobile=css.split('@media (max-width:767px)').at(-1);
  expect(mobile).not.toBe(css);
  expect(mobile).toMatch(/\.rwn\.top\{--rwn-compact-height:85px;height:var\(--rwn-compact-height\)/);
  expect(mobile).toMatch(/\.rwn-links\{grid-area:2\/1\/3\/4;[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  expect(mobile).toContain('.rwn-overlay{top:var(--rwn-compact-height)');
  expect(mobile).toMatch(/\.rwn-panel\{[^}]*100dvh[^}]*var\(--rwn-compact-height\)[^}]*overflow:auto/);
  expect(mobile).toMatch(/\.rwn \.rwsettings-menu\{[^}]*overflow:auto/);
  expect(css).toContain('.rwn-group:nth-child(4)>.rwn-trigger{width:73px}');
});


test('touch and compact layouts add a separate hit target without sizing the desktop groups',async()=>{
  const css=await Bun.file(new URL('../public/.generated/workbench.css',import.meta.url)).text();
  expect(css).toContain('.rwn-group{display:contents}');
  expect(css).toMatch(/\.rwn-disclosure\{[^}]*display:none(?:;|\})/);
  expect(css).toMatch(/@media \(max-width:767px\),\(pointer:coarse\)\{/);
  expect(css).toMatch(/\.rwn-disclosure\{(?=[^}]*display:grid)(?=[^}]*flex:0 0 28px)(?=[^}]*height:40px)[^}]*\}/);
});
