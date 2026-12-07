// "Your FIRE journey": levels, rings and tiles at the top of the page. Plain DOM, no network requests.
// It listens for 'fire:render' from play.js (your numbers, your number and the FIRE levels from Calc.milestones) and, on the
// private copy that runs on your computer, for 'fire:live' from live.js (your Trading 212 accounts).
// Ideas borrowed and given our own twist: big number tiles and "passive income" (portfolio trackers), milestones along a
// growth chart (planning apps), and activity-style rings that close as you get closer.
(function () {
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const I = (n, s) => (window.FreedomIcons ? FreedomIcons.icon(n, s) : '');
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // what each level means, in plain words; the targets come from Calc.milestones
  const LEVELS = {
    net: { name: 'Safety net', icon: 'umbrella', what: '6 months of living costs' },
    year: { name: 'One year free', icon: 'hourglass', what: 'A full year of living costs' },
    coast: { name: 'Coast FIRE', icon: 'sailboat', what: 'Stop saving: growth alone gets you to your number by 60' },
    half: { name: 'Halfway', icon: 'mountain', what: 'Half of your number' },
    fire: { name: 'FIRE', icon: 'flame', what: 'Your number: work becomes optional' },
    fat: { name: 'Fat FIRE', icon: 'crown', what: '1.5 times your number: room for treats' },
  };
  window.FireJourney = { LEVELS };

  const box = $('journey');
  if (!box) return;
  let st = null, live = null;

  // money in the page's currency, using play.js's own formatter when it's there
  const money = n => (window.FirePlay && FirePlay.money ? FirePlay.money(n) : '£' + Math.round(n).toLocaleString('en-GB'));
  const pct = n => { const v = n * 100; return !(v > 0) ? '0%' : v < 1 ? '<1%' : v >= 99 && v < 100 ? '99%' : Math.round(v) + '%'; };
  const yearOf = months => (window.Calc ? Calc.yearAt(months) : null);
  const whenTxt = l => l.reached ? 'Unlocked' : !isFinite(l.months) ? (l.id === 'coast' ? 'Not before 60' : 'Not on this path') : l.months > 100 * 12 ? 'After ' + yearOf(100 * 12) : String(yearOf(l.months));

  // two rings, like an activity watch: the outer closes as you reach your next level, the inner as you reach your number
  const R1 = 62, R2 = 46, C1 = 2 * Math.PI * R1, C2 = 2 * Math.PI * R2;
  const ringSvg = `<svg viewBox="0 0 160 160" aria-hidden="true">
    <defs><linearGradient id="jG1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7a45"/><stop offset="1" stop-color="#f5507a"/></linearGradient>
    <linearGradient id="jG2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14b8a6"/><stop offset="1" stop-color="#0f766e"/></linearGradient></defs>
    <circle class="jr-t jr-t1" cx="80" cy="80" r="${R1}"/><circle class="jr-a" id="jA1" cx="80" cy="80" r="${R1}" stroke="url(#jG1)" stroke-dasharray="0 ${C1}"/>
    <circle class="jr-t jr-t2" cx="80" cy="80" r="${R2}"/><circle class="jr-a" id="jA2" cx="80" cy="80" r="${R2}" stroke="url(#jG2)" stroke-dasharray="0 ${C2}"/>
  </svg><div class="jr-c"><span class="jr-ico" id="jIco"></span><b class="num" id="jN"></b><small id="jOf"></small></div>`;
  $('jRing').innerHTML = ringSvg;
  const arc = (el, C, p) => { el.setAttribute('stroke-dasharray', `${Math.max(p > 0 ? 0.012 : 0, Math.min(1, p)) * C} ${C}`); };

  function draw() {
    if (!st || !st.levels) return;
    const L = st.levels, done = L.filter(l => l.reached), next = L.find(l => !l.reached), lvl = done.length;
    const cur = done.length ? LEVELS[done[done.length - 1].id] : { name: 'Getting started', icon: 'sprout' };
    const toNext = next ? (next.target > 0 ? st.pot / next.target : 1) : 1;
    arc($('jA1'), C1, toNext); arc($('jA2'), C2, st.prog || 0);
    $('jIco').innerHTML = I(cur.icon, 22);
    $('jN').textContent = lvl;
    $('jOf').textContent = 'of ' + L.length;
    $('jRing').setAttribute('aria-label', `Level ${lvl} of ${L.length}. ${pct(toNext)} of the way to ${next ? LEVELS[next.id].name : 'the top'}, ${pct(st.prog)} of your number.`);
    $('jLvl').innerHTML = `<span class="j-lvl-n">Level ${lvl}</span> ${esc(cur.name)}`;
    $('jNext').innerHTML = next
      ? `Next up: <b>${esc(LEVELS[next.id].name)}</b>. ${esc(money(Math.max(0, next.target - st.pot)))} to go${isFinite(next.months) && next.months <= 1200 ? `, around <b>${yearOf(next.months)}</b>` : ''}.`
      : 'Every level unlocked. Work is optional.';
    $('jLeg').innerHTML = `<span><i class="jl1"></i>${pct(toNext)} to ${next ? esc(LEVELS[next.id].name) : 'done'}</span><span><i class="jl2"></i>${pct(st.prog)} of your number</span>`;

    // four tiles: what you have, what it pays you, when, and how many levels
    const pays = st.pot * st.rate / 12, yrTxt = st.yt.status === 'reached' ? 'Now' : st.yr || '—';
    const liveOn = live && live.rows && live.rows.length;
    const tiles = [
      ['wallet', 'Your pot', money(st.pot), liveOn ? `<span class="j-live-dot"><i></i>Live from Trading 212</span>` : st.monthly > 0 ? `Adding ${esc(money(st.monthly))} a month` : 'Add what you save each month'],
      ['hand-coins', 'Pays you now', money(pays) + '<small>/mo</small>', `For good, at ${+(st.rate * 100).toFixed(1)}% a year. ${pct(st.prog)} of your costs`],
      ['flag', 'Work optional', esc(yrTxt), st.yt.status === 'on-track' ? `In ${esc(st.inWhere)}, ${esc(st.yt.label)} away` : st.yt.status === 'reached' ? `In ${esc(st.inWhere)}` : 'Not on this path yet'],
      ['trophy', 'Levels', `${lvl}<small> of ${L.length}</small>`, next ? `Next: ${esc(LEVELS[next.id].name)}` : 'All unlocked'],
    ];
    $('jTiles').innerHTML = tiles.map(([ic, k, v, sub]) => `<div class="j-tile"><div class="j-tk">${I(ic, 15)}${k}</div><div class="j-tv num">${v}</div><div class="j-ts">${sub}</div></div>`).join('');

    // the path of levels, each with the year you reach it on the path you're on
    $('jTrack').innerHTML = L.map(l => {
      const m = LEVELS[l.id], isNext = l === next;
      return `<li class="j-st${l.reached ? ' on' : ''}${isNext ? ' nx' : ''} lv-${l.id}" title="${esc(m.what)}: ${esc(money(l.target))}">
        <span class="j-b">${I(l.reached ? m.icon : isNext ? m.icon : 'lock', 18)}</span><b>${esc(m.name)}</b><small class="num">${esc(whenTxt(l))}</small></li>`;
    }).join('');
    // the line fills to your last badge, then part of the way to the next, by how far you are between the two targets
    const prevT = lvl ? done[lvl - 1].target : 0, part = next && lvl ? Math.max(0, Math.min(1, (st.pot - prevT) / (next.target - prevT))) : 0;
    $('jTrack').style.setProperty('--n', L.length);
    $('jTrack').style.setProperty('--done', L.length > 1 && lvl ? Math.min(1, (lvl - 1 + part) / (L.length - 1)) : 0);
    drawLive();
    levelUp(lvl, L.length, done.length ? done[done.length - 1] : null);
  }

  // ---------- your accounts side by side: live from Trading 212 on the private copy (live.js), or the accounts you added (accounts.js) ----------
  function drawLive() {
    const el = $('jLive');
    if (!live || !live.rows || !live.rows.length) { el.hidden = true; return; }
    const sum = live.sum || 0, gains = live.rows.filter(r => r.gain != null), gain = gains.reduce((t, r) => t + r.gain, 0);
    const t = live.updated ? new Date(live.updated) : null;
    el.hidden = false;
    el.innerHTML = `<div class="jv-h"><span class="j-live-dot"><i></i>${esc(live.label || 'Live')}</span><span>${live.rows.length > 1 ? 'Your accounts' : 'Your account'}${t && !isNaN(t) ? ' · ' + esc(t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })) : ''}</span>
        ${gains.length ? `<span class="jv-g ${gain >= 0 ? 'up' : 'dn'}">${I(gain >= 0 ? 'trending-up' : 'trending-down', 14)}${gain >= 0 ? '+' : '−'}${esc(money(Math.abs(gain)))} overall</span>` : ''}</div>
      <div class="jv-bar" role="img" aria-label="${esc(live.rows.map(r => `${r.name} ${pct(sum ? r.total / sum : 0)}`).join(', '))}">${live.rows.map((r, i) => `<i class="c${i % 3}" style="flex:${Math.max(0.001, r.total)}"></i>`).join('')}</div>
      <div class="jv-rows">${live.rows.map((r, i) => `<span><i class="c${i % 3}"></i>${esc(r.name)} <b class="num">${esc(money(r.total))}</b><small>${pct(sum ? r.total / sum : 0)}${r.gain != null ? ` · ${r.gain >= 0 ? '+' : '−'}${esc(money(Math.abs(r.gain)))}` : ''}${r.stale ? ' · last known' : ''}</small></span>`).join('')}</div>`;
  }

  // ---------- level up: a toast and a little confetti the first time you pass a level (remembered in this browser) ----------
  const KEY = 'afk-journey.v1';
  let best = null, upT = 0;
  try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.best >= 0) best = v.best; } catch (e) { /* private mode */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ best })); } catch (e) { /* private mode */ } };
  function levelUp(lvl, of, top) {
    if (best == null) { best = lvl; keep(); return; } // first visit: no fanfare for where you already are
    clearTimeout(upT);
    if (lvl <= best) return;
    // wait until typing settles, so passing through levels on the way to a bigger number celebrates once
    upT = setTimeout(() => {
      if (!st || st.levels.filter(l => l.reached).length !== lvl) return;
      best = lvl; keep();
      const m = top ? LEVELS[top.id] : null;
      const t = $('toast');
      if (t && m) {
        t.innerHTML = `${I('party-popper', 18)}<span><b>Level ${lvl}: ${esc(m.name)}</b>${esc(m.what)}. ${lvl < of ? 'On to the next one.' : 'Work is optional.'}</span>`;
        t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 4200);
      }
      box.classList.remove('lvup'); void box.offsetWidth; box.classList.add('lvup');
      if (!calm()) confetti();
    }, 1200);
  }
  function confetti() {
    const r = $('jRing').getBoundingClientRect(), wrap = document.createElement('div');
    wrap.className = 'j-conf'; wrap.setAttribute('aria-hidden', 'true');
    wrap.style.left = (r.left + r.width / 2) + 'px'; wrap.style.top = (r.top + r.height / 2) + 'px';
    const cols = ['#ff7a45', '#f5507a', '#f5b324', '#14b8a6', '#6d5ce8', '#60a5fa'];
    for (let i = 0; i < 46; i++) {
      const s = document.createElement('i'), a = Math.random() * Math.PI * 2, d = 70 + Math.random() * 150;
      s.style.cssText = `--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d - 40}px;--r:${Math.random() * 720 - 360}deg;background:${cols[i % cols.length]};animation-delay:${Math.random() * 0.12}s`;
      wrap.appendChild(s);
    }
    document.body.appendChild(wrap);
    setTimeout(() => wrap.remove(), 1800);
  }

  document.addEventListener('fire:render', e => { st = e.detail; draw(); });
  document.addEventListener('fire:live', e => { live = e.detail; drawLive(); draw(); });
  if (window.FireState) { st = window.FireState; draw(); }
  // play.js drew the chart before this file loaded: redraw it once so the level markers appear on it
  dispatchEvent(new Event('resize'));
})();
