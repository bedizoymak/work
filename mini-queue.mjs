import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, link, unlink, writeFile, readFile, stat } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import ffprobe from './node_modules/ffprobe-static/index.js';

const run = promisify(execFile);
const work = dirname(fileURLToPath(import.meta.url));
const outputs = resolve(work, '..', 'outputs');
const ledger = join(work, 'mini-verified');
const script = join(outputs, 'fetchv-otomasyon.mjs');
const readJSON = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
const only = process.env.MINI_ONLY;
const queue = (await readJSON(join(work, 'mini-queue.json'))).filter(show => !only || show.slug === only);
if (!queue.length) throw new Error('Kuyrukta eşleşen dizi bulunamadı.');
await mkdir(ledger, { recursive: true });
for (const show of queue) await mkdir(join(outputs, show.title), { recursive: true });

const all = [];
for (let episode = 1; episode <= Math.max(...queue.map(show => show.episodes.length)); episode++) {
  for (const show of queue) {
    const source = show.episodes.find(item => item.episode === episode);
    if (!source) continue;
    const name = show.title + ' — 1. Sezon ' + episode + '. Bölüm.mp4';
    all.push({ show, episode, url: source.url, name, file: join(outputs, show.title, name),
      record: join(ledger, show.slug + '-' + episode + '.json') });
  }
}

async function hash(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}

async function verified(job) {
  try {
    const record = await readJSON(job.record);
    return record.url === job.url && (await hash(job.file)) === record.sha256 ? record : null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function download(job) {
  const result = await run(process.execPath, [script, job.url], {
    env: { ...process.env, FETCHV_EXPECT_EPISODE: String(job.episode), FETCHV_HEADLESS: '0',
      FETCHV_REQUIRE_SOURCE: '1', FETCHV_SUBTITLES: '0' },
    timeout: 150000, windowsHide: true,
  });
  const item = JSON.parse(result.stdout.trim());
  if (!['playlist-url-and-duration', 'player-url'].includes(item.matchingMethod)) throw Error('Oynatıcı kaynağı eşleşmedi.');
  const { stdout } = await run(ffprobe.path, [
    '-v', 'error', '-count_packets', '-show_entries',
    'format=duration,format_name:stream=codec_type,nb_read_packets,width,height', '-of', 'json', item.file,
  ], { timeout: 20000, windowsHide: true });
  const info = JSON.parse(stdout);
  const duration = Number(info.format?.duration);
  const video = info.streams?.find(stream => stream.codec_type === 'video' && Number(stream.nb_read_packets) > 0);
  const audio = info.streams?.some(stream => stream.codec_type === 'audio' && Number(stream.nb_read_packets) > 0);
  if (!video || !audio || !info.format?.format_name.split(',').includes('mp4') ||
      !Number.isFinite(duration) || Math.abs(duration - item.duration) > 0.12) {
    throw Error('Akış veya süre doğrulaması başarısız: ' + JSON.stringify({ duration, expected: item.duration, video: !!video, audio }));
  }
  const bytes = (await stat(item.file)).size;
  const sha256 = await hash(item.file);
  const record = { episode: job.episode, url: job.url, name: job.name, bytes, duration,
    playerDuration: item.duration, resolution: video.width + 'x' + video.height, sha256, method: item.matchingMethod };
  await link(item.file, job.file);
  await writeFile(job.record, JSON.stringify(record));
  await unlink(item.file).catch(error => console.error('TEMP', error.code));
  return record;
}

const failed = new Map();
const remaining = [];
const complete = new Map();
for (const job of all) {
  const previous = await verified(job);
  if (previous) complete.set(job.record, previous);
  else remaining.push(job);
}
console.log('QUEUE', all.length, 'PENDING', remaining.length);

function errorMessage(error) {
  return error.stderr?.split('\n').find(line => /^\s*(?:Error:|locator\.|page\.)/.test(line))?.trim() || error.message.split('\n')[0];
}

let cooldownUntil = 0;
let nextStart = 0;
const startSpacing = 5500;
async function scheduledDownload(job) {
  for (let wait = 0; wait < 4; wait++) {
    for (;;) {
      const deadline = Math.max(cooldownUntil, nextStart);
      const now = Date.now();
      if (deadline <= now) {
        nextStart = now + startSpacing;
        break;
      }
      await delay(deadline - now);
    }
    try {
      return await download(job);
    } catch (error) {
      if (!/istek sınırı|HTTP hatası: 429/.test(errorMessage(error)) || wait === 3) throw error;
      if (Date.now() >= cooldownUntil) {
        cooldownUntil = Date.now() + 180000;
        console.log('COOLDOWN', job.show.slug, job.episode, '3 minutes');
      }
    }
  }
}

let next = 0;
const workers = Array.from({ length: 2 }, async (_, worker) => {
  await delay(worker * 650);
  for (;;) {
    const job = remaining[next++];
    if (!job) return;
    try {
      const record = await scheduledDownload(job);
      complete.set(job.record, record);
      console.log('OK', complete.size + '/' + all.length, job.show.slug, job.episode, record.resolution);
    } catch (error) {
      const message = errorMessage(error);
      failed.set(job.record, { title: job.show.title, episode: job.episode, message });
      console.log('RETRY', job.show.slug, job.episode, message);
    }
    await delay(2500);
  }
});
await Promise.all(workers);
for (let pass = 1; pass <= 3 && failed.size; pass++) {
  console.log('RECOVERY', pass, 'PENDING', failed.size);
  for (const job of remaining.filter(job => failed.has(job.record))) {
    try {
      const record = await scheduledDownload(job);
      complete.set(job.record, record);
      failed.delete(job.record);
      console.log('OK', complete.size + '/' + all.length, job.show.slug, job.episode, record.resolution);
    } catch (error) {
      const message = errorMessage(error);
      failed.set(job.record, { title: job.show.title, episode: job.episode, message });
      console.log('RETRY', job.show.slug, job.episode, message);
    }
    await delay(2500);
  }
}
const summary = [];
for (const show of queue) {
  const rows = [];
  for (const job of all.filter(job => job.show === show)) {
    const record = await verified(job);
    if (record) rows.push(record);
  }
  const files = (await readdir(join(outputs, show.title))).filter(name => name.endsWith('.mp4'));
  const duplicateHashes = Object.values(Object.groupBy(rows, row => row.sha256))
    .filter(group => group.length > 1).map(group => group.map(row => row.episode));
  const duplicateSizes = Object.values(Object.groupBy(rows, row => row.bytes))
    .filter(group => group.length > 1).map(group => group.map(row => row.episode));
  summary.push({ title: show.title, expected: show.episodes.length, verified: rows.length, files: files.length,
    bytes: rows.reduce((sum, row) => sum + row.bytes, 0), resolutions: [...new Set(rows.map(row => row.resolution))],
    duplicateHashes, duplicateSizes, failures: [...failed.values()].filter(failure => failure.title === show.title) });
}
await writeFile(join(work, only ? 'mini-summary-' + only + '.json' : 'mini-summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
if (summary.some(row => row.verified !== row.expected || row.files !== row.expected)) process.exitCode = 1;

