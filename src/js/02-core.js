// ---------- 02-core: game state, saving, projection, dice, time ----------

const SAVE_KEY = 'realmwalk.save';
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = n => 1 + Math.floor(Math.random() * n);           // 1..n, a die roll
const pick = arr => arr[Math.floor(Math.random() * arr.length)];

// The whole saved game. origin = the starting city; map metres are measured from there.
let G = null;

function newGame(start, hero) {
  const cls = CLASSES.find(c => c.id === hero.cls);
  const maxhp = cls.hd + 2;
  G = {
    v: 1,
    origin: { lat: start.lat, lon: start.lon, name: start.name },
    pos: { lat: start.lat, lon: start.lon },
    hero: { name: hero.name, race: hero.race, cls: hero.cls, lvl: 1, xp: 0, hp: maxhp, maxhp },
    gold: 25,
    respawn: { lat: start.lat, lon: start.lon, name: start.name },
    found: {},          // landmark id -> true once discovered
    trainOk: hero.trainOk || [],
    log: [],
  };
  save();
}

function save() {
  if (!G) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch (e) { /* storage full or blocked: play on */ }
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.v === 1 && s.hero) G = s; } catch (e) { G = null; }
  return G;
}
function wipeSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} G = null; }

// ---- projection: lat/lon <-> metres east (x) and south (y) of the starting city ----
const M_PER_DEG = 111320;
let projCos = 1;
function setOrigin() { projCos = Math.cos(G.origin.lat * Math.PI / 180); }
function toXY(lat, lon) { return [(lon - G.origin.lon) * M_PER_DEG * projCos, (G.origin.lat - lat) * M_PER_DEG]; }
function toLL(x, y) { return { lat: G.origin.lat - y / M_PER_DEG, lon: G.origin.lon + x / (M_PER_DEG * projCos) }; }
function distM(a, b) { const [ax, ay] = toXY(a.lat, a.lon), [bx, by] = toXY(b.lat, b.lon); return Math.hypot(ax - bx, ay - by); }
function fmtDist(m) { return m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(m < 10000 ? 1 : 0) + ' km'; }

// ---- time: the real time of day at the party's location (sun time from longitude) ----
function localHour() {
  const d = new Date();
  const utc = d.getUTCHours() + d.getUTCMinutes() / 60;
  return ((utc + (G ? G.pos.lon : 0) / 15) % 24 + 24) % 24;
}
function isNight() { const h = localHour(); return h < 6 || h >= 20; }
function fmtHour(h) { const hh = Math.floor(h), mm = Math.floor((h - hh) * 60); return (hh % 12 || 12) + ':' + String(mm).padStart(2, '0') + (hh < 12 ? ' am' : ' pm'); }

// ---- hero progression ----
function heroLevelFor(xp) { let l = 1; while (l < 20 && xp >= XP_LEVELS[l]) l++; return l; }
function gainXP(n) {
  const h = G.hero; h.xp += n;
  const nl = heroLevelFor(h.xp);
  if (nl > h.lvl) {
    const hd = CLASSES.find(c => c.id === h.cls).hd;
    while (h.lvl < nl) { h.lvl++; const up = Math.floor(hd / 2) + 1 + 1; h.maxhp += up; h.hp += up; }
    toast(`Level up! ${esc(h.name)} is now level ${h.lvl}.`);
  }
}
function logLine(s) { G.log.unshift(s); if (G.log.length > 40) G.log.length = 40; }
