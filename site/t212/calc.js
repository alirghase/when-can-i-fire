// Your Trading 212 history, turned into the figures that matter for FIRE: what you put in and what it grew to, your
// yearly return, ISA allowance used, capital gains tax (with HMRC's share matching rules), dividends, interest, fees and
// where your money sits.
//
// Pure functions only: no page, no network, no server. Give them Trading 212's own API answers (the JSON from
// /equity/history/orders, /history/dividends, /history/transactions, /equity/positions, /equity/account/summary) and
// they return plain numbers. The same file runs in the browser (window.T212Calc) and in Node (require), so the tests in
// test/t212.test.js check exactly what the page shows, and other apps can reuse it.
//
// What Trading 212's answers mean (checked against real accounts, Dec 2026):
// - Every money figure in walletImpact is in the account's main currency (GBP for a UK account).
// - fill.quantity is signed: + bought, - sold. fill.price is in the share's own currency (GBX = pence).
// - walletImpact.fxRate = units of the share's currency per 1 unit of the account currency (USD 1.33 per GBP; GBX 100).
// - walletImpact.netValue is always positive: cash paid for a buy (price + fees), cash received for a sale (price - fees).
// - walletImpact.taxes are fees and stamp duty, as negative amounts in the account currency.
// - Transactions: DEPOSIT +, WITHDRAW -, TRANSFER +/- (between your own Trading 212 accounts they share a reference),
//   INTEREST_ON_FREE_CASH +, FEE -.
// Not financial or tax advice: these are estimates to help you check and plan. See each function for its assumptions.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.T212Calc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 86400000;
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const r2 = v => Math.round(v * 100) / 100;
  const list = x => (Array.isArray(x) ? x : x && Array.isArray(x.items) ? x.items : x && typeof x === 'object' ? Object.values(x) : []);

  // ---------- dates: UK tax years run 6 April to 5 April, and use the UK calendar date ----------
  let ukFmt = null;
  function ukDate(iso) {
    if (!iso) return null;
    const d = iso instanceof Date ? iso : new Date(iso);
    if (isNaN(d)) return null;
    try {
      ukFmt = ukFmt || new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' });
      return ukFmt.format(d); // YYYY-MM-DD
    } catch (e) {
      return d.toISOString().slice(0, 10);
    }
  }
  // the tax year a date falls in, by its first year: 2026-04-05 -> 2025 (2025/26), 2026-04-06 -> 2026 (2026/27)
  function taxYearOf(date) {
    const y = +date.slice(0, 4);
    return date.slice(5) >= '04-06' ? y : y - 1;
  }
  const taxYearLabel = y => `${y}/${String((y + 1) % 100).padStart(2, '0')}`;
  const ms = date => Date.parse(date + 'T12:00:00Z');
  const addDays = (date, n) => new Date(ms(date) + n * DAY).toISOString().slice(0, 10);
  const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);

  // ---------- UK rules used below (GOV.UK, checked Dec 2026) ----------
  const ISA_ALLOWANCE = 20000;
  // Capital gains tax annual exempt amount, by tax year
  const AEA = { 2019: 12000, 2020: 12300, 2021: 12300, 2022: 12300, 2023: 6000 };
  const aeaFor = y => (y in AEA ? AEA[y] : y < 2019 ? 11700 : 3000);
  // Rates on shares: 10% / 20% until 29 Oct 2024, 18% / 24% from 30 Oct 2024
  const RATE_CHANGE = '2024-10-30';
  const cgtRates = date => (date >= RATE_CHANGE ? { basic: 0.18, higher: 0.24 } : { basic: 0.10, higher: 0.20 });
  const DIVIDEND_ALLOWANCE = y => (y >= 2024 ? 500 : y === 2023 ? 1000 : 2000);

  // ---------- 1. Trading 212's answers -> plain records ----------
  const FEE_NAMES = {
    CURRENCY_CONVERSION_FEE: 'Currency conversion (FX) fee', STAMP_DUTY_RESERVE_TAX: 'Stamp duty (UK shares)', STAMP_DUTY: 'Stamp duty',
    FRENCH_TRANSACTION_TAX: 'French transaction tax', FINRA_FEE: 'US regulatory (FINRA) fee', TRANSACTION_FEE: 'Transaction fee',
    PTM_LEVY: 'PTM levy', COMMISSION_TURNOVER: 'Commission',
  };

  function instrumentOf(o) {
    const i = (o && o.instrument) || {};
    return { ticker: String(i.ticker || o.ticker || '?'), isin: String(i.isin || ''), name: String(i.name || i.ticker || o.ticker || ''), currency: String(i.currency || o.currency || '') };
  }

  // Filled orders -> one record per fill (an order can fill in parts). Orders that never filled are left out.
  // kind: 'trade' (a real purchase or sale) or 'action' (a share split, scrip dividend or other corporate action: the
  // number of shares changes but no money moves).
  function trades(orders, account) {
    const seen = new Set(), out = [];
    for (const it of list(orders)) {
      const f = it && it.fill, o = (it && it.order) || {};
      if (!f || !num(f.quantity)) continue;
      const id = String(f.id != null ? f.id : `${o.id}-${f.filledAt}-${f.quantity}`);
      if (seen.has(id)) continue;
      seen.add(id);
      const w = f.walletImpact || {}, ins = instrumentOf(o);
      const qty = Math.abs(f.quantity), price = num(f.price) || 0, fx = num(w.fxRate) || 1;
      const sell = f.quantity < 0 || o.side === 'SELL';
      const fees = (w.taxes || []).filter(t => num(t.quantity)).map(t => ({ name: t.name, amount: Math.abs(t.quantity) }));
      const feeTotal = fees.reduce((s, t) => s + t.amount, 0);
      const gross = qty * price / fx;
      const kind = !f.type || f.type === 'TRADE' ? 'trade' : 'action';
      const net = num(w.netValue) != null ? Math.abs(w.netValue) : (sell ? gross - feeTotal : gross + feeTotal);
      out.push({
        id, orderId: o.id, account: account || '', at: f.filledAt || o.createdAt, date: ukDate(f.filledAt || o.createdAt),
        side: sell ? 'SELL' : 'BUY', kind, actionType: kind === 'action' ? f.type : null, qty, price, fxRate: fx,
        ...ins, gross, fees, feeTotal, net, realised: num(w.realisedProfitLoss), via: o.initiatedFrom || '',
      });
    }
    return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }

  function dividends(items, account) {
    const seen = new Set(), out = [];
    for (const d of list(items)) {
      if (!d || num(d.amount) == null) continue;
      const key = d.reference || `${d.ticker}-${d.paidOn}-${d.amount}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const ins = instrumentOf(d);
      out.push({ account: account || '', at: d.paidOn, date: ukDate(d.paidOn), ...ins, ticker: String(d.ticker || ins.ticker), amount: d.amount,
        qty: num(d.quantity) || 0, perShare: num(d.grossAmountPerShare), type: d.type || '', ref: key });
    }
    return out.sort((a, b) => (a.at < b.at ? -1 : 1));
  }

  function cash(items, account) {
    const seen = new Set(), out = [];
    for (const t of list(items)) {
      if (!t || num(t.amount) == null) continue;
      const key = t.reference || `${t.type}-${t.dateTime}-${t.amount}`;
      if (seen.has(account + key)) continue;
      seen.add(account + key);
      out.push({ account: account || '', at: t.dateTime, date: ukDate(t.dateTime), type: t.type, amount: t.amount, ref: t.reference || '' });
    }
    return out.sort((a, b) => (a.at < b.at ? -1 : 1));
  }

  function positions(raw, account) {
    return list(raw).filter(p => p && num(p.quantity)).map(p => {
      const ins = instrumentOf(p), w = p.walletImpact || {};
      return { account: account || '', ...ins, qty: p.quantity, price: num(p.currentPrice), avgPrice: num(p.averagePricePaid),
        value: num(w.currentValue) || 0, cost: num(w.totalCost), gain: num(w.unrealizedProfitLoss), fxImpact: num(w.fxImpact),
        inPies: num(p.quantityInPies) || 0, since: p.createdAt || null };
    });
  }

  // ---------- 2. Money in and out ----------
  // Transfers between your own Trading 212 accounts show up in both: same moment, same amount, opposite signs (each
  // side has its own reference). Looking at one account they are money in or out; looking at all your accounts
  // together they cancel out. Returns the references of both sides.
  function internalRefs(cashRecs) {
    const by = new Map();
    for (const c of cashRecs) if (c.type === 'TRANSFER') {
      const k = `${String(c.at || c.date).slice(0, 16)}|${Math.abs(c.amount).toFixed(2)}`;
      (by.get(k) || by.set(k, []).get(k)).push(c);
    }
    const out = new Set();
    for (const g of by.values()) {
      const pos = g.filter(c => c.amount > 0), neg = g.filter(c => c.amount < 0);
      for (const p of pos) {
        const i = neg.findIndex(n => n.account !== p.account);
        if (i < 0) continue;
        out.add(p.ref || p.at + p.account); out.add(neg[i].ref || neg[i].at + neg[i].account);
        neg.splice(i, 1);
      }
    }
    return out;
  }
  const refOf = c => c.ref || c.at + c.account;

  // External flows: money you put in (+) or took out (-). Interest, dividends and fees are not flows: they are part of
  // what the money earned. `combined` = all the given accounts as one pot (internal transfers left out).
  function flows(cashRecs, combined) {
    const internal = combined ? internalRefs(cashRecs) : new Set();
    return cashRecs.filter(c => ['DEPOSIT', 'WITHDRAW', 'TRANSFER'].includes(c.type) && !internal.has(refOf(c)))
      .map(c => ({ date: c.date, amount: c.amount, type: c.type, account: c.account }));
  }

  // What you put in, what it's worth, and where the difference came from.
  function moneyIn(cashRecs, divRecs, tradeRecs, value, combined) {
    const fl = flows(cashRecs, combined);
    const deposits = fl.filter(f => f.amount > 0).reduce((s, f) => s + f.amount, 0);
    const withdrawals = -fl.filter(f => f.amount < 0).reduce((s, f) => s + f.amount, 0);
    const net = deposits - withdrawals;
    const interest = cashRecs.filter(c => /INTEREST/.test(c.type)).reduce((s, c) => s + c.amount, 0);
    const cashFees = -cashRecs.filter(c => c.type === 'FEE').reduce((s, c) => s + c.amount, 0);
    const divs = divRecs.reduce((s, d) => s + d.amount, 0);
    const fees = tradeRecs.reduce((s, t) => s + t.feeTotal, 0) + cashFees;
    const growth = value - net;
    // the rest of the growth: share prices and currency moves (after fees, which are already out of your cash)
    const market = growth - divs - interest;
    return { deposits, withdrawals, net, value, growth, growthPct: net > 0 ? growth / net : null, dividends: divs, interest, fees, market,
      first: fl.length ? fl[0].date : null };
  }

  // ---------- 3. Your yearly return, money-weighted (XIRR) ----------
  // The one steady yearly rate that turns your deposits (on the days you made them) into today's value. It counts
  // the timing of your own deposits, so it is the right figure for "how has my money grown?" and for FIRE plans.
  // Solved by bisection, which always converges for one sign change. Returns null when there is too little history.
  function xirr(flowList, value, today) {
    const fl = flowList.filter(f => f.amount && f.date && f.date <= today);
    if (!fl.length || value == null) return null;
    const first = fl.reduce((m, f) => (f.date < m ? f.date : m), today);
    if (daysBetween(first, today) < 30) return null;
    const fv = r => fl.reduce((s, f) => s + f.amount * Math.pow(1 + r, daysBetween(f.date, today) / 365), 0) - value;
    let lo = -0.9999, hi = 10;
    const flo = fv(lo), fhi = fv(hi);
    if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null;
    // fv rises with r when the net money put in is positive
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2, f = fv(mid);
      if ((f > 0) === (fhi > 0)) hi = mid; else lo = mid;
      if (hi - lo < 1e-10) break;
    }
    return (lo + hi) / 2;
  }

  // Time-weighted return from dated valuations (snapshots) and the flows between them: each period's growth with the
  // money that arrived taken out, chained. It measures the investments, not your timing. Needs at least two snapshots.
  // snaps: [{date, value}] (value at the end of that day, after that day's flows); returns { total, yearly, from, to }.
  function twr(snaps, flowList) {
    const s = snaps.filter(x => num(x.value) != null).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (s.length < 2) return null;
    let g = 1;
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1], b = s[i];
      // Modified Dietz within each period: a deposit counts for the share of the period it was invested
      const span = Math.max(1, daysBetween(a.date, b.date));
      const fl = flowList.filter(f => f.date > a.date && f.date <= b.date);
      const cf = fl.reduce((t, f) => t + f.amount, 0);
      const base = a.value + fl.reduce((t, f) => t + f.amount * daysBetween(f.date, b.date) / span, 0);
      if (base <= 0) continue;
      g *= 1 + (b.value - a.value - cf) / base;
    }
    const days = daysBetween(s[0].date, s[s.length - 1].date);
    return { total: g - 1, yearly: days >= 365 ? Math.pow(g, 365 / days) - 1 : null, from: s[0].date, to: s[s.length - 1].date };
  }

  // ---------- 4. Benchmark: the same deposits, into an index fund instead ----------
  // prices: [{date, close}] daily closes in the account currency. Each deposit buys units at that day's close (or the
  // next trading day's); each withdrawal sells units. No fees or tax are charged on the benchmark, so it's a fair
  // "do-nothing" comparison only if your own fees are small. Returns the value over time and today.
  function benchmark(flowList, prices, today) {
    const p = prices.filter(x => num(x.close) > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!p.length) return null;
    const fl = flowList.filter(f => f.date <= today).sort((a, b) => (a.date < b.date ? -1 : 1));
    // a deposit a few days before the fund's first price is bought at that first price; earlier than that can't be drawn
    if (!fl.length || daysBetween(fl[0].date, p[0].date) > 7) return { missing: true, from: p[0].date };
    let units = 0;
    const series = [];
    let i = 0;
    for (const day of p) {
      while (i < fl.length && fl[i].date <= day.date) { units += fl[i].amount / day.close; i++; }
      if (units !== 0 || i) series.push({ date: day.date, value: units * day.close });
    }
    // flows after the last price date are bought at the last price
    for (; i < fl.length; i++) units += fl[i].amount / p[p.length - 1].close;
    const last = p[p.length - 1];
    const value = units * last.close;
    return { value, units, asOf: last.date, series, yearly: xirr(fl, value, last.date > today ? today : last.date) };
  }

  // ---------- 5. ISA allowance ----------
  // You can pay in £20,000 each tax year. A Trading 212 Stocks ISA is flexible: money you take out can be put back in
  // the same tax year without using allowance again. So allowance used = money paid in - money taken out that year (not
  // below zero). Transfers in from another ISA provider don't use allowance; cash moved in from your own Invest
  // account does. A transfer that isn't matched with your other Trading 212 account is treated as an ISA transfer in.
  function isaAllowance(isaCash, allCash, today) {
    const internal = internalRefs(allCash);
    const years = new Map();
    const get = y => years.get(y) || years.set(y, { year: y, label: taxYearLabel(y), paidIn: 0, takenOut: 0, transfersIn: 0, transfersOut: 0 }).get(y);
    for (const c of isaCash) {
      const y = get(taxYearOf(c.date));
      if (c.type === 'DEPOSIT') y.paidIn += c.amount;
      else if (c.type === 'WITHDRAW') y.takenOut += -c.amount;
      else if (c.type === 'TRANSFER' && internal.has(refOf(c))) { if (c.amount > 0) y.paidIn += c.amount; else y.takenOut += -c.amount; }
      else if (c.type === 'TRANSFER') { if (c.amount > 0) y.transfersIn += c.amount; else y.transfersOut += -c.amount; }
    }
    const now = taxYearOf(today);
    get(now);
    const rows = [...years.values()].sort((a, b) => b.year - a.year).map(y => {
      const used = Math.max(0, y.paidIn - y.takenOut);
      return { ...y, used, left: Math.max(0, ISA_ALLOWANCE - used), over: Math.max(0, used - ISA_ALLOWANCE) };
    });
    const ends = `${now + 1}-04-05`;
    return { allowance: ISA_ALLOWANCE, current: rows.find(r => r.year === now), years: rows, ends, daysLeft: daysBetween(today, ends) + 1 };
  }

  // ---------- 6. Capital gains tax: HMRC's share matching rules ----------
  // For each holding (by ISIN), a sale is matched with shares bought (1) the same day, then (2) in the next 30 days
  // (the "bed and breakfast" rule), then (3) the Section 104 pool: all other shares, at their average cost.
  // Costs include buying fees and stamp duty; proceeds are after selling fees. Splits and scrip dividends change the
  // number of shares in the pool without changing its cost (a scrip dividend strictly has a cost; Trading 212 shows 0).
  // Only use this for a general (Invest) account: ISAs are free of CGT.
  function section104(tradeRecs) {
    const by = new Map();
    for (const t of tradeRecs) {
      const k = t.isin || t.ticker;
      (by.get(k) || by.set(k, []).get(k)).push(t);
    }
    const disposals = [], pools = {}, problems = [];
    for (const [key, ts] of by) {
      // whole days: all buys on one day count as one purchase, all sales as one sale (HMRC's same-day rule)
      const days = new Map();
      for (const t of ts) {
        const d = days.get(t.date) || days.set(t.date, { date: t.date, buyQ: 0, buyC: 0, sellQ: 0, sellP: 0, actQ: 0, ticker: t.ticker, name: t.name }).get(t.date);
        if (t.kind === 'action') d.actQ += t.side === 'SELL' ? -t.qty : t.qty;
        else if (t.side === 'BUY') { d.buyQ += t.qty; d.buyC += t.net; }
        else { d.sellQ += t.qty; d.sellP += t.net; }
      }
      const list_ = [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
      for (const d of list_) { d.buyLeft = d.buyQ; d.sellLeft = d.sellQ; d.match = []; }
      // (1) same day
      for (const d of list_) {
        const q = Math.min(d.buyLeft, d.sellLeft);
        if (q > 0) { d.match.push({ rule: 'same day', qty: q, cost: d.buyC * q / d.buyQ }); d.buyLeft -= q; d.sellLeft -= q; }
      }
      // (2) the next 30 days, earliest sale first, earliest purchase first
      for (const d of list_) {
        if (d.sellLeft <= 1e-9) continue;
        const end = addDays(d.date, 30);
        for (const b of list_) {
          if (b.date <= d.date || b.date > end || b.buyLeft <= 1e-9) continue;
          const q = Math.min(b.buyLeft, d.sellLeft);
          d.match.push({ rule: '30-day', qty: q, cost: b.buyC * q / b.buyQ, from: b.date });
          b.buyLeft -= q; d.sellLeft -= q;
          if (d.sellLeft <= 1e-9) break;
        }
      }
      // (3) the pool, in date order
      let pq = 0, pc = 0;
      for (const d of list_) {
        if (d.actQ) pq = Math.max(0, pq + d.actQ);
        if (d.buyLeft > 1e-9) { pq += d.buyLeft; pc += d.buyC * d.buyLeft / d.buyQ; }
        if (d.sellLeft > 1e-9) {
          let q = d.sellLeft;
          if (q > pq + 1e-6) { problems.push({ ticker: d.ticker, date: d.date, missing: q - pq }); q = pq; }
          const cost = pq > 0 ? pc * q / pq : 0;
          if (q > 0) d.match.push({ rule: 'pool', qty: q, cost });
          pc -= cost; pq -= q;
          if (pq < 1e-9) { pq = 0; pc = 0; }
        }
        if (d.sellQ > 0) {
          const cost = d.match.reduce((s, m) => s + m.cost, 0);
          disposals.push({ key, ticker: d.ticker, name: d.name, date: d.date, taxYear: taxYearOf(d.date), qty: d.sellQ, proceeds: d.sellP, cost,
            gain: d.sellP - cost, rules: d.match.map(m => m.rule).filter((v, i, a) => a.indexOf(v) === i) });
        }
      }
      const last = ts[ts.length - 1];
      if (pq > 1e-9) pools[key] = { key, ticker: last.ticker, name: last.name, qty: pq, cost: pc };
    }
    disposals.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { disposals, pools, problems };
  }

  // Each tax year: gains, losses, the tax-free allowance, losses carried forward (only if you told HMRC about them
  // within 4 years) and an estimate of the tax at the basic and higher rates. Your rate depends on your income, so both
  // are shown. Gains made before 30 Oct 2024 use the old rates; the allowance and losses are set against the gains
  // taxed most first (you may do this).
  function cgtYears(disposals, today) {
    const years = new Map();
    for (const d of disposals) {
      const y = years.get(d.taxYear) || years.set(d.taxYear, { year: d.taxYear, label: taxYearLabel(d.taxYear), disposals: 0, proceeds: 0, gains: 0, losses: 0, oldGain: 0, newGain: 0 }).get(d.taxYear);
      y.disposals++; y.proceeds += d.proceeds;
      if (d.gain >= 0) y.gains += d.gain; else y.losses += -d.gain;
      if (d.date < RATE_CHANGE) y.oldGain += d.gain; else y.newGain += d.gain;
    }
    const now = taxYearOf(today);
    if (!years.has(now)) years.set(now, { year: now, label: taxYearLabel(now), disposals: 0, proceeds: 0, gains: 0, losses: 0, oldGain: 0, newGain: 0 });
    let carried = 0;
    const out = [];
    for (const y of [...years.values()].sort((a, b) => a.year - b.year)) {
      const net = y.gains - y.losses, aea = aeaFor(y.year);
      // brought-forward losses only bring net gains down to the allowance, never below
      const useLoss = net > aea ? Math.min(carried, net - aea) : 0;
      carried -= useLoss;
      const taxable = Math.max(0, net - aea - useLoss);
      if (net < 0) carried += -net;
      // split the taxable part between the old and new rates, taxing the higher-rated (newer) gains last
      const newPart = Math.min(taxable, Math.max(0, y.newGain));
      const oldPart = taxable - newPart;
      const oldR = cgtRates('2024-01-01'), newR = cgtRates(RATE_CHANGE);
      const tax = k => oldPart * oldR[k] + newPart * newR[k];
      out.push({ ...y, net, aea, aeaLeft: Math.max(0, aea - Math.max(0, net)), lossUsed: useLoss, taxable, taxBasic: tax('basic'), taxHigher: tax('higher'),
        lossesCarried: carried, mustReport: y.proceeds > 50000 || taxable > 0 });
    }
    return out.reverse();
  }

  // If you sold everything in the account today: the gain on each holding against its pool cost, after this year's
  // allowance (what's left of it). `mine` gives the share of each holding that's yours (1 = all).
  function cgtIfSold(pools, posRecs, thisYear, mine) {
    const rows = [];
    for (const p of posRecs) {
      const pool = pools[p.isin] || pools[p.ticker];
      const f = mine ? mine(p) : 1;
      if (!pool || !(p.qty > 0)) { rows.push({ ticker: p.ticker, name: p.name, value: p.value * f, cost: null, gain: null }); continue; }
      // the pool may hold a slightly different number of shares (e.g. missing history); cost per share from the pool
      const cost = pool.cost / pool.qty * p.qty * f;
      rows.push({ ticker: p.ticker, name: p.name, value: p.value * f, cost, gain: p.value * f - cost, poolQty: pool.qty, qty: p.qty * f });
    }
    const gain = rows.reduce((s, r) => s + (r.gain || 0), 0);
    const gains = rows.reduce((s, r) => s + Math.max(0, r.gain || 0), 0);
    const left = thisYear ? thisYear.aeaLeft : aeaFor(2025);
    const realisedNet = thisYear ? Math.max(0, thisYear.net) : 0;
    const taxable = Math.max(0, gain - left);
    const r = cgtRates('2099-01-01');
    return { rows, gain, gains, aeaLeft: left, realisedNet, taxable, taxBasic: taxable * r.basic, taxHigher: taxable * r.higher, missing: rows.some(x => x.cost == null) };
  }

  // ---------- 7. Dividends and interest ----------
  // byMonth: the last `months` calendar months. forecast: the next 12 months, if each holding pays what it paid per share
  // in the last 12 months, on the shares you hold now. A simple, transparent estimate: companies change dividends.
  function dividendStats(divRecs, posRecs, today, mine, months = 24) {
    const t12 = addDays(today, -365);
    const byYear = new Map(), byTicker = new Map(), byMonth = new Map();
    const m0 = new Date(ms(today));
    const keys = [];
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth() - i, 1));
      keys.push(d.toISOString().slice(0, 7));
    }
    for (const k of keys) byMonth.set(k, 0);
    for (const d of divRecs) {
      const f = mine ? mine(d) : 1, amt = d.amount * f;
      const y = taxYearOf(d.date);
      const yr = byYear.get(y) || byYear.set(y, { year: y, label: taxYearLabel(y), total: 0, isa: 0, taxable: 0, payments: 0 }).get(y);
      yr.total += amt; yr.payments++;
      if (/ISA/i.test(d.account)) yr.isa += amt; else yr.taxable += amt;
      const mk = d.date.slice(0, 7);
      if (byMonth.has(mk)) byMonth.set(mk, byMonth.get(mk) + amt);
      if (d.date > t12) {
        const k = d.isin || d.ticker;
        const r = byTicker.get(k) || byTicker.set(k, { ticker: d.ticker, name: d.name, isin: d.isin, last12: 0, perShare12: 0, payments: 0, accounts: new Set() }).get(k);
        r.last12 += amt; r.payments++; r.accounts.add(d.account);
        if (d.qty > 0) r.perShare12 += d.amount / d.qty; // money received per share held, in the account currency
      }
    }
    let forecast = 0;
    const heldNow = new Map();
    for (const p of posRecs) {
      const k = p.isin || p.ticker;
      heldNow.set(k, (heldNow.get(k) || 0) + p.qty * (mine ? mine(p) : 1));
    }
    const tickers = [...byTicker.values()].map(r => {
      const qty = heldNow.get(r.isin || r.ticker) || 0;
      const next12 = r.perShare12 * qty;
      forecast += next12;
      return { ...r, accounts: [...r.accounts], heldNow: qty, next12 };
    }).sort((a, b) => b.last12 - a.last12);
    const years = [...byYear.values()].sort((a, b) => b.year - a.year).map(y => ({ ...y, allowance: DIVIDEND_ALLOWANCE(y.year) }));
    const last12 = divRecs.filter(d => d.date > t12).reduce((s, d) => s + d.amount * (mine ? mine(d) : 1), 0);
    return { last12, forecast, years, tickers, months: keys.map(k => ({ month: k, amount: byMonth.get(k) })), total: divRecs.reduce((s, d) => s + d.amount * (mine ? mine(d) : 1), 0) };
  }

  function interestStats(cashRecs, today) {
    const t12 = addDays(today, -365);
    const years = new Map();
    let last12 = 0;
    for (const c of cashRecs) {
      if (!/INTEREST/.test(c.type)) continue;
      const y = taxYearOf(c.date);
      const r = years.get(y) || years.set(y, { year: y, label: taxYearLabel(y), total: 0, isa: 0, taxable: 0 }).get(y);
      r.total += c.amount;
      if (/ISA/i.test(c.account)) r.isa += c.amount; else r.taxable += c.amount;
      if (c.date > t12) last12 += c.amount;
    }
    return { last12, years: [...years.values()].sort((a, b) => b.year - a.year) };
  }

  // ---------- 8. Fees and currency costs ----------
  // fxShare: FX fees as a share of the money you traded in shares priced in another currency (Trading 212 charges 0.15%).
  function feeStats(tradeRecs, cashRecs, accountCurrency) {
    const cur = accountCurrency || 'GBP';
    const byName = new Map(), byYear = new Map();
    let fxVolume = 0, fxFees = 0, volume = 0;
    for (const t of tradeRecs) {
      if (t.kind !== 'trade') continue;
      volume += t.gross;
      const foreign = t.currency && t.currency !== cur && !(cur === 'GBP' && t.currency === 'GBX');
      if (foreign) fxVolume += t.gross;
      for (const f of t.fees) {
        byName.set(f.name, (byName.get(f.name) || 0) + f.amount);
        const y = taxYearOf(t.date);
        byYear.set(y, (byYear.get(y) || 0) + f.amount);
        if (f.name === 'CURRENCY_CONVERSION_FEE') fxFees += f.amount;
      }
    }
    for (const c of cashRecs) if (c.type === 'FEE') {
      byName.set('ACCOUNT_FEE', (byName.get('ACCOUNT_FEE') || 0) - c.amount);
      const y = taxYearOf(c.date);
      byYear.set(y, (byYear.get(y) || 0) - c.amount);
    }
    const total = [...byName.values()].reduce((s, v) => s + v, 0);
    return {
      total, volume, fxVolume, fxFees, fxShare: fxVolume > 0 ? fxFees / fxVolume : null, ofVolume: volume > 0 ? total / volume : null,
      byName: [...byName].map(([name, amount]) => ({ name, label: FEE_NAMES[name] || (name === 'ACCOUNT_FEE' ? 'Other fees' : name), amount })).sort((a, b) => b.amount - a.amount),
      byYear: [...byYear].map(([year, amount]) => ({ year, label: taxYearLabel(year), amount })).sort((a, b) => b.year - a.year),
    };
  }

  // ---------- 9. Where your money sits ----------
  // types: ticker -> instrument metadata from /equity/metadata/instruments (type ETF/STOCK..., currencyCode)
  // The currency is the one each share is priced in, not what the fund holds inside (a global fund priced in GBP is
  // still mostly US companies). The ISIN's first two letters are where a fund or company is registered.
  function allocation(posRecs, cashByAccount, meta, mine) {
    const groups = { holding: new Map(), type: new Map(), currency: new Map(), wrapper: new Map(), domicile: new Map() };
    const add = (g, k, v) => groups[g].set(k, (groups[g].get(k) || 0) + v);
    const TYPE = { ETF: 'Funds (ETFs)', STOCK: 'Single shares', CRYPTOCURRENCY: 'Crypto', CRYPTO: 'Crypto' };
    let total = 0;
    for (const p of posRecs) {
      const v = p.value * (mine ? mine(p) : 1);
      if (!v) continue;
      total += v;
      const m = (meta && meta[p.ticker]) || {};
      add('holding', p.name || p.ticker, v);
      add('type', TYPE[m.type] || (m.type ? m.type.charAt(0) + m.type.slice(1).toLowerCase() : 'Not known'), v);
      const c = p.currency === 'GBX' ? 'GBP' : p.currency || m.currencyCode || '?';
      add('currency', c, v);
      add('wrapper', /ISA/i.test(p.account) ? 'ISA (tax-free)' : 'Invest (taxable)', v);
      add('domicile', (p.isin || '??').slice(0, 2), v);
    }
    for (const [acc, c] of Object.entries(cashByAccount || {})) {
      if (!c) continue;
      total += c;
      add('holding', 'Cash', c); add('type', 'Cash', c); add('currency', 'GBP', c);
      add('wrapper', /ISA/i.test(acc) ? 'ISA (tax-free)' : 'Invest (taxable)', c); add('domicile', 'Cash', c);
    }
    const out = { total };
    for (const [g, m] of Object.entries(groups)) out[g] = [...m].map(([label, value]) => ({ label, value, share: total ? value / total : 0 })).sort((a, b) => b.value - a.value);
    return out;
  }

  // ---------- 10. For the FIRE plan ----------
  // Your saving pace: money you put in (less money taken out) over the last 12 months, per month.
  function savingPace(flowList, today, months = 12) {
    const from = addDays(today, -Math.round(months * 30.4375));
    const net = flowList.filter(f => f.date > from && f.date <= today).reduce((s, f) => s + f.amount, 0);
    return { months, net, perMonth: net / months };
  }

  // the share of a holding (or a dividend paid on it) that is yours, when you hold a fixed number of shares for someone
  // else. gifts: [{account, ticker, shares}]. For a dividend, `qty` is the shares held when it was paid.
  function mineFn(gifts, who) {
    const rules = (gifts || []).filter(g => g && g.ticker && num(g.shares) > 0);
    const theirs = x => {
      const g = rules.find(r => r.account === x.account && (x.ticker === r.ticker || String(x.ticker).toLowerCase().includes(String(r.ticker).toLowerCase())));
      const q = x.qty > 0 ? x.qty : 0;
      return !g || !q ? 0 : Math.min(1, g.shares / q);
    };
    if (!rules.length || who === 'both') return null;
    return who === 'them' ? theirs : x => 1 - theirs(x);
  }

  // ---------- Everything at once, for the page ----------
  // accounts: [{name, currency, summary, positions, orders, dividends, transactions, meta}]; gifts, who: the split
  function analyse(accounts, opts) {
    opts = opts || {};
    const today = opts.today || ukDate(new Date());
    const mine = mineFn(opts.gifts, opts.who || 'me');
    const cur = (accounts[0] && accounts[0].currency) || 'GBP';
    const per = accounts.map(a => {
      const t = trades(a.orders, a.name), d = dividends(a.dividends, a.name), c = cash(a.transactions, a.name), p = positions(a.positions, a.name);
      const s = a.summary || {}, sc = s.cash || {};
      const cashNow = ['availableToTrade', 'reservedForOrders', 'inPies'].reduce((x, k) => x + (num(sc[k]) || 0), 0);
      const invested = num((s.investments || {}).currentValue);
      const value = invested != null ? invested + cashNow : num(s.totalValue) || p.reduce((x, q) => x + q.value, 0) + cashNow;
      return { name: a.name, currency: a.currency || cur, trades: t, divs: d, cash: c, pos: p, cashNow, value, summary: s, has: a.has || {} };
    });
    const all = k => per.flatMap(a => a[k]);
    const allCash = all('cash');
    const result = { today, currency: cur, accounts: [] };
    for (const a of per) {
      const fl = flows(a.cash, false);
      const mi = moneyIn(a.cash, a.divs, a.trades, a.value, false);
      result.accounts.push({ name: a.name, value: a.value, cash: a.cashNow, money: mi, xirr: xirr(fl, a.value, today), has: a.has,
        realisedT212: num((a.summary.investments || {}).realizedProfitLoss), unrealisedT212: num((a.summary.investments || {}).unrealizedProfitLoss) });
    }
    const value = per.reduce((s, a) => s + a.value, 0);
    const flAll = flows(allCash, true);
    result.flows = flAll;
    result.money = moneyIn(allCash, all('divs'), all('trades'), value, true);
    result.xirr = xirr(flAll, value, today);
    result.pace = savingPace(flAll, today);
    const isa = per.find(a => /ISA/i.test(a.name));
    result.isa = isa ? isaAllowance(isa.cash, allCash, today) : null;
    const gia = per.filter(a => !/ISA/i.test(a.name));
    if (gia.length) {
      const s104 = section104(gia.flatMap(a => a.trades));
      const years = cgtYears(s104.disposals, today);
      const thisYear = years.find(y => y.year === taxYearOf(today));
      result.cgt = { ...s104, years, thisYear, ifSold: cgtIfSold(s104.pools, gia.flatMap(a => a.pos), thisYear, mine) };
    }
    result.dividends = dividendStats(all('divs'), all('pos'), today, mine);
    result.interest = interestStats(allCash, today);
    result.fees = feeStats(all('trades'), allCash, cur);
    const cashBy = Object.fromEntries(per.map(a => [a.name, a.cashNow]));
    const meta = Object.assign({}, ...accounts.map(a => a.meta || {}));
    result.allocation = allocation(all('pos'), cashBy, meta, mine);
    result.holdings = all('pos').map(p => { const f = mine ? mine(p) : 1; return { ...p, mine: f, valueMine: p.value * f, gainMine: p.gain == null ? null : p.gain * f }; });
    result.trades = all('trades');
    result.divs = all('divs');
    result.cash = allCash;
    return result;
  }

  return {
    ukDate, taxYearOf, taxYearLabel, addDays, daysBetween, aeaFor, cgtRates, ISA_ALLOWANCE, FEE_NAMES,
    trades, dividends, cash, positions, internalRefs, flows, moneyIn, xirr, twr, benchmark, isaAllowance, section104, cgtYears,
    cgtIfSold, dividendStats, interestStats, feeStats, allocation, savingPace, mineFn, analyse, r2,
  };
});
