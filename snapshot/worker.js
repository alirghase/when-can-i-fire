// Your own private snapshot box: the Mac writes a small summary of your pot, your phone widget reads it.
//
// Why it exists: your live Trading 212 figures only exist on your Mac, and an iPhone widget can only read a web address.
// This keeps ONE small JSON note between them (pot, today's move, FIRE progress; never your Trading 212 key or holdings).
//
// How it is locked:
// - Two long random secrets set in Cloudflare: WRITE_TOKEN (kept on your Mac, in local/config.json) and READ_TOKEN
//   (given to the phone widget). Reading needs either; writing needs WRITE_TOKEN only, so a leaked widget can't change it.
// - Anything else, or a wrong or missing token, gets a plain refusal. It logs nothing (no console calls).
// - The note is at most 4 KB and is replaced on every write. Leaked read token? Change READ_TOKEN in Cloudflare.
// Deploy: see snapshot/README.md.
const MAX_BYTES = 4096;
const plain = (status, text) => new Response(text, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });

// compares two strings without stopping at the first difference, so timing doesn't leak how much of a guess was right
function same(a, b) {
  const x = new TextEncoder().encode(String(a)), y = new TextEncoder().encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}
function bearer(request) {
  const m = /^Bearer (\S{20,200})$/.exec(request.headers.get('Authorization') || '');
  return m ? m[1] : '';
}

export async function handle(request, env, now = Date.now()) {
  const url = new URL(request.url);
  if (url.pathname !== '/snapshot') return plain(404, 'Not found.');
  const token = bearer(request);
  const canWrite = !!env.WRITE_TOKEN && !!token && same(token, env.WRITE_TOKEN);
  const canRead = canWrite || (!!env.READ_TOKEN && !!token && same(token, env.READ_TOKEN));
  if (request.method === 'GET') {
    if (!canRead) return plain(401, 'No.');
    const v = await env.SNAP.get('latest');
    return v ? new Response(v, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }) : plain(404, 'Nothing saved yet.');
  }
  if (request.method === 'PUT') {
    if (!canWrite) return plain(401, 'No.');
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BYTES) return plain(413, 'Too big.');
    let body;
    try { body = JSON.parse(text); } catch (e) { return plain(400, 'Not JSON.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return plain(400, 'Expected an object.');
    body.savedAt = new Date(now).toISOString(); // when the Worker got it, so the phone can tell how old it is
    await env.SNAP.put('latest', JSON.stringify(body));
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  return plain(405, 'GET or PUT only.');
}

export default { fetch: (request, env) => handle(request, env) };
