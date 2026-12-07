// Reading a holdings file (CSV) that a broker lets you download, for brokers with no API (Freetrade, Hargreaves Lansdown,
// Vanguard UK, AJ Bell and others). Runs in the browser only: the file is read on your device and never uploaded.
//
// Every broker names its columns differently, so this looks for familiar column names (below) and lets you correct the
// guess on screen. One row per holding: a name or ticker, and either its value, or a quantity and a price.
// Pure functions, no page or network: the same file is loaded by the page and by the tests (node --test).
(function (root) {
  'use strict';

  // Split CSV text into rows of cells. Handles a byte-order mark, quoted cells (with "" for a quote and line breaks
  // inside), Windows line endings, and comma, semicolon or tab separators (the one most used in the first line wins).
  function parseCSV(text) {
    text = String(text == null ? '' : text).replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const count = ch => first.split(ch).length - 1;
    const sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
      } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
      else if (c === sep) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell.trim()); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter(r => r.some(x => x !== ''));
  }

  // An amount of money as UK brokers write it: "£1,234.56" (comma for thousands, point for decimals; European
  // "1.234,56" is not read). "(12.30)" and "-12.30" are negative. Currency signs, codes and spaces are ignored. Anything else gives null.
  function parseAmount(v) {
    if (v == null) return null;
    let s = String(v).trim();
    if (!s || /^(-|n\/a|na|—)$/i.test(s)) return null;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/[£$€\s]|GBP|USD|EUR|GBX/gi, '').replace(/,/g, '');
    if (s.startsWith('-')) { neg = !neg; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
    if (s.endsWith('%')) return null; // a percentage is never an amount of money
    if (!/^\d*\.?\d+$/.test(s)) return null;
    const n = parseFloat(s);
    return neg ? -n : n;
  }

  // Column names we recognise, lower case with punctuation removed. Checked in this order, whole name first.
  const FIELDS = {
    name: ['name', 'investment name', 'security', 'security name', 'stock', 'stock name', 'description', 'investment', 'instrument', 'fund', 'fund name', 'asset', 'holding'],
    ticker: ['ticker', 'symbol', 'epic', 'code', 'stock code', 'isin', 'sedol'],
    quantity: ['quantity', 'units', 'units held', 'shares', 'no of shares', 'number of shares', 'qty', 'holding quantity'],
    price: ['price', 'last price', 'current price', 'price p', 'price pence', 'price gbp', 'share price', 'unit price'],
    value: ['value', 'market value', 'value gbp', 'current value', 'valuation', 'total value', 'value £', 'market value gbp', 'holding value'],
    cost: ['cost', 'book cost', 'cost basis', 'total cost', 'amount invested', 'cost gbp', 'cost £', 'invested'],
  };
  const norm = h => String(h || '').toLowerCase().replace(/\(([^)]*)\)/g, ' $1 ').replace(/[^a-z0-9£ ]/g, ' ').replace(/\s+/g, ' ').trim();

  // Guess which column holds what. Returns { name, ticker, quantity, price, value, cost } as column numbers (or -1),
  // plus pence: true when the price column is in pence (as Hargreaves Lansdown shows it).
  function guessMapping(headers) {
    const H = headers.map(norm), used = new Set(), m = {};
    for (const f of Object.keys(FIELDS)) {
      let at = -1;
      for (const syn of FIELDS[f]) { at = H.findIndex((h, i) => !used.has(i) && h === syn); if (at >= 0) break; }
      if (at < 0) for (const syn of FIELDS[f]) { at = H.findIndex((h, i) => !used.has(i) && h.startsWith(syn + ' ')); if (at >= 0) break; }
      if (at >= 0) used.add(at);
      m[f] = at;
    }
    m.pence = m.price >= 0 && /\b(p|pence|gbx)\b/.test(H[m.price]);
    return m;
  }

  // The header is usually the first row, but some exports put a title or account details above it:
  // take the first of the first 15 rows where we recognise a name or ticker column and a value or quantity column.
  function findHeader(rows) {
    for (let i = 0; i < Math.min(15, rows.length); i++) {
      const m = guessMapping(rows[i]);
      if ((m.name >= 0 || m.ticker >= 0) && (m.value >= 0 || m.quantity >= 0)) return i;
    }
    return 0;
  }

  // Read the holdings. mapping is optional: leave it out to use the guess. Rows that are totals, blank, or have no
  // value we can work out are skipped and counted, so the page can say so. Values are in the file's currency.
  function readHoldings(text, mapping) {
    const rows = parseCSV(text);
    if (!rows.length) return { headers: [], mapping: null, holdings: [], total: 0, skipped: 0, warnings: ['The file is empty.'] };
    const h = findHeader(rows), headers = rows[h], m = Object.assign(guessMapping(headers), mapping || {});
    const warnings = [], holdings = []; let skipped = 0;
    if (m.name < 0 && m.ticker < 0) warnings.push('No column for the name or ticker of each holding.');
    if (m.value < 0 && !(m.quantity >= 0 && m.price >= 0)) warnings.push('No column for the value, or for quantity and price, so values can’t be worked out.');
    const cell = (r, i) => (i >= 0 && i < r.length ? r[i] : '');
    for (const r of rows.slice(h + 1)) {
      const name = cell(r, m.name), ticker = cell(r, m.ticker);
      if (!name && !ticker) { skipped++; continue; }
      if (/^(sub)?total\b|^cash\b.*total|^grand total/i.test(name || ticker)) { skipped++; continue; }
      const qty = parseAmount(cell(r, m.quantity));
      let price = parseAmount(cell(r, m.price));
      if (price != null && m.pence) price /= 100;
      let value = parseAmount(cell(r, m.value));
      if (value == null && qty != null && price != null) value = qty * price;
      if (value == null) { skipped++; continue; }
      holdings.push({ name: name || ticker, ticker: ticker || '', quantity: qty, value, cost: parseAmount(cell(r, m.cost)) });
    }
    if (!holdings.length && !warnings.length) warnings.push('No holdings found: check which column is which.');
    const total = holdings.reduce((t, x) => t + x.value, 0);
    return { headers, mapping: m, holdings, total, skipped, warnings };
  }

  // A blank file people can fill in by hand or copy from a broker's screen.
  const TEMPLATE = 'Name,Ticker,Quantity,Value,Cost\nVanguard FTSE Global All Cap,VAFTGAG,100.5,25000.00,21000.00\nCash,,,1200.00,1200.00\n';

  const api = { parseCSV, parseAmount, guessMapping, findHeader, readHoldings, FIELDS, TEMPLATE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PortfolioCSV = api;
})(typeof window !== 'undefined' ? window : globalThis);
