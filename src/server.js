import {Database} from 'bun:sqlite';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {normalize,solve,version} from './solver.js';
import {equity,icm} from './poker.js';
import {solveTree,normalizeTree,version as treeVersion} from './solver-tree.js';
import {solveTurn,normalizeTurn,version as turnVersion} from './solver-turn.js';
import {turnPosterior} from './turn-posterior.js';
import {studyStreet} from './street.js';
import {analyzeHistory,analyzerSample} from './analyzer.js';
const root=join(import.meta.dir,'../public');
const db=new Database(process.env.GTO_DB||join(import.meta.dir,'../research.sqlite'));
db.exec('CREATE TABLE IF NOT EXISTS solves (k TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);');
let solveQuery=db.query('SELECT result FROM solves WHERE k=?1');
const save=db.query('INSERT OR REPLACE INTO solves (k,result,at) VALUES (?1,?2,?3);');
const trim=db.query('DELETE FROM solves WHERE k IN (SELECT k FROM solves ORDER BY at DESC,k DESC LIMIT -1 OFFSET 128);');
const json=(obj,n=200)=>Response.json(obj,{status:n,headers:{'Cache-Control':'no-store'}});
const portArg=process.argv.indexOf('--port');
const port=Number((portArg>=0?process.argv[portArg+1]:undefined)??process.env.PORT??3150);
if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid local port.');
const server=Bun.serve({
  hostname:'127.0.0.1',port,maxRequestBodySize:2*1024*1024,
  async fetch(req){
    const {pathname}=new URL(req.url);
    if(req.method==='POST'){
      if(![ '/api/solve','/api/solve-tree','/api/solve-turn','/api/turn-posterior','/api/equity','/api/icm', '/api/study', '/api/analyze' ].includes(pathname))return json({error:'未找到该接口。'},404);
      try{
        if(req.headers.get('origin')&&req.headers.get('origin')!==new URL(req.url).origin)return json({error:'拒绝跨站请求。'},403);
        const data=await req.json();
        if(!data||typeof data!=='object'||Array.isArray(data))throw Error('需要 JSON 对象。');
        if(pathname==='/api/study')return json(studyStreet(data));
        if(pathname==='/api/analyze')return json(analyzeHistory(data));
        if(pathname==='/api/equity')return json(equity(data));
        if(pathname==='/api/icm')return json({awards:icm(data)});
        const posterior=pathname==='/api/turn-posterior';
        const tree=pathname==='/api/solve-tree', turn=pathname==='/api/solve-turn'||posterior;
        const cfg=(turn?normalizeTurn:tree?normalizeTree:normalize)(posterior?data.config:data), key=new Bun.CryptoHasher('sha256').update(JSON.stringify([turn?turnVersion:tree?treeVersion:version,cfg])).digest('hex');
        const prev=solveQuery.get(key);
        let result;
        if(prev)result=JSON.parse(prev.result);
        else{result=(turn?solveTurn:tree?solveTree:solve)(cfg);save.run(key,JSON.stringify(result),Date.now());trim.run();}
        if(posterior)return json(turnPosterior(result,data.nodeId,{limit:data.limit,oop:data.oop,ip:data.ip,pair:data.pair,sample:data.sample}));
        return json({...result,cacheHit:!!prev});
      }catch(e){return json({error:e.message??'请求失败。'},400);}
    }
    if(req.method!=='GET'&&req.method!=='HEAD')return json({error:'不支持此请求方式。'},405);
    if(pathname==='/api/analyze-sample')return json(analyzerSample);
    if(pathname==='/api/health')return json({ok:true,solver:version,treeSolver:treeVersion,turnSolver:turnVersion,local:true});
    const file=pathname==='/'?'index.html':pathname==='/poker.js'?'../src/poker.js':pathname==='/history.js'?'../src/history.js':/^\/[a-zA-Z0-9._-]+$/.test(pathname)?pathname.slice(1):null;
    if(!file||!existsSync(join(root,file)))return new Response('Not Found',{status:404});
    const body=Bun.file(join(root,file));
    return new Response(req.method==='HEAD'?null:body,{headers:{'Content-Type':body.type,'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}});
  }
});
console.log(`River Workbench: http://${server.hostname}:${server.port}`);
