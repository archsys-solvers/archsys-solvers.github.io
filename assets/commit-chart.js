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
  const unitCountEl = byId('commit-chart-unit-count');
  const shapeButtons = [...figure.querySelectorAll('[data-commit-kind]')];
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

  // Calm, simple cool-spectrum palette (cobalt, teal, sky, and slate) on crisp white paper.
  const REPO_COLORS = {
    'cve2-custom-isa-extension': '#2055c5',
    'data-oriented-solver': '#0f766e',
    'cpu-gpu-portability-analyzer': '#3b82f6',
    'recir-contributing-meta': '#475569',
    'archsys-solvers.github.io': '#0284c7',
    '.github': '#94a3b8',
    'Frac2L': '#15803d',
    'hetero-roofline-bench': '#0d9488'
  };
  const PALETTE = [
    '#2055c5', '#0f766e', '#3b82f6', '#475569', '#0284c7', '#94a3b8',
    '#15803d', '#4f6d9a', '#0d9488', '#334155', '#2563eb', '#64748b'
  ];

  const colorCache = new Map(Object.entries(REPO_COLORS));
  const hidden = new Set();
  const hiddenKinds = new Set();
  const isPointVisible = p => !hidden.has(p.repo) && !hiddenKinds.has(p.kind);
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
    const rawEvents = [];
    const maxAllowed = (Math.floor(Date.now() / DAY) + 1) * DAY;
    for (const ev of snapshot.events || []) {
      const isTagEv = ev.type === 'tag' || ev.type === 'release';
      if ((ev.type !== 'commit' && ev.type !== 'pr' && !isTagEv) || !repoMap.has(ev.repo)) continue;
      const stamp = Date.parse(ev.date);
      if (!Number.isFinite(stamp) || stamp >= maxAllowed) continue;
      earliest = earliest === null ? stamp : Math.min(earliest, stamp);
      rawEvents.push({ev, stamp});
    }

    [winStart, winEnd] = computeWindow(earliest);
    const span = Math.max(1, winEnd - winStart);
    points = [];
    for (const {ev, stamp} of rawEvents) {
      if (stamp < winStart || stamp > winEnd) continue;
      const info = repoMap.get(ev.repo);
      info.count += 1;
      const d = new Date(stamp);
      const hour = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
      const lines = (ev.additions || 0) + (ev.deletions || 0);
      const isTagEv = ev.type === 'tag' || ev.type === 'release';
      const isRelease = ev.type === 'release' || ev.is_release === true;
      const kind = isTagEv ? 'tag' : (ev.type === 'pr' ? 'pr' : (ev.is_merge === true ? 'merge' : 'commit'));
      const radius = kind === 'tag'
        ? 4.75
        : kind === 'merge'
          ? Math.min(5.2, 4.1 + Math.log10(1 + lines) * 0.28)
          : kind === 'pr'
            ? Math.min(5.2, 4.0 + Math.log10(1 + lines) * 0.28)
            : Math.min(4.6, 2.9 + Math.log10(1 + lines) * 0.38);
      let hash = 0;
      const seed = ev.sha || ev.ref || ev.title || '';
      for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
      points.push({
        repo: ev.repo,
        color: info.color,
        kind,
        type: ev.type,
        isRelease,
        state: ev.state || '',
        stamp,
        xNorm: range === 'week' ? (Math.floor((stamp - winStart) / DAY) + .5) / 7 : (stamp - winStart) / span,
        hour,
        radius,
        hash,
        title: ev.title || (isTagEv ? (ev.ref || 'Tag') : ev.type === 'pr' ? 'Pull request' : 'Commit'),
        ref: isTagEv ? (ev.ref || (ev.sha ? ev.sha.slice(0, 7) : '')) : (ev.ref || (ev.sha ? ev.sha.slice(0, 7) : '')),
        url: safeCommitUrl(ev.url),
        additions: ev.additions,
        deletions: ev.deletions,
        px: 0,
        py: 0
      });
    }
    const kindOrder = { commit: 0, merge: 1, pr: 2, tag: 3 };
    points.sort((a, b) => a.stamp - b.stamp || kindOrder[a.kind] - kindOrder[b.kind]);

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

    const kindCounts = new Map();
    for (const p of points) {
      if (!hiddenKinds.has(p.kind)) kindCounts.set(p.repo, (kindCounts.get(p.repo) || 0) + 1);
    }
    const focusName = legend.contains(document.activeElement) ? document.activeElement.dataset.repo : null;
    legend.replaceChildren(...shownList.map(repo => {
      const repoCount = kindCounts.get(repo.name) || 0;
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
      val.textContent = number.format(repoCount);
      btn.setAttribute('aria-label', `${repo.name}, ${number.format(repoCount)} ${repoCount === 1 ? 'event' : 'events'}`);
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
    const gap = 2.4;
    const maxSpread = range === 'week'
      ? Math.max(20, Math.min(48, (right - left) / 14 - 3))
      : range === 'days' ? 28 : 20;
    const placed = [];

    // Sort by anchor x so horizontal neighbors are scanned in a tiny local window.
    const ordered = visiblePoints.map((p) => {
      const baseX = left + p.xNorm * (right - left);
      const baseY = Math.min(bottom - p.radius - 1, Math.max(top + p.radius + 1, bottom - (p.hour / 24) * (bottom - top)));
      return { p, baseX, baseY };
    }).sort((a, b) => a.baseX - b.baseX || a.baseY - b.baseY);

    for (const item of ordered) {
      const { p, baseX, baseY } = item;
      const minX = Math.max(left + p.radius + 1, baseX - maxSpread);
      const maxX = Math.min(right - p.radius - 1, baseX + maxSpread);
      const clampedBase = Math.min(maxX, Math.max(minX, baseX));

      // Collect horizontal forbidden intervals from nearby already-placed dots.
      const blockers = [];
      for (let i = placed.length - 1; i >= 0; i--) {
        const q = placed[i];
        if (clampedBase - q.px > maxSpread + p.radius + q.radius + gap + 6) continue;
        const dy = baseY - q.py;
        const minDist = p.radius + q.radius + gap;
        if (Math.abs(dy) >= minDist) continue;
        const dx = Math.sqrt(minDist * minDist - dy * dy);
        blockers.push([q.px - dx, q.px + dx]);
      }

      let chosenX = clampedBase;
      if (blockers.length) {
        const isFree = (cand) => {
          if (cand < minX || cand > maxX) return false;
          for (let i = 0; i < blockers.length; i++) {
            if (cand > blockers[i][0] + 0.01 && cand < blockers[i][1] - 0.01) return false;
          }
          return true;
        };

        if (!isFree(chosenX)) {
          const candidates = [];
          for (let i = 0; i < blockers.length; i++) {
            candidates.push(blockers[i][0], blockers[i][1]);
          }
          candidates.push(minX, maxX);
          let bestX = null;
          let bestDist = Infinity;
          for (const cand of candidates) {
            if (!isFree(cand)) continue;
            const d = Math.abs(cand - clampedBase);
            if (d < bestDist) {
              bestDist = d;
              bestX = cand;
            }
          }
          if (bestX !== null) {
            chosenX = bestX;
          } else {
            // Dense burst fallback: pick the position in [minX, maxX] with least overlap.
            let minPenalty = Infinity;
            const steps = 16;
            for (let s = 0; s <= steps; s++) {
              const cand = minX + ((maxX - minX) * s) / steps;
              let penalty = Math.abs(cand - clampedBase) * 0.08;
              for (let i = 0; i < blockers.length; i++) {
                if (cand > blockers[i][0] && cand < blockers[i][1]) {
                  penalty += Math.min(cand - blockers[i][0], blockers[i][1] - cand);
                }
              }
              if (penalty < minPenalty) {
                minPenalty = penalty;
                chosenX = cand;
              }
            }
          }
        }
      }

      p.px = chosenX;
      p.py = baseY;
      placed.push(p);
    }
  }

  function drawHourlyProfile(divX, histLeft, right, top, bottom, activePoints, accentColor) {
    const bins = new Array(12).fill(0);
    for (const p of activePoints) {
      const idx = Math.min(11, Math.max(0, Math.floor(p.hour / 2)));
      bins[idx] += 1;
    }
    const maxBin = Math.max(1, ...bins);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(divX, top);
    ctx.lineTo(divX, bottom);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#e6ecf4';
    ctx.stroke();

    const barMaxW = Math.max(24, right - histLeft - 26);
    const barH = 5.5;
    const ease = animProgress >= 1 ? 1 : 1 - (1 - animProgress) ** 3;

    ctx.font = '400 10px "JetBrains Mono", ui-monospace, Menlo, monospace';
    ctx.textBaseline = 'middle';

    for (let b = 0; b < 12; b++) {
      const midHr = b * 2 + 1;
      const y = bottom - (midHr / 24) * (bottom - top);
      const count = bins[b];
      const isPeak = count > 0 && count === maxBin;

      if (count > 0) {
        const w = Math.max(4, (count / maxBin) * barMaxW * ease);
        ctx.fillStyle = accentColor;
        ctx.globalAlpha = isPeak ? 0.94 : 0.58;
        ctx.beginPath();
        ctx.roundRect(histLeft, y - barH / 2, w, barH, barH / 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.font = (isPeak ? '600 ' : '400 ') + '10px "JetBrains Mono", ui-monospace, Menlo, monospace';
        ctx.fillStyle = isPeak ? '#111827' : '#64748b';
        ctx.textAlign = 'right';
        ctx.fillText(String(count), right, y + 0.5);
      }
    }

    ctx.font = '500 10.5px "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'left';
    ctx.fillText('By UTC hour', histLeft, bottom + 15);
    ctx.restore();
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

    const showProfile = width >= 680;
    const left = 42;
    const fullRight = width - 8;
    const right = showProfile ? width - 134 : width - 10;
    const top = 10;
    const bottom = height - 26;
    if (right <= left || bottom <= top) return;

    const visiblePoints = points.filter(isPointVisible);
    layoutCollisions(visiblePoints, left, right, top, bottom);

    const weekly = range === 'week';
    const span = Math.max(1, winEnd - winStart);
    const ticks = [];
    if (weekly) {
      for (let i = 0; i < 7; i++) {
        if (width >= 420 || i % 2 === 0) ticks.push({frac: (i + .5) / 7, stamp: winStart + i * DAY, isEnd: i === 6});
      }
    } else {
      const tickCount = (right - left) < 340 ? 3 : (right - left) < 540 ? 5 : 7;
      for (let i = 0; i < tickCount - 1; i++) {
        const frac = i / (tickCount - 1);
        const xPos = left + frac * (right - left);
        if (right - xPos >= 74 || i === 0) {
          ticks.push({frac, stamp: winStart + frac * span, isEnd: false});
        }
      }
      ticks.push({frac: 1, stamp: winEnd, isEnd: true});
    }

    if (!weekly) {
      ctx.beginPath();
      for (const t of ticks) {
        const xPos = Math.round(left + t.frac * (right - left)) + 0.5;
        ctx.moveTo(xPos, top);
        ctx.lineTo(xPos, bottom);
      }
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#f2f5f9';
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
      ctx.strokeStyle = hr === 0 ? '#d5dce4' : '#edf2f7';
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(String(hr).padStart(2, '0') + ':00', left - 8, y);
    }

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

    if (showProfile) {
      const profilePoints = spotlightRepo ? visiblePoints.filter(p => p.repo === spotlightRepo) : visiblePoints;
      const profileColor = spotlightRepo ? repoColor(spotlightRepo) : '#2055c5';
      drawHourlyProfile(right + 16, right + 30, fullRight, top, bottom, profilePoints, profileColor);
    }

    const cur = activePoint();

    if (cur && isPointVisible(cur)) {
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
      if (p.kind === 'merge') {
        const arm = r * 1.12;
        const traceStar = () => {
          ctx.beginPath();
          for (let i = 0; i < 3; i++) {
            const ang = (Math.PI / 2) + (i * Math.PI) / 3;
            const dx = Math.cos(ang) * arm;
            const dy = Math.sin(ang) * arm;
            ctx.moveTo(p.px - dx, p.py - dy);
            ctx.lineTo(p.px + dx, p.py + dy);
          }
        };
        ctx.lineCap = 'round';
        traceStar();
        ctx.lineWidth = isSelected ? 4.1 : 3.3;
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = dimmed ? 0.24 : 0.96;
        ctx.stroke();

        traceStar();
        ctx.lineWidth = isSelected ? 2.15 : 1.7;
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = dimmed ? 0.18 : (isSelected ? 1 : 0.92);
        ctx.stroke();

        if (isSelected) {
          ctx.beginPath();
          ctx.arc(p.px, p.py, arm + 2.4, 0, Math.PI * 2);
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }
      } else if (p.kind === 'pr') {
        const d = r * 1.16;
        const traceDiamond = (size) => {
          ctx.beginPath();
          ctx.moveTo(p.px, p.py - size);
          ctx.lineTo(p.px + size, p.py);
          ctx.lineTo(p.px, p.py + size);
          ctx.lineTo(p.px - size, p.py);
          ctx.closePath();
        };
        ctx.lineJoin = 'round';
        traceDiamond(d);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = dimmed ? 0.14 : (isSelected ? 0.98 : 0.9);
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = dimmed ? 0.24 : 0.96;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.px, p.py, Math.max(1.15, r * 0.28), 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = dimmed ? 0.35 : 0.96;
        ctx.fill();

        if (isSelected) {
          traceDiamond(d + 2.5);
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }
      } else if (p.kind === 'tag') {
        const s = r * 1.12;
        const traceTag = (scale) => {
          ctx.beginPath();
          ctx.moveTo(p.px - scale * 0.82, p.py - scale * 0.82);
          ctx.lineTo(p.px + scale * 0.08, p.py - scale * 0.82);
          ctx.lineTo(p.px + scale * 0.96, p.py + scale * 0.06);
          ctx.lineTo(p.px + scale * 0.06, p.py + scale * 0.96);
          ctx.lineTo(p.px - scale * 0.82, p.py + scale * 0.08);
          ctx.closePath();
        };
        ctx.lineJoin = 'round';
        traceTag(s);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = dimmed ? 0.14 : (isSelected ? 0.98 : 0.92);
        ctx.fill();
        ctx.lineWidth = 1.25;
        ctx.strokeStyle = '#ffffff';
        ctx.globalAlpha = dimmed ? 0.24 : 0.96;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.px - s * 0.34, p.py - s * 0.34, Math.max(1.05, r * 0.24), 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = dimmed ? 0.35 : 0.96;
        ctx.fill();

        if (isSelected) {
          traceTag(s + 2.4);
          ctx.lineWidth = 1.25;
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = 0.85;
          ctx.stroke();
        }
      } else {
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
      }
      ctx.restore();
    };

    if (spotlightRepo) {
      for (const p of visiblePoints) if (p.repo !== spotlightRepo) drawPoint(p, true);
      for (const p of visiblePoints) if (p.repo === spotlightRepo) drawPoint(p, false);
    } else {
      for (const p of visiblePoints) if (p !== cur) drawPoint(p, false);
      if (cur && isPointVisible(cur)) drawPoint(cur, false);
    }
  }

  function makeShapeSvg(kind, color) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'tip-shape');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.color = color;
    if (kind === 'merge') {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M6 1.8v8.4M2.36 3.9l7.28 4.2M9.64 3.9 2.36 8.1');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.75');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('fill', 'none');
      svg.append(path);
    } else if (kind === 'pr') {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M6 1.2 10.8 6 6 10.8 1.2 6Z');
      path.setAttribute('fill', 'currentColor');
      const inner = document.createElementNS(ns, 'circle');
      inner.setAttribute('cx', '6');
      inner.setAttribute('cy', '6');
      inner.setAttribute('r', '1.3');
      inner.setAttribute('fill', '#ffffff');
      svg.append(path, inner);
    } else if (kind === 'tag') {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M1.9 1.9h4.3l4.2 4.2-4.3 4.3-4.2-4.2Z');
      path.setAttribute('fill', 'currentColor');
      const hole = document.createElementNS(ns, 'circle');
      hole.setAttribute('cx', '4.25');
      hole.setAttribute('cy', '4.25');
      hole.setAttribute('r', '1.05');
      hole.setAttribute('fill', '#ffffff');
      svg.append(path, hole);
    } else {
      const circle = document.createElementNS(ns, 'circle');
      circle.setAttribute('cx', '6');
      circle.setAttribute('cy', '6');
      circle.setAttribute('r', '3.6');
      circle.setAttribute('fill', 'currentColor');
      svg.append(circle);
    }
    return svg;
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
    const shapeIcon = makeShapeSvg(p.kind, p.color);
    const repoEl = document.createElement('strong');
    repoEl.textContent = p.repo;
    const shaEl = document.createElement('span');
    shaEl.className = 'tip-sha';
    shaEl.textContent = p.ref;
    const head = document.createElement('div');
    head.className = 'tip-head';
    head.append(shapeIcon, repoEl, shaEl);

    const titleEl = document.createElement('div');
    titleEl.className = 'tip-title';
    titleEl.textContent = p.title;

    const metaEl = document.createElement('div');
    metaEl.className = 'tip-meta';
    if (p.kind !== 'commit') {
      const kindEl = document.createElement('span');
      kindEl.className = 'tip-kind';
      kindEl.textContent = p.kind === 'tag'
        ? (p.isRelease ? 'Release' : 'Tag')
        : p.kind === 'merge'
          ? 'Merge'
          : ('PR' + (p.state ? ' · ' + p.state : ''));
      metaEl.append(kindEl);
    }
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
      linkEl.textContent = p.kind === 'tag'
        ? (p.isRelease ? 'View release on GitHub \u2197' : 'View tag on GitHub \u2197')
        : (p.kind === 'pr' ? 'View pull request on GitHub \u2197' : 'View commit on GitHub \u2197');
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

  function renderKpis(scopedPoints) {
    const kpiBox = byId('commit-kpis');
    if (!kpiBox) return;
    if (!scopedPoints.length) {
      kpiBox.replaceChildren();
      return;
    }
    const activeDays = new Set(scopedPoints.map(p => isoDay(p.stamp))).size;
    const activeRepos = new Set(scopedPoints.map(p => p.repo)).size;
    const bins = new Array(12).fill(0);
    for (const p of scopedPoints) bins[Math.min(11, Math.max(0, Math.floor(p.hour / 2)))] += 1;
    let peakIdx = 0;
    for (let i = 1; i < 12; i++) if (bins[i] > bins[peakIdx]) peakIdx = i;
    const peakWindow = `${String(peakIdx * 2).padStart(2, '0')}:00 to ${String(peakIdx * 2 + 2).padStart(2, '0')}:00`;

    const makeItem = (val, label, flip = false) => {
      const span = document.createElement('span');
      span.className = 'calendar-kpi';
      const strong = document.createElement('strong');
      strong.textContent = val;
      if (flip) span.append(label + ' ', strong);
      else span.append(strong, ' ' + label);
      return span;
    };
    kpiBox.replaceChildren(
      makeItem(number.format(activeDays), activeDays === 1 ? 'active day' : 'active days'),
      makeItem(number.format(activeRepos), activeRepos === 1 ? 'active repo' : 'active repos'),
      makeItem(peakWindow, 'peak', true)
    );
  }

  function updateSummary() {
    if (pinnedPoint && !isPointVisible(pinnedPoint)) pinnedPoint = null;
    const cur = activePoint();
    const shownCur = cur && isPointVisible(cur) ? cur : null;
    const visiblePoints = points.filter(isPointVisible);
    const scopedPoints = spotlightRepo
      ? visiblePoints.filter(p => p.repo === spotlightRepo)
      : visiblePoints;
    byId('commit-chart-count').textContent = number.format(scopedPoints.length);
    if (unitCountEl) {
      const activeKinds = ['commit', 'merge', 'pr', 'tag'].filter(k => !hiddenKinds.has(k));
      const n = scopedPoints.length;
      if (activeKinds.length === 1) {
        const k = activeKinds[0];
        unitCountEl.textContent = k === 'commit' ? (n === 1 ? 'commit' : 'commits')
          : k === 'merge' ? (n === 1 ? 'merge' : 'merges')
          : k === 'tag' ? (n === 1 ? 'tag' : 'tags')
          : (n === 1 ? 'pull request' : 'pull requests');
      } else {
        unitCountEl.textContent = n === 1 ? 'event' : 'events';
      }
    }
    for (const btn of shapeButtons) {
      btn.setAttribute('aria-pressed', String(!hiddenKinds.has(btn.dataset.commitKind)));
    }
    renderKpis(scopedPoints);
    renderDateSpan(byId('commit-chart-dates'), winStart, winEnd, shownCur ? shownCur.stamp : null);

    if (resetBtn) resetBtn.hidden = hidden.size === 0 && hiddenKinds.size === 0;
    const msg = byId('commit-chart-message');
    msg.textContent = !reposMeta.length ? 'No public repositories'
      : hidden.size === reposMeta.length || hiddenKinds.size >= shapeButtons.length ? 'Select a repository or event type below to show activity'
      : !visiblePoints.length ? 'No activity in this period' : '';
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

  for (const btn of shapeButtons) {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.commitKind;
      if (!kind) return;
      if (hiddenKinds.has(kind)) hiddenKinds.delete(kind);
      else hiddenKinds.add(kind);
      if (hoveredPoint && !isPointVisible(hoveredPoint)) hoveredPoint = null;
      if (pinnedPoint && !isPointVisible(pinnedPoint)) pinnedPoint = null;
      updateSummary();
    });
  }

  resetBtn?.addEventListener('click', () => {
    hidden.clear();
    hiddenKinds.clear();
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
      if (!isPointVisible(p)) continue;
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
    const visible = points.filter(isPointVisible);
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
