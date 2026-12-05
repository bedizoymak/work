import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.env.DATA_DIR + '/library.db',{readOnly:true});
const inputs = db.prepare("SELECT count(*) n FROM import_jobs WHERE status NOT IN ('done','failed')").get().n;
const dramas = db.prepare("SELECT count(*) n FROM dramas WHERE published=1").get().n;
const episodes = db.prepare("SELECT count(*) n FROM episodes WHERE published=1 AND video<>''").get().n;
const ai = db.prepare("SELECT name FROM sqlite_master WHERE name='sp_episode'").get();
let activeAi = 0;
if (ai) {
  const cols = db.prepare('PRAGMA table_info(sp_episode)').all().map(x=>x.name);
  if(cols.includes('status'))activeAi=db.prepare("SELECT count(*) n FROM sp_episode WHERE status IN ('running','queued')").get().n;
}
console.log(JSON.stringify({inputs,dramas,episodes,activeAi}));
if(inputs || activeAi) process.exitCode=1;

