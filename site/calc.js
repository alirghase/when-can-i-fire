// All the sums for the dashboard. Loaded by the page, and by test.js / test-money.js / test-swr.js under Node.
// Every formula is written out in plain English in docs/math.md. Amounts are GBP in today's money unless a name says otherwise.
(function (root) {
  const HOUSEHOLD = { single: 1.0, couple: 1.5, family: 2.0 }; // cost of a household vs one person: see docs/math.md

  // ---------- small helpers ----------
  const fin = v => typeof v === 'number' ? isFinite(v) : v !== null && v !== '' && v !== undefined && typeof v !== 'boolean' && isFinite(+v);
  // A rate typed as a percentage (4 or 3.5) becomes a fraction (0.04, 0.035). Anything 1 or above is read as a percentage,
  // because a 100%+ withdrawal rate or real return is never meant. NaN stays NaN.
  function asRate(v) { if (!fin(v)) return NaN; v = +v; return Math.abs(v) >= 1 ? v / 100 : v; }
  // Monthly growth rate equivalent to a yearly rate R: (1 + R)^(1/12) - 1, so 12 months compound to exactly R.
  function monthlyRate(R) { R = +R || 0; return R <= -1 ? -1 : Math.pow(1 + R, 1 / 12) - 1; }

  function matches(p, list) {
    const s = ((p.ticker || '') + ' ' + (p.name || '')).toLowerCase();
    return (list || []).some(m => s.includes(String(m).toLowerCase()));
  }

  // Share of a holding set aside for someone else: an explicit fraction, or shares / quantity held. 0 when neither is usable.
  function giftFraction(p, gifts) {
    const g = (gifts || []).find(g => g.account === p.account && matches(p, g.match));
    if (!g || !(p.quantity > 0)) return 0;
    const f = fin(g.fraction) ? +g.fraction : fin(g.shares) ? g.shares / p.quantity : 0;
    return Math.max(0, Math.min(1, f));
  }

  // ---------- UK Capital Gains Tax ----------
  // 2026 to 2027 (gov.uk/capital-gains-tax/allowances and /rates, checked 28 Nov 2026). taxable_income is income AFTER the
  // Personal Allowance. When it is not set we assume the basic band is already used (all gains at 24%): the cautious choice.
  const UK_TAX = { cgt_allowance: 3000, rate_basic: 0.18, rate_higher: 0.24, basic_band: 37700, taxable_income: null };
  function taxOf(tax) {
    const t = Object.assign({}, UK_TAX);
    Object.keys(UK_TAX).forEach(k => { if (tax && fin(tax[k])) t[k] = +tax[k]; });
    if (t.taxable_income == null) t.taxable_income = t.basic_band;
    return t;
  }
  // Gains after the allowance are added on top of taxable income: the part inside the basic band pays 18%, the rest 24%.
  function cgt(gain, tax) {
    const t = taxOf(tax), g = fin(gain) ? +gain : 0;
    const left = Math.max(0, t.basic_band - t.taxable_income);
    const taxable = Math.max(0, g - Math.max(0, t.cgt_allowance));
    return Math.min(taxable, left) * t.rate_basic + Math.max(0, taxable - left) * t.rate_higher;
  }

  // ---------- your pot after tax ----------
  // rows, mine {sheltered, taxable, gross, cgt, net, gain}, gift {...}, missingCost, missingValue, missingFx, total.
  // No milestones: cheap enough to call many times (multiplierFor, the history chart, the halve/double lines).
  function afterTax(state, multiplier) {
    const s = state.settings || {}, m = multiplier || 1;
    let missingCost = false; const missingFx = [];
    const rows = (state.positions || []).map(p => {
      const k = matches(p, s.what_if_match) ? m : 1;
      if (p.valueGBP == null && p.quantity) missingFx.push(p.currency || '?');
      const value = (fin(p.valueGBP) ? +p.valueGBP : 0) * k;
      const frac = giftFraction(p, s.gifts);
      let gain = 0;
      if (p.taxable) {
        if (p.costGBP == null) missingCost = true; else gain = value - p.costGBP;
      }
      return Object.assign({}, p, { whatIf: k !== 1, price: p.price == null ? null : p.price * k, value, giftFrac: frac,
        mine: value * (1 - frac), gift: value * frac, gain });
    });
    const sum = f => rows.reduce((a, r) => a + f(r), 0);
    // Gains and losses inside the taxable account offset each other (as if everything were sold in one tax year).
    const myGain = Math.max(0, sum(r => r.taxable ? r.gain * (1 - r.giftFrac) : 0));
    const giftGain = Math.max(0, sum(r => r.taxable ? r.gain * r.giftFrac : 0));
    const myCgt = cgt(myGain, s.tax);
    const mine = { sheltered: sum(r => r.taxable ? 0 : r.mine), taxable: sum(r => r.taxable ? r.mine : 0), cgt: myCgt, gain: myGain };
    mine.gross = mine.sheltered + mine.taxable;
    mine.net = mine.gross - myCgt;
    const gift = { sheltered: sum(r => r.taxable ? 0 : r.gift), taxable: sum(r => r.taxable ? r.gift : 0), gain: giftGain };
    gift.gross = gift.sheltered + gift.taxable;
    gift.cgtSameYear = cgt(myGain + giftGain, s.tax) - myCgt; // sold in the same tax year as your own (one allowance, one band)
    gift.cgtOtherYear = cgt(giftGain, s.tax);                   // sold in a different tax year (its own allowance and band)
    gift.netLow = gift.gross - gift.cgtSameYear;
    gift.netHigh = gift.gross - gift.cgtOtherYear;
    return { rows, mine, gift, missingCost, missingValue: missingFx.length > 0, missingFx: [...new Set(missingFx)], total: mine.gross + gift.gross };
  }

  // Options for fireLevels inside compute(): fills in `places` (yearly cost per country for the household) when not given.
  function fireOpts(state, opts) {
    const o = contextFor(state.settings, opts);
    if (!o.places && state.costOfLiving && (state.costOfLiving.rows || []).length) o.places = countries(state, 0, o.household);
    return o;
  }

  function compute(state, multiplier, opts) {
    const s = state.settings || {}, t = afterTax(state, multiplier), o = fireOpts(state, opts), net = t.mine.net;
    // Personal levels from config when present; otherwise FIRE milestones from settings.fire (see fireLevels).
    const levels = (s.levels && s.levels.length ? s.levels : fireLevels(s, o)).map((l, i) => {
      const goal = +l.gbp, reached = !(goal > 0) || net >= goal;
      return Object.assign({}, l, { index: i + 1, pct: reached ? 1 : Math.max(0, Math.min(1, net / goal)), reached });
    });
    const next = levels.find(l => !l.reached) || null;
    return Object.assign(t, { levels, next, fire: fireNumbers(s, o) });
  }

  // Multiplier on the what-if holdings needed for your share (after tax) to reach a target. null if out of reach (over 10,000x).
  function multiplierFor(state, target) {
    const net = k => afterTax(state, k).mine.net;
    if (net(1) >= target) return 1;
    let lo = 1, hi = 1e4;
    if (net(hi) < target) return null;
    for (let i = 0; i < 60; i++) {
      const mid = Math.sqrt(lo * hi);
      if (net(mid) < target) lo = mid; else hi = mid;
    }
    return hi;
  }

  // ---------- exchange rates ----------
  // fx is { rates, base? } or a bare rates map: units of each currency per 1 `base`. The server's ECB rates and Frankfurter are
  // EUR-based (rates.EUR = 1, base left out); the data_fx plugin is GBP-based (base: 'GBP'). GBX (pence) = GBP / 100.
  // Returns how many `to` one `from` buys, or null when either rate is missing.
  function fxRate(fx, from, to) {
    if (!fx) return null;
    const rates = fx.rates && typeof fx.rates === 'object' ? fx.rates : fx, base = fx.base || 'EUR';
    let k = 1;
    if (from === 'GBX') { from = 'GBP'; k /= 100; }
    if (to === 'GBX') { to = 'GBP'; k *= 100; }
    if (from === to) return k;
    const per = c => c === base ? 1 : rates[c] > 0 && isFinite(rates[c]) ? +rates[c] : null;
    const a = per(from), b = per(to);
    return a && b ? k * b / a : null;
  }
  function toGbp(amount, currency, fx) { const r = fxRate(fx, currency || 'GBP', 'GBP'); return amount == null || r == null ? null : amount * r; }

  // ---------- cost of living ----------
  // Yearly cost per country for this household and its coverage by a pot: annual = monthly USD x 12 x (GBP per USD) x household
  // x lifestyle; coverage = pot x rate / annual (1 = covered); years = pot / annual (how long it lasts with no growth).
  // Rows without a positive cost are left out; with no usable USD and GBP rates the list is empty (never NaN).
  function countries(state, pot, hh) {
    const usdToGbp = fxRate(state && state.fx, 'USD', 'GBP');
    if (!usdToGbp) return [];
    const h = Object.assign({ type: 'single', lifestyle: 1, rate: 0.04 }, hh || {});
    const rate = asRate(h.rate) > 0 ? asRate(h.rate) : 0.04, life = +h.lifestyle > 0 ? +h.lifestyle : 1;
    const mult = (HOUSEHOLD[h.type] || 1) * life, P = fin(pot) ? +pot : 0;
    return (((state.costOfLiving || {}).rows) || []).filter(r => r && +r.monthly_usd > 0).map(r => {
      const annual = r.monthly_usd * 12 * usdToGbp * mult;
      return Object.assign({}, r, { monthly: annual / 12, annual, coverage: P * rate / annual, years: P / annual });
    });
  }

  // ---------- FIRE milestones (added by `money`, audited by `math`) ----------
  // Every amount is in today's money; real_return is the yearly growth above inflation.
  const FIRE_DEFAULTS = {
    annual_spend: null,      // your household's own yearly spending; when set, Coast/Lean/FIRE/Fat milestones are added
    withdrawal_rate: 0.04,   // share of the pot taken each year; a pot covers a yearly cost when pot x rate >= cost
    lean_multiplier: 0.7,    // Lean FIRE = FIRE number x 0.7 (living on 70% of your spending)
    fat_multiplier: 1.5,     // Fat FIRE = FIRE number x 1.5 (150% of your spending)
    monthly_saving: 500,     // new money in each month (used by the forecast)
    real_return: 0.04,       // expected yearly return above inflation on new money (Coast FIRE and the forecast)
    current_age: null,       // your age now; Coast FIRE needs it
    coast_age: 60,           // the age Coast FIRE grows into the full FIRE number by
    barista_income: 0        // yearly part-time income for Barista FIRE; 0 leaves it out
  };
  const FALLBACK_SPEND = 30000; // only when there are no hubs and no cost-of-living rows: an example, shown as such
  const HUB_STEPS = [{ q: 0.25, key: 'hubs-25', name: 'A quarter of the hubs', pub: '25% of hubs' },
    { q: 0.5, key: 'hubs-50', name: 'Half of the hubs', pub: '50% of hubs' },
    { q: 0.75, key: 'hubs-75', name: 'Three quarters of the hubs', pub: '75% of hubs' },
    { q: 0.9, key: 'hubs-90', name: 'Nine in ten hubs', pub: '90% of hubs' }];
  const fireOverrides = {}; // the page may set keys here (on-page controls); they win over settings.fire
  const fireContext = {};   // the page may set { hubs, household } here so compute() needs no extra argument

  function pick(o) { const out = {}; Object.keys(o || {}).forEach(k => { if (o[k] !== undefined && o[k] !== '') out[k] = o[k]; }); return out; }
  const numOr = (v, d) => fin(v) ? +v : d;

  // The FIRE inputs in force: defaults < settings.household.withdrawal_rate < settings.fire < Calc.fireOverrides < opts.fire
  // < opts.household.rate (the page's withdrawal slider). `yearly_spending` is accepted as an old name for annual_spend.
  // withdrawal_rate and real_return typed as percentages (4, 3.5) are read as 0.04, 0.035.
  function fireInputs(settings, opts) {
    const s = settings || {}, o = opts || {}, f = Object.assign({}, FIRE_DEFAULTS);
    if (s.household && asRate(s.household.withdrawal_rate) > 0) f.withdrawal_rate = s.household.withdrawal_rate;
    [s.fire, api.fireOverrides, o.fire].forEach(src => {
      const x = pick(src);
      if (x.annual_spend === undefined && x.yearly_spending !== undefined) x.annual_spend = x.yearly_spending;
      delete x.yearly_spending;
      Object.assign(f, x);
    });
    if (o.household && asRate(o.household.rate) > 0) f.withdrawal_rate = o.household.rate;
    ['withdrawal_rate', 'lean_multiplier', 'fat_multiplier', 'monthly_saving', 'real_return', 'coast_age', 'barista_income']
      .forEach(k => { f[k] = numOr(f[k], FIRE_DEFAULTS[k]); });
    f.withdrawal_rate = asRate(f.withdrawal_rate); f.real_return = asRate(f.real_return);
    if (!(f.real_return > -1)) f.real_return = FIRE_DEFAULTS.real_return;
    f.annual_spend = numOr(f.annual_spend, null); if (f.annual_spend != null && f.annual_spend <= 0) f.annual_spend = null;
    f.current_age = numOr(f.current_age, null);
    if (!(f.withdrawal_rate > 0)) f.withdrawal_rate = FIRE_DEFAULTS.withdrawal_rate;
    return f;
  }

  function fireNumber(f) { return (f.annual_spend == null ? FALLBACK_SPEND : f.annual_spend) / f.withdrawal_rate; }

  // Coast FIRE target at a given age: the pot that grows into the FIRE number by coast_age with no more saving.
  function coastTarget(f, age) {
    const years = f.coast_age - age;
    return years > 0 ? fireNumber(f) / Math.pow(1 + f.real_return, years) : fireNumber(f);
  }

  function fireNumbers(settings, opts) {
    const f = fireInputs(settings, opts), n = fireNumber(f), spend = f.annual_spend == null ? FALLBACK_SPEND : f.annual_spend;
    return { inputs: f, spend, example: f.annual_spend == null, number: n, lean: n * f.lean_multiplier, fat: n * f.fat_multiplier,
      coast: f.current_age != null && f.current_age < f.coast_age ? coastTarget(f, f.current_age) : null,
      barista: f.barista_income > 0 && f.barista_income < spend ? (spend - f.barista_income) / f.withdrawal_rate : null };
  }

  function contextFor(settings, opts) {
    // household.rate is kept only when the caller gives it (e.g. the page's withdrawal slider); it then wins over settings.fire.
    const o = Object.assign({}, api.fireContext, opts || {});
    const sh = (settings && settings.household) || {};
    o.household = Object.assign({ type: sh.type || 'single', lifestyle: sh.lifestyle || 1 }, o.household || {});
    return o;
  }

  // Yearly cost of each hub for the household, cheapest first: [{city, code, country, annual, pot, source: 'city'|'country'}].
  // A hub's own monthly_usd_single wins; otherwise its country's row in `places` (from Calc.countries). Hubs with neither are left out.
  function hubCosts(settings, opts) {
    const o = contextFor(settings, opts), f = fireInputs(settings, o), places = o.places || [], hh = o.household;
    const byCode = {}; places.forEach(p => { byCode[String(p.code || '').toUpperCase()] = p; });
    const ref = places.find(p => p.monthly_usd > 0 && p.annual > 0);
    const life = +hh.lifestyle > 0 ? +hh.lifestyle : 1;
    // £ per USD-a-month for this household, from a place row (annual = monthly_usd x 12 x usdToGbp x household x lifestyle)
    const k = o.usdToGbp ? 12 * o.usdToGbp * (HOUSEHOLD[hh.type] || 1) * life : ref ? ref.annual / ref.monthly_usd : null;
    return (o.hubs || []).map(h => {
      const p = byCode[String(h.code || '').toUpperCase()];
      let annual = null, source = null;
      if (h.monthly_usd_single > 0 && k) { annual = h.monthly_usd_single * k; source = 'city'; }
      else if (p && p.annual > 0) { annual = p.annual; source = 'country'; }
      return annual == null ? null : { city: h.city, code: p ? p.code : h.code, country: p ? p.country : h.code, annual, pot: annual / f.withdrawal_rate, source };
    }).filter(Boolean).sort((a, b) => a.pot - b.pot);
  }

  // Milestones shaped like settings.levels items, smallest pot first:
  // { key, name, public, goal, gbp, what, icon, kind: 'geo'|'personal', unlocks, hubsTotal, spending }.
  // `unlocks` = hubs whose yearly cost the milestone's pot covers. `what` never holds amounts (it shows when amounts are hidden).
  function fireLevels(settings, opts) {
    const s = settings || {}, o = contextFor(s, opts);
    const n = fireNumbers(s, o), f = n.inputs, wr = +(f.withdrawal_rate * 100).toFixed(2) + '%';
    const hubs = hubCosts(s, o), N = hubs.length;
    const who = { single: 'you', couple: 'a couple', family: 'a family' }[o.household.type] || 'you';
    const unlocks = pot => hubs.filter(h => h.pot <= pot * (1 + 1e-9)).length;
    const out = [];
    if (N) {
      const first = hubs[0];
      out.push({ key: 'hub-first', name: 'First hub', public: 'First hub', goal: `your first hub, ${first.city}`, gbp: first.pot, icon: 'pin',
        what: `${first.city} is the cheapest hub for ${who}: ${wr} a year covers it`, city: first.city });
      HUB_STEPS.forEach(st => {
        // the fewest hubs that make at least that share: ceil(q x N) (the epsilon stops q x N landing a hair above a whole number)
        const i = Math.max(0, Math.ceil(st.q * N - 1e-9) - 1), h = hubs[i];
        // hubs that share a country share a cost, so the pot can unlock more than i + 1: say the real count
        out.push({ key: st.key, name: st.name, public: st.pub, goal: lowerFirst(st.name), gbp: h.pot, icon: 'globe',
          what: `${wr} a year covers ${who} in ${unlocks(h.pot)} of ${N} hubs, up to ${h.city}`, city: h.city });
      });
    }
    const hc = String(s.home_country || '').toUpperCase();
    const home = hc ? (o.places || []).find(p => String(p.code || '').toUpperCase() === hc && p.annual > 0) : null;
    if (home) out.push({ key: 'home', name: `Home: ${home.country}`, public: 'Home country', goal: `living off the pot in ${home.country}`,
      gbp: home.annual / f.withdrawal_rate, icon: 'home', what: `${wr} a year covers ${who} in ${home.country}` });
    if (f.annual_spend != null || !out.length) {
      const ex = n.example ? ' (example spending: set yours)' : '';
      if (n.coast != null) out.push({ key: 'coast', name: 'Coast FIRE', public: 'Coast FIRE', goal: 'Coast FIRE', gbp: n.coast, icon: 'coast',
        what: `Stop saving now and growth alone reaches FIRE by ${f.coast_age}, at ${+(f.real_return * 100).toFixed(2)}% a year above inflation${ex}` });
      if (n.barista != null) out.push({ key: 'barista', name: 'Barista FIRE', public: 'Barista FIRE', goal: 'Barista FIRE', gbp: n.barista, icon: 'barista',
        what: `Part-time work pays part of your spending; ${wr} a year from the pot covers the rest${ex}` });
      out.push({ key: 'lean', name: 'Lean FIRE', public: 'Lean FIRE', goal: 'Lean FIRE', gbp: n.lean, icon: 'lean',
        what: `${wr} a year covers ${Math.round(f.lean_multiplier * 100)}% of your own yearly spending${ex}` });
      out.push({ key: 'fire', name: 'FIRE', public: 'FIRE', goal: 'FIRE', gbp: n.number, icon: 'fire',
        what: `${wr} a year covers all of your own yearly spending${ex}` });
      out.push({ key: 'fat', name: 'Fat FIRE', public: 'Fat FIRE', goal: 'Fat FIRE', gbp: n.fat, icon: 'fat',
        what: `${wr} a year covers ${Math.round(f.fat_multiplier * 100)}% of your own yearly spending${ex}` });
    }
    out.forEach(l => {
      l.kind = /^(hub|home)/.test(l.key) ? 'geo' : 'personal'; l.unlocks = unlocks(l.gbp); l.hubsTotal = N;
      l.spending = l.gbp * f.withdrawal_rate;
    });
    // Two hub steps can land on the same pot when the list is short or hubs share a country: keep the larger step only.
    const res = out.filter((l, i) => { if (!/^hub/.test(l.key)) return true; const later = out.slice(i + 1).some(m => /^hub/.test(m.key) && Math.abs(m.gbp - l.gbp) < 0.005); return !later; });
    return res.sort((a, b) => a.gbp - b.gbp);
  }
  function lowerFirst(x) { return x.charAt(0).toLowerCase() + x.slice(1); }

  const BINS = [
    { max: 0.5, label: 'Under 50%' }, { max: 0.75, label: '50 to 75%' }, { max: 1, label: '75 to 99%' },
    { max: 1.5, label: 'Covered' }, { max: Infinity, label: 'Covered 1.5× or more' }
  ];
  // Step 0..4 of the map ramp. No data or a negative number = step 0; an infinite coverage (free place) = the top step.
  function bin(coverage) { if (!(coverage >= 0)) return 0; const i = BINS.findIndex(b => coverage < b.max); return i < 0 ? BINS.length - 1 : i; }

  // ---------- the top screen: your number, how close, where today, how long ----------
  // Your FIRE number: yearly spending / withdrawal rate. {spend} is yearly; {monthly} is accepted instead. Rates as 0.04 or 4.
  // null when spending or the rate is unusable; 0 when spending is 0.
  function number(o) {
    o = o || {};
    const spend = fin(o.spend) ? +o.spend : fin(o.monthly) ? o.monthly * 12 : NaN, rate = asRate(o.rate == null ? FIRE_DEFAULTS.withdrawal_rate : o.rate);
    return spend >= 0 && rate > 0 ? spend / rate : null;
  }
  // How close: net / number, from 0 to 1 (pass {cap: false} for the uncapped ratio). A number of 0 counts as reached (1);
  // null when the number is unusable; a negative or missing net counts as 0.
  function progress(net, target, opts) {
    if (!fin(target) || +target < 0) return null;
    const n = fin(net) ? Math.max(0, +net) : net === Infinity ? Infinity : 0;
    if (+target === 0) return 1;
    const r = n / target;
    return opts && opts.cap === false ? r : Math.min(1, r);
  }
  // Pot after k months: it grows at the monthly rate, then this month's saving goes in (P(1+r)^k + S((1+r)^k - 1) / r).
  // The same order as MoneyLib.forecast, world-fire's years to free and the public calculator.
  function potAfter(pot, monthly, realReturn, months) {
    const P = +pot || 0, S = +monthly || 0, r = monthlyRate(asRate(realReturn || 0)), k = Math.max(0, Math.floor(+months || 0));
    if (Math.abs(r) < 1e-12) return P + S * k;
    const g = Math.pow(1 + r, k);
    return P * g + S * (g - 1) / r;
  }
  // "now", "7 months", "1 year", "4 years 3 months", "about 12 years" (no months past 10 years: false precision).
  function waitLabel(months) {
    if (!(months > 0)) return 'now';
    if (!isFinite(months)) return 'never at this pace';
    months = Math.ceil(months);
    const y = Math.floor(months / 12), mo = months % 12;
    const Y = y === 1 ? '1 year' : y + ' years', M = mo === 1 ? '1 month' : mo + ' months';
    if (y === 0) return M;
    if (y >= 10) return 'about ' + (mo >= 6 ? y + 1 : y) + ' years';
    return mo ? Y + ' ' + M : Y;
  }
  // Whole months until the pot reaches the number, saving `monthly` at the end of each month and growing at `realReturn` a year
  // above inflation (monthly compounding, the whole pot grows). Closed form, then checked against the month-by-month value so the
  // answer is exactly the first month a month-by-month loop would hit.
  // -> { status, months, years, label }. status: 'reached' (months 0), 'on-track' (within opts.maxYears, default 100),
  //    'too-long' (reachable but later than that), 'never' (no saving and no growth, or saving can't outrun a falling pot),
  //    'invalid' (no usable number).
  function yearsToNumber(pot, target, monthly, realReturn, opts) {
    const max = (opts && opts.maxYears) || 100;
    const out = (status, months) => ({ status, months, years: months == null ? null : months / 12, label: status === 'invalid' ? '' : waitLabel(months) });
    if (!fin(target) || +target < 0) return out('invalid', null);
    const P = fin(pot) ? +pot : 0, T = +target, S = fin(monthly) ? +monthly : 0, R = asRate(fin(realReturn) ? realReturn : 0);
    if (P >= T) return out('reached', 0);
    const r = monthlyRate(R);
    let m;
    if (Math.abs(r) < 1e-12) m = S > 0 ? (T - P) / S : Infinity;
    else {
      const num = T * r + S, den = P * r + S, q = num / den;
      m = den !== 0 && q > 0 ? Math.log(q) / Math.log(1 + r) : Infinity;
      if (!(m > 0)) m = Infinity;
    }
    if (!isFinite(m)) return out('never', Infinity);
    let k = Math.max(1, Math.ceil(m - 1e-9));
    while (k > 1 && potAfter(P, S, R, k - 1) >= T) k--;
    for (let i = 0; i < 24 && potAfter(P, S, R, k) < T; i++) k++;
    return out(k > max * 12 ? 'too-long' : 'on-track', k);
  }
  // The calendar year the pot reaches the number, `months` from `from` (default: now). Counts real months, so 13 months from
  // January 2026 is February 2027 (2027), not 2026 + ceil(13 / 12) = 2028. null when months is not a finite number of 0 or more.
  function yearAt(months, from) {
    if (!(months >= 0) || !isFinite(months)) return null;
    const d = from instanceof Date ? from : new Date();
    return new Date(d.getFullYear(), d.getMonth() + Math.ceil(months), 1).getFullYear();
  }
  // "Where could I retire today?" places = Calc.countries(...) rows (coverage >= 1 = covered).
  // picks: 'CC' or 'City|CC' (cities use their country's cost). Returns the covered places, the user's picks first (in pick order,
  // cities attached to their country), then the other covered places, most comfortable first. Extra fields on the array:
  //   .picks   every picked place with data, covered or not, in pick order ({..., picked, cities, covered})
  //   .missing picks with no cost data (unknown code, or the country is missing from the table)
  //   .closest places not covered yet, closest first (opts.closest, default 3); .home the home row or null; .total places with data
  function retireToday(places, opts) {
    const o = opts || {}, list = (places || []).filter(p => p && p.code && fin(p.coverage));
    const byCode = {}; list.forEach(p => { byCode[String(p.code).toUpperCase()] = p; });
    const order = [], info = {}, missing = [];
    (o.picks || []).forEach(raw => {
      const k = String(raw || ''), i = k.lastIndexOf('|');
      const city = i >= 0 ? k.slice(0, i).trim() : null, code = (i >= 0 ? k.slice(i + 1) : k).trim().toUpperCase();
      if (!code) return;
      if (!byCode[code]) { missing.push(k); return; }
      if (!info[code]) { info[code] = { cities: [], keys: [] }; order.push(code); }
      info[code].keys.push(k); if (city && !info[code].cities.includes(city)) info[code].cities.push(city);
    });
    const row = code => Object.assign({}, byCode[code], { picked: !!info[code], cities: info[code] ? info[code].cities : [], pickKeys: info[code] ? info[code].keys : [], covered: byCode[code].coverage >= 1 });
    const best = (a, b) => (b.coverage - a.coverage) || ((a.annual || 0) - (b.annual || 0)) || String(a.country || a.code).localeCompare(String(b.country || b.code));
    const picked = order.map(row);
    const others = list.filter(p => !info[String(p.code).toUpperCase()]).map(p => row(String(p.code).toUpperCase()));
    const res = picked.filter(p => p.covered).concat(others.filter(p => p.covered).sort(best));
    res.picks = picked; res.missing = missing; res.total = list.length;
    res.closest = picked.concat(others).filter(p => !p.covered).sort(best).slice(0, o.closest == null ? 3 : o.closest);
    const hc = String(o.home || '').toUpperCase(); res.home = hc && byCode[hc] ? row(hc) : null;
    return res;
  }

  // ---------- how long would the pot have lasted? (withdrawal-rate realism) ----------
  // Share of US historical periods (monthly starts, 1871 to 2023) in which a fixed, inflation-rising withdrawal of `rate` x the
  // starting pot never ran out. Built by test-swr.js from Robert Shiller's data (public domain via datahub.io); the full table with
  // its method and caveats is static/data/math-swr.json (test-swr.js checks the two match). US history only, no fees, no tax.
  const SWR = {
    rates: [0.025, 0.0275, 0.03, 0.0325, 0.035, 0.0375, 0.04, 0.0425, 0.045, 0.0475, 0.05],
    horizons: [30, 40, 50],
    mixes: { shares: '100% shares', mixed: '60% shares, 40% bonds' },
    periods: { 30: 1470, 40: 1350, 50: 1230 },
    success: {
      shares: { 30: [1, 1, 1, 0.999, 0.997, 0.994, 0.978, 0.954, 0.928, 0.886, 0.832],
        40: [1, 1, 0.999, 0.999, 0.997, 0.981, 0.947, 0.905, 0.847, 0.801, 0.76],
        50: [1, 1, 0.998, 0.997, 0.99, 0.956, 0.921, 0.854, 0.798, 0.75, 0.707] },
      mixed: { 30: [1, 1, 1, 1, 1, 0.998, 0.969, 0.945, 0.887, 0.824, 0.751],
        40: [1, 1, 1, 1, 0.997, 0.963, 0.908, 0.82, 0.729, 0.646, 0.56],
        50: [1, 1, 1, 1, 0.967, 0.898, 0.806, 0.695, 0.592, 0.489, 0.415] }
    },
    source: { name: 'Robert Shiller, US stock market data 1871 to 2023 (via datahub.io, public domain)', url: 'https://github.com/datasets/s-and-p-500',
      licence: 'ODC-PDDL-1.0', file: 'data/math-swr.json' },
    note: 'US history only; no fees or tax; past periods, not a forecast. Outside the US, 4% failed more often (Pfau, 2010).'
  };
  // -> { rate, years, mix, mixLabel, success (0..1), exact, periods, text, source, note } or null outside 2.5% to 5% or over 50 years.
  // A horizon between the table's columns uses the next longer one (cautious); under 30 years uses 30.
  function swrSuccess(rate, years, mix) {
    const r = asRate(rate), m = SWR.success[mix] ? mix : 'shares', want = fin(years) ? +years : 30;
    const H = SWR.horizons.find(h => h >= want - 1e-9);
    const R = SWR.rates, lo = R[0], hi = R[R.length - 1];
    if (!H || !(r >= lo - 1e-9 && r <= hi + 1e-9)) return null;
    const row = SWR.success[m][H];
    let i = R.findIndex(x => Math.abs(x - r) < 1e-9), success;
    const exact = i >= 0;
    if (exact) success = row[i];
    else { i = R.findIndex(x => x > r) - 1; const t = (r - R[i]) / (R[i + 1] - R[i]); success = row[i] + (row[i + 1] - row[i]) * t; }
    const shown = success >= 1 ? '100%' : Math.floor(success * 100) + '%'; // never round 99.7% up to 100%
    return { rate: r, years: H, mix: m, mixLabel: SWR.mixes[m], success, exact, periods: SWR.periods[H],
      text: `Lasted ${H} years in ${shown} of US periods since 1871`, source: SWR.source, note: SWR.note };
  }
  function swrTable(rate, mix) { return SWR.horizons.map(h => swrSuccess(rate, h, mix)).filter(Boolean); }

  // The FIRE levels the page shows as badges, in the order you reach them on the path you're on (then smallest target first). o = { pot, annual (yearly costs), rate (share taken out a
  // year), monthly (saved each month), growth (a year above inflation), age (optional), coastAt (default 60) }.
  //   net    Safety net: 6 months of costs          year   One year free: a year of costs
  //   coast  Coast FIRE: enough that growth alone reaches your number by coastAt, with no more saving (only with an age under it)
  //   half   Halfway: half your number              fire   FIRE: your number (yearly costs / rate)
  //   fat    Fat FIRE: 1.5 times your number
  // Each level: { id, target (today; coast's rises as time passes), reached, months (from now, on the path you're on; 0 if reached,
  // Infinity if never; for coast, Infinity if not before coastAt) }. Same monthly order as potAfter: grow, then add the saving.
  function milestones(o) {
    const pot = Math.max(0, +o.pot || 0), C = +o.annual, rate = asRate(o.rate), S = Math.max(0, +o.monthly || 0), g = asRate(o.growth || 0);
    if (!(C > 0) || !(rate > 0)) return [];
    const N = C / rate, at = (+o.coastAt > 0 ? +o.coastAt : 60), age = +o.age;
    const when = T => { const y = yearsToNumber(pot, T, S, g, { maxYears: 200 }); return y.status === 'reached' ? 0 : y.status === 'invalid' ? Infinity : y.months; };
    const out = [
      { id: 'net', target: C / 2 }, { id: 'year', target: C }, { id: 'half', target: N / 2 }, { id: 'fire', target: N }, { id: 'fat', target: N * 1.5 },
    ].map(l => Object.assign(l, { months: when(l.target) }));
    if (age > 0 && age < at) {
      const left = (at - age) * 12, r = monthlyRate(g);
      // coast target k months from now: the number, discounted by the growth still to come before coastAt
      const tgt = k => N / Math.pow(1 + r, left - k);
      let months = Infinity;
      for (let k = 0, p = pot; k <= left; k++) { if (p >= tgt(k) - 1e-9) { months = k; break; } p = p * (1 + r) + S; }
      out.push({ id: 'coast', target: tgt(0), months });
    }
    out.forEach(l => { l.reached = l.months === 0; });
    // coast's target rises as time passes, so it can come before or after Halfway: order by when, not by today's target
    return out.sort((a, b) => (a.months === b.months ? 0 : a.months < b.months ? -1 : 1) || a.target - b.target);
  }


  // ---------- city unlocks: "You can now live in Bangkok" ----------
  // A short list of the world's best-known places to live, cheapest first by typical local prices (WhereNext city prices,
  // living like a local). The page prices each one for your household, lifestyle and own spending, as on the departures board.
  const MAJOR_HUBS = [['TH', 'Bangkok'], ['MY', 'Kuala Lumpur'], ['MX', 'Mexico City'], ['ZA', 'Cape Town'], ['KR', 'Seoul'],
    ['PT', 'Lisbon'], ['JP', 'Tokyo'], ['ES', 'Madrid'], ['IT', 'Rome'], ['DE', 'Berlin'], ['AE', 'Dubai'], ['FR', 'Paris'],
    ['SG', 'Singapore'], ['US', 'New York', 'Whole metro area, suburbs included (BEA price level): no city-only open data. Living in the city itself costs more, roughly a quarter more by Numbeo\'s user-reported prices (June 2026).'], ['GB', 'London']];
  // A city is unlocked when what your pot can pay you each year, for good, covers a year of living there:
  //   pot x rate >= yearly cost  <=>  pot >= yearly cost / rate (that city's "number").
  // An entry's optional third item is a caveat the page shows next to the city.
  // cities = [{ key, code, city, annual, note }]. o = { pot, rate, monthly, growth } (rate and growth as fractions or percentages).
  // Each result: { key, code, city, annual, need (the pot that unlocks it), coverage (share of the cost your pot pays now),
  // unlocked, toGo (pot still needed, 0 when unlocked), months (from now on the path you're on; 0 if unlocked, Infinity if never) }.
  // Sorted by need, so the next one to unlock is the first that isn't unlocked.
  function cityUnlocks(cities, o) {
    const pot = Math.max(0, +o.pot || 0), rate = asRate(o.rate), S = Math.max(0, +o.monthly || 0), g = asRate(o.growth || 0);
    if (!(rate > 0)) return [];
    return (cities || []).filter(c => c && c.annual > 0).map(c => {
      const need = c.annual / rate, unlocked = pot >= need;
      const y = unlocked ? null : yearsToNumber(pot, need, S, g, { maxYears: 200 });
      return { key: c.key, code: c.code, city: c.city, note: c.note || null, annual: c.annual, need, coverage: pot * rate / c.annual, unlocked,
        toGo: unlocked ? 0 : need - pot, months: unlocked ? 0 : y && y.status === 'on-track' ? y.months : Infinity };
    }).sort((a, b) => a.need - b.need);
  }
  // Which cities to celebrate. memo = { sig, seen: [keys] } is what this browser remembered last time (or null); sig names the
  // plan the costs came from (rate, household, lifestyle, spending). The first time, or after the plan changes, cities already
  // unlocked are remembered quietly: only a city your pot newly covers under the same plan is "fresh". A city is forgotten
  // only once your pot falls clearly below it (pays under 95% of the cost), so a wobble around the line is celebrated once,
  // while trying a bigger amount and going back doesn't use up the real moment.
  // Returns { fresh: [results], memo: the new memo to keep }.
  const FORGET_BELOW = 0.95;
  function cityNews(list, memo, sig) {
    list = list || [];
    const open = list.filter(c => c.unlocked).map(c => c.key);
    if (!memo || memo.sig !== sig || !Array.isArray(memo.seen)) return { fresh: [], memo: { sig, seen: open } };
    const cov = Object.fromEntries(list.map(c => [c.key, c.coverage]));
    const kept = memo.seen.filter(k => !(cov[k] < FORGET_BELOW)), seen = new Set(kept);
    const fresh = list.filter(c => c.unlocked && !seen.has(c.key));
    return { fresh, memo: { sig, seen: kept.concat(fresh.map(c => c.key)) } };
  }

  const api = { HOUSEHOLD, UK_TAX, asRate, monthlyRate, matches, giftFraction, cgt, afterTax, compute, multiplierFor, fxRate, toGbp, countries,
    BINS, bin, FIRE_DEFAULTS, FALLBACK_SPEND, fireOverrides, fireContext, fireInputs, fireNumber, fireNumbers, coastTarget, hubCosts, fireLevels,
    number, progress, potAfter, waitLabel, yearsToNumber, yearAt, retireToday, milestones, MAJOR_HUBS, cityUnlocks, cityNews, SWR, swrSuccess, swrTable };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Calc = api;
})(typeof window !== 'undefined' ? window : globalThis);
