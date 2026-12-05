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
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'outputs', 'Baştan Çıkar');
const journal = join(root, 'work', 'bastan-cikar-verified.json');
const script = join(root, 'outputs', 'fetchv-otomasyon.mjs');
const show = 'https://dramadizilerim1.com/izle/bastan-cikar';
const rows = JSON.parse(await readFile(journal, 'utf8').catch(error => {
  if (error.code === 'ENOENT') return '[]';
  throw error;
}));
await mkdir(out, { recursive: true });
const byEpisode = new Map(rows.map(row => [row.episode, row]));
const seen = new Map(rows.map(row => [row.sha256, row.episode]));
const failures = [];

async function checksum(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

for (let episode = 1; episode <= 45; episode++) {
  const name = 'Baştan Çıkar - S01E' + String(episode).padStart(2, '0') + '.mp4';
  const destination = join(out, name);
  const prior = byEpisode.get(episode);
  if (prior && await checksum(destination).catch(() => null) === prior.sha256) continue;
  const url = episode === 1 ? show : show + '?e=' + episode + '&s=1';
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const result = await run(process.execPath, [script, url], {
        env: { ...process.env, FETCHV_EXPECT_EPISODE: String(episode), FETCHV_HEADLESS: '0' },
        timeout: 185000, windowsHide: true,
      });
      const download = JSON.parse(result.stdout.trim());
      const { stdout } = await run(ffprobe.path, [
        '-v', 'error', '-count_packets', '-show_entries',
        'format=duration,format_name:stream=codec_type,nb_read_packets,width,height', '-of', 'json', download.file,
      ], { timeout: 20000, windowsHide: true });
      const media = JSON.parse(stdout);
      const duration = Number(media.format?.duration);
      const video = media.streams?.find(stream => stream.codec_type === 'video' && Number(stream.nb_read_packets) > 0);
      const audio = media.streams?.find(stream => stream.codec_type === 'audio' && Number(stream.nb_read_packets) > 0);
      if (!video || !audio || !media.format?.format_name.split(',').includes('mp4') ||
          !Number.isFinite(duration) || Math.abs(duration - download.duration) > 1.5) {
        throw new Error('MP4, ses veya süre doğrulaması başarısız: ' + JSON.stringify({ duration, expected: download.duration, video: !!video, audio: !!audio }));
      }
      const sha256 = await checksum(download.file);
      if (seen.has(sha256) && seen.get(sha256) !== episode) throw new Error('Dosya başka bir bölümle birebir aynı.');
      await link(download.file, destination);
      const row = { episode, name, bytes: download.bytes, duration, playerDuration: download.duration,
        resolution: video.width + 'x' + video.height, sha256 };
      byEpisode.set(episode, row);
      seen.set(sha256, episode);
      await writeFile(journal, JSON.stringify([...byEpisode.values()], null, 2));
      await unlink(download.file);
      console.log('OK ' + episode + '/45 ' + row.resolution + ' ' + duration.toFixed(2) + ' s ' + download.bytes + ' bytes');
      lastError = undefined;
      break;
    } catch (error) {
      lastError = error.stderr?.trim() || error.message;
      console.error('TRY ' + episode + ' ' + attempt + '/3 ' + lastError.split('\n').find(line => /Error:|Timeout/.test(line))?.trim());
      await delay(800 * attempt);
    }
  }
  if (lastError) failures.push({ episode, error: lastError });
}

const verified = [...byEpisode.values()].sort((a, b) => a.episode - b.episode);
const mp4Files = (await readdir(out)).filter(name => name.endsWith('.mp4'));
for (const row of verified) {
  const file = join(out, row.name);
  if ((await stat(file)).size !== row.bytes || await checksum(file) !== row.sha256) {
    failures.push({ episode: row.episode, error: 'Son dosya doğrulaması başarısız.' });
  }
}
console.log(JSON.stringify({
  verified: verified.length, files: mp4Files.length, bytes: verified.reduce((sum, row) => sum + row.bytes, 0), failures,
}));
if (verified.length !== 45 || mp4Files.length !== 45 || failures.length) process.exitCode = 1;

