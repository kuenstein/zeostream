import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

const originalFetch = globalThis.fetch;
const originalSocket = globalThis.WebSocket;
const originalEnv = { ...process.env };
const key = 'test-media-key-never-a-live-secret-12345';
const id = raw => `zs_${Buffer.from(`1:${raw}`).toString('base64url')}`;
let requestHandler;
let calls;
let feed;
let details;
let playbacks;
let moduleNumber = 0;

function detail(raw, count = 3, episodes) {
  return {
    id: raw, title: `Series ${raw}`, cover: 'https://media.example/cover.jpg',
    ...(count === undefined ? {} : { totalEpisodes: count }),
    episodes: episodes || [0, 1, 2].map(chapterIndex => ({ chapterIndex, locked: false })),
  };
}

function playback(episode, extra = {}) {
  return { episodeNumber: episode, videoUrl: `https://media.example/episode-${episode}.mp4`, ...extra };
}

async function request(action, query = '', authorization = `Bearer ${key}`, method = 'GET') {
  const headers = {};
  let body;
  const response = {
    statusCode: 200, headersSent: false,
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(value) { body = value ? JSON.parse(value) : null; this.headersSent = true; },
  };
  await requestHandler({ method, url: `/api/dramas/${action}${query ? '?' + query : ''}`,
    headers: authorization ? { authorization } : {} }, response);
  return { status: response.statusCode, headers, body };
}

beforeEach(async () => {
  process.env.ZEOSTREAM_MEDIA_SERVICE_KEY = key;
  process.env.PROXY_SECRET = 'synthetic-proxy-test-key-1234567890123456';
  process.env.ANICHIN_API_KEY = 'synthetic-upstream-test-key';
  delete process.env.AUTOMATION_CATALOG_MODE;
  process.env.AUTOMATION_APPROVED_CATALOG = '[]';
  calls = [];
  feed = [];
  details = new Map();
  playbacks = new Map();
  globalThis.WebSocket = class {
    constructor() { throw new Error('unexpected_upstream_socket'); }
  };
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    const parts = url.pathname.split('/').filter(Boolean);
    const provider = parts.at(-2);
    const action = parts.at(-1);
    const raw = url.searchParams.get('id');
    const episode = Number(url.searchParams.get('ep'));
    calls.push({ provider, action, raw, episode });
    if (action === 'latest') {
      return Response.json({ items: provider === 'reelshort' ? feed : [], hasMore: true });
    }
    if (action === 'detail') return Response.json(details.get(raw) || { error: 'missing' }, { status: details.has(raw) ? 200 : 404 });
    if (action === 'episode') {
      const entry = playbacks.get(`${raw}:${episode}`);
      return Response.json(entry || { error: 'missing' }, { status: entry ? 200 : 404 });
    }
    throw new Error('unexpected_test_request');
  };
  ({ handleDramasApiRequest: requestHandler } = await import(`../api/_dramasCore.ts?automation-test=${++moduleNumber}`));
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.WebSocket = originalSocket;
  for (const name of ['ZEOSTREAM_MEDIA_SERVICE_KEY', 'PROXY_SECRET', 'ANICHIN_API_KEY', 'AUTOMATION_CATALOG_MODE', 'AUTOMATION_APPROVED_CATALOG']) {
    if (originalEnv[name] === undefined) delete process.env[name];
    else process.env[name] = originalEnv[name];
  }
});

test('catalog requires media authentication before any provider requests', async () => {
  for (const auth of ['', 'Bearer wrong']) {
    const result = await request('automation-catalog', '', auth);
    assert.equal(result.status, 401);
    assert.equal(result.headers['x-zeostream-automation'], 'catalog-v1');
    assert.equal(result.headers['cache-control'], 'private, no-store');
  }
  process.env.ZEOSTREAM_MEDIA_SERVICE_KEY = 'short';
  assert.equal((await request('automation-catalog')).status, 401);
  assert.equal(calls.length, 0);
});

test('approved is the default and preserves configured source mappings and order', async () => {
  process.env.AUTOMATION_APPROVED_CATALOG = JSON.stringify([
    { approved: true, drama_id: id('legacy-a'), source_drama_id: id('a'), title: 'Approved A', episode: 1 },
    { approved: false, drama_id: id('ignored'), title: 'Ignored', episode: 1 },
    { approved: true, drama_id: id('b'), title: 'Approved B', episode: 1 },
  ]);
  details.set('a', detail('a'));
  details.set('b', detail('b', 8));
  const result = await request('automation-catalog');
  assert.equal(result.status, 200);
  assert.equal(result.body.mode, 'approved');
  assert.deepEqual(result.body.items.map(entry => entry.drama_id), [id('legacy-a'), id('b')]);
  assert.deepEqual(result.body.items.map(entry => entry.episode_count), [3, 8]);
  assert.equal(result.body.items[0].source_drama_id, id('a'));
  assert.equal(result.body.next_page, null);
  assert.equal(result.body.has_more, false);
});

test('invalid catalog modes and malformed catalogs fail closed', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'anything';
  let result = await request('automation-catalog');
  assert.equal(result.status, 502);
  assert.deepEqual(result.body, { error: 'catalog_unavailable' });
  delete process.env.AUTOMATION_CATALOG_MODE;
  process.env.AUTOMATION_APPROVED_CATALOG = '{invalid';
  result = await request('automation-catalog');
  assert.equal(result.status, 502);
  assert.equal(calls.length, 0);
});

test('catalog page and limit bounds reject invalid values before fetching', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  for (const query of ['page=0', 'page=11', 'page=1.2', 'page=01', 'limit=0', 'limit=13', 'limit=-1']) {
    assert.equal((await request('automation-catalog', query)).status, 400, query);
  }
  assert.equal(calls.length, 0);
});

test('automatic discovery verifies Episode 1 and exposes metadata only', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  feed = [detail('a')];
  details.set('a', detail('a'));
  playbacks.set('a:1', playback(1));
  const result = await request('automation-catalog', 'page=1&limit=12');
  assert.equal(result.status, 200);
  assert.equal(result.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(result.body.items.length, 1);
  const entry = result.body.items[0];
  assert.equal(entry.episode, 1);
  assert.equal(entry.episode_count, 3);
  assert.equal(entry.approved, true);
  assert.equal(entry.source_drama_id, id('a'));
  assert.equal(entry.watch_url, `https://www.zeoz.me/watch/${id('a')}?season=1&episode=1`);
  assert.deepEqual(Object.keys(entry).sort(), ['approved', 'drama_id', 'episode', 'episode_count', 'lang', 'source_drama_id', 'title', 'watch_url']);
  const serialized = JSON.stringify(result.body);
  for (const forbidden of ['firstVideo', 'streams', 'proxy_path', 'media.example', 'synthetic-upstream', key]) {
    assert.equal(serialized.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(calls.filter(call => call.action === 'episode').map(call => call.episode), [1]);
});

test('new series with a locked first episode never skip ahead to episode 2', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  feed = [detail('a')];
  details.set('a', detail('a', 3, [
    { chapterIndex: 2, locked: false }, { chapterIndex: 0, locked: true }, { chapterIndex: 1, locked: false },
  ]));
  playbacks.set('a:2', playback(2));
  const result = await request('automation-catalog');
  assert.deepEqual(result.body.items, []);
  assert.equal(calls.some(call => call.action === 'episode'), false);
});

test('active series lookup reports authoritative count without requiring episode 1', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  details.set('a', detail('a', 73, [{ chapterIndex: 0, locked: true }]));
  const result = await request('automation-catalog', `id=${id('a')}`);
  assert.equal(result.status, 200);
  assert.equal(result.body.items[0].episode_count, 73);
  assert.equal(result.body.items[0].episode, 1);
  assert.equal(result.body.next_page, null);
  assert.equal(result.body.has_more, false);
  assert.equal(calls.filter(call => call.action !== 'detail').length, 0);
});

test('unknown episode count is never synthesized from a list for completion', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  const unknown = detail('a');
  delete unknown.totalEpisodes;
  feed = [unknown];
  details.set('a', unknown);
  playbacks.set('a:1', playback(1));
  assert.deepEqual((await request('automation-catalog')).body.items, []);
  assert.equal((await request('automation-catalog', `id=${id('a')}`)).status, 404);
  assert.equal((await request('automation-source', `id=${id('a')}&ep=1`)).status, 404);
});

test('automatic source revalidates the requested next episode within count', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  details.set('a', detail('a'));
  playbacks.set('a:2', playback(2));
  const result = await request('automation-source', `id=${id('a')}&ep=2`);
  assert.equal(result.status, 200);
  assert.equal(result.headers['x-zeostream-automation'], 'source-v1');
  assert.equal(result.body.format, 'mp4');
  assert.match(result.body.proxy_path, /^\/api\/dramas\/proxy\?t=/);
  assert.deepEqual(calls.filter(call => call.action === 'episode').map(call => call.episode), [2]);
  assert.equal((await request('automation-source', `id=${id('a')}&ep=4`)).status, 403);
  assert.deepEqual(calls.filter(call => call.action === 'episode').map(call => call.episode), [2]);
});

test('zero-based detail chapters normalize locks without changing upstream ep argument', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  details.set('a', detail('a', 3, [
    { chapterIndex: 0, locked: true }, { chapterIndex: 1, locked: false }, { chapterIndex: 2, locked: true },
  ]));
  playbacks.set('a:2', playback(2));
  assert.equal((await request('automation-source', `id=${id('a')}&ep=2`)).status, 200);
  assert.equal((await request('automation-source', `id=${id('a')}&ep=3`)).status, 404);
  assert.deepEqual(calls.filter(call => call.action === 'episode').map(call => call.episode), [2]);
});

test('fresh playback checks reject newly locked episodes instead of using a cached success', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  details.set('a', detail('a'));
  playbacks.set('a:2', playback(2));
  assert.equal((await request('automation-source', `id=${id('a')}&ep=2`)).status, 200);
  playbacks.set('a:2', playback(2, { locked: false, vip: true }));
  assert.equal((await request('automation-source', `id=${id('a')}&ep=2`)).status, 404);
  assert.equal(calls.filter(call => call.action === 'episode').length, 2);
});

test('root DRM also blocks otherwise-unmarked quality-list streams', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  details.set('a', detail('a'));
  playbacks.set('a:1', playback(1, { drm: true, qualityList: [{ url: 'https://media.example/drm.mp4', quality: '720p' }] }));
  assert.equal((await request('automation-source', `id=${id('a')}&ep=1`)).status, 404);
});

test('approved source remains limited to its configured episode and canonical mapping', async () => {
  process.env.AUTOMATION_APPROVED_CATALOG = JSON.stringify([
    { approved: true, drama_id: id('legacy'), source_drama_id: id('a'), title: 'Approved', episode: 1 },
  ]);
  playbacks.set('a:1', playback(1));
  assert.equal((await request('automation-source', `id=${id('a')}&ep=1`)).status, 200);
  assert.equal((await request('automation-source', `id=${id('a')}&ep=2`)).status, 403);
  assert.equal((await request('automation-source', `id=${id('legacy')}&ep=1`)).status, 403);
});

test('instance-local references and unbounded pagination are excluded', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  feed = [detail('x'.repeat(200))];
  const result = await request('automation-catalog', 'page=10');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.items, []);
  assert.equal(result.body.next_page, null);
  assert.equal(result.body.has_more, false);
  assert.equal(calls.some(call => call.action === 'detail'), false);
  assert.equal((await request('automation-catalog', 'id=zs_ref_deadbeef')).status, 400);
});

test('automatic candidate work and result size are bounded', async () => {
  process.env.AUTOMATION_CATALOG_MODE = 'automatic';
  for (let index = 0; index < 40; index++) {
    const raw = `candidate-${index}`;
    const item = detail(raw);
    feed.push(item);
    details.set(raw, item);
    playbacks.set(`${raw}:1`, playback(1));
  }
  const result = await request('automation-catalog', 'limit=12');
  assert.equal(result.body.items.length, 12);
  assert.ok(calls.filter(call => call.action === 'detail').length <= 24);
  assert.equal(result.body.has_more, result.body.next_page !== null);
});
