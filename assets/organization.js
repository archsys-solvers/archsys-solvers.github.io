(() => {
  'use strict';

  const number = new Intl.NumberFormat('en-US');
  const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const languageColors = {
    Assembly: '#626b38', C: '#53657a', 'C++': '#de667d', Python: '#3572a5', SystemVerilog: '#389caa',
    TypeScript: '#3178c6', Verilog: '#639477', VHDL: '#896da4', HTML: '#dc6c45', JavaScript: '#ddba42', CSS: '#775ba5',
    Rust: '#bc7546', Shell: '#78a94b', Makefile: '#487a51', CMake: '#498da3', Lua: '#454580',
    'Jupyter Notebook': '#d98a43', Tcl: '#b28144', TeX: '#6b8848', Dockerfile: '#477ca8',
    Batchfile: '#8b745d', MATLAB: '#b97739', Fortran: '#956d94', Perl: '#607da0', M4: '#ac7f9c',
    Stata: '#1a5f91', Jinja: '#a52a22', 'Linker Script': '#4f5d75', 'Filebench WML': '#6e7f80'
  };
  const fallbackColors = ['#618baa', '#aa7c59', '#758653', '#967499', '#588b8a', '#9d8457'];
  const paths = {
    repo: 'M5 4a1.5 1.5 0 0 1 1.5-1.5H18v14H6.5A1.5 1.5 0 0 0 5 18v.5A1.5 1.5 0 0 0 6.5 20H18 M5 4v14 M9 6h5',
    star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z',
    fork: 'M7 8v2.5l5 3.5v2 M17 8v2.5l-5 3.5 M9.5 5.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm10 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm-5 13a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
    commit: 'M3 12h5m8 0h5m-5 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    tag: 'M3.5 3.5h7.2l9.8 9.8a1.8 1.8 0 0 1 0 2.5l-4.7 4.7a1.8 1.8 0 0 1-2.5 0L3.5 10.7ZM7.6 7.6h.01',
    doc: 'M3 5c3-1.3 6.2-.8 9 1 2.8-1.8 6-2.3 9-1v14c-3-1.3-6.2-.8-9 1-2.8-1.8-6-2.3-9-1V5Zm9 1v14',
    code: 'm8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16',
    mail: 'M3 5h18v14H3z m1 1 8 7 8-7',
    person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
    link: 'M10.5 13.5a4 4 0 0 0 5.6.1l3.2-3.2a4 4 0 1 0-5.6-5.6l-2.1 2.1m1.9 3.6a4 4 0 0 0-5.6-.1l-3.2 3.2a4 4 0 1 0 5.6 5.6l2.1-2.1',
    down: 'm6 9 6 6 6-6',
    check: 'm5 12 4 4 10-10',
    cross: 'm6 6 12 12m0-12L6 18',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2',
    dash: 'M6 12h12',
    arrowUpRight: 'M7 17 17 7M9 7h8v8',
    pin: 'M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
    orcid: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 10.5v5M8.5 8v.01M11.5 15.5v-5h2.2a2.5 2.5 0 0 1 0 5h-2.2Z',
    pulse: 'M3 12h4l2.4-6 3.6 12 2.4-6H21',
    server: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6Zm0 9a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3Zm4-7.5h.01M8 16.5h.01',
    x: 'M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z'
  };

  function el(tag, className, ...children) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children.filter(child => child != null && child !== false));
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const filled = name === 'x';
    for (const [attr, value] of Object.entries({
      viewBox: '0 0 24 24', width: filled ? '14' : '16', height: filled ? '14' : '16',
      fill: filled ? 'currentColor' : 'none', stroke: filled ? 'none' : 'currentColor',
      'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true'
    })) svg.setAttribute(attr, value);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }

  function webURL(value) {
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch {
      return '';
    }
  }

  function link(url, className, ...content) {
    const href = webURL(url);
    const node = el(href ? 'a' : 'span', className, ...content);
    if (href) node.href = href;
    return node;
  }

  function textNumber(value) {
    return Number.isFinite(value) ? number.format(value) : 'Unavailable';
  }

  function prettyDate(value) {
    const stamp = Date.parse(value);
    return Number.isFinite(stamp) ? date.format(stamp) : null;
  }

  function prettyBytes(bytes) {
    let size = bytes;
    const units = ['B', 'kB', 'MB', 'GB', 'TB'];
    let index = 0;
    while (size >= 1000 && index < units.length - 1) {
      size /= 1000;
      index++;
    }
    return decimal.format(size) + ' ' + units[index];
  }

  function percent(part, total) {
    const value = total ? part / total * 100 : 0;
    return value > 0 && value < 0.1 ? '<0.1%' : decimal.format(value) + '%';
  }

  function langColor(name) {
    if (Object.hasOwn(languageColors, name)) return languageColors[name];
    let hash = 0;
    for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return fallbackColors[hash % fallbackColors.length];
  }

  function langEntries(map) {
    return Object.entries(map || {}).filter(([, bytes]) => Number.isFinite(bytes) && bytes > 0)
      .sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  }

  function disclosure(label, content, className = '', extraSummary = null, groupName = '') {
    const summaryLabel = el('span', 'org-summary-label', icon('down'), el('span', '', label));
    const summary = el('summary', '', summaryLabel, extraSummary);
    const details = el('details', ('org-details ' + className).trim(), summary, content);
    if (groupName) details.setAttribute('name', groupName);
    return details;
  }

  function compactNumber(n) {
    if (!Number.isFinite(n)) return '';
    if (Math.abs(n) >= 1000) return decimal.format(n / 1000) + 'k';
    return number.format(n);
  }

  function languageChart(entries, compact = false) {
    const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
    if (!total) {
      if (!compact) return el('p', 'org-empty org-language-empty', 'No language bytes reported.');
      const bar = el('div', 'org-language-bar');
      bar.setAttribute('aria-hidden', 'true');
      const seg = el('span');
      seg.style.flexGrow = '1';
      seg.style.backgroundColor = '#94a3b8';
      bar.append(seg);
      const swatch = el('span', 'org-swatch');
      swatch.style.backgroundColor = '#94a3b8';
      const row = el('ul', 'org-language-legend',
        el('li', 'org-language-key', swatch, el('span', '', 'Markdown'), el('span', 'org-share', 'Profile')));
      return el('div', 'org-language-chart org-compact-chart', bar, row);
    }
    const bar = el('div', 'org-language-bar');
    bar.setAttribute('aria-hidden', 'true');
    let chart;
    const legend = entries.map(([name, bytes]) => {
      const share = percent(bytes, total);
      const color = langColor(name);
      const segment = el('span');
      segment.style.flexGrow = String(bytes / total);
      segment.style.backgroundColor = color;
      segment.title = name + ' ' + share + ' (' + prettyBytes(bytes) + ')';
      bar.append(segment);
      const swatch = el('span', 'org-swatch');
      swatch.style.backgroundColor = color;
      const info = el('li', 'org-language-key', swatch, el('span', '', name), el('span', 'org-share', share));
      info.title = number.format(bytes) + ' bytes';
      if (!compact) {
        const on = () => { chart.classList.add('has-highlight'); segment.classList.add('is-active'); info.classList.add('is-active'); };
        const off = () => { chart.classList.remove('has-highlight'); segment.classList.remove('is-active'); info.classList.remove('is-active'); };
        info.addEventListener('pointerenter', on);
        info.addEventListener('pointerleave', off);
        segment.addEventListener('pointerenter', on);
        segment.addEventListener('pointerleave', off);
      }
      return info;
    });
    const shown = compact ? 2 : 6;
    const visibleItems = legend.slice(0, shown);
    if (compact && legend.length > shown) {
      const extraCount = legend.length - shown;
      const moreChip = el('li', 'org-language-more-chip', '+' + number.format(extraCount) + ' more');
      moreChip.title = entries.slice(shown).map(([n, b]) => n + ' ' + percent(b, total)).join(', ');
      visibleItems.push(moreChip);
    }
    const visible = el('ul', 'org-language-legend', ...visibleItems);
    chart = el('div', compact ? 'org-language-chart org-compact-chart' : 'org-language-chart', bar, visible);
    if (!compact && legend.length > shown) {
      const rest = el('ul', 'org-language-legend', ...legend.slice(shown));
      const moreLangs = disclosure('More languages (' + number.format(legend.length - shown) + ')', rest, 'org-more-languages', null, 'overview-breakdown');
      moreLangs.dataset.breakdownKey = 'languages';
      chart.append(moreLangs);
    }
    return chart;
  }

  function filterButton(label, filter, className, ...children) {
    const button = el('button', className, ...children);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => window.dispatchEvent(new CustomEvent('activity:filter', { detail: filter })));
    return button;
  }

  function panelTitle(title, note) {
    return el('div', 'org-panel-head', el('h3', '', title), note == null ? null : el('span', 'org-panel-note', note));
  }

  function breakdown(data, repos) {
    const languages = langEntries(data.languages);
    const bytes = languages.reduce((sum, [, value]) => sum + value, 0);
    const lang = el('div', 'org-panel org-analytics', panelTitle('Language distribution', prettyBytes(bytes)),
      languageChart(languages));
    const ranked = [...repos].sort((a, b) => (b.commits_year || 0) - (a.commits_year || 0) || a.name.localeCompare(b.name));
    const max = ranked[0]?.commits_year || 1;
    const rows = ranked.map((repo, i) => {
      const fill = el('span');
      fill.style.width = 100 * (repo.commits_year || 0) / max + '%';
      fill.style.setProperty('--bar-i', String(i));
      const mark = el('span', 'org-rank-track', fill);
      mark.setAttribute('aria-hidden', 'true');
      const row = filterButton('Filter activity by ' + repo.name, { repo: repo.name }, 'org-rank-row',
        el('span', 'org-rank-name', repo.name), mark, el('span', 'org-rank-value', textNumber(repo.commits_year)));
      return el('li', '', row);
    });
    const visibleLimit = 4;
    const visibleRows = rows.slice(0, visibleLimit);
    const rankPanel = el('div', 'org-panel org-analytics', panelTitle('Commits by repository', 'Last 12 months'),
      visibleRows.length ? el('ul', 'org-rank-list', ...visibleRows) : el('p', 'org-empty', 'No public repositories.'));
    if (rows.length > visibleLimit) {
      const moreRepos = disclosure('More repositories (' + number.format(rows.length - visibleLimit) + ')',
        el('ul', 'org-rank-list', ...rows.slice(visibleLimit)), 'org-more-languages org-more-repos', null, 'overview-breakdown');
      moreRepos.dataset.breakdownKey = 'repos';
      rankPanel.append(moreRepos);
    }
    return [lang, rankPanel];
  }

  function ciBadge(ci, visibility) {
    const labels = {
      success: 'Passing', failure: 'Failing', timed_out: 'Timed out', action_required: 'Action required',
      stale: 'Stale', cancelled: 'Cancelled', skipped: 'Skipped', neutral: 'Neutral', queued: 'Queued',
      in_progress: 'In progress', waiting: 'Waiting', requested: 'Requested', pending: 'Pending'
    };
    const state = ci?.status || '';
    const label = ci ? (Object.hasOwn(labels, state) ? labels[state] : 'Unavailable') : visibility === 'unavailable' ? 'CI unavailable' : 'No CI run';
    const style = state === 'success' ? 'pass' :
      ['failure', 'timed_out', 'action_required'].includes(state) ? 'fail' : 'neutral';
    const mark = style === 'pass' ? 'check' : style === 'fail' ? 'cross' : ci ? 'clock' : 'dash';
    const badge = link(ci?.url, 'org-ci org-ci-' + style, icon(mark), ci ? 'CI ' + label.toLowerCase() : label);
    if (ci?.name) badge.title = ci.name + ' · ' + label;
    return badge;
  }

  function countStat(value, title, name) {
    const metric = el('span', 'org-inline-stat', icon(name), textNumber(value), el('span', 'org-sr', ' ' + title));
    metric.title = title;
    return metric;
  }

  function repoDetails(repo, entries) {
    const list = el('dl', 'org-simple-details');
    function row(name, value) {
      if (value == null || value === '') return;
      list.append(el('div', 'org-simple-row', el('dt', '', name), el('dd', '', value)));
    }
    row('Branch', repo.default_branch || 'main');
    if (repo.license) row('License', repo.license);
    if (prettyDate(repo.pushed_at)) row('Updated', prettyDate(repo.pushed_at));
    if (repo.prs || repo.issues) {
      const parts = [];
      if (repo.merges) parts.push(number.format(repo.merges) + ' merged PR' + (repo.merges === 1 ? '' : 's'));
      if (repo.open_prs) parts.push(number.format(repo.open_prs) + ' open PR' + (repo.open_prs === 1 ? '' : 's'));
      if (repo.issues) parts.push(number.format(repo.open_issues) + '/' + number.format(repo.issues) + ' issues open');
      if (parts.length) row('PRs & issues', parts.join(' · '));
    }
    if (Number.isFinite(repo.additions) && Number.isFinite(repo.deletions)) {
      row('Line diff', el('span', 'org-diff-pair',
        el('span', 'org-diff-add', '+' + compactNumber(repo.additions)),
        ' ',
        el('span', 'org-diff-del', '-' + compactNumber(repo.deletions))));
    }
    if (repo.latest_tag || repo.latest_release) {
      const latest = repo.latest_tag || repo.latest_release;
      const label = latest.type === 'release' && repo.latest_release?.type === 'release' ? 'Latest release' : 'Latest tag';
      const wrap = el('span', 'org-tag-detail',
        link(latest.url, 'org-text-link', latest.name),
        repo.tags > 1 ? el('span', 'org-panel-note', ' · ' + number.format(repo.tags) + ' tags') : null);
      row(label, wrap);
    }
    const total = entries.reduce((s, [, b]) => s + b, 0);
    const extraLangs = entries.slice(2).filter(([, b]) => total && (b / total) >= 0.01).slice(0, 3);
    if (extraLangs.length) {
      row('Also uses', extraLangs.map(([n, b]) => n + ' (' + percent(b, total) + ')').join(' · '));
    }
    const topics = (repo.topics || []).slice(0, 5);
    if (topics.length) {
      const topicWrap = el('dd', 'org-topics');
      topics.forEach((topic, idx) => {
        if (idx > 0) topicWrap.append(' ');
        topicWrap.append(link('https://github.com/topics/' + encodeURIComponent(topic), 'org-topic', topic));
      });
      list.append(el('div', 'org-simple-row org-simple-topics', el('dt', '', 'Topics'), topicWrap));
    }
    return disclosure('Repository details', el('div', 'org-details-body', list), 'org-repo-details', null, 'repo-details');
  }

  const defaultDescriptions = {
    '.github': 'Organization profile, architecture benchmark summaries, and shared configuration for archsys-solvers.',
    'archsys-solvers.github.io': 'Public engineering activity hub, repository telemetry dashboard, and organization portal for archsys-solvers.'
  };

  const stackOverrides = {
    'data-oriented-solver': { label: 'C++17 · SIMD', color: '#de667d' },
    '.github': { label: 'Org Profile', color: '#2055c5' }
  };

  function repoCard(repo) {
    const entries = langEntries(repo.languages);
    const override = stackOverrides[repo.name];
    const primaryLang = override ? override.label : (entries[0]?.[0] || 'Repository');
    const tone = override ? override.color : (entries[0] ? langColor(entries[0][0]) : '#2055c5');
    const titleLink = link(repo.url, 'org-repo-title-link', el('span', '', repo.name), icon('arrowUpRight'));
    const title = el('h3', 'org-repo-name', titleLink);
    const desc = (!repo.description || repo.description.toLowerCase().startsWith('dsc of '))
      ? (defaultDescriptions[repo.name] || repo.description)
      : repo.description;
    const facts = el('div', 'org-inline-stats',
      countStat(repo.stars, 'stars', 'star'), countStat(repo.forks, 'forks', 'fork'), countStat(repo.commits, 'commits', 'commit'),
      repo.tags > 0 ? countStat(repo.tags, repo.tags === 1 ? 'tag' : 'tags', 'tag') : null);
    const links = el('div', 'org-repo-links',
      filterButton('Filter activity timeline by ' + repo.name, { repo: repo.name }, 'org-pill-link org-link-btn', icon('pulse'), 'Activity'),
      link(repo.url, 'org-pill-link', icon('code'), 'Code'));
    if (repo.docs_url) links.append(link(repo.docs_url, 'org-pill-link org-pill-docs', icon('doc'), 'Docs'));
    const latestTag = repo.latest_tag || repo.latest_release;
    const tagPill = latestTag
      ? filterButton('View tags for ' + repo.name + ' (' + latestTag.name + ')', { repo: repo.name, tab: 'tag' }, 'org-tag-pill', icon('tag'), latestTag.name)
      : null;
    const headLeft = el('div', 'org-card-badge-group',
      el('span', 'org-repo-symbol', icon('repo')),
      el('span', 'org-stack-pill', primaryLang),
      tagPill);
    const card = el('article', 'org-repo-card',
      el('div', 'org-card-head', headLeft, ciBadge(repo.ci, repo.ci_status)),
      title, desc ? el('p', 'org-repo-description', desc) : el('p', 'org-repo-description', ''),
      el('div', 'org-card-bottom', languageChart(entries, true),
        el('div', 'org-card-actions', facts, links), repoDetails(repo, entries)));
    card.style.setProperty('--repo-tone', tone);
    return card;
  }

  const OWNER_HANDLE = 'ahmedez-zouine';
  const OWNER_AVATAR = 'assets/founder-avatar.png';
  const OWNER_PORTRAIT = 'assets/founder-portrait.png';

  function avatar(person, large = false) {
    const box = el('span', 'org-avatar' + (large ? ' org-avatar-lg' : ''));
    box.setAttribute('aria-hidden', 'true');
    const displayName = person.name || person.login || '?';
    const initials = displayName.split(/[-\s]+/).map(s => s[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
    box.dataset.initials = initials;
    box.dataset.name = displayName;
    const isOwner = (person.login || '').toLowerCase() === OWNER_HANDLE;
    const src = isOwner ? OWNER_AVATAR : webURL(person.avatar);
    if (src) {
      const img = new Image();
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      img.width = img.height = large ? 52 : 32;
      img.addEventListener('error', () => {
        img.remove();
        box.dataset.weave = '';
        window.FabricAvatar?.weave(box);
      }, { once: true });
      img.src = src;
      box.append(img);
    } else {
      box.dataset.weave = '';
    }
    return box;
  }

  function founderPortrait(person) {
    const media = el('div', 'org-founder-portrait-media');
    const img = new Image();
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = person.name || 'Ahmed EZ-ZOUINE';
    img.width = 82;
    img.height = 98;
    img.src = OWNER_PORTRAIT;
    media.append(img);
    const status = el('span', 'avatar__status');
    status.dataset.status = 'online';
    status.setAttribute('aria-hidden', 'true');
    return el('div', 'org-founder-portrait', media, status);
  }

  function founderSpotlight(person) {
    const contact = el('a', 'org-contact', icon('mail'), 'Collaborate');
    contact.href = 'mailto:ahmed.ezzouine@um5r.ac.ma';
    contact.title = 'Request to join or collaborate with archsys-solvers';
    const orcidUrl = webURL(person.orcid) || 'https://orcid.org/0009-0006-3939-0642';
    const xUrl = webURL(person.x) || 'https://x.com/AHMED_EZZ0UINE';
    const links = el('div', 'org-founder-links',
      link(person.url, 'org-simple-link', icon('person'), 'GitHub'),
      ' ',
      link(xUrl, 'org-simple-link', icon('x'), 'X'),
      ' ',
      link(orcidUrl, 'org-simple-link', icon('orcid'), 'ORCID'));
    if (webURL(person.website) && person.website !== person.url) {
      links.append(' ', link(person.website, 'org-simple-link', icon('link'), 'Website'));
    }
    const cleanBio = person.bio && person.bio.replace(/[^a-z0-9]/gi, '').length >= 4
      ? person.bio
      : 'Scientific Computing Engineer';
    const roleBadge = el('span', 'org-role', 'Founder & Organization Owner');
    const rezipBtn = el('button', 'org-zip-close', 'Zip');
    rezipBtn.type = 'button';
    rezipBtn.setAttribute('data-zipper-close', '');
    rezipBtn.setAttribute('aria-label', 'Zip founder card closed');
    rezipBtn.title = 'Zip card closed';
    const locText = person.location || '/etc/init.d';
    const metaLine = el('div', 'org-founder-sub',
      link(person.url, 'org-founder-handle', '@' + person.login),
      el('span', 'org-founder-sep', '·'),
      el('span', 'org-founder-bio-inline', cleanBio));
    const locLine = el('span', 'org-person-loc org-founder-loc', icon('pin'), ' ' + locText);
    const info = el('div', 'org-founder-name', roleBadge, el('h3', '', person.name), metaLine, locLine);
    const actionBtns = el('div', 'org-founder-btns', contact, rezipBtn);
    const footer = el('div', 'org-founder-actions', links, actionBtns);
    const card = el('article', 'org-panel org-founder',
      el('div', 'org-founder-title', founderPortrait(person), info),
      footer);

    const content = el('div', 'zip__content', card);
    const flapL = el('div', 'zip__flap');
    flapL.setAttribute('aria-hidden', 'true');
    const flapR = el('div', 'zip__flap');
    flapR.setAttribute('aria-hidden', 'true');
    const cL = el('canvas', 'zip__canvas');
    cL.setAttribute('aria-hidden', 'true');
    const cR = el('canvas', 'zip__canvas');
    cR.setAttribute('aria-hidden', 'true');
    const cOv = el('canvas', 'zip__canvas');
    cOv.setAttribute('aria-hidden', 'true');
    const coverCopy = el('div', 'zip__cover-copy',
      el('div', 'zip__cover-left',
        el('span', 'zip__eyebrow', 'Founder'),
        el('span', 'zip__title', person.name || 'Ahmed EZ-ZOUINE')),
      el('div', 'zip__cover-right',
        el('span', 'zip__cue', el('span', '', 'Pull'), el('span', 'zip__cue-arrow', '↓'))));
    coverCopy.setAttribute('aria-hidden', 'true');
    const pull = el('button', 'zip__pull');
    pull.type = 'button';
    pull.setAttribute('role', 'slider');
    pull.setAttribute('aria-label', 'Unzip founder card');
    pull.setAttribute('aria-orientation', 'vertical');
    pull.setAttribute('aria-valuemin', '0');
    pull.setAttribute('aria-valuemax', '100');
    pull.setAttribute('aria-valuenow', founderZipOpen ? '100' : '0');

    const zip = el('div', 'fui fui-zipper zip org-founder-zip', content, flapL, flapR, cL, cR, cOv, coverCopy, pull);
    zip.setAttribute('data-zipper-auto', '');
    if (founderZipOpen) zip.setAttribute('data-open', '');
    zip.addEventListener('zipper:change', e => { founderZipOpen = Boolean(e.detail?.open); });
    return zip;
  }

  function contributorsPanel(people, memberRoles) {
    const ranked = [...people].sort((a, b) => b.commits - a.commits || a.login.localeCompare(b.login));
    const total = ranked.reduce((sum, person) => sum + (person.commits || 0), 0);
    const badgeNote = total ? number.format(total) + ' commits' : 'All-time';
    const stack = ranked.length && window.FabricAvatar
      ? window.FabricAvatar.createAvatarStack(ranked, {
          label: 'Top contributors',
          size: 'sm',
          maxVisible: 5,
          align: 'right',
          ownerHandle: OWNER_HANDLE,
          ownerAvatar: OWNER_AVATAR,
          onMoreClick: () => {
            const listEl = document.getElementById('top-contributor-list');
            if (!listEl) return;
            listEl.focus();
            listEl.scrollTo({ top: listEl.scrollHeight, behavior: 'smooth' });
          },
          onPersonClick: (person) => window.dispatchEvent(new CustomEvent('activity:filter', { detail: { author: person.login } })),
          getTooltip: (person) => {
            const role = memberRoles.get((person.login || '').toLowerCase());
            const commits = number.format(person.commits || 0) + (person.commits === 1 ? ' commit' : ' commits');
            const share = percent(person.commits || 0, total);
            return {
              title: person.login,
              subtitle: [role, `${commits} (${share})`].filter(Boolean).join(' · ')
            };
          }
        })
      : null;
    const headLeft = el('div', 'org-dir-head-meta',
      el('div', 'org-dir-title-wrap',
        el('h3', '', 'Top contributors'),
        ranked.length ? el('span', 'org-count-pill', number.format(ranked.length)) : null),
      el('span', 'org-panel-note', badgeNote));
    const head = el('div', 'org-panel-head org-dir-head', headLeft, stack);
    const panel = el('div', 'org-panel org-contrib-panel', head);
    if (!ranked.length) {
      panel.append(el('p', 'org-empty', 'No contributors recorded.'));
      return panel;
    }

    const rows = ranked.map((person, idx) => {
      const share = percent(person.commits, total);
      const fill = el('span');
      fill.style.width = (total ? Math.max(3, 100 * person.commits / total) : 0) + '%';
      fill.style.setProperty('--bar-i', String(Math.min(idx, 5)));
      const track = el('span', 'org-contrib-track', fill);
      track.setAttribute('aria-hidden', 'true');
      const commitLabel = number.format(person.commits) + (person.commits === 1 ? ' commit' : ' commits');
      const role = memberRoles.get((person.login || '').toLowerCase());
      const nameWrap = el('span', 'org-contrib-identity',
        el('span', 'org-contrib-login', person.login),
        role ? el('small', 'org-role-subtle', ' ' + role) : null);
      const account = link(person.url, 'org-person-link', avatar(person), nameWrap);
      const filter = filterButton('Filter timeline by ' + person.login + ' (' + commitLabel + ', ' + share + ')',
        { author: person.login }, 'org-contrib-share',
        track,
        el('span', 'org-contrib-count', number.format(person.commits)),
        el('span', 'org-share', share));
      return el('li', 'org-contrib-row', account, filter);
    });

    const list = el('ol', 'org-contributors' + (ranked.length > 3 ? ' is-scrollable' : ''), ...rows);
    list.id = 'top-contributor-list';
    if (ranked.length > 3) {
      list.tabIndex = 0;
      list.setAttribute('aria-label', 'Top contributors');
    }
    panel.append(list);
    return panel;
  }

  function directory(title, people, group, visibility, extraNote = null) {
    const restricted = visibility === 'unavailable' || visibility === 'partial';
    const count = !people.length && restricted ? null : number.format(people.length);
    const notes = {
      unavailable: 'The current snapshot has no access to this directory.',
      partial: 'GitHub returned a partial directory.',
      public: 'Showing publicly visible accounts.'
    };
    const rows = people.map(person => {
      const roleText = group === 'members' ? person.role : (group === 'followers' ? null : 'Collaborator');
      const topRow = el('span', 'org-person-top',
        el('span', 'org-person-handle', person.login),
        roleText ? el('small', 'org-role-subtle', ' ' + roleText) : null);
      const locRow = person.location ? el('span', 'org-person-loc', icon('pin'), ' ' + person.location) : null;
      const item = link(person.url, 'org-person-item',
        avatar(person),
        el('span', 'org-person-info', topRow, locRow));
      return el('li', '', item);
    });
    const stack = people.length && window.FabricAvatar
      ? window.FabricAvatar.createAvatarStack(people, {
          label: title,
          size: 'sm',
          maxVisible: 5,
          align: 'right',
          ownerHandle: OWNER_HANDLE,
          ownerAvatar: OWNER_AVATAR,
          getTooltip: (person) => {
            const roleText = group === 'members' ? person.role : (group === 'followers' ? null : 'Collaborator');
            return {
              title: '@' + person.login,
              subtitle: [roleText, person.location].filter(Boolean).join(' · ')
            };
          }
        })
      : null;
    const headLeft = el('div', 'org-dir-head-meta',
      el('div', 'org-dir-title-wrap', el('h3', '', title), count != null ? el('span', 'org-count-pill', count) : null),
      extraNote ? el('span', 'org-panel-note', extraNote) : null);
    const head = el('div', 'org-panel-head org-dir-head', headLeft, stack);
    return el('div', 'org-panel org-directory', head,
      rows.length ? el('ul', 'org-person-grid', ...rows) : null,
      !rows.length && !restricted ? el('p', 'org-empty', 'No ' + title.toLowerCase() + ' listed.') : null,
      notes[visibility] ? el('p', 'org-scope-note', notes[visibility]) : null);
  }

  const REPOSITORY_BATCH = 12;
  const repositoryToolbar = document.getElementById('repository-toolbar');
  const repositoryGrid = document.getElementById('repository-grid');
  const repositorySearch = document.getElementById('repository-search');
  const repositorySort = document.getElementById('repository-sort');
  const repositoryMore = document.getElementById('repository-more');
  const repositoryCount = document.getElementById('repository-count');
  const repositoryOrder = {
    updated: (a, b) => (b.pushed_at || b.created_at || '').localeCompare(a.pushed_at || a.created_at || ''),
    commits: (a, b) => (b.commits || 0) - (a.commits || 0),
    name: (a, b) => a.name.localeCompare(b.name)
  };
  let directoryRepos = [];
  let shownRepos = REPOSITORY_BATCH;

  function renderRepositoryDirectory(append = false) {
    if (!repositoryGrid) return;
    const query = repositorySearch ? repositorySearch.value.trim().toLowerCase() : '';
    const terms = query ? query.split(/\s+/) : [];
    const sortMode = repositorySort ? repositorySort.value : '';
    const compare = repositoryOrder[sortMode];
    const results = directoryRepos.filter(repo => {
      if (!terms.length) return true;
      const searchable = [repo.name, repo.description, ...Object.keys(repo.languages || {}), ...(repo.topics || [])].join(' ').toLowerCase();
      return terms.every(term => searchable.includes(term));
    });
    if (compare && (terms.length || sortMode !== 'updated')) {
      results.sort((a, b) => compare(a, b) || a.name.localeCompare(b.name));
    }

    const openDetails = new Set([...repositoryGrid.querySelectorAll('details[open]')].map(node =>
      [node.closest('article')?.querySelector('h3')?.textContent, node.className].join('/')));
    const start = append ? repositoryGrid.children.length : 0;
    const cards = results.slice(start, shownRepos).map((repo, idx) => {
      const card = repoCard(repo);
      card.style.setProperty('--org-order', String(Math.min(start + idx, 5)));
      for (const detail of card.querySelectorAll('details')) {
        detail.open = openDetails.has([repo.name, detail.className].join('/'));
      }
      return card;
    });

    if (append) {
      repositoryGrid.append(...cards);
    } else {
      const empty = el('p', 'org-empty org-repository-empty', query ? 'No repositories match your filter.' : 'No public repositories available.');
      repositoryGrid.replaceChildren(...(cards.length ? cards : [empty]));
    }

    const needsOrganizer = directoryRepos.length > 6 || Boolean(query);
    if (repositoryToolbar) repositoryToolbar.hidden = !needsOrganizer;
    if (repositoryCount && needsOrganizer) {
      const shown = Math.min(shownRepos, results.length);
      const suffix = results.length === 1 ? ' repository' : ' repositories';
      repositoryCount.textContent = (shown < results.length
        ? `${number.format(shown)} of ${number.format(results.length)}` : number.format(results.length)) + suffix;
    }
    if (repositoryMore) {
      const shown = Math.min(shownRepos, results.length);
      repositoryMore.hidden = shown >= results.length;
      if (shown < results.length) {
        repositoryMore.textContent = 'Show ' + number.format(Math.min(REPOSITORY_BATCH, results.length - shown)) + ' more repositories';
      }
    }
  }

  repositorySearch?.addEventListener('input', () => {
    shownRepos = REPOSITORY_BATCH;
    renderRepositoryDirectory();
  });
  repositorySort?.addEventListener('change', () => {
    shownRepos = REPOSITORY_BATCH;
    renderRepositoryDirectory();
  });
  repositoryMore?.addEventListener('click', () => {
    shownRepos += REPOSITORY_BATCH;
    renderRepositoryDirectory(true);
  });

  let orgPainted = false;
  let founderZipOpen = false;

  const COMPUTE_RESOURCES = [
    {
      name: 'HPC-MARWAN',
      login: 'HPC-MARWAN-Team',
      org: 'CNRST · Morocco',
      status: 'Current',
      current: true,
      avatar: 'assets/marwan-logo.png',
      url: 'https://hpc-wiki.readthedocs.io/fr/latest/',
      links: [
        { label: 'GitHub', url: 'https://github.com/HPC-MARWAN-Team' }
      ]
    },
    {
      name: 'Toubkal',
      login: 'Toubkal',
      org: 'UM6P · Morocco',
      status: 'Previous',
      current: false,
      avatar: 'assets/toubkal-logo.png',
      url: 'https://toubkal.um6p.ma/',
      note: 'Earlier runs'
    }
  ];

  function computeResourcesPanel(resources) {
    const heading = el('h3', '', 'Compute resources');
    heading.id = 'compute-resources-heading';
    const stack = resources.length && window.FabricAvatar
      ? window.FabricAvatar.createAvatarStack([...resources].reverse(), {
          label: 'Compute resources',
          size: 'sm',
          maxVisible: 5,
          align: 'right',
          ownerHandle: '',
          getStatus: (item) => (item.current ? 'online' : 'busy'),
          getTooltip: (item) => ({
            title: item.name,
            subtitle: [item.status, item.org].filter(Boolean).join(' · ')
          })
        })
      : null;
    if (stack) stack.classList.add('org-compute-stack');
    const headLeft = el('div', 'org-dir-head-meta',
      el('div', 'org-dir-title-wrap', heading, el('span', 'org-count-pill', number.format(resources.length))),
      el('span', 'org-panel-note', 'HPC acknowledgments'));
    const head = el('div', 'org-panel-head org-dir-head', headLeft, stack);
    const newTabLink = (url, className, ...content) => {
      const node = link(url, className, ...content);
      if (node.tagName === 'A') {
        node.target = '_blank';
        node.rel = 'noopener noreferrer';
      }
      return node;
    };
    const items = resources.map(item => {
      const mark = el('span', 'org-compute-mark' + (item.current ? ' is-current' : ''), icon('server'));
      mark.setAttribute('aria-hidden', 'true');
      const titleNode = item.url
        ? el('h4', 'org-compute-name', newTabLink(item.url, 'org-compute-title-link', el('span', '', item.name), icon('arrowUpRight')))
        : el('h4', 'org-compute-name', item.name);
      const statusDot = el('i', 'org-compute-dot' + (item.current ? ' is-current' : ''));
      statusDot.setAttribute('aria-hidden', 'true');
      const top = el('div', 'org-compute-top',
        titleNode,
        el('small', 'org-compute-state' + (item.current ? ' is-current' : ''), statusDot, item.status));
      const detailParts = [el('span', '', item.org)];
      for (const extra of item.links || []) {
        detailParts.push(el('span', 'org-compute-sep', '·'), newTabLink(extra.url, 'org-compute-meta-link', extra.label));
      }
      if (item.note) {
        detailParts.push(el('span', 'org-compute-sep', '·'), el('span', '', item.note));
      }
      const meta = el('p', 'org-compute-meta', ...detailParts);
      return el('article', 'org-compute-item', mark, el('div', 'org-compute-body', top, meta));
    });
    const panel = el('section', 'org-panel org-directory org-compute-panel', head, el('div', 'org-compute-list', ...items));
    panel.setAttribute('aria-labelledby', 'compute-resources-heading');
    return panel;
  }

  function renderOrganization(data) {
    if (!data) return;
    if (!orgPainted) {
      orgPainted = true;
      document.documentElement.classList.add('org-animate-in');
      window.setTimeout(() => document.documentElement.classList.remove('org-animate-in'), 1100);
    }
    const metaRepos = new Set(['.github', 'archsys-solvers.github.io']);
    const repos = [...(data.repos || [])].sort((a, b) =>
      Number(metaRepos.has(a.name)) - Number(metaRepos.has(b.name))
      || (b.commits_year || 0) - (a.commits_year || 0)
      || (b.stars || 0) - (a.stars || 0)
      || (b.commits || 0) - (a.commits || 0)
      || a.name.localeCompare(b.name));
    const founder = Object.assign({ login: 'ahmedez-zouine', name: 'Ahmed EZ-ZOUINE', url: 'https://github.com/ahmedez-zouine' }, data.founder);
    const graphs = document.getElementById('organization-breakdown');
    const community = document.getElementById('community-directory');
    const prevContribScroll = document.getElementById('top-contributor-list')?.scrollTop || 0;
    const openBreakdownKey = graphs?.querySelector('details[open]')?.dataset.breakdownKey;
    graphs?.replaceChildren(...breakdown(data, repos));
    if (openBreakdownKey) {
      const targetDetail = graphs?.querySelector(`details[data-breakdown-key="${CSS.escape(openBreakdownKey)}"]`);
      if (targetDetail) targetDetail.open = true;
    }
    directoryRepos = repos;
    renderRepositoryDirectory();
    const memberList = data.members || [];
    const collabList = data.collaborators || [];
    const followerList = data.followers || [];
    const memberRoles = new Map(memberList.map(m => [(m.login || '').toLowerCase(), m.role || 'Member']));
    const collaboratorVisibility = data.visibility?.collaborators;
    const dirPanels = [
      directory('Members', memberList, 'members', data.visibility?.members,
        collabList.length === 0 && collaboratorVisibility === 'available' ? '0 outside collaborators' : null),
      computeResourcesPanel(COMPUTE_RESOURCES)
    ];
    if (collabList.length > 0) {
      dirPanels.push(directory('Outside collaborators', collabList, 'collaborators', collaboratorVisibility));
    }
    dirPanels.push(directory('Followers', followerList, 'followers', undefined, 'GitHub community'));
    if (community && window.FabricZipper) {
      for (const zEl of community.querySelectorAll('.zip')) window.FabricZipper.destroy(zEl);
    }
    community?.replaceChildren(
      el('div', 'org-community-lead', founderSpotlight(founder), contributorsPanel(data.contributors || [], memberRoles)),
      el('div', 'org-directories' + (dirPanels.length === 2 ? ' is-two-col' : ''), ...dirPanels));
    if (community) {
      window.FabricAvatar?.hydrate(community);
      window.FabricZipper?.hydrate(community);
    }
    const nextContribList = document.getElementById('top-contributor-list');
    if (nextContribList && prevContribScroll) nextContribList.scrollTop = prevContribScroll;
  }

  if (!Object.hasOwn(HTMLDetailsElement.prototype, 'name')) {
    document.addEventListener('toggle', event => {
      const details = event.target;
      if (!(details instanceof HTMLDetailsElement) || !details.open || !details.hasAttribute('name')) return;
      const name = CSS.escape(details.getAttribute('name'));
      for (const other of document.querySelectorAll(`details[name="${name}"]`)) {
        if (other !== details) other.open = false;
      }
    }, { capture: true });
  }

  window.renderOrganization = renderOrganization;
  window.addEventListener('activity:data', event => renderOrganization(event.detail));
  window.addEventListener('fabric:zipper-ready', () => {
    const community = document.getElementById('community-directory');
    if (community) window.FabricZipper?.hydrate(community);
  });
  if (window.activitySnapshot) renderOrganization(window.activitySnapshot);
})();
