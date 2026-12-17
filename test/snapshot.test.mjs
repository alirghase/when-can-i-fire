// Checks for the private snapshot box (snapshot/worker.js) with a stand-in for Cloudflare KV. Run with: node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, publicView } from '../snapshot/worker.js';

const W = 'w'.repeat(40), R = 'r'.repeat(40);
const kv = () => { const m = new Map(); return { get: async k => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const env = () => ({ SNAP: kv(), WRITE_TOKEN: W, READ_TOKEN: R });
const call = (e, method, tok, body, path = '/snapshot') =>
  handle(new Request('https://s.example' + path, { method, headers: tok ? { Authorization: 'Bearer ' + tok } : {}, body }), e, Date.UTC(2026, 11, 15, 9, 0, 0));

test('the Mac writes, the widget reads, and the time it was saved is added', async () => {
  const e = env();
  assert.equal((await call(e, 'PUT', W, '{"total":1234.5}')).status, 204);
  const r = await call(e, 'GET', R);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { total: 1234.5, savedAt: '2026-12-15T09:00:00.000Z' });
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('the read token cannot write; the write token can also read', async () => {
  const e = env();
  assert.equal((await call(e, 'PUT', R, '{"a":1}')).status, 401);
  await call(e, 'PUT', W, '{"a":1}');
  assert.equal((await call(e, 'GET', W)).status, 200);
});

test('no token, a wrong token and a near-miss are all refused', async () => {
  const e = env();
  await call(e, 'PUT', W, '{"a":1}');
  assert.equal((await call(e, 'GET', null)).status, 401);
  assert.equal((await call(e, 'GET', 'x'.repeat(40))).status, 401);
  assert.equal((await call(e, 'GET', R.slice(0, -1) + 'x')).status, 401);
  assert.equal((await call(e, 'GET', R + 'r')).status, 401);
});

test('without secrets set in Cloudflare nothing is readable or writable', async () => {
  const e = { SNAP: kv() };
  assert.equal((await call(e, 'GET', 'a'.repeat(40))).status, 401);
  assert.equal((await call(e, 'PUT', 'a'.repeat(40), '{}')).status, 401);
});

test('only /snapshot, only GET and PUT', async () => {
  const e = env();
  assert.equal((await call(e, 'GET', R, null, '/other')).status, 404);
  assert.equal((await call(e, 'POST', W, '{}')).status, 405);
  assert.equal((await call(e, 'DELETE', W)).status, 405);
});

test('empty box, bad JSON, non-objects and big notes', async () => {
  const e = env();
  assert.equal((await call(e, 'GET', R)).status, 404);
  assert.equal((await call(e, 'PUT', W, 'nope')).status, 400);
  assert.equal((await call(e, 'PUT', W, '[1]')).status, 400);
  assert.equal((await call(e, 'PUT', W, '{"x":"' + 'a'.repeat(5000) + '"}')).status, 413);
});

test('/progress needs no token and has no pound amounts', async () => {
  const e = env();
  assert.equal((await call(e, 'GET', null, null, '/progress')).status, 404); // nothing saved yet
  const note = { total: 98765.4, accounts: [{ name: 'ISA', value: 5, gain: 6 }], day: { amount: 321.0, percent: 0.456, approx: false },
    fire: { target: 300000, percent: 32.94 }, next: { id: 'half', name: 'Halfway', target: 150000, togo: 51235, percent: 61.234 }, last: 'Coast FIRE', split: true, against: 'Lisbon' };
  await call(e, 'PUT', W, JSON.stringify(note));
  const r = await call(e, 'GET', null, null, '/progress');
  assert.equal(r.status, 200);
  const text = await r.text();
  assert.deepEqual(JSON.parse(text), { savedAt: '2026-12-15T09:00:00.000Z', firePercent: 32.9, dayPercent: 0.5, nextName: 'Halfway', nextPercent: 61.2, lastName: 'Coast FIRE', allDone: false, against: 'Lisbon' });
  for (const amount of ['98765', '321', '300000', '150000', '51235']) assert.ok(!text.includes(amount), amount + ' leaked');
  assert.equal((await call(e, 'PUT', null, '{}', '/progress')).status, 405);
});

test('publicView copes with junk and a finished journey', () => {
  assert.deepEqual(publicView(null), { savedAt: null, firePercent: null, dayPercent: null, nextName: null, nextPercent: null, lastName: null, allDone: false, against: null });
  assert.equal(publicView({ allDone: true, next: null, fire: { percent: 100 } }).allDone, true);
});
