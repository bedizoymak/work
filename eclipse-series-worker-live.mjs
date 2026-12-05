import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
const tmp = await mkdtemp(join(tmpdir(), 'eclipse-series-live-'));
const serverRoot = resolve(process.argv[2]);
const base = 'http://127.0.0.1:18198';
const password = randomUUID(); const workerToken = randomUUID(); let client;
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: serverRoot, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: { ...process.env, PORT: '18198', PUBLIC_BASE_URL: base, DATA_DIR: join(tmp,'data'),
    MEDIA_DIR: join(tmp,'media'), INBOX_DIR: join(tmp,'inbox'), ACCESS_PASSWORD: password, SERIES_WORKER_TOKEN: workerToken },
});
server.stderr.on('data', line => process.stderr.write(line));
let token;
async function api(method, path, body) {
  const result = await fetch(base + path, { method, headers: {
    authorization: token ? 'Bearer ' + token : '', 'content-type': 'application/json',
  }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
  const data = await result.json();
  assert.ok(result.ok, path + ' ' + JSON.stringify(data.error || result.status));
  return data;
}
async function waitJob(id, keepHidden) {
  let last;
  for (let i = 0; i < 180; i++) {
    const { job } = await api('GET', '/imports/' + id);
    const progress = job.status + ' ' + job.progress.done + '/' + job.progress.total;
    if (progress !== last) { console.log(progress); last = progress; }
    if (job.status === 'failed') throw Error(JSON.stringify(job.episodes.filter(ep=>ep.status==='failed').slice(0,4))+' '+job.error);
    if (job.status === 'done') return job;
    if (keepHidden) {
      const catalog = await api('GET', '/catalog');
      if (catalog.items.length) {
        const fresh = (await api('GET', '/imports/' + id)).job;
        assert.equal(fresh.status, 'done', 'No partial series in library');
      }
    }
    await delay(5000);
  }
  throw Error('Import did not finish');
}
try {
  for (let tries = 0; tries < 35; tries++) {
    assert.equal(server.exitCode, null);
    try {
      if ((await api('GET','/health')).ffmpeg) break;
    } catch { /* server still starting */ }
    await delay(300);
  }
  token = (await api('POST','/auth/login',{password})).token;
  const request = { url: 'https://minidiziizle.com/icerik/sistem-bana-uc-es-verdi/', rightsConfirmed: true };
  const response = await api('POST','/series-imports',request);
  client = spawn(process.execPath, ['tools/series-worker.mjs'], { cwd: serverRoot, windowsHide: true, stdio: 'inherit',
    env: {...process.env, ECLIPSE_SERIES_SERVER: base, SERIES_WORKER_TOKEN: workerToken}});
  for (let i=0; i<45; i++) {
    const {job} = await api('GET','/imports/'+response.job.id);
    assert.notEqual(job.status,'failed',job.error);
    if (job.progress.done > 0) {
      assert.equal((await api('GET','/catalog')).items.length,0);
      assert.equal(job.episodes[0].status,'done');
      assert.ok(job.episodes[0].sha256);
      console.log('Windows worker -> authenticated upload -> server FFprobe -> hidden staged episode: verified.');
      break;
    }
    if(i===44)throw Error('Worker transfer timeout');
    await delay(1500);
  }
} finally {
  client?.kill(); server.kill();
}


