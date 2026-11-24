import {createController} from 'remix/router';
import type {AppContext} from '../router.ts';
import {getCspNonce} from 'remix/middleware/csp';
import {assets} from '../assets.ts';
import {routes} from '../routes.ts';
import {WorkbenchDocument,type WorkbenchPage} from '../ui/document.tsx';

const sections={
  study:new Set(['study','reports','plans','coaching','spot','guide']),
  practice:new Set(['play','trainer','range','sessions','stats','drills','hands','guide','connected','tree-history']),
  analyze:new Set(['hands','results','stats','reports','uploads','guide']),
};
async function page(context:AppContext, page:WorkbenchPage, subpage?:string){
  const scriptEntry=await assets.getScriptEntry('app/client/runtime.ts');
  return context.render(<WorkbenchDocument page={page} subpage={subpage} nonce={getCspNonce(context)} scriptEntry={scriptEntry}/>,{
    headers:{'Cache-Control':'no-cache'},
  });
}
const missing=()=>new Response('Not Found',{status:404});
export const pagesController=createController(routes.pages,{actions:{
  home:context=>page(context,'study'),
  play:context=>page(context,'home'),
  study:context=>page(context,'study'),
  studySection:context=>sections.study.has(context.params.section)?page(context,'study',context.params.section):missing(),
  practice:context=>page(context,'practice'),
  practiceSection:context=>sections.practice.has(context.params.section)?page(context,'practice',context.params.section):missing(),
  analyze:context=>page(context,'analyze'),
  analyzeSection:context=>sections.analyze.has(context.params.section)?page(context,'analyze',context.params.section):missing(),
  tools:context=>page(context,'tools'),
}});
