// The small live card. It reads /api/widget from the server on your own computer (local/server.py) every 30 seconds.
// On the public website there is no such server, so the card just explains how to get it. Amounts can be blurred with
// the eye button (remembered in this browser) so the window can sit on a shared screen.
(function () {
  const card = document.getElementById('card');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const gbp = (v, dp) => (v < 0 ? '-' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 0 });
  const signed = (v, dp) => (v > 0 ? '+' : v < 0 ? '-' : '') + '£' + Math.abs(v).toLocaleString('en-GB', { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 0 });
  const KEY = 'afk-widget.hide';
  let hide = false;
  try { hide = localStorage.getItem(KEY) === '1'; } catch (e) { /* private mode */ }
  document.body.classList.toggle('hide', hide);

  const local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  if (!local) {
    card.innerHTML = '<p class="wg-msg">This card shows your real Trading 212 pot, so it only runs on your own computer. ' +
      'Start your private copy (see <a href="https://github.com/alirghase/when-can-i-fire#your-real-pot-live-from-trading-212-on-your-own-computer">the README</a>) and open <b>http://127.0.0.1:8213/widget/</b>.</p>';
    return;
  }

  const time = iso => { try { return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; } };

  function draw(d, offline) {
    if (offline) {
      card.innerHTML = '<p class="wg-msg"><span class="wg-dot off"></span> Can’t reach your FIRE tracker on this computer. Is it still running?</p>';
      return;
    }
    if (!d.connected) {
      card.innerHTML = '<p class="wg-msg">Not connected to Trading 212 yet. <a href="../">Open the tracker</a> and press <b>Connect</b>.</p>';
      return;
    }
    if (d.total == null) {
      card.innerHTML = '<p class="wg-msg">' + esc((d.errors && d.errors[0]) || 'Waiting for Trading 212…') + '</p>';
      return;
    }
    let day = '';
    if (d.day) {
      const a = d.day.amount, cls = a > 0 ? 'up' : a < 0 ? 'down' : 'flat', arrow = a > 0 ? '▲' : a < 0 ? '▼' : '–';
      day = `<span class="wg-day ${cls}"><span aria-hidden="true">${arrow}</span><span class="wg-money">${esc(signed(a))} (${d.day.percent > 0 ? '+' : ''}${d.day.percent.toFixed(2)}%)</span> today</span>` +
        (d.day.approx ? '<span class="wg-sub">Estimate for your part of the shares</span>' : '');
    } else {
      day = '<span class="wg-sub">Today’s change appears once a full day is saved</span>';
    }
    const rows = (d.accounts || []).map(a => `<li><span>${esc(a.name)}${a.stale ? '<small>last known</small>' : ''}</span><span class="wg-money"><b>${esc(gbp(a.value))}</b>` +
      (a.gain != null ? `<small>${esc(signed(a.gain))} gain</small>` : '') + '</span></li>').join('');
    let prog = '';
    if (d.next) {
      prog = `<div class="wg-prog"><div class="wg-prog-h"><span>Next: ${esc(d.next.name)}</span><span class="wg-money">${esc(gbp(d.next.togo))} to go</span></div>` +
        `<div class="wg-bar" role="progressbar" aria-label="Progress to ${esc(d.next.name)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(d.next.percent)}"><i style="width:${Math.max(2, Math.min(100, d.next.percent))}%"></i></div>` +
        (d.fire ? `<div class="wg-fire">${d.fire.percent.toFixed(1)}% of your FIRE number (<span class="wg-money">${esc(gbp(d.fire.target))}</span>)</div>` : '') + '</div>';
    } else if (d.allDone) {
      prog = '<div class="wg-prog"><div class="wg-prog-h"><span>Every level passed</span></div></div>';
    } else {
      prog = '<div class="wg-prog"><span class="wg-sub">Open the <a href="../">tracker</a> once so your FIRE levels show here.</span></div>';
    }
    const warn = (d.splitMissing ? ['This total may include shares that aren’t yours: see the tracker.'] : []).concat(d.errors || []);
    card.innerHTML = `<div class="wg-top"><span class="wg-live"><i class="wg-dot"></i>Live · Trading 212${d.split ? ' · yours' : ''}</span>` +
      `<button type="button" class="wg-eye" id="eye" aria-pressed="${hide}">${hide ? 'Show' : 'Hide'}</button></div>` +
      `<div class="wg-total wg-money">${esc(gbp(d.total))}</div>${day}<ul class="wg-rows">${rows}</ul>${prog}` +
      warn.map(w => `<p class="wg-warn">${esc(w)}</p>`).join('') +
      `<p class="wg-foot"><span>Updated ${esc(time(d.updated))}</span><a href="../">Open tracker ›</a></p>`;
    document.getElementById('eye').onclick = () => {
      hide = !hide; try { localStorage.setItem(KEY, hide ? '1' : '0'); } catch (e) { /* private mode */ }
      document.body.classList.toggle('hide', hide); draw(d, false);
    };
  }

  async function poll() {
    try { draw(await fetch('/api/widget', { cache: 'no-store' }).then(r => r.json()), false); } catch (e) { draw(null, true); }
  }
  poll();
  setInterval(poll, 30000);
})();
