// "Your Trading 212": the page. It asks the local server (local/server.py) for Trading 212's raw answers, runs the sums in
// calc.js and draws them. It only works on the private copy on your own computer; on the public site it says so.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const C = window.T212Calc;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  const KEY = 'afk-live.v1'; // shared with the FIRE page: the same Mine / theirs / Both choice
  const BKEY = 'afk-t212.v1';

  // ---------- formatting ----------
  const gbp0 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
  const gbp2 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (v, exact) => v == null || !isFinite(v) ? '–' : (exact || Math.abs(v) < 100 ? gbp2 : gbp0).format(v);
  const signed = (v, exact) => v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v), exact);
  const pct = (v, dp = 1) => v == null || !isFinite(v) ? '–' : (v * 100).toFixed(dp) + '%';
  const spct = (v, dp = 1) => v == null || !isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(dp) + '%';
  const cls = v => v > 0 ? 'good' : v < 0 ? 'bad' : '';
  const day = d => d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const qty = q => (Math.round(q * 1e4) / 1e4).toLocaleString('en-GB', { maximumFractionDigits: 4 });
  const row = (k, v, c) => `<div class="t2-row"><span>${k}</span><b class="${c || ''}">${v}</b></div>`;
  const stat = (k, v, c) => `<div class="t2-stat"><span>${k}</span><b class="${c || ''}">${v}</b></div>`;

  let raw = null, R = null, who = 'me', bench = 'VWRP.L', benchData = {}, alertsView = null;
  try { const k = JSON.parse(localStorage.getItem(KEY)) || {}; if (['me', 'them', 'both'].includes(k.who)) who = k.who; } catch (e) { /* private mode */ }
  try { const k = JSON.parse(localStorage.getItem(BKEY)) || {}; if (k.bench) bench = k.bench; } catch (e) { /* private mode */ }
  const keepWho = () => { try { const k = JSON.parse(localStorage.getItem(KEY)) || {}; k.who = who; localStorage.setItem(KEY, JSON.stringify(k)); } catch (e) { /* */ } };

  if (!local) {
    $('hValue').textContent = 'On your own computer';
    $('hSub').innerHTML = 'This page reads your Trading 212 account, so it only works on the private copy of When can I FIRE? that runs on your computer. See <a href="https://github.com/alirghase/when-can-i-fire#your-real-pot-from-trading-212">how to set it up</a>.';
    document.querySelectorAll('.t2-card,.t2-grid').forEach(e => { e.hidden = true; });
    return;
  }

  // ---------- data ----------
  async function load() {
    try {
      raw = await fetch('/api/t212/data', { cache: 'no-store' }).then(r => r.json());
    } catch (e) {
      $('hSub').textContent = "Can't reach the FIRE tracker on this computer. Is it still running?";
      return;
    }
    compute();
    drawAll();
    loadBench();
    loadAlerts();
  }

  function compute() {
    const accs = (raw.accounts || []).filter(a => a.summary);
    R = accs.length ? C.analyse(accs, { gifts: raw.gifts, who }) : null;
    if (R) R.snapshots = accs.map(a => a.snapshots || {});
  }

  // ---------- top ----------
  function drawSync() {
    const s = (raw && raw.sync) || {};
    const accs = (raw && raw.accounts) || [];
    const last = accs.map(a => a.synced).filter(Boolean).sort().pop();
    const when = last ? new Date(last).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
    $('sync').innerHTML = s.running
      ? `<i class="dot busy"></i>Reading your history: ${esc(s.stage)}…`
      : `<i class="dot"></i>${when ? 'History from ' + esc(when) : 'History not read yet'} <button type="button" id="syncNow">Refresh</button>`;
    const b = $('syncNow');
    if (b) b.onclick = async () => { await post('/api/t212/sync', {}); setTimeout(load, 1500); };
    if (s.running) setTimeout(load, 5000);
  }

  function drawWho() {
    const el = $('who');
    const split = raw && raw.gifts && raw.gifts.length;
    el.hidden = !split;
    if (!split) { who = 'both'; return; }
    const n = esc(raw.giftName || 'Someone else');
    const seg = (v, l) => `<button type="button" role="radio" aria-checked="${who === v}" data-who="${v}">${l}</button>`;
    el.innerHTML = seg('me', 'Mine') + seg('them', n + '’s') + seg('both', 'Both');
  }
  $('who').addEventListener('click', e => {
    const b = e.target.closest('[data-who]'); if (!b) return;
    who = b.dataset.who; keepWho(); compute(); drawAll(); drawChart();
  });

  function drawHero() {
    if (!R) { $('hValue').textContent = '…'; $('hSub').textContent = raw && raw.accounts && raw.accounts.length ? 'Waiting for Trading 212…' : 'Connect your Trading 212 key on the FIRE page first.'; return; }
    const valMine = R.holdings.reduce((s, h) => s + h.valueMine, 0) + (who === 'them' ? 0 : R.accounts.reduce((s, a) => s + a.cash, 0));
    $('hValue').textContent = money(valMine);
    const m = R.money, n = esc(raw.giftName || 'Someone else');
    const whose = who === 'me' && raw.gifts.length ? ` (leaving out ${n}’s shares)` : who === 'them' ? ` (${n}’s shares only)` : '';
    $('hSub').innerHTML = `Worth today${whose}. Across your accounts you put in <b>${money(m.net)}</b> and it has grown by <b class="${cls(m.growth)}">${signed(m.growth)}</b>.`;
    const isa = R.isa && R.isa.current;
    const cg = R.cgt && R.cgt.thisYear;
    const k = (l, v, s, c) => `<div class="t2-kpi"><span>${l}</span><b class="${c || ''}">${v}</b><small>${s}</small></div>`;
    $('kpis').innerHTML = [
      k('Yearly return', spct(R.xirr), 'Money-weighted, since you started', cls(R.xirr)),
      k('Dividends, next 12 months', money(R.dividends.forecast), `${money(R.dividends.last12)} in the last 12`),
      isa ? k('ISA allowance left', money(isa.left), `${R.isa.daysLeft} days to 5 April`) : '',
      k('Fees paid', money(R.fees.total, true), 'All time, mostly currency conversion'),
      cg ? k('Gains this tax year', signed(cg.net), `Invest account · £${C.aeaFor(cg.year).toLocaleString('en-GB')} tax-free`, cls(cg.net)) : '',
    ].join('');
    const missing = (raw.accounts || []).some(a => ['orders', 'transactions'].some(x => a.has && a.has[x] === 'missing'));
    const notice = $('notice');
    notice.hidden = !missing;
    if (missing) notice.innerHTML = 'Some history is hidden from your key, so a few figures are missing. See <a href="#peT">What your key can see</a> for which permission to tick.';
  }

  // ---------- returns ----------
  function drawReturns() {
    if (!R) return;
    const rows = R.accounts.map(a => `<tr><td>${esc(a.name)}</td><td class="n">${money(a.money.net)}</td><td class="n">${money(a.value)}</td><td class="n ${cls(a.money.growth)}">${signed(a.money.growth)}</td><td class="n ${cls(a.xirr)}">${spct(a.xirr)}</td></tr>`).join('');
    const m = R.money;
    // time-weighted return from the daily values this computer has kept
    const snaps = {};
    for (const s of R.snapshots) for (const [d, v] of Object.entries(s)) snaps[d] = (snaps[d] || 0) + v;
    const sl = Object.entries(snaps).map(([date, value]) => ({ date, value }));
    const tw = C.twr(sl, R.flows);
    $('returns').innerHTML = `<div class="t2-scroll"><table class="t2-t"><thead><tr><th></th><th class="n">Put in</th><th class="n">Worth</th><th class="n">Growth</th><th class="n">A year</th></tr></thead>
      <tbody>${rows}<tr><td><b>Together</b></td><td class="n"><b>${money(m.net)}</b></td><td class="n"><b>${money(m.value)}</b></td><td class="n ${cls(m.growth)}"><b>${signed(m.growth)}</b></td><td class="n ${cls(R.xirr)}"><b>${spct(R.xirr)}</b></td></tr></tbody></table></div>
      <h3>Where the growth came from</h3>
      ${row('Share prices and currency moves', signed(m.market), cls(m.market))}${row('Dividends', signed(m.dividends), cls(m.dividends))}${row('Interest on cash', signed(m.interest, true), cls(m.interest))}
      ${row('Fees (already taken off)', money(m.fees, true))}
      <p class="t2-fine"><b>A year</b> is your money-weighted return (XIRR): the steady yearly rate that turns each deposit, on the day you made it, into today's value. Whole accounts, including any shares held for someone else.
      ${tw && sl.length > 30 ? `Time-weighted since ${day(tw.from)}: ${spct(tw.total)}${tw.yearly != null ? ` (${spct(tw.yearly)} a year)` : ''}, which leaves out the timing of your deposits.` : `A time-weighted return needs a daily value history: this computer started keeping one ${sl.length ? `(${sl.length} day${sl.length > 1 ? 's' : ''} so far)` : 'today'}.`}</p>`;
  }

  // ---------- ISA ----------
  function drawIsa() {
    const el = $('isa');
    if (!R || !R.isa) { el.innerHTML = '<p class="t2-fine">No ISA connected.</p>'; return; }
    const I = R.isa, c = I.current;
    const past = I.years.filter(y => y.year !== c.year).map(y => `<tr><td>${y.label}</td><td class="n">${money(y.paidIn)}</td><td class="n">${money(y.takenOut)}</td><td class="n">${money(y.used)}</td></tr>`).join('');
    el.innerHTML = `<div class="t2-big">${money(c.left)} <small>left for ${c.label}</small></div>
      <div class="t2-bar-track" role="img" aria-label="${pct(c.used / I.allowance, 0)} of your allowance used"><div class="t2-bar-fill" style="width:${Math.min(100, c.used / I.allowance * 100)}%"></div></div>
      ${row('Used', `${money(c.used)} of ${money(I.allowance)}`)}${row('Paid in', money(c.paidIn))}${row('Taken out', money(c.takenOut))}
      ${c.transfersIn ? row('Transferred in from another ISA (doesn’t count)', money(c.transfersIn)) : ''}
      ${row('Tax year ends', `${day(I.ends)} · ${I.daysLeft} days`)}
      ${c.over ? `<p class="t2-tip bad">Over the allowance by ${money(c.over)}: check this with Trading 212.</p>` : c.left > 0 ? `<p class="t2-tip">Moving money from your Invest account into the ISA before 5 April keeps future growth tax-free (a <b>Bed and ISA</b>). Allowance you don't use is lost.</p>` : ''}
      ${past ? `<details class="t2-more"><summary>Earlier tax years</summary><div class="t2-scroll"><table class="t2-t"><thead><tr><th>Tax year</th><th class="n">Paid in</th><th class="n">Taken out</th><th class="n">Used</th></tr></thead><tbody>${past}</tbody></table></div></details>` : ''}
      <p class="t2-fine">Trading 212's Stocks ISA is flexible: money you take out can go back in the same tax year without using allowance again, so used = paid in − taken out. Transfers that don't match your Invest account are treated as ISA transfers in. Your other ISAs (cash, Lifetime) share the same £20,000.</p>`;
  }

  // ---------- CGT ----------
  function drawCgt() {
    const el = $('cgt');
    if (!R || !R.cgt) { el.innerHTML = '<p class="t2-fine">No general (Invest) account connected. ISAs are free of capital gains tax.</p>'; el.closest('section').hidden = !R; return; }
    const G = R.cgt, y = G.thisYear, s = G.ifSold;
    const harvest = Math.max(0, y.aeaLeft - Math.max(0, s.gain));
    const years = G.years.filter(r => r.disposals).map(r => `<tr><td>${r.label}</td><td class="n">${r.disposals}</td><td class="n">${money(r.proceeds)}</td><td class="n ${cls(r.net)}">${signed(r.net)}</td><td class="n">${money(r.aea)}</td><td class="n">${money(r.taxable)}</td><td class="n">${r.taxable ? money(r.taxBasic) + ' – ' + money(r.taxHigher) : '£0'}</td></tr>`).join('');
    const disp = G.disposals.slice().reverse().map(d => `<tr><td>${day(d.date)}</td><td class="nm">${esc(d.name)}<small>${esc(d.rules.join(' + '))}</small></td><td class="n">${qty(d.qty)}</td><td class="n">${money(d.proceeds, true)}</td><td class="n">${money(d.cost, true)}</td><td class="n ${cls(d.gain)}">${signed(d.gain, true)}</td></tr>`).join('');
    el.innerHTML = `<div class="t2-cols">
        ${stat(`Gains so far in ${y.label}`, signed(y.net), cls(y.net))}
        ${stat('Tax-free allowance left', money(y.aeaLeft))}
        ${stat('Tax so far', y.taxable ? `${money(y.taxBasic)}–${money(y.taxHigher)}` : '£0')}
        ${stat('If you sold everything today', signed(s.gain), cls(s.gain))}
      </div>
      ${s.taxable > 0 ? `<p class="t2-tip">Selling everything today would leave <b>${money(s.taxable)}</b> taxable: about <b>${money(s.taxBasic)}</b> at the basic rate (18%) or <b>${money(s.taxHigher)}</b> at the higher rate (24%).</p>`
        : harvest > 50 && s.gain > 0 ? `<p class="t2-tip">All of today's gain (${money(s.gain)}) fits in this year's tax-free allowance. Selling and buying back inside your ISA (<b>Bed and ISA</b>) would lock it in tax-free and keep future growth out of tax, as long as you have ISA allowance left. Buying back in the Invest account within 30 days doesn't reset the cost, because of the 30-day rule.</p>`
        : s.gain < 0 ? `<p class="t2-tip">Holdings here are down ${money(-s.gain)} overall. A loss only counts once you sell, and you must report it to HMRC (within 4 years) to carry it forward against future gains.</p>` : ''}
      ${G.problems.length ? `<p class="t2-tip bad">Some sales are larger than the purchases in your history (${G.problems.map(p => esc(p.ticker)).join(', ')}), so their cost is missing. Shares moved in from another broker are not in Trading 212's history.</p>` : ''}
      ${years ? `<h3>By tax year</h3><div class="t2-scroll"><table class="t2-t"><thead><tr><th>Tax year</th><th class="n">Sales</th><th class="n">Sold for</th><th class="n">Net gain</th><th class="n">Allowance</th><th class="n">Taxable</th><th class="n">Tax (basic – higher)</th></tr></thead><tbody>${years}</tbody></table></div>` : ''}
      ${y.lossesCarried > 0 ? `<p class="t2-fine">Losses you can carry forward: ${money(y.lossesCarried)} (only if you reported them to HMRC).</p>` : ''}
      ${disp ? `<details class="t2-more"><summary>Every sale, matched the way HMRC asks (${G.disposals.length})</summary><div class="t2-scroll"><table class="t2-t"><thead><tr><th>Date</th><th>Holding</th><th class="n">Shares</th><th class="n">Sold for</th><th class="n">Cost</th><th class="n">Gain</th></tr></thead><tbody>${disp}</tbody></table></div></details>` : ''}
      <p class="t2-fine">HMRC's matching rules: shares sold are matched first with any bought the same day, then with any bought in the next 30 days, then with the average cost of the rest (the Section 104 pool). Costs include fees and stamp duty. Rates for shares: 18% (basic) and 24% (higher) since 30 October 2024. You need to report on a tax return if your gains are taxable or you sold more than £50,000 in a year. Estimates: check against Trading 212's annual statement.</p>`;
  }

  // ---------- dividends ----------
  function drawDivs() {
    if (!R) return;
    const D = R.dividends, I = R.interest;
    const max = Math.max(1, ...D.months.map(m => m.amount));
    const bars = D.months.map(m => `<div title="${esc(m.month)}: ${money(m.amount, true)}" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%"><div style="height:${m.amount / max * 100}%;min-height:${m.amount > 0 ? 3 : 0}px;background:var(--teal);border-radius:4px 4px 0 0"></div></div>`).join('');
    const tick = (i) => { const m = D.months[i]; return m ? new Date(m.month + '-15').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) : ''; };
    const tick3 = D.months.map((m, i) => `<span style="flex:1;text-align:center">${i % 6 === 0 ? tick(i) : ''}</span>`).join('');
    const tick2 = D.tickers.slice(0, 12).map(t => `<tr><td class="nm">${esc(t.name || t.ticker)}</td><td class="n">${money(t.last12, true)}</td><td class="n">${t.payments}</td><td class="n">${t.heldNow ? money(t.next12, true) : '<small>sold</small>'}</td></tr>`).join('');
    const yrs = D.years.map(y => `<tr><td>${y.label}</td><td class="n">${money(y.total, true)}</td><td class="n">${money(y.isa, true)}</td><td class="n">${money(y.taxable, true)}</td><td class="n">${money(y.allowance)}</td></tr>`).join('');
    const iy = I.years.map(y => `<tr><td>${y.label}</td><td class="n">${money(y.total, true)}</td><td class="n">${money(y.isa, true)}</td><td class="n">${money(y.taxable, true)}</td></tr>`).join('');
    $('divs').innerHTML = `<div class="t2-cols">${stat('Last 12 months', money(D.last12, true))}${stat('Next 12 months (estimate)', money(D.forecast, true))}${stat('Since you started', money(D.total, true))}${stat('Interest on cash, last 12 months', money(I.last12, true))}</div>
      <h3>Dividends each month</h3>
      <div role="img" aria-label="Dividends received each month for the last 24 months" style="display:flex;gap:3px;align-items:flex-end;height:120px;margin-top:6px">${bars}</div>
      <div style="display:flex;font-size:11px;color:var(--ink3);margin-top:4px">${tick3}</div>
      ${tick2 ? `<h3>Who paid you, last 12 months</h3><div class="t2-scroll"><table class="t2-t"><thead><tr><th>Holding</th><th class="n">Received</th><th class="n">Payments</th><th class="n">Next 12 months</th></tr></thead><tbody>${tick2}</tbody></table></div>` : '<p class="t2-fine">No dividends in the last 12 months. Accumulating funds (Acc) reinvest dividends inside the fund, so they show up as growth instead.</p>'}
      <details class="t2-more"><summary>By tax year, and what's taxable</summary><div class="t2-scroll">
      ${yrs ? `<table class="t2-t"><thead><tr><th>Dividends</th><th class="n">Total</th><th class="n">In ISA</th><th class="n">In Invest</th><th class="n">Tax-free allowance</th></tr></thead><tbody>${yrs}</tbody></table>` : ''}
      ${iy ? `<table class="t2-t" style="margin-top:10px"><thead><tr><th>Interest</th><th class="n">Total</th><th class="n">In ISA</th><th class="n">In Invest</th></tr></thead><tbody>${iy}</tbody></table>` : ''}
      </div><p class="t2-fine">ISA dividends and interest are tax-free. In the Invest account, dividends above the dividend allowance and interest above your Personal Savings Allowance (£1,000 basic rate, £500 higher) are taxable, together with income from elsewhere. Amounts are what reached your account, after any tax taken abroad.</p></details>
      <p class="t2-fine">The forecast assumes each holding pays what it paid per share in the last 12 months, on the shares you hold now. Companies change their dividends.</p>`;
  }

  // ---------- fees ----------
  function drawFees() {
    if (!R) return;
    const F = R.fees;
    $('fees').innerHTML = `<div class="t2-big">${money(F.total, true)} <small>since you started</small></div>
      ${F.byName.map(f => row(esc(f.label), money(f.amount, true))).join('')}
      ${F.fxShare != null ? `<p class="t2-tip">Currency conversion: <b>${pct(F.fxShare, 2)}</b> of the ${money(F.fxVolume)} you've traded in shares priced in dollars, euros and other currencies. Funds listed in London in pounds avoid this fee.</p>` : ''}
      ${F.byYear.length ? `<details class="t2-more"><summary>By tax year</summary>${F.byYear.map(y => row(y.label, money(y.amount, true))).join('')}</details>` : ''}
      <p class="t2-fine">Fees are part of the cost of shares for capital gains tax, so they lower your taxable gain in the Invest account. The yearly charge inside each fund (its OCF) isn't shown: it comes out of the fund's price.</p>`;
  }

  // ---------- allocation ----------
  let allocTab = 'holding';
  const TABS = { holding: 'Holdings', type: 'Funds or shares', wrapper: 'ISA or taxable', currency: 'Priced in', domicile: 'Registered in' };
  function drawAlloc() {
    if (!R) return;
    const A = R.allocation, list = A[allocTab] || [];
    const top = list.slice(0, 10), rest = list.slice(10).reduce((s, x) => s + x.value, 0);
    const items = rest > 0 ? top.concat([{ label: 'Everything else', value: rest, share: rest / A.total }]) : top;
    $('alloc').innerHTML = `<div class="t2-tabs" role="group" aria-label="Group by">${Object.entries(TABS).map(([k, l]) => `<button type="button" data-tab="${k}" aria-pressed="${k === allocTab}">${l}</button>`).join('')}</div>
      <div class="t2-bars">${items.map(x => `<div class="t2-hb" title="${esc(x.label)}: ${money(x.value)}"><span class="lb">${esc(x.label)}</span><span class="tr"><span class="fl" style="display:block;width:${(x.share * 100).toFixed(1)}%"></span></span><span class="v">${pct(x.share, 0)}</span></div>`).join('')}</div>
      <p class="t2-fine">${allocTab === 'currency' ? "The currency each share is priced in, not what's inside: a global fund priced in pounds is still mostly US companies." : allocTab === 'domicile' ? 'Where each fund or company is registered (from its ISIN): many funds are registered in Ireland (IE) but invest worldwide.' : allocTab === 'wrapper' ? 'Money in the ISA grows free of UK tax; the Invest account can owe capital gains and dividend tax.' : `Out of ${money(A.total)}, cash included.`}</p>`;
  }
  $('alloc').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { allocTab = b.dataset.tab; drawAlloc(); } });

  // ---------- holdings ----------
  function drawHoldings() {
    if (!R) return;
    const hs = R.holdings.filter(h => h.valueMine > 0.005).sort((a, b) => b.valueMine - a.valueMine);
    const tot = hs.reduce((s, h) => s + h.valueMine, 0);
    $('holdings').innerHTML = hs.length ? `<div class="t2-scroll"><table class="t2-t"><thead><tr><th>Holding</th><th>Account</th><th class="n">Shares</th><th class="n">Worth</th><th class="n t2-hide-s">Paid</th><th class="n">Gain</th><th class="n">Share of pot</th></tr></thead><tbody>
      ${hs.map(h => { const cost = h.cost == null ? null : h.cost * h.mine; return `<tr><td class="nm">${esc(h.name)}<small>${esc(h.ticker)}${h.mine < 1 && h.mine > 0 ? ` · ${pct(h.mine, 0)} yours` : ''}</small></td><td>${esc(h.account)}</td><td class="n">${qty(h.qty * h.mine)}</td><td class="n">${money(h.valueMine)}</td><td class="n t2-hide-s">${money(cost)}</td><td class="n ${cls(h.gainMine)}">${signed(h.gainMine)}${cost ? `<small>${spct(h.gainMine / cost)}</small>` : ''}</td><td class="n">${pct(h.valueMine / tot, 1)}</td></tr>`; }).join('')}
      </tbody></table></div><p class="t2-fine">Paid and gain are Trading 212's figures (average price paid, in pounds), split by whose shares they are.</p>` : '<p class="t2-fine">No holdings to show.</p>';
  }

  // ---------- plan ----------
  function drawPlan() {
    if (!R) return;
    const P = R.pace;
    $('plan').innerHTML = `${row('Your saving pace, last 12 months', `${money(P.perMonth)} a month`)}
      ${row('Your yearly return so far', spct(R.xirr))}
      ${row('Dividends you could live off now', `${money(R.dividends.forecast / 12, true)} a month`)}
      <p class="t2-fine">Saving pace = money you paid in, less money you took out, over the last 12 months, divided by 12 (moves between your own accounts don't count).</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="t2-btn" id="usePace">Use ${money(Math.max(0, P.perMonth))} a month in my plan</button></div>
      <p class="t2-fine">A past return is no promise: long-run plans usually assume 4–5% a year after inflation for shares.</p>`;
    $('usePace').onclick = () => {
      try { localStorage.setItem('afk-t212.monthly', String(Math.round(Math.max(0, P.perMonth)))); } catch (e) { /* */ }
      location.href = '../?from=t212';
    };
  }

  // ---------- activity ----------
  let actKind = 'all', actQ = '', actN = 60;
  function drawActivity() {
    if (!R) return;
    const ev = [];
    for (const t of R.trades) ev.push({ at: t.at, date: t.date, kind: 'trade', acc: t.account, what: `${t.kind === 'action' ? (t.actionType || 'Corporate action').replace(/_/g, ' ').toLowerCase() : t.side === 'BUY' ? 'Bought' : 'Sold'} ${qty(t.qty)} ${t.name}`, sub: t.kind === 'trade' ? `${t.price} ${t.currency}${t.feeTotal ? ` · fees ${money(t.feeTotal, true)}` : ''}${t.via === 'AUTOINVEST' ? ' · pie' : ''}` : '', amount: t.kind === 'trade' ? (t.side === 'BUY' ? -t.net : t.net) : null });
    for (const d of R.divs) ev.push({ at: d.at, date: d.date, kind: 'dividend', acc: d.account, what: `Dividend from ${d.name || d.ticker}`, sub: d.qty ? `on ${qty(d.qty)} shares` : '', amount: d.amount });
    const TL = { DEPOSIT: 'Paid in', WITHDRAW: 'Taken out', TRANSFER: 'Transfer', INTEREST_ON_FREE_CASH: 'Interest on cash', LENDING_INTEREST: 'Share lending interest', FEE: 'Fee' };
    for (const c of R.cash) ev.push({ at: c.at, date: c.date, kind: /INTEREST/.test(c.type) ? 'interest' : 'cash', acc: c.account, what: TL[c.type] || c.type, sub: '', amount: c.amount });
    ev.sort((a, b) => (a.at < b.at ? 1 : -1));
    const q = actQ.toLowerCase();
    const shown = ev.filter(e => (actKind === 'all' || e.kind === actKind) && (!q || (e.what + ' ' + e.acc).toLowerCase().includes(q)));
    const K = { all: 'All', trade: 'Trades', dividend: 'Dividends', cash: 'Money in and out', interest: 'Interest' };
    $('activity').innerHTML = `<div class="t2-filter"><div class="t2-tabs" style="margin:0">${Object.entries(K).map(([k, l]) => `<button type="button" class="t2-chipbtn" data-kind="${k}" aria-pressed="${k === actKind}">${l}</button>`).join('')}</div>
      <input type="search" id="actQ" placeholder="Search, e.g. Apple" value="${esc(actQ)}" aria-label="Search activity"></div>
      <p class="t2-fine" style="margin:0 0 8px">${shown.length.toLocaleString('en-GB')} of ${ev.length.toLocaleString('en-GB')} entries</p>
      <div class="t2-scroll"><table class="t2-t"><thead><tr><th>Date</th><th>What</th><th class="t2-hide-s">Account</th><th class="n">Cash</th></tr></thead><tbody>
      ${shown.slice(0, actN).map(e => `<tr><td>${day(e.date)}</td><td class="nm">${esc(e.what)}${e.sub ? `<small>${esc(e.sub)}</small>` : ''}</td><td class="t2-hide-s">${esc(e.acc)}</td><td class="n ${cls(e.amount)}">${e.amount == null ? '' : signed(e.amount, true)}</td></tr>`).join('')}
      </tbody></table></div>${shown.length > actN ? '<button type="button" class="t2-btn ghost" id="actMore" style="margin-top:10px">Show more</button>' : ''}`;
    const inp = $('actQ');
    inp.oninput = () => { actQ = inp.value; actN = 60; const pos = inp.selectionStart; drawActivity(); const n = $('actQ'); n.focus(); n.setSelectionRange(pos, pos); };
    const more = $('actMore'); if (more) more.onclick = () => { actN += 200; drawActivity(); };
  }
  $('activity').addEventListener('click', e => { const b = e.target.closest('[data-kind]'); if (b) { actKind = b.dataset.kind; actN = 60; drawActivity(); } });

  // ---------- pies and pending ----------
  function drawPies() {
    const out = [];
    for (const a of raw.accounts || []) {
      const pies = Array.isArray(a.pies) ? a.pies : [];
      for (const p of pies) {
        const r = p.result || {};
        out.push(`<tr><td>${esc(a.name)} pie #${esc(p.id)}<small>${esc((p.status || '').replace('_', ' ').toLowerCase())}${p.progress != null ? ` · goal ${pct(p.progress, 0)}` : ''}</small></td><td class="n">${money(r.priceAvgValue)}</td><td class="n ${cls(r.priceAvgResult)}">${signed(r.priceAvgResult)}<small>${spct(r.priceAvgResultCoef)}</small></td><td class="n">${money((p.dividendDetails || {}).gained, true)}</td></tr>`);
      }
    }
    const pend = [];
    for (const a of raw.accounts || []) for (const o of (Array.isArray(a.pending) ? a.pending : [])) {
      pend.push(row(`${esc(a.name)}: ${esc((o.type || '').toLowerCase())} ${o.quantity < 0 ? 'sell' : 'buy'} ${esc(o.ticker || (o.instrument || {}).ticker || '')}`, o.limitPrice ? `at ${o.limitPrice}` : o.stopPrice ? `stop ${o.stopPrice}` : o.value ? money(o.value) : qty(Math.abs(o.quantity || 0))));
    }
    $('pies').innerHTML = (out.length ? `<div class="t2-scroll"><table class="t2-t"><thead><tr><th>Pie</th><th class="n">Worth</th><th class="n">Gain</th><th class="n">Dividends</th></tr></thead><tbody>${out.join('')}</tbody></table></div>` : '<p class="t2-fine">No pies.</p>')
      + (pend.length ? `<h3>Orders waiting</h3>${pend.join('')}` : '<p class="t2-fine">No orders waiting to fill.</p>')
      + '<p class="t2-fine">Trading 212\'s API doesn\'t give pie names, only their numbers.</p>';
  }

  // ---------- permissions ----------
  function drawPerms() {
    const P = raw.permissions || {};
    const kinds = ['summary', 'positions', 'orders', 'dividends', 'transactions', 'instruments', 'pies', 'pending'];
    const L = { summary: 'Account totals', positions: 'Holdings', orders: 'Trades history', dividends: 'Dividends', transactions: 'Deposits, withdrawals and interest', instruments: 'Fund or share types', pies: 'Pies', pending: 'Orders waiting' };
    const accs = raw.accounts || [];
    const cell = v => v === 'ok' ? '<span class="t2-ok">✓</span>' : v === 'missing' ? '<span class="t2-miss">Not allowed</span>' : v ? `<small>${esc(v)}</small>` : '<small>not read yet</small>';
    const missing = new Set();
    for (const a of accs) for (const k of kinds) if ((a.has || {})[k] === 'missing') missing.add(P[k] || k);
    $('perms').innerHTML = `<div class="t2-scroll"><table class="t2-t"><thead><tr><th></th>${accs.map(a => `<th>${esc(a.name)}</th>`).join('')}</tr></thead><tbody>
      ${kinds.map(k => `<tr><td>${L[k]}</td>${accs.map(a => `<td>${cell((a.has || {})[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${missing.size ? `<p class="t2-tip">To see everything, make a new key in Trading 212 (Settings › API) with these ticked as well: <b>${[...missing].map(esc).join(', ')}</b>. Read-only is enough: leave anything that places orders unticked. Then paste it under Keys on the FIRE page.</p>` : '<p class="t2-fine">Everything this page uses is readable. It only ever reads: it can’t place orders or move money.</p>'}`;
  }

  // ---------- alerts ----------
  async function loadAlerts() {
    try { alertsView = await fetch('/api/alerts', { cache: 'no-store' }).then(r => r.json()); } catch (e) { return; }
    drawAlerts();
  }
  function drawAlerts() {
    const A = alertsView; if (!A) return;
    const s = A.settings;
    const lv = (A.levels || []).map(l => `${esc(({ net: 'Safety net', year: 'One year free', coast: 'Coast FIRE', half: 'Halfway', fire: 'FIRE', fat: 'Fat FIRE' })[l.id] || l.id)} ${money(l.target)}`).join(' · ');
    $('alerts').innerHTML = `<form class="t2-form" id="alForm">
      <label><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''}> Tell me when my pot passes a checkpoint</label>
      <label><input type="checkbox" name="levels" ${s.levels ? 'checked' : ''}> My FIRE levels</label>
      ${lv ? `<small style="margin:-6px 0 0 26px">${lv}</small>` : '<small style="margin:-6px 0 0 26px">Open the FIRE page once so it can share your levels.</small>'}
      <label><input type="checkbox" name="cities" ${s.cities !== false ? 'checked' : ''}> Cities I can live in (“You can now live in Bangkok”)</label>
      ${(A.cities || []).length ? `<small style="margin:-6px 0 0 26px">${A.cities.map(c => `${esc(c.city)} ${money(c.target)}`).join(' · ')}</small>` : '<small style="margin:-6px 0 0 26px">Open the FIRE page once so it can share the cities.</small>'}
      <label>Every <input type="number" name="step" min="0" step="500" value="${s.step || ''}" placeholder="5000" style="width:110px"> pounds <small>(empty = off)</small></label>
      <label>At <input type="text" name="custom" value="${esc((s.custom || []).map(v => Math.round(v)).join(', '))}" placeholder="100000, 250000" style="flex:1;min-width:150px"></label>
      <label><input type="checkbox" name="high" ${s.high ? 'checked' : ''}> A new all-time high (at most once a day)</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="submit" class="t2-btn">Save</button><button type="button" class="t2-btn ghost" id="alTest">Send a test</button></div>
      <p class="t2-msg" id="alMsg" role="status" aria-live="polite"></p></form>
      ${(A.recent || []).length ? `<h3>Recent</h3>${A.recent.slice(0, 5).map(r => row(esc(r.title), day(r.date))).join('')}` : ''}
      <p class="t2-fine">Checked every minute while the tracker runs, using your part of the pot (as on the FIRE page). Each checkpoint tells you once. ${A.mac ? 'The first time, macOS may ask whether Script Editor can show notifications: allow it.' : 'Notifications only work on a Mac.'}</p>`;
    $('alForm').onsubmit = async e => {
      e.preventDefault();
      const f = e.target;
      const body = { enabled: f.enabled.checked, levels: f.levels.checked, cities: f.cities.checked, high: f.high.checked, step: f.step.value, custom: f.custom.value.split(/[,;\s]+/).filter(Boolean) };
      const r = await post('/api/alerts', body);
      if (r && r.error) { $('alMsg').textContent = r.error; return; }
      alertsView = r; drawAlerts(); $('alMsg').textContent = 'Saved.';
    };
    $('alTest').onclick = async () => { const r = await post('/api/alerts/test', {}); $('alMsg').textContent = r && r.ok ? 'Sent: look at the top right of your screen.' : 'Couldn’t show a notification on this computer.'; };
  }

  // ---------- the chart: put in vs an index fund vs you ----------
  async function loadBench() {
    if (!R || !R.flows.length) return drawChart();
    const from = R.flows.reduce((m, f) => (f.date < m ? f.date : m), R.today);
    const key = bench + from;
    if (!benchData[key]) {
      try {
        const r = await fetch(`/api/t212/benchmark?sym=${encodeURIComponent(bench)}&from=${from}`);
        benchData[key] = r.ok ? await r.json() : { error: (await r.json()).error };
      } catch (e) { benchData[key] = { error: 'Couldn’t get the fund’s prices.' }; }
    }
    drawChart();
  }
  const sel = $('bench');
  sel.addEventListener('change', () => { bench = sel.value; try { localStorage.setItem(BKEY, JSON.stringify({ bench })); } catch (e) { /* */ } loadBench(); });

  function drawChart() {
    const box = $('gChart');
    if (!R) { box.innerHTML = ''; return; }
    const B = (raw && raw.benchmarks) || {};
    if (!sel.options.length) sel.innerHTML = Object.entries(B).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
    sel.value = bench;
    const fl = R.flows.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!fl.length) { box.innerHTML = '<p class="t2-fine">No deposits in your history yet.</p>'; return; }
    // money put in, as a running total
    let cum = 0;
    const put = [];
    for (const f of fl) { cum += f.amount; put.push({ date: f.date, value: cum }); }
    put.push({ date: R.today, value: cum });
    const from = fl[0].date;
    const bd = benchData[bench + from];
    const bm = bd && bd.prices ? C.benchmark(fl, bd.prices, R.today) : null;
    const bser = bm && bm.series ? bm.series : [];
    // you: the daily values this computer has kept, and today
    const snaps = {};
    for (const s of R.snapshots) for (const [d, v] of Object.entries(s)) snaps[d] = (snaps[d] || 0) + v;
    const you = Object.entries(snaps).map(([date, value]) => ({ date, value })).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!you.length || you[you.length - 1].date !== R.today) you.push({ date: R.today, value: R.money.value });

    const P = d => new Date(d + 'T12:00:00Z');
    const W = box.clientWidth || 800, H = box.clientHeight || 320, m = { t: 12, r: 16, b: 26, l: 58 };
    const all = put.concat(bser, you);
    const x = d3.scaleTime().domain([P(from), P(R.today)]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([Math.min(0, d3.min(all, d => d.value)), d3.max(all, d => d.value) * 1.05]).nice().range([H - m.b, m.t]);
    const line = d3.line().x(d => x(P(d.date))).y(d => y(d.value));
    const step = d3.line().curve(d3.curveStepAfter).x(d => x(P(d.date))).y(d => y(d.value));
    const col = { put: '#5b5bd6', bench: '#0d9488', you: '#c2410c' };
    const fmtK = v => Math.abs(v) >= 1000 ? '£' + d3.format(',.0f')(v / 1000) + 'k' : '£' + v;
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <g class="grid">${y.ticks(5).map(t => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/>`).join('')}</g>
      <g class="ax">${y.ticks(5).map(t => `<text x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${fmtK(t)}</text>`).join('')}
        ${x.ticks(Math.max(2, Math.floor(W / 110))).map(t => `<text x="${x(t)}" y="${H - 6}" text-anchor="middle">${t.getFullYear()}</text>`).join('')}</g>
      <path d="${step(put)}" fill="none" stroke="${col.put}" stroke-width="2"/>
      ${bser.length ? `<path d="${line(bser)}" fill="none" stroke="${col.bench}" stroke-width="2"/>` : ''}
      ${you.length > 1 ? `<path d="${line(you)}" fill="none" stroke="${col.you}" stroke-width="2.5"/>` : ''}
      <circle cx="${x(P(R.today))}" cy="${y(R.money.value)}" r="6" fill="${col.you}" stroke="#fff" stroke-width="2"/>
      <line id="gX" y1="${m.t}" y2="${H - m.b}" stroke="var(--line2)" visibility="hidden"/>
    </svg><div class="t2-tipbox" id="gTip" hidden></div>`;
    $('gLeg').innerHTML = `<span><i style="background:${col.put}"></i>Put in (less taken out)</span>${bser.length ? `<span><i style="background:${col.bench}"></i>The same money in ${esc(B[bench] || bench)}</span>` : ''}<span><i style="background:${col.you}"></i>You${you.length > 1 ? '' : ' (today)'}</span>`;
    const diff = bm && bm.value != null ? R.money.value - bm.value : null;
    $('gNote').innerHTML = bd && bd.error ? esc(bd.error)
      : bm && bm.missing ? `The fund's prices start ${day(bm.from)}, after your first deposit, so the comparison can't be drawn.`
      : bm ? `If every pound you put in had gone into ${esc(B[bench] || bench)} on the same day, it would be worth <b>${money(bm.value)}</b> now (${spct(bm.yearly)} a year), against your <b>${money(R.money.value)}</b>: you are <b class="${cls(diff)}">${signed(diff)}</b> ${diff >= 0 ? 'ahead' : 'behind'}. The fund line has no fees or tax and uses its price with dividends reinvested. Your own line builds up from the daily values this computer keeps.`
      : 'Getting the fund’s prices…';
    // hover: values on the nearest day
    const svg = box.querySelector('svg'), tip = $('gTip'), gx = $('gX');
    const near = (arr, t) => { let b = null; for (const d of arr) { if (P(d.date) <= t) b = d; else break; } return b; };
    svg.addEventListener('pointermove', e => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width;
      const t = x.invert(Math.max(m.l, Math.min(W - m.r, px)));
      const a = near(put, t), b = near(bser, t), c = near(you, t);
      gx.setAttribute('x1', x(t)); gx.setAttribute('x2', x(t)); gx.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = `${t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}<br>Put in <b>${money(a && a.value)}</b>${b ? `<br>Fund <b>${money(b.value)}</b>` : ''}${c && you.length > 1 ? `<br>You <b>${money(c.value)}</b>` : ''}`;
      const left = (e.clientX - r.left) + 14;
      tip.style.left = Math.min(left, r.width - 170) + 'px'; tip.style.top = '8px';
    });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; gx.setAttribute('visibility', 'hidden'); });
  }

  // ---------- helpers ----------
  async function post(url, body) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return null; }
  }

  function drawAll() {
    drawSync(); drawWho(); drawHero();
    if (!R) return;
    for (const f of [drawReturns, drawIsa, drawCgt, drawDivs, drawFees, drawAlloc, drawHoldings, drawPlan, drawActivity, drawPies, drawPerms]) {
      try { f(); } catch (e) { console.error(e); }
    }
  }
  let rt = null;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(drawChart, 150); });
  load();
  setInterval(() => { if (!document.hidden) load(); }, 5 * 60 * 1000);
})();
