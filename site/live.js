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
  // who = whose money the pot counts when you hold shares for someone else: 'me', 'them' or 'both'
  let follow = true, who = 'me';
  try { const k = JSON.parse(localStorage.getItem(KEY)) || {}; follow = k.follow !== false; if (['me', 'them', 'both'].includes(k.who)) who = k.who; } catch (e) { /* private mode */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ follow, who })); } catch (e) { /* private mode */ } };
  let live = null, offline = false;

  // an account's figure in pounds (Trading 212 reports each account in its own main currency, usually GBP),
  // at the same European Central Bank rates the rest of the page uses
  const toGBP = (v, cur) => v == null ? null : cur === 'GBP' || !R[cur] || !R.GBP ? v : v / R[cur] * R.GBP;
  // Shares you hold for someone else (set under "Not all yours?") are split out of each account, value and gain alike.
  // The pot counts whose you pick: yours (everything else, cash included: cash is always yours), theirs, or both.
  // total = the part counted; whole = the account as Trading 212 shows it; aside = their part.
  function totals(st) {
    const accs = (st && st.accounts || []).filter(a => a.total != null);
    const split = !!(st && st.hasGifts), w = split ? who : 'both';
    const rows = accs.map(a => {
      const whole = toGBP(a.total, a.currency), aside = toGBP(a.setAside || 0, a.currency);
      const gAll = a.gain || 0, gThem = a.setAsideGain || 0;
      const total = w === 'me' ? whole - aside : w === 'them' ? aside : whole;
      const gain = toGBP(w === 'me' ? gAll - gThem : w === 'them' ? gThem : gAll, a.currency);
      return { name: a.name, total, whole, aside, gain, stale: !!a.stale, splitMissing: !!a.splitMissing };
    });
    const sum = rows.reduce((t, a) => t + a.total, 0), aside = rows.reduce((t, a) => t + a.aside, 0);
    return { rows, sum, aside, who: w, split, giftName: (st && st.giftName) || 'Someone else', splitMissing: rows.some(a => a.splitMissing) };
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
    const gn = esc(t.giftName);
    const seg = (v, label) => `<button type="button" role="radio" aria-checked="${t.who === v}" data-who="${v}">${label}</button>`;
    const whose = t.split
      ? `<span class="live-who"><span class="seg live-seg" role="radiogroup" aria-label="Whose shares to count">${seg('me', 'Mine')}${seg('them', gn + '’s')}${seg('both', 'Both')}</span>`
        + `<small>${t.who === 'me' ? `${gn}’s ${esc(FP.money(t.aside))} not counted` : t.who === 'them' ? `only ${gn}’s shares` : 'yours and ' + gn + '’s together'}</small>`
        + ` <button type="button" class="live-link" data-act="split">Change shares</button></span>`
      : `<button type="button" class="live-link" data-act="split">Not all yours?</button>`;
    const warnSplit = t.splitMissing ? `<small class="live-tax live-warn">${I('triangle-alert', 13)}This total may include ${gn}’s shares: see the note below.</small>` : '';
    // ISA growth is free of UK tax; gains in a general (Invest) account can owe capital gains tax when sold
    const whoseInv = t.who === 'me' ? 'Your part of the Invest account' : t.who === 'them' ? `${gn}’s part of the Invest account` : 'The Invest account';
    const cgt = taxable ? `<small class="live-tax">Before tax. ${whoseInv} is up ${esc(FP.money(taxable.gain))}: if you sold, gains above the £3,000 yearly allowance would be taxed (18% or 24%). ISA money is tax-free.</small>` : '';
    const err = errs.length ? `<small class="live-tax">${I('triangle-alert', 13)}${errs.map(e => esc(e.account + ': ' + e.message)).join(' ')}</small>` : '';
    const deep = ' <a class="live-link" href="t212/">Your Trading 212 in depth ›</a>';
    box.innerHTML = follow || same
      ? `<span class="live-on"><i class="dot"></i>Live from Trading 212</span> <span>${parts} · ${esc(time(live.updated))}</span> <button type="button" class="live-link" data-act="connect">Keys</button>${deep}${whose}${warnSplit}${cgt}${err}`
      : `<span>You typed your own amount. Trading 212 says <b class="num">${esc(FP.money(t.sum))}</b>.</span> <button type="button" class="live-link" data-act="follow">Use my Trading 212 total</button>${err}`;
  }

  function apply() {
    if (!live || !live.connected || !follow) return draw();
    const t = totals(live);
    if (t.rows.length && Math.abs(FP.pot() - t.sum) >= 0.5) FP.setPot(t.sum);
    draw();
  }

  // after saving: the server re-reads Trading 212 (a few seconds, it keeps to their rate limits); wait for the new figures
  // `saved` is the time of your save; a refresh that started before it still has the old settings, so wait past it
  async function pollUntilNew(saved) {
    const was = live && live.updated;
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 1000)); await poll();
      if (live && (saved != null ? live.configSaved != null && live.configSaved >= saved : live.updated !== was)) return;
    }
  }
  // for the journey card (journey.js): the accounts side by side in pounds, for whose shares you picked
  function announce() {
    const t = live && live.connected && !offline ? totals(live) : null;
    document.dispatchEvent(new CustomEvent('fire:live', { detail: t && t.rows.length ? { rows: t.rows, sum: t.sum, updated: live.updated } : null }));
  }
  async function poll() {
    try { live = await fetch('/api/live', { cache: 'no-store' }).then(r => r.json()); offline = false; } catch (e) { offline = true; }
    apply();
    announce();
  }

  // from the "Your Trading 212" page: "Use my saving pace in my plan"
  try {
    const m = localStorage.getItem('afk-t212.monthly');
    if (m != null) { localStorage.removeItem('afk-t212.monthly'); if (FP.setMonthly && +m >= 0) FP.setMonthly(+m); }
  } catch (e) { /* private mode */ }
  // share your FIRE levels and the major cities' unlock amounts with the server on this computer, so it can tell you (a Mac
  // notification) when you pass one: "Level unlocked: Halfway", "You can now live in Bangkok"
  let sentLevels = '', lt = null;
  const shareLevels = st => {
    const lv = ((st && st.levels) || []).filter(l => l && l.id && l.target > 0).map(l => ({ id: l.id, target: Math.round(l.target) }));
    const cities = ((st && st.cities) || []).filter(c => c && c.key && c.need > 0).map(c => ({ key: c.key, city: c.city, target: Math.round(c.need), monthly: Math.round(c.annual / 12) }));
    const basis = st && st.basis ? { place: String(st.basis.place || ''), own: !!st.basis.own } : null;
    const j = JSON.stringify([lv, cities, basis]);
    if (!lv.length || j === sentLevels) return;
    clearTimeout(lt);
    lt = setTimeout(() => {
      fetch('/api/alerts/levels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ levels: lv, cities, basis }) })
        .then(r => { if (r.ok) sentLevels = j; }).catch(() => {});
    }, 2000);
  };
  document.addEventListener('fire:render', e => shareLevels(e.detail));
  shareLevels(window.FireState);

  $('pot').addEventListener('input', e => { if (e.isTrusted && follow && live && live.connected) { follow = false; keep(); draw(); } });
  box.addEventListener('click', e => {
    const wb = e.target.closest('[data-who]');
    if (wb) { who = wb.dataset.who; follow = true; keep(); apply(); announce(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'connect') openConnect();
    if (b.dataset.act === 'follow') { follow = true; keep(); apply(); }
    if (b.dataset.act === 'split') openSplit();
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
      <li><b>Tick “Account data” and “Portfolio”</b><span>Portfolio lets it leave out shares you hold for someone else. Leave “Orders – Execute” off, so the key can't trade or move money.</span></li>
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
      await pollUntilNew(res.saved); if (dlg.open) dlg.close();
    } catch (e) { msg.textContent = "Couldn't reach your FIRE tracker on this computer. Is it still running?"; }
  };
  dlg.querySelectorAll('[data-x]').forEach(b => { b.onclick = () => dlg.close(); });
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

  // ---------- Not all yours? Shares you hold for someone else (a parent, a child) are left out of your pot ----------
  const sdl = document.createElement('dialog');
  sdl.className = 'ldlg tdlg'; sdl.id = 'splitDlg'; sdl.setAttribute('aria-labelledby', 'spT');
  sdl.innerHTML = `<div class="ld-in">
    <button type="button" class="cd-x ld-x" data-x aria-label="Close">×</button>
    <h2 id="spT">Shares that aren't yours</h2>
    <p class="ld-lede">If some shares in your account belong to someone else, type how many of each are theirs. The rest are yours. Their part is left out of your pot, so your FIRE answer counts only your own money.</p>
    <label class="c-f sp-name"><span>Whose are they?</span><input id="spName" maxlength="30" placeholder="For example Mum" autocomplete="off"></label>
    <div class="sp-list" id="spList"></div>
    <p class="ld-msg c-msg" id="spMsg" role="status" aria-live="polite"></p>
    <p class="ld-priv">${I('lock', 14)}Saved only on this computer.</p>
    <div class="ld-f"><button type="button" class="btn" data-ssave>Save</button><button type="button" class="btn ghost" data-x>Cancel</button></div>
  </div>`;
  document.body.appendChild(sdl);
  const num = v => (Math.round(v * 10000) / 10000).toLocaleString('en-GB', { maximumFractionDigits: 4 });
  function openSplit() {
    const hs = (live && live.holdings) || [];
    $('spName').value = live && live.hasGifts ? live.giftName : '';
    $('spMsg').textContent = '';
    const gn = () => esc($('spName').value.trim() || 'Theirs');
    $('spList').innerHTML = hs.length ? `<div class="sp-row sp-head"><span>Holding</span><span>In the account</span><span id="spTh">${gn()}</span><span>Yours</span></div>` + hs.map((h, i) =>
      `<label class="sp-row"><span><b>${esc(h.name || h.ticker)}</b><small>${esc(h.account)} · ${esc(h.ticker)}</small></span><span class="num">${num(h.quantity)}</span>`
      + `<input data-i="${i}" inputmode="decimal" autocomplete="off" value="${h.asideShares > 0 ? num(h.asideShares).replace(/,/g, '') : ''}" placeholder="0" aria-label="Shares of ${esc(h.name || h.ticker)} in ${esc(h.account)} that aren't yours">`
      + `<span class="num sp-mine" id="spM${i}" aria-live="polite"></span></label>`).join('')
      : `<p class="live-tax">Your holdings aren't showing yet. The key needs the “Portfolio” permission as well as “Account data”: make a new key with both ticked and paste it under Keys.</p>`;
    // "Yours" = in the account − theirs, worked out as you type, with each part's value today
    const showMine = () => {
      const th = $('spTh'); if (th) th.textContent = $('spName').value.trim() || 'Theirs';
      sdl.querySelectorAll('#spList input').forEach(inp => {
        const h = hs[+inp.dataset.i], el = $('spM' + inp.dataset.i);
        const t = inp.value.trim() === '' ? 0 : +inp.value.replace(/,/g, '');
        if (!isFinite(t) || t < 0 || t > h.quantity + 1e-9) { el.innerHTML = '<small class="live-warn">check</small>'; return; }
        const mine = h.quantity - t, f = h.quantity > 0 ? mine / h.quantity : 1;
        el.innerHTML = `<b>${num(mine)}</b>${h.value != null && t > 0 ? `<small>${esc(FP.money(h.value * f))} yours · ${esc(FP.money(h.value * (1 - f)))} theirs</small>` : ''}`;
      });
    };
    $('spList').oninput = showMine; $('spName').oninput = showMine;
    showMine();
    if (!sdl.open) sdl.showModal();
  }
  sdl.querySelector('[data-ssave]').onclick = async () => {
    const hs = (live && live.holdings) || [], gifts = [];
    for (const inp of sdl.querySelectorAll('#spList input')) {
      const h = hs[+inp.dataset.i], v = inp.value.trim() === '' ? 0 : +inp.value.replace(/,/g, '');
      if (!isFinite(v) || v < 0) { $('spMsg').textContent = `${h.name || h.ticker}: type a number of shares, 0 or more.`; inp.focus(); return; }
      if (v > h.quantity + 1e-9) { $('spMsg').textContent = `${h.name || h.ticker}: that's more than the ${num(h.quantity)} you hold.`; inp.focus(); return; }
      gifts.push({ account: h.account, ticker: h.ticker, shares: v });
    }
    try {
      const res = await post('/api/setup/split', { gift_name: $('spName').value.trim(), gifts });
      if (res.error) { $('spMsg').textContent = res.error; return; }
      $('spMsg').textContent = 'Saved. Updating your pot…';
      await pollUntilNew(res.saved); if (sdl.open) sdl.close();
    } catch (e) { $('spMsg').textContent = "Couldn't reach your FIRE tracker on this computer. Is it still running?"; }
  };
  sdl.querySelectorAll('[data-x]').forEach(b => { b.onclick = () => sdl.close(); });
  sdl.addEventListener('click', e => { if (e.target === sdl) sdl.close(); });

  // the header button opens Connect here, instead of the "coming soon" preview the public site shows
  $('liveBtn').onclick = openConnect;
  document.documentElement.classList.add('is-local');

  poll().then(() => { if (live && !live.connected && !sessionStorage.getItem('afk-live.asked')) { sessionStorage.setItem('afk-live.asked', '1'); openConnect(); } });
  setInterval(poll, 60000);
})();
