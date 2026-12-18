/*
 * FabricKit-inspired 1-bit Bayer weave Avatar, fanning AvatarStack, and
 * WCAG 1.4.13 tooltips for archsys-solvers.github.io.
 *
 * Weave: deterministic 4x4 ordered Bayer dither generated from a person's name
 * (matching the 1-bit dot aesthetic of the Community globe).
 */
(() => {
  'use strict';

  const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const T4 = B4.map((v) => v / 16 + 1 / 32);
  const weaveCache = new Map();
  let tooltipCounter = 0;

  function initialsOf(name = '') {
    const words = String(name).trim().split(/[\s\-_]+/).filter(Boolean);
    if (!words.length) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[words.length - 1][0]).toUpperCase();
  }

  function safeWebUrl(value) {
    if (typeof value === 'string' && /^assets\/[\w./-]+$/.test(value)) return value;
    try {
      const parsed = new URL(value);
      if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && !parsed.username && !parsed.password) {
        return parsed.href;
      }
    } catch {
      // ignore invalid URLs
    }
    return '';
  }

  // Deterministic FNV-1a + Mulberry32 PRNG seeded from the person's name.
  function rng(str) {
    let h = 2166136261;
    for (const ch of String(str)) {
      h ^= ch.charCodeAt(0);
      h = Math.imul(h, 16777619);
    }
    return () => {
      h += 0x6d2b79f5;
      let t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function renderWeaveDataUrl(name, size, inkColor, alpha) {
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const key = `${name}|${size}|${dpr}|${inkColor}|${alpha}`;
    const cached = weaveCache.get(key);
    if (cached) return cached;

    const cv = document.createElement('canvas');
    cv.width = cv.height = Math.round(size * dpr);
    const g = cv.getContext('2d');
    if (!g) return '';

    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rand = rng(name);
    const blobs = Array.from({ length: 3 }, () => ({
      x: 0.2 + rand() * 0.6,
      y: 0.2 + rand() * 0.6,
      s: 0.22 + rand() * 0.22,
      w: 0.55 + rand() * 0.5
    }));
    const tilt = rand() * Math.PI;
    const freq = 2 + rand() * 3;
    const cell = size >= 48 ? 2.5 : 2;
    const n = Math.ceil(size / cell);

    g.clearRect(0, 0, size, size);
    g.fillStyle = inkColor;
    g.globalAlpha = alpha;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = (x + 0.5) / n;
        const v = (y + 0.5) / n;
        let f = 0;
        for (const b of blobs) {
          f += b.w * Math.exp(-(((u - b.x) ** 2) + ((v - b.y) ** 2)) / (b.s * b.s));
        }
        f = f * 0.7 + 0.12 * Math.sin((u * Math.cos(tilt) + v * Math.sin(tilt)) * freq * Math.PI);
        if (f * 0.85 > T4[(y & 3) * 4 + (x & 3)]) {
          g.fillRect(x * cell + 0.35, y * cell + 0.35, cell - 0.7, cell - 0.7);
        }
      }
    }
    g.globalAlpha = 1;
    const url = cv.toDataURL('image/png');
    weaveCache.set(key, url);
    return url;
  }

  function weave(el) {
    if (!el) return;
    const name = el.dataset.name || el.dataset.initials || '?';
    const cs = window.getComputedStyle(el);
    const rectW = el.getBoundingClientRect().width;
    const cssSize = parseFloat(cs.getPropertyValue('--s'));
    const size = Math.round(rectW || cssSize || 32);
    const inkColor = cs.getPropertyValue('--fabric-text').trim() || '#243449';
    const alphaRaw = parseFloat(cs.getPropertyValue('--fabric-weave'));
    const alpha = Number.isFinite(alphaRaw) ? alphaRaw : 0.78;
    const dataUrl = renderWeaveDataUrl(name, size, inkColor, alpha);
    if (!dataUrl) return;

    let img = el.querySelector(':scope > img.avatar__weave');
    if (!img) {
      img = document.createElement('img');
      img.className = 'avatar__weave';
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      el.prepend(img);
    }
    if (img.src !== dataUrl) img.src = dataUrl;
  }

  // ---------- Accessible hover/focus tooltips (WCAG 1.4.13) ----------
  const supportsPopover = typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');
  const supportsNativeInterest = typeof HTMLButtonElement !== 'undefined'
    && 'interestForElement' in HTMLButtonElement.prototype
    && typeof CSS !== 'undefined'
    && CSS.supports('position-area: block-start');

  let activeTip = null;
  let activeTrigger = null;
  let hideTimer = 0;
  let trackRaf = 0;

  function stopTrack() {
    if (trackRaf) {
      cancelAnimationFrame(trackRaf);
      trackRaf = 0;
    }
  }

  function closeActiveTip() {
    window.clearTimeout(hideTimer);
    hideTimer = 0;
    stopTrack();
    if (!activeTip) return;
    const tip = activeTip;
    activeTip = null;
    activeTrigger = null;
    tip.classList.remove('is-open');
    if (supportsPopover && tip.matches(':popover-open')) {
      try { tip.hidePopover(); } catch { /* ignore */ }
    }
  }

  function positionTipFallback(trigger, tip) {
    const rect = trigger.getBoundingClientRect();
    tip.style.left = '0px';
    tip.style.top = '0px';
    const tipRect = tip.getBoundingClientRect();
    const gap = 6;
    const vw = window.innerWidth;
    const preferredTop = rect.top - tipRect.height - gap;
    const top = preferredTop >= 8 ? preferredTop : Math.min(window.innerHeight - tipRect.height - 8, rect.bottom + gap);
    const centeredLeft = rect.left + rect.width / 2 - tipRect.width / 2;
    const left = Math.max(8, Math.min(vw - tipRect.width - 8, centeredLeft));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function openTipFallback(trigger, tip) {
    window.clearTimeout(hideTimer);
    hideTimer = 0;
    stopTrack();
    if (activeTip && activeTip !== tip) closeActiveTip();
    activeTip = tip;
    activeTrigger = trigger;
    if (supportsPopover && !tip.matches(':popover-open')) {
      try { tip.showPopover(); } catch { /* ignore */ }
    }
    tip.classList.add('is-open');
    positionTipFallback(trigger, tip);

    // Follow the avatar smoothly while the stack fans open.
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      const start = performance.now();
      const step = (now) => {
        if (activeTip !== tip || activeTrigger !== trigger) return;
        positionTipFallback(trigger, tip);
        if (now - start < 520) trackRaf = requestAnimationFrame(step);
        else trackRaf = 0;
      };
      trackRaf = requestAnimationFrame(step);
    }
  }

  function scheduleCloseTip(tip) {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      if (activeTip === tip) closeActiveTip();
    }, 110);
  }

  let globalEscWired = false;
  function wireGlobalTooltipDismiss() {
    if (globalEscWired || supportsNativeInterest) return;
    globalEscWired = true;
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && activeTip) closeActiveTip();
    });
    window.addEventListener('scroll', () => {
      if (activeTip) closeActiveTip();
    }, { passive: true, capture: true });
  }

  function wireTooltips(root = document) {
    wireGlobalTooltipDismiss();
    const triggers = root.querySelectorAll('[interestfor]');
    for (const trigger of triggers) {
      const tipId = trigger.getAttribute('interestfor');
      if (!tipId) continue;
      const tip = document.getElementById(tipId);
      if (!tip || tip.getAttribute('popover') !== 'hint') continue;

      // Upfront ARIA wiring per Modern Web Guidance: avoid repeating trigger name.
      const triggerName = (trigger.getAttribute('aria-label') || trigger.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const tipText = (tip.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (tipText && tipText !== triggerName) {
        if (!tip.hasAttribute('role')) tip.setAttribute('role', 'tooltip');
        if (!trigger.hasAttribute('aria-describedby') && !trigger.hasAttribute('aria-labelledby')) {
          trigger.setAttribute('aria-describedby', tipId);
        }
      }

      if (supportsNativeInterest || trigger.dataset.tipWired === '1') continue;
      trigger.dataset.tipWired = '1';

      trigger.addEventListener('pointerenter', () => openTipFallback(trigger, tip));
      trigger.addEventListener('pointerleave', () => scheduleCloseTip(tip));
      trigger.addEventListener('focus', () => openTipFallback(trigger, tip));
      trigger.addEventListener('blur', () => scheduleCloseTip(tip));
      tip.addEventListener('pointerenter', () => {
        window.clearTimeout(hideTimer);
        hideTimer = 0;
      });
      tip.addEventListener('pointerleave', () => scheduleCloseTip(tip));
    }
  }

  function getTooltipPortal() {
    let portal = document.getElementById('fui-tooltip-root');
    if (!portal) {
      portal = document.createElement('div');
      portal.id = 'fui-tooltip-root';
      document.body.append(portal);
    }
    return portal;
  }

  function pruneOrphanTooltips() {
    const portal = document.getElementById('fui-tooltip-root');
    if (!portal) return;
    for (const tip of [...portal.children]) {
      if (!tip.id || !document.querySelector(`[interestfor="${CSS.escape(tip.id)}"]`)) {
        tip.remove();
      }
    }
  }

  function createTooltipEl(title, subtitle) {
    const id = `fui-tip-${++tooltipCounter}`;
    const tip = document.createElement('div');
    tip.id = id;
    tip.className = 'fui-tooltip';
    tip.setAttribute('popover', 'hint');
    tip.setAttribute('role', 'tooltip');

    const strong = document.createElement('span');
    strong.className = 'fui-tooltip-title';
    strong.textContent = title;
    tip.append(strong);

    if (subtitle) {
      const sub = document.createElement('span');
      sub.className = 'fui-tooltip-sub';
      sub.textContent = subtitle;
      tip.append(sub);
    }
    getTooltipPortal().append(tip);
    return tip;
  }

  /**
   * Build an interactive fanning AvatarStack with 1-bit Bayer weaves, photo reveal
   * on hover/focus, and accessible tooltips for each person.
   */
  function createAvatarStack(people, options = {}) {
    const {
      label = 'People',
      size = 'sm',
      maxVisible = 5,
      align = 'right',
      ownerHandle = 'ahmedez-zouine',
      ownerAvatar = 'assets/founder-avatar.png',
      onMoreClick = null,
      onPersonClick = null,
      getTooltip = (person) => ({ title: person.name || person.login, subtitle: person.location || person.role || '' }),
      getStatus = (person) => ((person.login || '').toLowerCase() === ownerHandle ? 'online' : '')
    } = options;

    const list = Array.isArray(people) ? people : [];
    const shown = list.slice(0, maxVisible);
    const overflow = Math.max(0, list.length - shown.length);

    const wrap = document.createElement('div');
    wrap.className = `fui fui-avatar avatar-stack avatar-stack--${align}`;
    wrap.setAttribute('data-theme', 'light');
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', label);

    const totalItems = shown.length + (overflow > 0 ? 1 : 0);
    wrap.style.setProperty('--last', String(Math.max(0, totalItems - 1)));

    shown.forEach((person, index) => {
      const displayName = person.name || person.login || '?';
      const href = safeWebUrl(person.url);
      const hasAction = Boolean(onPersonClick) && !href;
      const node = document.createElement(href ? 'a' : (hasAction ? 'button' : 'span'));
      node.className = `avatar avatar--${size}`;
      node.dataset.name = displayName;
      node.dataset.weave = '';
      node.style.setProperty('--i', String(index));

      if (href) {
        node.href = href;
        node.target = '_blank';
        node.rel = 'noopener';
      } else if (hasAction) {
        node.type = 'button';
        node.addEventListener('click', () => onPersonClick(person));
      } else {
        node.tabIndex = 0;
      }

      const tipInfo = getTooltip(person) || { title: displayName, subtitle: '' };
      node.setAttribute('aria-label', tipInfo.title);

      const initials = document.createElement('span');
      initials.className = 'avatar__initials';
      initials.setAttribute('aria-hidden', 'true');
      initials.textContent = initialsOf(displayName);
      node.append(initials);

      const isOwner = (person.login || '').toLowerCase() === ownerHandle;
      const photoSrc = isOwner ? ownerAvatar : safeWebUrl(person.avatar);
      if (photoSrc) {
        const photo = new Image();
        photo.className = 'avatar__photo';
        photo.loading = 'lazy';
        photo.decoding = 'async';
        photo.alt = '';
        photo.setAttribute('aria-hidden', 'true');
        photo.addEventListener('error', () => photo.remove(), { once: true });
        photo.src = photoSrc;
        node.append(photo);
      }

      const status = getStatus(person);
      if (status) {
        const dot = document.createElement('span');
        dot.className = 'avatar__status';
        dot.dataset.status = status;
        dot.setAttribute('aria-hidden', 'true');
        node.append(dot);
      }

      const tip = createTooltipEl(tipInfo.title, tipInfo.subtitle);
      node.setAttribute('interestfor', tip.id);
      wrap.append(node);
    });

    if (overflow > 0) {
      const more = document.createElement(onMoreClick ? 'button' : 'span');
      more.className = `avatar avatar--${size} avatar--more`;
      more.style.setProperty('--i', String(shown.length));
      if (onMoreClick) {
        more.type = 'button';
        more.addEventListener('click', onMoreClick);
      } else {
        more.tabIndex = 0;
      }
      const moreLabel = `${overflow} more in ${label.toLowerCase()}`;
      more.setAttribute('aria-label', moreLabel);
      more.textContent = `+${overflow}`;

      const tip = createTooltipEl(`+${overflow} more`, `View all ${list.length}`);
      more.setAttribute('interestfor', tip.id);
      wrap.append(more);
    }

    return wrap;
  }

  function hydrate(root = document) {
    closeActiveTip();
    pruneOrphanTooltips();
    for (const el of root.querySelectorAll('[data-weave]')) {
      weave(el);
    }
    wireTooltips(root);
  }

  window.FabricAvatar = {
    B4,
    T4,
    initialsOf,
    weave,
    createAvatarStack,
    wireTooltips,
    hydrate
  };
})();
