import {createController} from 'remix/router';
import {resolve} from 'node:path';
import {assets,rootDir} from '../assets.ts';
import {routes} from '../routes.ts';

async function file(path:string, type?:string){
  const asset=Bun.file(resolve(rootDir,path));
  if(!await asset.exists())return new Response('Not Found',{status:404});
  return new Response(asset,{headers:{'Content-Type':type??asset.type,'Cache-Control':'no-cache'}});
}
export const assetsController=createController(routes.assets,{actions:{
  styles:()=>file('public/.generated/workbench.css','text/css; charset=utf-8'),
  module:async ({request})=>(await assets.fetch(request))??new Response('Not Found',{status:404}),
  poker:()=>file('src/poker.js','text/javascript; charset=utf-8'),
  history:()=>file('src/history.js','text/javascript; charset=utf-8'),
}});
