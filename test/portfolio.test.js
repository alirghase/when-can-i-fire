// Checks for the multi-broker accounts: reading broker files (site/portfolio/csv.js), the totals (model.js) and the
// passphrase lock for backups (vault.js). Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const CSV = require('../site/portfolio/csv.js');
const M = require('../site/portfolio/model.js');
const V = require('../site/portfolio/vault.js');

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('amounts as UK brokers write them', () => {
  assert.equal(CSV.parseAmount('£1,234.56'), 1234.56);
  assert.equal(CSV.parseAmount(' 1234 '), 1234);
  assert.equal(CSV.parseAmount('(12.30)'), -12.3);
  assert.equal(CSV.parseAmount('-£12.30'), -12.3);
  assert.equal(CSV.parseAmount('+5'), 5);
  assert.equal(CSV.parseAmount('GBP 10.00'), 10);
  assert.equal(CSV.parseAmount('.5'), 0.5);
  assert.equal(CSV.parseAmount('12.5%'), null);
  assert.equal(CSV.parseAmount('n/a'), null);
  assert.equal(CSV.parseAmount(''), null);
  assert.equal(CSV.parseAmount('abc'), null);
  assert.equal(CSV.parseAmount('1.2.3'), null);
});

test('CSV: quotes, commas inside quotes, line breaks, BOM, CRLF and semicolons', () => {
  assert.deepEqual(CSV.parseCSV('﻿a,b\r\n"x, y","say ""hi"""\r\n'), [['a', 'b'], ['x, y', 'say "hi"']]);
  assert.deepEqual(CSV.parseCSV('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(CSV.parseCSV('a\tb\n1\t2\n\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(CSV.parseCSV('a,b\n"line\nbreak",2'), [['a', 'b'], ['line\nbreak', '2']]);
});

test('a simple holdings file: value column used as it is, totals skipped', () => {
  const r = CSV.readHoldings('Name,Ticker,Quantity,Value,Cost\nGlobal fund,VWRP,10,"£1,050.00",900\nApple,AAPL,2,300,350\nTotal,,,1350,1250\n');
  assert.equal(r.holdings.length, 2);
  close(r.total, 1350);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.holdings[0], { name: 'Global fund', ticker: 'VWRP', quantity: 10, value: 1050, cost: 900 });
  assert.deepEqual(r.warnings, []);
});

test('a title above the header, and price in pence (Hargreaves Lansdown style) worked out when there is no value column', () => {
  const r = CSV.readHoldings('Account summary\nClient 123\n\nStock,Units held,Price (pence),Cost (£)\nLegal & General Global,"1,000",250.5,"2,000.00"\n');
  assert.equal(r.mapping.pence, true);
  assert.equal(r.holdings.length, 1);
  close(r.holdings[0].value, 2505); // 1,000 units x 250.5p = £2,505
  assert.equal(r.holdings[0].cost, 2000);
});

test('a price in pounds is not divided by 100', () => {
  const r = CSV.readHoldings('Symbol,Shares,Price\nVUSA,4,80.25\n');
  assert.equal(r.mapping.pence, false);
  close(r.total, 321);
});

test('the value column wins over quantity x price, and a mapping you pick overrides the guess', () => {
  const t = 'Name,Qty,Price,Value,Other\nA,2,10,25,99\n';
  close(CSV.readHoldings(t).total, 25);
  close(CSV.readHoldings(t, { value: 4 }).total, 99);
});

test('a file with no usable columns explains what is missing', () => {
  const r = CSV.readHoldings('Date,Amount\n2026-01-01,5\n');
  assert.equal(r.holdings.length, 0);
  assert.ok(r.warnings.length >= 1);
  assert.equal(CSV.readHoldings('').warnings[0], 'The file is empty.');
});

test('the template reads back as its own example', () => {
  const r = CSV.readHoldings(CSV.TEMPLATE);
  assert.equal(r.holdings.length, 2);
  close(r.total, 26200);
});

test('accounts are cleaned: unknown wrapper and owner fall back, bad numbers become 0', () => {
  const a = M.cleanAccount({ wrapper: 'Nope', owner: 'cat', value: 'lots', holdings: [{ name: 'x', value: NaN }], evil: '<script>' });
  assert.equal(a.wrapper, 'Other');
  assert.equal(a.owner, 'me');
  assert.equal(a.value, 0);
  assert.equal(a.holdings[0].value, 0);
  assert.equal('evil' in a, false);
});

test('account value: typed figure, or holdings plus cash from a file; gain only when every cost is known', () => {
  const typed = M.cleanAccount({ source: 'typed', value: 5000 });
  const file = M.cleanAccount({ source: 'file', cash: 100, holdings: [{ value: 1000, cost: 800 }, { value: 500, cost: 600 }] });
  const part = M.cleanAccount({ source: 'file', holdings: [{ value: 1000, cost: 800 }, { value: 500 }] });
  assert.equal(M.accountValue(typed), 5000);
  assert.equal(M.accountValue(file), 1600);
  assert.equal(M.accountGain(file), 100);
  assert.equal(M.accountGain(part), null);
  assert.equal(M.accountGain(typed), null);
});

test('whose money counts: joint accounts are split half and half; both counts everything once', () => {
  const accts = [
    M.cleanAccount({ id: 'a', owner: 'me', wrapper: 'ISA', value: 10000 }),
    M.cleanAccount({ id: 'b', owner: 'partner', wrapper: 'ISA', value: 6000 }),
    M.cleanAccount({ id: 'c', owner: 'joint', wrapper: 'GIA', value: 4000 }),
  ];
  assert.equal(M.summarise(accts, { whose: 'me' }).total, 12000);
  assert.equal(M.summarise(accts, { whose: 'partner' }).total, 8000);
  assert.equal(M.summarise(accts, { whose: 'both' }).total, 20000);
  // me + partner = both: nothing counted twice or lost
  assert.equal(M.summarise(accts, { whose: 'me' }).total + M.summarise(accts, { whose: 'partner' }).total, M.summarise(accts, { whose: 'both' }).total);
});

test('pensions can be left out of the FIRE pot but are still reported', () => {
  const accts = [M.cleanAccount({ wrapper: 'ISA', value: 10000 }), M.cleanAccount({ wrapper: 'SIPP', value: 30000 })];
  const s = M.summarise(accts, { includePensions: false });
  assert.equal(s.total, 10000);
  assert.equal(s.pensions, 30000);
  assert.equal(s.all, 40000);
  assert.equal(M.summarise(accts).total, 40000);
  assert.deepEqual(s.byWrapper, { ISA: 10000, SIPP: 30000 });
});

test('taxable gain counts general accounts and crypto, not ISAs', () => {
  const accts = [
    M.cleanAccount({ wrapper: 'ISA', source: 'file', holdings: [{ value: 2000, cost: 1000 }] }),
    M.cleanAccount({ wrapper: 'GIA', source: 'file', holdings: [{ value: 5000, cost: 3000 }] }),
    M.cleanAccount({ wrapper: 'Crypto', owner: 'joint', source: 'file', holdings: [{ value: 1000, cost: 400 }] }),
  ];
  assert.equal(M.summarise(accts, { whose: 'me' }).taxableGain, 2000 + 300);
});

test('backup lock: opens with the right passphrase only, and any change to the file is caught', async () => {
  const data = { accounts: [{ name: 'ISA', value: 123.45 }] };
  const box = await V.lock(data, 'correct horse', 100000);
  assert.equal(box.iter, 100000);
  assert.ok(!JSON.stringify(box).includes('123.45'), 'the figures are not readable in the file');
  assert.deepEqual(await V.unlock(box, 'correct horse'), data);
  await assert.rejects(V.unlock(box, 'wrong'), /Wrong passphrase/);
  const bytes = Buffer.from(box.data, 'base64'); bytes[0] ^= 1;
  await assert.rejects(V.unlock(Object.assign({}, box, { data: bytes.toString('base64') }), 'correct horse'), /Wrong passphrase/);
  await assert.rejects(V.unlock({ app: 'other' }, 'x'), /isn’t a When can I FIRE/);
  await assert.rejects(V.lock(data, ''), /passphrase/);
});

test('two locks of the same data differ (fresh salt and nonce each time)', async () => {
  const a = await V.lock({ x: 1 }, 'p', 100000), b = await V.lock({ x: 1 }, 'p', 100000);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.data, b.data);
});

test('an account read with a broker key adds up like one read from a file', () => {
  const a = M.cleanAccount({ source: 'api', cash: 50, holdings: [{ value: 950, cost: 900 }] });
  assert.equal(a.source, 'api');
  assert.equal(M.accountValue(a), 1000);
  assert.equal(M.accountGain(a), 50);
});
