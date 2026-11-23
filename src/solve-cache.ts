import {Database} from 'bun:sqlite';

type StoredResult=string|Uint8Array;
const decoder=new TextDecoder('utf-8',{fatal:true});

export function createSolveCache(path:string){
  const db=new Database(path);
  // Existing installs declare result TEXT (not STRICT). SQLite still stores byte
  // bindings as BLOB. Storage class is the codec tag: TEXT = JSON, BLOB = Zstd JSON.
  db.exec('CREATE TABLE IF NOT EXISTS solves (k TEXT PRIMARY KEY, result TEXT NOT NULL, at INTEGER NOT NULL);');
  const get=db.query<{result:StoredResult},[string]>('SELECT result FROM solves WHERE k=?1');
  const put=db.query<unknown,[string,StoredResult,number]>('INSERT OR REPLACE INTO solves (k,result,at) VALUES (?1,?2,?3);');
  const trim=db.query('DELETE FROM solves WHERE k IN (SELECT k FROM solves ORDER BY at DESC,k DESC LIMIT -1 OFFSET 128);');
  return function cached<C,R>(id:string,cfg:C,solve:(cfg:C)=>R){
    const key=new Bun.CryptoHasher('sha256').update(JSON.stringify([id,cfg])).digest('hex');
    const row=get.get(key);
    if(row){
      const serialized=typeof row.result==='string'?row.result:decoder.decode(Bun.zstdDecompressSync(row.result));
      return {result:JSON.parse(serialized) as R,cacheHit:true};
    }
    const result=solve(cfg);
    const serialized=JSON.stringify(result);
    const raw=new TextEncoder().encode(serialized);
    const compressed=Bun.zstdCompressSync(raw);
    put.run(key,compressed.byteLength<raw.byteLength?compressed:serialized,Date.now());
    trim.run();
    return {result,cacheHit:false};
  };
}
