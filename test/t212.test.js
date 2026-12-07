// Checks for site/t212/calc.js, the sums behind the "Your Trading 212" page. Run with: node --test
// Each figure is worked out by hand in the comment beside it. The fixtures in test/fixtures/t212 are made-up accounts
// in Trading 212's own answer format (no real data).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../site/t212/calc.js');

const close = (a, b, tol = 0.005) => assert.ok(Math.abs(a - b) <= tol, `${a} is not close to ${b}`);
const fx = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 't212', n), 'utf8'));

// a filled order in Trading 212's format. qty signed (+ buy, - sell); price in the share's currency; net in GBP
function fill(date, ticker, qty, price, net, opts = {}) {
  const { fxRate = 1, cur = 'GBP', taxes = [], type = 'TRADE', isin = 'GB' + ticker } = opts;
  fill.n = (fill.n || 0) + 1;
  return {
    order: { id: fill.n, createdAt: date + 'T10:00:00Z', side: qty < 0 ? 'SELL' : 'BUY', status: 'FILLED', ticker, instrument: { ticker, isin, name: ticker, currency: cur } },
    fill: { id: fill.n, filledAt: date + 'T10:00:00Z', quantity: qty, price, type, walletImpact: { currency: 'GBP', fxRate, netValue: net, taxes } },
  };
}
const cashTx = (date, type, amount, reference) => ({ dateTime: date + 'T12:00:00Z', type, amount, currency: 'GBP', reference: reference || `${type}-${date}-${amount}` });

test('UK dates and tax years: 6 April starts a new year, in UK time', () => {
  assert.equal(C.taxYearOf('2026-04-05'), 2025);
  assert.equal(C.taxYearOf('2026-04-06'), 2026);
  assert.equal(C.taxYearLabel(2025), '2025/26');
  // 23:30 UTC on 5 April 2026 is 00:30 on 6 April in London (summer time)
  assert.equal(C.ukDate('2026-04-05T23:30:00Z'), '2026-04-06');
  assert.equal(C.ukDate('2026-01-05T23:30:00Z'), '2026-01-05'); // winter: London = UTC
});

test('fills: price in another currency, FX fee, pence, splits and orders that never filled', () => {
  const t = C.trades([...fx('orders_isa_p1.json').items, ...fx('orders_isa_p2.json').items], 'ISA');
  assert.equal(t.length, 4); // the cancelled order has no fill
  const apple = t.find(x => x.ticker === 'AAPL_US_EQ' && x.kind === 'trade');
  // money moved is always Trading 212's netValue (this made-up file's fxRate doesn't follow the real convention below)
  assert.equal(apple.net, 320);
  assert.equal(apple.feeTotal, 0.48);
  assert.equal(t.find(x => x.actionType === 'STOCK_SPLIT').kind, 'action');
  const sell = t.find(x => x.side === 'SELL');
  assert.equal(sell.qty, 1);

  // real Trading 212 convention: fxRate = USD per GBP. 10 shares at $133 with fxRate 1.33 = £1,000 gross, + £1.50 fee
  const [u] = C.trades([fill('2025-05-01', 'MSFT', 10, 133, 1001.5, { fxRate: 1.33, cur: 'USD', taxes: [{ name: 'CURRENCY_CONVERSION_FEE', quantity: -1.5 }] })]);
  close(u.gross, 1000);
  close(u.net, 1001.5);
  // pence: 100 shares at 250p, fxRate 100 = £250
  const [p] = C.trades([fill('2025-05-01', 'VOD', 100, 250, 251.25, { fxRate: 100, cur: 'GBX', taxes: [{ name: 'STAMP_DUTY_RESERVE_TAX', quantity: -1.25 }] })]);
  close(p.gross, 250);
});

test('Section 104: pool, same-day rule and the 30-day (bed and breakfast) rule', () => {
  const t = C.trades([
    fill('2023-05-10', 'ABC', 100, 10, 1000),  // pool 100 for £1,000
    fill('2023-06-01', 'ABC', 100, 15, 1500),  // pool 200 for £2,500 (£12.50 each)
    fill('2023-07-01', 'ABC', -50, 18, 900),   // from the pool: cost 50 * 12.50 = £625, gain £275
    fill('2023-08-01', 'ABC', -50, 20, 1000),  // same day as the buy below: 20 matched at £19 = £380, 30 from the pool at £12.50 = £375
    fill('2023-08-01', 'ABC', 20, 19, 380),    //   -> cost £755, gain £245. Pool now 120 for £1,500
    fill('2023-09-01', 'ABC', -40, 10, 400),   // bought back within 30 days (below): cost £420, loss £20. Pool untouched
    fill('2023-09-15', 'ABC', 40, 10.5, 420),
    fill('2023-11-01', 'ABC', -10, 15, 150),   // the buy 30 days later (1 Dec) is matched: cost £110, gain £40
    fill('2023-12-01', 'ABC', 10, 11, 110),
    fill('2023-12-02', 'ABC', 5, 11, 55),      // 31 days later than 1 Nov: goes to the pool (125 for £1,555)
  ]);
  const { disposals, pools, problems } = C.section104(t);
  assert.equal(problems.length, 0);
  assert.deepEqual(disposals.map(d => C.r2(d.gain)), [275, 245, -20, 40]);
  assert.deepEqual(disposals.map(d => C.r2(d.cost)), [625, 755, 420, 110]);
  assert.deepEqual(disposals[1].rules, ['same day', 'pool']);
  assert.deepEqual(disposals[2].rules, ['30-day']);
  const pool = pools['GBABC'];
  close(pool.qty, 125);
  close(pool.cost, 1555);
});

test('Section 104: a split changes the number of shares, not the cost; selling more than the history shows is flagged', () => {
  const t = C.trades([
    fill('2024-01-10', 'XYZ', 10, 100, 1000),
    fill('2024-02-01', 'XYZ', 30, 0, 0, { type: 'STOCK_SPLIT' }), // 4-for-1: 40 shares, still £1,000
    fill('2024-03-01', 'XYZ', -20, 30, 600),                      // cost 20/40 * 1000 = £500, gain £100
    fill('2024-03-02', 'XYZ', -30, 30, 900),                      // only 20 left
  ]);
  const r = C.section104(t);
  close(r.disposals[0].gain, 100);
  assert.equal(r.problems.length, 1);
  close(r.problems[0].missing, 10);
});

test('CGT by tax year: allowance, losses carried forward, old and new rates', () => {
  const ds = [
    { date: '2023-06-01', taxYear: 2023, proceeds: 5000, gain: -2000 },  // 2023/24: net loss £2,000, carried forward
    { date: '2024-06-01', taxYear: 2024, proceeds: 9000, gain: 4000 },   // 2024/25, before 30 Oct 2024
    { date: '2024-11-01', taxYear: 2024, proceeds: 9000, gain: 3000 },   // after: new rates
  ];
  const y = C.cgtYears(ds, '2025-01-15');
  const y24 = y.find(r => r.year === 2024), y23 = y.find(r => r.year === 2023);
  close(y23.net, -2000);
  close(y23.lossesCarried, 2000);
  // 2024/25: net £7,000; allowance £3,000; losses bring it down by £2,000 -> taxable £2,000, all from the newer gain
  close(y24.net, 7000);
  close(y24.lossUsed, 2000);
  close(y24.taxable, 2000);
  close(y24.taxBasic, 2000 * 0.18);
  close(y24.taxHigher, 2000 * 0.24);
  close(y24.lossesCarried, 0);
  // losses never bring gains below the allowance: net £3,500 with £2,000 losses uses only £500
  const z = C.cgtYears([{ date: '2023-06-01', taxYear: 2023, proceeds: 1, gain: -2000 }, { date: '2025-06-01', taxYear: 2025, proceeds: 1, gain: 3500 }], '2025-07-01');
  const z25 = z.find(r => r.year === 2025);
  close(z25.lossUsed, 500);
  close(z25.taxable, 0);
  close(z25.lossesCarried, 1500);
  assert.equal(C.aeaFor(2022), 12300);
  assert.equal(C.aeaFor(2023), 6000);
  assert.equal(C.aeaFor(2026), 3000);
});

test('yearly return (XIRR) matches hand-worked cases', () => {
  // £1,000 in exactly a year ago, worth £1,100 now: 10% a year
  close(C.xirr([{ date: '2025-01-01', amount: 1000 }], 1100, '2026-01-01'), 0.10, 1e-6);
  // £1,000 two years ago and £1,000 a year ago at 5% a year: 1000*1.05^2 + 1000*1.05 = 2152.50
  close(C.xirr([{ date: '2024-01-01', amount: 1000 }, { date: '2025-01-01', amount: 1000 }], 2152.5, '2026-01-01'), 0.05, 2e-4);
  // a withdrawal: £1,000 in, £500 out a year later, the rest grew at 0%: worth £500
  close(C.xirr([{ date: '2024-01-01', amount: 1000 }, { date: '2025-01-01', amount: -500 }], 500, '2026-01-01'), 0, 1e-6);
  assert.equal(C.xirr([{ date: '2026-01-01', amount: 1000 }], 1100, '2026-01-10'), null); // too short to annualise
});

test('time-weighted return chains each period and ignores deposits', () => {
  // 100 -> 110 (+10%), then £100 is added and it ends at 231 (210 * 1.10): +10% again -> 21% overall
  const r = C.twr([{ date: '2025-01-01', value: 100 }, { date: '2025-06-01', value: 110 }, { date: '2026-01-01', value: 231 }],
    [{ date: '2025-06-02', amount: 100 }]);
  close(r.total, 0.21, 0.002); // the deposit is counted from the day it arrived (Modified Dietz)
});

test('ISA allowance: flexible withdrawals, transfers from another ISA and from your Invest account', () => {
  const isa = C.cash([
    cashTx('2025-04-05', 'DEPOSIT', 5000),          // last tax year (2024/25)
    cashTx('2025-04-10', 'TRANSFER', 13800, 'x1'),  // from another ISA provider: no allowance used
    cashTx('2025-05-01', 'DEPOSIT', 15000),
    cashTx('2025-06-01', 'WITHDRAW', -3000),        // flexible: can be put back
    cashTx('2025-07-01', 'DEPOSIT', 2000),
    cashTx('2025-08-01', 'TRANSFER', 500, 'in-a'),  // from the Invest account (same moment, own reference): uses allowance
    cashTx('2025-08-02', 'INTEREST_ON_FREE_CASH', 12),
  ], 'ISA');
  const inv = C.cash([cashTx('2025-08-01', 'TRANSFER', -500, 'in-b')], 'Invest');
  const r = C.isaAllowance(isa, [...isa, ...inv], '2026-01-10');
  // 15,000 - 3,000 + 2,000 + 500 = 14,500 used; 5,500 left
  close(r.current.used, 14500);
  close(r.current.left, 5500);
  close(r.current.transfersIn, 13800);
  close(r.years.find(y => y.year === 2024).used, 5000);
  assert.equal(r.ends, '2026-04-05');
  assert.equal(r.daysLeft, 86); // 10 Jan to 5 Apr 2026 inclusive
});

test('flows: transfers between your own accounts cancel out when they are looked at together', () => {
  const all = [...C.cash([cashTx('2025-01-01', 'DEPOSIT', 1000), cashTx('2025-02-01', 'TRANSFER', -200, 'r1')], 'Invest'),
    ...C.cash([cashTx('2025-02-01', 'TRANSFER', 200, 'r2')], 'ISA')];
  assert.equal(C.flows(all, true).length, 1);
  assert.equal(C.flows(all, false).length, 3);
});

test('dividends: last 12 months and a forecast from what each share paid', () => {
  const d = C.dividends([
    { amount: 50, ticker: 'ABC', instrument: { isin: 'GBABC', name: 'ABC' }, paidOn: '2025-03-01T00:00:00Z', quantity: 100, reference: 'a' },
    { amount: 60, ticker: 'ABC', instrument: { isin: 'GBABC', name: 'ABC' }, paidOn: '2025-09-01T00:00:00Z', quantity: 120, reference: 'b' },
    { amount: 30, ticker: 'ABC', instrument: { isin: 'GBABC', name: 'ABC' }, paidOn: '2024-09-01T00:00:00Z', quantity: 100, reference: 'c' }, // over a year ago
  ], 'Invest');
  const pos = [{ account: 'Invest', ticker: 'ABC', isin: 'GBABC', qty: 150, value: 3000 }];
  const s = C.dividendStats(d, pos, '2026-01-01');
  close(s.last12, 110);
  // 0.50 + 0.50 per share in the last 12 months, on the 150 shares held now
  close(s.forecast, 150);
  close(s.total, 140);
  // the same with 30 of the shares held for someone else: you hold 120 now; you got 70/100 and 90/120 of each payment
  const mine = C.mineFn([{ account: 'Invest', ticker: 'ABC', shares: 30 }], 'me');
  const m = C.dividendStats(d, pos, '2026-01-01', mine);
  close(m.forecast, 120);
  close(m.last12, 50 * 0.7 + 60 * 0.75);
});

test('fees: FX fee as a share of foreign trades', () => {
  const t = C.trades([
    fill('2025-05-01', 'MSFT', 10, 133, 1001.5, { fxRate: 1.33, cur: 'USD', taxes: [{ name: 'CURRENCY_CONVERSION_FEE', quantity: -1.5 }] }),
    fill('2025-05-02', 'VOD', 100, 250, 251.25, { fxRate: 100, cur: 'GBX', taxes: [{ name: 'STAMP_DUTY_RESERVE_TAX', quantity: -1.25 }] }),
  ]);
  const f = C.feeStats(t, [], 'GBP');
  close(f.total, 2.75);
  close(f.fxShare, 0.0015, 1e-9); // 1.50 on 1,000
  close(f.fxVolume, 1000);
});

test('benchmark: the same deposits into a fund that doubles', () => {
  const prices = [{ date: '2025-01-02', close: 10 }, { date: '2025-06-02', close: 15 }, { date: '2026-01-02', close: 20 }];
  // £1,000 on 1 Jan (a holiday: bought at the next close, 10) and £1,500 on 2 Jun (at 15) -> 200 units -> £4,000
  const b = C.benchmark([{ date: '2025-01-01', amount: 1000 }, { date: '2025-06-02', amount: 1500 }], prices, '2026-01-05');
  close(b.value, 4000); // 1 Jan is a holiday: bought at the next close
  const old = C.benchmark([{ date: '2024-06-01', amount: 1000 }], prices, '2026-01-05');
  assert.equal(old.missing, true); // months before the fund's first price: says so instead of guessing
  const b2 = C.benchmark([{ date: '2025-01-02', amount: 1000 }, { date: '2025-06-02', amount: 1500 }], prices, '2026-01-05');
  close(b2.value, 4000);
});

test('the whole page from Trading 212 answers (made-up account)', () => {
  const accounts = [{
    name: 'ISA', currency: 'GBP',
    summary: { cash: { availableToTrade: 100, reservedForOrders: 0, inPies: 0 }, investments: { currentValue: 776 }, currency: 'GBP' },
    positions: fx('positions_isa.json'), orders: [...fx('orders_isa_p1.json').items, ...fx('orders_isa_p2.json').items],
    dividends: fx('dividends_isa.json'), transactions: fx('transactions_isa.json'),
  }];
  const r = C.analyse(accounts, { today: '2024-06-01', who: 'both' });
  close(r.money.net, 1500);
  close(r.money.value, 876);
  close(r.money.interest, 1.5);
  close(r.dividends.total, 3);
  assert.equal(r.isa.current.label, '2024/25');
  close(r.isa.years.find(y => y.year === 2023).used, 1500);
  close(r.allocation.total, 876);
  assert.equal(r.cgt, undefined); // an ISA only: no capital gains tax
});
