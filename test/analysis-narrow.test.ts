import { expect, test } from 'bun:test';

test('phone Analysis expands its filter inline without removing desktop positioning or table scroll',async()=>{
  const css=await Bun.file(new URL('../public/.generated/workbench.css',import.meta.url)).text();
  // Find the Analysis block itself; unrelated components may share 600px.
  const phone=css.split('@media (max-width:600px)').slice(1).find(block=>block.startsWith('{#analyze .analyze-grid{'))??'';
  expect(phone).not.toBe('');
  expect(phone).toMatch(/#analyze \.analysis-rail\{[^}]*repeat\(5,minmax\(0,1fr\)\)[^}]*position:static/);
  expect(phone).toMatch(/#analysisFilters\{[^}]*width:auto[^}]*position:static/);
  expect(phone).toContain('#analysisFilterClose{display:inline-block}');
  expect(css).toMatch(/#analysisFilters\{[^}]*position:absolute;top:40px/);
  for(const name of ['hands','stats']){
    expect(css).toMatch(new RegExp('\\.analysis-'+name+'-table\\{[^}]*overflow:auto'));
  }
});

test('both Analysis entry points put the filter immediately after its toolbar in reading order',async()=>{
  const {router}=await import('../app/router.ts');
  for(const view of ['hands','stats']){
    const res=await router.fetch(new Request('http://127.0.0.1/analyze/'+view));
    expect(res.status).toBe(200);
    const html=await res.text();
    assertFilterOrder(html);
  }
  assertFilterOrder(await Bun.file(new URL('../public/index.html',import.meta.url)).text());
});

function assertFilterOrder(html:string){
  const ids=['toggleAnalysisFilters','analysisFilters','analysisStatus','clearFilters','analysisFilterClose','analysisRows'];
  const positions=ids.map(id=>html.indexOf('id="'+id+'"'));
  expect(positions.every(pos=>pos>=0)).toBe(true);
  expect(positions).toEqual([...positions].sort((a,b)=>a-b));
  expect(html).toContain('aria-controls="analysisFilters"');
}

test('phone replay scopes touch-sized four-column controls and sticky-header clearance to replay',async()=>{
  const css=await Bun.file(new URL('../public/.generated/workbench.css',import.meta.url)).text();
  const phone=css.split('@media (max-width:600px)').slice(1).find(block=>block.startsWith('{.analysis-replay-sidecar{'))??'';
  expect(phone).not.toBe('');
  expect(phone).toMatch(/\.analysis-replay-steps,\.analysis-replay-streets\{[^}]*repeat\(4,minmax\(0,1fr\)\)/);
  expect(phone).toMatch(/\.analysis-replay-hero\{[^}]*repeat\(2,minmax\(0,1fr\)\)/);
  expect(phone).toMatch(/\.analysis-replay-steps button,\.analysis-replay-streets button,\.analysis-replay-heading button,\.analysis-replay-hero button\{[^}]*min-height:44px[^}]*scroll-margin-block-start:100px|\.analysis-replay-steps button,\.analysis-replay-streets button,\.analysis-replay-heading button,\.analysis-replay-hero button\{[^}]*scroll-margin-block-start:100px[^}]*min-height:44px/);
});
