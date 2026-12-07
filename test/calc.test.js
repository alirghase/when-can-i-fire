// Checks for the sums in site/calc.js. Run with: node --test
// Each test compares the shortcut formula with a slow, obvious version of the same sum, or with a figure worked out by hand.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../site/calc.js');

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} is not close to ${b}`);

// month by month: grow the pot, then add this month's saving (the order calc.js documents)
function slowPot(pot, monthly, realReturn, months) {
  const r = Math.pow(1 + realReturn, 1 / 12) - 1;
  for (let i = 0; i < months; i++) pot = pot * (1 + r) + monthly;
  return pot;
}
function slowMonths(pot, target, monthly, realReturn) {
  for (let k = 0; k <= 1200 * 12; k++) if (slowPot(pot, monthly, realReturn, k) >= target) return k;
  return Infinity;
}

test('monthly rate compounds to exactly the yearly rate', () => {
  for (const R of [0, 0.02, 0.04, 0.07, -0.03]) close(Math.pow(1 + Calc.monthlyRate(R), 12) - 1, R, 1e-12);
});

test('potAfter matches a month-by-month loop', () => {
  for (const [P, S, R, k] of [[50000, 500, 0.04, 120], [0, 1200, 0.03, 300], [85000, 0, 0.05, 37], [1000, 250, 0, 60]]) {
    close(Calc.potAfter(P, S, R, k), slowPot(P, S, R, k));
  }
  // a rate typed as a percentage means the same
  close(Calc.potAfter(10000, 100, 4, 24), Calc.potAfter(10000, 100, 0.04, 24));
});

test('yearsToNumber gives the first month a month-by-month loop reaches the target', () => {
  const cases = [[85000, 663033, 1200, 0.04], [50000, 750000, 500, 0.04], [0, 300000, 1000, 0.03], [10000, 20000, 0, 0.05],
    [200000, 210300, 100, 0.02], [0, 120000, 1000, 0]];
  for (const [P, T, S, R] of cases) {
    const yt = Calc.yearsToNumber(P, T, S, R), want = slowMonths(P, T, S, R);
    assert.equal(yt.months, want, `pot ${P}, target ${T}, saving ${S}, growth ${R}`);
    assert.equal(yt.status, 'on-track');
  }
  assert.equal(Calc.yearsToNumber(700000, 663033, 0, 0.04).status, 'reached');
  assert.equal(Calc.yearsToNumber(1000, 663033, 0, 0).status, 'never');
});

test('yearAt counts calendar months, not whole years from now', () => {
  const jan = new Date(2026, 0, 15), dec = new Date(2026, 11, 7);
  assert.equal(Calc.yearAt(0, jan), 2026);
  assert.equal(Calc.yearAt(11, jan), 2026);   // December 2026
  assert.equal(Calc.yearAt(12, jan), 2027);   // January 2027
  assert.equal(Calc.yearAt(13, jan), 2027);   // February 2027 (the old sum said 2028)
  assert.equal(Calc.yearAt(1, dec), 2027);    // January 2027
  assert.equal(Calc.yearAt(12, dec), 2027);   // December 2027
  assert.equal(Calc.yearAt(13, dec), 2028);
  assert.equal(Calc.yearAt(Infinity, dec), null);
  assert.equal(Calc.yearAt(-1, dec), null);
});

test('FIRE number is yearly spending divided by the withdrawal rate', () => {
  assert.equal(Calc.number({ spend: 30000, rate: 0.04 }), 750000);
  assert.equal(Calc.number({ spend: 30000, rate: 4 }), 750000);
  assert.equal(Calc.number({ monthly: 2500, rate: 3.5 }), 2500 * 12 / 0.035);
  assert.equal(Calc.number({ spend: 30000, rate: 0 }), null);
});

test('coast target grows into the FIRE number by the coast age with no more saving', () => {
  const f = Calc.fireInputs({ fire: { annual_spend: 30000, current_age: 35, coast_age: 60, real_return: 0.04 } });
  const coast = Calc.coastTarget(f, 35);
  close(coast * Math.pow(1.04, 25), 750000);
  close(Calc.potAfter(coast, 0, 0.04, 25 * 12), 750000);
});

test('UK CGT 2026/27: £3,000 allowance, 18% inside the basic band, 24% above', () => {
  assert.equal(Calc.cgt(3000), 0);
  close(Calc.cgt(13000), 10000 * 0.24); // default: basic band already used
  close(Calc.cgt(13000, { taxable_income: 30000 }), 7700 * 0.18 + 2300 * 0.24);
  close(Calc.cgt(13000, { taxable_income: 0 }), 10000 * 0.18);
});

test('historical withdrawal success comes straight from the table and never rounds up to 100%', () => {
  const s = Calc.swrSuccess(0.04, 40);
  assert.equal(s.success, 0.947);
  assert.match(Calc.swrSuccess(0.035, 30).text, /99%/);
  assert.equal(Calc.swrSuccess(0.06, 30), null);
});

test('milestones: targets, order and when each is reached match a month-by-month loop', () => {
  const o = { pot: 20000, annual: 20000, rate: 0.04, monthly: 1000, growth: 0.04 };
  const L = Calc.milestones(o), by = Object.fromEntries(L.map(l => [l.id, l]));
  close(by.net.target, 10000); close(by.year.target, 20000); close(by.half.target, 250000); close(by.fire.target, 500000); close(by.fat.target, 750000);
  assert.equal(by.coast, undefined, 'no coast level without an age');
  assert.deepEqual(L.map(l => l.id), ['net', 'year', 'half', 'fire', 'fat']);
  assert.ok(by.net.reached && by.year.reached && !by.half.reached);
  for (const id of ['half', 'fire', 'fat']) assert.equal(by[id].months, slowMonths(20000, by[id].target, 1000, 0.04));
  assert.deepEqual(Calc.milestones({ pot: 1, annual: 0, rate: 0.04 }), []);
});

test('milestones: coast FIRE is reached when growth alone would finish the job by 60', () => {
  const N = 600000, age = 30, g = 0.05;
  const L = Calc.milestones({ pot: 50000, annual: N * 0.04, rate: 0.04, monthly: 800, growth: g, age });
  const c = L.find(l => l.id === 'coast');
  close(c.target, N / Math.pow(1 + g, 60 - age), 1e-9);
  // slow check: the first month after which, with no more saving, growth alone reaches N by age 60
  const slowCoast = () => { for (let k = 0; k <= 360; k++) { const p = slowPot(50000, 800, g, k); if (slowPot(p, 0, g, 360 - k) >= N - 1e-6) return k; } return Infinity; };
  assert.equal(c.months, slowCoast());
  assert.equal(Calc.milestones({ pot: 0, annual: 20000, rate: 0.04, monthly: 0, growth: 0.04, age: 59 }).find(l => l.id === 'coast').months, Infinity);
  assert.equal(Calc.milestones({ pot: 1e6, annual: 20000, rate: 0.04, growth: 0.04, age: 65 }).some(l => l.id === 'coast'), false);
  assert.ok(Calc.milestones({ pot: 1e6, annual: 20000, rate: 0.04, growth: 0.04, age: 40 }).every(l => l.reached));
});

test('milestones: listed in the order you reach them, so coast can come after Halfway', () => {
  const L = Calc.milestones({ pot: 60000, annual: 26520, rate: 0.04, monthly: 800, growth: 0.04, age: 32 });
  for (let i = 1; i < L.length; i++) assert.ok(L[i - 1].months <= L[i].months, `${L[i - 1].id} before ${L[i].id}`);
  assert.ok(L.findIndex(l => l.id === 'coast') > L.findIndex(l => l.id === 'half'));
  // reached levels all come first
  const R = Calc.milestones({ pot: 300000, annual: 20000, rate: 0.04, monthly: 0, growth: 0.04, age: 30 });
  assert.deepEqual(R.map(l => l.reached), R.map((l, i) => i < R.filter(x => x.reached).length));
});
