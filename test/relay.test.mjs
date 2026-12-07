// Checks for the Trading 212 relay (relay/worker.js) with a stand-in for Trading 212. Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../relay/worker.js';

const ORIGIN = 'https://alirghase.github.io';
const BASE = 'https://relay.example';
function up(calls, status = 200, body = '{"ok":1}', headers = { 'content-type': 'application/json', 'x-ratelimit-remaining': '4', 'set-cookie': 'x=1' }) {
  return async (url, init) => { calls.push({ url, init }); return new Response(body, { status, headers }); };
}
const req = (path, init = {}) => new Request(BASE + path, { method: init.method || 'GET', headers: Object.assign({ Origin: ORIGIN, Authorization: 'Basic a2V5OnNlYw==' }, init.headers || {}) });

test('forwards an allowed GET with only the key, and adds CORS for our site', async () => {
  const calls = [];
  const r = await handle(req('/api/v0/equity/account/summary', { headers: { Cookie: 'c=1', 'X-Other': 'y' } }), up(calls));
  assert.equal(r.status, 200);
  assert.equal(await r.text(), '{"ok":1}');
  assert.equal(calls[0].url, 'https://live.trading212.com/api/v0/equity/account/summary');
  assert.deepEqual(Object.keys(calls[0].init.headers).sort(), ['Authorization', 'User-Agent']);
  assert.equal(calls[0].init.headers.Authorization, 'Basic a2V5OnNlYw==');
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(r.headers.get('x-ratelimit-remaining'), '4');
  assert.equal(r.headers.get('set-cookie'), null);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('history paging is passed on; other query text is refused', async () => {
  const calls = [];
  await handle(req('/api/v0/equity/history/orders?limit=50&cursor=123'), up(calls));
  assert.equal(calls[0].url, 'https://live.trading212.com/api/v0/equity/history/orders?limit=50&cursor=123');
  const r = await handle(req('/api/v0/equity/history/orders?evil=1'), up(calls));
  assert.equal(r.status, 400);
  assert.equal(calls.length, 1);
});

test('refuses other sites, other methods, other paths and missing keys, without calling Trading 212', async () => {
  const calls = [], f = up(calls);
  assert.equal((await handle(req('/api/v0/equity/account/summary', { headers: { Origin: 'https://evil.example' } }), f)).status, 403);
  assert.equal((await handle(new Request(BASE + '/api/v0/equity/account/summary', { method: 'GET' }), f)).status, 403);
  assert.equal((await handle(req('/api/v0/equity/orders/market', { method: 'POST' }), f)).status, 405);
  assert.equal((await handle(req('/api/v0/equity/orders'), f)).status, 404);
  assert.equal((await handle(req('/api/v0/equity/pies'), f)).status, 404);
  assert.equal((await handle(req('/api/v0/equity/account/summary/../../orders'), f)).status, 404);
  assert.equal((await handle(req('/api/v0/equity/positions', { headers: { Authorization: 'Bearer x' } }), f)).status, 401);
  assert.equal(calls.length, 0);
});

test('preflight answers for our site only', async () => {
  const r = await handle(req('/api/v0/equity/positions', { method: 'OPTIONS' }), up([]));
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-headers'), 'Authorization');
  assert.equal(r.headers.get('access-control-allow-methods'), 'GET');
});

test('Trading 212 errors pass through with their status; an outage is a 502', async () => {
  assert.equal((await handle(req('/api/v0/equity/positions'), up([], 403, 'no'))).status, 403);
  const down = async () => { throw new Error('down'); };
  assert.equal((await handle(req('/api/v0/equity/positions'), down)).status, 502);
});

test('the relay never logs', async () => {
  const fs = await import('node:fs');
  assert.ok(!/console\./.test(fs.readFileSync(new URL('../relay/worker.js', import.meta.url), 'utf8')));
});
