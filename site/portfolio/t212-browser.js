// Reading a Trading 212 account from the browser, with a key the person made (read-only permissions).
// It returns Trading 212's answers as they came, in the shape site/t212/calc.js's analyse() takes, so the public site
// can show the same figures as the private copy. Only GET requests, only to Trading 212 (or a pass-through relay, if
// one is set as `base`); the key is sent in the Authorization header and nowhere else.
//
// Limits (Trading 212 docs, Dec 2026): account summary 1 call per 5 s; history lists 20 calls a minute, 50 rows a page.
// No page or network code here beyond the fetch you pass in, so the tests can stand in for Trading 212.
(function (root) {
  'use strict';
  const BASE = 'https://live.trading212.com/api/v0';
  const PATHS = { summary: '/equity/account/summary', positions: '/equity/positions',
    orders: '/equity/history/orders', dividends: '/equity/history/dividends', transactions: '/equity/history/transactions' };
  const GAP_MS = 3200, MAX_PAGES = 1000;

  const b64 = s => (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'utf8').toString('base64'));
  const strip = p => (typeof p === 'string' && p.startsWith('/api/v0') ? p.slice(7) : p);

  class T212Error extends Error {
    constructor(status, message) { super(message); this.status = status; }
  }
  // what went wrong, in words a person can act on
  function why(status) {
    if (status === 401) return 'Trading 212 didn’t accept this key and secret. Check you copied both, or make a new key.';
    if (status === 403) return 'This key doesn’t have that permission ticked.';
    if (status === 429) return 'Trading 212 asked us to slow down. Try again in a minute.';
    if (status === 0) return 'Couldn’t reach Trading 212 from this page.';
    return `Trading 212 answered with an error (${status}).`;
  }

  // opts: { fetch, sleep, base, onProgress }
  function client(key, secret, opts) {
    const o = Object.assign({ base: BASE, sleep: ms => new Promise(r => setTimeout(r, ms)) }, opts || {});
    const auth = 'Basic ' + b64(`${key}:${secret}`);
    async function get(path, retried) {
      let r;
      try { r = await o.fetch(o.base + path, { method: 'GET', headers: { Authorization: auth }, credentials: 'omit', cache: 'no-store' }); } catch (e) { throw new T212Error(0, why(0)); }
      if (r.status === 429 && !retried) { await o.sleep(61000); return get(path, true); }
      if (!r.ok) throw new T212Error(r.status, why(r.status));
      return r.json();
    }
    // every page of a history list, oldest page last as Trading 212 sends them
    async function all(kind) {
      const items = []; let path = PATHS[kind] + '?limit=50', pages = 0;
      while (path && pages < MAX_PAGES) {
        if (pages) await o.sleep(GAP_MS);
        const page = await get(path);
        (Array.isArray(page && page.items) ? page.items : []).forEach(x => items.push(x));
        path = strip(page && page.nextPagePath); pages++;
        if (o.onProgress) o.onProgress(kind, items.length);
      }
      return items;
    }
    return { get, all };
  }

  // One account: the summary (needs "Account data"), then whatever else the key can see. A missing permission is
  // recorded in `has` (as the private copy does) rather than stopping everything; a wrong key stops at once.
  async function readAccount(name, key, secret, opts) {
    const c = client(key, secret, opts), has = {}, out = { name, has };
    out.summary = await c.get(PATHS.summary);
    has.summary = 'ok';
    const cur = out.summary && (out.summary.currency || out.summary.currencyCode);
    out.currency = typeof cur === 'string' && /^[A-Z]{3}$/.test(cur) ? cur : 'GBP';
    const sleep = (opts && opts.sleep) || (ms => new Promise(r => setTimeout(r, ms)));
    for (const kind of ['positions', 'orders', 'dividends', 'transactions']) {
      await sleep(kind === 'positions' ? 1200 : GAP_MS);
      try {
        out[kind] = kind === 'positions' ? await c.get(PATHS.positions) : await c.all(kind);
        has[kind] = 'ok';
      } catch (e) {
        if (e.status === 401) throw e;
        out[kind] = []; has[kind] = e.status === 403 ? 'missing' : 'error';
      }
    }
    return out;
  }

  const api = { BASE, PATHS, client, readAccount, why, T212Error };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.T212Browser = api;
})(typeof window !== 'undefined' ? window : globalThis);
