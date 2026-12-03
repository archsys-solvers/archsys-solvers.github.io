(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const number = new Intl.NumberFormat('en-US');
  const month = new Intl.DateTimeFormat('en-US', {month: 'long', year: 'numeric', timeZone: 'UTC'});
  let painted = false;
  let animation;

  function countUp(values) {
    cancelAnimationFrame(animation);
    const start = performance.now();
    const metrics = Object.entries(values).map(([key, value]) => ({element: byId(`kpi-${key}`), value}));
    const animate = !painted && !motion.matches;
    function frame(now) {
      const position = animate && !motion.matches ? Math.min(1, (now - start) / 450) : 1;
      const eased = 1 - (1 - position) ** 3;
      for (const {element, value} of metrics) {
        if (!element) continue;
        element.textContent = Number.isFinite(value) ? number.format(Math.round(value * eased)) : 'N/A';
      }
      if (position < 1) animation = requestAnimationFrame(frame);
    }
    frame(start);
  }

  function updateOverview(data) {
    const {org, totals, repos} = data;
    if (!org || !totals || !repos) return;
    const membersCount = Number.isFinite(totals.members) ? totals.members : (data.members ? data.members.length : NaN);
    const contributorsCount = Number.isFinite(totals.contributors) ? totals.contributors : (data.contributors ? data.contributors.length : NaN);
    const followersCount = Number.isFinite(org.followers) ? org.followers : (Number.isFinite(totals.followers) ? totals.followers : (data.followers ? data.followers.length : NaN));
    countUp({
      repos: totals.repos,
      commits: totals.commits,
      prs: totals.prs,
      issues: totals.issues,
      members: membersCount,
      followers: followersCount
    });
    const quantity = (n, unit) => `${number.format(n)} ${unit}${n === 1 ? '' : 's'}`;
    byId('detail-repos').textContent = [
      [totals.stars, 'star'], [totals.forks, 'fork'], [totals.watchers, 'watcher']
    ].filter(([n]) => Number.isFinite(n)).map(([n, unit]) => quantity(n, unit)).join(' · ');
    const recent = repos.reduce((sum, repo) => sum + repo.commits_year, 0);
    byId('detail-commits').textContent = Number.isFinite(recent) ? `${number.format(recent)} past 12 months` : 'Across public branches';
    const mergeEvents = Number.isFinite(totals.merge_events) ? totals.merge_events : null;
    byId('detail-prs').textContent = Number.isFinite(totals.merges)
      ? (mergeEvents != null ? `${number.format(totals.merges)} merged · ${quantity(mergeEvents, 'merge')}` : `${number.format(totals.merges)} merged`)
      : 'Public repositories';
    const open = repos.reduce((sum, repo) => sum + repo.open_issues, 0);
    byId('detail-issues').textContent = Number.isFinite(open) && totals.issues != null ? `${number.format(open)} open · ${number.format(totals.issues - open)} closed` : 'Public repositories';
    if (byId('detail-members')) {
      byId('detail-members').textContent = Number.isFinite(contributorsCount) ? `${quantity(contributorsCount, 'contributor')} active` : 'Organization directory';
    }
    if (byId('detail-followers')) {
      byId('detail-followers').textContent = 'Public GitHub followers';
    }
    if (org.description) byId('org-description').textContent = org.description;
    if (byId('org-name')) byId('org-name').textContent = org.name || 'ArchSys Solvers';
    const date = new Date(org.created_at);
    if (Number.isFinite(+date) && byId('org-date')) {
      byId('org-date').textContent = `Established ${month.format(date)} · Open-source scientific computing`;
    }
    painted = true;
    document.documentElement.classList.add('snapshot-ready');
  }

  window.addEventListener('activity:data', event => updateOverview(event.detail));
  if (window.activitySnapshot) updateOverview(window.activitySnapshot);

  // Sections ease in once as they enter the viewport. Content stays visible without JS or IO.
  const revealSections = document.querySelectorAll('.reveal-section');
  if ('IntersectionObserver' in window && !motion.matches) {
    document.documentElement.classList.add('js-animate');
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in-view');
          observer.unobserve(entry.target);
        }
      }
    }, {rootMargin: '0px 0px -6% 0px', threshold: 0.04});
    revealSections.forEach(section => observer.observe(section));
    window.addEventListener('beforeprint', () => revealSections.forEach(section => section.classList.add('in-view')));
  }

  // Pointer spotlight on KPI cells (decorative only; all values remain visible).
  const statsGrid = byId('stats-grid');
  statsGrid?.addEventListener('pointermove', event => {
    const cell = event.target.closest('.stat');
    if (!cell || event.pointerType !== 'mouse') return;
    const r = cell.getBoundingClientRect();
    cell.style.setProperty('--mouse-x', `${((event.clientX - r.left) / r.width) * 100}%`);
    cell.style.setProperty('--mouse-y', `${((event.clientY - r.top) / r.height) * 100}%`);
  });

  const stage = byId('logoStage');
  const tilt = byId('logoTilt');
  let movement;
  if (stage && tilt) {
    stage.addEventListener('pointermove', event => {
      if (motion.matches || event.pointerType !== 'mouse') return;
      const bounds = stage.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - .5;
      const y = (event.clientY - bounds.top) / bounds.height - .5;
      cancelAnimationFrame(movement);
      movement = requestAnimationFrame(() => {
        tilt.style.setProperty('--rx', `${-y * 13}deg`);
        tilt.style.setProperty('--ry', `${x * 13}deg`);
      });
    });
    const resetTilt = () => {
      cancelAnimationFrame(movement);
      tilt.style.removeProperty('--rx');
      tilt.style.removeProperty('--ry');
    };
    stage.addEventListener('pointerleave', resetTilt);
    motion.addEventListener('change', resetTilt);
  }

  const navigation = Array.from(document.querySelectorAll('.section-nav a'), link => ({link, section: byId(link.hash.slice(1))}));
  function markSection() {
    const threshold = document.querySelector('.masthead').offsetHeight + 30;
    const active = navigation.filter(item => item.section.getBoundingClientRect().top <= threshold).pop() || navigation[0];
    for (const item of navigation) {
      if (item === active) item.link.setAttribute('aria-current', 'location');
      else item.link.removeAttribute('aria-current');
    }
  }
  let ticking = false;
  function scheduleMark() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { markSection(); ticking = false; });
  }
  window.addEventListener('scroll', scheduleMark, {passive: true});
  window.addEventListener('resize', scheduleMark);
  window.addEventListener('activity:data', scheduleMark);
  markSection();
})();
