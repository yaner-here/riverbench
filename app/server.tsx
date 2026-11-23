import {router} from './router.ts';
const arg=process.argv.indexOf('--port');
const port=Number((arg>=0?process.argv[arg+1]:undefined)??process.env.PORT??3150);
if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid local port.');
const server=Bun.serve({
  hostname:'127.0.0.1',port,maxRequestBodySize:2*1024*1024,
  async fetch(request){
    const response=await router.fetch(request);
    response.headers.set('X-Content-Type-Options','nosniff');
    return response;
  },
  error(error){
    console.error(error);
    return new Response('Internal Server Error',{status:500});
  },
});
console.log(`River Workbench: http://${server.hostname}:${server.port} (Remix 3)`);
