import {fork} from 'node:child_process';
import {mkdtemp,stat} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const dir=await mkdtemp(path.join(tmpdir(),'eclipse-browser-bench-'));
const p=fork(path.resolve('tools/fetchv-episode.mjs'),['--worker'],{execArgv:[],
  env:{...process.env,FETCHV_EXTENSION:process.env.SERIES_FETCHV_DIR,FETCHV_DOWNLOAD_DIR:dir,FETCHV_REQUIRE_SOURCE:'1'},
  stdio:['ignore','inherit','inherit','ipc']});
try{
for(const episode of [1,2,3]){
const start=performance.now();
const result=await new Promise((resolve,reject)=>{
  const t=setTimeout(()=>reject(Error('episode timeout')),100000);
  p.once('message',m=>{clearTimeout(t);m.error?reject(Error(m.error)):resolve(m.result);});
  p.send({kind:'episode',id:String(episode),episode,url:'https://minidiziizle.com/bolum/sistem-bana-uc-es-verdi-'+episode+'-bolum/'});
});
assert.ok(result.matchingMethod.includes('url'));
assert.ok((await stat(result.file)).size>0);
console.log(JSON.stringify({episode,ms:Math.round(performance.now()-start),method:result.matchingMethod,bytes:result.bytes,worker:p.pid}));
}
}finally{
if(p.connected)p.disconnect();
}

