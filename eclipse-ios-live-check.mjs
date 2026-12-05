import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
const base = 'http://localhost:8080';
let token;
async function api(method, path, body) {
  const res = await fetch(base + path,{method,headers:{'content-type':'application/json',authorization:token?'Bearer '+token:''},
    body:body?JSON.stringify(body):undefined});
  const value=await res.json();
  assert.ok(res.ok, path+' '+res.status+' '+(value.error?.code||''));
  return value;
}
token = (await api('POST','/auth/login',{password:process.env.ACCESS_PASSWORD})).token;
const original = (await api('GET','/catalog')).items;
const demo = original.find(item=>item.title.toLocaleLowerCase('tr')==='sistem bana üç eş verdi');
assert.equal(demo?.readyEpisodeCount,34);
const url='https://minidiziizle.com/icerik/sistem-bana-uc-es-verdi/';
const pre=await fetch(base+'/imports',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({url})});
assert.equal(pre.status,422);
assert.equal((await pre.json()).error.code,'NEEDS_RIGHTS_CONFIRMATION');
const {job} = await api('POST','/imports',{
  url:'https://minidiziizle.com/icerik/sistem-bana-uc-es-verdi/',rightsConfirmed:true,
});
let state;
for(let i=0;i<25;i++){
  state=(await api('GET','/imports/'+job.id)).job;
  if(['done','failed'].includes(state.status))break;
  await delay(500);
}
assert.equal(state.status,'done',state.error);
assert.equal(state.dramaId,demo.dramaId);
assert.deepEqual(state.progress,{done:34,total:34});
const after=(await api('GET','/catalog')).items;
assert.equal(after.length,original.length);
const count=after.reduce((sum,entry)=>sum+entry.readyEpisodeCount,0);
const db=new DatabaseSync(process.env.DATA_DIR+'/library.db',{readOnly:true});
const statuses=db.prepare('SELECT status,count(*) n FROM sp_episode GROUP BY status').all();
console.log(JSON.stringify({deduplicated:demo.title,progress:state.progress,dramas:after.length,readyEpisodes:count,subtitleJobs:statuses}));


