import {test,expect} from 'bun:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

async function start(db) {
  const p=Bun.spawn([process.execPath,'src/server.js','--port','0'],{stdout:'pipe',stderr:'pipe',cwd:join(import.meta.dir,'..'),env:{...process.env,GTO_DB:db}});
  const reader=p.stdout.getReader();
  let output='';
  const maxWait=new Promise((_,rej)=>{const timer=setTimeout(()=>rej(Error('Local server startup timed out')),5000);timer.unref();});
  try{
    while(!output.includes('\n')){
      const r=await Promise.race([reader.read(),maxWait]);
      if(r.done)throw Error('Local server exited: '+await new Response(p.stderr).text());
      output+=new TextDecoder().decode(r.value);
    }
    const url=output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if(!url)throw Error('Missing listening address');
    return {url,stop:async()=>{p.kill();await p.exited;}};
  }catch(e){p.kill();throw e;}finally{reader.releaseLock();}
}

test('loopback web app, bad input, node-lock cache isolation and persistence across restart',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'rw-http-'));
  const path=join(tmp,'research.sqlite');
  let app=null;
  try{
    app=await start(path);
    const {url}=app;
    for(const [path,type] of [['/','text/html'],['/style.css','text/css'],['/poker.js','javascript'],['/history.js','javascript'],['/app.js','javascript']]){
      const r=await fetch(url+path);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toContain(type);
      expect((await r.text()).length).toBeGreaterThan(100);
    }
    const health=await fetch(url+'/api/health');
    expect((await health.json()).local).toBe(true);
    const post=(path,data,headers={})=>fetch(app.url+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
    const cfg={board:'As Kd 7c 4h 2s',pot:20,stack:35,bet:15,oop:'AKs AKo AQs AJs 77 44 22 QQ JJ QJs',ip:'AKs AKo AQo ATs 77 44 KK KQs QQ JTs QJs',iterations:1600};
    let r=await post('solve',{...cfg,board:'As As Kd 7c 2s'});
    expect(r.status).toBe(400);
    r=await post('solve',cfg,{Origin:'https://example.com'});
    expect(r.status).toBe(403);
    r=await post('solve',cfg);
    expect(r.status).toBe(200);
    const first=await r.json();
    expect(first.cacheHit).toBe(false);expect(first.matchups).toBe(1552);expect(first.nashConv).toBeLessThan(0.03);
    const lockCfg={...cfg,lock:{node:'oop',freq:0.72}};
    let locked=await (await post('solve',lockCfg)).json();
    expect(locked.cacheHit).toBe(false);expect(locked.nodes[0].frequency).toBeCloseTo(0.72);
    await app.stop();app=null;
    app=await start(path);
    expect(await (await post('solve',cfg)).json()).toEqual({...first,cacheHit:true});
    expect(await (await post('solve',lockCfg)).json()).toEqual({...locked,cacheHit:true});
    const equity=await (await post('equity',{hero:'2s 3s',villain:'4s 5s',board:'Ks Kh Kd Kc As'})).json();
    expect(equity.equity).toBe(0.5);
    expect(await (await post('icm',{stacks:[50,50],payouts:[100,0]})).json()).toEqual({awards:[50,50]});
  }finally{
    if(app)await app.stop();
    await rm(tmp,{recursive:true,force:true});
  }
},10000);
