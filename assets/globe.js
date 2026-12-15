import { GlobeDial } from "./globe-engine.js?v=2";

const POOL = 25;
const DEFAULT_COUNTRY = "MA";
const DEFAULT_HUB_CODES = ["MA", "FR", "DE", "CA", "US"];

const COUNTRIES_BY_CODE = new Map(GlobeDial.COUNTRIES.map((country) => [country.code, country]));

// City, region, and abbreviation aliases for GitHub profile locations.
const LOCATION_ALIASES = [
  [/\b(morocco|maroc|rabat|casablanca|marrakech|tangier|fes|um5r)\b/i, "MA"],
  [/\b(france|paris|saclay|lyon|toulouse|grenoble|marseille|lille|bordeaux|nantes)\b/i, "FR"],
  [/\b(germany|deutschland|munich|münchen|berlin|hamburg|frankfurt|stuttgart|aachen|dresden)\b/i, "DE"],
  [/\b(canada|quebec|québec|montreal|montréal|toronto|ottawa|vancouver|waterloo|calgary)\b/i, "CA"],
  [/\b(united states|u\.s\.a\.|usa|chicago|new york|san francisco|seattle|boston|austin|stanford|mit|california|texas|illinois)\b/i, "US"],
  [/,\s*(al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy)\b/i, "US"],
  [/\b(united kingdom|u\.k\.|uk|england|scotland|wales|london|oxford|cambridge|edinburgh|manchester)\b/i, "GB"],
  [/\b(switzerland|zurich|zürich|lausanne|geneva|basel|eth)\b/i, "CH"],
  [/\b(netherlands|holland|amsterdam|delft|eindhoven|utrecht)\b/i, "NL"],
  [/\b(spain|españa|madrid|barcelona|valencia|seville)\b/i, "ES"],
  [/\b(italy|italia|milan|milano|rome|roma|turin|bologna)\b/i, "IT"],
  [/\b(japan|tokyo|osaka|kyoto|tsukuba)\b/i, "JP"],
  [/\b(india|bengaluru|bangalore|mumbai|delhi|hyderabad|pune|chennai)\b/i, "IN"],
  [/\b(china|beijing|shanghai|shenzhen|hangzhou|guangzhou)\b/i, "CN"],
  [/\b(south korea|korea|seoul|daejeon|busan)\b/i, "KR"],
  [/\b(singapore)\b/i, "SG"],
  [/\b(australia|sydney|melbourne|brisbane|canberra)\b/i, "AU"],
  [/\b(brazil|brasil|são paulo|sao paulo|rio de janeiro)\b/i, "BR"],
  [/\b(sweden|stockholm|gothenburg|uppsala)\b/i, "SE"],
  [/\b(norway|oslo|trondheim)\b/i, "NO"],
  [/\b(finland|helsinki|espoo)\b/i, "FI"],
  [/\b(poland|warsaw|krakow|kraków|wroclaw)\b/i, "PL"],
  [/\b(tunisia|tunis|sfax)\b/i, "TN"],
  [/\b(algeria|algiers|oran)\b/i, "DZ"],
  [/\b(egypt|cairo|alexandria)\b/i, "EG"],
  [/\b(united arab emirates|uae|dubai|abu dhabi)\b/i, "AE"],
  [/\b(saudi arabia|riyadh|jeddah|kaust)\b/i, "SA"],
];

function safeWebUrl(value) {
  try {
    const parsed = new URL(value);
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password) {
      return parsed.href;
    }
  } catch {
    // ignore malformed URLs
  }
  return "";
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const COUNTRY_NAME_MATCHERS = GlobeDial.COUNTRIES.map((country) => ({
  code: country.code,
  pattern: new RegExp(`\\b${escapeRegExp(country.name)}\\b`, "i"),
}));

function resolveCountryCode(person) {
  const location = String(person?.location || "").trim();
  if (location) {
    for (const [pattern, code] of LOCATION_ALIASES) {
      if (pattern.test(location)) return code;
    }
    for (const matcher of COUNTRY_NAME_MATCHERS) {
      if (matcher.pattern.test(location)) return matcher.code;
    }
  }
  const email = String(person?.email || "").trim().toLowerCase();
  if (email.endsWith(".ma")) return "MA";
  if ((person?.login || "").toLowerCase() === "ahmedez-zouine") return "MA";
  return null;
}

function formatCoords(lat, lng) {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}° ${ns} · ${Math.abs(lng).toFixed(2)}° ${ew}`;
}

function buildCommunityIndex(snapshot) {
  const byCountry = new Map();
  if (!snapshot) return byCountry;

  const peopleByLogin = new Map();
  const upsert = (entry, roleLabel) => {
    if (!entry || !entry.login) return;
    const key = entry.login.toLowerCase();
    const prev = peopleByLogin.get(key);
    peopleByLogin.set(key, {
      login: entry.login,
      name: entry.name || prev?.name || entry.login,
      avatar: entry.avatar || prev?.avatar || "",
      url: entry.url || prev?.url || `https://github.com/${encodeURIComponent(entry.login)}`,
      location: entry.location || prev?.location || "",
      email: entry.email || prev?.email || "",
      role: prev?.role || roleLabel,
    });
  };

  if (snapshot.founder) upsert(snapshot.founder, "Founder");
  for (const member of snapshot.members || []) {
    upsert(member, member.role === "Owner" ? "Founder" : "Member");
  }
  for (const collaborator of snapshot.collaborators || []) {
    upsert(collaborator, "Collaborator");
  }
  for (const follower of snapshot.followers || []) {
    upsert(follower, "Follower");
  }

  for (const person of peopleByLogin.values()) {
    const code = resolveCountryCode(person);
    if (!code || !COUNTRIES_BY_CODE.has(code)) continue;
    const list = byCountry.get(code) || [];
    list.push(person);
    byCountry.set(code, list);
  }
  return byCountry;
}

function initGlobePanel() {
  const panel = document.getElementById("global-globe");
  const root = document.getElementById("archsys-globe");
  if (!panel || !root) return;

  const dial = root.querySelector(".glb-dial");
  const nameEl = document.getElementById("globe-country-name");
  const codeEl = document.getElementById("globe-country-code");
  const coordsEl = document.getElementById("globe-country-coords");
  const matchEl = document.getElementById("globe-community-match");
  const hubsEl = document.getElementById("globe-hubs");

  if (!dial) return;

  // Populate pooled option slots expected by GlobeDial.
  if (dial.querySelectorAll(".glb-opt").length === 0) {
    const frag = document.createDocumentFragment();
    for (let k = 0; k < POOL; k++) {
      const opt = document.createElement("span");
      opt.id = `globe-opt-${k}`;
      opt.className = "glb-opt";
      opt.setAttribute("role", "option");
      opt.setAttribute("aria-selected", "false");
      frag.append(opt);
    }
    dial.append(frag);
  }

  let currentCode = DEFAULT_COUNTRY;
  let communityByCountry = new Map();
  let engine = null;

  function renderMatch(code) {
    if (!matchEl) return;
    matchEl.replaceChildren();
    const people = communityByCountry.get(code) || [];
    if (!people.length) {
      const note = document.createElement("span");
      note.className = "globe-match-empty";
      note.textContent = "No listed member here yet";
      matchEl.append(note);
      return;
    }

    for (const person of people) {
      const href = safeWebUrl(person.url);
      const pill = document.createElement(href ? "a" : "span");
      pill.className = "globe-person";
      if (href) {
        pill.href = href;
        pill.target = "_blank";
        pill.rel = "noopener";
      }
      const avatarUrl = safeWebUrl(person.avatar);
      if (avatarUrl) {
        const img = document.createElement("img");
        img.src = avatarUrl;
        img.alt = "";
        img.width = 20;
        img.height = 20;
        img.loading = "lazy";
        img.decoding = "async";
        pill.append(img);
      }
      const handle = document.createElement("span");
      handle.textContent = `@${person.login}`;
      pill.append(handle);

      const role = document.createElement("span");
      role.className = "globe-person-role";
      role.textContent = person.role;
      pill.append(role);

      matchEl.append(pill);
    }
  }

  function syncActiveHubChip(code) {
    if (!hubsEl) return;
    for (const btn of hubsEl.querySelectorAll(".globe-hub-btn")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.code === code));
    }
  }

  function updateReadout(code) {
    currentCode = code;
    const country = COUNTRIES_BY_CODE.get(code);
    if (country) {
      if (nameEl) nameEl.textContent = country.name;
      if (codeEl) codeEl.textContent = country.code;
      if (coordsEl) coordsEl.textContent = formatCoords(country.lat, country.lng);
    }
    renderMatch(code);
    syncActiveHubChip(code);
  }

  function renderHubChips() {
    if (!hubsEl) return;
    const codes = communityByCountry.size > 0
      ? [...communityByCountry.keys()].sort((a, b) => {
          if (a === DEFAULT_COUNTRY) return -1;
          if (b === DEFAULT_COUNTRY) return 1;
          const diff = (communityByCountry.get(b)?.length || 0) - (communityByCountry.get(a)?.length || 0);
          if (diff !== 0) return diff;
          return (COUNTRIES_BY_CODE.get(a)?.name || a).localeCompare(COUNTRIES_BY_CODE.get(b)?.name || b);
        })
      : DEFAULT_HUB_CODES;

    const frag = document.createDocumentFragment();
    for (const code of codes) {
      const country = COUNTRIES_BY_CODE.get(code);
      if (!country) continue;
      const people = communityByCountry.get(code) || [];

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "globe-hub-btn";
      btn.dataset.code = code;
      btn.setAttribute("aria-pressed", String(code === currentCode));

      const dot = document.createElement("span");
      dot.className = "globe-hub-dot";
      dot.setAttribute("aria-hidden", "true");
      btn.append(dot);

      const label = document.createElement("span");
      label.textContent = country.name;
      btn.append(label);

      if (people.length > 0) {
        const count = document.createElement("span");
        count.className = "globe-hub-count";
        count.textContent = String(people.length);
        btn.append(count);
      }

      btn.addEventListener("click", () => {
        engine?.select(code);
        updateReadout(code);
      });
      frag.append(btn);
    }
    hubsEl.replaceChildren(frag);
  }

  function applySnapshot(snapshot) {
    communityByCountry = buildCommunityIndex(snapshot);
    renderHubChips();
    renderMatch(currentCode);
  }

  renderHubChips();
  engine = new GlobeDial(root, {
    value: currentCode,
    sound: true,
    layout: "side",
    onChange: (code) => updateReadout(code),
  });
  updateReadout(engine.value || currentCode);

  window.addEventListener("activity:data", (event) => applySnapshot(event.detail));
  if (window.activitySnapshot) applySnapshot(window.activitySnapshot);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initGlobePanel, { once: true });
} else {
  initGlobePanel();
}
