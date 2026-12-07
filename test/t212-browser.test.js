// Checks for reading Trading 212 from the browser (site/portfolio/t212-browser.js), against a fake Trading 212.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../site/portfolio/t212-browser.js');

function fake(routes) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init });
    const path = url.replace(T.BASE, '');
    const h = routes[path.split('?')[0]];
    const res = typeof h === 'function' ? h(path, calls.length) : h;
    if (res === undefined) return { ok: false, status: 404, json: async () => ({}) };
    if (typeof res === 'number') return { ok: false, status: res, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => res };
  };
  return { f, calls };
}
const noSleep = async () => {};

test('sends only GETs, with Basic key:secret, no cookies', async () => {
  const { f, calls } = fake({ '/equity/account/summary': { currency: 'GBP', totalValue: 10 } });
  await T.client('KEY', 'SEC', { fetch: f, sleep: noSleep }).get('/equity/account/summary');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.headers.Authorization, 'Basic ' + Buffer.from('KEY:SEC').toString('base64'));
  assert.equal(calls[0].init.credentials, 'omit');
});

test('history: follows nextPagePath (with /api/v0 taken off) until it ends', async () => {
  const pages = { '': { items: [1, 2], nextPagePath: '/api/v0/equity/history/orders?limit=50&cursor=2' }, '2': { items: [3], nextPagePath: null } };
  const { f, calls } = fake({ '/equity/history/orders': p => pages[(p.split('cursor=')[1] || '')] });
  const items = await T.client('k', 's', { fetch: f, sleep: noSleep }).all('orders');
  assert.deepEqual(items, [1, 2, 3]);
  assert.equal(calls[1].url, T.BASE + '/equity/history/orders?limit=50&cursor=2');
});

test('a 429 waits and tries that page once more; a second 429 is an error', async () => {
  let n = 0; const waits = [];
  const { f } = fake({ '/equity/account/summary': () => (++n === 1 ? 429 : { currency: 'GBP' }) });
  const got = await T.client('k', 's', { fetch: f, sleep: async ms => waits.push(ms) }).get('/equity/account/summary');
  assert.deepEqual(got, { currency: 'GBP' });
  assert.deepEqual(waits, [61000]);
  const { f: f2 } = fake({ '/equity/account/summary': 429 });
  await assert.rejects(T.client('k', 's', { fetch: f2, sleep: noSleep }).get('/equity/account/summary'), e => e.status === 429);
});

test('readAccount: missing permissions are recorded, the rest still read', async () => {
  const { f } = fake({
    '/equity/account/summary': { currency: 'GBP', totalValue: 100 },
    '/equity/positions': [{ ticker: 'VUAG_EQ' }],
    '/equity/history/orders': 403,
    '/equity/history/dividends': { items: [{ amount: 1 }], nextPagePath: null },
    '/equity/history/transactions': 500,
  });
  const a = await T.readAccount('ISA', 'k', 's', { fetch: f, sleep: noSleep });
  assert.equal(a.currency, 'GBP');
  assert.deepEqual(a.positions, [{ ticker: 'VUAG_EQ' }]);
  assert.deepEqual(a.orders, []);
  assert.deepEqual(a.has, { summary: 'ok', positions: 'ok', orders: 'missing', dividends: 'ok', transactions: 'error' });
});

test('a wrong key stops at once with a plain message; an unreachable API says so', async () => {
  const { f } = fake({ '/equity/account/summary': 401 });
  await assert.rejects(T.readAccount('ISA', 'k', 's', { fetch: f, sleep: noSleep }), /didn’t accept this key/);
  const down = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(T.readAccount('ISA', 'k', 's', { fetch: down, sleep: noSleep }), e => e.status === 0 && /Couldn’t reach/.test(e.message));
});

test('the answers feed the Trading 212 calculations unchanged', async () => {
  const Calc = require('../site/t212/calc.js');
  const { f } = fake({
    '/equity/account/summary': { currency: 'GBP', cash: { availableToTrade: 50 }, investments: { currentValue: 950 } },
    '/equity/positions': [], '/equity/history/orders': { items: [] }, '/equity/history/dividends': { items: [] }, '/equity/history/transactions': { items: [] },
  });
  const a = await T.readAccount('ISA', 'k', 's', { fetch: f, sleep: noSleep });
  const r = Calc.analyse([a], { today: '2026-12-07' });
  assert.equal(r.accounts[0].value, 1000);
});
