/* The checked-in snapshot is the first paint. Public GitHub requests only add newer activity. */
(() => {
  'use strict';

  const ORG = 'archsys-solvers';
  const API = 'https://api.github.com';
  const PROJECTS = 'https://github.com/' + ORG;
  const DAY = 86400000;
  const PAGE_SIZE = 8;
  const tabs = { all: 'All', commit: 'Commits', pr: 'Pull requests', merge: 'Merges', tag: 'Tags', issue: 'Issues' };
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
  const seen = new Set();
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
  const utcIso = (stamp) => {
    const ms = Date.parse(stamp || '');
    return Number.isFinite(ms) ? new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z') : '';
  };
  const dayKey = (stamp) => dateOf(stamp).toISOString().slice(0, 10);
  const isMerge = (e) => (e.type === 'pr' && e.state === 'merged') || (e.type === 'commit' && e.is_merge === true);
  const isTag = (e) => e.type === 'tag' || e.type === 'release';
  const matchesTab = (e, tab) => tab === 'all' || tab === e.type || (tab === 'merge' && isMerge(e)) || (tab === 'tag' && isTag(e));
  const eventKey = (e) => isTag(e)
    ? [e.repo, 'tag', e.ref || e.url].join('/')
    : [e.repo, e.type, e.sha || e.number || e.url].join('/');
  const orgUrl = (name) => PROJECTS + '/' + encodeURIComponent(name);
  const hasLineChanges = (e) => Number.isSafeInteger(e?.additions) && e.additions >= 0
    && Number.isSafeInteger(e.deletions) && e.deletions >= 0;

  function mergeLineChanges(commit, stats) {
    if (hasLineChanges(commit) || !hasLineChanges(stats)) return false;
    Object.assign(commit, { additions: stats.additions, deletions: stats.deletions });
    return true;
  }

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

  function clean(value) {
    return String(value || '').split(/\r?\n/).map((line) => {
      if (/\b(?:Elsevier|Journal of Computer Languages|COLA|ACM Transactions|peer[ -]review(?:ed)?|under review|manuscripts?)\b/i.test(line)) return 'Details available on GitHub.';
      return line.replace(/\b(?:gh[pousr]_[a-zA-Z0-9_]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g, '[credential omitted]')
        .replace(/[\u2013\u2014]/g, '-')
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, (email) => email.toLowerCase() === 'ahmed.ezzouine@um5r.ac.ma' ? 'ahmed.ezzouine@um5r.ac.ma' : '[email omitted]')
        .replace(/(?<![\w-])(?:\+\d{1,3}[ .()-]*)?(?:\(\d{2,4}\)[ .-]*|\d{2,4}[ .-]+)\d{2,4}[ .-]+\d{3,4}(?![\w-])|(?<![\w-])\+?\d{10,15}(?![\w-])/g, '[contact omitted]');
    }).join('\n').trim();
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
    if (isTag(e)) add('Tag', e.ref);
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
    for (const [label, key] of [['Created', 'created_at'], ['Updated', 'updated_at'], ['Merged', 'merged_at'], ['Released', 'released_at'], ['Closed', 'closed_at'], ['Due', 'due_on']]) {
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
    const tagged = isTag(e);
    const isRelease = e.type === 'release' || e.is_release === true;
    const tone = isMerge(e) ? 'merged' : tagged ? 'tagged' : (e.state === 'closed' || e.state === 'open' ? e.state : 'neutral');
    const names = { commit: 'Commit', pr: 'Pull request', issue: 'Issue', tag: 'Tag', release: 'Release', milestone: 'Milestone' };
    const mark = isMerge(e) ? 'merge' : (tagged ? 'release' : e.type);
    const stateText = e.type === 'commit' && e.is_merge ? 'Merge commit' : (tagged ? (isRelease ? 'Release' : 'Tag') : (e.state || names[e.type]));
    const refText = tagged
      ? [e.ref && e.ref !== e.title ? e.ref : null, e.sha ? e.sha.slice(0, 7) : null].filter(Boolean).join(' · ')
      : (e.ref || '');
    const labelChips = (e.labels || []).map((label) => {
      const dot = el('i', { 'aria-hidden': 'true' });
      if (/^[\da-f]{6}$/i.test(label.color)) dot.style.backgroundColor = '#' + label.color;
      return el('span', { class: 'activity-label' }, dot, label.name);
    });
    const meta = el('div', { class: 'activity-meta' },
      el('a', { class: 'activity-repository', href: orgUrl(e.repo) }, e.repo),
      refText ? el('span', { class: 'activity-ref' }, refText) : null, profile(e.author),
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
      const d = dayKey(e.date);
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
      const key = dayKey(e.date);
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
      button.addEventListener('click', () => {
        filters.tab = key;
        button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        resetPage();
      });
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
    const requestedTab = e.detail?.tab;
    filters.tab = requestedTab && Object.hasOwn(tabs, requestedTab) ? requestedTab : 'all';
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
    $('activity-tab-' + filters.tab)?.focus({ preventScroll: true });
  });

  const RATE_LIMIT_KEY = 'archsys:github-retry';
  const ETAG_CACHE_KEY = 'archsys:github-etags:v1';
  const SYNC_CACHE = 'archsys:sync:v10';
  const REPO_INTERVAL = 180000;
  const FOCUS_INTERVAL = 60000;
  const MEMBERS_INTERVAL = 900000;
  const EVENTS_INTERVAL = 180000;
  const COMMIT_STAT_LIMIT = 4;
  const SHA = /^[a-f0-9]{40}$/i;
  const BRANCH_SNAPSHOT = `https://raw.githubusercontent.com/${ORG}/${ORG}.github.io/main/data/activity.json`;
  const isPublished = location.origin === `https://${ORG}.github.io`;
  const OWNER_ALIASES = new Set(['ahmed ez-zouine', 'ahmed ezzouine', 'azouine', 'ubuntu']);
  const syncControls = $('sync-controls');
  const status = $('sync-status');
  const notice = $('sync-notice');
  const button = $('sync-now');
  const unavailableCommitStats = new Set();
  const etagStore = new Map();
  let retryAt = 0;
  let baseStamp = '';
  let lastAttempt = 0;
  let membersDue = 0;
  let eventsDue = 0;
  let retryTimer = 0;
  let freshTimer = 0;
  let loading;

  try {
    retryAt = Number(sessionStorage.getItem(RATE_LIMIT_KEY)) || 0;
    const savedEtags = JSON.parse(localStorage.getItem(ETAG_CACHE_KEY) || '[]');
    if (Array.isArray(savedEtags)) {
      for (const [k, v] of savedEtags) if (typeof k === 'string' && v?.etag) etagStore.set(k, v);
    }
  } catch { /* storage unavailable */ }

  function persistEtags() {
    try {
      while (etagStore.size > 64) etagStore.delete(etagStore.keys().next().value);
      localStorage.setItem(ETAG_CACHE_KEY, JSON.stringify([...etagStore.entries()]));
    } catch { /* quota or storage unavailable */ }
  }

  function setSyncState(state) {
    if (syncControls) syncControls.dataset.state = state;
  }

  function clearNotice() {
    if (!notice) return;
    notice.hidden = true;
    notice.replaceChildren();
  }

  function showRateNotice(resetMs) {
    if (!notice) return;
    window.clearTimeout(retryTimer);
    retryTimer = 0;
    const now = Date.now();
    if (resetMs > now) {
      const day = dayKey(resetMs) === dayKey(now) ? '' : shortDay.format(resetMs) + ' ';
      const when = day + timeName.format(resetMs) + ' UTC';
      notice.replaceChildren(
        el('strong', {}, 'API limit reached'),
        ' (resets ',
        el('time', { datetime: new Date(resetMs).toISOString() }, when),
        ')'
      );
      if (button) button.title = 'GitHub API limit reached. Automatic refresh at ' + when;
      const waitMs = Math.min(2147483647, Math.max(500, resetMs - now + 500));
      retryTimer = window.setTimeout(() => {
        if (!document.hidden && navigator.onLine) void synchronize(false);
      }, waitMs);
    } else {
      notice.replaceChildren(el('strong', {}, 'API limit reached'));
    }
    notice.hidden = false;
    setSyncState('limited');
  }

  function showOfflineNotice() {
    if (!notice) return;
    notice.replaceChildren(el('strong', {}, 'Sync unavailable'));
    notice.hidden = false;
    setSyncState('offline');
  }

  function renderStatus(label, { animate = false } = {}) {
    if (!status) return;
    status.textContent = label;
    if (animate && !reduced.matches) {
      status.classList.remove('is-updated');
      void status.offsetWidth;
      status.classList.add('is-updated');
    }
    if (syncControls) syncControls.title = label;
  }

  async function githubResponse(path, { cacheEtag = true } = {}) {
    if (Date.now() < retryAt) throw Error('rate');
    const cached = cacheEtag ? etagStore.get(path) : undefined;
    const headers = { Accept: 'application/vnd.github+json' };
    if (cached?.etag) headers['If-None-Match'] = cached.etag;
    const response = await fetch(API + path, {
      cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      headers,
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 304 && cached) {
      return {
        ok: true,
        status: 304,
        headers: {
          get: (name) => {
            const lower = name.toLowerCase();
            if (lower === 'link') return cached.link || null;
            if (lower === 'x-poll-interval') return cached.poll || null;
            return response.headers.get(name);
          }
        },
        json: async () => structuredClone(cached.body),
      };
    }
    const remaining = response.headers.get('X-RateLimit-Remaining');
    const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000;
    const retryAfter = response.headers.get('Retry-After');
    if (remaining === '0' || response.status === 429 || (response.status === 403 && retryAfter)) {
      const retry = Number(retryAfter) * 1000;
      retryAt = Math.max(Date.now() + (retry || 60000), remaining === '0' ? reset : 0);
      try { sessionStorage.setItem(RATE_LIMIT_KEY, String(retryAt)); } catch { /* storage unavailable */ }
    }
    if (!response.ok && retryAt > Date.now()) {
      throw Error('rate');
    }
    if (!response.ok) throw Error(String(response.status));
    const body = await response.json();
    const etag = response.headers.get('ETag');
    if (cacheEtag && etag) {
      etagStore.delete(path);
      etagStore.set(path, {
        etag,
        body,
        link: response.headers.get('Link') || '',
        poll: response.headers.get('X-Poll-Interval') || '',
      });
      persistEtags();
    }
    return {
      ok: true,
      status: response.status,
      headers: response.headers,
      json: async () => structuredClone(body),
    };
  }

  async function github(path) {
    return (await githubResponse(path)).json();
  }

  async function githubPages(path) {
    const items = [];
    const separator = path.includes('?') ? '&' : '?';
    for (let page = 1; ; page++) {
      const response = await githubResponse(`${path}${separator}per_page=100&page=${page}`);
      const batch = await response.json();
      if (!Array.isArray(batch)) throw Error('GitHub returned an invalid collection');
      items.push(...batch);
      if (!response.headers.get('Link')?.includes('rel="next"')) return items;
    }
  }

  function actor(raw) {
    const login = clean(raw?.login);
    return login ? { login, url: safeLink(raw.html_url) || 'https://github.com/' + encodeURIComponent(login), avatar: safeLink(raw.avatar_url, true) } : null;
  }

  function resolveCommitAuthor(raw, commit) {
    const linked = actor(raw.author);
    if (linked) return linked;
    const name = clean(commit.author?.name).trim();
    const email = String(commit.author?.email || '').trim().toLowerCase();
    if (email === 'ahmed.ezzouine@um5r.ac.ma'
      || email === '91146035+ahmedez-zouine@users.noreply.github.com'
      || email.startsWith('aez-zoui@')
      || OWNER_ALIASES.has(name.toLowerCase())) {
      return { login: 'ahmedez-zouine', url: 'https://github.com/ahmedez-zouine', avatar: 'assets/founder-avatar.png' };
    }
    return { login: name || 'Unknown author' };
  }

  function commitEvent(raw, repo, branch) {
    const commit = raw.commit;
    if (!commit || !SHA.test(raw.sha)) return null;
    const author = resolveCommitAuthor(raw, commit);
    if (repo === ORG + '.github.io' && (author?.login === 'github-actions[bot]' || commit.author?.name === 'github-actions[bot]')) return null;
    const [title, ...body] = clean(commit.message).split('\n');
    return {
      type: 'commit', repo, sha: raw.sha, ref: raw.sha.slice(0, 7), branch, branches: branch ? [branch] : [],
      title: title || 'Commit', body: body.join('\n').trim(), is_merge: raw.parents?.length > 1,
      date: commit.committer?.date || commit.author?.date, url: orgUrl(repo) + '/commit/' + raw.sha,
      author,
      additions: raw.stats?.additions, deletions: raw.stats?.deletions
    };
  }

  async function syncRepoCommits(snapRepo, commitsBySha) {
    const repo = snapRepo.name;
    const root = '/repos/' + ORG + '/' + encodeURIComponent(repo);
    const histories = new Map();
    const seenRaw = new Map();
    const found = [];
    let branches;
    try {
      branches = await githubPages(root + '/branches');
    } catch (error) {
      if (error.message === '409') return found;
      throw error;
    }
    branches.sort((a, b) => Number(b.name === snapRepo.default_branch) - Number(a.name === snapRepo.default_branch));
    for (const branch of branches) {
      const sha = branch.commit?.sha;
      if (!SHA.test(sha) || typeof branch.name !== 'string') continue;
      const name = clean(branch.name);
      const known = commitsBySha.get(repo + '/' + sha);
      if (!snapRepo.commit_sync_pending && known?.branches?.includes(name)) continue;
      if (!histories.has(sha)) {
        if (seenRaw.has(sha) && !snapRepo.commit_sync_pending) {
          histories.set(sha, [seenRaw.get(sha)]);
        } else if (snapRepo.commit_sync_pending) {
          const all = await githubPages(root + '/commits?sha=' + sha);
          for (const raw of all) if (raw?.sha) seenRaw.set(raw.sha, raw);
          histories.set(sha, all);
        } else {
          const collected = [];
          for (let page = 1; ; page++) {
            const response = await githubResponse(`${root}/commits?sha=${sha}&per_page=100&page=${page}`);
            const batch = await response.json();
            if (!Array.isArray(batch)) throw Error('GitHub returned an invalid collection');
            let hitKnown = false;
            for (const raw of batch) {
              collected.push(raw);
              if (raw?.sha) {
                if (seenRaw.has(raw.sha)) hitKnown = true;
                seenRaw.set(raw.sha, raw);
              }
            }
            const tail = batch[batch.length - 1];
            const tailKnown = tail && commitsBySha.get(repo + '/' + tail.sha)?.branches?.includes(name);
            if (hitKnown || tailKnown || !response.headers.get('Link')?.includes('rel="next"')) break;
          }
          histories.set(sha, collected);
        }
      }
      for (const raw of histories.get(sha)) {
        const event = commitEvent(raw, repo, name);
        if (event) found.push(event);
      }
    }
    return found;
  }

  async function syncRepoTags(snapRepo, commitsBySha) {
    const repo = snapRepo.name;
    const root = '/repos/' + ORG + '/' + encodeURIComponent(repo);
    let rawTags = [];
    let rawReleases = [];
    try {
      [rawTags, rawReleases] = await Promise.all([
        githubPages(root + '/tags'),
        githubPages(root + '/releases').catch(() => []),
      ]);
    } catch (error) {
      if (['404', '409'].includes(error.message)) return [];
      throw error;
    }
    const releasesByTag = new Map();
    for (const rel of rawReleases) {
      if (rel && rel.draft === false && rel.published_at && typeof rel.tag_name === 'string') {
        releasesByTag.set(clean(rel.tag_name), rel);
      }
    }
    const existingTags = new Map(data.events.filter(e => isTag(e) && e.repo === repo).map(e => [e.ref, e]));
    const found = [];
    let detachedLookups = 0;
    for (const raw of rawTags) {
      if (!raw || typeof raw.name !== 'string') continue;
      const ref = clean(raw.name);
      const sha = SHA.test(raw.commit?.sha) ? raw.commit.sha : null;
      const rel = releasesByTag.get(ref);
      releasesByTag.delete(ref);
      const prev = existingTags.get(ref);
      let commitEv = sha ? commitsBySha.get(repo + '/' + sha) : null;
      if (!commitEv && !prev?.date && sha && detachedLookups < 4) {
        detachedLookups += 1;
        try {
          const detail = await github(`${root}/commits/${sha}?per_page=1`);
          commitEv = commitEvent(detail, repo, '');
        } catch { /* ignore detached commit lookup error */ }
      }
      const date = utcIso(prev?.date_kind === 'tagged' ? prev.date : (rel?.published_at || commitEv?.date || prev?.date));
      if (!date) continue;
      const relTitle = rel ? clean(rel.name || rel.tag_name) : '';
      const title = relTitle && relTitle !== ref ? relTitle : (prev?.title || ref);
      const body = (rel ? clean(rel.body) : '') || prev?.body || '';
      const author = (rel ? actor(rel.author) : null) || prev?.author || commitEv?.author || { login: 'ahmedez-zouine', url: 'https://github.com/ahmedez-zouine', avatar: 'assets/founder-avatar.png' };
      const url = (rel ? safeLink(rel.html_url) : null) || orgUrl(repo) + '/releases/tag/' + encodeURIComponent(raw.name);
      found.push({
        type: 'tag',
        repo,
        ref,
        title,
        sha: sha || prev?.sha || undefined,
        body,
        date,
        date_kind: prev?.date_kind || (rel?.published_at ? 'released' : 'commit'),
        is_release: Boolean(rel || prev?.is_release),
        released_at: rel?.published_at ? utcIso(rel.published_at) : prev?.released_at,
        url,
        author,
      });
    }
    for (const [ref, rel] of releasesByTag) {
      const date = utcIso(rel.published_at);
      if (!date) continue;
      found.push({
        type: 'tag',
        repo,
        ref,
        title: clean(rel.name || rel.tag_name) || ref,
        body: clean(rel.body),
        date,
        date_kind: 'released',
        is_release: true,
        released_at: date,
        url: safeLink(rel.html_url) || orgUrl(repo) + '/releases/tag/' + encodeURIComponent(rel.tag_name),
        author: actor(rel.author),
      });
    }
    snapRepo.tags = found.length;
    if (found.length) {
      const sorted = [...found].sort((a, b) => b.date.localeCompare(a.date));
      const topTag = sorted[0];
      const topRel = sorted.find(t => t.is_release) || topTag;
      snapRepo.latest_tag = { name: topTag.ref, title: topTag.title, url: topTag.url, date: topTag.date, type: 'tag' };
      snapRepo.latest_release = { name: topRel.ref, title: topRel.title, url: topRel.url, date: topRel.date, type: topRel.is_release ? 'release' : 'tag' };
    }
    return found;
  }

  async function refreshCommitStats(live) {
    // Commit details use the same public rate limit as the rest of the live sync.
    const pending = data.events.filter(e => e.type === 'commit' && !hasLineChanges(e) && SHA.test(e.sha)
      && live.has(e.repo) && !unavailableCommitStats.has(eventKey(e))).slice(0, COMMIT_STAT_LIMIT);
    for (const event of pending) {
      const key = eventKey(event);
      const path = `/repos/${ORG}/${encodeURIComponent(event.repo)}/commits/${event.sha}?per_page=1`;
      try {
        const response = await githubResponse(path);
        const detail = await response.json();
        if (detail?.sha === event.sha && mergeLineChanges(event, detail.stats)) {
          const row = $('activity-list')?.querySelector(`[data-commit="${CSS.escape(key)}"]`);
          row?.querySelector('.activity-meta')?.append(lineChanges(event));
        } else unavailableCommitStats.add(key);
        const remaining = response.headers.get('X-RateLimit-Remaining');
        if (remaining != null && Number(remaining) <= 3) break;
      } catch (error) {
        if (!['404', '409', '422'].includes(error.message)) break;
        unavailableCommitStats.add(key);
      }
    }
  }

  async function pushedCommits(repo, payload) {
    if (!payload.ref?.startsWith('refs/heads/')) return [];
    const branch = clean(payload.ref.slice('refs/heads/'.length));
    const root = '/repos/' + ORG + '/' + encodeURIComponent(repo);
    if (SHA.test(payload.head) && !/^0+$/.test(payload.head)) {
      const comparing = SHA.test(payload.before) && !/^0+$/.test(payload.before);
      const path = comparing ? '/compare/' + payload.before + '...' + payload.head + '?'
        : '/commits?sha=' + payload.head + '&since=' + encodeURIComponent(data.generated_at) + '&';
      const commits = [];
      for (let page = 1; ; page++) {
        const result = await github(root + path + 'per_page=100&page=' + page);
        const batch = comparing ? result.commits : result;
        commits.push(...batch);
        if (batch.length < 100) break;
      }
      return commits.map((c) => commitEvent(c, repo, branch));
    }
    const items = [];
    for (const c of payload.commits || []) {
      if (SHA.test(c.sha)) items.push(commitEvent(await github(root + '/commits/' + c.sha), repo, branch));
    }
    return items;
  }

  function ticket(raw, type, repo) {
    const state = raw.merged_at ? 'merged' : raw.state;
    const e = {
      type, repo, number: raw.number, ref: '#' + raw.number, state,
      title: clean(raw.title), url: orgUrl(repo) + (type === 'pr' ? '/pull/' : '/issues/') + raw.number,
      created_at: raw.created_at, updated_at: raw.updated_at, closed_at: raw.closed_at,
      date: raw.merged_at || raw.closed_at || raw.updated_at || raw.created_at, author: actor(raw.user)
    };
    if (type === 'pr') {
      Object.assign(e, {
        merged_at: raw.merged_at, merged_by: actor(raw.merged_by),
        head: raw.head?.repo?.private === true ? null : clean(raw.head?.ref),
        base: clean(raw.base?.ref), additions: raw.additions, deletions: raw.deletions, changed_files: raw.changed_files
      });
    } else {
      Object.assign(e, {
        comments: raw.comments, assignees: (raw.assignees || []).map(actor).filter(Boolean),
        labels: (raw.labels || []).map((l) => ({ name: clean(l.name), color: /^[a-f0-9]{6}$/i.test(l.color) ? l.color : '777777' }))
      });
    }
    return e;
  }

  async function fromPublicEvent(raw, repo) {
    const p = raw.payload || {};
    const path = '/repos/' + ORG + '/' + encodeURIComponent(repo);
    if (raw.type === 'PushEvent') return pushedCommits(repo, p);
    if (raw.type === 'PullRequestEvent' || raw.type === 'IssuesEvent') {
      const pr = raw.type === 'PullRequestEvent';
      const number = p.number || (pr ? p.pull_request : p.issue)?.number;
      if (!Number.isSafeInteger(number) || number < 1) return [];
      const endpoint = path + (pr ? '/pulls/' : '/issues/') + number;
      const detail = await github(endpoint);
      if (pr && detail.head?.repo && detail.head.repo.private !== false) return [];
      const item = ticket(detail, pr ? 'pr' : 'issue', repo);
      if (pr) {
        let count = 0;
        for (let page = 1; ; page++) {
          const reviews = await github(endpoint + '/reviews?per_page=100&page=' + page);
          count += reviews.length;
          if (reviews.length < 100) break;
        }
        item.reviews = count;
      }
      return [item];
    }
    const release = p.release;
    if (raw.type === 'ReleaseEvent' && release?.draft === false && release.published_at) {
      const ref = clean(release.tag_name);
      const published = utcIso(release.published_at);
      return [{
        type: 'tag', repo, ref, title: clean(release.name || release.tag_name) || ref,
        body: clean(release.body), is_release: true, released_at: published, date_kind: 'released',
        url: safeLink(release.html_url), date: published, author: actor(release.author)
      }];
    }
    if (raw.type === 'CreateEvent' && p.ref_type === 'tag' && p.ref) {
      return [{
        type: 'tag', repo, ref: clean(p.ref), title: clean(p.ref), url: orgUrl(repo) + '/releases/tag/' + encodeURIComponent(p.ref),
        date: utcIso(raw.created_at), date_kind: 'tagged', author: actor(raw.actor)
      }];
    }
    return [];
  }

  function increment(object, field, by) {
    if (typeof object?.[field] === 'number') object[field] += by;
  }

  function normalizeSnapshotEvents(snap) {
    if (!Array.isArray(snap?.events)) return;
    const deduped = new Map();
    for (const ev of snap.events) {
      if (!ev) continue;
      const normDate = utcIso(ev.date);
      if (normDate) ev.date = normDate;
      if (isTag(ev)) {
        const key = eventKey(ev);
        const existing = deduped.get(key);
        if (existing) {
          const isRel = existing.is_release || ev.is_release || existing.type === 'release' || ev.type === 'release';
          const merged = {
            ...existing,
            ...ev,
            type: 'tag',
            is_release: Boolean(isRel),
            sha: existing.sha || ev.sha,
            body: (ev.type === 'release' ? ev.body : existing.body) || ev.body || existing.body || '',
            title: (ev.type === 'release' && ev.title && ev.title !== ev.ref ? ev.title : existing.title) || ev.ref,
            date: existing.date_kind === 'tagged' ? existing.date : (ev.date || existing.date),
          };
          deduped.set(key, merged);
          continue;
        }
        ev.type = 'tag';
      }
      deduped.set(eventKey(ev), ev);
    }
    snap.events = [...deduped.values()].sort((a, b) => b.date.localeCompare(a.date));
    if (Array.isArray(snap.repos) && snap.totals) {
      const tagCounts = new Map();
      for (const ev of snap.events) {
        if (isTag(ev)) tagCounts.set(ev.repo, (tagCounts.get(ev.repo) || 0) + 1);
      }
      for (const repo of snap.repos) {
        if (!Number.isFinite(repo.tags)) repo.tags = tagCounts.get(repo.name) || 0;
      }
      snap.totals.tags = snap.repos.reduce((sum, repo) => sum + (repo.tags || 0), 0);
    }
  }

  function mergeUpdates(items) {
    const byKey = new Map(data.events.map((e) => [eventKey(e), e]));
    let changed = false;
    const cutoff = new Date();
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
    for (const e of items) {
      const normDate = utcIso(e?.date || '');
      const stamp = Date.parse(normDate);
      if (!e || !e.url || !Number.isFinite(stamp)) continue;
      e.date = normDate;
      const key = eventKey(e);
      const prev = byKey.get(key);
      const repo = data.repos.find((r) => r.name === e.repo);
      if (!repo) continue;
      if (prev && e.type === 'commit') {
        if (mergeLineChanges(prev, e)) changed = true;
        const branches = new Set([...(prev.branches || []), prev.branch].filter(Boolean));
        if (!e.branch || branches.has(e.branch)) continue;
        branches.add(e.branch);
        byKey.set(key, { ...prev, branches: [...branches] });
        changed = true;
        continue;
      }
      if (prev && isTag(e)) {
        const nextTag = {
          ...prev,
          ...e,
          type: 'tag',
          sha: e.sha || prev.sha,
          body: e.body || prev.body || '',
          is_release: Boolean(prev.is_release || e.is_release),
          released_at: e.released_at || prev.released_at,
          date: prev.date_kind === 'tagged' ? prev.date : e.date,
        };
        if (JSON.stringify(nextTag) === JSON.stringify(prev)) continue;
        byKey.set(key, nextTag);
        changed = true;
        continue;
      }
      if (prev && e.date < prev.date) continue;
      if (prev && e.date === prev.date && e.updated_at === prev.updated_at && e.state === prev.state) continue;
      byKey.set(key, { ...prev, ...e });
      changed = true;
      const kindKey = isTag(e) ? 'tag' : e.type;
      const field = { pr: 'prs', issue: 'issues', commit: 'commits', tag: 'tags' }[kindKey];
      if (field && !prev) {
        increment(repo, field, 1);
        increment(data.totals, field, 1);
        if (e.type === 'commit') {
          if (stamp >= +cutoff) increment(repo, 'commits_year', 1);
          if (e.author?.login) {
            const person = data.contributors.find((a) => a.login.toLowerCase() === e.author.login.toLowerCase());
            if (person) person.commits += 1;
            else {
              data.contributors.push({ ...e.author, commits: 1 });
              data.totals.contributors = data.contributors.length;
            }
          }
        }
      }
      if (e.type === 'pr' || e.type === 'issue') {
        const change = Number(e.state === 'open') - Number(prev?.state === 'open');
        increment(repo, e.type === 'pr' ? 'open_prs' : 'open_issues', change);
        if (e.type === 'pr') {
          const merged = Number(e.state === 'merged') - Number(prev?.state === 'merged');
          increment(repo, 'merges', merged);
          increment(data.totals, 'merges', merged);
        }
      }
      if (stamp >= +cutoff) {
        if (prev && prev.date.slice(0, 10) in data.heatmap) data.heatmap[prev.date.slice(0, 10)]--;
        const day = e.date.slice(0, 10);
        data.heatmap[day] = (data.heatmap[day] || 0) + 1;
      }
    }
    if (changed) {
      data.events = [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date));
      data.totals.merge_events = data.events.filter(isMerge).length;
      data.totals.tags = data.events.filter(isTag).length;
      data.contributors.sort((a, b) => b.commits - a.commits);
    }
    return changed;
  }

  function publish() {
    window.activitySnapshot = data;
    window.dispatchEvent(new CustomEvent('activity:data', { detail: data }));
  }

  function formatStampLabel(stamp) {
    return Number.isFinite(stamp) ? 'Updated ' + dayName.format(stamp) + ', ' + timeName.format(stamp) + ' UTC' : 'Snapshot loaded';
  }

  function snapshotLabel() {
    if (!data?.generated_at) return 'Snapshot loaded';
    return formatStampLabel(Date.parse(data.generated_at));
  }

  function readSyncCache(stamp) {
    const minStamp = Date.parse(stamp);
    for (const store of [localStorage, sessionStorage]) {
      try {
        const raw = store.getItem(SYNC_CACHE);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Date.parse(parsed?.base) >= minStamp && validSnapshot(parsed.snapshot)) return parsed;
      } catch { /* storage unavailable */ }
    }
    return null;
  }

  function writeSyncCache(label, syncedAt = Date.now()) {
    if (!baseStamp || !data) return;
    const payload = JSON.stringify({ base: baseStamp, syncedAt, label, snapshot: data });
    for (const store of [localStorage, sessionStorage]) {
      try {
        store.setItem(SYNC_CACHE, payload);
        return;
      } catch { /* quota or storage unavailable */ }
    }
  }

  function snapshotChanged() {
    updateSelectors();
    buildCalendar();
    renderFeed();
    publish();
  }

  function validSnapshot(snapshot) {
    return snapshot?.org?.login?.toLowerCase() === ORG && Number.isFinite(Date.parse(snapshot.generated_at))
      && snapshot.totals && Array.isArray(snapshot.events) && Array.isArray(snapshot.repos)
      && snapshot.repos.every(repo => typeof repo?.name === 'string' && repo.private !== true
        && (repo.visibility == null || repo.visibility === 'public'));
  }

  async function fetchSnapshot(url = 'data/activity.json') {
    const sameOrigin = !/^https?:/i.test(url);
    const response = await fetch(url, {
      cache: 'no-cache',
      mode: 'cors',
      credentials: sameOrigin ? 'same-origin' : 'omit',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error('Snapshot unavailable');
    const snapshot = await response.json();
    if (!validSnapshot(snapshot)) throw Error('Invalid snapshot');
    return snapshot;
  }

  function fetchBranchSnapshot(manual) {
    const revision = manual ? Date.now() : Math.floor(Date.now() / 60000);
    return fetchSnapshot(`${BRANCH_SNAPSHOT}?v=${revision}`);
  }

  async function refreshSnapshot(manual) {
    const revision = manual ? Date.now() : Math.floor(Date.now() / 60000);
    const localUrl = `data/activity.json?v=${revision}`;
    let latest;
    if (isPublished) {
      const [pagesSnap, branchSnap] = await Promise.allSettled([
        fetchSnapshot(localUrl),
        manual ? fetchBranchSnapshot(true) : Promise.reject(Error('skip')),
      ]);
      const a = pagesSnap.status === 'fulfilled' ? pagesSnap.value : null;
      const b = branchSnap.status === 'fulfilled' ? branchSnap.value : null;
      latest = a && b
        ? (Date.parse(b.generated_at) > Date.parse(a.generated_at) ? b : a)
        : (a || b || await fetchBranchSnapshot(false));
    } else {
      latest = await fetchSnapshot(localUrl);
    }
    if (Date.parse(latest.generated_at) <= Date.parse(baseStamp)) return false;
    const repoIds = new Map(data.repos.map(repo => [repo.name, repo.id]));
    const matchingRepos = new Set(latest.repos.filter(repo => Number.isSafeInteger(repo.id) && repoIds.get(repo.name) === repo.id)
      .map(repo => repo.name));
    const existingCommits = new Map(data.events.filter(e => e.type === 'commit' && matchingRepos.has(e.repo))
      .map(e => [eventKey(e), e]));
    for (const e of latest.events) {
      if (e.type === 'commit') mergeLineChanges(e, existingCommits.get(eventKey(e)));
    }
    normalizeSnapshotEvents(latest);
    data = latest;
    baseStamp = latest.generated_at;
    seen.clear();
    unavailableCommitStats.clear();
    snapshotChanged();
    return true;
  }

  function updateFields(target, values) {
    let changed = false;
    for (const [key, value] of Object.entries(values)) {
      if (value != null && target[key] !== value) {
        target[key] = value;
        changed = true;
      }
    }
    return changed;
  }

  async function refreshPublicMembers() {
    const checkedAt = Date.now();
    const rows = await githubPages(`/orgs/${ORG}/public_members`);
    const previous = data.members || [];
    const protectedRoster = ['available', 'partial'].includes(data.visibility?.members);
    // Absence from the public list can mean a member hid their membership.
    const known = new Map(previous.map(person => [person.login.toLowerCase(), person]));
    const next = new Map([...known].filter(([login, person]) => login === 'ahmedez-zouine' || (protectedRoster && !person.live_public)));
    for (const raw of rows) {
      const profile = actor(raw);
      if (!profile) continue;
      const login = profile.login.toLowerCase();
      const person = { ...(known.get(login) || { live_public: true }) };
      updateFields(person, profile);
      next.set(login, person);
    }
    membersDue = checkedAt + MEMBERS_INTERVAL;
    if (next.size === previous.length && [...next].every(([login, profile]) => JSON.stringify(known.get(login)) === JSON.stringify(profile))) return;
    data.members = [...next.values()];
    data.totals.members = data.members.length;
    publish();
  }

  function isPublicRepo(repo) {
    return repo?.private === false && repo.visibility === 'public' && repo.owner?.login?.toLowerCase() === ORG
      && Number.isSafeInteger(repo.id) && typeof repo.name === 'string' && /^[\w.-]+$/.test(repo.name)
      && repo.full_name?.toLowerCase() === `${ORG}/${repo.name.toLowerCase()}`;
  }

  function updateLanguageTotals() {
    const combined = Object.create(null);
    for (const repo of data.repos) {
      for (const [name, bytes] of Object.entries(repo.languages || {})) combined[name] = (combined[name] || 0) + bytes;
    }
    data.languages = combined;
  }

  function removeObsoleteActivity(removed) {
    data.events = data.events.filter(event => !removed.has(event.repo));
    const cutoff = new Date();
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
    const contributors = new Map();
    data.heatmap = {};
    for (const event of data.events) {
      if (Date.parse(event.date) >= +cutoff) {
        const date = event.date.slice(0, 10);
        data.heatmap[date] = (data.heatmap[date] || 0) + 1;
      }
      if (event.type === 'commit' && event.author?.login) {
        const key = event.author.login.toLowerCase();
        if (!contributors.has(key)) contributors.set(key, { ...event.author, commits: 0 });
        contributors.get(key).commits++;
      }
    }
    data.contributors = [...contributors.values()].sort((a, b) => b.commits - a.commits);
    data.totals.contributors = data.contributors.length;
    data.totals.merge_events = data.events.filter(isMerge).length;
  }

  function reconcileRepositories(live) {
    const older = new Map(data.repos.map(repo => [repo.name, repo]));
    const removed = new Set(older.keys());
    let changed = false;
    const current = [...live.values()].map(raw => {
      let repo = older.get(raw.name);
      if (repo && (repo.id == null || repo.id === raw.id)) {
        removed.delete(raw.name);
      } else {
        repo = {
          name: raw.name, url: orgUrl(raw.name), description: '', languages: {},
          topics: (raw.topics || []).map(clean), license: clean(raw.license?.spdx_id === 'NOASSERTION' ? raw.license.name : raw.license?.spdx_id) || null,
          stars: raw.stargazers_count || 0, forks: raw.forks_count || 0, watchers: null,
          commits: 0, commits_year: 0, prs: 0, merges: 0, issues: 0, tags: 0, open_prs: 0, open_issues: 0,
          commit_sync_pending: true, tag_sync_pending: true, language_sync_pending: true, ci_status: 'unavailable',
        };
        changed = true;
      }
      const fields = {
        id: raw.id, created_at: raw.created_at, description: clean(raw.description) || repo.description,
        default_branch: clean(raw.default_branch), stars: raw.stargazers_count, forks: raw.forks_count,
        archived: raw.archived, fork: raw.fork,
      };
      if (updateFields(repo, fields)) changed = true;
      return repo;
    });
    if (!changed && !removed.size) return false;
    data.repos = current;
    if (removed.size) removeObsoleteActivity(removed);
    data.totals.repos = data.org.public_repos = current.length;
    for (const key of ['stars', 'forks', 'watchers', 'commits', 'prs', 'merges', 'issues', 'tags']) {
      data.totals[key] = current.reduce((sum, repo) => sum + (repo[key] || 0), 0);
    }
    updateLanguageTotals();
    return true;
  }

  async function refreshOrgStats() {
    const raw = await github(`/orgs/${ORG}`);
    if (raw.login?.toLowerCase() !== ORG) return;
    const changed = updateFields(data.org, {
      followers: raw.followers, name: clean(raw.name || raw.login), description: clean(raw.description),
      avatar: safeLink(raw.avatar_url, true), created_at: raw.created_at,
    });
    if (Number.isFinite(raw.followers)) data.totals.followers = raw.followers;
    if (changed) publish();
  }

  async function refreshEvents(live, commitsBySha, syncedRepos) {
    const response = await githubResponse(`/orgs/${ORG}/events?per_page=100`);
    const events = await response.json();
    if (!Array.isArray(events)) throw Error('GitHub returned an invalid event collection');
    eventsDue = Date.now() + Math.max(EVENTS_INTERVAL, Number(response.headers.get('X-Poll-Interval')) * 1000 || 0);
    const names = new Map([...live.values()].map(repo => [repo.full_name.toLowerCase(), repo]));
    const processedTickets = new Set();
    const ordered = [...events].reverse();
    for (let i = ordered.length - 1; i >= 0; i--) {
      const ev = ordered[i];
      if (ev.type === 'PullRequestEvent' || ev.type === 'IssuesEvent') {
        const pr = ev.type === 'PullRequestEvent';
        const num = ev.payload?.number || (pr ? ev.payload?.pull_request : ev.payload?.issue)?.number;
        const key = `${ev.repo?.name?.toLowerCase()}/${ev.type}/${num}`;
        if (processedTickets.has(key)) ordered[i] = { ...ev, _skipDuplicateTicket: true };
        else if (num) processedTickets.add(key);
      }
    }
    for (const event of ordered) {
      if (event.public !== true || event.created_at <= data.generated_at || seen.has(event.id)) continue;
      if (event._skipDuplicateTicket) {
        seen.add(event.id);
        continue;
      }
      const repo = names.get(event.repo?.name?.toLowerCase());
      if (!repo || (event.repo.id != null && event.repo.id !== repo.id)) continue;
      const ref = event.payload?.ref;
      const known = commitsBySha.get(`${repo.name}/${event.payload?.head}`);
      const knownPush = event.type === 'PushEvent' && (syncedRepos?.has(repo.name) || (ref?.startsWith('refs/heads/')
        && known?.branches?.includes(clean(ref.slice('refs/heads/'.length)))));
      if (!knownPush) {
        try {
          const updates = await fromPublicEvent(event, repo.name);
          if (mergeUpdates(updates)) snapshotChanged();
        } catch (error) {
          if (!['404', '409', '410', '422'].includes(error.message)) throw error;
        }
      }
      seen.add(event.id);
    }
  }

  async function synchronize(manual = false, checkSnapshot = true) {
    if (syncing) return;
    if (!data) { await load(); return; }
    window.clearTimeout(freshTimer);
    freshTimer = 0;
    lastAttempt = Date.now();
    syncing = true;
    if (button) {
      button.disabled = true;
      button.title = 'Refreshing activity…';
      button.setAttribute('aria-busy', 'true');
    }
    clearNotice();
    setSyncState('loading');
    if (manual && status) status.textContent = 'Updating…';
    const minWait = manual && !reduced.matches
      ? new Promise(resolve => window.setTimeout(resolve, 650))
      : Promise.resolve();
    let failure;
    let coreSynced = false;
    let snapshotUpdated = false;
    const onFailure = error => { if (!failure || error.message === 'rate') failure = error; };
    const saved = checkSnapshot ? refreshSnapshot(manual).then(updated => { snapshotUpdated = Boolean(updated); }).catch(onFailure) : null;
    try {
      const [reposResult] = await Promise.allSettled([
        githubPages(`/orgs/${ORG}/repos?type=public&sort=full_name`), saved, minWait,
      ]);
      const members = (manual || Date.now() >= membersDue) ? refreshPublicMembers().catch(onFailure) : null;
      try {
        if (reposResult.status === 'rejected') throw reposResult.reason;
        const live = new Map(reposResult.value.filter(isPublicRepo).map(repo => [repo.name, repo]));
        const reposReconciled = reconcileRepositories(live);
        if (reposReconciled) snapshotChanged();
        const commitsBySha = new Map(data.events.filter(event => event.type === 'commit').map(event => [`${event.repo}/${event.sha}`, event]));
        const pending = data.repos.filter(repo => repo.commit_sync_pending || repo.tag_sync_pending || (live.get(repo.name)?.pushed_at || '') > (repo.pushed_at || ''))
          .sort((a, b) => (live.get(b.name)?.pushed_at || '').localeCompare(live.get(a.name)?.pushed_at || ''));
        const syncedRepos = new Set();
        let pendingAllOk = true;
        for (const repo of pending) {
          try {
            const commits = await syncRepoCommits(repo, commitsBySha);
            const rawRepo = live.get(repo.name);
            repo.pushed_at = rawRepo.pushed_at;
            repo.commit_sync_pending = false;
            syncedRepos.add(repo.name);
            if (rawRepo.language || Object.keys(repo.languages || {}).length > 0) {
              repo.language_sync_pending = true;
            }
            let repoChanged = mergeUpdates(commits);
            if (repoChanged || commits.length) {
              for (const event of data.events) {
                if (event.type === 'commit' && event.repo === repo.name) commitsBySha.set(`${repo.name}/${event.sha}`, event);
              }
            }
            const tagEvents = await syncRepoTags(repo, commitsBySha);
            repo.tag_sync_pending = false;
            if (mergeUpdates(tagEvents)) repoChanged = true;
            data.totals.tags = data.repos.reduce((sum, r) => sum + (r.tags || 0), 0);
            if (repoChanged) snapshotChanged();
            else publish();
          } catch (error) {
            pendingAllOk = false;
            onFailure(error);
            if (error.message === 'rate') break;
          }
        }
        coreSynced = pendingAllOk;
        if (manual || Date.now() >= eventsDue) {
          await Promise.all([
            refreshOrgStats().catch(onFailure),
            refreshEvents(live, commitsBySha, syncedRepos).catch(onFailure),
          ]);
        }
        await refreshCommitStats(live);
        let languagesChanged = false;
        for (const repo of data.repos.filter(repo => repo.language_sync_pending)) {
          try {
            repo.languages = await github(`/repos/${ORG}/${encodeURIComponent(repo.name)}/languages`);
            repo.language_sync_pending = false;
            languagesChanged = true;
          } catch (error) {
            onFailure(error);
            if (error.message === 'rate') break;
          }
        }
        if (languagesChanged) {
          updateLanguageTotals();
          publish();
        }
      } finally { await members; }
    } catch (error) { onFailure(error); }
    finally {
      await minWait;
      const now = Date.now();
      const checkedLabel = formatStampLabel(now);
      if (!failure || (coreSynced && failure.message !== 'rate')) {
        clearNotice();
        writeSyncCache(checkedLabel, now);
        renderStatus(checkedLabel, { animate: manual });
        setSyncState(manual ? 'fresh' : 'ready');
        if (manual) {
          freshTimer = window.setTimeout(() => {
            if (!syncing && notice?.hidden) setSyncState('ready');
          }, 1400);
        }
        if (button) button.title = 'Refresh activity';
      } else {
        const prev = readSyncCache(baseStamp);
        const lastLabel = snapshotUpdated ? snapshotLabel() : (prev?.label || snapshotLabel());
        writeSyncCache(lastLabel, prev?.syncedAt || lastAttempt);
        renderStatus(lastLabel, { animate: manual });
        if (failure.message === 'rate') {
          showRateNotice(retryAt);
        } else if (manual || !navigator.onLine) {
          showOfflineNotice();
          if (button) button.title = 'Refresh activity';
        } else {
          clearNotice();
          setSyncState('ready');
          if (button) button.title = 'Refresh activity';
        }
      }
      syncing = false;
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    }
  }

  async function load() {
    if (loading) return;
    loading = true;
    if (button) button.disabled = true;
    setSyncState('loading');
    let cached = null;
    try {
      const snapshot = await fetchSnapshot().catch(error => {
        if (isPublished) return fetchBranchSnapshot(false);
        throw error;
      });
      cached = readSyncCache(snapshot.generated_at);
      baseStamp = cached?.base || snapshot.generated_at;
      data = cached?.snapshot || snapshot;
      normalizeSnapshotEvents(data);
      if (data.members?.length) membersDue = Date.now() + MEMBERS_INTERVAL;
      buildFeed();
      buildCalendar(true);
      publish();
      renderStatus(cached?.label || snapshotLabel());
      setSyncState('ready');
      document.documentElement.classList.add('activity-ready');
    } catch {
      data = null;
      renderStatus('Unavailable');
      setSyncState('offline');
      $('activity-feed').replaceChildren(el('p', { class: 'activity-empty' }, 'Could not load activity. Click Refresh to retry.'));
    } finally {
      loading = false;
      if (button) button.disabled = false;
    }
    lastAttempt = cached?.syncedAt || 0;
    if (data) {
      if (Date.now() < retryAt) {
        showRateNotice(retryAt);
        if (isPublished) void refreshSnapshot(false).catch(() => {});
      } else {
        void synchronize(false, isPublished);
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

  function syncIfDue(interval = REPO_INTERVAL) {
    if (data && !document.hidden && navigator.onLine && Date.now() - lastAttempt >= interval && Date.now() >= retryAt) {
      void synchronize();
    }
  }
  window.setInterval(() => syncIfDue(REPO_INTERVAL), 60000);
  window.addEventListener('focus', () => syncIfDue(FOCUS_INTERVAL));
  window.addEventListener('online', () => syncIfDue(FOCUS_INTERVAL));
  document.addEventListener('visibilitychange', () => syncIfDue(FOCUS_INTERVAL));
  void load();
})();
