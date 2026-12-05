import assert from 'node:assert/strict';
const title = 'Milyarderi Kurtaran Evsiz Kız';
const expected = 48;
const files = [];
let submitted = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const address = new URL(url);
  if (address.hostname !== 'drama.eclipsemuhendislik.com') return realFetch(url, options);
  assert.equal(options.headers.authorization, 'Bearer integration-test-only');
  const path = address.pathname;
  const catalog = { dramaId: 'test', title, episodeCount: expected, readyEpisodeCount: expected, posterUrl: '/cover' };
  const reply = data => Response.json(data);
  if (path === '/catalog') return reply({ items: submitted ? [catalog] : [] });
  if (path.startsWith('/uploads/')) {
    assert.equal(options.method, 'POST');
    const [, , series, file] = path.split('/').map(decodeURIComponent);
    assert.equal(series, title);
    assert.ok(options.body instanceof Blob && options.body.size > 0);
    files.push(file);
    return reply({ ok: true });
  }
  if (path === '/imports' && options.method === 'POST') {
    assert.deepEqual(JSON.parse(options.body), { url: 'folder:' + title, onDuplicate: 'merge' });
    assert.equal(files.length, expected + 1);
    assert.equal(files.at(-1), 'cover.webp');
    assert.deepEqual(files.slice(0, -1).map(name => Number(name.match(/(\d+)\. Bölüm/i)[1])),
      Array.from({ length: expected }, (_, i) => i + 1));
    submitted = true;
    return reply({ id: 'mocked' });
  }
  if (path === '/imports') return reply({ items: submitted ? [{ id: 'mocked', url: 'folder:' + title, status: 'done',
    progress: { done: expected, total: expected } }] : [] });
  if (path === '/dramas/test') return reply({ drama: { episodes: Array.from({ length: expected }, (_, i) => ({
    ready: true, episodeNumber: i + 1,
  })) } });
  throw Error('Unexpected path: ' + path);
};

