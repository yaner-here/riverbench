import {run} from 'remix/component';

const app=run({
  async loadModule(url,name){
    const asset=new URL(url,location.href);
    if(asset.origin!==location.origin||!asset.pathname.startsWith('/assets/'))throw Error('拒绝从未知地址加载组件。');
    const module=await import(url);
    const owner=module[name];
    if(typeof owner!=='function')throw Error('找不到组件：'+name);
    return owner;
  },
});
app.addEventListener('error',event=>console.error(event.error));
await app.ready();
