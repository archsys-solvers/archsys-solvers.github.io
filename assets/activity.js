/* The checked-in snapshot is the first paint. Public GitHub requests only add newer activity. */
(() => {
  'use strict';

  const ORG = 'archsys-solvers';
  const API = 'https://api.github.com';
  const PROJECTS = 'https://github.com/' + ORG;
  const DAY = 86400000;
  const PAGE_SIZE = 8;
  const tabs = { all: 'All', commit: 'Commits', pr: 'Pull requests', merge: 'Merges', issue: 'Issues' };
  const filters = { tab: 'all', repo: '', author: '', search: '', day: '', shown: PAGE_SIZE };
  const $ = (id) => document.getElementById(id);
  const format = new Intl.NumberFormat('en-US');
  const dayName = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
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
  const dayKey = (stamp) => dateOf(stamp).toISOString().slice(0, 10);
  const isMerge = (e) => (e.type === 'pr' && e.state === 'merged') || (e.type === 'commit' && e.is_merge === true);
  const matchesTab = (e, tab) => tab === 'all' || tab === e.type || (tab === 'merge' && isMerge(e));
  const eventKey = (e) => [e.repo, e.type, e.sha || e.number || e.url].join('/');
  const orgUrl = (name) => PROJECTS + '/' + encodeURIComponent(name);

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

  function sparkline(days, monthCols) {
    const ns = 'http://www.w3.org/2000/svg';
    const weeks = [];
    for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7).reduce((s, d) => s + d.n, 0));
    const max = Math.max(1, ...weeks);
    const W = 1000, H = 44, top = 7, base = 39;
    const pts = weeks.map((v, i) => [((i + 0.5) / weeks.length) * W, base - (v / max) * (base - top)]);
    let line = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], mx = (x0 + x1) / 2;
      line += ' C' + mx.toFixed(1) + ' ' + y0.toFixed(1) + ' ' + mx.toFixed(1) + ' ' + y1.toFixed(1) + ' ' + x1.toFixed(1) + ' ' + y1.toFixed(1);
    }
    const area = line + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + base + ' L' + pts[0][0].toFixed(1) + ' ' + base + ' Z';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'calendar-spark');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const mid = ((top + base) / 2).toFixed(1);
    const vLines = monthCols.map((c) => '<line class="spark-gridline-v" x1="' + ((c / weeks.length) * W).toFixed(1) + '" y1="0" x2="' + ((c / weeks.length) * W).toFixed(1) + '" y2="' + H + '"/>').join('');
    svg.innerHTML = '<defs><linearGradient id="emerald-pulse-fill" x1="0" y1="0" x2="0" y2="1">'
      + '<stop offset="0" stop-color="#22c55e" stop-opacity=".36"/><stop offset="1" stop-color="#22c55e" stop-opacity=".03"/></linearGradient></defs>'
      + vLines
      + '<line class="spark-gridline" x1="0" y1="' + top + '" x2="' + W + '" y2="' + top + '"/>'
      + '<line class="spark-gridline" x1="0" y1="' + mid + '" x2="' + W + '" y2="' + mid + '"/>'
      + '<line class="spark-baseline" x1="0" y1="' + base + '" x2="' + W + '" y2="' + base + '"/>'
      + '<path class="spark-area" d="' + area + '"/>'
      + '<path class="spark-line" pathLength="1" d="' + line + '"/>';
    const wrap = el('div', { class: 'calendar-spark-wrap', 'aria-hidden': 'true' }, svg);
    const peakIndex = weeks.indexOf(max);
    weeks.forEach((v, idx) => {
      if (!v) return;
      const isPeak = idx === peakIndex && max > 0;
      const dot = el('span', { class: isPeak ? 'spark-peak-dot' : 'spark-week-node' });
      dot.style.left = (pts[idx][0] / W * 100).toFixed(2) + '%';
      dot.style.top = (pts[idx][1] / H * 100).toFixed(2) + '%';
      dot.style.setProperty('--col', idx);
      wrap.append(dot);
    });
    const axis = el('div', { class: 'calendar-spark-axis', 'aria-hidden': 'true' },
      el('span', {}, format.format(max)), el('span', {}, '0'));
    return [axis, wrap];
  }

  function buildCalendar(animate = false) {
    const root = $('contribution-calendar');
    const counts = data.heatmap || {};
    const today = dateOf(dayKey(Date.now()) + 'T00:00:00Z');
    const start = +today - (52 * 7 + today.getUTCDay()) * DAY;
    const days = [];
    for (let stamp = start; stamp <= today; stamp += DAY) {
      const key = dayKey(stamp);
      days.push({ stamp, key, n: counts[key] || 0 });
    }
    const positive = days.map((d) => d.n).filter(Boolean).sort((a, b) => a - b);
    const thresholds = [0.25, 0.5, 0.8].map((q) => positive[Math.floor(q * positive.length)] || 1);
    const months = el('div', { class: 'calendar-months', 'aria-hidden': 'true' });
    const grid = el('div', { class: 'calendar-days', role: 'group', 'aria-label': 'Filter activity by date. Use the arrow keys to move between days.' });
    const active = filters.day || days[days.length - 1].key;
    let lastLabel = -4;
    const monthCols = [];
    days.forEach(({ stamp, key, n }, index) => {
      const date = dateOf(stamp);
      const col = Math.floor(index / 7);
      if ((index === 0 || date.getUTCDate() === 1) && col - lastLabel >= 3 && col < 51) {
        const label = el('span', {}, date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }));
        label.style.gridColumn = (col + 1) + ' / span 3';
        months.append(label);
        if (col > 0) monthCols.push(col);
        lastLabel = col;
      }
      const level = n ? 1 + thresholds.filter((t) => n > t).length : 0;
      const description = dayName.format(date) + ' · ' + format.format(n) + (n === 1 ? ' event' : ' events');
      const cell = el('button', { type: 'button', class: 'calendar-cell', 'data-day': key, 'data-level': level, 'data-n': n,
        'aria-label': description, 'aria-pressed': String(filters.day === key), tabindex: key === active ? '0' : '-1' });
      cell.style.setProperty('--col', col);
      grid.append(cell);
    });
    const weekdays = el('div', { class: 'calendar-weekdays', 'aria-hidden': 'true' },
      ...['', 'Mon', '', 'Wed', '', 'Fri', ''].map((v) => el('span', {}, v)));
    const chart = el('div', { class: 'calendar-chart' },
      ...sparkline(days, monthCols),
      el('span', { 'aria-hidden': 'true' }), months, weekdays, grid);
    const scroller = el('div', { class: 'calendar-scroller' }, chart);
    const legend = el('span', { class: 'calendar-legend', 'aria-hidden': 'true' }, 'Less',
      ...[0, 1, 2, 3, 4].map((level) => el('i', { 'data-level': level })), 'More');
    const sum = days.reduce((n, day) => n + day.n, 0);
    const summary = format.format(sum) + (sum === 1 ? ' event' : ' events') + ' across 53 weeks';
    const readout = el('span', { class: 'calendar-readout' }, summary);
    const clear = el('button', { class: 'activity-date-clear', type: 'button', id: 'calendar-clear' }, icon('clear'), 'Clear date');
    clear.hidden = !filters.day;
    clear.addEventListener('click', () => { setDay(''); grid.querySelector('[tabindex="0"]').focus(); restoreReadout(); });
    const tooltip = el('div', { class: 'calendar-tooltip', 'aria-hidden': 'true' });
    root.replaceChildren(scroller, el('div', { class: 'calendar-footer' }, el('div', { class: 'calendar-description' }, readout, clear), legend), tooltip);

    const stats = calendarStats(days);
    const kpis = $('calendar-kpis');
    if (kpis) {
      const chip = (value, label) => el('span', { class: 'calendar-kpi' }, el('strong', {}, value), label);
      kpis.replaceChildren(
        chip(format.format(stats.active), stats.active === 1 ? 'active day' : 'active days'),
        chip(format.format(stats.best), 'day streak'),
        stats.peak.n ? chip(format.format(stats.peak.n), 'peak · ' + dateOf(stats.peak.stamp).toLocaleString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })) : null);
    }

    const cells = [...grid.children];
    function restoreReadout() {
      const selected = cells.find((cell) => cell.dataset.day === filters.day);
      readout.textContent = selected?.getAttribute('aria-label') || summary;
    }
    function showTip(cell) {
      const n = Number(cell.dataset.n);
      tooltip.replaceChildren(el('strong', {}, format.format(n) + (n === 1 ? ' event' : ' events')),
        ' · ' + dayName.format(dateOf(cell.dataset.day + 'T00:00:00Z')));
      const box = root.getBoundingClientRect();
      const r = cell.getBoundingClientRect();
      tooltip.style.left = (r.left - box.left + r.width / 2) + 'px';
      tooltip.style.top = (r.top - box.top) + 'px';
      tooltip.classList.add('is-visible');
      readout.textContent = cell.getAttribute('aria-label');
    }
    function hideTip() { tooltip.classList.remove('is-visible'); restoreReadout(); }
    grid.addEventListener('pointerover', (e) => { if (e.target.dataset.day) showTip(e.target); });
    grid.addEventListener('pointerleave', hideTip);
    grid.addEventListener('focusin', (e) => {
      if (e.target.dataset.day) showTip(e.target);
      for (const cell of cells) cell.tabIndex = cell === e.target ? 0 : -1;
    });
    grid.addEventListener('focusout', hideTip);
    scroller.addEventListener('scroll', () => tooltip.classList.remove('is-visible'), { passive: true });
    grid.addEventListener('click', (e) => {
      if (e.target.dataset.day) {
        setDay(e.target.dataset.day === filters.day ? '' : e.target.dataset.day);
        restoreReadout();
      }
    });
    grid.addEventListener('keydown', (e) => {
      const steps = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7, Home: -days.length, End: days.length };
      if (!(e.key in steps)) return;
      e.preventDefault();
      cells[Math.min(cells.length - 1, Math.max(0, cells.indexOf(e.target) + steps[e.key]))].focus();
    });
    restoreReadout();
    root.classList.remove('calendar-animate');
    if (animate && !reduced.matches) {
      void root.offsetWidth;
      root.classList.add('calendar-animate');
    }
    requestAnimationFrame(() => { scroller.scrollLeft = scroller.scrollWidth; });
  }

  function setDay(day) {
    filters.day = day;
    for (const cell of $('contribution-calendar').querySelectorAll('[data-day]')) {
      cell.setAttribute('aria-pressed', String(cell.dataset.day === day));
    }
    $('calendar-clear').hidden = !day;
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
    const changes = [];
    if (e.additions != null) changes.push(el('span', { class: 'activity-plus' }, '+' + format.format(e.additions)));
    if (e.deletions != null) changes.push(el('span', { class: 'activity-minus' }, '-' + format.format(e.deletions)));
    add('Line changes', changes);
    for (const [label, key] of [['Created', 'created_at'], ['Updated', 'updated_at'], ['Merged', 'merged_at'], ['Closed', 'closed_at'], ['Due', 'due_on']]) {
      if (e[key]) add(label, el('time', { datetime: e[key] }, dayName.format(dateOf(e[key])) + ', ' + timeName.format(dateOf(e[key])) + ' UTC'));
    }
    const body = e.body ? el('p', { class: 'activity-body' }, e.body) : null;
    if (!body && !fields.children.length) return null;
    return el('div', { class: 'activity-details' }, body, fields.children.length ? fields : null);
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
      el('span', { class: 'activity-ref' }, e.ref || ''), profile(e.author), labelChips);
    const detail = eventDetails(e);
    const time = el('time', { class: 'activity-time', datetime: e.date, title: dayName.format(dateOf(e.date)) + ', ' + timeName.format(dateOf(e.date)) + ' UTC' }, timeName.format(dateOf(e.date)) + ' UTC');
    const badge = el('span', { class: 'activity-badge ' + tone }, stateText);
    const action = el('div', { class: 'activity-actions' }, time);
    const row = el('li', { class: 'activity-row' }, el('span', { class: 'activity-sigil ' + tone, title: names[e.type] }, icon(mark)),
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
    if (filters.day && e.date.slice(0, 10) !== filters.day) return false;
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
    dateChip.lastChild.textContent = filters.day ? 'Clear date · ' + dayName.format(dateOf(filters.day + 'T00:00:00Z')) : '';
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
      setDay('');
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
    filters.search = filters.day = '';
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

  let retryAt = 0;
  async function github(path) {
    if (Date.now() < retryAt) throw Error('rate');
    const response = await fetch(API + path, {
      credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000),
    });
    if ([403, 429].includes(response.status)) {
      const retry = Number(response.headers.get('Retry-After')) * 1000;
      const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000;
      retryAt = Math.max(Date.now() + (retry || 60000), reset);
      throw Error('rate');
    }
    if (!response.ok) throw Error(String(response.status));
    return response.json();
  }

  function actor(raw) {
    const login = clean(raw?.login);
    return login ? { login, url: safeLink(raw.html_url) || 'https://github.com/' + encodeURIComponent(login), avatar: safeLink(raw.avatar_url, true) } : null;
  }

  const SHA = /^[a-f0-9]{40}$/i;
  const SYNC_CACHE = 'archsys:sync:v2';
  const SYNC_TTL = 90000;
  const OWNER_ALIASES = new Set(['ahmed ez-zouine', 'ahmed ezzouine', 'azouine', 'ubuntu']);
  let baseStamp = '';

  function resolveCommitAuthor(raw, commit) {
    const linked = actor(raw.author);
    if (linked) return linked;
    const name = clean(commit.author?.name).trim();
    const email = String(commit.author?.email || '').trim().toLowerCase();
    if (email === 'ahmed.ezzouine@um5r.ac.ma' || email.startsWith('aez-zoui@') || OWNER_ALIASES.has(name.toLowerCase())) {
      return { login: 'ahmedez-zouine', url: 'https://github.com/ahmedez-zouine', avatar: 'assets/founder-avatar.png' };
    }
    return { login: name || 'Unknown author' };
  }

  function commitEvent(raw, repo, branch) {
    const commit = raw.commit;
    if (!commit || !SHA.test(raw.sha)) return null;
    const [title, ...body] = clean(commit.message).split('\n');
    return { type: 'commit', repo, sha: raw.sha, ref: raw.sha.slice(0, 7), branch, branches: branch ? [branch] : [],
      title: title || 'Commit', body: body.join('\n').trim(), is_merge: raw.parents?.length > 1,
      date: commit.committer?.date || commit.author?.date, url: orgUrl(repo) + '/commit/' + raw.sha,
      author: resolveCommitAuthor(raw, commit),
      additions: raw.stats?.additions, deletions: raw.stats?.deletions };
  }

  async function syncRepoCommits(snapRepo, existingShas) {
    const repo = snapRepo.name;
    const branch = snapRepo.default_branch || 'main';
    const root = '/repos/' + ORG + '/' + encodeURIComponent(repo);
    const found = [];
    let sawNew = false;
    for (let page = 1; page <= 3; page++) {
      const batch = await github(root + '/commits?per_page=50&page=' + page);
      if (!Array.isArray(batch) || !batch.length) break;
      let hitExisting = false;
      for (const item of batch) {
        if (existingShas.has(repo + '/' + item.sha)) hitExisting = true;
        else sawNew = true;
        const ev = commitEvent(item, repo, branch);
        if (ev) found.push(ev);
      }
      if (hitExisting || batch.length < 50) break;
    }
    if (!sawNew) {
      const branches = await github(root + '/branches?per_page=25');
      if (Array.isArray(branches)) {
        for (const b of branches) {
          if (!b?.name || b.name === branch || existingShas.has(repo + '/' + b.commit?.sha)) continue;
          const batch = await github(root + '/commits?sha=' + encodeURIComponent(b.name) + '&per_page=25');
          if (Array.isArray(batch)) {
            for (const item of batch) {
              const ev = commitEvent(item, repo, clean(b.name));
              if (ev) found.push(ev);
            }
          }
        }
      }
    }
    return found;
  }

  async function pushedCommits(repo, payload) {
    const branch = clean(payload.ref?.replace(/^refs\/heads\//, ''));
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
    const e = { type, repo, number: raw.number, ref: '#' + raw.number, state,
      title: clean(raw.title), url: orgUrl(repo) + (type === 'pr' ? '/pull/' : '/issues/') + raw.number,
      created_at: raw.created_at, updated_at: raw.updated_at, closed_at: raw.closed_at,
      date: raw.merged_at || raw.closed_at || raw.updated_at || raw.created_at, author: actor(raw.user) };
    if (type === 'pr') {
      Object.assign(e, { merged_at: raw.merged_at, merged_by: actor(raw.merged_by),
        head: raw.head?.repo?.private === true ? null : clean(raw.head?.ref),
        base: clean(raw.base?.ref), additions: raw.additions, deletions: raw.deletions, changed_files: raw.changed_files });
    } else {
      Object.assign(e, { comments: raw.comments, assignees: (raw.assignees || []).map(actor).filter(Boolean),
        labels: (raw.labels || []).map((l) => ({ name: clean(l.name), color: /^[a-f0-9]{6}$/i.test(l.color) ? l.color : '777777' })) });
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
      const item = ticket(await github(endpoint), pr ? 'pr' : 'issue', repo);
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
      return [{ type: 'release', repo, ref: clean(release.tag_name), title: clean(release.name || release.tag_name),
        url: safeLink(release.html_url), date: release.published_at, author: actor(release.author) }];
    }
    if (raw.type === 'CreateEvent' && p.ref_type === 'tag' && p.ref) {
      return [{ type: 'tag', repo, ref: clean(p.ref), title: clean(p.ref), url: orgUrl(repo) + '/releases/tag/' + encodeURIComponent(p.ref),
        date: raw.created_at, author: actor(raw.actor) }];
    }
    return [];
  }

  function increment(object, field, by) {
    if (typeof object?.[field] === 'number') object[field] += by;
  }

  function mergeUpdates(items) {
    const byKey = new Map(data.events.map((e) => [eventKey(e), e]));
    let changed = false;
    const cutoff = new Date();
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
    for (const e of items) {
      const stamp = Date.parse(e?.date || '');
      if (!e || !e.url || !Number.isFinite(stamp)) continue;
      const key = eventKey(e);
      const prev = byKey.get(key);
      const repo = data.repos.find((r) => r.name === e.repo);
      if (!repo) continue;
      if (prev && e.type === 'commit') {
        const branches = new Set([...(prev.branches || []), prev.branch].filter(Boolean));
        if (!e.branch || branches.has(e.branch)) continue;
        branches.add(e.branch);
        byKey.set(key, { ...prev, branches: [...branches] });
        changed = true;
        continue;
      }
      if (prev && e.date < prev.date) continue;
      if (prev && e.date === prev.date && e.updated_at === prev.updated_at && e.state === prev.state) continue;
      byKey.set(key, { ...prev, ...e });
      changed = true;
      const field = { pr: 'prs', issue: 'issues', commit: 'commits' }[e.type];
      if (field && !prev) {
        increment(repo, field, 1);
        increment(data.totals, field, 1);
        if (e.type === 'commit') {
          if (stamp >= +cutoff) increment(repo, 'commits_year', 1);
          repo.pushed_at = [repo.pushed_at || '', e.date].sort().pop();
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
      data.contributors.sort((a, b) => b.commits - a.commits);
    }
    return changed;
  }

  function publish() {
    window.activitySnapshot = data;
    window.dispatchEvent(new CustomEvent('activity:data', { detail: data }));
  }

  function snapshotLabel() {
    if (!data?.generated_at) return 'Snapshot loaded';
    const stamp = Date.parse(data.generated_at);
    return Number.isFinite(stamp) ? 'Updated ' + dayName.format(stamp) + ', ' + timeName.format(stamp) + ' UTC' : 'Snapshot loaded';
  }

  function readSyncCache(stamp) {
    try {
      const raw = sessionStorage.getItem(SYNC_CACHE);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed?.base === stamp && parsed.snapshot?.events && parsed.snapshot?.repos ? parsed : null;
    } catch { return null; }
  }

  function writeSyncCache(label) {
    try {
      if (!baseStamp || !data) return;
      sessionStorage.setItem(SYNC_CACHE, JSON.stringify({ base: baseStamp, syncedAt: Date.now(), label, snapshot: data }));
    } catch { /* storage unavailable */ }
  }

  async function synchronize(manual = false) {
    if (syncing) return;
    if (!data) { await load(); return; }
    const status = $('sync-status');
    const button = $('sync-now');
    const label = new Date().toLocaleTimeString('en-GB', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }) + ' UTC';
    syncing = button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    if (manual) status.textContent = 'Checking GitHub';
    let failure = null;
    let metaChanged = false;
    let reposSynced = false;
    const updates = [];
    try {
      const [orgResult, reposResult, eventsResult] = await Promise.allSettled([
        github('/orgs/' + ORG),
        github('/orgs/' + ORG + '/repos?type=public&per_page=100'),
        github('/orgs/' + ORG + '/events?per_page=100'),
      ]);
      if (orgResult.status === 'fulfilled') {
        const raw = orgResult.value;
        if (raw.login?.toLowerCase() === ORG) {
          const fields = { followers: raw.followers, public_repos: raw.public_repos, name: clean(raw.name || raw.login),
            description: clean(raw.description), avatar: safeLink(raw.avatar_url, true), created_at: raw.created_at };
          for (const [key, value] of Object.entries(fields)) {
            if (value != null && data.org[key] !== value) { data.org[key] = value; metaChanged = true; }
          }
          if (Number.isFinite(raw.followers) && data.totals.followers !== raw.followers) {
            data.totals.followers = raw.followers;
            metaChanged = true;
          }
        }
      } else failure = orgResult.reason;

      if (reposResult.status === 'fulfilled' && Array.isArray(reposResult.value)) {
        reposSynced = true;
        const existingShas = new Set(data.events.filter((e) => e.type === 'commit' && e.sha).map((e) => e.repo + '/' + e.sha));
        const liveList = reposResult.value.filter((r) => r && r.private === false && r.owner?.login?.toLowerCase() === ORG && typeof r.name === 'string');
        for (const liveRepo of liveList) {
          let snapRepo = data.repos.find((r) => r.name.toLowerCase() === liveRepo.name.toLowerCase());
          if (!snapRepo) {
            snapRepo = {
              name: clean(liveRepo.name), url: orgUrl(liveRepo.name), description: clean(liveRepo.description),
              languages: liveRepo.language ? { [clean(liveRepo.language)]: 1 } : {},
              topics: Array.isArray(liveRepo.topics) ? liveRepo.topics.map(clean) : [],
              license: liveRepo.license?.spdx_id && liveRepo.license.spdx_id !== 'NOASSERTION' ? clean(liveRepo.license.spdx_id) : clean(liveRepo.license?.name) || null,
              default_branch: clean(liveRepo.default_branch || 'main'),
              stars: liveRepo.stargazers_count || 0, forks: liveRepo.forks_count || 0, watchers: 0,
              issues: 0, open_issues: 0, prs: 0, open_prs: 0, merges: 0, commits: 0, commits_year: 0,
              pushed_at: '', archived: Boolean(liveRepo.archived), fork: Boolean(liveRepo.fork),
              docs_url: null, ci: null, ci_status: 'available', latest_release: null, latest_tag: null
            };
            data.repos.push(snapRepo);
            data.totals.repos = data.repos.length;
            metaChanged = true;
          }
          if (Number.isFinite(liveRepo.stargazers_count) && snapRepo.stars !== liveRepo.stargazers_count) {
            snapRepo.stars = liveRepo.stargazers_count;
            data.totals.stars = data.repos.reduce((s, r) => s + (r.stars || 0), 0);
            metaChanged = true;
          }
          if (Number.isFinite(liveRepo.forks_count) && snapRepo.forks !== liveRepo.forks_count) {
            snapRepo.forks = liveRepo.forks_count;
            data.totals.forks = data.repos.reduce((s, r) => s + (r.forks || 0), 0);
            metaChanged = true;
          }
          if (liveRepo.default_branch && snapRepo.default_branch !== clean(liveRepo.default_branch)) {
            snapRepo.default_branch = clean(liveRepo.default_branch);
            metaChanged = true;
          }
          const livePush = Date.parse(liveRepo.pushed_at || '');
          const snapPush = Date.parse(snapRepo.pushed_at || '');
          if (Number.isFinite(livePush) && (!Number.isFinite(snapPush) || livePush > snapPush)) {
            try {
              updates.push(...await syncRepoCommits(snapRepo, existingShas));
              snapRepo.pushed_at = liveRepo.pushed_at;
              metaChanged = true;
            } catch (error) {
              if (error.message !== '404' && error.message !== '409') { failure = error; break; }
            }
          }
        }
      } else if (reposResult.status === 'rejected') {
        failure = reposResult.reason;
      }

      if (eventsResult.status === 'fulfilled' && Array.isArray(eventsResult.value)) {
        const repos = new Map(data.repos.filter((r) => r.private !== true).map((r) => [(ORG + '/' + r.name).toLowerCase(), r.name]));
        const latest = eventsResult.value.filter((e) => e.public === true && repos.has(e.repo?.name?.toLowerCase())
          && (!reposSynced || e.type !== 'PushEvent')
          && e.created_at > data.generated_at && !seen.has(e.id)).reverse();
        for (const e of latest) {
          try {
            updates.push(...await fromPublicEvent(e, repos.get(e.repo.name.toLowerCase())));
            seen.add(e.id);
          } catch (error) {
            if (error.message === '404' || error.message === '410') seen.add(e.id);
            else { failure = error; break; }
          }
        }
      } else if (!reposSynced && eventsResult.status === 'rejected') {
        throw eventsResult.reason;
      }

      const changed = mergeUpdates(updates);
      if (changed) { buildCalendar(); updateSelectors(); renderFeed(); }
      if (metaChanged || changed) publish();
      if (!failure) writeSyncCache(label);
    } catch (error) { failure = error; if (metaChanged) publish(); }
    finally {
      syncing = button.disabled = false;
      button.removeAttribute('aria-busy');
      status.textContent = !failure ? 'Synced at ' + label
        : !manual ? snapshotLabel()
        : failure.message === 'rate' ? 'Rate limit · ' + snapshotLabel().toLowerCase()
        : 'Offline · ' + snapshotLabel().toLowerCase();
    }
  }

  async function load() {
    const status = $('sync-status');
    const button = $('sync-now');
    button.disabled = true;
    let cached = null;
    try {
      const response = await fetch('data/activity.json', { cache: 'no-cache' });
      if (!response.ok) throw Error();
      const snapshot = await response.json();
      if (!Array.isArray(snapshot.events) || !Array.isArray(snapshot.repos) || !snapshot.org) throw Error();
      baseStamp = snapshot.generated_at || '';
      cached = readSyncCache(baseStamp);
      data = cached ? cached.snapshot : snapshot;
      buildFeed();
      buildCalendar(true);
      publish();
      status.textContent = cached?.label ? 'Synced at ' + cached.label : snapshotLabel();
      document.documentElement.classList.add('activity-ready');
    } catch {
      data = null;
      status.textContent = 'Snapshot unavailable';
      $('activity-feed').replaceChildren(el('p', { class: 'activity-empty' }, 'The activity snapshot could not be loaded. Select Sync now to retry.'));
    } finally { button.disabled = false; }
    if (data && (!cached || Date.now() - cached.syncedAt > SYNC_TTL)) {
      void synchronize(false);
    }
  }

  $('sync-now').addEventListener('click', () => { void synchronize(true); });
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
  window.setInterval(() => { if (data && !document.hidden && navigator.onLine) void synchronize(false); }, 5 * 60000);
  void load();
})();
