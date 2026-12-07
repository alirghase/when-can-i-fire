// "Your accounts": add what you hold with each broker (Trading 212, Freetrade, Hargreaves Lansdown, Vanguard, a pension…)
// and the FIRE answer uses the total. Everything stays in this browser: values are typed in or read from a broker's
// file on your device (site/portfolio/csv.js), and nothing is sent anywhere. A backup file can be locked with a
// passphrase (site/portfolio/vault.js) to move your accounts to another device.
//
// On the private copy that runs on your computer (127.0.0.1), live.js already fills the pot from Trading 212, so this
// stays out of the way there.
(function () {
  // The Trading 212 relay (relay/worker.js), deployed on Cloudflare: Trading 212 doesn't let web pages read its API
  // directly. Empty would hide "Connect with a key". If it moves, change connect-src in index.html too.
  const RELAY = 'https://fire-t212-relay.alirghase.workers.dev';
  if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) || !window.FirePlay || !window.PortfolioModel) return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const I = (n, s) => (window.FreedomIcons ? FreedomIcons.icon(n, s) : '');
  const FP = window.FirePlay, M = window.PortfolioModel, CSV = window.PortfolioCSV, V = window.PortfolioVault;
  const R = (window.FREEDOM_FX && FREEDOM_FX.rates) || { GBP: 1 };
  const toGBP = (v, cur) => cur === 'GBP' || !R[cur] || !R.GBP ? v : v / R[cur] * R.GBP;
  const gbp = n => '£' + Math.round(n).toLocaleString('en-GB');

  // ---------- saved in this browser only ----------
  const KEY = 'afk-accounts.v1';
  let st = { accounts: [], whose: 'me', pensions: true, follow: true };
  try {
    const k = JSON.parse(localStorage.getItem(KEY)) || {};
    st.accounts = (Array.isArray(k.accounts) ? k.accounts : []).slice(0, 50).map(M.cleanAccount);
    if (['me', 'partner', 'both'].includes(k.whose)) st.whose = k.whose;
    st.pensions = k.pensions !== false; st.follow = k.follow !== false;
  } catch (e) { /* private mode */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* private mode */ } };
  const sum = () => M.summarise(st.accounts, { whose: st.whose, includePensions: st.pensions });
  const shared = () => st.accounts.some(a => a.owner !== 'me');

  // ---------- the line under "Investment value" ----------
  const box = document.createElement('div');
  box.className = 'live-line acc-line'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
  document.querySelector('.ask-in').after(box);

  function draw() {
    if (!st.accounts.length) {
      box.innerHTML = `<span>Investments in more than one place?</span> <button type="button" class="live-link" data-act="open">Add your accounts</button>`;
      return announce(null);
    }
    const s = sum(), same = Math.abs(FP.pot() - s.total) < 1;
    const parts = s.rows.map(r => `${esc(r.name)} <b class="num">${esc(FP.money(r.value))}</b>${r.pension && !st.pensions ? ' (not counted)' : ''}`).join(' + ');
    const seg = (v, l) => `<button type="button" role="radio" aria-checked="${st.whose === v}" data-whose="${v}">${l}</button>`;
    const whose = shared() ? `<span class="seg live-seg" role="radiogroup" aria-label="Whose money to count">${seg('me', 'Mine')}${seg('partner', 'Partner’s')}${seg('both', 'Both')}</span>` : '';
    const pens = s.pensions > 0 ? `<label class="acc-pen"><input type="checkbox" data-act="pensions" ${st.pensions ? 'checked' : ''}> Count pensions (${esc(FP.money(s.pensions))})</label>` : '';
    const notes = [];
    if (s.pensions > 0 && st.pensions) notes.push('Pension money can’t be taken before 55 (57 from April 2028), so an earlier FIRE date needs enough outside pensions to bridge the gap.');
    if (s.taxableGain > 0) notes.push(`Before tax. Your general accounts are up ${esc(FP.money(s.taxableGain))}: if you sold, gains above the £3,000 yearly allowance would be taxed (18% or 24%). ISA money is tax-free.`);
    if (shared() && st.whose !== 'both') notes.push('Joint accounts count half each.');
    box.innerHTML = st.follow || same
      ? `<span class="live-on">${I('wallet', 14)}Your accounts</span> <span>${parts}</span> <button type="button" class="live-link" data-act="open">Edit</button>${whose}${pens}${notes.map(n => `<small class="live-tax">${n}</small>`).join('')}`
      : `<span>You typed your own amount. Your accounts add up to <b class="num">${esc(FP.money(s.total))}</b>.</span> <button type="button" class="live-link" data-act="follow">Use my accounts</button> <button type="button" class="live-link" data-act="open">Edit</button>`;
    announce(s);
  }
  // for the journey card (journey.js): the accounts side by side
  function announce(s) {
    const rows = s ? s.rows.filter(r => !(r.pension && !st.pensions)).map(r => ({ name: r.name, total: r.value, gain: r.gain })) : [];
    document.dispatchEvent(new CustomEvent('fire:live', { detail: rows.length ? { rows, sum: s.total, label: 'Accounts' } : null }));
  }
  function apply() {
    if (st.accounts.length && st.follow) { const t = sum().total; if (Math.abs(FP.pot() - t) >= 0.5) FP.setPot(t); }
    draw();
  }
  $('pot').addEventListener('input', e => { if (e.isTrusted && st.follow && st.accounts.length) { st.follow = false; keep(); draw(); } });
  box.addEventListener('click', e => {
    const w = e.target.closest('[data-whose]');
    if (w) { st.whose = w.dataset.whose; st.follow = true; keep(); apply(); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'open') openList();
    if (b.dataset.act === 'follow') { st.follow = true; keep(); apply(); }
  });
  box.addEventListener('change', e => { if (e.target.dataset.act === 'pensions') { st.pensions = e.target.checked; st.follow = true; keep(); apply(); } });

  // ---------- the dialog: your accounts, add or edit one, backup ----------
  const dlg = document.createElement('dialog');
  dlg.className = 'ldlg acc-dlg'; dlg.setAttribute('aria-labelledby', 'accT');
  document.body.appendChild(dlg);
  const opt = (obj, cur) => Object.keys(obj).map(k => `<option value="${esc(k)}" ${k === cur ? 'selected' : ''}>${esc(typeof obj[k] === 'string' ? obj[k] : obj[k].label)}</option>`).join('');
  const close = () => { if (dlg.open) dlg.close(); };
  dlg.addEventListener('click', e => { if (e.target === dlg) close(); });

  function openList(msg) {
    const s = M.summarise(st.accounts, { whose: 'both' });
    const rows = st.accounts.map(a => `<li><div><b>${esc(a.name)}</b><small>${esc([a.broker, M.WRAPPERS[a.wrapper].label, M.OWNERS[a.owner]].filter(Boolean).join(' · '))}${a.source === 'file' ? ` · ${a.holdings.length} holding${a.holdings.length === 1 ? '' : 's'} from a file` : a.source === 'api' ? ` · read ${esc(a.updated)}` : ''}</small></div>
      <b class="num">${esc(gbp(M.accountValue(a)))}</b><button type="button" class="live-link" data-edit="${esc(a.id)}">Edit</button></li>`).join('');
    dlg.innerHTML = `<div class="ld-in">
      <button type="button" class="cd-x ld-x" data-x aria-label="Close">×</button>
      <h2 id="accT">Your accounts</h2>
      <p class="ld-lede">Add each place you invest. The FIRE answer uses the total.</p>
      ${st.accounts.length ? `<ul class="acc-list">${rows}</ul><p class="acc-tot">All accounts, everyone’s: <b class="num">${esc(gbp(s.all))}</b></p>` : ''}
      <p class="ld-msg" role="status" aria-live="polite">${msg || ''}</p>
      <div class="ld-f"><button type="button" class="btn" data-add>${I('plus', 16)}Add an account</button>${st.accounts.length ? '<button type="button" class="btn ghost" data-x>Done</button>' : ''}</div>
      <details class="acc-more"><summary>${I('lock', 14)}Backup, and moving to another device</summary>
        <p>Your accounts are saved in this browser only. A backup file locked with a passphrase moves them to another device. Without the passphrase it can’t be opened, and there is no reset.</p>
        <label class="c-f"><span>Passphrase</span><input type="password" data-pass autocomplete="new-password" spellcheck="false"></label>
        <div class="ld-f"><button type="button" class="btn ghost" data-backup ${st.accounts.length ? '' : 'disabled'}>Download locked backup</button>
        <label class="btn ghost acc-file">Open a backup<input type="file" accept=".json,application/json" data-restore hidden></label></div>
        ${st.accounts.length ? '<p><button type="button" class="live-link" data-wipe>Remove all accounts from this browser</button></p>' : ''}
      </details>
      <p class="ld-priv">${I('lock', 14)}Nothing you add here leaves this browser. Educational, not financial advice.</p>
    </div>`;
    if (!dlg.open) dlg.showModal();
  }

  function openEdit(id) {
    const a = st.accounts.find(x => x.id === id) || Object.assign(M.cleanAccount({ source: 'typed' }), { name: '' });
    const isNew = !st.accounts.some(x => x.id === a.id);
    const canKey = !!(RELAY && window.T212Browser && window.T212Calc);
    let read = a.source === 'file' ? { holdings: a.holdings, total: a.holdings.reduce((t, h) => t + h.value, 0) } : null, fileText = null;
    dlg.innerHTML = `<div class="ld-in">
      <button type="button" class="cd-x ld-x" data-back aria-label="Back">×</button>
      <h2 id="accT">${isNew ? 'Add an account' : 'Edit ' + esc(a.name)}</h2>
      <div class="acc-form">
        <label class="c-f"><span>Name</span><input data-f="name" value="${esc(a.name)}" placeholder="e.g. Freetrade ISA" maxlength="60" autocomplete="off"></label>
        <label class="c-f"><span>Broker or app</span><select data-f="broker"><option value=""></option>${M.BROKERS.map(b => `<option ${b === a.broker ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
        <label class="c-f"><span>Type of account</span><select data-f="wrapper">${opt(M.WRAPPERS, a.wrapper)}</select></label>
        <label class="c-f"><span>Whose</span><select data-f="owner">${opt(M.OWNERS, a.owner)}</select></label>
      </div>
      <p class="acc-note" data-note></p>
      <div class="seg acc-how" role="radiogroup" aria-label="How to add its value">
        <button type="button" role="radio" data-how="typed" aria-checked="${a.source === 'typed' || (a.source === 'api' && !canKey)}">Type its value</button>
        <button type="button" role="radio" data-how="file" aria-checked="${a.source === 'file'}">Read a broker’s file</button>
        ${canKey ? `<button type="button" role="radio" data-how="api" aria-checked="${a.source === 'api'}">Connect with a key</button>` : ''}
      </div>
      ${canKey ? `<div data-pane="api" ${a.source === 'api' ? '' : 'hidden'}>
        <p class="acc-help">In Trading 212: Settings → API (Beta) → Generate API key. Tick <b>Account data</b>, <b>Portfolio</b> and the three <b>History</b> boxes, and leave every order box off so the key can’t trade. Each account (ISA, Invest) has its own key.</p>
        <label class="c-f"><span>API key</span><input data-f="key" type="password" autocomplete="off" spellcheck="false"></label>
        <label class="c-f"><span>Secret</span><input data-f="secret" type="password" autocomplete="off" spellcheck="false"></label>
        <p class="acc-help">The key is used once to read this account, through our open-source relay that stores nothing, and isn’t kept. To update the figures later, connect again.${a.source === 'api' && a.updated ? ` Last read ${esc(a.updated)}.` : ''}</p>
      </div>` : ''}
      <div data-pane="typed" ${a.source === 'typed' || (a.source === 'api' && !canKey) ? '' : 'hidden'}>
        <label class="c-f"><span>Value today, in £</span><input data-f="value" inputmode="decimal" value="${a.source === 'typed' && a.value ? esc(a.value) : ''}" autocomplete="off"></label>
      </div>
      <div data-pane="file" ${a.source === 'file' ? '' : 'hidden'}>
        <p class="acc-help">Download your holdings or portfolio as a CSV file from your broker’s website, then pick it here. It’s read on this device, not uploaded. No file? <a href="#" data-template>Use our template</a>.</p>
        <label class="btn ghost acc-file">${I('archive', 16)}Pick a CSV file<input type="file" accept=".csv,text/csv,.txt" data-csv hidden></label>
        <label class="c-f acc-cur"><span>Amounts in the file are in</span><select data-f="cur"><option>GBP</option><option>USD</option><option>EUR</option></select></label>
        <div data-map></div>
        <div data-preview></div>
        <label class="c-f"><span>Cash in this account, in £ (if the file leaves it out)</span><input data-f="cash" inputmode="decimal" value="${a.cash ? esc(a.cash) : ''}" autocomplete="off"></label>
      </div>
      <p class="ld-msg" role="status" aria-live="polite" data-msg></p>
      <div class="ld-f"><button type="button" class="btn" data-save>${I('check', 16)}Save</button><button type="button" class="btn ghost" data-back>Cancel</button>
      ${isNew ? '' : '<button type="button" class="live-link acc-del" data-del>Remove this account</button>'}</div>
    </div>`;
    const q = s => dlg.querySelector(s), f = k => q(`[data-f="${k}"]`);
    const note = () => { q('[data-note]').textContent = M.WRAPPERS[f('wrapper').value].note; };
    f('wrapper').onchange = note; note();
    let how = a.source === 'api' && !canKey ? 'typed' : a.source;
    q('.acc-how').addEventListener('click', e => {
      const b = e.target.closest('[data-how]'); if (!b) return; how = b.dataset.how;
      dlg.querySelectorAll('[data-how]').forEach(x => x.setAttribute('aria-checked', x === b));
      dlg.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== how; });
    });
    const LABELS = { name: 'Name', ticker: 'Ticker', quantity: 'Quantity', price: 'Price', value: 'Value', cost: 'Cost' };
    function showRead(map) {
      if (fileText == null) { if (read) q('[data-preview]').innerHTML = `<p class="acc-ok">${read.holdings.length} holdings, ${esc(gbp(read.total))}.</p>`; return; }
      const r = CSV.readHoldings(fileText, map), cur = f('cur').value;
      r.holdings.forEach(h => { h.value = toGBP(h.value, cur); if (h.cost != null) h.cost = toGBP(h.cost, cur); });
      r.total = r.holdings.reduce((t, h) => t + h.value, 0);
      read = r;
      const col = k => `<label class="c-f"><span>${LABELS[k]}</span><select data-col="${k}"><option value="-1">(none)</option>${r.headers.map((h, i) => `<option value="${i}" ${r.mapping[k] === i ? 'selected' : ''}>${esc(h || 'Column ' + (i + 1))}</option>`).join('')}</select></label>`;
      q('[data-map]').innerHTML = `<details class="acc-cols" ${r.warnings.length ? 'open' : ''}><summary>Which column is which</summary><div class="acc-form">${Object.keys(LABELS).map(col).join('')}</div>
        <label class="acc-pen"><input type="checkbox" data-pence ${r.mapping.pence ? 'checked' : ''}> Prices are in pence</label></details>`;
      const top = r.holdings.slice().sort((x, y) => y.value - x.value).slice(0, 6);
      q('[data-preview]').innerHTML = r.warnings.map(w => `<p class="acc-warn">${I('triangle-alert', 14)}${esc(w)}</p>`).join('')
        + (r.holdings.length ? `<p class="acc-ok">${r.holdings.length} holding${r.holdings.length === 1 ? '' : 's'}, <b>${esc(gbp(r.total))}</b>${r.skipped ? ` (${r.skipped} row${r.skipped === 1 ? '' : 's'} skipped: totals, blanks or no value)` : ''}. Check it matches your broker.</p>
          <ul class="acc-top">${top.map(h => `<li><span>${esc(h.name)}</span><b class="num">${esc(gbp(h.value))}</b></li>`).join('')}${r.holdings.length > top.length ? `<li><span>and ${r.holdings.length - top.length} more</span></li>` : ''}</ul>` : '');
    }
    const remap = () => {
      const m = {}; dlg.querySelectorAll('[data-col]').forEach(s => { m[s.dataset.col] = +s.value; });
      const p = q('[data-pence]'); if (p) m.pence = p.checked;
      showRead(m);
    };
    q('[data-map]').addEventListener('change', remap);
    f('cur').onchange = () => (fileText == null ? null : remap());
    showRead();
    q('[data-csv]').onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      e.target.value = '';
      if (file.size > 5e6) { q('[data-msg]').textContent = 'That file is over 5 MB: is it the holdings file?'; return; }
      fileText = await file.text(); showRead();
      if (!f('name').value) f('name').value = file.name.replace(/\.(csv|txt)$/i, '').slice(0, 60);
    };
    q('[data-template]').onclick = e => { e.preventDefault(); download('holdings-template.csv', CSV.TEMPLATE, 'text/csv'); };
    dlg.querySelectorAll('[data-back]').forEach(b => { b.onclick = () => openList(); });
    if (q('[data-del]')) q('[data-del]').onclick = () => { st.accounts = st.accounts.filter(x => x.id !== a.id); keep(); apply(); openList(`Removed ${esc(a.name)}.`); };
    q('[data-save]').onclick = async () => {
      if (how === 'api') return saveFromKey();
      const val = CSV.parseAmount(f('value').value), cash = CSV.parseAmount(f('cash').value) || 0, msg = q('[data-msg]');
      if (how === 'typed' && (val == null || val < 0)) { msg.textContent = 'Type the account’s value in pounds.'; return; }
      if (how === 'file' && !(read && read.holdings.length)) { msg.textContent = 'Pick a file with at least one holding, or type the value instead.'; return; }
      const next = M.cleanAccount({ id: a.id, name: f('name').value.trim() || f('broker').value || M.WRAPPERS[f('wrapper').value].label, broker: f('broker').value,
        wrapper: f('wrapper').value, owner: f('owner').value, source: how, value: how === 'typed' ? val : 0, holdings: how === 'file' ? read.holdings : [],
        cash: how === 'file' ? cash : 0, updated: new Date().toISOString().slice(0, 10) });
      const i = st.accounts.findIndex(x => x.id === a.id);
      if (i >= 0) st.accounts[i] = next; else st.accounts.push(next);
      st.follow = true; keep(); apply(); openList(`Saved ${esc(next.name)}.`);
    };
    // Read the account with the key, through the relay, then keep the holdings and cash (in pounds) and drop the key
    async function saveFromKey() {
      const key = f('key').value.trim(), secret = f('secret').value.trim(), msg = q('[data-msg]'), btn = q('[data-save]');
      if (!key || !secret) { msg.textContent = 'Paste both the API key and the secret.'; return; }
      btn.disabled = true; msg.textContent = 'Reading your account from Trading 212…';
      try {
        const raw = await T212Browser.readAccount('Account', key, secret, { fetch: (u, i) => fetch(u, i), base: RELAY.replace(/\/$/, '') + '/api/v0',
          onProgress: (kind, n) => { msg.textContent = `Reading your ${kind}… ${n}`; } });
        const r = T212Calc.analyse([raw]), acc = r.accounts[0], cur = raw.currency;
        const holdings = T212Calc.positions(raw.positions, 'Account').map(p => ({ name: p.name || p.ticker, ticker: p.ticker, quantity: p.qty,
          value: toGBP(p.value, cur), cost: p.cost == null ? null : toGBP(p.cost, cur) }));
        const next = M.cleanAccount({ id: a.id, name: f('name').value.trim() || 'Trading 212 ' + (f('wrapper').value === 'ISA' ? 'ISA' : 'Invest'), broker: 'Trading 212',
          wrapper: f('wrapper').value, owner: f('owner').value, source: 'api', holdings, cash: toGBP(acc.cash, cur), updated: new Date().toISOString().slice(0, 10) });
        const missing = Object.keys(raw.has).filter(k => raw.has[k] !== 'ok');
        const i = st.accounts.findIndex(x => x.id === a.id);
        if (i >= 0) st.accounts[i] = next; else st.accounts.push(next);
        st.follow = true; keep(); apply();
        openList(`Read ${esc(next.name)}: ${esc(gbp(M.accountValue(next)))}.${missing.length ? ` The key couldn’t see your ${esc(missing.join(', '))}; that’s fine for the total.` : ''}`);
      } catch (e) {
        msg.textContent = e.message || 'Something went wrong reading Trading 212.';
      } finally { btn.disabled = false; ['key', 'secret'].forEach(k => { const x = f(k); if (x) x.value = ''; }); }
    }
    f('name').focus();
  }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const l = document.createElement('a'); l.href = url; l.download = name; document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  dlg.addEventListener('click', async e => {
    const t = e.target, msg = dlg.querySelector('.ld-msg');
    if (t.closest('[data-x]')) return close();
    if (t.closest('[data-add]')) return openEdit(null);
    const ed = t.closest('[data-edit]'); if (ed) return openEdit(ed.dataset.edit);
    if (t.closest('[data-backup]')) {
      const pass = dlg.querySelector('[data-pass]').value;
      if (pass.length < 8) { msg.textContent = 'Use a passphrase of at least 8 characters (a few words is best).'; return; }
      msg.textContent = 'Locking…';
      try {
        const box = await V.lock({ accounts: st.accounts, whose: st.whose, pensions: st.pensions }, pass);
        download(`fire-accounts-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(box), 'application/json');
        msg.textContent = 'Backup downloaded. Keep the passphrase somewhere safe.';
      } catch (err) { msg.textContent = err.message; }
    }
    if (t.closest('[data-wipe]')) { st.accounts = []; keep(); apply(); openList('All accounts removed from this browser.'); }
  });
  dlg.addEventListener('change', async e => {
    if (!e.target.matches('[data-restore]')) return;
    const msg = dlg.querySelector('.ld-msg'), file = e.target.files[0]; if (!file) return;
    e.target.value = ''; // so picking the same file again (after fixing the passphrase) tries again
    try {
      const data = await V.unlock(JSON.parse(await file.text()), dlg.querySelector('[data-pass]').value);
      st.accounts = (Array.isArray(data.accounts) ? data.accounts : []).slice(0, 50).map(M.cleanAccount);
      if (['me', 'partner', 'both'].includes(data.whose)) st.whose = data.whose;
      st.pensions = data.pensions !== false; st.follow = true; keep(); apply();
      openList(`Opened the backup: ${st.accounts.length} account${st.accounts.length === 1 ? '' : 's'}.`);
    } catch (err) { msg.textContent = err instanceof SyntaxError ? 'This isn’t a When can I FIRE? backup file.' : err.message; }
  });

  apply();
})();
