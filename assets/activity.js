/* GitHub Actions collects activity. Visitors only fetch the published snapshot. */
(() => {
  'use strict';

  const ORG = 'archsys-solvers';
  const PROJECTS = 'https://github.com/' + ORG;
  const DAY = 86400000;
  const PAGE_SIZE = 8;
  const tabs = { all: 'All', commit: 'Commits', pr: 'Pull requests', merge: 'Merges', issue: 'Issues' };
  const RANGES = {
    '30d': { days: 30, step: 1, barMax: '20px', text: 'past 30 days', kernel: [0.18, 0.58, 1, 0.58, 0.18] },
    '60d': { days: 60, step: 1, barMax: '13px', text: 'past 60 days', kernel: [0.1, 0.34, 0.76, 1, 0.76, 0.34, 0.1] },
    '90d': { days: 90, step: 1, barMax: '9px', text: 'past 90 days', kernel: [0.08, 0.2, 0.48, 0.82, 1, 0.82, 0.48, 0.2, 0.08] },
    '6m': { days: 180, step: 3, barMax: '12px', text: 'past 6 months', kernel: [0.15, 0.55, 1, 0.55, 0.15] },
    '1y': { days: 364, step: 7, barMax: '14px', text: 'past 52 weeks', kernel: [0.18, 0.58, 1, 0.58, 0.18] },
  };
  const filters = { tab: 'all', repo: '', author: '', search: '', day: '', dayEnd: '', dayLabel: '', range: '90d', shown: PAGE_SIZE };
  const $ = (id) => document.getElementById(id);
  const format = new Intl.NumberFormat('en-US');
  const normSep = (s) => s.replace(/\bSept\b/g, 'Sep');
  const rawDayName = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' });
  const rawWeekDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const rawShortDay = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short' });
  const rawShortMonth = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' });
  const rawShortMonthYear = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short', year: 'numeric' });
  const dayName = { format: (v) => normSep(rawDayName.format(v)) };
  const weekDayFmt = { format: (v) => normSep(rawWeekDay.format(v)) };
  const shortDay = { format: (v) => normSep(rawShortDay.format(v)) };
  const shortMonth = { format: (v) => normSep(rawShortMonth.format(v)) };
  const shortMonthYear = { format: (v) => normSep(rawShortMonthYear.format(v)) };
  const timeName = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let data;
  let syncing = false;

  const paths = {
    search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/>',
    chevron: '<path d="m4 6 4 4 4-4"/>',
    commit: '<circle cx="8" cy="8" r="3.1"/><path d="M1 8h3.9m6.2 0H15"/>',
    merge: '<circle cx="4" cy="3" r="1.7"/><circle cx="12" cy="12" r="1.7"/><path d="M4 5v9m0-9c0 4 3.2 7 6.3 7"/>',
    pr: '<circle cx="4" cy="3" r="1.6"/><circle cx="4" cy="13" r="1.6"/><circle cx="12" cy="13" r="1.6"/><path d="M4 5v6.2M12 11V7a3 3 0 0 0-3-3H8m2-2L8 4l2 2"/>',
    issue: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r=".7" fill="currentColor"/>',
    release: '<path d="m2 2 6.8.1 5.2 5.2-6.7 6.7L2 8.7Z"/><circle cx="5.2" cy="5.2" r=".7"/>',
    milestone: '<path d="M6 14V2m0 1h6l2 2-2 2H6"/>',
    calendar: '<rect x="2" y="3.5" width="12" height="10.5" rx="2"/><path d="M5 2v3m6-3v3M2 7h12"/>',
    clear: '<path d="m4 4 8 8m0-8-8 8"/>',
  };

  function el(tag, attrs = {}, ...children) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value !== null && value !== undefined) element.setAttribute(key, value);
    }
    for (const child of children.flat()) if (child != null) element.append(child);
    return element;
  }

  function icon(name) {
    const span = el('span', { class: 'activity-icon', 'aria-hidden': 'true' });
    span.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
    return span;
  }

  const dateOf = (stamp) => new Date(stamp);
  const dayKey = (stamp) => dateOf(stamp).toISOString().slice(0, 10);
  const isMerge = (e) => (e.type === 'pr' && e.state === 'merged') || (e.type === 'commit' && e.is_merge === true);
  const matchesTab = (e, tab) => tab === 'all' || tab === e.type || (tab === 'merge' && isMerge(e));
  const eventKey = (e) => [e.repo, e.type, e.sha || e.number || e.url].join('/');
  const orgUrl = (name) => PROJECTS + '/' + encodeURIComponent(name);
  const hasLineChanges = (e) => Number.isSafeInteger(e?.additions) && e.additions >= 0
    && Number.isSafeInteger(e.deletions) && e.deletions >= 0;

  function safeLink(value, avatar = false) {
    try {
      const u = new URL(value);
      const host = avatar ? 'avatars.githubusercontent.com' : 'github.com';
      return u.protocol === 'https:' && u.hostname === host && !u.username && !u.password ? u.href : null;
    } catch { return null; }
  }

  function profile(who) {
    if (!who?.login) return null;
    const link = safeLink(who.url);
    const avatar = who.login.toLowerCase() === 'ahmedez-zouine' ? 'assets/founder-avatar.png' : safeLink(who.avatar, true);
    return el(link ? 'a' : 'span', { class: 'activity-person', href: link },
      avatar ? el('img', { width: 16, height: 16, src: avatar, alt: '', loading: 'lazy' }) : null, who.login);
  }

  function calendarStats(days) {
    let active = 0, streak = 0, best = 0, peak = days[0];
    for (const d of days) {
      if (d.n) { active++; streak++; best = Math.max(best, streak); } else streak = 0;
      if (d.n > peak.n) peak = d;
    }
    return { active, best, peak };
  }

  function smoothSeries(values, kernel) {
    const half = Math.floor(kernel.length / 2);
    return values.map((_, i) => {
      let sum = 0, weight = 0;
      for (let k = 0; k < kernel.length; k++) {
        const idx = i + k - half;
        if (idx >= 0 && idx < values.length) {
          sum += values[idx] * kernel[k];
          weight += kernel[k];
        }
      }
      return weight ? sum / weight : 0;
    });
  }

  function buildCalendar(animate = false) {
    const root = $('contribution-calendar');
    const cfg = RANGES[filters.range] || RANGES['90d'];
    const counts = data.heatmap || {};
    const today = dateOf(dayKey(Date.now()) + 'T00:00:00Z');
    const start = +today - (cfg.days - 1) * DAY;
    const days = [];
    for (let stamp = start; stamp <= +today; stamp += DAY) {
      const key = dayKey(stamp);
      days.push({ stamp, key, n: counts[key] || 0 });
    }

    const buckets = [];
    for (let i = 0; i < days.length; i += cfg.step) {
      const slice = days.slice(i, i + cfg.step);
      const first = slice[0], last = slice[slice.length - 1];
      const n = slice.reduce((s, d) => s + d.n, 0);
      const sameYear = dateOf(first.stamp).getUTCFullYear() === dateOf(last.stamp).getUTCFullYear();
      const dateText = first.key === last.key
        ? weekDayFmt.format(dateOf(first.stamp)).replace(',', ' ·')
        : (sameYear ? shortDay : dayName).format(dateOf(first.stamp)) + ' \u2192 ' + dayName.format(dateOf(last.stamp));
      buckets.push({ start: first.key, end: last.key, startStamp: first.stamp, endStamp: last.stamp, n, dateText });
    }

    const maxBar = Math.max(1, ...buckets.map((b) => b.n));
    const positive = buckets.map((b) => b.n).filter(Boolean).sort((a, b) => a - b);
    const thresholds = [0.25, 0.55, 0.82].map((q) => positive[Math.floor(q * positive.length)] || 1);
    const activeMean = positive.length ? positive.reduce((s, v) => s + v, 0) / positive.length : 0;

    // 1:1 coordinate match with .telemetry-plot (height: 100px, padding-bottom: 4px -> base = 96).
    const W = 1000, H = 100, top = 12, base = 96;
    const maxBarRatio = (base - top) / base; // 0.875 of the 96px bar box -> top = 12 in 0..100 SVG space
    const barFrac = (n) => (n > 0 ? Math.max(0.08, (n / maxBar) * maxBarRatio) : 0);
    const totalCols = Math.max(1, buckets.length);
    const lastIdx = Math.max(1, buckets.length - 1);
    const xAt = (i) => ((i + 0.5) / totalCols) * W;
    const pts = buckets.map((b, i) => [xAt(i), base * (1 - barFrac(b.n))]);

    // Fritsch-Carlson monotone cubic spline through the exact top of every event bar.
    const secants = [];
    for (let i = 0; i < pts.length - 1; i++) {
      secants.push((pts[i + 1][1] - pts[i][1]) / Math.max(1e-3, pts[i + 1][0] - pts[i][0]));
    }
    const tangents = pts.map((_, i) => {
      if (!secants.length) return 0;
      if (i === 0) return secants[0];
      if (i === pts.length - 1) return secants[secants.length - 1];
      return secants[i - 1] * secants[i] <= 0 ? 0 : (secants[i - 1] + secants[i]) / 2;
    });
    for (let i = 0; i < secants.length; i++) {
      if (Math.abs(secants[i]) < 1e-6) {
        tangents[i] = 0;
        tangents[i + 1] = 0;
      } else {
        const a = tangents[i] / secants[i];
        const b = tangents[i + 1] / secants[i];
        const mag = Math.hypot(a, b);
        if (mag > 3) {
          const scale = 3 / mag;
          tangents[i] = scale * a * secants[i];
          tangents[i + 1] = scale * b * secants[i];
        }
      }
    }

    let line = 'M0 ' + pts[0][1].toFixed(1) + ' L' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const dx = (x1 - x0) / 3;
      const c1y = Math.min(base, Math.max(top, y0 + tangents[i - 1] * dx));
      const c2y = Math.min(base, Math.max(top, y1 - tangents[i] * dx));
      line += ' C' + (x0 + dx).toFixed(1) + ' ' + c1y.toFixed(1) + ' ' + (x1 - dx).toFixed(1) + ' ' + c2y.toFixed(1) + ' ' + x1.toFixed(1) + ' ' + y1.toFixed(1);
    }
    line += ' L' + W + ' ' + pts[pts.length - 1][1].toFixed(1);
    const area = line + ' L' + W + ' ' + base + ' L0 ' + base + ' Z';

    const rulerTicks = [{ idx: 0, pct: 0, text: cfg.days > 200 ? shortMonthYear.format(dateOf(buckets[0].startStamp)) : shortDay.format(dateOf(buckets[0].startStamp)), kind: 'edge-start' }];
    let lastTickPct = 0;
    for (let idx = 1; idx < lastIdx; idx++) {
      const pct = ((idx + 0.5) / totalCols) * 100;
      if (pct < 12 || pct > 87) continue;
      const cur = dateOf(buckets[idx].startStamp);
      const prev = dateOf(buckets[idx - 1].startStamp);
      const monthStart = cur.getUTCMonth() !== prev.getUTCMonth();
      const dom = cur.getUTCDate();
      const subMonth = cfg.days <= 35
        ? idx % 6 === 0
        : cfg.days <= 65
          ? (dom === 11 || dom === 21)
          : (cfg.step === 1 && dom === 16);
      if (!monthStart && !subMonth) continue;
      if (pct - lastTickPct < (cfg.days > 200 ? 13 : 12)) continue;
      const label = monthStart
        ? (cfg.step === 1 ? shortDay.format(cur) : (cur.getUTCMonth() === 0 ? shortMonthYear.format(cur) : shortMonth.format(cur)))
        : shortDay.format(cur);
      rulerTicks.push({ idx, pct, text: label, kind: monthStart ? 'month' : 'mid' });
      lastTickPct = pct;
    }
    rulerTicks.push({ idx: lastIdx, pct: 100, text: shortDay.format(dateOf(buckets[lastIdx].endStamp)), kind: 'edge-end' });

    const ns = 'http://www.w3.org/2000/svg';
    const gridSvg = document.createElementNS(ns, 'svg');
    gridSvg.setAttribute('class', 'telemetry-grid-svg');
    gridSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    gridSvg.setAttribute('preserveAspectRatio', 'none');
    gridSvg.setAttribute('aria-hidden', 'true');
    const mid = ((top + base) / 2).toFixed(1);
    const avgY = activeMean > 0 ? (base - (activeMean / maxBar) * (base - top)).toFixed(1) : null;
    const vGuides = rulerTicks.slice(1, -1).map((t) => {
      const x = xAt(t.idx).toFixed(1);
      const cls = t.kind === 'month' ? 'telemetry-guide-month' : 'telemetry-guide-v';
      return '<line class="' + cls + '" x1="' + x + '" y1="0" x2="' + x + '" y2="' + base + '"/>';
    }).join('');
    gridSvg.innerHTML = vGuides
      + '<line class="telemetry-guide-h" x1="0" y1="' + top + '" x2="' + W + '" y2="' + top + '"/>'
      + '<line class="telemetry-guide-h" x1="0" y1="' + mid + '" x2="' + W + '" y2="' + mid + '"/>'
      + (avgY ? '<line class="telemetry-guide-avg" x1="0" y1="' + avgY + '" x2="' + W + '" y2="' + avgY + '"/>' : '')
      + '<line class="telemetry-baseline" x1="0" y1="' + base + '" x2="' + W + '" y2="' + base + '"/>';

    const curveSvg = document.createElementNS(ns, 'svg');
    curveSvg.setAttribute('class', 'telemetry-curve-svg');
    curveSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    curveSvg.setAttribute('preserveAspectRatio', 'none');
    curveSvg.setAttribute('aria-hidden', 'true');
    curveSvg.innerHTML = '<defs><linearGradient id="telemetry-emerald-fill" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0" stop-color="#18794e" stop-opacity=".11"/>'
      + '<stop offset="1" stop-color="#18794e" stop-opacity="0"/></linearGradient></defs>'
      + '<path class="telemetry-area" d="' + area + '"/>'
      + '<path class="telemetry-line" d="' + line + '"/>';

    const curveLayer = el('div', { class: 'telemetry-curve-layer', 'aria-hidden': 'true' }, curveSvg);
    let peakIdx = 0;
    for (let i = 1; i < buckets.length; i++) if (buckets[i].n >= buckets[peakIdx].n) peakIdx = i;
    if (buckets[peakIdx]?.n > 0) {
      const peakDot = el('span', { class: 'telemetry-peak-dot' });
      peakDot.style.left = (((peakIdx + 0.5) / totalCols) * 100).toFixed(2) + '%';
      peakDot.style.top = (pts[peakIdx][1] / H * 100).toFixed(2) + '%';
      peakDot.style.setProperty('--peak-p', (peakIdx / lastIdx).toFixed(3));
      curveLayer.append(peakDot);
    }
    const endDot = el('span', { class: 'telemetry-end-dot' });
    endDot.style.left = '100%';
    endDot.style.top = (pts[lastIdx][1] / H * 100).toFixed(2) + '%';
    curveLayer.append(endDot);

    const bars = el('div', { class: 'telemetry-bars' + (cfg.days <= 35 ? ' is-wide-bars' : ''), role: 'group', 'aria-label': 'Filter activity by time slice. Use Left and Right arrow keys to navigate.' });
    bars.style.setProperty('--cols', String(buckets.length));
    bars.style.setProperty('--bar-max', cfg.barMax || '9px');
    const activeStart = filters.day || buckets[lastIdx].start;
    buckets.forEach((b, idx) => {
      const level = b.n ? 1 + thresholds.filter((t) => b.n > t).length : 0;
      const frac = barFrac(b.n);
      const selected = filters.day === b.start && (filters.dayEnd || filters.day) === b.end;
      const description = b.dateText + ' · ' + format.format(b.n) + (b.n === 1 ? ' event' : ' events');
      const bar = el('i', { class: 'telemetry-bar', 'data-level': level, 'aria-hidden': 'true' });
      if (frac) bar.style.setProperty('--bar-h', (frac * 100).toFixed(2) + '%');
      bar.style.setProperty('--p', (idx / lastIdx).toFixed(3));
      const slot = el('button', {
        type: 'button', class: 'telemetry-slot',
        'data-day': b.start, 'data-end': b.end, 'data-label': b.dateText, 'data-n': b.n,
        'aria-label': description, 'aria-pressed': String(selected),
        tabindex: b.start === activeStart ? '0' : '-1'
      }, bar);
      bars.append(slot);
    });

    const unitLabel = cfg.step === 1 ? '/ day' : (cfg.step === 3 ? '/ 3d' : '/ wk');
    const yText = activeMean > 0
      ? 'Peak ' + format.format(maxBar) + ' · Avg ' + activeMean.toFixed(1) + ' ' + unitLabel
      : 'Peak ' + format.format(maxBar) + ' ' + unitLabel;
    const yLabel = el('span', { class: 'telemetry-ymax', 'aria-hidden': 'true' }, yText);
    const plot = el('div', { class: 'telemetry-plot' }, gridSvg, curveLayer, bars);
    const stage = el('div', { class: 'telemetry-stage' }, yLabel, plot);

    const axis = el('div', { class: 'telemetry-axis', 'aria-hidden': 'true' },
      ...rulerTicks.map((t) => {
        const node = el('span', { class: 'telemetry-tick is-' + t.kind });
        if (t.kind !== 'edge-start' && t.kind !== 'edge-end') node.style.left = t.pct.toFixed(2) + '%';
        if (t.kind === 'edge-end') {
          node.append(el('span', { class: 'tick-date' }, t.text), el('em', { class: 'tick-today' }, 'Today'));
        } else {
          node.textContent = t.text;
        }
        return node;
      }));

    const spanEl = $('calendar-span');
    if (spanEl) {
      const sameYr = dateOf(days[0].stamp).getUTCFullYear() === dateOf(days[days.length - 1].stamp).getUTCFullYear();
      spanEl.replaceChildren(
        el('time', { datetime: days[0].key }, (sameYr ? shortDay : dayName).format(dateOf(days[0].stamp))),
        el('span', { class: 'date-arrow', 'aria-hidden': 'true' }, '\u2192'),
        el('time', { datetime: days[days.length - 1].key }, dayName.format(dateOf(days[days.length - 1].stamp))));
    }

    const sum = days.reduce((n, day) => n + day.n, 0);
    const summary = format.format(sum) + (sum === 1 ? ' event' : ' events') + ' in ' + cfg.text;
    const readout = el('span', { class: 'calendar-readout' }, summary);
    const clear = el('button', { class: 'activity-date-clear', type: 'button', id: 'calendar-clear' }, icon('clear'), 'Clear date');
    clear.hidden = !filters.day;
    clear.addEventListener('click', () => { setDay('', '', ''); bars.querySelector('[tabindex="0"]')?.focus(); restoreReadout(); });

    const legend = el('span', { class: 'calendar-legend', 'aria-hidden': 'true' }, '0',
      ...[0, 1, 2, 3, 4].map((level) => el('i', { 'data-level': level })), 'Peak');
    const tooltip = el('div', { class: 'calendar-tooltip', 'aria-hidden': 'true' });
    root.replaceChildren(stage, axis, el('div', { class: 'calendar-footer' }, el('div', { class: 'calendar-description' }, readout, clear), legend), tooltip);

    const stats = calendarStats(days);
    const kpis = $('calendar-kpis');
    if (kpis) {
      const chip = (value, label) => el('span', { class: 'calendar-kpi' }, el('strong', {}, value), label);
      kpis.replaceChildren(
        chip(format.format(stats.active), stats.active === 1 ? 'active day' : 'active days'),
        chip(format.format(stats.best) + 'd', 'streak'),
        stats.peak.n ? chip(format.format(stats.peak.n), 'peak · ' + shortDay.format(dateOf(stats.peak.stamp))) : null);
    }

    const rangeGroup = $('calendar-ranges');
    if (rangeGroup) {
      for (const btn of rangeGroup.querySelectorAll('[data-range]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.range === filters.range));
      }
    }

    const cells = [...bars.children];
    function restoreReadout() {
      const selected = cells.find((cell) => cell.getAttribute('aria-pressed') === 'true');
      readout.textContent = selected?.getAttribute('aria-label') || summary;
    }
    function showTip(cell) {
      const n = Number(cell.dataset.n);
      tooltip.replaceChildren(
        el('strong', {}, format.format(n) + (n === 1 ? ' event' : ' events')),
        el('span', { class: 'tip-sep', 'aria-hidden': 'true' }, '·'),
        el('span', { class: 'tip-date' }, cell.dataset.label));
      const box = root.getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      const rawX = r.left - box.left + r.width / 2;
      const clampedX = Math.min(box.width - 76, Math.max(76, rawX));
      tooltip.style.left = clampedX + 'px';
      tooltip.style.top = (r.top - box.top) + 'px';
      tooltip.classList.add('is-visible');
      readout.textContent = cell.getAttribute('aria-label');
    }
    function hideTip() { tooltip.classList.remove('is-visible'); restoreReadout(); }
    bars.addEventListener('pointerover', (e) => {
      const slot = e.target.closest('.telemetry-slot');
      if (slot) showTip(slot);
    });
    bars.addEventListener('pointerleave', hideTip);
    bars.addEventListener('focusin', (e) => {
      const slot = e.target.closest('.telemetry-slot');
      if (!slot) return;
      showTip(slot);
      for (const cell of cells) cell.tabIndex = cell === slot ? 0 : -1;
    });
    bars.addEventListener('focusout', hideTip);
    bars.addEventListener('click', (e) => {
      const slot = e.target.closest('.telemetry-slot');
      if (!slot) return;
      const same = slot.dataset.day === filters.day && slot.dataset.end === (filters.dayEnd || filters.day);
      setDay(same ? '' : slot.dataset.day, same ? '' : slot.dataset.end, same ? '' : slot.dataset.label);
      restoreReadout();
    });
    bars.addEventListener('keydown', (e) => {
      const slot = e.target.closest('.telemetry-slot');
      const steps = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1, Home: -cells.length, End: cells.length };
      if (!slot || !(e.key in steps)) return;
      e.preventDefault();
      cells[Math.min(cells.length - 1, Math.max(0, cells.indexOf(slot) + steps[e.key]))].focus();
    });
    restoreReadout();
    root.classList.remove('calendar-animate');
    if (animate && !reduced.matches) {
      void root.offsetWidth;
      root.classList.add('calendar-animate');
    }
  }

  function setDay(day, end = day, label = '') {
    filters.day = day;
    filters.dayEnd = end || day;
    filters.dayLabel = label;
    for (const cell of $('contribution-calendar').querySelectorAll('[data-day]')) {
      const match = Boolean(day) && cell.dataset.day === day && cell.dataset.end === (end || day);
      cell.setAttribute('aria-pressed', String(match));
    }
    const clear = $('calendar-clear');
    if (clear) clear.hidden = !day;
    resetPage();
  }

  function eventDetails(e) {
    const fields = el('dl', { class: 'activity-fields' });
    function add(key, value) {
      if (value == null || value === '' || (Array.isArray(value) && !value.length)) return;
      fields.append(el('div', {}, el('dt', {}, key), el('dd', {}, value)));
    }
    add('Commit', e.sha);
    add('Branches', e.branches?.join(', ') || e.branch);
    add('Head branch', e.head);
    add('Base branch', e.base);
    add('Merged by', profile(e.merged_by));
    add('Reviews', e.reviews);
    add('Changed files', e.changed_files);
    add('Comments', e.comments);
    add('Assignees', e.assignees?.map(profile));
    if (e.type !== 'commit') add('Line changes', lineChanges(e));
    for (const [label, key] of [['Created', 'created_at'], ['Updated', 'updated_at'], ['Merged', 'merged_at'], ['Closed', 'closed_at'], ['Due', 'due_on']]) {
      if (e[key]) add(label, el('time', { datetime: e[key] }, dayName.format(dateOf(e[key])) + ', ' + timeName.format(dateOf(e[key])) + ' UTC'));
    }
    const body = e.body ? el('p', { class: 'activity-body' }, e.body) : null;
    if (!body && !fields.children.length) return null;
    return el('div', { class: 'activity-details' }, body, fields.children.length ? fields : null);
  }

  function lineChanges(e) {
    if (!hasLineChanges(e)) return null;
    return el('span', { class: 'activity-line-changes' },
      el('span', { class: 'activity-plus', title: 'Lines added' }, '+' + format.format(e.additions)), ' ',
      el('span', { class: 'activity-minus', title: 'Lines deleted' }, '-' + format.format(e.deletions)));
  }

  function renderRow(e) {
    const tone = isMerge(e) ? 'merged' : (e.state === 'closed' || e.state === 'open' ? e.state : 'neutral');
    const names = { commit: 'Commit', pr: 'Pull request', issue: 'Issue', tag: 'Tag', release: 'Release', milestone: 'Milestone' };
    const mark = isMerge(e) ? 'merge' : (e.type === 'tag' ? 'release' : e.type);
    const stateText = e.type === 'commit' && e.is_merge ? 'Merge commit' : e.state || names[e.type];
    const labelChips = (e.labels || []).map((label) => {
      const dot = el('i', { 'aria-hidden': 'true' });
      if (/^[\da-f]{6}$/i.test(label.color)) dot.style.backgroundColor = '#' + label.color;
      return el('span', { class: 'activity-label' }, dot, label.name);
    });
    const meta = el('div', { class: 'activity-meta' },
      el('a', { class: 'activity-repository', href: orgUrl(e.repo) }, e.repo),
      el('span', { class: 'activity-ref' }, e.ref || ''), profile(e.author),
      e.type === 'commit' ? lineChanges(e) : null, labelChips);
    const detail = eventDetails(e);
    const time = el('time', { class: 'activity-time', datetime: e.date, title: dayName.format(dateOf(e.date)) + ', ' + timeName.format(dateOf(e.date)) + ' UTC' }, timeName.format(dateOf(e.date)) + ' UTC');
    const badge = el('span', { class: 'activity-badge ' + tone }, stateText);
    const action = el('div', { class: 'activity-actions' }, time);
    const row = el('li', { class: 'activity-row', 'data-commit': e.type === 'commit' ? eventKey(e) : null },
      el('span', { class: 'activity-sigil ' + tone, title: names[e.type] }, icon(mark)),
      el('div', { class: 'activity-main' },
        el('div', { class: 'activity-headline' }, el('a', { class: 'activity-title', href: safeLink(e.url) }, e.title), badge), meta), action);
    if (detail) {
      detail.hidden = true;
      const button = el('button', { type: 'button', class: 'activity-expand', 'aria-label': 'Details for ' + e.title, 'aria-expanded': 'false' }, icon('chevron'));
      button.addEventListener('click', () => {
        detail.hidden = !detail.hidden;
        button.setAttribute('aria-expanded', String(!detail.hidden));
      });
      action.append(button);
      row.append(detail);
    }
    return row;
  }

  function searchMatches(e) {
    if (filters.repo && e.repo !== filters.repo) return false;
    if (filters.author && e.author?.login !== filters.author && e.merged_by?.login !== filters.author) return false;
    if (filters.day) {
      const d = e.date.slice(0, 10);
      if (d < filters.day || d > (filters.dayEnd || filters.day)) return false;
    }
    if (!filters.search) return true;
    return [e.title, e.body, e.sha, e.ref, e.number && '#' + e.number].filter(Boolean).some((v) => String(v).toLowerCase().includes(filters.search));
  }

  function moveIndicator() {
    const tab = $('activity-tab-' + filters.tab);
    const line = $('activity-tab-line');
    if (tab && line) line.style.transform = 'translateX(' + tab.offsetLeft + 'px) scaleX(' + tab.offsetWidth + ')';
  }

  function renderFeed(animate = false) {
    const filtered = data.events.filter(searchMatches);
    for (const key of Object.keys(tabs)) {
      const tab = $('activity-tab-' + key);
      const selected = key === filters.tab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      tab.lastElementChild.textContent = format.format(filtered.filter((e) => matchesTab(e, key)).length);
    }
    moveIndicator();
    const list = filtered.filter((e) => matchesTab(e, filters.tab));
    $('activity-results').setAttribute('aria-labelledby', 'activity-tab-' + filters.tab);
    $('activity-count').textContent = format.format(list.length) + (list.length === 1 ? ' event' : ' events');
    const groups = [];
    let group;
    for (const e of list.slice(0, filters.shown)) {
      const key = e.date.slice(0, 10);
      if (group?.key !== key) {
        group = { key, items: el('ol', { class: 'activity-entries' }) };
        groups.push(el('section', { class: 'activity-day' },
          el('h3', {}, icon('calendar'), dayName.format(dateOf(key + 'T00:00:00Z'))), group.items));
      }
      group.items.append(renderRow(e));
    }
    const results = $('activity-list');
    results.replaceChildren(...groups);
    if (!groups.length) results.append(el('p', { class: 'activity-empty' }, 'No activity matches these filters.'));
    if (animate && !reduced.matches) results.animate([{ opacity: 0.5 }, { opacity: 1 }], { duration: 160 });
    const more = $('activity-more');
    more.hidden = list.length <= filters.shown;
    more.textContent = 'Show ' + format.format(Math.min(PAGE_SIZE, Math.max(0, list.length - filters.shown))) + ' more events';
    const dateChip = $('activity-clear-date');
    dateChip.hidden = !filters.day;
    dateChip.lastChild.textContent = filters.day ? 'Clear date · ' + (filters.dayLabel || dayName.format(dateOf(filters.day + 'T00:00:00Z'))) : '';
  }

  function resetPage() { filters.shown = PAGE_SIZE; renderFeed(true); }

  function updateSelectors() {
    const authors = data.events.flatMap((e) => [e.author?.login, e.merged_by?.login]).filter(Boolean);
    for (const [key, label, values] of [
      ['repo', 'All repositories', data.repos.map((r) => r.name)],
      ['author', 'All contributors', authors],
    ]) {
      const select = $('activity-' + key);
      const sorted = [...new Set(values)].sort((a, b) => a.localeCompare(b));
      select.replaceChildren(el('option', { value: '' }, label), ...sorted.map((v) => el('option', { value: v }, v)));
      if (!sorted.includes(filters[key])) filters[key] = '';
      select.value = filters[key];
    }
  }

  function buildFeed() {
    const tablist = el('div', { class: 'activity-tabs', role: 'tablist', 'aria-label': 'Activity type' });
    for (const [key, name] of Object.entries(tabs)) {
      const button = el('button', { type: 'button', role: 'tab', id: 'activity-tab-' + key },
        name, el('span', { class: 'activity-tab-count' }));
      button.addEventListener('click', () => { filters.tab = key; resetPage(); });
      tablist.append(button);
    }
    tablist.addEventListener('keydown', (e) => {
      const buttons = [...tablist.querySelectorAll('button')];
      const n = buttons.indexOf(e.target);
      if (n < 0) return;
      const next = { ArrowLeft: n - 1, ArrowRight: n + 1, Home: 0, End: buttons.length - 1 }[e.key];
      if (next == null) return;
      e.preventDefault();
      const target = buttons[(next + buttons.length) % buttons.length];
      target.focus();
      target.click();
    });
    tablist.append(el('span', { id: 'activity-tab-line', 'aria-hidden': 'true' }));
    const search = el('input', { type: 'search', id: 'activity-search', 'aria-label': 'Search titles, messages, SHAs or numbers', placeholder: 'Search activity' });
    search.addEventListener('input', () => { filters.search = search.value.trim().toLowerCase(); resetPage(); });
    const toolbar = el('div', { class: 'activity-controls' }, el('label', { class: 'activity-search' }, icon('search'), search));
    for (const [key, label] of [['repo', 'Repository'], ['author', 'Contributor']]) {
      const select = el('select', { id: 'activity-' + key, 'aria-label': label });
      select.addEventListener('change', () => { filters[key] = select.value; resetPage(); });
      toolbar.append(el('div', { class: 'activity-select' }, select, icon('chevron')));
    }
    const clear = el('button', { type: 'button', id: 'activity-clear-date', class: 'activity-date-clear' }, icon('clear'), el('span'));
    clear.addEventListener('click', () => {
      setDay('', '', '');
      buildCalendar();
      search.focus();
    });
    const more = el('button', { type: 'button', class: 'activity-more', id: 'activity-more' });
    more.addEventListener('click', () => {
      const before = filters.shown;
      filters.shown += PAGE_SIZE;
      renderFeed();
      $('activity-list').querySelectorAll('.activity-title')[before]?.focus({ preventScroll: true });
    });
    $('activity-feed').replaceChildren(el('div', { class: 'activity-tab-scroll' }, tablist), toolbar,
      el('div', { class: 'activity-context' }, el('span', { id: 'activity-count', role: 'status' }), clear),
      el('div', { role: 'tabpanel', id: 'activity-results', tabindex: '0' }, el('div', { id: 'activity-list' }), more));
    new ResizeObserver(moveIndicator).observe(tablist);
    updateSelectors();
    renderFeed();
  }

  window.addEventListener('activity:filter', (e) => {
    if (!data) return;
    filters.tab = 'all';
    filters.search = filters.day = filters.dayEnd = filters.dayLabel = '';
    for (const key of ['repo', 'author']) {
      const select = $('activity-' + key);
      select.value = e.detail?.[key] || '';
      filters[key] = select.value;
    }
    $('activity-search').value = '';
    buildCalendar();
    resetPage();
    $('activity-feed').scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth', block: 'start' });
    $('activity-tab-all').focus({ preventScroll: true });
  });

  const SNAPSHOT_KEY = 'archsys:activity:v2';
  const REFRESH_INTERVAL = 5 * 60 * 1000;
  const syncControls = $('sync-controls');
  const status = $('sync-status');
  const notice = $('sync-notice');
  const button = $('sync-now');
  let lastAttempt = 0;
  let pendingRetry = null;
  let retryTimer = 0;
  let freshTimer = 0;

  function setSyncState(state) {
    if (syncControls) syncControls.dataset.state = state;
  }

  function validSnapshot(snapshot) {
    return snapshot?.schema_version === 2 && snapshot.org?.login === ORG
      && Number.isFinite(Date.parse(snapshot.generated_at)) && snapshot.totals
      && Array.isArray(snapshot.events) && snapshot.events.every(event => Number.isFinite(Date.parse(event?.date)))
      && Array.isArray(snapshot.repos) && snapshot.repos.every(repo => typeof repo?.name === 'string'
        && repo.private !== true && (repo.visibility == null || repo.visibility === 'public'));
  }

  function savedSnapshot() {
    try {
      const saved = JSON.parse(localStorage.getItem(SNAPSHOT_KEY));
      if (validSnapshot(saved)) return saved;
    } catch { /* Storage can be unavailable or corrupt. */ }
    return null;
  }

  function responseRetry(response) {
    const now = Date.now();
    const headers = response.headers;
    const after = headers.get('Retry-After') || '';
    const retry = /^\d+$/.test(after) ? now + Number(after) * 1000 : Date.parse(after) || 0;
    const limited = response.status === 429 || (response.status === 403 &&
      (headers.get('X-RateLimit-Remaining') === '0' || after !== ''));
    const reset = limited ? Number(headers.get('X-RateLimit-Reset')) * 1000 || 0 : 0;
    const at = Math.max(retry, reset);
    return {
      limited,
      at: at > now ? at : now + REFRESH_INTERVAL,
      reset: reset > now && reset >= retry,
      blocked: limited || retry > now
    };
  }

  async function fetchSnapshot(manual) {
    const url = 'data/activity.json' + (manual ? '?v=' + Date.now() : '');
    const response = await fetch(url, { cache: manual ? 'no-store' : 'no-cache', signal: AbortSignal.timeout(10000) });
    if (!response.ok) return { retry: responseRetry(response) };
    // The collector can publish a limit notice without overwriting the latest activity timestamp.
    const { api_limit: limit, ...snapshot } = await response.json();
    if (!validSnapshot(snapshot)) throw Error('Invalid activity');
    const at = (limit?.reset_at || limit?.retry_at) * 1000;
    const retry = at > Date.now() ? { limited: true, at, reset: !!limit.reset_at, blocked: true } : null;
    return { snapshot, retry };
  }

  function showSnapshot(snapshot) {
    const first = !data;
    data = snapshot;
    if (first) buildFeed();
    else {
      updateSelectors();
      renderFeed();
    }
    buildCalendar(first);
    window.activitySnapshot = data;
    window.dispatchEvent(new CustomEvent('activity:data', { detail: data }));
    document.documentElement.classList.add('activity-ready');
  }

  // Only the publisher's timestamp orders snapshots. A check never downgrades it.
  const version = snapshot => snapshot ? Date.parse(snapshot.generated_at) : -Infinity;

  function showTimestamp(usingSaved, { animate = false, upToDate = false, checkedAt = 0 } = {}) {
    const stamp = version(data);
    const compact = shortDay.format(stamp) + ', ' + timeName.format(stamp) + ' UTC';
    const full = dayName.format(stamp) + ', ' + timeName.format(stamp) + ' UTC';
    const prefix = usingSaved ? 'Saved ' : (upToDate ? 'Up to date · ' : 'Updated ');
    status.replaceChildren(
      el('span', { class: 'sync-prefix' }, prefix),
      el('time', { datetime: data.generated_at }, compact)
    );
    if (animate && !reduced.matches) {
      status.classList.remove('is-updated');
      void status.offsetWidth;
      status.classList.add('is-updated');
    }
    if (syncControls) {
      const base = (usingSaved ? 'Showing saved copy from ' : 'Last updated ') + full;
      syncControls.title = checkedAt ? base + ' · Checked ' + timeName.format(checkedAt) + ' UTC' : base;
    }
  }

  function scheduleRetry(retry) {
    pendingRetry = retry;
    const { limited, at, reset } = retry;
    const day = dayKey(at) === dayKey(Date.now()) ? '' : shortDay.format(at) + ' ';
    const when = day + timeName.format(at) + ' UTC';
    notice.replaceChildren(
      el('strong', {}, limited ? 'API limit reached' : 'Offline'),
      ' (' + (reset ? 'resets ' : 'retry '),
      el('time', { datetime: new Date(at).toISOString() }, when),
      ')'
    );
    notice.hidden = false;
    setSyncState(limited ? 'limited' : 'offline');
    if (button && limited) {
      button.title = 'GitHub API limit reached. Automatic refresh at ' + when;
    }
    const waitMs = Math.min(2147483647, Math.max(250, at - Date.now() + 250));
    retryTimer = window.setTimeout(() => {
      if (!document.hidden && navigator.onLine) void synchronize(false);
    }, waitMs);
  }

  async function synchronize(manual = false) {
    if (syncing) return;
    if (pendingRetry?.blocked && pendingRetry.at > Date.now()) {
      if (!manual) return;
    }
    window.clearTimeout(retryTimer);
    window.clearTimeout(freshTimer);
    retryTimer = 0;
    freshTimer = 0;
    pendingRetry = null;
    notice.hidden = true;
    notice.replaceChildren();
    syncing = true;
    if (button) {
      button.disabled = true;
      button.title = 'Refreshing activity…';
      button.setAttribute('aria-busy', 'true');
    }
    setSyncState('loading');
    lastAttempt = Date.now();
    if (!data) status.textContent = 'Loading…';
    else if (manual) status.textContent = 'Updating…';
    try {
      const minWait = manual && !reduced.matches
        ? new Promise(resolve => window.setTimeout(resolve, 650))
        : Promise.resolve();
      const [{ snapshot: remote, retry }] = await Promise.all([
        fetchSnapshot(manual).catch(() => ({
          retry: { limited: false, at: Date.now() + REFRESH_INTERVAL, reset: false, blocked: false }
        })),
        minWait
      ]);
      // Another tab may have saved a newer copy while the request was in flight.
      const prevVersion = version(data);
      const saved = savedSnapshot();
      const latest = version(saved) > version(remote) ? saved : remote;
      const gotNewer = version(latest) > prevVersion;
      if (gotNewer) showSnapshot(latest);
      const older = Boolean(remote && version(remote) < version(data));
      const usingSaved = !remote || older;
      if (retry && !older) scheduleRetry(retry);
      if (data) {
        const checkedAt = !usingSaved ? Date.now() : 0;
        const confirmedFresh = manual && !usingSaved && !pendingRetry;
        const upToDate = confirmedFresh && !gotNewer;
        showTimestamp(usingSaved, { animate: manual, upToDate, checkedAt });
        if (!pendingRetry) {
          setSyncState(confirmedFresh ? 'fresh' : 'ready');
          if (confirmedFresh) {
            freshTimer = window.setTimeout(() => {
              if (!syncing && !pendingRetry) {
                setSyncState('ready');
                if (upToDate) showTimestamp(false, { checkedAt });
              }
            }, upToDate ? 1800 : 1400);
          }
        }
      } else {
        status.textContent = 'Unavailable';
        if (syncControls) syncControls.title = 'Could not load activity. Click Refresh to try again.';
        $('activity-feed').replaceChildren(el('p', { class: 'activity-empty' }, 'Could not load activity. Will retry automatically.'));
      }
      if (remote && !older && version(remote) > version(saved)) {
        try { localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(remote)); } catch { /* Keep the in-memory copy. */ }
      }
    } finally {
      syncing = false;
      if (button) {
        button.disabled = Boolean(pendingRetry?.blocked && pendingRetry.at > Date.now());
        button.removeAttribute('aria-busy');
        if (!pendingRetry?.limited) button.title = 'Refresh activity';
      }
    }
  }

  button?.addEventListener('click', () => { void synchronize(true); });
  status?.addEventListener('animationend', () => status.classList.remove('is-updated'));
  $('calendar-ranges')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-range]');
    if (!btn || !data || btn.dataset.range === filters.range) return;
    filters.range = btn.dataset.range;
    if (filters.day) setDay('', '', '');
    buildCalendar(true);
  });
  const replay = $('calendar-replay');
  replay?.addEventListener('click', () => {
    const cal = $('contribution-calendar');
    if (!data || !cal) return;
    cal.classList.remove('calendar-animate');
    replay.classList.remove('is-playing');
    void cal.offsetWidth;
    if (!reduced.matches) {
      cal.classList.add('calendar-animate');
      replay.classList.add('is-playing');
    }
  });
  replay?.addEventListener('animationend', () => replay.classList.remove('is-playing'));

  function syncIfDue() {
    if (!document.hidden && navigator.onLine && Date.now() >= (pendingRetry?.at ?? lastAttempt + REFRESH_INTERVAL)) void synchronize();
  }
  window.setInterval(syncIfDue, 60000);
  window.addEventListener('focus', syncIfDue);
  window.addEventListener('online', () => { if (!document.hidden) void synchronize(); });
  document.addEventListener('visibilitychange', syncIfDue);
  void synchronize();
})();
