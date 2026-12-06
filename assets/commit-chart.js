(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const figure = byId('commit-figure');
  const frame = byId('commit-chart-frame');
  const canvas = byId('commit-chart');
  if (!figure || !canvas) return;
  const ctx = canvas.getContext('2d');
  const tip = byId('commit-point-tip');
  const legend = byId('commit-legend');
  const legendWrap = byId('commit-legend-wrap');
  const filterInput = byId('commit-repo-filter');
  const moreBtn = byId('commit-series-more');
  const resetBtn = byId('commit-series-reset');
  const kbStatus = byId('commit-keyboard-status');
  const ranges = [...figure.querySelectorAll('[data-commit-range]')];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const number = new Intl.NumberFormat('en-US');
  const utc = {timeZone: 'UTC'};
  const rawDay = new Intl.DateTimeFormat('en-GB', {...utc, day: '2-digit', month: 'short'});
  const rawMonth = new Intl.DateTimeFormat('en-GB', {...utc, month: 'short', year: 'numeric'});
  const rawFull = new Intl.DateTimeFormat('en-GB', {...utc, day: '2-digit', month: 'short', year: 'numeric'});
  const rawWeekDay = new Intl.DateTimeFormat('en-GB', {...utc, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'});
  const rawTime = new Intl.DateTimeFormat('en-GB', {...utc, hour: '2-digit', minute: '2-digit'});
  const cleanSep = str => str.replace(/\bSept\b/g, 'Sep');
  const fmtDay = s => cleanSep(rawDay.format(s));
  const fmtMonth = s => cleanSep(rawMonth.format(s));
  const fmtFull = s => cleanSep(rawFull.format(s));
  const fmtWeekDay = s => cleanSep(rawWeekDay.format(s)).replace(',', ' ·');
  const fmtTime = s => rawTime.format(s) + ' UTC';
  const isoDay = s => new Date(s).toISOString().slice(0, 10);

  const DAY = 86_400_000;
  const PRIMARY_LIMIT = 6;

  // Classic crisp scientific palette matching the site's cobalt, teal, amber, and slate colors on white paper.
  const REPO_COLORS = {
    'cve2-custom-isa-extension': '#2055c5',
    'data-oriented-solver': '#1f7a5c',
    'cpu-gpu-portability-analyzer': '#c26a2d',
    'archsys-solvers.github.io': '#387ea2',
    '.github': '#64748b',
    'Frac2L': '#b84a62'
  };
  const PALETTE = [
    '#2055c5', '#1f7a5c', '#c26a2d', '#387ea2', '#64748b', '#b84a62',
    '#4f6d9a', '#487a51', '#a67538', '#775ba5', '#588b8a', '#9e5447'
  ];

  const colorCache = new Map(Object.entries(REPO_COLORS));
  const hidden = new Set();
  let spotlightRepo = null;
  let expandedRepos = false;
  let repoQuery = '';
  let snapshot = null;
  let range = 'days';
  let winStart = 0;
  let winEnd = 0;
  let reposMeta = [];
  let points = [];
  let hoveredPoint = null;
  let pinnedPoint = null;
  let animProgress = 1;
  let rafId = 0;
  const activePoint = () => pinnedPoint || hoveredPoint;

  function repoColor(name) {
    if (colorCache.has(name)) return colorCache.get(name);
    const idx = colorCache.size;
    const color = idx < PALETTE.length
      ? PALETTE[idx]
      : `hsl(${Math.round((idx * 137.508 + 210) % 360)} 44% 43%)`;
    colorCache.set(name, color);
    return color;
  }

  function safeCommitUrl(value) {
    try {
      const u = new URL(value);
      return u.protocol === 'https:' && u.hostname === 'github.com' && !u.username && !u.password ? u.href : null;
    } catch {
      return null;
    }
  }

  function renderDateSpan(target, first, last, singleStamp = null) {
    target.classList.toggle('is-active', singleStamp !== null);
    if (singleStamp !== null) {
      const t = document.createElement('time');
      t.dateTime = new Date(singleStamp).toISOString();
      t.textContent = fmtWeekDay(singleStamp) + ' · ' + fmtTime(singleStamp);
      target.replaceChildren(t);
      return;
    }
    const sameYear = new Date(first).getUTCFullYear() === new Date(last).getUTCFullYear();
    const t1 = document.createElement('time');
    t1.dateTime = isoDay(first);
    t1.textContent = (sameYear ? fmtDay : fmtFull)(first);
    const arrow = document.createElement('span');
    arrow.className = 'date-arrow';
    arrow.textContent = 'to';
    const t2 = document.createElement('time');
    t2.dateTime = isoDay(last);
    t2.textContent = fmtFull(last) + ' · UTC';
    target.replaceChildren(t1, arrow, t2);
  }

  function computeWindow(earliest) {
    const todayStart = Math.floor(Date.now() / DAY) * DAY;
    const todayEnd = todayStart + DAY - 1;
    if (range === 'week') return [todayStart - 6 * DAY, todayEnd];
    if (range === 'days') return [todayStart - 29 * DAY, todayEnd];
    if (range === 'weeks') return [todayStart - 83 * DAY, todayEnd];
    const firstDay = earliest != null ? Math.floor(earliest / DAY) * DAY - 2 * DAY : todayStart - 83 * DAY;
    return [Math.min(firstDay, todayStart - 30 * DAY), todayEnd];
  }

  function buildData() {
    if (!snapshot) return;
    const repos = [...(snapshot.repos || [])].sort((a, b) => a.name.localeCompare(b.name));
    const repoMap = new Map();
    for (const r of repos) {
      repoMap.set(r.name, {
        name: r.name,
        color: repoColor(r.name),
        count: 0,
        allTime: r.commits || 0
      });
    }

    let earliest = null;
    const rawCommits = [];
    const maxAllowed = (Math.floor(Date.now() / DAY) + 1) * DAY;
    for (const ev of snapshot.events || []) {
      if (ev.type !== 'commit' || !repoMap.has(ev.repo)) continue;
      const stamp = Date.parse(ev.date);
      if (!Number.isFinite(stamp) || stamp >= maxAllowed) continue;
      earliest = earliest === null ? stamp : Math.min(earliest, stamp);
      rawCommits.push({ev, stamp});
    }

    [winStart, winEnd] = computeWindow(earliest);
    const span = Math.max(1, winEnd - winStart);
    points = [];
    for (const {ev, stamp} of rawCommits) {
      if (stamp < winStart || stamp > winEnd) continue;
      const info = repoMap.get(ev.repo);
      info.count += 1;
      const d = new Date(stamp);
      const hour = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
      const lines = (ev.additions || 0) + (ev.deletions || 0);
      const radius = Math.min(5.6, 3.6 + Math.log10(1 + lines) * 0.48);
      let hash = 0;
      const seed = ev.sha || ev.ref || ev.title || '';
      for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
      points.push({
        repo: ev.repo,
        color: info.color,
        stamp,
        xNorm: range === 'week' ? (Math.floor((stamp - winStart) / DAY) + .5) / 7 : (stamp - winStart) / span,
        hour,
        radius,
        hash,
        title: ev.title || 'Commit',
        ref: ev.ref || (ev.sha ? ev.sha.slice(0, 7) : ''),
        url: safeCommitUrl(ev.url),
        additions: ev.additions,
        deletions: ev.deletions,
        px: 0,
        py: 0
      });
    }
    points.sort((a, b) => a.stamp - b.stamp);

    reposMeta = [...repoMap.values()].sort((a, b) =>
      b.count - a.count || b.allTime - a.allTime || a.name.localeCompare(b.name));
    for (const name of hidden) {
      if (!repoMap.has(name)) hidden.delete(name);
    }
  }

  function renderLegend() {
    const totalRepos = reposMeta.length;
    const hasOverflow = totalRepos > PRIMARY_LIMIT;
    if (filterInput) filterInput.hidden = !hasOverflow && !repoQuery;

    const filtered = repoQuery
      ? reposMeta.filter(r => r.name.toLowerCase().includes(repoQuery))
      : reposMeta;

    const shownList = (!repoQuery && hasOverflow && !expandedRepos)
      ? filtered.slice(0, PRIMARY_LIMIT)
      : filtered;

    if (legendWrap) {
      legendWrap.classList.toggle('is-scrollable', (expandedRepos || Boolean(repoQuery)) && shownList.length > PRIMARY_LIMIT);
    }

    if (moreBtn) {
      if (hasOverflow && !repoQuery) {
        moreBtn.hidden = false;
        const extra = totalRepos - PRIMARY_LIMIT;
        moreBtn.textContent = expandedRepos ? 'Show top ' + PRIMARY_LIMIT : '+' + number.format(extra) + ' more';
        moreBtn.setAttribute('aria-expanded', String(expandedRepos));
      } else {
        moreBtn.hidden = true;
      }
    }

    const focusName = legend.contains(document.activeElement) ? document.activeElement.dataset.repo : null;
    legend.replaceChildren(...shownList.map(repo => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.repo = repo.name;
      btn.style.setProperty('--series-color', repo.color);
      btn.setAttribute('aria-pressed', String(!hidden.has(repo.name)));
      btn.classList.toggle('is-spotlight', spotlightRepo === repo.name);
      const dot = document.createElement('span');
      dot.className = 'commit-dot';
      dot.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'commit-series-name';
      name.textContent = repo.name;
      name.title = repo.name;
      const val = document.createElement('span');
      val.className = 'commit-series-value';
      val.textContent = number.format(repo.count);
      btn.setAttribute('aria-label', `${repo.name}, ${number.format(repo.count)} ${repo.count === 1 ? 'commit' : 'commits'}`);
      btn.append(dot, name, val);
      li.append(btn);
      return li;
    }));
    if (repoQuery && !shownList.length) {
      const empty = document.createElement('li');
      empty.className = 'commit-legend-empty';
      empty.textContent = 'No matching repositories';
      legend.append(empty);
    }
    if (focusName) [...legend.querySelectorAll('button')].find(btn => btn.dataset.repo === focusName)?.focus({preventScroll: true});
    byId('commit-repo-count').textContent = repoQuery
      ? `${number.format(shownList.length)} of ${number.format(totalRepos)}` : number.format(totalRepos);
  }

  function layoutCollisions(visiblePoints, left, right, top, bottom) {
    const occupied = new Map();
    for (const p of visiblePoints) {
      const x = left + p.xNorm * (right - left);
      const y = bottom - (p.hour / 24) * (bottom - top);
      const cell = `${Math.round(x / 5)}/${Math.round(y / 5)}`;
      const overlaps = occupied.get(cell) || 0;
      occupied.set(cell, overlaps + 1);
      const offset = overlaps === 0 ? 0 : Math.min(10, Math.ceil(overlaps / 2) * 3.2) * (overlaps % 2 ? 1 : -1);
      p.px = Math.min(right - 4, Math.max(left + 4, x + offset));
      p.py = Math.min(bottom - 3, Math.max(top + 3, y));
    }
  }

  function drawMoonIcon(cx, cy) {
    ctx.save();
    ctx.strokeStyle = '#4f6585';
    ctx.lineWidth = 1.35;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const r = 4.5;
    const a1 = 0.28 * Math.PI;
    const a2 = 1.48 * Math.PI;
    ctx.arc(cx - 1, cy + 0.4, r, a1, a2, false);
    ctx.quadraticCurveTo(
      cx - 2.2,
      cy - 0.1,
      cx - 1 + r * Math.cos(a1),
      cy + 0.4 + r * Math.sin(a1)
    );
    ctx.closePath();
    ctx.stroke();
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(cx + 2.5, cy - 4.1);
    ctx.lineTo(cx + 5.1, cy - 4.1);
    ctx.lineTo(cx + 2.5, cy - 1.4);
    ctx.lineTo(cx + 5.1, cy - 1.4);
    ctx.stroke();
    ctx.restore();
  }

  function drawSleepBand(left, right, top, bottom, visiblePoints) {
    const y10 = Math.round(bottom - (10 / 24) * (bottom - top)) + 0.5;
    const bandH = bottom - y10;
    if (bandH < 24) return y10;

    ctx.save();
    ctx.beginPath();
    ctx.rect(left, y10, right - left, bandH);
    ctx.clip();

    ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
    ctx.fillRect(left, y10, right - left, bandH);

    ctx.beginPath();
    const step = 11;
    for (let x = left - bandH; x < right + bandH; x += step) {
      ctx.moveTo(x, bottom);
      ctx.lineTo(x + bandH, y10);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([4, 4]);
    ctx.moveTo(left, y10);
    ctx.lineTo(right, y10);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();
    ctx.restore();

    const plotW = right - left;
    if (plotW < 210) return y10;

    const sleepCount = visiblePoints.filter(p => p.hour < 10).length;
    const showTail = plotW >= 470;
    const labelMain = 'Sleep time';
    const labelHours = '00:00 to 10:00';
    const labelTail = showTail ? (sleepCount > 0 ? 'low-power mode (mostly)' : 'low-power mode') : '';
    const sep = ' · ';

    const fontMain = '500 11px "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
    const fontMono = '500 10.5px "JetBrains Mono", ui-monospace, Menlo, monospace';
    const fontTail = '400 10.5px "Inter", -apple-system, BlinkMacSystemFont, sans-serif';

    ctx.save();
    ctx.font = fontMain;
    const wMain = ctx.measureText(labelMain).width;
    const wSep1 = ctx.measureText(sep).width;
    ctx.font = fontMono;
    const wHours = ctx.measureText(labelHours).width;
    let wTailPart = 0;
    let wSep2 = 0;
    if (labelTail) {
      ctx.font = fontTail;
      wSep2 = ctx.measureText(sep).width;
      wTailPart = ctx.measureText(labelTail).width;
    }

    const iconSpace = 18;
    const padX = 11;
    const pillH = 22;
    const pillW = Math.min(plotW - 16, Math.ceil(padX * 2 + iconSpace + wMain + wSep1 + wHours + wSep2 + wTailPart));
    const pillY = Math.round(bottom - (6.65 / 24) * (bottom - top));

    const sleepDots = visiblePoints.filter(p => p.hour >= 4.2 && p.hour <= 9.2);
    let bestX = left + plotW * 0.5;
    if (sleepDots.length) {
      let bestScore = -Infinity;
      for (const frac of [0.5, 0.62, 0.38, 0.72, 0.28]) {
        const cx = Math.min(right - pillW / 2 - 10, Math.max(left + pillW / 2 + 10, left + plotW * frac));
        let minDist = Infinity;
        for (const d of sleepDots) {
          const dx = Math.max(0, Math.abs(d.px - cx) - pillW / 2);
          const dy = Math.abs(d.py - pillY);
          minDist = Math.min(minDist, Math.hypot(dx, dy * 1.8));
        }
        const score = minDist - Math.abs(frac - 0.5) * 14;
        if (score > bestScore) {
          bestScore = score;
          bestX = cx;
        }
      }
    }

    const boxX = Math.round(bestX - pillW / 2) + 0.5;
    const boxY = Math.round(pillY - pillH / 2) + 0.5;

    ctx.shadowColor = 'rgba(15, 23, 42, 0.04)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.93)';
    ctx.strokeStyle = '#d5dfec';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, pillW, pillH, 11);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.stroke();

    drawMoonIcon(boxX + padX + 5, pillY);

    let cursorX = boxX + padX + iconSpace;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    ctx.font = fontMain;
    ctx.fillStyle = '#334155';
    ctx.fillText(labelMain, cursorX, pillY + 0.5);
    cursorX += wMain;

    ctx.fillStyle = '#94a3b8';
    ctx.fillText(sep, cursorX, pillY + 0.5);
    cursorX += wSep1;

    ctx.font = fontMono;
    ctx.fillStyle = '#475569';
    ctx.fillText(labelHours, cursorX, pillY + 0.5);
    cursorX += wHours;

    if (labelTail) {
      ctx.font = fontTail;
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(sep, cursorX, pillY + 0.5);
      cursorX += wSep2;
      ctx.fillStyle = '#64748b';
      ctx.fillText(labelTail, cursorX, pillY + 0.5);
    }
    ctx.restore();
    return y10;
  }

  function draw() {
    if (!ctx) return;
    const {width, height} = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(width * dpr);
    const ph = Math.round(height * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    ctx.setTransform(pw / width, 0, 0, ph / height, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const left = 42;
    const right = width - 10;
    const top = 10;
    const bottom = height - 26;
    if (right <= left || bottom <= top) return;

    const visiblePoints = points.filter(p => !hidden.has(p.repo));
    layoutCollisions(visiblePoints, left, right, top, bottom);

    const weekly = range === 'week';
    if (weekly) {
      const column = (right - left) / 7;
      ctx.fillStyle = '#f8fafc';
      for (const i of [1, 3, 5]) ctx.fillRect(left + i * column, top, column, bottom - top);
    }

    const span = Math.max(1, winEnd - winStart);
    const ticks = [];
    if (weekly) {
      for (let i = 0; i < 7; i++) {
        if (width >= 420 || i % 2 === 0) ticks.push({frac: (i + .5) / 7, stamp: winStart + i * DAY, isEnd: i === 6});
      }
    } else {
      const tickCount = width < 380 ? 3 : width < 600 ? 5 : 7;
      for (let i = 0; i < tickCount - 1; i++) {
        const frac = i / (tickCount - 1);
        const xPos = left + frac * (right - left);
        if (right - xPos >= 78 || i === 0) {
          ticks.push({frac, stamp: winStart + frac * span, isEnd: false});
        }
      }
      ticks.push({frac: 1, stamp: winEnd, isEnd: true});
    }

    const y10 = Math.round(bottom - (10 / 24) * (bottom - top)) + 0.5;
    if (!weekly) {
      ctx.beginPath();
      for (const t of ticks) {
        const xPos = Math.round(left + t.frac * (right - left)) + 0.5;
        ctx.moveTo(xPos, top);
        ctx.lineTo(xPos, y10);
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#f3f6fa';
      ctx.stroke();
    }

    ctx.font = '400 10.5px "JetBrains Mono", ui-monospace, Menlo, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const hr of [0, 6, 12, 18, 24]) {
      const y = bottom - (hr / 24) * (bottom - top);
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.lineWidth = 1;
      ctx.strokeStyle = hr === 0 ? '#d5dce4' : (hr === 6 ? 'rgba(203, 213, 225, 0.45)' : '#edf1f6');
      ctx.stroke();
      ctx.fillStyle = hr === 6 ? '#7c8ba1' : '#64748b';
      ctx.fillText(String(hr).padStart(2, '0') + ':00', left - 8, y);
    }

    drawSleepBand(left, right, top, bottom, visiblePoints);

    ctx.beginPath();
    ctx.moveTo(left, bottom);
    ctx.lineTo(right, bottom);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#d5dce4';
    ctx.stroke();

    const useMonth = range === 'all' && span >= 120 * DAY;
    ticks.forEach((t, idx) => {
      const xPos = left + t.frac * (right - left);
      ctx.beginPath();
      ctx.moveTo(xPos, bottom);
      ctx.lineTo(xPos, bottom + 4);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.font = (t.isEnd ? '600 ' : '400 ') + '11px "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = t.isEnd ? '#111827' : '#64748b';
      ctx.textAlign = weekly ? 'center' : idx === 0 ? 'left' : t.isEnd ? 'right' : 'center';
      const label = (useMonth && !t.isEnd ? fmtMonth : fmtDay)(t.stamp);
      ctx.fillText(label, xPos, bottom + 15);
    });

    const cur = activePoint();

    if (cur && !hidden.has(cur.repo)) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(32, 85, 197, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cur.px, top);
      ctx.lineTo(cur.px, bottom);
      ctx.moveTo(left, cur.py);
      ctx.lineTo(right, cur.py);
      ctx.stroke();
      ctx.setLineDash([]);

      const timeTag = rawTime.format(cur.stamp);
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, Menlo, monospace';
      const tagW = Math.ceil(ctx.measureText(timeTag).width) + 8;
      const tagH = 16;
      const tagY = Math.min(bottom - tagH / 2, Math.max(top + tagH / 2, cur.py));
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(Math.max(1, left - 5 - tagW), tagY - tagH / 2, tagW, tagH, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(timeTag, Math.max(1, left - 5 - tagW) + tagW / 2, tagY + 0.5);
      ctx.restore();
    }

    const drawPoint = (p, dimmed) => {
      const delay = p.xNorm * 0.28;
      const localT = animProgress >= 1 ? 1 : Math.max(0, Math.min(1, (animProgress - delay) / 0.72));
      if (localT <= 0) return;
      const ease = 1 - (1 - localT) ** 3;
      const isSelected = p === cur;
      const r = (isSelected ? p.radius + 1.4 : p.radius) * ease;

      ctx.save();
      ctx.beginPath();
      ctx.arc(p.px, p.py, r, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = dimmed ? 0.14 : (isSelected ? 0.98 : 0.86);
      ctx.fill();
      ctx.lineWidth = 1.15;
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = dimmed ? 0.24 : 0.96;
      ctx.stroke();
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(p.px, p.py, r + 2.1, 0, Math.PI * 2);
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = 0.85;
        ctx.stroke();
      }
      ctx.restore();
    };

    if (spotlightRepo) {
      for (const p of visiblePoints) if (p.repo !== spotlightRepo) drawPoint(p, true);
      for (const p of visiblePoints) if (p.repo === spotlightRepo) drawPoint(p, false);
    } else {
      for (const p of visiblePoints) if (p !== cur) drawPoint(p, false);
      if (cur && !hidden.has(cur.repo)) drawPoint(cur, false);
    }
  }

  function showPointTip(p, isPinned = false) {
    if (!tip || !p) {
      if (tip) {
        tip.hidden = true;
        tip.classList.remove('is-pinned');
      }
      if (!pinnedPoint) canvas.style.cursor = 'crosshair';
      return;
    }
    tip.classList.toggle('is-pinned', isPinned);
    canvas.style.cursor = 'pointer';
    const dot = document.createElement('span');
    dot.className = 'tip-repo-dot';
    dot.style.backgroundColor = p.color;
    const repoEl = document.createElement('strong');
    repoEl.textContent = p.repo;
    const shaEl = document.createElement('span');
    shaEl.className = 'tip-sha';
    shaEl.textContent = p.ref;
    const head = document.createElement('div');
    head.className = 'tip-head';
    head.append(dot, repoEl, shaEl);

    const titleEl = document.createElement('div');
    titleEl.className = 'tip-title';
    titleEl.textContent = p.title;

    const metaEl = document.createElement('div');
    metaEl.className = 'tip-meta';
    const timeSpan = document.createElement('span');
    timeSpan.textContent = fmtWeekDay(p.stamp) + ' · ' + fmtTime(p.stamp);
    metaEl.append(timeSpan);
    if (Number.isFinite(p.additions) || Number.isFinite(p.deletions)) {
      const diffWrap = document.createElement('span');
      const plus = document.createElement('span');
      plus.className = 'tip-plus';
      plus.textContent = '+' + number.format(p.additions || 0);
      const minus = document.createElement('span');
      minus.className = 'tip-minus';
      minus.textContent = ' -' + number.format(p.deletions || 0);
      diffWrap.append(plus, minus);
      metaEl.append(diffWrap);
    }

    const nodes = [head, titleEl, metaEl];
    if (isPinned && p.url) {
      const linkEl = document.createElement('a');
      linkEl.className = 'tip-link';
      linkEl.href = p.url;
      linkEl.target = '_blank';
      linkEl.rel = 'noopener noreferrer';
      linkEl.textContent = 'View commit on GitHub \u2197';
      nodes.push(linkEl);
    }

    tip.replaceChildren(...nodes);
    tip.hidden = false;

    const frameRect = frame.getBoundingClientRect();
    const tipWidth = Math.min(296, frameRect.width - 16);
    const clampedX = Math.min(frameRect.width - tipWidth / 2 - 8, Math.max(tipWidth / 2 + 8, p.px));
    const placeBelow = p.py < 92;
    tip.classList.toggle('is-below', placeBelow);
    tip.style.left = `${clampedX}px`;
    tip.style.top = `${p.py}px`;
  }

  function updateSummary() {
    if (pinnedPoint && hidden.has(pinnedPoint.repo)) pinnedPoint = null;
    const cur = activePoint();
    const shownCur = cur && !hidden.has(cur.repo) ? cur : null;
    const visiblePoints = points.filter(p => !hidden.has(p.repo));
    const displayedCount = spotlightRepo
      ? visiblePoints.filter(p => p.repo === spotlightRepo).length
      : visiblePoints.length;
    byId('commit-chart-count').textContent = number.format(displayedCount);
    renderDateSpan(byId('commit-chart-dates'), winStart, winEnd, shownCur ? shownCur.stamp : null);

    if (resetBtn) resetBtn.hidden = hidden.size === 0;
    const msg = byId('commit-chart-message');
    msg.textContent = !reposMeta.length ? 'No public repositories'
      : hidden.size === reposMeta.length ? 'Select a repository below to show its commits'
      : !visiblePoints.length ? 'No commits in this period' : '';
    msg.hidden = !msg.textContent;

    renderLegend();
    showPointTip(shownCur, Boolean(pinnedPoint && shownCur === pinnedPoint));
    draw();
  }

  function animateScatter(shouldAnimate) {
    cancelAnimationFrame(rafId);
    if (!shouldAnimate || motion.matches) {
      animProgress = 1;
      updateSummary();
      return;
    }
    animProgress = 0;
    const start = performance.now();
    const duration = 380;
    function step(now) {
      animProgress = Math.min(1, (now - start) / duration);
      draw();
      if (animProgress < 1) rafId = requestAnimationFrame(step);
    }
    updateSummary();
    rafId = requestAnimationFrame(step);
  }

  function paint(animate) {
    hoveredPoint = null;
    pinnedPoint = null;
    spotlightRepo = null;
    buildData();
    animateScatter(animate);
  }

  for (const button of ranges) {
    button.addEventListener('click', () => {
      if (range === button.dataset.commitRange) return;
      range = button.dataset.commitRange;
      for (const option of ranges) option.setAttribute('aria-pressed', String(option === button));
      paint(true);
    });
  }

  legend.addEventListener('click', event => {
    const name = event.target.closest('button')?.dataset.repo;
    if (!name) return;
    if (hidden.has(name)) hidden.delete(name);
    else hidden.add(name);
    if (hoveredPoint?.repo === name && hidden.has(name)) hoveredPoint = null;
    if (pinnedPoint?.repo === name && hidden.has(name)) pinnedPoint = null;
    spotlightRepo = pinnedPoint ? pinnedPoint.repo : null;
    updateSummary();
  });

  legend.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse' || pinnedPoint) return;
    const name = event.target.closest('button')?.dataset.repo || null;
    if (name && hidden.has(name)) return;
    if (spotlightRepo !== name) {
      spotlightRepo = name;
      updateSummary();
    }
  });

  legend.addEventListener('pointerleave', () => {
    if (pinnedPoint) return;
    if (spotlightRepo !== null) {
      spotlightRepo = null;
      updateSummary();
    }
  });

  moreBtn?.addEventListener('click', () => {
    expandedRepos = !expandedRepos;
    renderLegend();
  });

  filterInput?.addEventListener('input', () => {
    repoQuery = filterInput.value.trim().toLowerCase();
    if (!pinnedPoint && spotlightRepo) {
      spotlightRepo = null;
      updateSummary();
    } else {
      renderLegend();
    }
  });

  resetBtn?.addEventListener('click', () => {
    hidden.clear();
    pinnedPoint = null;
    spotlightRepo = null;
    updateSummary();
    legend.querySelector('button')?.focus();
  });

  function nearestPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    let best = null;
    let bestDist = event.pointerType === 'touch' ? 18 : 14;
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      if (hidden.has(p.repo)) continue;
      const d = Math.hypot(mx - p.px, my - p.py);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  canvas.addEventListener('pointermove', event => {
    if (!points.length || event.pointerType !== 'mouse') return;
    const found = nearestPoint(event);
    if (pinnedPoint) {
      canvas.style.cursor = found ? 'pointer' : 'crosshair';
      return;
    }
    if (hoveredPoint !== found) {
      hoveredPoint = found;
      spotlightRepo = found ? found.repo : null;
      updateSummary();
    }
  });

  canvas.addEventListener('pointerleave', () => {
    if (pinnedPoint) return;
    if (hoveredPoint !== null || spotlightRepo !== null) {
      hoveredPoint = null;
      spotlightRepo = null;
      updateSummary();
    }
  });

  canvas.addEventListener('click', event => {
    const target = nearestPoint(event);
    if (!target) {
      if (pinnedPoint) {
        pinnedPoint = null;
        hoveredPoint = null;
        spotlightRepo = null;
        updateSummary();
      }
      return;
    }
    if (pinnedPoint === target) {
      if (target.url) window.open(target.url, '_blank', 'noopener,noreferrer');
      return;
    }
    pinnedPoint = target;
    hoveredPoint = target;
    spotlightRepo = target.repo;
    updateSummary();
  });

  document.addEventListener('pointerdown', event => {
    if (pinnedPoint && frame && !frame.contains(event.target)) {
      pinnedPoint = null;
      hoveredPoint = null;
      spotlightRepo = null;
      updateSummary();
    }
  });

  canvas.addEventListener('keydown', event => {
    const cur = activePoint();
    if (event.key === 'Enter' && cur?.url) {
      event.preventDefault();
      window.open(cur.url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (event.key === 'Escape') {
      pinnedPoint = hoveredPoint = spotlightRepo = null;
      if (kbStatus) kbStatus.textContent = '';
      if (snapshot) updateSummary();
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const visible = points.filter(p => !hidden.has(p.repo));
    if (!visible.length) return;
    event.preventDefault();
    const index = visible.indexOf(cur);
    const last = visible.length - 1;
    const position = {Home: 0, End: last, ArrowLeft: index < 0 ? last : Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1)}[event.key];
    pinnedPoint = visible[position];
    hoveredPoint = pinnedPoint;
    spotlightRepo = pinnedPoint.repo;
    updateSummary();
    if (kbStatus) kbStatus.textContent = `${pinnedPoint.repo}, ${pinnedPoint.title}, ${fmtWeekDay(pinnedPoint.stamp)}, ${fmtTime(pinnedPoint.stamp)}`;
  });

  canvas.addEventListener('blur', event => {
    if (frame?.contains(event.relatedTarget)) return;
    if (!pinnedPoint && hoveredPoint) {
      hoveredPoint = spotlightRepo = null;
      updateSummary();
    }
  });

  new ResizeObserver(() => { if (snapshot) draw(); }).observe(canvas);
  motion.addEventListener('change', () => { if (motion.matches) { cancelAnimationFrame(rafId); animProgress = 1; draw(); } });
  window.addEventListener('activity:data', event => {
    const first = !snapshot;
    snapshot = event.detail;
    for (const button of ranges) button.disabled = false;
    paint(first);
  });
  if (window.activitySnapshot) {
    snapshot = window.activitySnapshot;
    for (const button of ranges) button.disabled = false;
    paint(true);
  }
})();
