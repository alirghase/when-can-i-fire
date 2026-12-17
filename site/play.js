// "When can I FIRE?" Play mode. Static: every number comes from the bundled snapshots in data/ and the maths in calc.js
// (the same file the dashboard uses). No network requests, no cookies; inputs are remembered in this browser only,
// and the share link carries them in the URL hash (never sent to a server).
(function () {
  const $ = id => document.getElementById(id);
  const I = (n, s, l) => FreedomIcons.icon(n, s, l);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const HH = { single: 'one person', couple: 'a couple', family: 'a family' };
  const HHB = { single: 'Just me', couple: 'Couple', family: 'Family' };
  const LIFE = { lean: [0.7, 'Lean FIRE: 70% of the usual budget'], regular: [1, 'The usual budget'], fat: [1.5, 'Fat FIRE: 150%, room for treats'] };
  // the map's five steps (Calc.BINS): what share of the yearly cost there your pot pays at your withdrawal rate
  const RAMP = [{ label: 'Under 50%', icon: 'lock' }, { label: '50 to 74%', icon: 'footprints' }, { label: '75 to 99%', icon: 'flag' },
    { label: 'Covered', icon: 'lock-open' }, { label: '1.5× or more', icon: 'gem' }];
  const world = window.FREEDOM_MAP, col = window.FREEDOM_COL, fx = window.FREEDOM_FX;
  const HIDDEN = new Set(['IL']); // shown greyed out, with no figures
  col.rows = col.rows.filter(r => !HIDDEN.has(r.code));
  const data = { fx: { rates: fx.rates }, costOfLiving: { rows: col.rows } };
  const flag = c => /^[A-Z]{2}$/.test(c || '') ? String.fromCodePoint(...[...c].map(x => 0x1F1A5 + x.charCodeAt(0))) : '';
  const nameOf = c => (col.rows.find(r => r.code === c) || {}).country || c;
  const short = c => c === 'GB' ? 'UK' : c === 'US' ? 'USA' : c === 'AE' ? 'UAE' : nameOf(c);

  // Growth above inflation the forecast assumes, in % a year. 4% is roughly a long-run global shares average after
  // inflation; 2 to 3% allows for fees, bonds or a weaker future. An assumption, not a promise.
  const GROWTHS = [2, 3, 4, 5];
  const growth = () => S.g / 100;

  // ---------- inputs: the URL hash (a shared link) wins, then this browser's memory, then defaults ----------
  const KEY = 'afk-play.v1';
  const DEF = { pot: 50000, monthly: 500, home: 'GB', hh: 'single', rate: 4, g: 4, place: null };
  const fromHash = () => {
    const q = new URLSearchParams(location.hash.slice(1)), o = {};
    if (q.has('pot')) o.pot = +q.get('pot'); if (q.has('m')) o.monthly = +q.get('m');
    if (q.has('home')) o.home = q.get('home').toUpperCase(); if (q.has('hh')) o.hh = q.get('hh');
    if (q.has('r')) o.rate = +q.get('r'); if (q.has('g')) o.g = +q.get('g'); if (q.has('at')) o.place = q.get('at').includes('|') ? q.get('at') : q.get('at').toUpperCase();
    return o;
  };
  const stored = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } })();
  const S = Object.assign({}, DEF, stored || {}, fromHash());
  // anything from a link or an old browser memory is checked: a known household and country, a rate the slider allows
  // (3 to 4%), and amounts that are numbers of zero or more. Run on load and whenever the link changes.
  const clean = () => {
    if (!HH[S.hh]) S.hh = 'single';
    if (!col.rows.some(r => r.code === S.home)) S.home = 'GB';
    S.rate = Math.round(Math.min(4, Math.max(3, +S.rate || 4)) * 10) / 10;
    S.pot = Math.max(0, +S.pot || 0); S.monthly = Math.max(0, +S.monthly || 0);
    S.g = GROWTHS.includes(+S.g) ? +S.g : 4; // growth above inflation: one of the choices offered
  };
  clean();
  // first visit: guess home from the browser's language region (en-US -> US), and the currency from home
  const CUR = { GBP: ['£', 'en-GB'], USD: ['$', 'en-US'], EUR: ['€', 'en-IE'] };
  const EURO = new Set(['AT', 'BE', 'HR', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PT', 'SK', 'SI', 'ES', 'BG']);
  const curFor = home => home === 'US' ? 'USD' : EURO.has(home) ? 'EUR' : 'GBP';
  if (!stored && !fromHash().home) {
    const reg = (navigator.languages || [navigator.language || '']).map(l => (String(l).split('-')[1] || '').toUpperCase()).find(r => r && col.rows.some(c => c.code === r));
    if (reg) S.home = reg;
  }
  if (!CUR[S.cur]) S.cur = curFor(S.home);
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* private mode */ } };

  // amounts are kept in pounds inside; shown (and typed) in the chosen currency at the ECB rate
  const rateTo = () => (fx.rates[S.cur] || fx.rates.GBP) / fx.rates.GBP;
  const toD = g => g * rateTo(), fromD = d => d / rateTo();
  const sym = () => (CUR[S.cur] || CUR.GBP)[0], loc = () => (CUR[S.cur] || CUR.GBP)[1];
  const money = n => sym() + Math.round(toD(n)).toLocaleString(loc());
  const compactD = d => d >= 1e6 ? sym() + (d / 1e6).toFixed(d >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'm' : d >= 1e4 ? sym() + Math.round(d / 1e3) + 'k' : sym() + Math.round(d).toLocaleString(loc());
  const compact = n => compactD(toD(n));
  if (!stored && !fromHash().pot && S.cur !== 'GBP') { S.pot = fromD(50000); S.monthly = fromD(500); } // round defaults in your currency
  const theName = (code, name) => code === 'GB' ? 'the UK' : code === 'US' ? 'the US' : code === 'AE' ? 'the UAE' : code === 'NL' ? 'the Netherlands' : name;
  const pct = n => { const v = n * 100; if (!(v > 0)) return '0%'; if (v < 0.1) return '<0.1%'; if (v >= 99 && v < 100) return '99%'; return (v >= 10 ? v.toFixed(0) : v.toFixed(1)) + '%'; };
  const trim = n => (+(+n).toFixed(2)).toString();
  // a success rate, rounded down to 0.1% so 99.7% never shows as 100% (the same rule as calc.js and the "Why 4%?" screen)
  const swrPct = s => (s >= 1 ? 100 : Math.floor(s * 1000) / 10) + '%';
  function parseMoney(v) {
    const s = String(v == null ? '' : v).trim().toLowerCase().replace(/[£$€,\s]/g, '');
    if (!s) return null;
    const m = s.match(/^(\d+(?:\.\d+)?)(k|m)?$/);
    return m ? +m[1] * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1) : null;
  }
  const fillRange = el => el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min) * 100) + '%');

  // ---------- level names for a score out of 100 (no longer shown; the page and cards use "% of your number") ----------
  const LEVELS = [[0, 'Fresh start', 'sprout'], [5, 'Warming up', 'flame'], [15, 'Building', 'leaf'], [30, 'Momentum', 'rocket'],
    [50, 'Halfway hero', 'mountain'], [75, 'Almost FIRE', 'sun'], [100, 'FIRE', 'tree-palm']];
  const levelOf = s => LEVELS.reduce((a, l) => s >= l[0] ? l : a, LEVELS[0]);

  // ---------- cities: living like a local, or expat-style; a city can be "your number" (key "TH|Bangkok|local") ----------
  const CITY = ((window.FREEDOM_CITIES && window.FREEDOM_CITIES.rows) || []).filter(c => !HIDDEN.has(c.code));
  const citiesOf = code => CITY.filter(c => c.code === code);
  // ---------- where living is sensible (the same rule as the live tracker) ----------
  // Left out of every suggestion (the boards, "sooner elsewhere", quick picks, share cards, unlock toasts): countries the UK
  // Foreign Office advises against all (or all but essential) travel to as a whole, and cities the UN rates D or E for hardship.
  // A country with no named city also counts as unsafe when one of its rated cities is E. The map still shows the data.
  const LIV = (window.FREEDOM_EXTRAS || {}).livable || {};
  const AVOID = new Set(Object.entries((LIV.fcdo || {}).countries || {})
    .filter(([, v]) => (v || []).some(s => s === 'avoid_all_travel_to_whole_country' || s === 'avoid_all_but_essential_travel_to_whole_country')).map(([k]) => k));
  const HARD = (LIV.icsc || {}).cities || {};
  const HARD_E = new Set(Object.entries(HARD).filter(([, r]) => r === 'E').map(([k]) => k.split('|')[0]));
  const sensible = (code, city) => !AVOID.has(code) && (city ? !/^[DE]$/.test(HARD[code + '|' + city] || '') : !HARD_E.has(code));
  const cityKey = (c, mode) => `${c.code}|${c.city}|${mode}`;
  function placeOf(key, by, pot, rate) {
    if (!key) return null;
    if (!key.includes('|')) return by[key] || null;
    const [code, name, mode] = key.split('|'), c = CITY.find(x => x.code === code && x.city === name), base = by[code];
    const usd = c && (mode === 'expat' ? c.expat_usd : c.local_usd);
    if (!usd || !base || !(base.monthly_usd > 0)) return null;
    const monthly = usd * base.monthly / base.monthly_usd, annual = monthly * 12;
    return { code, key, city: c, mode, country: name, monthly, annual, coverage: pot * rate / annual, isCity: true };
  }
  const placeLabel = p => p.isCity ? p.country + (p.mode === 'expat' ? ' (expat)' : '') : short(p.code);
  // the split-flap board and the boarding pass only have plain letters: "Reykjavík" becomes "Reykjavik", not "Reykjavk"
  const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');

  // ---------- map ----------
  const feat = topojson.feature(world.topology, world.topology.objects.countries).features.filter(f => f.id !== '010');
  const codeOf = f => world.iso[String(f.id).padStart(3, '0')];
  const proj = d3.geoNaturalEarth1().fitExtent([[6, 6], [954, 464]], { type: 'FeatureCollection', features: feat });
  const svg = d3.select('#map');
  const mapG = svg.append('g').attr('class', 'mapg');
  const paths = mapG.selectAll('path').data(feat).join('path').attr('d', d3.geoPath(proj)).attr('class', 'land');
  // zoom: scroll, pinch or the +/- buttons; tapping a country flies to it and opens its detail screen
  const zoom = d3.zoom().scaleExtent([1, 10]).translateExtent([[0, 0], [960, 470]])
    .filter(ev => ev.type === 'wheel' ? true : !ev.button)
    .on('zoom', ev => { mapG.attr('transform', ev.transform); zoomK = ev.transform.k; dotScale(); mapG.selectAll('path.land').attr('stroke-width', 0.5 / ev.transform.k); document.getElementById('zReset').hidden = ev.transform.k <= 1.02; });
  svg.call(zoom).on('dblclick.zoom', null);
  const cityG = mapG.append('g').attr('class', 'citydots');
  let zoomK = 1;
  const DOT_K = 2.2; // city dots appear from this zoom level
  function dotScale() {
    cityG.classed('on', zoomK >= DOT_K);
    cityG.selectAll('circle').attr('r', d => (d.capital ? 4.2 : 3.2) / zoomK).attr('stroke-width', 1.2 / zoomK);
  }
  // Map colour for a coverage (pot x rate / yearly cost). Short of 1: a smooth warm ramp in Lab space from dim (far away)
  // to bright amber (nearly there), so even a small pot shows where it goes furthest. Covered: teal; 1.5x or more: bright aqua.
  // Lightness rises the whole way, so the order reads without colour too.
  function covColour() {
    const stops = [css('--ramp-lo'), css('--ramp0'), css('--ramp1'), css('--ramp2')], k = d3.scaleLinear([0, 1 / 3, 2 / 3, 1], stops).interpolate(d3.interpolateLab).clamp(true);
    const c3 = css('--ramp3'), c4 = css('--ramp4');
    return v => !(v >= 0) ? css('--nodata') : v >= 1.5 ? c4 : v >= 1 ? c3 : k(v);
  }
  function drawCities(by, pot, rate, cols) {
    const rows = CITY.filter(c => by[c.code] && (c.local_usd || c.expat_usd));
    cityG.selectAll('circle').data(rows, d => d.code + d.city).join('circle')
      .attr('cx', d => proj([d.lon, d.lat])[0]).attr('cy', d => proj([d.lon, d.lat])[1])
      .attr('class', d => 'cdot' + (d.capital ? ' cap' : ''))
      .attr('fill', d => { const p = placeOf(cityKey(d, d.local_usd ? 'local' : 'expat'), by, pot, rate); return p ? cols(p.coverage) : '#888'; })
      .on('mousemove', (ev, d) => {
        const l = placeOf(cityKey(d, 'local'), by, pot, rate), e = placeOf(cityKey(d, 'expat'), by, pot, rate), t = $('tip');
        t.innerHTML = `<b>${flag(d.code)} ${esc(d.city)}${d.capital ? ' <small>capital</small>' : ''}</b>${l ? `Living locally: ${money(l.monthly)} a month<br>` : ''}${e ? `Expat-style: ${money(e.monthly)} a month` : ''}`;
        t.style.display = 'block'; t.style.left = Math.max(8, Math.min(ev.clientX + 16, innerWidth - 260)) + 'px'; t.style.top = (ev.clientY + 16) + 'px';
      })
      .on('mouseleave', () => { $('tip').style.display = 'none'; })
      .on('click', (ev, d) => { ev.stopPropagation(); $('tip').style.display = 'none'; openCountry(d.code, null, d.city); });
    dotScale();
  }
  const flyTo = (f, ms) => {
    const [[x0, y0], [x1, y1]] = d3.geoPath(proj).bounds(f), k = Math.min(8, 0.75 / Math.max((x1 - x0) / 960, (y1 - y0) / 470));
    const t = d3.zoomIdentity.translate(480, 235).scale(k).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    svg.transition().duration(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms).ease(d3.easeCubicInOut).call(zoom.transform, t);
  };
  const flyHome = ms => svg.transition().duration(matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms).ease(d3.easeCubicInOut).call(zoom.transform, d3.zoomIdentity);

  let lastScore = null, cur = null, openCode = null;
  // ---------- split-flap letters: each changed character spins through the alphabet, then lands ----------
  const FLAP_SET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789£.-';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const flapQ = new Map(); let flapRaf = 0;
  function flapTick(t) {
    flapQ.forEach((c, el) => {
      if (t < c.at) return;
      c.at = t + 42;
      if (--c.n <= 0) { el.textContent = c.to; flapQ.delete(el); }
      else el.textContent = FLAP_SET[Math.random() * FLAP_SET.length | 0];
      el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
    });
    flapRaf = flapQ.size ? requestAnimationFrame(flapTick) : 0;
  }
  function flapSet(box, text, len, delay) {
    text = String(text == null ? '' : text).toUpperCase();
    if (len) text = text.slice(0, len).padEnd(len, ' ');
    while (box.children.length < text.length) { const s = document.createElement('span'); s.className = 'fl'; s.textContent = ' '; s.setAttribute('aria-hidden', 'true'); box.appendChild(s); }
    while (box.children.length > text.length) box.lastChild.remove();
    [...text].forEach((ch, i) => {
      const el = box.children[i], to = ch === ' ' ? ' ' : ch;
      if ((el._to || el.textContent) === to) return;
      el._to = to;
      if (REDUCED) { el.textContent = to; return; }
      flapQ.set(el, { to, n: 3 + (Math.random() * 5 | 0) + (i % 5), at: performance.now() + (delay || 0) + i * 22 });
    });
    if (!flapRaf && flapQ.size) flapRaf = requestAnimationFrame(flapTick);
  }
  document.querySelectorAll('[data-flap]').forEach((el, i) => { const sr = document.createElement('span'); sr.className = 'sr-only'; sr.textContent = el.dataset.flap; const box = document.createElement('span'); box.className = 'flaps'; el.append(box, sr); flapSet(box, el.dataset.flap, 0, 250 + i * 160); });

  // ---------- the departures board: every city, when you could stop working there, and how long your pot lasts ----------
  const YEAR = new Date().getFullYear();
  let boardShown = 10;
  const boardMode = () => S.board === 'expat' ? 'expat' : 'local';
  const lastsText = yrs => yrs >= 100 ? '99+ yrs' : yrs >= 2 ? Math.floor(yrs) + ' yrs' : yrs >= 1 ? '1 yr ' + Math.floor((yrs - 1) * 12) + ' mo' : yrs * 12 >= 1 ? Math.floor(yrs * 12) + ' mo' : Math.max(0, Math.floor(yrs * 365)) + ' days';
  const STATUS = { now: ['Boarding', 'go'], soon: ['Final call', 'soon'], ontime: ['On time', 'ok'], late: ['Delayed', 'late'], never: ['No date', 'off'] };
  function journey(p, pot, rate) {
    const yt = Calc.yearsToNumber(pot, p.annual / rate, S.monthly || 0, growth());
    const yrs = yt.status === 'reached' ? 0 : yt.status === 'on-track' ? yt.months / 12 : Infinity;
    const st = yrs === 0 ? 'now' : yrs <= 2 ? 'soon' : yrs <= 10 ? 'ontime' : yrs < Infinity ? 'late' : 'never';
    return { yrs, st, dep: yrs === 0 ? 'NOW' : yrs < Infinity ? String(Calc.yearAt(yt.months)) : '----', lasts: pot / p.annual };
  }
  function boardRows(by, pot, rate, mode) {
    return CITY.filter(c => by[c.code] && (mode === 'expat' ? c.expat_usd : c.local_usd) && sensible(c.code, c.city))
      .map(c => placeOf(cityKey(c, mode), by, pot, rate)).filter(Boolean)
      .map(p => Object.assign(p, journey(p, pot, rate)))
      .sort((a, b) => a.yrs - b.yrs || a.monthly - b.monthly);
  }
  function drawBoard(by, pot, h) {
    // one city per country (its soonest, then cheapest): the board reads as a spread of places, not one region's cities.
    // The other cities are a tap away on the country screen.
    const mode = boardMode(), rows = boardRows(by, pot, h.rate, mode).filter((r, i, a) => a.findIndex(q => q.code === r.code) === i), now = rows.filter(r => r.st === 'now').length;
    const homeP = by[S.home], homeJ = homeP ? journey(homeP, pot, h.rate) : null, homeYrs = homeJ ? homeJ.yrs : Infinity;
    $('bMode').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === mode));
    // say whose costs these are: your own spending (at local prices) when you've entered it, otherwise the household you picked
    const pmHead = document.querySelector('.b-head .b-pm');
    if (pmHead) pmHead.innerHTML = `Per month<small>${S.spend > 0 ? 'your spending' : HH[S.hh]}</small>`;
    const first = rows.find(r => r.st !== 'now' && r.st !== 'never'), who = HH[S.hh], addTxt = S.monthly > 0 ? `adding ${money(S.monthly)} a month` : 'adding nothing more';
    const life = mode === 'expat' ? 'an expat-style life' : S.spend > 0 ? 'your own spending, at local prices,' : `life like a local for ${who}`;
    $('bSub').innerHTML = now
      ? `Your pot pays <b>${money(pot * h.rate / 12)}</b> a month. That already covers ${life} in <b class="go">${now} ${now === 1 ? 'city' : 'cities'}</b>: they're boarding now.`
      : `Your pot pays <b>${money(pot * h.rate / 12)}</b> a month. That doesn't cover ${life} anywhere on this board yet.${first ? ` Keep ${addTxt} and the first city you could stop working in is <b>${esc(first.country)}, in ${first.dep}</b>.` : ''}`;
    $('bHow').innerHTML = `<b>Work optional from</b> is the year your pot could pay for life there for good, so you could stop working (${addTxt}, with your pot growing ${S.g}% a year above inflation). <b>Per month</b> is ${S.spend > 0 ? 'your own spending at local prices' : 'the cost for ' + who}${mode === 'expat' ? ', living the way international staff do (UN price index, rent included), usually 2 to 3 times a local budget' : ''}.<span class="wide-only"> <b>Pot lasts</b> is how long your pot alone would pay for life there if you stopped today. <b>Status</b>: Boarding means you could stop now, Final call within 2 years, On time within 10, Delayed after that, and No date means never at this pace.</span>`;
    const box = $('bRows'), shown = rows.slice(0, boardShown);
    while (box.children.length < shown.length) {
      const r = document.createElement('div'); r.className = 'b-row'; r.setAttribute('role', 'row'); r.tabIndex = 0;
      r.innerHTML = '<span class="b-dep flaps" role="cell"></span><span class="b-dest" role="cell"><span class="b-flag"></span><span class="b-nm"><span class="b-city"></span><small class="b-why"></small></span><button type="button" class="b-cmp"></button></span><span class="b-pm" role="cell"></span><span class="b-lasts" role="cell"></span><span class="b-st flaps" role="cell"></span>';
      r.onclick = () => { if (r._p) openCountry(r._p.code, null, r._p.city.city); };
      r.querySelector('.b-cmp').onclick = e => { e.stopPropagation(); if (r._p) toggleCompare(r._p.key); };
      r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.onclick(); } };
      box.appendChild(r);
    }
    while (box.children.length > shown.length) box.lastChild.remove();
    const narrow = matchMedia('(max-width: 560px)').matches;
    shown.forEach((p, i) => {
      const r = box.children[i]; r._p = p;
      r.className = 'b-row st-' + STATUS[p.st][1] + (S.place === p.key ? ' mine' : '');
      r.setAttribute('aria-label', `${p.country}, ${p.city.capital ? 'capital of ' : ''}${nameOf(p.code)}: ${money(p.monthly)} a month, work optional ${p.dep === 'NOW' ? 'now' : 'from ' + p.dep}, ${STATUS[p.st][0]}`);
      flapSet(r.children[0], p.dep, 4, i * 30);
      r.querySelector('.b-flag').textContent = flag(p.code);
      const cb = r.querySelector('.b-cmp'), on = (S.cmp || []).includes(p.key); cb.innerHTML = I(on ? 'check' : 'plus', 14); cb.setAttribute('aria-pressed', on); cb.setAttribute('aria-label', (on ? 'Remove ' : 'Compare ') + p.country); cb.title = on ? 'In comparison' : 'Compare';
      // tiles only for the letters there are, one group per word, so long names wrap between words instead of being cut
      const cityEl = r.querySelector('.b-city'), words = plain(p.country).replace(/[^A-Za-z .-]/g, '').split(/\s+/).filter(Boolean);
      while (cityEl.children.length < words.length) { const w = document.createElement('span'); w.className = 'flaps b-w'; cityEl.appendChild(w); }
      while (cityEl.children.length > words.length) cityEl.lastChild.remove();
      words.forEach((w, j) => flapSet(cityEl.children[j], w, 0, i * 30 + j * 60));
      // the country, and how much sooner than where you live
      const gain = isFinite(homeYrs) && p.yrs < homeYrs ? (+homeJ.dep || YEAR) - (+p.dep || YEAR) : 0; // the years on the board, so the note adds up
      const note = p.code === S.home ? 'where you live' : p.st === 'now' ? 'you could stop now' : gain > 0 ? `${gain} ${gain === 1 ? 'yr' : 'yrs'} sooner` : '';
      r.querySelector('.b-why').innerHTML = `<span>${esc(nameOf(p.code))}</span>${note ? `<span class="g"><i> · </i>${note}</span>` : ''}`; // on phones the note gets its own line
      r.children[2].textContent = money(p.monthly);
      r.children[3].textContent = lastsText(p.lasts);
      flapSet(r.children[4], STATUS[p.st][0], narrow ? 0 : 10, i * 30 + 120);
    });
    $('bMore').textContent = rows.length > boardShown ? `Show more (${rows.length - boardShown} to go)` : rows.length > 10 ? 'Show fewer' : '';
    $('bMore').hidden = rows.length <= 10;
  }
  $('bMore').onclick = () => { boardShown = $('bMore').textContent === 'Show fewer' ? 10 : boardShown + 15; render(); };
  $('bMode').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.board = b.dataset.v; boardShown = 10; save(); render(); });
  const tickClock = () => { const d = new Date(); $('bClock').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  tickClock(); setInterval(tickClock, 15000);

  // ---------- money as time: how long your pot alone would pay for life in a few places ----------
  function drawBank(by, pot, h, home, at) {
    const rate = h.rate, rows = boardRows(by, pot, rate, 'local');
    const cheapest = rows.slice().sort((a, b) => a.monthly - b.monthly)[0];
    const hub = (window.FREEDOM_HUBS || []).map(x => rows.find(r => r.code === x.code && r.country === x.city)).find(r => r && r !== cheapest && r.code !== home.code);
    const list = [home, at !== home ? at : null, hub, cheapest].filter((p, i, a) => p && a.findIndex(q => q && (q.key || q.code) === (p.key || p.code)) === i).slice(0, 4);
    const yrs = p => pot / p.annual, max = Math.max(1, ...list.map(yrs));
    $('fbList').innerHTML = list.map(p => { const y = yrs(p); return `<div class="fb-row"><span class="fb-n"><span aria-hidden="true">${flag(p.code)}</span>${esc(p.isCity ? p.country : short(p.code))}</span>
      <span class="fb-bar"><i style="width:${Math.max(2, y / max * 100).toFixed(1)}%"></i></span><b class="num">${lastsText(y).replace(' yrs', '<small> years</small>').replace(' yr ', '<small> year </small>')}</b></div>`; }).join('');
    const add = S.monthly > 0 ? S.monthly : 100, ref = at.isCity ? at : hub || at, days = add / (ref.monthly / 30.4);
    $('fbAdd').innerHTML = `${I('sparkles', 15)}<span>Every <b>${money(add)}</b> you add buys <b>${days >= 2 ? Math.round(days) + ' more days' : 'another day'}</b> in ${esc(ref.isCity ? ref.country : short(ref.code))}.</span>`;
    bankCache = { list: list.map(p => ({ name: p.isCity ? p.country : short(p.code), code: p.code, yrs: yrs(p) })) };
  }
  let bankCache = null;

  // ---------- where you stand: your pot against UK households of your age (ONS Wealth and Assets Survey 2020 to 2022) ----------
  const AGES = [['16-24', 100, 3700], ['25-34', 1300, 18700], ['35-44', 5600, 43800], ['45-54', 7200, 51500], ['55-64', 15600, 94300], ['65-74', 32300, 117400], ['75+', 25800, 100800]];
  // The survey's pounds are 2020 to 2022 pounds; your pot is in today's. UK CPI (ONS D7BT, 2015=100) averaged about 111.0 over
  // April 2020 to March 2022 and was 144.9 in October 2026, so prices are about 30% higher: the figures are scaled up by that
  // much so both sides are in today's money (otherwise anyone looks about 30% better off than they are).
  const WAS_TO_TODAY = 144.9 / 111.0;
  function drawStand(pot) {
    const uk = S.home === 'GB'; document.querySelector('.panel.stand').hidden = !uk; document.querySelector('.duo').classList.toggle('solo', !uk); if (!uk) return; // UK survey data only
    $('wsAge').innerHTML = AGES.map(([a]) => `<button type="button" role="radio" data-v="${a}" aria-checked="${S.age === a}">${a.replace('-', '–')}</button>`).join('');
    if (S.ageY > 0) S.age = (AGES.find(a => { const [lo, hi] = a[0].split(/[-+]/).map(Number); return S.ageY >= lo && (!hi || S.ageY <= hi); }) || AGES[AGES.length - 1])[0];
    $('wsAge').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === S.age));
    const row = AGES.find(a => a[0] === S.age);
    if (!row) { $('wsBody').innerHTML = `<p class="ws-ask">${I('users', 15)}Pick your age to compare your pot with UK households like yours.</p>`; return; }
    const age = row[0], med = row[1] * WAS_TO_TODAY, mean = row[2] * WAS_TO_TODAY, x = med > 0 ? pot / med : 0;
    // amounts to 3 figures (£21.4k, not £21k) so the ratio can be checked from the numbers shown
    const amt = n => { const d = toD(n); return d >= 1e6 ? compact(n) : d >= 1e3 ? sym() + (d / 1e3).toFixed(d >= 1e5 ? 0 : 1) + 'k' : money(n); };
    // a plain linear scale from zero, so a bar twice as long is twice as much
    const top = Math.max(pot, med, mean) || 1, w = v => Math.max(1.5, v / top * 100).toFixed(1);
    // 2x and up as a multiple; between, as a percentage more, so 21.4k against 20.4k reads "5% more", not a rounded "1.1x"
    const more = Math.round((x - 1) * 100);
    const big = x >= 10 ? Math.round(x) + '×' : x >= 2 ? x.toFixed(1) + '×' : more >= 5 ? more + '%' : more > -5 ? 'About' : Math.round(x * 100) + '%';
    const said = x >= 2 ? 'the typical household your age' : more >= 5 ? 'more than the typical household your age' : more > -5 ? 'the same as the typical household your age' : 'of the typical household your age';
    const lab = age.replace('-', '–');
    $('wsBody').innerHTML = `<div class="ws-big"><b class="num">${big}</b><span>${said}</span></div>
      <div class="ws-bars">
        <div class="ws-r me"><span>You</span><span class="ws-t"><i style="width:${w(pot)}%"></i></span><b class="num">${amt(pot)}</b></div>
        <div class="ws-r"><span>Typical, ${lab}</span><span class="ws-t"><i style="width:${w(med)}%"></i></span><b class="num">${amt(med)}</b></div>
        <div class="ws-r"><span>Average, ${lab}</span><span class="ws-t"><i style="width:${w(mean)}%"></i></span><b class="num">${amt(mean)}</b></div>
      </div>
      <p class="cd-note"><b>Typical</b> is the middle household (half have less); <b>average</b> is pulled up by a few very wealthy ones, so most households are below it. Both count savings and investments minus debts other than a mortgage, for the whole household, headed by someone aged ${age.replace('-', ' to ')}. Pensions and homes are left out: if your pot includes a pension (a SIPP or workplace pension), you're counting more than they do. Survey amounts are raised by UK inflation since then (about ${Math.round((WAS_TO_TODAY - 1) * 100)}%) to today's money. ONS Wealth and Assets Survey, April 2020 to March 2022: the latest round, though its accredited status was suspended in June 2025 over falling response rates, so treat these as a rough guide.</p>`;
  }

  $('wsAge').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.age = b.dataset.v; save(); render(); });

  // ---------- the moment a country unlocks: it flashes on the map and a toast names it ----------
  let coveredBefore = null;
  function unlockCheck(places, pot) {
    const now = new Set(places.filter(p => p.coverage >= 1).map(p => p.code));
    if (coveredBefore && pot > (unlockCheck.pot || 0)) {
      const fresh = places.filter(p => now.has(p.code) && !coveredBefore.has(p.code) && sensible(p.code)).sort((a, b) => b.annual - a.annual);
      if (fresh.length) {
        toast(`${I('lock-open', 16)}<span><b>${fresh.length === 1 ? 'New country unlocked' : fresh.length + ' new countries unlocked'}</b>${fresh.slice(0, 3).map(p => flag(p.code) + ' ' + esc(p.country)).join(', ')}${fresh.length > 3 ? ' and more' : ''}</span>`);
        paths.filter(d => fresh.some(p => p.code === codeOf(d))).classed('unlock', false).each(function () { void this.getBBox(); }).classed('unlock', true);
      }
    }
    coveredBefore = now; unlockCheck.pot = pot;
  }
  let toastT = 0;
  function toast(html) { const t = $('toast'); t.innerHTML = html; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3600); }

  // ---------- other ways to get there: Coast FIRE, Barista FIRE and when pensions open ----------
  const COAST_AT = 60;
  function drawWays(pot, h, at, yt) {
    const rate = h.rate, num = at.annual / rate, age = S.ageY > 0 ? S.ageY : null;
    const where = at.isCity ? at.country : theName(at.code, at.country), tiles = [];
    // Coast FIRE: enough today that growth alone reaches your number by 60, with no more saving
    if (!age) tiles.push(['sprout', 'teal', 'Coast FIRE', 'Add your age', 'Stop saving and let growth finish the job. Add your age under "Make it yours" to see your coast number.']);
    else if (age >= COAST_AT) tiles.push(['sprout', 'teal', 'Coast FIRE', 'Not needed', `It's about reaching your number by ${COAST_AT}; at ${age}, your full number is what counts.`]);
    else {
      const coast = num / Math.pow(1 + growth(), COAST_AT - age);
      tiles.push(pot >= coast
        ? ['sprout', 'green', 'Coast FIRE', "You're there", `Stop saving today and, growing ${S.g}% a year above inflation, your pot reaches your number for ${esc(where)} by ${COAST_AT}.`]
        : ['sprout', 'teal', 'Coast FIRE', compact(coast), `Have this by now and you could stop saving: growth alone (${S.g}% a year above inflation) gets you to your number by ${COAST_AT}. You have ${pct(pot / coast)} of it.`]);
    }
    // Barista FIRE: part-time pay that closes today's gap
    const gap = (at.annual - pot * rate) / 12;
    tiles.push(gap <= 0
      ? ['coffee', 'green', 'Barista FIRE', 'Not needed', `Your pot already pays for life in ${esc(where)}. No part-time job required.`]
      : ['coffee', 'orange', 'Barista FIRE', money(gap) + '<small>/mo</small>', `Earn this from part-time work and you could leave full-time work today in ${esc(where)}. Your pot pays the rest.`]);
    // Pensions: UK rules (private at 57 from April 2028, State Pension 67, rising to 68 between 2044 and 2046 under current law)
    if (S.home === 'GB') {
      // the exact age you stop (age today + the wait), so the gap is never rounded down: rounding the age up would shave
      // up to a year off the money you need outside pensions
      const stopAt = age && yt && yt.status !== 'never' ? age + (yt.status === 'reached' ? 0 : yt.months / 12) : null;
      const fireAge = stopAt != null ? Math.floor(stopAt) : null, gapYrs = stopAt != null ? Math.max(0, 57 - stopAt) : null;
      const bridge = gapYrs > 0 ? Math.ceil(gapYrs) : 0;
      tiles.push(['landmark', 'violet', 'Pensions open at 57', bridge ? compact(gapYrs * at.annual) : age ? 'No gap' : '57 and 67',
        bridge ? `Stopping at ${fireAge}, keep about this outside pensions (ISA, savings) to cover ${bridge === 1 ? 'the last year' : 'about ' + bridge + ' years'} until 57, before any growth. Private pensions open at 57 from April 2028; the State Pension at 67.`
          : age ? `You'd stop at ${fireAge != null ? fireAge : 'a later age'}, so pensions are reachable by then. Private pensions open at 57 from April 2028; the State Pension at 67.`
            : 'Private pensions open at 57 from April 2028 and the State Pension at 67 (68 between 2044 and 2046 under current law). Add your age to see the gap to cover.']);
    } else if (S.home === 'US') tiles.push(['landmark', 'violet', 'Retirement accounts', '59½ and 67', '401(k)s and IRAs open without the 10% penalty at 59½, and full Social Security comes at 67. Stopping earlier, keep enough in taxable accounts (or use Roth contributions) to bridge the gap.']);
    else tiles.push(['landmark', 'violet', 'Pensions', 'Check locally', 'Pension ages differ by country. Count only money you can reach when you stop, or keep enough outside pensions to bridge the gap.']);
    $('owGrid').innerHTML = tiles.map(([ic, hue, k, big, txt]) => `<div class="ow-t t-${hue}"><span class="tile sm t-${hue}">${I(ic, 16)}</span><small>${k}</small><b class="num">${big}</b><p>${txt}</p></div>`).join('');
  }

  // ---------- compare two cities side by side (pick them with the + on the board) ----------
  function drawCompare(by, pot, h) {
    const box = $('cmp'), keys = (S.cmp || []).filter(k => placeOf(k, by, pot, h.rate));
    if (!keys.length) { box.hidden = true; return; }
    box.hidden = false;
    const ps = keys.map(k => Object.assign(placeOf(k, by, pot, h.rate), journey(placeOf(k, by, pot, h.rate), pot, h.rate)));
    const card = p => `<div class="cmp-c"><div class="cmp-n"><span aria-hidden="true">${flag(p.code)}</span><b>${esc(p.country)}</b>${p.mode === 'expat' ? '<em>expat-style</em>' : ''}<button type="button" class="cmp-x" data-k="${esc(p.key)}" aria-label="Remove ${esc(p.country)}">×</button></div>
      <div class="cmp-f"><small>Per month</small><b class="num">${money(p.monthly)}</b></div><div class="cmp-f"><small>Work optional from</small><b class="num">${p.dep === 'NOW' ? 'Now' : p.dep === '----' ? 'No date' : p.dep}</b></div><div class="cmp-f"><small>Pot lasts</small><b class="num">${lastsText(p.lasts)}</b></div></div>`;
    if (ps.length < 2) { box.innerHTML = `<div class="cmp-h">${I('git-compare', 15)}Compare: tap <b>+</b> on another city</div><div class="cmp-g one">${card(ps[0])}</div>`; }
    else {
      const [a, b] = ps, cheap = a.monthly <= b.monthly ? a : b, dear = cheap === a ? b : a, more = Math.round((dear.monthly / cheap.monthly - 1) * 100);
      const yrs = isFinite(dear.yrs) && isFinite(cheap.yrs) ? Math.round(dear.yrs - cheap.yrs) : null;
      box.innerHTML = `<div class="cmp-h">${I('git-compare', 15)}Side by side<button type="button" class="cd-more cmp-clear">Clear</button></div><div class="cmp-g">${card(a)}<span class="cmp-vs">vs</span>${card(b)}</div>
        <p class="cmp-say">${more > 0 ? `${esc(dear.country)} costs <b>${more}% more</b> than ${esc(cheap.country)}${yrs > 0 ? `: in ${esc(cheap.country)} you could stop working <b>${yrs} ${yrs === 1 ? 'year' : 'years'} sooner</b>` : ''}.` : 'They cost about the same.'}</p>`;
    }
    box.querySelectorAll('.cmp-x').forEach(x => x.onclick = () => { S.cmp = (S.cmp || []).filter(k => k !== x.dataset.k); save(); render(); });
    const cl = box.querySelector('.cmp-clear'); if (cl) cl.onclick = () => { S.cmp = []; save(); render(); };
  }
  function toggleCompare(key) {
    const c = (S.cmp || []).slice(), i = c.indexOf(key);
    if (i >= 0) c.splice(i, 1); else { c.push(key); if (c.length > 2) c.shift(); }
    S.cmp = c; save(); render();
    if (c.length === 2 && i < 0) $('cmp').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'nearest' });
  }

  // ---------- "Make it yours": a one-line summary of what you set ----------
  function drawMine(life) {
    const bits = [];
    if (S.spend > 0) bits.push(`${money(S.spend)} a year`);
    if (S.life && S.life !== 'regular') bits.push(S.life === 'lean' ? 'Lean' : 'Fat');
    if (S.ageY > 0) bits.push('age ' + S.ageY);
    if (S.g !== 4) bits.push(S.g + '% growth');
    $('mySum').textContent = bits.length ? bits.join(', ') : 'your own spending, lifestyle, age and growth';
    document.querySelectorAll('.gTxt').forEach(e => { e.textContent = S.g + '%'; });
    $('moreYou').classList.toggle('set', bits.length > 0);
    $('life').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === (S.life || 'regular')));
    $('lifeHint').textContent = (LIFE[S.life] || LIFE.regular)[1];
    $('grow').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', +b.dataset.v === S.g));
    $('growHint').textContent = { 2: 'Cautious: allows for fees and a weaker future', 3: 'Middling: a mix of shares and bonds, after fees', 4: 'The usual FIRE assumption for mostly shares', 5: 'Hopeful: better than most long-run averages' }[S.g];
    $('curSeg').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', b.dataset.v === S.cur));
  }

  function render() {
    const life = (LIFE[S.life] || LIFE.regular)[0], h = { type: S.hh, lifestyle: life, rate: S.rate / 100 }, pot = Math.max(0, S.pot || 0);
    if (+$('rate').value !== S.rate) $('rate').value = S.rate; // the "Why 4%?" slider and shared links change the rate too
    fillRange($('rate'));
    segSet($('hh'), S.hh);
    $('rateOut').textContent = trim(S.rate) + '%';
    $('rate').setAttribute('aria-valuetext', trim(S.rate) + '% a year');

    const places = Calc.countries(data, pot, h);
    // your own spending: home costs exactly that; every other place is that budget at its local prices
    const hb = places.find(p => p.code === S.home) || places[0];
    if (S.spend > 0 && hb) { const k = S.spend * life / hb.annual; places.forEach(p => { p.annual *= k; p.monthly *= k; p.coverage = pot * h.rate / p.annual; p.years = pot / p.annual; }); }
    const by = Object.fromEntries(places.map(p => [p.code, p]));
    cur = { by, h, pot, home: by[S.home] || places[0] };
    const home = by[S.home] || places[0];
    const at = placeOf(S.place, by, pot, h.rate) || home;

    // your number, for the chosen place
    const spend = at.annual, number = Calc.number({ spend, rate: h.rate }), prog = Calc.progress(pot, number) || 0;
    Object.assign(cur, { at, spend, number });
    const opts = [home, ...(at !== home ? [at] : [])];
    $('numFor').innerHTML = opts.map(p => `<button type="button" role="radio" data-c="${esc(p.key || p.code)}" aria-checked="${p === at}"><span aria-hidden="true">${flag(p.code)}</span>${esc(placeLabel(p))}</button>`).join('') +
      '';
    // quick picks: well-known places with city prices, each showing what a month there costs you
    const hubNames = (window.FREEDOM_HUBS || []).map(x => x.code + '|' + x.city);
    const picks = CITY.filter(c => c.local_usd && by[c.code] && c.code !== home.code && sensible(c.code, c.city) && hubNames.includes(c.code + '|' + c.city))
      .map(c => placeOf(cityKey(c, 'local'), by, pot, h.rate)).filter(p => p && p.key !== at.key)
      .sort((a, b) => hubNames.indexOf(a.code + '|' + a.country) - hubNames.indexOf(b.code + '|' + b.country))
      .filter((p, i, a) => a.findIndex(q => q.code === p.code) === i); // one per country
    const regionOf = p => (by[p.code] && by[p.code].region) || p.code, spread = picks.filter((p, i, a) => a.findIndex(q => regionOf(q) === regionOf(p)) === i);
    picks.splice(0, picks.length, ...spread.concat(picks.filter(p => !spread.includes(p))).slice(0, 4)); // a mix of regions first
    $('numTry').innerHTML = `<span class="nt-k">Or try</span>${picks.map(p => `<button type="button" class="nt-c" data-k="${esc(p.key)}" style="--h:${covColour()(p.coverage)}"><span class="nt-f" aria-hidden="true">${flag(p.code)}</span><span class="nt-n">${esc(p.country)}<small>${money(p.monthly)}/mo</small></span></button>`).join('')}
      <button type="button" class="nt-map" id="numPick">${I('globe', 16)}<span>Pick on the map</span></button>`;
    $('numBig').textContent = money(number);
    const where = at.isCity ? (at.mode === 'expat' ? `an expat-style life in ${esc(at.country)}` : `${HH[S.hh]} in ${esc(at.country)}`) : `${HH[S.hh]} in ${esc(at.code === 'GB' ? 'the UK' : at.country)}`;
    const placeName = at.isCity ? esc(at.country) : esc(theName(at.code, at.country)), lifeTxt = life !== 1 ? ` (${S.life}, ${Math.round(life * 100)}% of the usual)` : '';
    $('numSub').innerHTML = S.spend > 0
      ? `${money(spend / 12)} a month: your own spending${lifeTxt}${at.code === S.home && !at.isCity ? '' : ` at ${at.mode === 'expat' ? 'expat-style ' : ''}prices in ${placeName}`}. Your pot needs ${trim(1 / h.rate)} times a year of that.`
      : `${money(spend / 12)} a month is typical for ${where}${lifeTxt}. Your pot needs ${trim(1 / h.rate)} times a year of that.`;
    $('numFill').style.width = Math.max(prog > 0 ? 1.5 : 0, prog * 100) + '%';
    $('numPct').textContent = pct(prog);
    $('numGo').textContent = prog >= 1 ? 'You have your number' : `${money(number - pot)} to go`;
    const yt = Calc.yearsToNumber(pot, number, S.monthly || 0, growth());
    const yr = yt.status === 'on-track' ? Calc.yearAt(yt.months) : null;
    // the answer in one line, for the place you picked (home unless you chose another)
    const inWhere = at.isCity ? at.country : theName(at.code, at.country);
    Object.assign(cur, { prog, yt, yr, inWhere }); // the share cards use the same answer as the page
    // FIRE levels (Safety net ... Fat FIRE) for the journey card and the chart's milestone markers (journey.js)
    cur.levels = Calc.milestones({ pot, annual: spend, rate: h.rate, monthly: S.monthly || 0, growth: growth(), age: S.ageY > 0 ? S.ageY : null, coastAt: 60 });
    // the major hubs (Calc.MAJOR_HUBS), living like a local, priced for your plan: which ones your pot already pays for (journey.js)
    const hubs = Calc.MAJOR_HUBS.map(([code, name, note]) => { const c = CITY.find(x => x.code === code && x.city === name), p = c && sensible(code, name) ? placeOf(cityKey(c, 'local'), by, pot, h.rate) : null; return p && Object.assign(p, { note }); })
      .filter(Boolean).map(p => ({ key: p.key, code: p.code, city: p.country, annual: p.annual, note: p.note }));
    cur.cities = Calc.cityUnlocks(hubs, { pot, rate: h.rate, monthly: S.monthly || 0, growth: growth() });
    // what the city costs depend on: a change here is a new plan, not a new unlock
    cur.citySig = [S.rate, S.hh, S.life, Math.round(S.spend || 0), S.spend > 0 ? S.home : ''].join('|');
    $('ansBig').innerHTML = yt.status === 'reached' ? `You could stop working <span class="yr">now</span> in ${esc(inWhere)}.`
      : yt.status === 'on-track' ? `Work becomes optional around <span class="yr">${yr}</span> in ${esc(inWhere)}.`
      : (S.monthly || 0) > 0 ? `At this pace, work stays a must in ${esc(inWhere)} for 100+ years.`
      : `Add what you save each month to see when work becomes optional in ${esc(inWhere)}.`;
    // ...and where it happens sooner: the top of the departures board (living like a local), if it beats that
    const atYrs = yt.status === 'reached' ? 0 : yt.status === 'on-track' ? yt.months / 12 : Infinity;
    const alts = boardRows(by, pot, h.rate, 'local').filter(r => r.key !== at.key), alt = alts[0], nowN = alts.filter(r => r.st === 'now').length;
    $('ansOr').innerHTML = !alt || !(alt.yrs < atYrs) ? ''
      : alt.st === 'now' ? `You could already stop in <b>${nowN} ${nowN === 1 ? 'city' : 'cities'}</b> on the board, like ${esc(alt.country)}, ${esc(nameOf(alt.code))}, where life costs ${money(alt.monthly)} a month.`
      : `Or around <b>${alt.dep}</b> in ${esc(alt.country)}, ${esc(nameOf(alt.code))}, where life costs ${money(alt.monthly)} a month.`;
    drawProj(pot, number, yt, inWhere);
    window.FireState = { pot, monthly: S.monthly || 0, annual: spend, rate: h.rate, growth: growth(), g: S.g, number, prog, yt, yr, inWhere, levels: cur.levels, cities: cur.cities, citySig: cur.citySig, cur: S.cur, basis: { place: inWhere, own: S.spend > 0 } };
    document.dispatchEvent(new CustomEvent('fire:render', { detail: window.FireState }));
    const sw = Calc.swrSuccess && Calc.swrSuccess(h.rate, 40);
    $('swr').innerHTML = sw && sw.success != null ? `${I(sw.success >= 0.95 ? 'shield' : 'triangle-alert', 14)}Lasted 40 years in <b>${swrPct(sw.success)}</b> of US history since 1871` : '';

    const freeNow = places.filter(p => p.coverage >= 1);

    const nod = css('--nodata'), cols = covColour();
    paths.attr('fill', d => { const p = by[codeOf(d)]; return p ? cols(p.coverage) : nod; }).classed('sel', d => codeOf(d) === at.code);
    drawCities(by, pot, h.rate, cols);
    $('map').setAttribute('aria-label', `World map: your pot covers ${freeNow.length} of ${places.length} countries. Teal means covered, darker teal covered one and a half times over; orange means short, paler orange further away.`);
    // one ordered scale: a smooth warm ramp while your pot is short of the cost (deeper = closer), then two teal steps
    const n1 = places.filter(p => p.coverage >= 1 && p.coverage < 1.5).length, n2 = places.filter(p => p.coverage >= 1.5).length;
    const ctry = n => `${n}<span class="lg-w"> ${n === 1 ? 'country' : 'countries'}</span>`;
    $('legend').innerHTML = `<div class="lg-scale" aria-label="Colour key: how much of the cost of living there your pot pays">
        <div class="lg-s lg-short"><i style="background:linear-gradient(90deg,${[0, .25, .5, .75, .999].map(v => cols(v)).join(',')})"></i><span>Short of your costs</span><small class="lg-ticks num" aria-hidden="true"><b>0%</b><b>25%</b><b>50%</b><b>75%</b><b>100%</b></small></div>
        <div class="lg-s lg-cut"><i style="--h:var(--ramp3)"></i><span>Covered</span><small class="num">${ctry(n1)}</small></div>
        <div class="lg-s"><i style="--h:var(--ramp4)"></i><span>1.5× or more</span><small class="num">${ctry(n2)}</small></div>
      </div>
      <span class="lg-nod"><i style="--h:var(--nodata)"></i>No data</span>`;
    const tip = (ev, d) => {
      const p = by[codeOf(d)], t = $('tip');
      t.innerHTML = p ? `<b>${flag(p.code)} ${esc(p.country)}</b><span class="chip" style="--h:${cols(p.coverage)}">${pct(Math.min(p.coverage, 9.99))} covered</span><br>${money(p.monthly)} a month for ${HH[S.hh]}<br>Number here: ${compact(p.annual / h.rate)}`
        : `<b>${esc(d.properties.name)}</b>No cost data`;
      t.style.display = 'block'; t.style.left = Math.max(8, Math.min(ev.clientX + 16, innerWidth - 260)) + 'px'; t.style.top = (ev.clientY + 16) + 'px';
    };
    paths.on('mousemove', tip).on('mouseleave', () => { $('tip').style.display = 'none'; })
      .on('click', (ev, d) => { const c = codeOf(d); if (by[c]) { $('tip').style.display = 'none'; openCountry(c, d); } });

    $('srcLine').innerHTML = `Data: <a href="${esc(col.url)}" rel="noopener" target="_blank">${esc(col.source)}</a> (${esc(col.licence)}, ${esc(col.fetched)}), World Bank and Eurostat price levels (CC BY 4.0${col.blend && col.blend.prices_checked ? ', ' + esc(col.blend.prices_checked) : ''}), WhereNext city prices (CC BY 4.0), BEA metro price levels (public domain), UN ICSC staff price index (December 2025), ONS Wealth and Assets Survey (2020 to 2022); exchange rates from ${esc(fx.source)}; map from Natural Earth (public domain); places left out of suggestions: UK Foreign Office travel advice (Open Government Licence, ${esc((LIV.fcdo || {}).checked || '')}) and the UN ICSC hardship classification of cities.`;
    drawBoard(by, pot, h); drawCompare(by, pot, h); drawBank(by, pot, h, home, at); drawStand(pot); drawWays(pot, h, at, yt); unlockCheck(places, pot); drawMine(life);
    if (openCode) fillCountry();
    try { history.replaceState(null, '', '#' + hashOf()); } catch (e) { /* file:// */ }
  }
  const hashOf = (noPot) => new URLSearchParams(Object.assign(noPot ? {} : { pot: Math.round(S.pot || 0) }, { m: Math.round(S.monthly || 0), home: S.home, hh: S.hh, r: S.rate, g: S.g }, S.place ? { at: S.place } : {})).toString();


  // ---------- your pot, year by year: what you put in, what growth adds, and the year it crosses your number ----------
  // Two stacked areas (paid in, then growth on top) against one dashed line (your number). Built with the same sums as
  // the answer (Calc.potAfter, monthly compounding at S.g% a year above inflation, saving added at each month's end), so
  // the crossing always lands on the answer's year. Hover or tap for any year; a table view sits underneath.
  let projArgs = null;
  function drawProj(pot, number, yt, where) {
    projArgs = [pot, number, yt, where];
    const svg = d3.select('#projSvg'), box = $('projBox'), W = Math.max(280, box.clientWidth || 600), H = W < 520 ? 210 : 240;
    const S0 = S.monthly || 0, g = growth(), now = new Date();
    const reachY = yt.status === 'on-track' ? yt.months / 12 : yt.status === 'reached' ? 0 : null;
    // show the wait plus a little after it (at least 10 years, at most 60); with no date, 30 years of the path you're on
    const span = Math.min(60, Math.max(10, reachY != null ? Math.ceil(reachY * 1.15 + 2) : 30));
    const pts = d3.range(0, span + 1).map(y => {
      const total = Calc.potAfter(pot, S0, g, y * 12), paid = pot + S0 * 12 * y;
      return { y, year: now.getFullYear() + y, total, paid: Math.min(paid, total), growth: Math.max(0, total - paid) };
    });
    const m = { t: 14, r: W < 520 ? 12 : 18, b: 26, l: W < 520 ? 44 : 54 };
    const x = d3.scaleLinear([0, span], [m.l, W - m.r]);
    const top = Math.max(number * 1.12, d3.max(pts, d => d.total) * 1.04, 1);
    const yS = d3.scaleLinear([0, top], [H - m.b, m.t]).nice(4);
    svg.attr('viewBox', `0 0 ${W} ${H}`).attr('width', W).attr('height', H).selectAll('*').remove();
    const ticks = yS.ticks(4);
    // recessive grid and axes: hairlines, text in the secondary ink
    svg.append('g').attr('class', 'pj-grid').selectAll('line').data(ticks).join('line')
      .attr('x1', m.l).attr('x2', W - m.r).attr('y1', d => yS(d)).attr('y2', d => yS(d));
    svg.append('g').attr('class', 'pj-ax').selectAll('text').data(ticks).join('text')
      .attr('x', m.l - 8).attr('y', d => yS(d) + 4).attr('text-anchor', 'end').text(d => d === 0 ? '0' : compact(d));
    const xt = x.ticks(W < 520 ? 4 : 6).filter(t => Number.isInteger(t));
    svg.append('g').attr('class', 'pj-ax').selectAll('text').data(xt).join('text')
      .attr('x', d => x(d)).attr('y', H - 6).attr('text-anchor', (d, i) => i === 0 ? 'start' : 'middle').text(d => d === 0 ? 'Now' : now.getFullYear() + d);
    // stacked areas, a 2px gap of surface between them, 2px lines on each top edge
    const paidA = d3.area().x(d => x(d.y)).y0(yS(0)).y1(d => yS(d.paid)).curve(d3.curveMonotoneX);
    const growA = d3.area().x(d => x(d.y)).y0(d => yS(d.paid)).y1(d => yS(d.total)).curve(d3.curveMonotoneX);
    const line = k => d3.line().x(d => x(d.y)).y(d => yS(d[k])).curve(d3.curveMonotoneX);
    svg.append('path').datum(pts).attr('class', 'pj-a paid').attr('d', paidA);
    svg.append('path').datum(pts).attr('class', 'pj-a grow').attr('d', growA);
    svg.append('path').datum(pts).attr('class', 'pj-gap').attr('d', line('paid'));
    svg.append('path').datum(pts).attr('class', 'pj-l paid').attr('d', line('paid'));
    svg.append('path').datum(pts).attr('class', 'pj-l grow').attr('d', line('total'));
    // your number: one dashed line, labelled directly
    const ny = yS(number);
    svg.append('line').attr('class', 'pj-goal').attr('x1', m.l).attr('x2', W - m.r).attr('y1', ny).attr('y2', ny);
    svg.append('text').attr('class', 'pj-goal-t').attr('x', m.l + 6).attr('y', ny - 7).attr('text-anchor', 'start').text(`Your number in ${where}: ${compact(number)}`);
    // the crossing: a marker on the line with the year beside it
    if (reachY != null && reachY > 0) {
      const cx = x(reachY);
      svg.append('line').attr('class', 'pj-drop').attr('x1', cx).attr('x2', cx).attr('y1', ny).attr('y2', H - m.b);
      svg.append('circle').attr('class', 'pj-dot').attr('cx', cx).attr('cy', ny).attr('r', 5);
      const yr = Calc.yearAt(yt.months), right = cx < W - 90;
      svg.append('text').attr('class', 'pj-yr').attr('x', cx + (right ? 9 : -9)).attr('y', ny + 18).attr('text-anchor', right ? 'start' : 'end').text(yr);
    }
    // FIRE levels still to come (not FIRE itself, marked above): a small badge on the pot line where each is reached
    const LV = window.FireJourney ? FireJourney.LEVELS : {};
    (cur.levels || []).filter(l => l.id !== 'fire' && l.months > 0 && isFinite(l.months) && l.months / 12 <= span && LV[l.id]).forEach((l, i) => {
      const lx = x(l.months / 12), ly = yS(Calc.potAfter(pot, S0, g, l.months)), up = i % 2 === 0;
      const gm = svg.append('g').attr('class', 'pj-lv lv-' + l.id);
      gm.append('line').attr('x1', lx).attr('x2', lx).attr('y1', ly).attr('y2', ly + (up ? -22 : 22));
      gm.append('circle').attr('cx', lx).attr('cy', ly).attr('r', 4);
      gm.append('text').attr('x', lx).attr('y', ly + (up ? -27 : 34)).attr('text-anchor', lx > W - 70 ? 'end' : lx < m.l + 40 ? 'start' : 'middle').text(LV[l.id].name);
    });
    // hover layer: crosshair + tooltip on any year, the hit target is the whole plot
    const hov = svg.append('g').attr('class', 'pj-hov').style('display', 'none');
    hov.append('line').attr('y1', m.t).attr('y2', H - m.b);
    hov.append('circle').attr('class', 'h-g').attr('r', 4.5); hov.append('circle').attr('class', 'h-p').attr('r', 4.5);
    const tip = $('projTip');
    const show = ev => {
      const [mx] = d3.pointer(ev, svg.node()); // already in the chart's own units (viewBox)
      const d = pts[Math.max(0, Math.min(span, Math.round(x.invert(mx))))], px = x(d.y);
      hov.style('display', null); hov.select('line').attr('x1', px).attr('x2', px);
      hov.select('.h-g').attr('cx', px).attr('cy', yS(d.total)); hov.select('.h-p').attr('cx', px).attr('cy', yS(d.paid));
      const pctN = number > 0 ? d.total / number : 1;
      tip.innerHTML = `<b>${d.y === 0 ? 'Now' : d.year}</b><span class="tot">Your pot<em class="num">${money(d.total)}</em></span><span><i class="k paid"></i>You put in<em class="num">${money(d.paid)}</em></span><span><i class="k growl"></i>Growth<em class="num">${money(d.growth)}</em></span><small>${pctN >= 1 ? 'Past your number' : pct(pctN) + ' of your number'}</small>`;
      tip.hidden = false;
      const bw = box.clientWidth, left = px / W * bw;
      tip.style.left = Math.max(0, Math.min(bw - tip.offsetWidth, left + (left > bw / 2 ? -tip.offsetWidth - 12 : 12))) + 'px';
    };
    svg.append('rect').attr('class', 'pj-hit').attr('x', m.l).attr('y', 0).attr('width', W - m.l - m.r).attr('height', H)
      .on('pointermove', show).on('pointerdown', show).on('pointerleave', () => { hov.style('display', 'none'); tip.hidden = true; });
    // what it says, in words, for screen readers and the legend line
    const last = pts[pts.length - 1], growShare = last.total > 0 ? last.growth / last.total : 0;
    svg.attr('aria-label', `Your pot over the next ${span} years: ${money(last.total)} by ${last.year}, of which ${pct(growShare)} is growth. ` +
      (reachY > 0 ? `It reaches your number of ${money(number)} in ${Calc.yearAt(yt.months)}.` : reachY === 0 ? 'It is already past your number.' : 'It does not reach your number in this time.'));
    $('projNote').innerHTML = reachY != null && reachY > 0
      ? `By ${Calc.yearAt(yt.months)} you'll have put in <b>${money(pot + S0 * yt.months)}</b>; growth adds the other <b>${money(Math.max(0, number - pot - S0 * yt.months))}</b>.`
      : reachY === 0 ? 'Your pot is already past your number here.' : S0 > 0 ? `At this pace your pot doesn't reach your number within ${span} years.` : 'Add what you save each month to see the path to your number.';
    $('projTbl').innerHTML = `<table><thead><tr><th scope="col">Year</th><th scope="col">You put in</th><th scope="col">Growth</th><th scope="col">Your pot</th></tr></thead><tbody>${pts.filter(d => d.y % 5 === 0 || d.y === span).map(d => `<tr><th scope="row">${d.y === 0 ? 'Now' : d.year}</th><td class="num">${money(d.paid)}</td><td class="num">${money(d.growth)}</td><td class="num">${money(d.total)}</td></tr>`).join('')}</tbody></table>`;
    $('projG').textContent = S.g + '%';
  }
  let projRz = 0;
  addEventListener('resize', () => { clearTimeout(projRz); projRz = setTimeout(() => { if (projArgs) drawProj(...projArgs); }, 120); });

  // ---------- the score ring: fills and shifts colour from red through amber to green as it counts up;
  // at 100 it "charges": a flash, two shock waves and a burst of sparks, then it stays lit in green ----------
  const hueAt = v => Math.round(138 * Math.pow(Math.min(100, Math.max(0, v)) / 100, 1.6)); // red, orange, amber, then green near the top
  const colAt = v => `hsl(${hueAt(v)} 85% ${v >= 100 ? 36 : 44}%)`;
  let pendingScore = null;
  function paintRing(v) {
    const arc = $('scoreArc'), C = 2 * Math.PI * 50, c = colAt(v);
    arc.style.strokeDasharray = C; arc.style.strokeDashoffset = C * (1 - Math.min(100, v) / 100);
    arc.style.stroke = c; arc.style.setProperty('--arc', c);
    $('ringWrap').style.setProperty('--arc', c);
    $('scoreN').textContent = Math.round(v);
  }
  function charge(on) {
    const w = $('ringWrap');
    if (!on) { w.classList.remove('charged', 'charging'); $('fullMsg').textContent = ''; return; }
    if (w.classList.contains('charged')) return;
    $('sparks').innerHTML = Array.from({ length: 14 }, (_, i) => `<i style="--a:${i * (360 / 14)}deg;--d:${(i % 3) * 40}ms"></i>`).join('');
    w.classList.add('charged', 'charging');
    $('fullMsg').innerHTML = `${I('zap', 15)}Fully charged`;
    setTimeout(() => w.classList.remove('charging'), 1600);
  }
  function animateScore(to) {
    $('scoreN').classList.toggle('w3', to >= 100);
    const card = document.querySelector('.score');
    if (card.classList.contains('rv') && !card.classList.contains('in')) { pendingScore = to; return; } // starts when it scrolls into view
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = lastScore == null ? 0 : lastScore; lastScore = to;
    if (to < 100) charge(false);
    if (reduce || from === to) { paintRing(to); if (to >= 100) charge(true); return; }
    const t0 = performance.now(), dur = 500 + Math.min(900, Math.abs(to - from) * 12);
    const step = t => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      paintRing(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step); else if (to >= 100) charge(true);
    };
    requestAnimationFrame(step);
  }
  window.__afkScoreIn = () => { if (pendingScore != null) { const s = pendingScore; pendingScore = null; animateScore(s); } };

  // ---------- country screen: costs up close ----------
  const X = window.FREEDOM_EXTRAS || {};
  const usd2gbp = v => v * (fx.rates.GBP / fx.rates.USD);
  const ITEMS = [['rent1_centre', 'Rent, 1 bed, centre', 'house'], ['rent1_out', 'Rent, 1 bed, outside centre', 'house'], ['rent3_centre', 'Rent, 3 bed, centre', 'building-2'],
    ['rent3_out', 'Rent, 3 bed, outside centre', 'building-2'], ['bills', 'Bills: power, heat, water', 'zap'], ['internet', 'Home internet', 'wifi'], ['mobile', 'Mobile plan', 'smartphone'],
    ['transit', 'Monthly transport pass', 'tram-front'], ['gym', 'Gym membership', 'dumbbell'], ['coffee', 'A coffee', 'coffee']];
  const TAXW = { none: ['green', 'No income tax'], exempt: ['green', 'Foreign gains tax-free'], conditional: ['yellow', 'Foreign gains tax-free, with conditions'], remittance: ['yellow', 'Taxed only if brought in'], flat: ['yellow', 'Flat-tax option'], taxed: ['orange', 'Foreign gains taxed'] };
  let cityIdx = 0;

  function openCountry(code, feature, cityName) {
    const p = cur.by[code]; if (!p) return;
    openCode = code; cityIdx = Math.max(0, citiesOf(code).findIndex(c => c.city === cityName));
    const f = feature || feat.find(x => codeOf(x) === code);
    paths.classed('dim', d => codeOf(d) !== code).classed('focus', d => codeOf(d) === code);
    if (f) flyTo(f, 750);
    fillCountry();
    setTimeout(() => { if (openCode === code && !$('cdlg').open) $('cdlg').showModal(); }, f && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 520 : 0);
  }
  function closeCountry() {
    openCode = null; paths.classed('dim', false).classed('focus', false); flyHome(650);
    if ($('cdlg').open) $('cdlg').close();
  }
  const SRC = { wherenext: 'WhereNext estimate', worldbank: 'World Bank prices', eurostat: 'Eurostat prices', cities: 'Local rent and bills', income: 'Estimated from income' };
  const AGREE = { close: ['Sources agree', 'ok'], rough: ['Roughly agree', 'mid'], wide: ['Sources differ', 'far'] };
  function costBlock(p) {
    // the UK is the baseline every other country is priced against, so its "sources" are one figure, not four that agree
    if (p.code === 'GB') return `<div class="cd-k">${I('layers', 15)}Monthly cost: the baseline</div>
      <p class="cd-note">Every other country is priced against the UK. This figure is WhereNext's, from World Bank price levels. Checked against the ONS: a one-person household spent ${money(1937)} a month in April 2024 to March 2025 (all homes, owners included), and renting a one-bedroom (${money(1145)} a month in October 2026) puts a renter nearer ${money(2700)}.</p>`;
    const est = p.est || {}, keys = Object.keys(SRC).filter(k => est[k] > 0);
    if (!keys.length || !(p.monthly_usd > 0)) return '';
    const k = p.monthly / p.monthly_usd, g = v => v * k; // USD a month -> pounds a month for this household
    const lo = Math.min(...keys.map(x => est[x])), hi = Math.max(...keys.map(x => est[x])), mid = p.monthly_usd;
    const pad = Math.max(mid * 0.12, (hi - lo) * 0.18), a = lo - pad, b = hi + pad, at = v => ((v - a) / (b - a) * 100).toFixed(2);
    const ag = AGREE[p.agree];
    const head = `<div class="cd-k">${I('layers', 15)}Monthly cost, ${keys.length > 1 ? keys.length + ' sources' : 'one source'}${ag ? `<span class="cc-agree ${ag[1]}">${ag[0]}</span>` : ''}</div>`;
    if (keys.length < 2) return head + `<p class="cd-note">${keys[0] === 'income' ? `There's no recent, reliable price survey for ${esc(p.country)}, so this is estimated from what people earn there: countries with similar incomes tend to have similar prices.` : `Only ${keys[0] === 'wherenext' ? 'WhereNext' : keys[0] === 'worldbank' ? 'the World Bank' : 'Eurostat'} covers ${esc(p.country)} so far, so this is that estimate alone.`}</p>`;
    const order = keys.slice().sort((x, y) => est[x] - est[y]);
    return head + `<div class="cc-strip" role="img" aria-label="Estimates from ${money(g(lo))} to ${money(g(hi))} a month; middle ${money(g(mid))}">
        <span class="cc-range" style="left:${at(lo)}%;width:${(at(hi) - at(lo)).toFixed(2)}%"></span>
        ${order.map((x, i) => `<span class="cc-dot" style="left:${at(est[x])}%;--i:${i}" title="${SRC[x]}: ${money(g(est[x]))}"></span>`).join('')}
        <span class="cc-mid" style="left:${at(mid)}%"><b class="num">${money(g(mid))}</b></span>
      </div>
      <div class="cc-list">${order.map(x => `<div class="cc-row"><span class="cc-pip"></span><span>${SRC[x]}</span><b class="num">${money(g(est[x]))}</b></div>`).join('')}</div>
      <p class="cd-note">We use the middle value${keys.length === 2 ? ' (the average of the two)' : ''}. Each source prices the same UK budget in ${esc(p.country)}.</p>`;
  }
  // ---------- a month in a city: how your pot's monthly pay splits across real local prices ----------
  function monthIn(wn, name) {
    const it = wn.items, g = k => it[k] != null ? usd2gbp(it[k]) : null;
    const rent = g('rent1_out') != null ? g('rent1_out') : g('rent3_out') != null ? g('rent3_out') * 0.6 : null;
    if (rent == null) return '';
    const pay = cur.pot * cur.h.rate / 12;
    const parts = [['Rent', rent, '#257de0', 'house'], ['Bills', g('bills') || 0, '#f47230', 'zap'], ['Internet and phone', (g('internet') || 0) + (g('mobile') || 0), '#00b894', 'wifi'],
      ['Transport', g('transit') || 0, '#f2a600', 'tram-front'], ['Gym', g('gym') || 0, '#ee7fac', 'dumbbell']].filter(x => x[1] > 0);
    const fixed = parts.reduce((a, x) => a + x[1], 0), left = pay - fixed, total = Math.max(pay, fixed);
    const coffee = g('coffee'), cups = coffee && left > 0 ? left / 30.4 / coffee : 0;
    return `<div class="mi">
      <div class="mi-h"><b>A month in ${esc(name)} on your pot</b><span>${money(pay)} a month</span></div>
      <div class="mi-bar" role="img" aria-label="${parts.map(x => x[0] + ' ' + money(x[1])).join(', ')}${left > 0 ? ', left over ' + money(left) : ''}">${parts.map(x => `<i style="flex:${x[1] / total};--c:${x[2]}" title="${x[0]}: ${money(x[1])}"></i>`).join('')}${left > 0 ? `<i class="left" style="flex:${left / total}" title="Left over: ${money(left)}"></i>` : ''}</div>
      <div class="mi-keys">${parts.map(x => `<span><i style="--c:${x[2]}"></i>${x[0]} <b>${money(x[1])}</b></span>`).join('')}${left > 0 ? `<span><i class="left"></i>Left for food and fun <b>${money(left)}</b></span>` : ''}</div>
      <p class="mi-say">${left > 0 ? `${I('coffee', 15)}<span>After a 1-bed flat, bills and a gym, you'd still have <b>${money(left)}</b> a month: about <b>${Math.round(cups)} coffees a day</b>${cups > 6 ? ' (or proper dinners out)' : ''}.</span>`
        : `${I('triangle-alert', 15)}<span>Your pot covers <b>${Math.round(pay / fixed * 100)}%</b> of rent and bills here. ${money(fixed - pay)} a month short.</span>`}</p>
    </div>`;
  }
  function fillCountry() {
    const code = openCode, p = cur.by[code], h = cur.h, pot = cur.pot; if (!p) return;
    const num = p.annual / h.rate, cov = p.coverage, yt = Calc.yearsToNumber(pot, num, S.monthly || 0, growth());
    const col = covColour()(cov); // the same colour as this country on the map
    $('cFlag').textContent = flag(code);
    $('cName').textContent = p.country;
    $('cSub').textContent = `${HH[S.hh][0].toUpperCase() + HH[S.hh].slice(1)}, taking ${trim(S.rate)}% a year`;
    $('cHero').innerHTML = `<div class="cd-ring" style="--c:${col};--p:${Math.min(100, cov * 100)}"><b class="num">${pct(Math.min(cov, 9.99))}</b><small>covered</small></div>
      <div class="cd-stats">
        <div><small>Typical monthly cost</small><b class="num">${money(p.monthly)}</b></div>
        <div><small>Your number here</small><b class="num">${money(num)}</b></div>
        <div><small>Your pot pays</small><b class="num">${money(pot * h.rate / 12)}<span> a month</span></b></div>
        <div><small>${cov >= 1 ? 'Status' : 'You get there'}</small><b>${cov >= 1 ? 'Covered today' : yt.status === 'on-track' ? esc(yt.label) : (S.monthly || 0) > 0 ? '100+ years' : 'Add a monthly amount'}</b></div>
      </div>`;
    // monthly cost: the median of several open estimates, with the range
    $('cCost').innerHTML = costBlock(p);
    // cities: capital first, then by size; living like a local and expat-style, and the full price list where there is one
    const cities = ((X.cities && X.cities.rows) || []).filter(c => c.code === code);
    const cl = citiesOf(code);
    if (cl.length) {
      const ci = Math.min(cityIdx, cl.length - 1), c = cl[ci], wn = cities.find(x => x.city === c.city);
      const L = placeOf(cityKey(c, 'local'), cur.by, cur.pot, cur.h.rate), E = placeOf(cityKey(c, 'expat'), cur.by, cur.pot, cur.h.rate);
      const tile = (P, title, how, empty) => P
        ? `<button type="button" class="cy-t${S.place === P.key ? ' on' : ''}" data-k="${esc(P.key)}"><small>${title}</small><b class="num">${money(P.monthly)}<span>/mo</span></b><em>${how}</em><span class="cy-use">${S.place === P.key ? I('circle-check', 14) + 'Your number' : I('target', 14) + 'Use as my number'}</span></button>`
        : `<div class="cy-t off"><small>${title}</small><b class="num">${empty}</b><em>${how}</em></div>`;
      const howL = !c.local_how ? 'No city data yet, so the country average' : c.local_how.startsWith('city prices') ? 'Local rent, bills and prices' + (c.local_how.includes('3-bed') ? ' (1-bed rent estimated)' : '') : 'Whole-city price level vs the national average';
      const rows = wn ? ITEMS.filter(([k]) => wn.items[k] != null) : [], max = rows.length ? Math.max(...rows.map(([k]) => wn.items[k])) : 1;
      $('cCities').innerHTML = `<div class="cd-k">${I('map-pin', 15)}Cities<span class="mt-sub">${cl.length === 1 ? 'the capital' : cl.length + ' places'}</span></div>
        ${cl.length > 1 ? `<div class="cd-tabs cy-tabs" role="tablist">${cl.map((x, i) => `<button type="button" role="tab" data-i="${i}" aria-selected="${i === ci}">${x.capital ? I('landmark', 13) : ''}${esc(x.city)}</button>`).join('')}</div>` : ''}
        <div class="cy-head"><b>${esc(c.city)}</b>${c.capital ? '<span class="cy-cap">Capital</span>' : ''}</div>
        <div class="cy-tiles">${tile(L, 'Living like a local', howL, money(p.monthly) + '<span>/mo</span>')}${tile(E, 'Expat-style', 'UN staff price index, rent included', 'No data')}</div>
        ${wn ? monthIn(wn, c.city) : ''}
        ${rows.length ? `<div class="cd-items">${rows.map(([k, w, ic]) => { const g = usd2gbp(wn.items[k]); return `<div class="cd-item"><span class="cd-ic">${I(ic, 15)}</span><span class="cd-w">${w}</span><span class="cd-bar"><i style="width:${Math.max(3, wn.items[k] / max * 100)}%"></i></span><b class="num">${money(g)}${k === 'coffee' ? '' : '<small>/mo</small>'}</b></div>`; }).join('')}</div>
          <p class="cd-note">${esc(wn.city)} prices, ${esc(wn.updated || '')}. Typical prices in pounds, not a quote.</p>`
          : `<p class="cd-note">No item-by-item prices for ${esc(c.city)} yet.</p>`}`;
      $('cCities').querySelectorAll('[role=tab]').forEach(b => b.onclick = () => { cityIdx = +b.dataset.i; fillCountry(); });
      $('cCities').querySelectorAll('.cy-t[data-k]').forEach(b => b.onclick = () => { S.place = S.place === b.dataset.k ? null : b.dataset.k; save(); render(); });
      const sel = $('cCities').querySelector('[role=tab][aria-selected=true]'); if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else $('cCities').innerHTML = `<div class="cd-k">${I('map-pin', 15)}Cities</div><p class="cd-note">No city-level prices for ${esc(p.country)} yet: the monthly cost above is the country average.</p>`;
    // compared with your home country. The price levels are stored relative to the UK (UK = 1), so any home works as a ratio.
    const PC = (X.prices && X.prices.countries) || {}, pr = PC[code], home = cur.home, ph = home ? PC[home.code] : null;
    const bars = [];
    if (home && home.code !== code) {
      if (pr && pr.vs_home > 0 && ph && ph.vs_home > 0) bars.push(['Everyday prices', pr.vs_home / ph.vs_home]);
      const E = pr && pr.eu, H = ph && ph.eu;
      if (E && H) [['food', 'Food'], ['housing', 'Housing'], ['restaurants_hotels', 'Eating out']].forEach(([k, w]) => { if (E[k] && H[k]) bars.push([w, E[k] / H[k]]); });
      if (!bars.length && home.monthly > 0) bars.push(['Living costs', p.monthly / home.monthly]);
    }
    $('cCompare').innerHTML = bars.length ? `<div class="cd-k">${I('scale', 15)}Compared with ${esc(theName(home.code, home.country))}</div><div class="cd-cmp">${bars.map(([w, r]) => `<div class="cd-c"><span>${w}</span><span class="cd-cbar"><i class="${r <= 1 ? 'lo' : 'hi'}" style="width:${Math.min(100, r * 50)}%"></i><em></em></span><b class="num ${r <= 1 ? 'lo' : 'hi'}">${r <= 1 ? Math.round((1 - r) * 100) + '% cheaper' : Math.round((r - 1) * 100) + '% dearer'}</b></div>`).join('')}</div>` : '';
    // facts
    const facts = [], nv = X.nomad && X.nomad.countries && X.nomad.countries[code], tx = X.tax && X.tax.countries && X.tax.countries[code], sf = X.safety && X.safety.countries && X.safety.countries[code];
    if (nv && nv[0]) facts.push(['violet', 'briefcase-business', nv[0].visa, nv[0].min_income_text || (nv[0].duration_months ? nv[0].duration_months + ' months' : '')]);
    if (tx && TAXW[tx.foreign_gains]) facts.push([TAXW[tx.foreign_gains][0], 'landmark', TAXW[tx.foreign_gains][1], tx.summary || '']);
    if (AVOID.has(code)) facts.unshift(['orange', 'triangle-alert', 'The UK advises against travel here', `UK Foreign Office travel advice, ${(LIV.fcdo || {}).checked || ''}. Left out of suggestions on this page.`]);
    else if (!sensible(code)) facts.unshift(['orange', 'triangle-alert', 'Among the hardest places to live', 'UN hardship rating E for its rated city. Left out of suggestions on this page.']);
    if (sf && sf.stability) facts.push([sf.stability.value >= 60 ? 'green' : sf.stability.value >= 35 ? 'yellow' : 'orange', 'shield', `Stability ${Math.round(sf.stability.value)}/100`, sf.rule_of_law ? `Rule of law ${Math.round(sf.rule_of_law.value)}/100 (World Bank, ${sf.stability.year})` : '']);
    $('cFacts').innerHTML = facts.length ? `<div class="cd-k">${I('info', 15)}Good to know</div><div class="cd-facts">${facts.map(([hue, ic, a, b]) => `<div class="cd-fact t-${hue}"><span class="tile sm t-${hue}">${I(ic, 15)}</span><div><b>${esc(a)}</b>${b ? `<small>${esc(b)}</small>` : ''}</div></div>`).join('')}</div>` : '';
    const isNum = (S.place || S.home) === code;
    $('cSet').innerHTML = isNum ? `${I('circle-check', 16)}This is your number` : `${I('target', 16)}Make this my number`;
    $('cSet').disabled = isNum;
    $('cSrc').textContent = `Monthly cost: middle of WhereNext (CC BY 4.0), World Bank and Eurostat price levels, and WhereNext city prices. ${cities.length ? 'City prices: WhereNext (CC BY 4.0) and the sources it names. ' : ''}${pr ? 'Price levels: ' + (X.prices.source || '') + '. ' : ''}${citiesOf(code).length ? 'Cities: ' + window.FREEDOM_CITIES.sources.local + '; expat-style from the ' + window.FREEDOM_CITIES.sources.expat + '. ' : ''}${sf ? 'Stability: World Bank (CC BY 4.0). ' : ''}Money only: not residency or tax advice.`;
  }
  $('cClose').onclick = closeCountry; $('cBack').onclick = closeCountry;
  $('cdlg').addEventListener('close', () => { if (openCode) closeCountry(); });
  $('cdlg').addEventListener('click', e => { if (e.target === $('cdlg')) closeCountry(); });
  $('cSet').onclick = () => { S.place = openCode === S.home ? null : openCode; save(); render(); fillCountry(); };
  $('zIn').onclick = () => svg.transition().duration(350).call(zoom.scaleBy, 1.8);
  $('zOut').onclick = () => svg.transition().duration(350).call(zoom.scaleBy, 1 / 1.8);
  $('zReset').onclick = () => { paths.classed('dim', false).classed('focus', false); flyHome(600); };

  // ---------- end of page: "Want a live tracker?" (once per visitor, and from the header button any time) ----------
  const LIVE_KEY = 'afk-live-seen';
  let tick = null;
  function sparkPath(pts, W, H) {
    const lo = Math.min(...pts), hi = Math.max(...pts), x = i => i / (pts.length - 1) * W, y = v => H - 6 - (v - lo) / (hi - lo || 1) * (H - 14);
    const line = pts.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
    return { line, area: line + ` L ${W} ${H} L 0 ${H} Z` };
  }
  function startMock() {
    // a made-up account that drifts like a live price feed, so the preview feels alive (clearly a demo, no real data)
    let v = 52400, pts = Array.from({ length: 40 }, (_, i) => 51600 + i * 18 + Math.sin(i / 3) * 140), open = 52100;
    const draw = () => { const s = sparkPath(pts, 300, 70); $('lmLine').setAttribute('d', s.line); $('lmArea').setAttribute('d', s.area);
      $('lmBig').textContent = money(v); const d = v - open; const lis = CITY.find(c => c.code === 'PT' && c.city === 'Lisbon'), perDay = lis && lis.local_usd ? usd2gbp(lis.local_usd) / 30.4 : 60, dd = Math.abs(d) / perDay; $('lmDelta').textContent = (d >= 0 ? '+' : '−') + money(Math.abs(d)) + ' today, ' + (d >= 0 ? '' : 'minus ') + (dd >= 1.5 ? Math.round(dd) + ' days' : 'a day') + ' in Lisbon'; $('lmDelta').className = 'lm-delta ' + (d >= 0 ? 'up' : 'down'); };
    draw();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    clearInterval(tick);
    tick = setInterval(() => { v = Math.max(50000, v + (Math.random() - 0.45) * 60); pts = pts.slice(1).concat(v); draw(); $('lmBig').classList.remove('blip'); void $('lmBig').offsetWidth; $('lmBig').classList.add('blip'); }, 1400);
  }
  function openLive() { $('lMsg').textContent = ''; startMock(); if (!$('ldlg').open) $('ldlg').showModal(); try { localStorage.setItem(LIVE_KEY, '1'); } catch (e) { /* private mode */ } }
  function closeLive() { clearInterval(tick); if ($('ldlg').open) $('ldlg').close(); }
  $('liveBtn').onclick = openLive;
  $('lClose').onclick = closeLive; $('lLater').onclick = closeLive;
  $('ldlg').addEventListener('close', () => clearInterval(tick));
  $('ldlg').addEventListener('click', e => { if (e.target === $('ldlg')) closeLive(); });
  $('lGo').onclick = () => { $('lMsg').innerHTML = `${I('sparkles', 14)}Connecting opens on this page soon. Until then, the free desktop app does all of this on your own computer.`; };
  // (it no longer opens by itself at the end of the page: only from the header button)

  // ---------- controls ----------
  function segSet(g, v) { g.querySelectorAll('[role=radio]').forEach(b => { const on = b.dataset.v === v; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; }); }
  function segKeys(g, pick) {
    g.addEventListener('click', e => { const b = e.target.closest('[role=radio]'); if (b) pick(b.dataset.v); });
    g.addEventListener('keydown', e => {
      const bs = [...g.querySelectorAll('[role=radio]')], i = bs.findIndex(b => b.getAttribute('aria-checked') === 'true');
      const n = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!n) return; e.preventDefault(); const b = bs[(i + n + bs.length) % bs.length]; pick(b.dataset.v); b.focus();
    });
  }
  $('hh').querySelectorAll('button').forEach(b => { b.innerHTML = `${I(b.dataset.v === 'single' ? 'user' : b.dataset.v === 'couple' ? 'users' : 'baby', 16)}${HHB[b.dataset.v]}`; });
  segKeys($('hh'), v => { S.hh = v; save(); render(); });
  const homeSel = $('home');
  homeSel.innerHTML = col.rows.slice().sort((a, b) => a.country.localeCompare(b.country)).map(r => `<option value="${r.code}">${flag(r.code)} ${esc(r.country)}</option>`).join('');
  homeSel.value = col.rows.some(r => r.code === S.home) ? S.home : 'GB';
  homeSel.onchange = () => { S.home = homeSel.value; if (S.place === S.home) S.place = null; if (!S.curSet) { S.cur = curFor(S.home); showSyms(); showPot(); showMon(); showSpend(); quickBtns(); } save(); render(); };
  const potIn = $('pot'), monIn = $('monthly');
  // the box hugs the number (field-sizing where supported; otherwise digits are 1ch and separators about 0.35ch)
  const sizePot = () => { if (!potIn.closest('.big') || (window.CSS && CSS.supports('field-sizing', 'content'))) return; /* only a big box hugs its number */ const v = potIn.value; potIn.style.width = Math.max(2, v.replace(/[^0-9]/g, '').length + (v.length - v.replace(/[^0-9]/g, '').length) * 0.35 + 0.15) + 'ch'; };
  const showPot = () => { potIn.value = Math.round(toD(S.pot || 0)).toLocaleString(loc()); sizePot(); };
  const showMon = () => { monIn.value = Math.round(toD(S.monthly || 0)).toLocaleString(loc()); };
  const spIn = $('spend'), ageIn = $('age');
  const showSpend = () => { spIn.value = S.spend > 0 ? Math.round(toD(S.spend)).toLocaleString(loc()) : ''; };
  const showSyms = () => document.querySelectorAll('.cur-sym').forEach(e => { e.textContent = sym(); });
  showPot(); showMon(); showSpend(); showSyms(); ageIn.value = S.ageY > 0 ? S.ageY : '';
  spIn.addEventListener('focus', () => { spIn.value = S.spend > 0 ? String(Math.round(toD(S.spend))) : ''; });
  spIn.addEventListener('input', () => { const v = parseMoney(spIn.value); S.spend = v > 0 ? fromD(v) : 0; save(); render(); });
  spIn.addEventListener('blur', showSpend);
  ageIn.addEventListener('input', () => { const v = parseInt(ageIn.value, 10); S.ageY = v >= 16 && v <= 100 ? v : 0; save(); render(); });
  $('life').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.life = b.dataset.v; save(); render(); });
  $('grow').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.g = +b.dataset.v; save(); render(); });
  $('curSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.cur = b.dataset.v; S.curSet = true; save(); showSyms(); showPot(); showMon(); showSpend(); quickBtns(); render(); });
  potIn.addEventListener('focus', () => { potIn.value = String(Math.round(toD(S.pot || 0))); potIn.select(); });
  potIn.addEventListener('input', () => { sizePot(); const v = parseMoney(potIn.value); if (v != null) { S.pot = fromD(v); save(); render(); } });
  potIn.addEventListener('blur', showPot);
  potIn.addEventListener('keydown', e => { if (e.key === 'Enter') potIn.blur(); });
  monIn.addEventListener('focus', () => { monIn.value = String(Math.round(toD(S.monthly || 0))); monIn.select(); });
  // for live.js, which runs only on the private copy on your own computer (local/server.py): it fills in the pot from
  // Trading 212. Amounts are in pounds, like S.pot.
  window.FirePlay = { setPot: g => { S.pot = Math.max(0, +g || 0); showPot(); save(); render(); }, pot: () => S.pot, money,
    setMonthly: g => { S.monthly = Math.max(0, +g || 0); showMon(); save(); render(); } };
  monIn.addEventListener('input', () => { const v = parseMoney(monIn.value); if (v != null) { S.monthly = fromD(v); save(); render(); } });
  monIn.addEventListener('blur', showMon);
  const quickBtns = () => { if (!$('quick')) return; $('quick').innerHTML = [10000, 50000, 100000, 250000, 500000, 1000000].map(v => `<button type="button" data-v="${v}">${compactD(v)}</button>`).join(''); };
  quickBtns();
  if ($('quick')) $('quick').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.pot = fromD(+b.dataset.v); showPot(); save(); render(); });
  $('rate').value = S.rate;
  $('rate').addEventListener('input', e => { S.rate = +e.target.value; save(); render(); });
  $('numTry').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'numPick') {
      const card = document.querySelector('.mapcard');
      card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
      card.classList.remove('picking'); void card.offsetWidth; card.classList.add('picking');
      clearTimeout(card._t); card._t = setTimeout(() => card.classList.remove('picking'), 4200);
      return;
    }
    S.place = b.dataset.k; save(); render();
  });
  $('numFor').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S.place = b.dataset.c === S.home ? null : b.dataset.c; save(); render(); });
  // "Try another place": the places you can pick, folded under the answer until asked for
  $('tryBtn').onclick = () => { const box = $('tryBox'), open = box.hidden; box.hidden = !open; $('tryBtn').setAttribute('aria-expanded', open); };
  addEventListener('scroll', () => { $('tip').style.display = 'none'; }, { passive: true });
  addEventListener('hashchange', () => { Object.assign(S, fromHash()); clean(); homeSel.value = S.home; showPot(); showMon(); render(); });

  // ---------- share cards: four story-sized images (1080 x 1920), never with an amount on them ----------
  const CW = 1080, CH = 1920, EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji"';
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  // the cards share the page's warm light look: an ivory card, a soft glow behind the main figure, white split-flap tiles
  const CK = { bg: '#fbf7f1', ink: '#1f1a14', ink2: '#5c5248', sun: '#c2410c', teal: '#0f766e', gold: '#a16207' };
  const FD = '-apple-system, "SF Pro Display", Inter, "Segoe UI", sans-serif', FT = '-apple-system, "SF Pro Text", Inter, "Segoe UI", sans-serif';
  function cardBase(ctx, glow) {
    ctx.fillStyle = CK.bg; ctx.fillRect(0, 0, CW, CH);
    const sun = ctx.createRadialGradient(CW / 2, -120, 40, CW / 2, -120, 1100); sun.addColorStop(0, 'rgba(255,170,110,0.55)'); sun.addColorStop(1, 'rgba(255,170,110,0)');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, CW, CH);
    const g = ctx.createRadialGradient(CW / 2, 860, 40, CW / 2, 860, 760); g.addColorStop(0, glow); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
    flapDraw(ctx, 'WHEN CAN I FIRE?', CW / 2, CH - 150, 40, CK.ink, 'center', 'FIRE?');
  }
  function flapDraw(ctx, text, x, y, size, color, align, hi) {
    const w = size * 0.8, gap = size * 0.1, h = size * 1.32, total = text.length * (w + gap) - gap;
    let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    const hiFrom = hi ? text.indexOf(hi) : -1;
    ctx.font = `700 ${size}px "B612 Mono", monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    [...text].forEach((ch, i) => {
      if (ch !== ' ') {
        rr(ctx, cx, y - h / 2, w, h, size * 0.14); ctx.fillStyle = '#ffffff'; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(74,50,26,0.14)'; ctx.stroke();
        ctx.fillStyle = 'rgba(74,50,26,0.04)'; ctx.fillRect(cx + 1, y, w - 2, h / 2 - size * 0.08);
        ctx.fillStyle = hiFrom >= 0 && i >= hiFrom && i < hiFrom + hi.length ? CK.sun : color; ctx.fillText(ch, cx + w / 2, y + size * 0.04);
        ctx.fillStyle = 'rgba(74,50,26,0.12)'; ctx.fillRect(cx, y - 1, w, 2);
      }
      cx += w + gap;
    });
  }
  function textC(ctx, t, y, font, color, x) { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(t, x == null ? CW / 2 : x, y); }
  // text that shrinks until it fits the card (long place names)
  function textFit(ctx, t, y, weight, size, family, color, maxW) {
    let s = size; ctx.font = `${weight} ${s}px ${family}`;
    while (s > 30 && ctx.measureText(t).width > maxW) { s -= 4; ctx.font = `${weight} ${s}px ${family}`; }
    textC(ctx, t, y, ctx.font, color);
  }
  // card 1, the page's answer: the year work becomes optional where you picked, and how much of your number you have
  // (the ring). Never an amount.
  function cardWhen(ctx) {
    const k = Math.min(1, Math.max(0, (cur && cur.prog) || 0)), c = colAt(k * 100), yt = cur && cur.yt;
    const now = yt && yt.status === 'reached', yr = cur && cur.yr, where = (cur && cur.inWhere) || 'the UK';
    cardBase(ctx, `hsla(${hueAt(k * 100)},90%,60%,0.16)`);
    flapDraw(ctx, 'WORK OPTIONAL', CW / 2, 300, 62, CK.ink, 'center');
    ctx.lineCap = 'round'; ctx.lineWidth = 56; ctx.strokeStyle = 'rgba(74,50,26,0.08)'; ctx.beginPath(); ctx.arc(CW / 2, 860, 320, 0, Math.PI * 2); ctx.stroke();
    if (k > 0) { ctx.strokeStyle = c; ctx.shadowColor = 'rgba(74,50,26,0.18)'; ctx.shadowBlur = 24; ctx.beginPath(); ctx.arc(CW / 2, 860, 320, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke(); ctx.shadowBlur = 0; }
    // inside the ring, in the board's own language: a gold split-flap "DEPARTS", the year sized to sit inside the ring, and
    // how far away it is (the ring's inside is about 530px wide)
    flapDraw(ctx, 'DEPARTS', CW / 2, 745, 40, CK.sun, 'center');
    const yrsAway = yt && yt.status === 'on-track' ? Math.ceil(yt.months / 12) : null;
    if (now) textFit(ctx, 'NOW', 925, 800, 170, FD, CK.teal, 480);
    else textFit(ctx, yr ? String(yr) : '100+', 925, 800, 170, FD, CK.ink, 480);
    textC(ctx, now ? 'from today' : yrsAway ? `in ${yrsAway} ${yrsAway === 1 ? 'year' : 'years'}` : 'years at this pace', 1000, `500 40px ${FT}`, CK.ink2);
    textFit(ctx, 'in ' + where, 1360, 800, 90, FD, CK.sun, CW - 160);
    textC(ctx, now ? 'My money could pay my way there for good.' : `I have ${pct(k)} of my number.`, 1480, `500 46px ${FT}`, CK.ink2);
  }
  function cardPass(ctx) {
    const rows = boardRows(cur.by, cur.pot, cur.h.rate, boardMode());
    const pick = (S.place && S.place.includes('|') && rows.find(r => r.key === S.place)) || rows.find(r => r.st !== 'now') || rows[0];
    const homeCap = CITY.find(c => c.code === S.home && c.capital), from = plain(homeCap ? homeCap.city : short(S.home)).replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
    cardBase(ctx, 'rgba(255,190,90,0.16)');
    flapDraw(ctx, 'BOARDING PASS', CW / 2, 280, 62, CK.ink, 'center');
    const x = 90, y = 440, w = CW - 180, h = 1060;
    ctx.save(); ctx.shadowColor = 'rgba(74,50,26,0.22)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 24; rr(ctx, x, y, w, h, 46); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.restore();
    ctx.fillStyle = CK.bg; ctx.beginPath(); ctx.arc(x, y + 700, 44, 0, Math.PI * 2); ctx.arc(x + w, y + 700, 44, 0, Math.PI * 2); ctx.fill();
    ctx.setLineDash([16, 14]); ctx.strokeStyle = 'rgba(74,50,26,0.22)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x + 60, y + 700); ctx.lineTo(x + w - 60, y + 700); ctx.stroke(); ctx.setLineDash([]);
    if (!pick) return;
    const to = plain(pick.country).replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
    ctx.textAlign = 'left'; ctx.fillStyle = CK.ink; ctx.font = `800 140px ${FD}`; ctx.fillText(from, x + 60, y + 220);
    ctx.textAlign = 'right'; ctx.fillText(to, x + w - 60, y + 220);
    ctx.fillStyle = CK.ink2; ctx.font = `500 40px ${FT}`; ctx.textAlign = 'left'; ctx.fillText(homeCap ? homeCap.city : short(S.home), x + 64, y + 300);
    ctx.textAlign = 'right'; ctx.fillText(pick.country, x + w - 64, y + 300);
    ctx.strokeStyle = CK.sun; ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(CW / 2 - 60, y + 80); ctx.lineTo(CW / 2 + 50, y + 80); ctx.moveTo(CW / 2 + 24, y + 58); ctx.lineTo(CW / 2 + 52, y + 80); ctx.lineTo(CW / 2 + 24, y + 102); ctx.stroke();
    const F = [['Passenger', 'Future me'], ['Departs', pick.dep === 'NOW' ? 'Now' : pick.dep], ['Gate', 'FIRE'], ['Seat', trim(S.rate) + '%'], ['Class', boardMode() === 'expat' ? 'Expat' : 'Local'], ['Status', STATUS[pick.st][0]]];
    F.forEach(([k, v], i) => { const fx = x + 64 + [0, 0.38, 0.69][i % 3] * (w - 128), fy = y + 420 + Math.floor(i / 3) * 150;
      ctx.textAlign = 'left'; ctx.fillStyle = CK.ink2; ctx.font = `600 30px ${FT}`; ctx.fillText(k, fx, fy);
      ctx.fillStyle = CK.ink; ctx.font = `800 42px ${FD}`; ctx.fillText(v, fx, fy + 58); });
    let seed = [...pick.country].reduce((a, ch) => a + ch.charCodeAt(0), 7), bx = x + 80;
    ctx.fillStyle = CK.ink;
    while (bx < x + w - 80) { seed = (seed * 9301 + 49297) % 233280; const bw = 4 + (seed % 5) * 3; ctx.fillRect(bx, y + 790, bw, 200); bx += bw + 6 + (seed % 3) * 3; }
    textC(ctx, pick.dep === 'NOW' ? 'Boarding now. See you there.' : 'Departing ' + pick.dep + '. Bags not yet packed.', 1640, `500 44px ${FT}`, CK.ink2);
  }
  function cardWhere(ctx) {
    const rows = boardRows(cur.by, cur.pot, cur.h.rate, 'local'), now = rows.filter(r => r.st === 'now');
    const countries = Object.values(cur.by).filter(p => p.coverage >= 1 && sensible(p.code)).length;
    cardBase(ctx, 'rgba(20,184,166,0.14)');
    flapDraw(ctx, countries ? 'I COULD STOP' : 'NEXT STOP', CW / 2, 300, 62, CK.ink, 'center');
    if (countries) {
      flapDraw(ctx, 'WORKING TODAY IN', CW / 2, 400, 52, CK.ink, 'center');
      textC(ctx, String(countries), 790, `800 330px ${FD}`, CK.teal);
      textC(ctx, countries === 1 ? 'country' : 'countries', 890, `700 64px ${FD}`, CK.ink);
      now.slice(0, 5).forEach((r, i) => { const y = 1060 + i * 100; ctx.font = `72px ${EMOJI}`; ctx.textAlign = 'left'; ctx.fillText(flag(r.code), 230, y);
        ctx.font = `700 54px ${FT}`; ctx.fillStyle = CK.ink; ctx.fillText(r.country, 340, y - 6); });
    } else if (rows[0]) {
      textC(ctx, flag(rows[0].code), 820, `220px ${EMOJI}`, CK.ink);
      textC(ctx, rows[0].country, 1010, `800 100px ${FD}`, CK.ink);
      textC(ctx, 'in ' + rows[0].dep, 1140, `800 124px ${FD}`, CK.sun);
    }
  }
  function cardTime(ctx) {
    const list = (bankCache && bankCache.list) || [];
    cardBase(ctx, 'rgba(20,184,166,0.12)');
    flapDraw(ctx, 'MY POT ALREADY', CW / 2, 300, 62, CK.ink, 'center');
    flapDraw(ctx, 'BUYS', CW / 2, 400, 62, CK.sun, 'center');
    const max = Math.max(1, ...list.map(l => l.yrs));
    list.slice(0, 4).forEach((l, i) => { const y = 640 + i * 250;
      ctx.textAlign = 'left'; ctx.font = `64px ${EMOJI}`; ctx.fillText(flag(l.code), 110, y);
      ctx.font = `700 54px ${FT}`; ctx.fillStyle = CK.ink; ctx.fillText(l.name, 210, y - 4);
      ctx.textAlign = 'right'; ctx.font = `800 84px ${FD}`; ctx.fillStyle = CK.ink; ctx.fillText(l.yrs >= 1 ? Math.floor(l.yrs) + ' yrs' : Math.floor(l.yrs * 12) + ' mo', CW - 110, y + 6);
      rr(ctx, 110, y + 50, CW - 220, 26, 13); ctx.fillStyle = 'rgba(74,50,26,0.08)'; ctx.fill();
      rr(ctx, 110, y + 50, Math.max(26, (CW - 220) * l.yrs / max), 26, 13); const g = ctx.createLinearGradient(110, 0, CW - 110, 0); g.addColorStop(0, '#14b8a6'); g.addColorStop(1, '#0f766e'); ctx.fillStyle = g; ctx.fill(); });
    textC(ctx, 'If I stopped today and spent it all.', 1640, `500 44px ${FT}`, CK.ink2);
  }
  const CARDS = [['when', cardWhen], ['pass', cardPass], ['where', cardWhere], ['time', cardTime]];
  let cardCanvases = [];
  async function buildCards() {
    try { await Promise.all(['800 100px Inter', '700 100px Inter', '500 40px Inter', '700 40px "B612 Mono"'].map(f => document.fonts.load(f))); } catch (e) { /* fall back */ }
    cardCanvases = CARDS.map(([id, draw]) => { const c = document.createElement('canvas'); c.width = CW; c.height = CH; c.dataset.id = id; draw(c.getContext('2d')); return c; });
    $('sCards').replaceChildren(...cardCanvases.map((c, i) => { const f = document.createElement('figure'); f.className = 's-card'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', ['When work is optional', 'Boarding pass', 'Where I could stop', 'Time my pot buys'][i] + ' card'); f.appendChild(c); return f; }));
  }
  const blobOf = c => new Promise(res => c.toBlob(res, 'image/png'));
  $('shareBtn').onclick = async () => { $('sMsg').textContent = ''; if (!$('sdlg').open) $('sdlg').showModal(); await buildCards(); };
  $('sClose').onclick = () => $('sdlg').close();
  $('sdlg').addEventListener('click', e => { if (e.target === $('sdlg')) $('sdlg').close(); });
  $('sSave').onclick = async () => {
    for (const c of cardCanvases) { const b = await blobOf(c), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `when-can-i-fire-${c.dataset.id}.png`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
    $('sMsg').textContent = 'Saved four images.';
  };
  $('sShare').onclick = async () => {
    const url = location.href.split('#')[0] + '#' + hashOf(true), text = cur && cur.yt && cur.yt.status === 'reached' ? `My money could pay my way in ${cur.inWhere} for good. When can you FIRE?`
      : cur && cur.yr ? `Work becomes optional for me around ${cur.yr}. When can you FIRE?` : 'When can you FIRE?';
    try {
      const files = await Promise.all(cardCanvases.map(async c => new File([await blobOf(c)], `when-can-i-fire-${c.dataset.id}.png`, { type: 'image/png' })));
      if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, text, url }); return; }
      if (navigator.share) { await navigator.share({ title: 'When can I FIRE?', text, url }); return; }
      await navigator.clipboard.writeText(text + ' ' + url); $('sMsg').textContent = 'Link copied. Save the images to post them.';
    } catch (e) { if (e && e.name !== 'AbortError') $('sMsg').textContent = text + ' ' + url; }
  };

  // ---------- "Why 4%?": the rule in one line, then every 40-year US retirement since 1871 at your rate ----------
  const RET = window.FREEDOM_RETURNS, Y0 = RET ? +RET.start.slice(0, 4) : 1871, WY = 40;
  function retirements(rate) {
    const R = RET.stock, H = WY * 12, w = rate / 12, out = [];
    for (let s = 0; s + H <= R.length; s += 12) { // a retirement starting each January
      let pot = 1, died = null; const pts = [[0, 1]];
      for (let k = 0; k < H; k++) {
        pot -= w;
        if (pot <= 0) { died = (k + 1) / 12; pts.push([died, 0]); break; }
        pot *= 1 + R[s + k];
        if ((k + 1) % 12 === 0) pts.push([(k + 1) / 12, pot]);
      }
      out.push({ year: Y0 + s / 12, pts, died, end: died == null ? pot : 0 });
    }
    return out;
  }
  const kfmt = v => compact(v);
  function drawWhy() {
    if (!RET || !$('wdlg').open) return;
    const rate = S.rate / 100, pot = cur.pot > 0 ? cur.pot : 250000, take = pot * rate;
    $('wRateT').textContent = trim(S.rate) + '%'; $('wRateOut').textContent = trim(S.rate) + '%'; $('wRate').value = S.rate; fillRange($('wRate'));
    $('wEq').innerHTML = `<div class="w-t"><small>A year of living costs</small><b class="num">${money(cur.spend)}</b></div><span class="w-op">÷</span>
      <div class="w-t"><small>The share you take</small><b class="num">${trim(S.rate)}%</b></div><span class="w-op">=</span>
      <div class="w-t hi"><small>Your number</small><b class="num">${money(cur.number)}</b></div>`;
    $('wEqNote').innerHTML = `That's <b>${trim(1 / rate)} times</b> a year of costs. From a pot of ${money(pot)} you'd take ${money(take)} in year one (${money(take / 12)} a month), then the same amount each year, raised with prices, whatever the market does.`;
    const all = retirements(rate), ok = all.filter(r => r.died == null), bad = all.filter(r => r.died != null);
    const worst = bad.length ? bad.slice().sort((a, b) => a.died - b.died)[0] : all.slice().sort((a, b) => a.end - b.end)[0];
    $('wStat').innerHTML = `<b class="num ${bad.length ? 'warn' : 'good'}">${ok.length} of ${all.length}</b><span>retirements lasted ${WY} years at ${trim(S.rate)}%${bad.length ? `. In ${bad.length}, the money ran out first.` : '. None ran out.'}</span>`;
    const W = 640, Hh = 300, m = { l: 50, r: 14, t: 12, b: 28 }, YM = 3;
    const x = d3.scaleLinear([0, WY], [m.l, W - m.r]), y = d3.scaleLinear([0, YM], [Hh - m.b, m.t]);
    const line = d3.line(d => x(d[0]), d => y(Math.min(d[1], YM * 1.05)));
    const svgW = d3.select('#wChart'); svgW.selectAll('*').remove();
    svgW.append('defs').append('clipPath').attr('id', 'wClip').append('rect').attr('x', m.l).attr('y', m.t - 2).attr('width', W - m.l - m.r).attr('height', Hh - m.t - m.b + 4);
    const gy = svgW.append('g').attr('class', 'w-ax');
    [0, 1, 2, 3].forEach(k => { gy.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(k)).attr('y2', y(k)).attr('class', k === 1 ? 'start' : '');
      gy.append('text').attr('x', m.l - 8).attr('y', y(k) + 4).attr('text-anchor', 'end').text(k ? kfmt(pot * k) : sym() + '0'); });
    [0, 10, 20, 30, 40].forEach(t => gy.append('text').attr('x', x(t)).attr('y', Hh - 8).attr('text-anchor', t ? (t === WY ? 'end' : 'middle') : 'start').text(t ? t + ' yrs' : 'Retire'));
    const g = svgW.append('g').attr('clip-path', 'url(#wClip)');
    g.selectAll('path.ok').data(ok).join('path').attr('class', 'w-l ok').attr('d', r => line(r.pts));
    g.selectAll('path.bad').data(bad).join('path').attr('class', 'w-l bad').attr('d', r => line(r.pts));
    const hiP = g.append('path').attr('class', 'w-l hi').attr('d', line(worst.pts));
    const cur1 = g.append('path').attr('class', 'w-l cur').style('display', 'none');
    const lab = svgW.append('text').attr('class', 'w-lab');
    const label = r => { const last = r.pts[r.pts.length - 1]; lab.attr('x', Math.min(x(last[0]) + 6, W - m.r - 4)).attr('y', Math.max(m.t + 12, y(Math.min(last[1], YM)) - 8)).attr('text-anchor', x(last[0]) > W - 120 ? 'end' : 'start').text('Retired ' + r.year); };
    label(worst);
    const tip = $('wTip'), say = r => r.died != null ? `<b>Retired in ${r.year}</b>Ran out after ${Math.floor(r.died)} years` : `<b>Retired in ${r.year}</b>Lasted ${WY} years, ending with ${money(pot * r.end)} in today's money`;
    const near = (px, py) => { const t = Math.max(0, Math.min(WY, x.invert(px))), v = y.invert(py); let best = null, bd = 1e9;
      all.forEach(r => { const p = r.pts, i = Math.min(p.length - 1, Math.round(t)); if (r.died != null && t > r.died + 0.5) return; const d = Math.abs(Math.min(p[i][1], YM) - v); if (d < bd) { bd = d; best = r; } }); return best; };
    svgW.on('pointermove', ev => { const [px, py] = d3.pointer(ev); const r = near(px, py); if (!r) return;
        cur1.style('display', null).attr('d', line(r.pts)).classed('bad', r.died != null); label(r);
        tip.hidden = false; tip.innerHTML = say(r); const box = $('wChart').getBoundingClientRect(), sc = box.width / W;
        tip.style.left = Math.max(0, Math.min(box.width - tip.offsetWidth, px * sc - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(0, py * sc - tip.offsetHeight - 14) + 'px'; })
      .on('pointerleave', () => { cur1.style('display', 'none'); tip.hidden = true; label(worst); });
    hiP.raise();
    const sw35 = Calc.swrSuccess(0.035, WY), sw = Calc.swrSuccess(rate, WY);
    const facts = [
      ['violet', 'flag', 'Where 4% comes from', 'William Bengen (1994) and the Trinity study (1998) tested real US retirements and found 4% lasted 30 years in nearly all of them.'],
      ['red', 'triangle-alert', worst.died != null ? `Worst start: ${worst.year}` : `Toughest start: ${worst.year}`, worst.died != null ? `Retiring then, the money ran out after ${Math.floor(worst.died)} years. Bad early years hurt most, because you sell low to live.` : `Even the hardest start year ended with ${money(pot * worst.end)} left after ${WY} years.`],
      ['orange', 'globe', 'US history was kind', 'The US was one of the best markets of the last 150 years. Across 17 countries, 4% would always have lasted in only 4 (Pfau, 2010).'],
      ['green', 'shield', 'Safer moves', `Take a little less, or spend less after a bad year. At 3.5%, ${sw35 ? swrPct(sw35.success) : '99.7%'} of 40-year US retirements lasted${sw && rate !== 0.035 ? ` (vs ${swrPct(sw.success)} at ${trim(S.rate)}%, counting every month as a start)` : ''}.`]];
    $('wFacts').innerHTML = facts.map(([hue, ic, a, b]) => `<div class="cd-fact t-${hue}"><span class="tile sm t-${hue}">${I(ic, 15)}</span><div><b>${esc(a)}</b><small>${esc(b)}</small></div></div>`).join('');
  }
  const openWhy = () => { if (!RET) return; if (!$('wdlg').open) $('wdlg').showModal(); drawWhy(); };
  const closeWhy = () => { if ($('wdlg').open) $('wdlg').close(); };
  $('whyBtn').onclick = openWhy; $('wClose').onclick = closeWhy; $('wDone').onclick = closeWhy;
  $('wdlg').addEventListener('click', e => { if (e.target === $('wdlg')) closeWhy(); });
  $('wRate').addEventListener('input', e => { S.rate = +e.target.value; save(); render(); drawWhy(); });

  // "How it's worked out": one step at a time (buttons, dots, arrow keys, swipe)
  const steps = [...document.querySelectorAll('#steps .step')], dots = [...document.querySelectorAll('#stepDots button')];
  let stepAt = 0;
  const goStep = (i, focus) => {
    i = Math.max(0, Math.min(steps.length - 1, i)); if (i === stepAt && !focus) return;
    const back = i < stepAt; stepAt = i;
    steps.forEach((el, k) => { el.hidden = k !== i; el.classList.remove('enter', 'back'); });
    void steps[i].offsetWidth; steps[i].classList.add('enter'); if (back) steps[i].classList.add('back');
    dots.forEach((d, k) => { d.setAttribute('aria-selected', k === i); d.tabIndex = k === i ? 0 : -1; });
    $('stepPrev').disabled = i === 0; $('stepNext').disabled = i === steps.length - 1;
  };
  if (steps.length) {
    goStep(0, true); steps[0].classList.remove('enter');
    $('stepPrev').onclick = () => goStep(stepAt - 1); $('stepNext').onclick = () => goStep(stepAt + 1);
    dots.forEach(d => d.onclick = () => goStep(+d.dataset.i));
    $('steps').addEventListener('keydown', e => { if (e.key === 'ArrowRight') { goStep(stepAt + 1); e.preventDefault(); } if (e.key === 'ArrowLeft') { goStep(stepAt - 1); e.preventDefault(); } });
    let x0 = null;
    $('steps').addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    $('steps').addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) goStep(stepAt + (dx < 0 ? 1 : -1)); x0 = null; });
  }

  // "FIRE": its meaning in a small bubble on hover, keyboard focus or tap, kept inside the screen
  const tip = document.createElement('div'); tip.className = 'fire-tip'; tip.id = 'fireTip'; tip.setAttribute('role', 'tooltip');
  tip.innerHTML = '<b>FIRE</b>Financial Independence, Retire Early: enough invested to live off it for good, so work becomes optional.';
  document.body.appendChild(tip);
  let tipFor = null;
  const showTip = el => { tipFor = el; el.setAttribute('aria-describedby', 'fireTip'); tip.classList.add('on');
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, vw = document.documentElement.clientWidth;
    const below = r.bottom + 10 + h < innerHeight;
    tip.style.left = Math.max(12, Math.min(vw - w - 12, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = (below ? r.bottom + 10 : r.top - h - 10) + 'px'; };
  const hideTip = () => { tip.classList.remove('on'); if (tipFor) tipFor.removeAttribute('aria-describedby'); tipFor = null; };
  document.querySelectorAll('abbr.fire').forEach(el => {
    el.removeAttribute('title'); el.removeAttribute('data-tip');
    el.addEventListener('mouseenter', () => showTip(el)); el.addEventListener('mouseleave', () => { if (document.activeElement !== el) hideTip(); });
    el.addEventListener('focus', () => showTip(el)); el.addEventListener('blur', hideTip);
    el.addEventListener('click', e => { e.preventDefault(); tipFor === el && document.activeElement !== el ? hideTip() : showTip(el); });
  });
  addEventListener('scroll', hideTip, { passive: true }); addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });

  document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = I(el.dataset.icon, +el.dataset.size || 22); });
  render();

  // ---------- scroll reveal: cards rise in once as they come into view (skipped when motion is unwelcome) ----------
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.classList.add('js-reveal');
    const cards = [...document.querySelectorAll('main .panel, details.notes')];
    cards.forEach(c => c.classList.add('rv'));
    document.querySelectorAll('.answers > .panel').forEach((c, i) => c.style.setProperty('--d', (i * 0.12) + 's'));
    // map: each country fades in by its longitude, west to east
    const W = 960; paths.each(function (d) { const c = d3.geoPath(proj).centroid(d); this.style.setProperty('--md', (Math.max(0, c[0]) / W * 0.9).toFixed(2) + 's'); });
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { const el = e.target; el.classList.add('in'); io.unobserve(el); if (el.classList.contains('score')) setTimeout(window.__afkScoreIn, 200); setTimeout(() => el.classList.add('settled'), 1600); } }), { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    cards.forEach(c => io.observe(c));
  }
  // stagger chips that appear inside a card
  const stagger = () => document.querySelectorAll('.where-chips, .lvl, .quick').forEach(g => [...g.children].forEach((ch, i) => ch.style.setProperty('--i', i)));
  stagger(); new MutationObserver(stagger).observe(document.querySelector('main'), { childList: true, subtree: true });
})();
