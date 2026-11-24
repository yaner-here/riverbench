import {mkdirSync} from 'node:fs';

mkdirSync('public/.generated',{recursive:true});
const bun=process.execPath;
const compiler='node_modules/@tailwindcss/cli/dist/index.mjs';
// Dev and test/build share the generated CSS; emit the same format while watching.
const opts=['-i','app/styles/workbench.css','-o','public/.generated/workbench.css','--minify'];
const result=Bun.spawnSync([bun,compiler,...opts],{stdout:'inherit',stderr:'inherit'});
if(result.exitCode!==0)process.exit(result.exitCode);
const style=Bun.spawn([bun,compiler,...opts,'--watch=always'],{stdout:'inherit',stderr:'inherit'});
const server=Bun.spawn([bun,'--watch','app/server.tsx',...process.argv.slice(2)],{stdin:'inherit',stdout:'inherit',stderr:'inherit'});
for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{style.kill();server.kill();});
const code=await Promise.race([server.exited,style.exited]);
style.kill();server.kill();
process.exit(code);
