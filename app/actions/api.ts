import {Database} from 'bun:sqlite';
import {join} from 'node:path';
import {createController} from 'remix/router';
import {rootDir} from '../assets.ts';
import {routes} from '../routes.ts';
import {normalize,solve,version} from '../../src/solver.js';
import {normalizeTree,solveTree,version as treeVersion} from '../../src/solver-tree.js';
import {normalizeTurn,solveTurn,version as turnVersion} from '../../src/solver-turn.js';
import {turnPosterior} from '../../src/turn-posterior.js';
import {equity,icm} from '../../src/poker.js';
import {studyStreet} from '../../src/street.js';
import {analyzeHistory,analyzerSample} from '../../src/analyzer.js';

const db=new Database(process.env.GTO_DB||join(rootDir,'research.sqlite'));
db.exec('CREATE TABLE IF NOT EXISTS solves (k TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);');
const getCache=db.query<{result:string},[string]>('SELECT result FROM solves WHERE k=?1');
const putCache=db.query('INSERT OR REPLACE INTO solves (k,result,at) VALUES (?1,?2,?3);');
const trim=db.query('DELETE FROM solves WHERE k IN (SELECT k FROM solves ORDER BY at DESC,k DESC LIMIT -1 OFFSET 128);');
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
function cached<C,R>(id:string,cfg:C,solve:(cfg:C)=>R){
  const key=new Bun.CryptoHasher('sha256').update(JSON.stringify([id,cfg])).digest('hex');
  const row=getCache.get(key);
  if(row)return {result:JSON.parse(row.result) as R,cacheHit:true};
  const result=solve(cfg);putCache.run(key,JSON.stringify(result),Date.now());trim.run();
  return {result,cacheHit:false};
}
type JsonObject=Record<string,any>;
function action(run:(body:JsonObject)=>unknown) {
  return async ({request}:{request:Request})=>{
    try{
      const origin=request.headers.get('origin');
      if(origin&&origin!==new URL(request.url).origin)return json({error:'拒绝跨站请求。'},403);
      const data:unknown=await request.json();
      if(!data||typeof data!=='object'||Array.isArray(data))throw Error('需要 JSON 对象。');
      return json(run(data as JsonObject));
    }catch(e){return json({error:e instanceof Error?e.message:'请求失败。'},400);}
  };
}
const reply=<R extends object>(r:{result:R,cacheHit:boolean})=>({...r.result,cacheHit:r.cacheHit});
export const apiController=createController(routes.api,{actions:{
  health:()=>json({ok:true,solver:version,treeSolver:treeVersion,turnSolver:turnVersion,local:true}),
  analyzerSample:()=>json(analyzerSample),
  solve:action(v=>reply(cached(version,normalize(v),solve))),
  solveTree:action(v=>reply(cached(treeVersion,normalizeTree(v),solveTree))),
  solveTurn:action(v=>reply(cached(turnVersion,normalizeTurn(v),solveTurn))),
  turnPosterior:action(v=>{
    const {result}=cached(turnVersion,normalizeTurn(v.config),solveTurn);
    const request={limit:v.limit,oop:v.oop,ip:v.ip,pair:v.pair,sample:v.sample};
    return turnPosterior(result,v.nodeId,request);
  }),
  study:action(v=>studyStreet(v)),
  analyze:action(v=>analyzeHistory(v)),
  equity:action(v=>equity(v as Parameters<typeof equity>[0])),
  icm:action(v=>({awards:icm(v as Parameters<typeof icm>[0])})),
}});
