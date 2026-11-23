import {join} from 'node:path';
import {parseCacheBudget,readSolveCacheStats} from '../src/solve-cache.ts';

const path=process.env.GTO_DB||join(import.meta.dir,'../research.sqlite');
try{
  const maxBytes=parseCacheBudget(process.env.GTO_CACHE_MAX_BYTES)??null;
  console.log(JSON.stringify({...readSolveCacheStats(path),maxBytes},null,2));
}catch(e){
  console.error('Cannot read solver cache usage:',e instanceof Error?e.message:String(e));
  process.exitCode=1;
}
