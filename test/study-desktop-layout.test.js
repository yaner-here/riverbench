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
  expect(desktop).toMatch(/#studyClassic\[data-compact-matrix\] \.detail\s*\{[^}]*grid-area: 3 \/ 2[^}]*margin-top/);
  expect(css.replace(desktop,'')).not.toContain('calc(100dvh - 133px)');
});
