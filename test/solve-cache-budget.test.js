import {Database} from 'bun:sqlite';
import {expect,test} from 'bun:test';
import {mkdtempSync,rmSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSolveCache,parseCacheBudget,readSolveCacheStats,readSolveCacheFileSizes} from '../src/solve-cache.ts';

const key=cfg=>new Bun.CryptoHasher('sha256').update(JSON.stringify(['fixture',cfg])).digest('hex');
const value='你好';
const payload=JSON.stringify(value);
const len=Buffer.byteLength(payload);
const fail=()=>{throw Error('cache miss');};
function localDb(run){
  const dir=mkdtempSync(join(tmpdir(),'rw-cache-budget-'));
  try{return run(join(dir,'cache.sqlite'));}finally{rmSync(dir,{recursive:true,force:true});}
}
function seed(path,configs){
  const db=new Database(path);
  try{
    db.exec('CREATE TABLE solves (k TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);');
    db.exec("CREATE TABLE training (x TEXT); INSERT INTO training VALUES ('fixture');");
    for(const cfg of configs)db.query('INSERT INTO solves VALUES (?,?,?)').run(key(cfg),payload,Date.now()+1e9);
    db.exec('UPDATE solves SET at=2000000000000');
  }finally{db.close();}
}

test('legacy bytes and deterministic tied LRU survive restarts; touch outranks same-time entries',()=>localDb(path=>{
  const [lowest,middle,highest]=['a','b','c'].sort((a,b)=>key(a).localeCompare(key(b)));
  seed(path,[lowest,middle,highest]);
  const cache=createSolveCache(path,{maxBytes:3*len});
  expect(readSolveCacheStats(path)).toEqual({rows:3,payloadBytes:3*len,textRows:3,textBytes:3*len,zstdRows:0,zstdBytes:0});
  expect(cache('fixture',lowest,fail)).toEqual({result:value,cacheHit:true});
  expect(cache('fixture','new',()=>value)).toEqual({result:value,cacheHit:false});
  const openAgain=createSolveCache(path,{maxBytes:3*len});
  for(const cfg of [lowest,highest,'new'])expect(openAgain('fixture',cfg,fail).cacheHit).toBe(true);
  expect(()=>openAgain('fixture',middle,fail)).toThrow('cache miss');
  expect(readSolveCacheStats(path).payloadBytes).toBe(3*len);
  const db=new Database(path,{readonly:true});
  try{expect(db.query('SELECT x FROM training').get()).toEqual({x:'fixture'});}finally{db.close();}
}));

test('oversized solve remains available without evicting; cap counts compressed payload',()=>localDb(path=>{
  const compressible='x'.repeat(1600);
  const blobBytes=Bun.zstdCompressSync(Buffer.from(JSON.stringify(compressible))).byteLength;
  seed(path,['legacy']);
  const budget=blobBytes+len;
  const cache=createSolveCache(path,{maxBytes:budget});
  expect(cache('fixture','large',()=>compressible)).toEqual({result:compressible,cacheHit:false});
  expect(cache('fixture','large',fail)).toEqual({result:compressible,cacheHit:true});
  const excessive=Array.from({length:200},(_,i)=>key(i)).join('');
  expect(cache('fixture','too-big',()=>excessive)).toEqual({result:excessive,cacheHit:false});
  expect(()=>cache('fixture','too-big',fail)).toThrow('cache miss');
  expect(cache('fixture','legacy',fail).cacheHit).toBe(true);
  expect(readSolveCacheStats(path)).toEqual({rows:2,payloadBytes:budget,textRows:1,textBytes:len,zstdRows:1,zstdBytes:blobBytes});
  const stats=Bun.spawnSync([process.execPath,'scripts/cache-stats.ts'],{cwd:join(import.meta.dir,'..'),env:{...process.env,GTO_DB:path,GTO_CACHE_MAX_BYTES:String(budget)}});
  expect(stats.exitCode).toBe(0);
  expect(JSON.parse(stats.stdout.toString())).toEqual({...readSolveCacheStats(path),maxBytes:budget,files:readSolveCacheFileSizes(path)});
}));

test('byte cap is explicit and replaces the row limit; zero creates no new cached entries',()=>localDb(path=>{
  const configs=Array.from({length:132},(_,i)=>i);
  seed(path,configs);
  const uncached=createSolveCache(path,{maxBytes:0});
  expect(uncached('fixture',0,fail).cacheHit).toBe(true);
  expect(uncached('fixture',500,()=>value).cacheHit).toBe(false);
  expect(readSolveCacheStats(path).rows).toBe(132);
  const capped=createSolveCache(path,{maxBytes:200*len});
  expect(capped('fixture',501,()=>value).cacheHit).toBe(false);
  expect(readSolveCacheStats(path).rows).toBe(133);
  expect(parseCacheBudget(undefined)).toBeUndefined();
  expect(parseCacheBudget('5368709120')).toBe(5368709120);
  for(const invalid of ['-1','1.5','','5 GiB','9007199254740992'])
    expect(()=>parseCacheBudget(invalid)).toThrow('GTO_CACHE_MAX_BYTES');
}));

test('physical lengths cover SQLite sidecars, disappearance, and private memory',()=>localDb(path=>{
  seed(path,['legacy']);
  const mainBytes=statSync(path).size;
  expect(readSolveCacheFileSizes(path)).toEqual({mainBytes,journalBytes:0,walBytes:0,shmBytes:0,totalBytes:mainBytes});
  writeFileSync(path+'-journal',Buffer.alloc(11));
  writeFileSync(path+'-wal',Buffer.alloc(22));
  writeFileSync(path+'-shm',Buffer.alloc(33));
  expect(readSolveCacheFileSizes(path)).toEqual({mainBytes,journalBytes:11,walBytes:22,shmBytes:33,totalBytes:mainBytes+66});
  rmSync(path+'-wal');rmSync(path);
  expect(readSolveCacheFileSizes(path)).toEqual({mainBytes:null,journalBytes:11,walBytes:0,shmBytes:33,totalBytes:null});
  expect(readSolveCacheFileSizes(':memory:')).toBeNull();
  expect(readSolveCacheStats(':memory:')).toBeNull();
  const stats=Bun.spawnSync([process.execPath,'scripts/cache-stats.ts'],{cwd:join(import.meta.dir,'..'),env:{...process.env,GTO_DB:':memory:'}});
  expect(stats.exitCode).toBe(0);
  expect(JSON.parse(stats.stdout.toString())).toMatchObject({rows:null,payloadBytes:null,files:null});
}));
