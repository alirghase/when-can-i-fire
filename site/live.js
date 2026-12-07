// Your real pot from Trading 212. This only does anything on the private copy that runs on your own computer
// (local/server.py, at http://127.0.0.1:8213). On the public website it stops on the first line and makes no requests.
//
// It asks the local server for your account totals once a minute and puts them in "Investment value", so the answer,
// the chart and the map use your real pot. Your key never reaches this page: the server keeps it and sends back totals.
(function () {
  if (!/^(127\.0\.0\.1|localhost)$/.test(location.hostname) || !window.FirePlay) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const I = (n, s) => (window.FreedomIcons ? FreedomIcons.icon(n, s) : '');
  const FP = window.FirePlay, R = (window.FREEDOM_FX && FREEDOM_FX.rates) || { GBP: 1 };
  const KEY = 'afk-live.v1';
  // follow = keep "Investment value" equal to your Trading 212 total. Typing your own amount turns it off.
  let follow = true;
  try { follow = (JSON.parse(localStorage.getItem(KEY)) || { follow: true }).follow !== false; } catch (e) { /* private mode */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ follow })); } catch (e) { /* private mode */ } };
  let live = null, offline = false;

  // an account's figure in pounds (Trading 212 reports each account in its own main currency, usually GBP),
  // at the same European Central Bank rates the rest of the page uses
  const toGBP = (v, cur) => v == null ? null : cur === 'GBP' || !R[cur] || !R.GBP ? v : v / R[cur] * R.GBP;
  function totals(st) {
    const accs = (st && st.accounts || []).filter(a => a.total != null);
    const rows = accs.map(a => ({ name: a.name, total: toGBP(a.total, a.currency), gain: toGBP(a.gain, a.currency), stale: !!a.stale }));
    return { rows, sum: rows.reduce((t, a) => t + a.total, 0) };
  }

  // ---------- the line under "Investment value" ----------
  const box = document.createElement('div');
  box.className = 'live-line'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
  document.querySelector('.ask-in').after(box); // under the three boxes, full width
  const time = iso => { try { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };

  function draw() {
    const btn = $('liveBtn');
    if (offline) {
      box.innerHTML = `${I('wifi-off', 14)}<span>Can't reach your FIRE tracker on this computer. Is it still running?</span>`;
      return;
    }
    if (!live || !live.connected) {
      box.innerHTML = `<span>Fill this in from Trading 212 automatically.</span> <button type="button" class="live-link" data-act="connect">Connect</button>`;
      btn.innerHTML = '<i class="dot"></i>Connect<span class="lt"> Trading 212</span>';
      return;
    }
    const t = totals(live), errs = live.errors || [];
    btn.innerHTML = `<i class="dot"></i>Live<span class="lt"> ${esc(FP.money(t.sum))}</span>`;
    if (!t.rows.length) {
      box.innerHTML = `${I('triangle-alert', 14)}<span>${esc(errs[0] ? errs[0].message : 'Waiting for Trading 212…')}</span> <button type="button" class="live-link" data-act="connect">Keys</button>`;
      return;
    }
    const same = Math.abs(FP.pot() - t.sum) < 1;
    const parts = t.rows.map(a => `${esc(a.name)} <b class="num">${esc(FP.money(a.total))}</b>${a.stale ? ' (last known)' : ''}`).join(' + ');
    const taxable = t.rows.find(a => a.name === 'Invest' && a.gain > 0);
    // ISA growth is free of UK tax; gains in a general (Invest) account can owe capital gains tax when sold
    const cgt = taxable ? `<small class="live-tax">Before tax. Your Invest account is up ${esc(FP.money(taxable.gain))}: if you sold, gains above the £3,000 yearly allowance would be taxed (18% or 24%). ISA money is tax-free.</small>` : '';
    const err = errs.length ? `<small class="live-tax">${I('triangle-alert', 13)}${errs.map(e => esc(e.account + ': ' + e.message)).join(' ')}</small>` : '';
    box.innerHTML = follow || same
      ? `<span class="live-on"><i class="dot"></i>Live from Trading 212</span> <span>${parts} · ${esc(time(live.updated))}</span> <button type="button" class="live-link" data-act="connect">Keys</button>${cgt}${err}`
      : `<span>You typed your own amount. Trading 212 says <b class="num">${esc(FP.money(t.sum))}</b>.</span> <button type="button" class="live-link" data-act="follow">Use my Trading 212 total</button>${err}`;
  }

  function apply() {
    if (!live || !live.connected || !follow) return draw();
    const t = totals(live);
    if (t.rows.length && Math.abs(FP.pot() - t.sum) >= 0.5) FP.setPot(t.sum);
    draw();
  }

  async function poll() {
    try { live = await fetch('/api/live', { cache: 'no-store' }).then(r => r.json()); offline = false; } catch (e) { offline = true; }
    apply();
    // for the journey card (journey.js): your accounts side by side, in pounds
    const t = live && live.connected && !offline ? totals(live) : null;
    document.dispatchEvent(new CustomEvent('fire:live', { detail: t && t.rows.length ? { rows: t.rows, sum: t.sum, updated: live.updated } : null }));
  }

  $('pot').addEventListener('input', e => { if (e.isTrusted && follow && live && live.connected) { follow = false; keep(); draw(); } });
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'connect') openConnect();
    if (b.dataset.act === 'follow') { follow = true; keep(); apply(); }
  });

  // ---------- Connect: paste your Trading 212 key here; it goes to the server on this computer, not the page ----------
  const dlg = document.createElement('dialog');
  dlg.className = 'ldlg tdlg'; dlg.id = 'tdlg'; dlg.setAttribute('aria-labelledby', 'cT');
  const field = (acc, what, label) => `<label class="c-f"><span>${label}</span><input data-acc="${acc}" data-k="${what}" type="password" autocomplete="off" spellcheck="false"></label>`;
  dlg.innerHTML = `<div class="ld-in">
    <button type="button" class="cd-x ld-x" data-x aria-label="Close">×</button>
    <h2 id="cT">Connect your Trading 212</h2>
    <p class="ld-lede">Your pot fills in by itself and keeps up with the market. You only do this once.</p>
    <div class="ld-how"><ol>
      <li><b>In the Trading 212 app or website</b><span>Settings → API (Beta) → Generate API key. Each account (ISA, Invest) has its own key; do one or both.</span></li>
      <li><b>Tick “Account data”</b><span>That's all this needs. Leave “Orders – Execute” off, so the key can't trade or move money.</span></li>
      <li><b>Paste the key and the secret below</b><span>Then press Save and connect.</span></li>
    </ol></div>
    <div class="c-accts">
      <fieldset><legend>ISA <small data-hint="ISA"></small></legend>${field('ISA', 'api_key', 'API key')}${field('ISA', 'api_secret', 'Secret')}</fieldset>
      <fieldset><legend>Invest <small data-hint="Invest"></small></legend>${field('Invest', 'api_key', 'API key')}${field('Invest', 'api_secret', 'Secret')}</fieldset>
    </div>
    <p class="ld-msg c-msg" role="status" aria-live="polite"></p>
    <p class="ld-priv">${I('lock', 14)}Saved only on this computer and sent only to Trading 212. This page never sees it again.</p>
    <div class="ld-f"><button type="button" class="btn" data-save>${I('key-round', 16)}Save and connect</button><button type="button" class="btn ghost" data-x>Not now</button></div>
  </div>`;
  document.body.appendChild(dlg);
  const msg = dlg.querySelector('.c-msg');

  async function openConnect() {
    dlg.querySelectorAll('input').forEach(i => { i.value = ''; });
    msg.textContent = '';
    try {
      const info = await fetch('/api/setup', { cache: 'no-store' }).then(r => r.json());
      (info.accounts || []).forEach(a => {
        const h = dlg.querySelector(`[data-hint="${a.name}"]`); if (h) h.textContent = a.has_key ? `connected (key ${a.key_hint}). Leave empty to keep it.` : '';
      });
    } catch (e) { /* the save will say if the server is gone */ }
    if (!dlg.open) dlg.showModal();
    const first = dlg.querySelector('input'); if (first) first.focus();
  }
  const body = () => ({ accounts: ['ISA', 'Invest'].map(n => {
    const v = k => dlg.querySelector(`[data-acc="${n}"][data-k="${k}"]`).value.trim();
    return { name: n, api_key: v('api_key'), api_secret: v('api_secret') };
  }) });
  const post = (path, b) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json());

  dlg.querySelector('[data-save]').onclick = async () => {
    const b = body();
    const typed = b.accounts.filter(a => a.api_key || a.api_secret);
    const half = typed.find(a => !(a.api_key && a.api_secret));
    if (half) { msg.textContent = `${half.name}: paste both the API key and the secret.`; return; }
    msg.textContent = 'Checking with Trading 212…';
    try {
      if (typed.length) {
        const chk = await post('/api/setup/check', { accounts: typed });
        const bad = Object.entries(chk.accounts || {}).filter(([, r]) => !r.ok);
        if (bad.length) { msg.textContent = bad.map(([n, r]) => `${n}: ${r.message}`).join(' '); return; }
      }
      const res = await post('/api/setup/save', b);
      if (res.error) { msg.textContent = res.error; return; }
      msg.textContent = 'Connected. Fetching your pot…';
      follow = true; keep();
      setTimeout(async () => { await poll(); if (dlg.open) dlg.close(); }, 2500);
    } catch (e) { msg.textContent = "Couldn't reach your FIRE tracker on this computer. Is it still running?"; }
  };
  dlg.querySelectorAll('[data-x]').forEach(b => { b.onclick = () => dlg.close(); });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

  // the header button opens Connect here, instead of the "coming soon" preview the public site shows
  $('liveBtn').onclick = openConnect;
  document.documentElement.classList.add('is-local');

  poll().then(() => { if (live && !live.connected && !sessionStorage.getItem('afk-live.asked')) { sessionStorage.setItem('afk-live.asked', '1'); openConnect(); } });
  setInterval(poll, 60000);
})();
