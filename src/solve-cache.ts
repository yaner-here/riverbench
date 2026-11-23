import {Database} from 'bun:sqlite';
import {statSync} from 'node:fs';

type StoredResult=string|Uint8Array;
const decoder=new TextDecoder('utf-8',{fatal:true});
const encoder=new TextEncoder();
// Count storage bytes, not characters, without reading each result payload.
const bytes='octet_length(result)';

export function parseCacheBudget(value:string|undefined){
  if(value===undefined)return undefined;
  const limit=Number(value);
  if(!/^\d+$/.test(value)||!Number.isSafeInteger(limit))throw Error('GTO_CACHE_MAX_BYTES must be a nonnegative safe integer.');
  return limit;
}

const emptyUsage={rows:0,payloadBytes:0,textRows:0,textBytes:0,zstdRows:0,zstdBytes:0};

function fileBytes(path:string){
  try{return statSync(path).size;}
  catch(e){
    if((e as NodeJS.ErrnoException).code==='ENOENT')return null;
    throw e;
  }
}

/** Apparent file lengths; these separate stats are not an atomic filesystem snapshot. */
export function readSolveCacheFileSizes(path:string){
  if(path===':memory:')return null;
  const mainBytes=fileBytes(path);
  const journalBytes=fileBytes(path+'-journal')??0;
  const walBytes=fileBytes(path+'-wal')??0;
  const shmBytes=fileBytes(path+'-shm')??0;
  return {mainBytes,journalBytes,walBytes,shmBytes,totalBytes:mainBytes===null?null:mainBytes+journalBytes+walBytes+shmBytes};
}

/** Read payloads only; indexes, free pages, WAL, and other tables are not counted. */
export function readSolveCacheStats(path:string){
  // Another process cannot observe the server's private :memory: connection.
  if(path===':memory:')return null;
  const db=new Database(path,{readonly:true});
  try{
    if(!db.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='solves'").get())return {...emptyUsage};
    return db.query<typeof emptyUsage,[]>('SELECT COUNT(*) AS rows, COALESCE(SUM('+bytes+'),0) AS payloadBytes, '+
      "COUNT(CASE WHEN typeof(result)='text' THEN 1 END) AS textRows, COALESCE(SUM(CASE WHEN typeof(result)='text' THEN "+bytes+
      " END),0) AS textBytes, COUNT(CASE WHEN typeof(result)='blob' THEN 1 END) AS zstdRows, COALESCE(SUM(CASE WHEN typeof(result)='blob' THEN "+
      bytes+' END),0) AS zstdBytes FROM solves').get()!;
  }finally{db.close();}
}

export function createSolveCache(path:string,{maxBytes=parseCacheBudget(process.env.GTO_CACHE_MAX_BYTES)}:{maxBytes?:number}={}){
  if(maxBytes!==undefined&&(!Number.isSafeInteger(maxBytes)||maxBytes<0))throw Error('Invalid solver cache byte budget.');
  const db=new Database(path);
  // Existing installs declare result TEXT (not STRICT). SQLite still stores byte
  // bindings as BLOB. Storage class is the codec tag: TEXT = JSON, BLOB = Zstd JSON.
  db.exec('CREATE TABLE IF NOT EXISTS solves (k TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);');
  if(maxBytes!==undefined&&maxBytes>0)db.exec('CREATE INDEX IF NOT EXISTS solves_lru ON solves(at,k);');
  const total=db.query<{bytes:number},[]>('SELECT COALESCE(SUM('+bytes+'),0) AS bytes FROM solves');
  const get=db.query<{result:StoredResult},[string]>('SELECT result FROM solves WHERE k=?1');
  const put=db.query<unknown,[string,StoredResult,number]>('INSERT OR REPLACE INTO solves (k,result,at) VALUES (?1,?2,?3);');
  const trimRows=db.query('DELETE FROM solves WHERE k IN (SELECT k FROM solves ORDER BY at DESC,k DESC LIMIT -1 OFFSET 128);');
  const touch=db.query<unknown,[string,number]>(
    'UPDATE solves SET at = MAX(?2, (SELECT COALESCE(MAX(at),0)+1 FROM solves)) WHERE k=?1');
  const trimBytes=db.query<unknown,[number]>(
    'DELETE FROM solves WHERE k IN (SELECT k FROM (SELECT k, SUM('+bytes+
    ') OVER (ORDER BY at DESC,k DESC ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS retained FROM solves) WHERE retained>?1)');
  const nextAt=db.query<{at:number},[number]>('SELECT MAX(?1, COALESCE(MAX(at),0)+1) AS at FROM solves');
  const write=db.transaction((key:string,value:StoredResult)=>{
    const now=Date.now();
    if(maxBytes===undefined){
      put.run(key,value,now);
      trimRows.run();
    }else{
      put.run(key,value,nextAt.get(now)!.at);
      if(total.get()!.bytes>maxBytes)trimBytes.run(maxBytes);
    }
  });
  return function cached<C,R>(id:string,cfg:C,solve:(cfg:C)=>R){
    const key=new Bun.CryptoHasher('sha256').update(JSON.stringify([id,cfg])).digest('hex');
    const row=get.get(key);
    if(row){
      const serialized=typeof row.result==='string'?row.result:decoder.decode(Bun.zstdDecompressSync(row.result));
      const result=JSON.parse(serialized) as R;
      if(maxBytes!==undefined&&maxBytes>0)touch.run(key,Date.now());
      return {result,cacheHit:true};
    }
    const result=solve(cfg);
    if(maxBytes===0)return {result,cacheHit:false};
    const serialized=JSON.stringify(result);
    const raw=encoder.encode(serialized);
    const compressed=Bun.zstdCompressSync(raw);
    const small=compressed.byteLength<raw.byteLength;
    if(maxBytes===undefined||Math.min(compressed.byteLength,raw.byteLength)<=maxBytes)
      write.immediate(key,small?compressed:serialized);
    return {result,cacheHit:false};
  };
}
