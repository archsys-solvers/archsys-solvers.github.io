/*
 * globe-engine.js — the Globe (components/fabricui/globe.tsx renders the
 * markup and starts it; see globe.css).
 *
 * A country switcher: a globe of 1-bit dots, and the countries on a dial
 * around it, fanned out from its centre like spokes. The one pointing straight
 * out to the right is chosen. Scroll, drag or use the keys to turn the dial,
 * and the globe turns to each country as it comes round; turn it fast and the
 * globe spins with it, then winds down onto the country exactly where you
 * stop. When it's still, a marker drops onto the country, the country's own
 * dots take the accent colour, and a ripple of light runs out across the
 * globe from it.
 *
 * Two layouts. "side": the whole globe, the dial curving down its right side,
 * the chosen country at the globe's centre. "dome": only the globe's top half
 * shows, rising from the bottom edge, and the dial curves over the top of it,
 * the words running along the curve; the chosen country is up on the dome,
 * under the middle of the dial.
 *
 * The globe is drawn like the Moon orb: an even field of dots over the sphere,
 * each on or off. Land is lit from the upper left, so the light is how many
 * dots are on, falling into a dither toward the shadow and the rim; the sea
 * is a faint stipple, just enough to show the ball. The world comes from
 * globe-countries.js (Natural Earth, on a 1° grid).
 */
import { COUNTRIES, WORLD } from "./globe-countries.js?v=2";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TAU = Math.PI * 2;
const RAD = Math.PI / 180;

const SPAN = 1.22;        // the side dial shows this far either side of the chosen country, rad
const WAVE = 1.9;         // the landing ripple's life, s
const LIGHT = (() => { const l = [-0.42, 0.5, 0.76], m = Math.hypot(...l); return l.map(v => v / m); })();

// an 8×8 ordered-dither matrix (as the Moon's), laid over the sphere by latitude and longitude
const BAYER = (() => {
  const b = [0, 2, 3, 1], out = new Float32Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    let v = 0;
    for (let s = 1; s <= 4; s <<= 1) v = v * 4 + b[(((y / s) & 1) << 1) | ((x / s) & 1)];
    out[y * 8 + x] = (v + 0.5) / 64;
  }
  return out;
})();

/** The world grid: 720 × 360 cells (½° each), each 0 (sea), 255 (other land) or a country's place in COUNTRIES + 1. */
const GW = 720, GH = 360;
let world = null;
function grid() {
  if (world) return world;
  const bin = atob(WORLD), out = new Uint8Array(GW * GH);
  for (let i = 0, n = 0; i < bin.length; i += 2) { const v = bin.charCodeAt(i), len = bin.charCodeAt(i + 1); out.fill(v, n, n + len); n += len; }
  return (world = out);
}

/** n dots spread evenly over the sphere (a golden-angle spiral), each with what's under it and a dither threshold. */
function sphere(n) {
  const w = grid(), cols = Math.round(Math.sqrt(n) * 2), rows = Math.round(Math.sqrt(n));
  const X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n), T = new Float32Array(n), L = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963;
    const lat = Math.asin(y), lng = Math.atan2(Math.sin(a), Math.cos(a));
    // Earth frame: x east at 0°, y north, z out of the map at 0°, 0°
    X[i] = r * Math.sin(lng); Y[i] = y; Z[i] = r * Math.cos(lng);
    const row = clamp(Math.floor((90 - lat / RAD) * 2), 0, GH - 1), col = clamp(Math.floor((lng / RAD + 180) * 2), 0, GW - 1);
    L[i] = w[row * GW + col];
    const u = Math.floor((lng / TAU + 0.5) * cols), v = Math.floor((lat / Math.PI + 0.5) * rows);
    T[i] = 0.03 + 0.94 * BAYER[(v & 7) * 8 + (u & 7)];
  }
  return { n, X, Y, Z, T, L };
}

const rgbOf = s => {
  s = (s || "").trim();
  if (s.startsWith("#")) {
    const h = s.length === 4 ? s.slice(1).split("").map(c => c + c).join("") : s.slice(1, 7);
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  }
  const m = s.match(/[\d.]+/g);
  return m ? m.slice(0, 3).map(Number) : [224, 224, 224];
};

/**
 * The dial's sound, synthesized: a tiny tick as each country passes, a soft knock when it settles.
 * Browsers only let sound start after the visitor clicks, taps or types somewhere on the page (scrolling
 * doesn't count), so it listens for the first of those anywhere, not just on the globe: a visitor who
 * only ever scrolls the dial still hears it once they've clicked anything at all.
 */
class DialSound {
  constructor() {
    this.ctx = null; this.lastTick = 0;
    this.unlock = () => this.wake();
    for (const t of ["pointerdown", "keydown", "touchend"]) document.addEventListener(t, this.unlock, { capture: true, passive: true });
  }
  #ready() {
    if (this.ctx) return this.ctx.state !== "closed";
    const AC = window.AudioContext || /** @type {any} */ (window).webkitAudioContext;
    if (!AC) return false;
    // no click or key on the page yet: a context made now would only start muted (and the browser warns)
    if (/** @type {any} */ (navigator).userActivation?.hasBeenActive === false) return false;
    const ctx = (this.ctx = new AC());
    this.out = ctx.createGain();
    this.out.gain.value = 0.6;
    this.out.connect(ctx.destination);
    const n = Math.round(ctx.sampleRate * 0.03);
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }
  /** Called on any gesture (and as the dial turns): starts the sound, or starts it again (Safari pauses it, "interrupted"). */
  wake() { if (this.#ready() && this.ctx.state !== "running") this.ctx.resume().catch(() => {}); }
  get #live() {
    if (this.ctx?.state === "running") return true;
    this.wake();
    return false;
  }
  tick() {
    if (!this.#live) return;
    const now = performance.now();
    if (now - this.lastTick < 30) return;   // a fast spin is a purr, not a buzz
    this.lastTick = now;
    const { ctx } = this, t = ctx.currentTime + 0.002, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise;
    f.type = "bandpass"; f.frequency.value = 4200; f.Q.value = 3;
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.012);
    src.connect(f).connect(g).connect(this.out);
    src.start(t); src.stop(t + 0.02);
  }
  settle() {
    if (!this.#live) return;
    const { ctx } = this, t = ctx.currentTime + 0.002, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(620, t);
    o.frequency.exponentialRampToValueAtTime(420, t + 0.08);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + 0.17);
  }
  close() {
    for (const t of ["pointerdown", "keydown", "touchend"]) document.removeEventListener(t, this.unlock, { capture: true });
    this.ctx?.close?.(); this.ctx = null;
  }
}

/** @typedef {{ code: string, name: string, lat: number, lng: number }} Country */

export class GlobeDial {
  /** Every country, A to Z. */
  static COUNTRIES = /** @type {Country[]} */ (COUNTRIES.map(([code, name, lat, lng]) => ({ code, name, lat, lng })));

  /**
   * @param {HTMLElement} root  the globe's root, holding `canvas.glb-canvas`, `.glb-dial` (role="listbox", with `.glb-opt` spans) and `.glb-bracket`s
   * @param {{ countries?: Country[], value?: string, sound?: boolean, layout?: "side" | "dome", onChange?: (code: string) => void }} [options]
   *   countries: what's on the dial, in order (all of them by default) · value: the ISO code it starts on ·
   *   sound: a tick per country and a knock as it settles · layout: the dial down the globe's side, or over
   *   the top of a half globe · onChange: it came to rest on a different country
   */
  constructor(root, { countries = GlobeDial.COUNTRIES, value, sound = true, layout = "side", onChange } = {}) {
    this.root = root;
    this.dome = layout === "dome";
    this.tip = 0;                        // how far above the globe's centre the chosen country sits (rad; the dome's)
    this.cv = /** @type {HTMLCanvasElement} */ (root.querySelector(".glb-canvas"));
    this.g = /** @type {CanvasRenderingContext2D} */ (this.cv.getContext("2d"));
    this.dial = /** @type {HTMLElement} */ (root.querySelector(".glb-dial"));
    this.opts = /** @type {HTMLElement[]} */ ([...root.querySelectorAll(".glb-opt")]);
    this.open = /** @type {HTMLElement} */ (root.querySelector(".glb-bracket--open"));
    this.close = /** @type {HTMLElement} */ (root.querySelector(".glb-bracket--close"));
    this.reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.sound = sound ? new DialSound() : null;
    this.onChange = onChange;

    // each country's place in the world grid, so its dots can light up
    const at = new Map(COUNTRIES.map((c, i) => [c[0], i + 1]));
    this.list = countries.map(c => ({ ...c, cell: at.get(c.code) ?? -1 }));
    const start = Math.max(0, this.list.findIndex(c => c.code === value));
    const c0 = this.list[start];

    this.p = start; this.v = 0;          // the dial: where it is (in countries, fractional) and how fast it's turning
    this.target = start;                 // where it's snapping to (null while it coasts)
    this.speed = 0;                      // how fast it's turning, smoothed (countries/s)
    this.yaw = -c0.lng * RAD; this.yv = 0;
    this.pitch = clamp(c0.lat * RAD, -1.2, 1.2); this.pv = 0;   // (less the dome's tip, once it's laid out)
    this.spin = 0; this.sv = 0;          // extra turns from turning the dial fast; wound back to whole turns
    this.hl = 1;                         // how lit the chosen country is (0–1)
    this.wave = -1;                      // the ripple's age, s (−1: none)
    this.settled = true;
    this.chosen = c0.code;
    this.cur = start;
    this.drag = null;
    this.lastWheel = 0;
    this.typed = ""; this.typedAt = 0;
    this.raf = 0; this.last = 0;
    this.frame = this.frame.bind(this);

    this.#layout();
    this.#wire();
    this.#settle(false);
    this.#render();

    this.ro = new ResizeObserver(() => { this.#layout(); this.#render(); });
    this.ro.observe(root);
    // the theme switched (on the page, or a wrapper above this): its colours come from the CSS, so redraw
    this.themes = new MutationObserver(recs => { if (recs.some(r => r.target.contains(root))) { this.colours = null; this.#render(); } });
    this.themes.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"], subtree: true });
    document.fonts?.ready.then(() => { if (!this.dead) { this.widths = null; this.#render(); } });
  }

  /** The ISO code it's resting on. */
  get value() { return this.chosen; }

  /** @param {{ sound?: boolean }} o */
  set({ sound }) {
    if (sound !== undefined && !!sound !== !!this.sound) {
      if (sound) this.sound = new DialSound();
      else { this.sound?.close(); this.sound = null; }
    }
  }

  /** Turn to the country with this ISO code (the short way round the dial). */
  select(code) {
    const i = this.list.findIndex(c => c.code === code);
    if (i < 0 || code === this.chosen && this.settled) return;
    const n = this.list.length, here = Math.round(this.p);
    let d = (((i - here) % n) + n) % n;
    if (d > n / 2) d -= n;
    this.#go(here + d, true);
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.ac?.abort();
    this.ro.disconnect();
    this.themes.disconnect();
    this.sound?.close();
    this.root.toggleAttribute("data-dragging", false);
    this.root.toggleAttribute("data-settled", false);
    if (this.open) { this.open.style.transform = ""; this.open.style.opacity = ""; }
    if (this.close) { this.close.style.transform = ""; this.close.style.opacity = ""; }
    for (const el of this.opts) {
      el.style.transform = "";
      el.style.opacity = "";
      el.style.visibility = "";
      delete el.dataset.i;
    }
  }

  // ---------------------------------------------------------------- input

  #wire() {
    const r = this.root, d = this.dial;
    this.ac = new AbortController();
    const { signal } = this.ac;
    r.addEventListener("wheel", e => {
      // the wheel turns the dial, not the page (nor a smooth-scroll library listening further up)
      e.preventDefault();
      e.stopPropagation();
      this.sound?.wake();
      const notch = e.deltaMode === 1 || (Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY) && !e.deltaX);
      if (notch) { this.#go((this.target ?? Math.round(this.p)) + Math.sign(e.deltaY), false); return; }
      // a trackpad: the dial follows the fingers, and coasts on its own momentum after (the dome's, sideways too)
      const delta = this.dome && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const dp = (delta * (e.deltaMode === 2 ? 400 : 1)) / this.#unit();
      this.p += dp;
      const now = performance.now(), dt = Math.max(8, now - this.lastWheel) / 1000;
      this.v = this.v * 0.6 + (dp / dt) * 0.4;
      this.lastWheel = now;
      this.target = null;
      this.jump = false;
      if (this.reduce.matches) this.target = Math.round(this.p);
      this.#kick();
    }, { passive: false, signal });

    r.addEventListener("pointerdown", e => {
      if (e.button !== 0) return;
      this.sound?.wake();
      const opt = /** @type {HTMLElement} */ (e.target).closest?.(".glb-opt");
      const at = this.dome ? e.clientX : e.clientY;   // the dome's dial is dragged sideways, the side's up and down
      this.drag = { y: at, p: this.p, t: performance.now(), last: at, moved: false, opt, id: e.pointerId };
      this.v = 0;
    }, { signal });
    r.addEventListener("pointermove", e => {
      const g = this.drag;
      if (!g || g.id !== e.pointerId) return;
      const at = this.dome ? e.clientX : e.clientY;
      if (!g.moved && Math.abs(at - g.y) > 4) {
        g.moved = true;
        try { r.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
        r.toggleAttribute("data-dragging", true);
      }
      if (!g.moved) return;
      const now = performance.now(), dt = Math.max(8, now - g.t) / 1000;
      const dp = -(at - g.last) / this.#unit();
      this.p += dp;
      this.v = this.v * 0.5 + (dp / dt) * 0.5;
      g.t = now; g.last = at;
      this.target = null;
      this.jump = false;
      this.#kick();
    }, { signal });
    const up = e => {
      const g = this.drag;
      if (!g || g.id !== e.pointerId) return;
      this.drag = null;
      r.toggleAttribute("data-dragging", false);
      if (!g.moved) {
        // a click on a country: turn to it
        if (g.opt && g.opt.dataset.i) this.#go(+g.opt.dataset.i, true);
        return;
      }
      if (performance.now() - g.t > 80) this.v = 0;   // held still before letting go: no fling
      if (this.reduce.matches) { this.v = 0; this.target = Math.round(this.p); }
      this.#kick();
    };
    r.addEventListener("pointerup", up, { signal });
    r.addEventListener("pointercancel", up, { signal });

    d.addEventListener("keydown", e => {
      const n = this.list.length;
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10 }[e.key];
      const here = this.target ?? Math.round(this.p);
      if (step) { e.preventDefault(); this.sound?.wake(); this.#go(here + step, false); return; }
      if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        const i = (((here % n) + n) % n), to = e.key === "Home" ? 0 : n - 1;
        this.#go(here + (to - i), true);
        return;
      }
      // type to jump: "ind" → India
      if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const now = performance.now();
        this.typed = (now - this.typedAt > 700 ? "" : this.typed) + e.key.toLowerCase();
        this.typedAt = now;
        const i0 = (((here % n) + n) % n), same = this.typed.length > 1 && [...this.typed].every(c => c === this.typed[0]);
        const q = same ? this.typed[0] : this.typed;
        for (let k = (q.length === 1 ? 1 : 0); k < n + 1; k++) {
          const i = (i0 + k) % n;
          if (this.list[i].name.toLowerCase().startsWith(q)) { this.sound?.wake(); this.select(this.list[i].code); break; }
        }
      }
    }, { signal });
  }

  /** Snap the dial to country `i` (unwrapped: past the end goes round). */
  #go(i, far) {
    this.target = i;
    // a jump (a click, a typed name, a new value) goes straight there: no spin from the dial racing past
    this.jump = far;
    if (this.reduce.matches) { this.p = i; this.v = 0; }
    else if (far) this.v = 0;
    this.#kick();
  }

  // ---------------------------------------------------------------- layout

  #layout() {
    const w = this.root.clientWidth, h = this.root.clientHeight;
    if (!w || !h) return;
    const d = Math.max(1, Math.min(3, devicePixelRatio || 1));
    const tip = this.tip;
    if (this.dome) this.#layoutDome(w, h);
    else this.#layoutSide(w, h);
    this.pitch += tip - this.tip;              // the chosen country stays under the marker as the dome's size changes
    this.w = w; this.h = h; this.d = d;
    this.cv.width = Math.round(w * d); this.cv.height = Math.round(h * d);
    const css = { "--glb-fs": this.fs, "--glb-x": this.gx, "--glb-y": this.gy, "--glb-r": this.R, "--glb-px": this.gx, "--glb-py": this.py };
    for (const k in css) this.root.style.setProperty(k, `${css[k].toFixed(2)}px`);
    // dots about 3.3 px apart on the globe's face, each a bit over a quarter of that across (as the Ripple's)
    const G = this.G, n = Math.round(clamp((4 * Math.PI * G * G) / 11, 3000, 200000));
    if (!this.dots || this.dots.n !== n) {
      this.dots = sphere(n);
      // how many dots each country gets: a small one's are drawn bigger, and one too small for any gets a dot of its own
      this.sizes = new Uint16Array(256);
      for (const c of this.dots.L) this.sizes[c]++;
    }
    this.dot = Math.max(0.45, G * Math.sqrt((4 * Math.PI) / n) * 0.26);
    this.widths = this.spots = null;
  }

  /** The whole globe, the dial's words fanned down its right side. */
  #layoutSide(w, h) {
    // the globe as large as fits, with the dial's words still in: the room they need grows with the type
    let fs = 15, G = 150;
    for (let k = 0; k < 2; k++) {
      const gap = fs * 2.1, words = fs * 10.5;
      G = Math.max(40, Math.min(170, (w - words - gap - 16) / 2, (h - fs * 2) / 2 / Math.sin(SPAN) - gap, h / 2 - 6));
      fs = clamp(G / 10.5, 11, 15);
    }
    const gap = fs * 2.1, words = fs * 10.5, total = 2 * G + gap + words;
    this.G = G; this.fs = fs;
    this.gx = Math.max(G + 4, (w - total) / 2 + G); this.gy = h / 2;
    this.py = this.gy;                         // the chosen country: at the globe's centre
    this.tip = 0;
    this.R = G + gap;                          // the dial's radius: where the words start
    this.item = fs * 1.72;                     // one country along the dial, px of arc
    this.dth = this.item / this.R;             // … and in angle
  }

  /** The globe's top half rising from the bottom edge, the dial's words running along a curve over it. */
  #layoutDome(w, h) {
    const fs = clamp(w / 45, 12, 15), top = fs * 3.3;
    // as wide as the box, all of it in, with its centre just under the bottom edge
    const G = Math.max(40, Math.min(w / 2 - 2, (h - top) / 0.94));
    this.G = G; this.fs = fs;
    this.gx = w / 2; this.gy = top + G;
    this.R = G + fs * 1.9;                     // the words' middle line
    // the chosen country sits up on the dome, about two fifths of the way down it
    this.py = top + (h - top) * 0.4;
    this.tip = Math.asin(clamp((this.gy - this.py) / G, 0, 0.95));
    // the dial reaches the sides of the box this far round from the top
    this.reach = Math.asin(Math.min(1, (w / 2) / this.R)) + 0.04;
  }

  /** px along the dial for one country, here: the dome's are as wide as their names. */
  #unit() {
    if (!this.dome) return this.item;
    const a = Math.floor(this.p);
    return Math.max(1, this.#along(a + 1) - this.#along(a));
  }

  /** Where country i's name is centred along the dome's dial, px (unwrapped: past the end goes round again). */
  #along(i) {
    if (!this.spots) {
      const gap = this.fs * 2.4;
      let x = 0;
      this.spots = this.list.map((_, k) => { const wd = this.#width(k), c = x + wd / 2; x += wd + gap; return c; });
      this.loop = x;
    }
    const n = this.list.length, k = ((i % n) + n) % n;
    return this.spots[k] + Math.floor(i / n) * this.loop;
  }

  /** How wide each name is set in the dial, for the closing bracket. */
  #width(i) {
    if (!this.widths) {
      const c = document.createElement("canvas").getContext("2d"), cs = getComputedStyle(this.opts[0] || this.root);
      c.font = `${cs.fontWeight} ${this.fs}px ${cs.fontFamily}`;
      if ("letterSpacing" in c) /** @type {any} */ (c).letterSpacing = cs.letterSpacing;
      this.widths = this.list.map(x => c.measureText(x.name).width);
      this.spots = null;
    }
    return this.widths[i];
  }

  // ---------------------------------------------------------------- motion

  #kick() {
    if (this.raf || this.dead) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  frame(now) {
    this.raf = 0;
    const dt = Math.min(1 / 30, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const busy = this.#step(dt, now);
    this.#render();
    if (busy) this.raf = requestAnimationFrame(this.frame);
  }

  #step(dt, now) {
    const n = this.list.length, p0 = this.p, reduce = this.reduce.matches;
    const wheeling = now - this.lastWheel < 140;
    // the dial: dragged, coasting, or snapping onto a country
    if (!this.drag && !wheeling) {
      if (this.target === null && Math.abs(this.v) > 1.5 && !reduce) {
        this.p += this.v * dt;
        this.v *= Math.exp(-dt * 2.4);
      } else {
        if (this.target === null) this.target = Math.round(this.p + this.v * 0.08);
        const w = 15, z = 1;
        this.v += (-w * w * (this.p - this.target) - 2 * z * w * this.v) * dt;
        this.p += this.v * dt;
        if (Math.abs(this.p - this.target) < 0.002 && Math.abs(this.v) < 0.02) { this.p = this.target; this.v = 0; }
      }
    }
    const moved = (this.p - p0) / Math.max(dt, 1e-3);
    this.speed += (Math.abs(moved) - this.speed) * Math.min(1, dt * 10);
    const dir = Math.sign(moved) || Math.sign(this.sv) || 1;

    // each country it passes ticks
    const ci = Math.round(this.p);
    if (ci !== this.cur) { this.cur = ci; this.sound?.tick(); }
    const c = this.list[((ci % n) + n) % n];

    // the globe follows the country at the pointer, the short way round
    let ty = -c.lng * RAD;
    ty += TAU * Math.round((this.yaw - ty) / TAU);
    const tp = clamp(c.lat * RAD, -1.2, 1.2) - this.tip;
    if (reduce) { this.yaw = ty; this.pitch = tp; this.yv = this.pv = 0; this.spin = 0; this.sv = 0; }
    else {
      const w = 8.5, z = 0.92;
      this.yv += (-w * w * (this.yaw - ty) - 2 * z * w * this.yv) * dt; this.yaw += this.yv * dt;
      this.pv += (-w * w * (this.pitch - tp) - 2 * z * w * this.pv) * dt; this.pitch += this.pv * dt;
      // turning the dial fast spins the globe, faster the faster it goes; slow, the spin winds back to whole turns
      const fast = this.jump ? 0 : Math.max(0, this.speed - 5);
      if (fast > 0) { this.sv += (dir * fast * 0.22 - this.sv) * Math.min(1, dt * 6); }
      else { const to = TAU * Math.round(this.spin / TAU), sw = 6; this.sv += (-sw * sw * (this.spin - to) - 2 * sw * this.sv) * dt; }
      this.spin += this.sv * dt;
    }

    // resting? (on a country, and the globe there)
    const spinTo = TAU * Math.round(this.spin / TAU);
    const still = !this.drag && !wheeling && this.target !== null && this.p === this.target &&
      Math.abs(this.yaw - ty) < 0.003 && Math.abs(this.yv) < 0.02 && Math.abs(this.pitch - tp) < 0.003 && Math.abs(this.pv) < 0.02 &&
      Math.abs(this.spin - spinTo) < 0.003 && Math.abs(this.sv) < 0.02;
    if (still && !this.settled) {
      this.yaw = ty; this.pitch = tp; this.spin = spinTo; this.yv = this.pv = this.sv = 0;
      this.#settle(true);
    } else if (!still && this.settled && (this.p !== this.target || this.drag || wheeling)) {
      this.settled = false;
      this.root.toggleAttribute("data-settled", false);
    }
    // the chosen country lights up once it's resting, and goes out quickly when it moves on
    this.hl += ((this.settled ? 1 : 0) - this.hl) * Math.min(1, dt * (this.settled ? 5 : 14));
    if (this.wave >= 0) { this.wave += dt; if (this.wave > WAVE) this.wave = -1; }
    return !this.settled || this.wave >= 0 || Math.abs(this.hl - 1) > 0.004;
  }

  /** Came to rest: the marker, the ripple, and the news. */
  #settle(fresh) {
    const n = this.list.length;
    this.p = this.target = ((Math.round(this.p) % n) + n) % n;
    this.cur = this.p;
    this.settled = true;
    this.jump = false;
    this.root.toggleAttribute("data-settled", true);
    const c = this.list[this.p];
    if (!fresh) return;
    this.wave = this.reduce.matches ? -1 : 0;
    this.sound?.settle();
    if (c.code !== this.chosen) { this.chosen = c.code; this.onChange?.(c.code); }
  }

  // ---------------------------------------------------------------- drawing

  #render() {
    if (!this.w) return;
    this.#dial();
    this.#globe();
  }

  /** The words, round the dial; the bracket closing round the chosen one. */
  #dial() {
    if (this.dome) { this.#arc(); return; }
    const n = this.list.length, half = Math.floor(this.opts.length / 2), base = Math.round(this.p);
    let active = "";
    for (let k = 0; k < this.opts.length; k++) {
      const el = this.opts[k], i = base + k - half, o = i - this.p, th = o * this.dth;
      const idx = ((i % n) + n) % n;
      if (Math.abs(th) > SPAN + this.dth) { el.style.visibility = "hidden"; continue; }
      if (el.dataset.i !== String(i)) { el.dataset.i = String(i); el.textContent = this.list[idx].name; }
      const fade = 1 - Math.pow(Math.abs(th) / (SPAN + this.dth), 2.2);
      const near = Math.max(0, 1 - Math.abs(o));
      el.style.visibility = "";
      el.style.opacity = (fade * (0.36 + 0.64 * near)).toFixed(3);
      el.style.transform = `rotate(${th.toFixed(4)}rad) translate3d(var(--glb-r), -50%, 0)`;
      const on = i === base;
      el.setAttribute("aria-selected", String(on));
      if (on) active = el.id;
    }
    if (active) this.dial.setAttribute("aria-activedescendant", active);
    // the closing bracket follows the width of the name passing through
    const f = this.p - Math.floor(this.p), a = ((Math.floor(this.p) % n) + n) % n, b = (a + 1) % n;
    const wd = this.#width(a) * (1 - f) + this.#width(b) * f;
    this.close.style.transform = `translate3d(calc(var(--glb-r) + ${(wd + this.fs * 0.45).toFixed(1)}px), -50%, 0)`;
  }

  /** The dome's dial: the words along a curve over the globe, each turned to follow it, the chosen one at the top in brackets. */
  #arc() {
    const n = this.list.length, half = Math.floor(this.opts.length / 2), base = Math.round(this.p);
    const f = this.p - Math.floor(this.p), a = Math.floor(this.p);
    const here = this.#along(a) * (1 - f) + this.#along(a + 1) * f, R = this.R, reach = this.reach;
    let active = "";
    for (let k = 0; k < this.opts.length; k++) {
      const el = this.opts[k], i = base + k - half, th = (this.#along(i) - here) / R;
      const idx = ((i % n) + n) % n;
      if (Math.abs(th) > reach) { el.style.visibility = "hidden"; continue; }
      if (el.dataset.i !== String(i)) { el.dataset.i = String(i); el.textContent = this.list[idx].name; }
      const fade = 1 - Math.pow(Math.abs(th) / reach, 2.4);
      const near = Math.max(0, 1 - Math.abs(i - this.p));
      el.style.visibility = "";
      el.style.opacity = (fade * (0.36 + 0.64 * near)).toFixed(3);
      el.style.transform = `rotate(${th.toFixed(4)}rad) translate3d(-50%, calc(-50% - var(--glb-r)), 0)`;
      const on = i === base;
      el.setAttribute("aria-selected", String(on));
      if (on) active = el.id;
    }
    if (active) this.dial.setAttribute("aria-activedescendant", active);
    // the brackets hold the name in the middle: sized to the nearest one, and faded out while the names slide
    // through them, back as the next one lands
    const off = Math.abs(this.p - base), wd = this.#width(((base % n) + n) % n);
    const out = (wd / 2 + this.fs * 0.75) / R, shown = clamp(1 - off * 3.2, 0, 1).toFixed(3);
    this.open.style.opacity = this.close.style.opacity = shown;
    this.open.style.transform = `rotate(${(-out).toFixed(4)}rad) translate3d(-50%, calc(-50% - var(--glb-r)), 0)`;
    this.close.style.transform = `rotate(${out.toFixed(4)}rad) translate3d(-50%, calc(-50% - var(--glb-r)), 0)`;
  }

  /**
   * The landing ripple this frame: [how far out (rad, from the country), depth, width]. A drop's rings: the
   * first runs out fast and slows, a fainter one follows it, and both flatten out as they spread.
   */
  #creases() {
    const t = this.wave;
    if (t < 0) return [];
    const ring = (t0, depth) => {
      const u = clamp((t - t0) / (WAVE - t0), 0, 1);
      if (u <= 0 || u >= 1) return null;
      return [1.9 * (1 - Math.pow(1 - u, 1.7)), depth * Math.pow(1 - u, 1.4) * Math.min(1, u * 8), 0.09 + 0.12 * u];
    };
    return [ring(0, 1), ring(0.28, 0.55)].filter(Boolean);
  }

  #globe() {
    const { g, d, G, gx, gy, dots, w, h } = this;
    // the chosen country, once it's resting: straight in front, tipped up by the dome's tip
    const cy = Math.sin(this.tip), cz = Math.cos(this.tip), py0 = this.py;
    if (!this.colours) {
      const cs = getComputedStyle(this.root);
      this.colours = { ink: rgbOf(cs.color), accent: rgbOf(cs.getPropertyValue("--glb-accent") || "#ff6b2c"), light: !!this.root.closest('[data-theme="light"]') };
    }
    const { ink, accent, light } = this.colours;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, this.w, this.h);

    const yaw = this.yaw + this.spin, cY = Math.cos(yaw), sY = Math.sin(yaw), cP = Math.cos(this.pitch), sP = Math.sin(this.pitch);
    const n = this.list.length, sel = this.list[((Math.round(this.p) % n) + n) % n].cell, hl = this.hl;
    const few = sel > 0 ? this.sizes[sel] : 0, grow = 1 + hl * (few < 60 ? 0.85 : few < 400 ? 0.55 : 0.4);
    const creases = this.#creases();
    const land = new Path2D(), landOff = new Path2D(), sea = new Path2D(), crest = new Path2D(), mine = new Path2D(), mineOff = new Path2D(), r = this.dot;
    const { X, Y, Z, T, L } = dots, [lx, ly, lz] = LIGHT;
    for (let i = 0; i < dots.n; i++) {
      const x1 = X[i] * cY + Z[i] * sY, z1 = Z[i] * cY - X[i] * sY;   // turned about the poles…
      let y2 = Y[i] * cP - z1 * sP, x2 = x1;
      const z2 = Y[i] * sP + z1 * cP;                                   // …then tipped, so the country faces you
      if (z2 < 0.03) continue;                                          // the far side is hidden: a solid ball
      if (y2 * G < gy - h - 4 || x2 * G < -gx - 4 || x2 * G > w - gx + 4) continue;   // outside the box (the dome's)
      // lit from the upper left, thinning toward the rim
      const rim = 0.5 + 0.5 * Math.pow(z2, 0.7);
      let v = (0.16 + 0.95 * Math.max(0, x2 * lx + y2 * ly + z2 * lz)) * rim, crestLit = 0, k = 1;
      if (creases.length) {
        // ---- the landing ripple, as the Ripple orb's cloth: each ring a crease running out from the country (at
        // the centre), lifting a ridge, drawing the dots near it in (bunching) and tilting the surface either side
        const a = Math.acos(Math.min(1, y2 * cy + z2 * cz)), ox = x2, oy = y2 - cy, rl = Math.hypot(ox, oy) || 1, rx = ox / rl, ry = oy / rl;
        const around = Math.atan2(oy, ox);
        let lift = 0, slope = 0, pull = 0;
        for (const [c0, depth, width] of creases) {
          const dd = (a - c0 - 0.03 * Math.sin(around * 5 + c0 * 4)) / width;   // a little uneven, like cloth
          if (dd > 3 || dd < -3) continue;
          const bump = Math.exp(-dd * dd);
          lift += depth * 0.05 * bump;
          slope += depth * -2 * dd * bump * 0.9;
          pull += depth * -dd * bump * width * 0.35;
        }
        if (lift > 1e-4 || Math.abs(slope) > 1e-3) {
          x2 += rx * pull; y2 += ry * pull;
          k = 1 + lift;
          let nx = x2 - rx * slope * 1.3, ny = y2 - ry * slope * 1.3, nz = z2;
          const nl = Math.hypot(nx, ny, nz) || 1;
          const tilted = (0.16 + 0.95 * Math.max(0, (nx * lx + ny * ly + nz * lz) / nl)) * rim + lift * 1.2;
          crestLit = Math.max(0, tilted - v);   // how much brighter the ridge makes it
          v = tilted;
        }
      }
      const px = gx + x2 * G * k, py = gy - y2 * G * k;
      const th = T[i], c = L[i];
      if (!c) {
        // the sea: a faint stipple, just enough to show the ball; where a ridge catches the light, it shines
        if (crestLit * 2.2 > th) { crest.moveTo(px + r, py); crest.arc(px, py, r, 0, TAU); }
        else if (v * 0.5 > th) { sea.moveTo(px + r, py); sea.arc(px, py, r, 0, TAU); }
        continue;
      }
      if (c === sel && hl > 0.01) {
        // the chosen country: nearly every dot on, and a size up, so even a small one shows
        const to = v * 1.2 + (light ? 0.55 : 0.3) > th ? mine : mineOff, rm = r * grow;
        to.moveTo(px + rm, py); to.arc(px, py, rm, 0, TAU);
        continue;
      }
      const to = v > th ? land : landOff;
      to.moveTo(px + r, py); to.arc(px, py, r, 0, TAU);
    }
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
    const mix = ink.map((v, i) => Math.round(v + (accent[i] - v) * hl));
    g.fillStyle = rgba(ink, light ? 0.16 : 0.12); g.fill(sea);
    g.fillStyle = rgba(ink, light ? 0.55 : 0.6); g.fill(crest);
    g.fillStyle = rgba(ink, light ? 0.2 : 0.16); g.fill(landOff);
    g.fillStyle = rgba(ink, 0.9); g.fill(land);
    g.fillStyle = rgba(mix, (light ? 0.3 : 0.28) + (light ? 0.25 : 0.1) * hl); g.fill(mineOff);
    g.fillStyle = rgba(mix, 1); g.fill(mine);
    // a country too small for even a few dots of its own: one dot, where it is (under the marker, once it's resting)
    if (few < 4 && hl > 0.01) {
      g.fillStyle = rgba(accent, hl);
      g.beginPath(); g.arc(gx, py0, 2.6 * hl, 0, TAU); g.fill();
    }
  }
}
