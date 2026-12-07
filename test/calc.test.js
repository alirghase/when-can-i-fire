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
