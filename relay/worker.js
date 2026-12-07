// A pass-through relay so the public website can read Trading 212 with a visitor's own key.
//
// Why it exists: Trading 212's API sends no CORS headers, so a web page can't read its answers directly (checked
// Dec 2026). This forwards a small, fixed set of read-only requests and adds the headers a browser needs.
//
// What it will and won't do:
// - GET only, only to live.trading212.com, only the paths in ALLOWED (account summary, holdings, history lists).
//   It can't place orders or move money even with a key that could.
// - Only pages from ORIGINS may use it.
// - It forwards the Authorization header and nothing else, stores nothing, and logs nothing (no console calls).
//   Cloudflare's own request logs are off by default for Workers; keep "Workers Logs" off in the dashboard.
// Deploy: see relay/README.md.
const UPSTREAM = 'https://live.trading212.com';
const ORIGINS = ['https://alirghase.github.io'];
const ALLOWED = [
  /^\/api\/v0\/equity\/account\/summary$/,
  /^\/api\/v0\/equity\/positions$/,
  /^\/api\/v0\/equity\/history\/(orders|dividends|transactions)$/,
];
const PASS_BACK = ['content-type', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'x-ratelimit-period'];

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET',
    'Access-Control-Allow-Headers': 'Authorization',
    'Access-Control-Expose-Headers': PASS_BACK.join(', '),
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const plain = (status, text, extra) => new Response(text, { status, headers: Object.assign({ 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }, extra || {}) });

// The query string is kept only if it is the paging Trading 212 itself uses (limit, cursor, ticker, time).
function cleanQuery(search) {
  const q = new URLSearchParams(search), out = new URLSearchParams();
  for (const [k, v] of q) {
    if (!['limit', 'cursor', 'ticker', 'time'].includes(k) || v.length > 100) return null;
    out.append(k, v);
  }
  return out.toString();
}

export async function handle(request, fetchImpl) {
  const origin = request.headers.get('Origin') || '';
  if (!ORIGINS.includes(origin)) return plain(403, 'Not allowed from this site.');
  const h = cors(origin);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (request.method !== 'GET') return plain(405, 'Only GET.', h);
  const url = new URL(request.url);
  if (!ALLOWED.some(r => r.test(url.pathname))) return plain(404, 'Not a path this relay forwards.', h);
  const q = cleanQuery(url.search);
  if (q === null) return plain(400, 'Unexpected query.', h);
  const auth = request.headers.get('Authorization');
  if (!auth || !/^Basic [A-Za-z0-9+/=]{4,600}$/.test(auth)) return plain(401, 'Missing key.', h);
  let up;
  try {
    up = await fetchImpl(UPSTREAM + url.pathname + (q ? '?' + q : ''), { method: 'GET', headers: { Authorization: auth, 'User-Agent': 'when-can-i-fire-relay/1.0' }, redirect: 'manual' });
  } catch (e) {
    return plain(502, 'Trading 212 could not be reached.', h);
  }
  const out = new Headers(h);
  out.set('Cache-Control', 'no-store');
  for (const k of PASS_BACK) { const v = up.headers.get(k); if (v) out.set(k, v); }
  return new Response(up.body, { status: up.status, headers: out });
}

export default { fetch: request => handle(request, fetch) };
