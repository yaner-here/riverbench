import {join} from 'node:path';
import {csp} from 'remix/middleware/csp';
import {render} from 'remix/middleware/render';
import {staticFiles} from 'remix/middleware/static';
import {createRouter,type RouterContext} from 'remix/router';
import {assets,rootDir} from './assets.ts';
import {routes} from './routes.ts';
import {apiController} from './actions/api.ts';
import {pagesController} from './actions/pages.tsx';
import {assetsController} from './actions/assets.ts';

const legacyBrowserModules=new Set(['app.js','analysis-stats.js','nav-ui.js','practice.js','tree-study.js','turn-study.js','flop-study.js','turn-session-ui.js','turn-session-engine.js']);
export const router=createRouter({middleware:[
  staticFiles(join(rootDir,'public'),{
    index:false,cacheControl:'no-cache',
    filter:path=>legacyBrowserModules.has(path.replace(/^\//,'')),
  }),
  csp({policy:({nonce})=>({
    defaultSrc:["'self'"],scriptSrc:["'self'",`'nonce-${nonce}'`],styleSrc:["'self'","'unsafe-inline'"],connectSrc:["'self'"],
    frameAncestors:["'none'"],objectSrc:["'none'"],baseUri:["'none'"],formAction:["'self'"],
  })}),
  render({assets}),
]});
export type AppContext=RouterContext<typeof router>;
declare module 'remix' { interface RouterTypes { context:AppContext } }

router.map(routes.pages,pagesController);
router.map(routes.api,apiController);
router.map(routes.assets,assetsController);
