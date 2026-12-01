// A question page's live calculator: one country, the same data (data/*.js) and maths (calc.js) as the main page.
// The country comes from data-country on #qcalc. What you type is shared with the main page through this browser's
// memory (the same key), so moving between pages keeps it. No network requests; nothing leaves the browser.
(function () {
  const box = document.getElementById('qcalc'); if (!box || !window.Calc || !window.FREEDOM_COL || !window.FREEDOM_FX) return;
  const code = String(box.dataset.country || '').toUpperCase();
  const KEY = 'afk-play.v1', HH = { single: ['Just me', 'one person'], couple: ['Couple', 'a couple'], family: ['Family', 'a family'] };
  const CUR = { GBP: ['£', 'en-GB'], USD: ['$', 'en-US'], EUR: ['€', 'en-IE'] };
  const fx = window.FREEDOM_FX, col = window.FREEDOM_COL, CITY = (window.FREEDOM_CITIES && window.FREEDOM_CITIES.rows) || [];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const m = read(), num = (v, d) => (v != null && +v >= 0 ? +v : d);
  const S = { pot: num(m.pot, 50000), monthly: num(m.monthly, 500), hh: HH[m.hh] ? m.hh : 'single', cur: CUR[m.cur] ? m.cur : 'GBP',
    rate: Math.min(4, Math.max(3, +m.rate || 4)) };
  // keep the main page's other settings: only these fields are written back
  const save = () => { try { const o = read(); Object.assign(o, { pot: S.pot, monthly: S.monthly, hh: S.hh, cur: S.cur }); if (S.curSet) o.curSet = true; localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* private mode */ } };

  const k = () => (fx.rates[S.cur] || fx.rates.GBP) / fx.rates.GBP; // units of the shown currency per £1
  const sym = () => CUR[S.cur][0], money = n => sym() + Math.round(n * k()).toLocaleString(CUR[S.cur][1]);
  const parse = v => { const t = String(v || '').trim().toLowerCase().replace(/[£$€,\s]/g, ''), x = t.match(/^(\d+(?:\.\d+)?)(k|m)?$/); return x ? +x[1] * (x[2] === 'k' ? 1e3 : x[2] === 'm' ? 1e6 : 1) : null; };
  const pct = v => (v >= 1 ? '100%' : v * 100 < 1 ? '<1%' : Math.floor(v * 100) + '%');
  const seg = (id, label, opts, on) => `<div class="seg" id="${id}" role="radiogroup" aria-label="${label}">${opts.map(([v, t]) => `<button type="button" role="radio" data-v="${v}" aria-checked="${v === on}">${t}</button>`).join('')}</div>`;

  box.innerHTML = `<div class="q-in">
      <div class="q-row">${seg('qCur', 'Currency', Object.keys(CUR).map(c => [c, CUR[c][0]]), S.cur)}${seg('qHh', 'Household', Object.keys(HH).map(h => [h, HH[h][0]]), S.hh)}</div>
      <div class="q-row"><div><label class="lab" for="qPot">Investment value</label><div class="money"><span class="cur-sym" aria-hidden="true"></span><input id="qPot" inputmode="decimal" autocomplete="off" spellcheck="false"></div></div>
        <div><label class="lab" for="qMon">Adding each month</label><div class="money"><span class="cur-sym" aria-hidden="true"></span><input id="qMon" inputmode="decimal" autocomplete="off"></div></div></div>
    </div>
    <div class="q-out" id="qOut" aria-live="polite"></div>`;
  const pot = box.querySelector('#qPot'), mon = box.querySelector('#qMon'), out = box.querySelector('#qOut');
  const show = () => { box.querySelectorAll('.cur-sym').forEach(e => { e.textContent = sym(); }); pot.value = Math.round(S.pot * k()).toLocaleString(CUR[S.cur][1]); mon.value = Math.round(S.monthly * k()).toLocaleString(CUR[S.cur][1]); };

  function render() {
    box.querySelectorAll('[role=radio]').forEach(b => { const g = b.parentElement.id; b.setAttribute('aria-checked', b.dataset.v === (g === 'qCur' ? S.cur : S.hh)); });
    const rate = S.rate / 100, places = Calc.countries({ fx: { rates: fx.rates }, costOfLiving: { rows: col.rows } }, S.pot, { type: S.hh, lifestyle: 1, rate });
    const p = places.find(r => r.code === code);
    if (!p) { out.innerHTML = '<p class="q-none">No cost-of-living data for this country yet.</p>'; return; }
    const number = p.annual / rate, prog = number > 0 ? S.pot / number : 1, yt = Calc.yearsToNumber(S.pot, number, S.monthly, 0.04);
    const when = yt.status === 'reached' ? 'You could stop now' : yt.status === 'on-track' ? `In ${esc(yt.label)}, around ${new Date().getFullYear() + Math.ceil(yt.months / 12)}` : S.monthly > 0 ? 'More than 100 years at this pace' : 'Add a monthly amount to see when';
    const cities = CITY.filter(c => c.code === code && c.local_usd && p.monthly_usd > 0)
      .map(c => ({ city: c.city, capital: c.capital, monthly: c.local_usd * p.monthly / p.monthly_usd }))
      .sort((a, b) => (b.capital ? 1 : 0) - (a.capital ? 1 : 0) || a.monthly - b.monthly);
    out.innerHTML = `<div class="q-stats">
        <div><small>Typical cost for ${HH[S.hh][1]}</small><b class="num">${money(p.monthly)}<span>/mo</span></b></div>
        <div><small>Your number (${S.rate}% a year)</small><b class="num">${money(number)}</b></div>
        <div><small>You have</small><b class="num">${pct(prog)}</b></div>
        <div><small>When work becomes optional</small><b>${when}</b></div>
      </div>
      ${cities.length ? `<div class="q-cities"><small>Living like a local, a month for ${HH[S.hh][1]}</small>${cities.map(c => `<div class="q-city"><span>${esc(c.city)}${c.capital ? ' <em>capital</em>' : ''}</span><b class="num">${money(c.monthly)}</b></div>`).join('')}</div>` : ''}
      <p class="q-go"><a class="q-link" href="../#at=${encodeURIComponent(code)}">Open the full map <span aria-hidden="true">→</span></a><span>with ${esc(p.country)} picked, and the departures board</span></p>
      <p class="q-how">Your number is a year of costs divided by ${S.rate}%. Dates assume what you add each month and 4% growth a year above inflation: an assumption, not a promise.</p>`;
  }

  box.addEventListener('click', e => {
    const b = e.target.closest('[role=radio]'); if (!b) return;
    if (b.parentElement.id === 'qCur') { S.cur = b.dataset.v; S.curSet = true; show(); } else S.hh = b.dataset.v;
    save(); render();
  });
  pot.addEventListener('focus', () => { pot.value = String(Math.round(S.pot * k())); pot.select(); });
  mon.addEventListener('focus', () => { mon.value = String(Math.round(S.monthly * k())); mon.select(); });
  pot.addEventListener('input', () => { const v = parse(pot.value); if (v != null) { S.pot = v / k(); save(); render(); } });
  mon.addEventListener('input', () => { const v = parse(mon.value); if (v != null) { S.monthly = v / k(); save(); render(); } });
  [pot, mon].forEach(i => { i.addEventListener('blur', show); i.addEventListener('keydown', e => { if (e.key === 'Enter') i.blur(); }); });

  // the sources line, from the data files themselves so it never goes stale
  const src = document.getElementById('qSrc');
  if (src) src.innerHTML = `Country costs: ${esc(col.source)} (${esc(col.licence)}, ${esc(col.fetched)}), blended with World Bank and Eurostat price levels (CC BY 4.0). City prices: WhereNext (CC BY 4.0). Exchange rates: ${esc(fx.source)}. The same data and maths as <a href="../">the main calculator</a>; its <a href="https://github.com/alirghase/when-can-i-fire" rel="noopener">code is open</a>.`;
  show(); render();
})();
