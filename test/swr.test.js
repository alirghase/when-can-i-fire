// The "lasted in US history" figures for 100% shares (Calc.SWR) must match a fresh run over the bundled monthly returns
// (site/data/swr-returns.js, real total returns from Robert Shiller's data). Each period: start with a pot of 1, take out
// rate / 12 at the start of every month (fixed in real terms), then the month's real return; it fails if the pot runs out.
const test = require('node:test');
const assert = require('node:assert/strict');
const Calc = require('../site/calc.js');
global.window = {};
require('../site/data/swr-returns.js');
const r = window.FREEDOM_RETURNS.stock;

function success(rate, years) {
  const n = years * 12; let ok = 0, all = 0;
  for (let s = 0; s + n <= r.length; s++) {
    all++; let p = 1, failed = false;
    for (let i = 0; i < n; i++) { p -= rate / 12; if (p < 0) { failed = true; break; } p *= 1 + r[s + i]; }
    if (!failed) ok++;
  }
  return { share: ok / all, periods: all };
}

test('the 100% shares table matches the bundled US returns', () => {
  for (const H of Calc.SWR.horizons) Calc.SWR.rates.forEach((rate, i) => {
    const got = success(rate, H), want = Calc.SWR.success.shares[H][i];
    assert.equal(got.periods, Calc.SWR.periods[H]);
    assert.ok(Math.abs(got.share - want) <= 0.0015, `${rate * 100}% over ${H} years: table ${want}, data ${got.share.toFixed(4)}`);
  });
});
