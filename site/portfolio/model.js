// Your accounts across brokers: what each holds, whose it is, and the totals the FIRE answer uses.
// Pure functions, no page or network; loaded by the page (accounts.js) and by the tests (node --test).
// All amounts are in pounds (GBP): the page converts anything else at the European Central Bank rates it already uses.
(function (root) {
  'use strict';

  // Tax wrappers, with what each means for a FIRE plan in plain words. UK rules for 2026/27; check each new tax year.
  const WRAPPERS = {
    ISA: { label: 'Stocks & Shares ISA', note: 'Growth and income are free of UK tax.', taxFree: true },
    LISA: { label: 'Lifetime ISA', note: 'Tax-free, but taking money out before 60 (other than for a first home) costs a 25% charge.', taxFree: true },
    SIPP: { label: 'Pension (SIPP or workplace)', note: 'You can’t take it until 55, rising to 57 from 6 April 2028. 25% can usually come out tax-free; the rest is taxed as income.', pension: true },
    GIA: { label: 'General account (not an ISA)', note: 'Gains above the £3,000 yearly allowance are taxed when you sell (18% or 24%); dividends above £500 a year are taxed.' },
    Cash: { label: 'Cash savings', note: 'Interest above your personal savings allowance is taxed, unless it is in a Cash ISA.' },
    Crypto: { label: 'Crypto', note: 'Gains are taxed like shares when you sell, swap or spend.' },
    Other: { label: 'Other', note: '' },
  };
  const OWNERS = { me: 'Mine', partner: 'Partner’s', joint: 'Joint' };
  const BROKERS = ['Trading 212', 'Freetrade', 'Hargreaves Lansdown', 'Vanguard', 'AJ Bell', 'Interactive Brokers', 'eToro', 'InvestEngine',
    'Fidelity', 'interactive investor', 'Moneybox', 'Nutmeg', 'Wealthify', 'Workplace pension', 'Bank', 'Coinbase', 'Kraken', 'Other'];

  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  const str = (v, max) => String(v == null ? '' : v).slice(0, max || 80);

  // Anything read from storage or a backup file is checked before use: known wrapper and owner, numbers that are
  // numbers, short strings. Unknown fields are dropped.
  function cleanAccount(a) {
    a = a || {};
    const holdings = Array.isArray(a.holdings) ? a.holdings.slice(0, 2000).map(h => ({
      name: str(h && h.name, 120), ticker: str(h && h.ticker, 20), quantity: num(h && h.quantity), value: num(h && h.value) || 0, cost: num(h && h.cost),
    })) : [];
    return {
      id: str(a.id, 40) || Math.random().toString(36).slice(2, 10),
      name: str(a.name, 60) || 'Account',
      broker: str(a.broker, 40),
      wrapper: WRAPPERS[a.wrapper] ? a.wrapper : 'Other',
      owner: OWNERS[a.owner] ? a.owner : 'me',
      // how the value is known: 'typed' (one figure you typed), 'file' (holdings read from a broker's file) or
      // 'api' (holdings read from the broker with your key, as of `updated`)
      source: ['file', 'api'].includes(a.source) ? a.source : 'typed',
      value: num(a.value) || 0,
      holdings,
      cash: num(a.cash) || 0,
      updated: str(a.updated, 30),
    };
  }

  // An account's value: the holdings plus cash when it came from a file, otherwise the figure you typed.
  function accountValue(a) {
    if (a.source !== 'typed') return a.holdings.reduce((t, h) => t + (h.value || 0), 0) + (a.cash || 0);
    return a.value || 0;
  }
  // Gain on paper: value minus what the holdings cost, only when every holding has a cost (otherwise unknown, null).
  function accountGain(a) {
    if (a.source === 'typed' || !a.holdings.length || a.holdings.some(h => h.cost == null)) return null;
    return a.holdings.reduce((t, h) => t + h.value - h.cost, 0);
  }

  // Whose money counts. 'me': yours plus half of joint accounts; 'partner': theirs plus half of joint; 'both': all.
  // Half of a joint account is the usual split for a couple who own it equally; it's a simplification.
  function share(owner, whose) {
    if (whose === 'both') return 1;
    if (owner === 'joint') return 0.5;
    return owner === whose ? 1 : 0;
  }

  // Totals for the FIRE answer. includePensions=false leaves pensions out (money you can't reach before 57 can't
  // pay for an early retirement on its own); they are still shown, as `pensions`.
  function summarise(accounts, opts) {
    const o = Object.assign({ whose: 'me', includePensions: true }, opts || {});
    const rows = accounts.map(a => {
      const f = share(a.owner, o.whose), v = accountValue(a) * f, g = accountGain(a);
      return { id: a.id, name: a.name, broker: a.broker, wrapper: a.wrapper, owner: a.owner, part: f, value: v, gain: g == null ? null : g * f,
        pension: !!WRAPPERS[a.wrapper].pension };
    }).filter(r => r.part > 0);
    const pensions = rows.filter(r => r.pension).reduce((t, r) => t + r.value, 0);
    const all = rows.reduce((t, r) => t + r.value, 0);
    const byWrapper = {};
    rows.forEach(r => { byWrapper[r.wrapper] = (byWrapper[r.wrapper] || 0) + r.value; });
    // gains in general accounts (and crypto) are the ones that can owe capital gains tax if sold
    const taxableGain = rows.filter(r => (r.wrapper === 'GIA' || r.wrapper === 'Crypto') && r.gain != null).reduce((t, r) => t + r.gain, 0);
    return { rows, total: o.includePensions ? all : all - pensions, all, pensions, byWrapper, taxableGain, whose: o.whose };
  }

  const api = { WRAPPERS, OWNERS, BROKERS, cleanAccount, accountValue, accountGain, share, summarise };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PortfolioModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
