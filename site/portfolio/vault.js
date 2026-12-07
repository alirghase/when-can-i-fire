// Locking your accounts with a passphrase, for the backup file (and later for broker keys kept in this browser).
// AES-GCM 256-bit encryption with a key made from your passphrase by PBKDF2-SHA-256 (600,000 rounds, as OWASP
// recommends for that hash), a fresh random salt and nonce each time. Uses the browser's built-in Web Crypto, so
// nothing is sent anywhere. If you forget the passphrase, the file can't be opened: there is no reset.
(function (root) {
  'use strict';
  // Web Crypto only exists on secure (https) pages, which the public site is
  const subtle = () => {
    const s = (root.crypto && root.crypto.subtle) || (globalThis.crypto && globalThis.crypto.subtle);
    if (!s) throw new Error('Locking needs a secure (https) page.');
    return s;
  };
  const rand = n => (root.crypto || globalThis.crypto).getRandomValues(new Uint8Array(n));
  const ITER = 600000;
  const b64 = u8 => { let s = ''; u8.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  async function keyFrom(pass, salt, iter) {
    const base = await subtle().importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  // Returns a plain object safe to save as JSON. `iter` is only for tests; leave it out.
  async function lock(data, pass, iter) {
    if (!pass) throw new Error('A passphrase is needed.');
    const it = iter || ITER, salt = rand(16), iv = rand(12);
    const key = await keyFrom(pass, salt, it);
    const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))));
    return { app: 'when-can-i-fire', v: 1, kdf: 'PBKDF2-SHA256', iter: it, salt: b64(salt), iv: b64(iv), data: b64(ct) };
  }

  // Throws "Wrong passphrase, or the file was changed." when it can't be opened (AES-GCM checks both at once).
  async function unlock(box, pass) {
    if (!box || box.app !== 'when-can-i-fire' || box.v !== 1 || box.kdf !== 'PBKDF2-SHA256') throw new Error('This isn’t a When can I FIRE? backup file.');
    const iter = +box.iter;
    if (!(iter >= 100000 && iter <= 10000000)) throw new Error('This backup file looks damaged.');
    const key = await keyFrom(pass || '', unb64(box.salt), iter);
    let pt;
    try { pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data)); } catch (e) { throw new Error('Wrong passphrase, or the file was changed.'); }
    return JSON.parse(new TextDecoder().decode(pt));
  }

  const api = { lock, unlock, ITER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PortfolioVault = api;
})(typeof window !== 'undefined' ? window : globalThis);
