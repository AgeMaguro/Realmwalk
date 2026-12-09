// ---------- 04-map: parchment-style map drawn from OpenStreetMap features ----------

const cv = document.getElementById('map');
const cx = cv.getContext('2d');
const view = { x: 0, y: 0, s: 0.12, follow: true };   // s = screen px per metre
let W = 0, H = 0, DPR = 1, needDraw = true;
const PAL = {
  paper: '#ecdcb4', ink: '#4a3420', faint: 'rgba(74,52,32,.35)',
  forest: '#b5c08a', forestInk: '#5d7445', wet: '#bfcba0', wetInk: '#6f8a5a',
  water: '#9fbfca', waterInk: '#3f6b85', town: '#dcc092', townInk: '#8a6038',
  farm: '#e6d6a4', rock: '#cfc3a6', grave: '#c9bfa6', quarry: '#c7b190', park: '#c4cb92',
  road: '#7a5430', route: '#a8322a',
};

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = cv.clientWidth; H = cv.clientHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  needDraw = true;
}

// Small repeating stamps so each kind of land reads like a hand-drawn map.
function makePattern(size, bg, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, size, size); draw(g);
  return cx.createPattern(c, 'repeat');
}
let PAT = null;
function buildPatterns() {
  PAT = {
    paper: makePattern(128, PAL.paper, g => {
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${120 + Math.random() * 60},${90 + Math.random() * 40},40,${Math.random() * 0.06})`; g.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 3, 1 + Math.random() * 3); }
    }),
    forest: makePattern(28, PAL.forest, g => {
      g.strokeStyle = PAL.forestInk; g.lineWidth = 1.2; g.fillStyle = 'rgba(93,116,69,.35)';
      for (const [x, y] of [[7, 10], [20, 22]]) { g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 4, y + 2); g.lineTo(x - 4, y + 2); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(x, y + 2); g.lineTo(x, y + 5); g.stroke(); }
    }),
    wet: makePattern(24, PAL.wet, g => {
      g.strokeStyle = PAL.wetInk; g.lineWidth = 1;
      for (const [x, y] of [[6, 9], [17, 20]]) { g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + 4, y); g.moveTo(x, y); g.lineTo(x - 2, y - 5); g.moveTo(x, y); g.lineTo(x, y - 6); g.moveTo(x, y); g.lineTo(x + 2, y - 5); g.stroke(); }
    }),
    water: makePattern(32, PAL.water, g => {
      g.strokeStyle = 'rgba(63,107,133,.45)'; g.lineWidth = 1;
      for (const [x, y] of [[4, 10], [18, 26]]) { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 3, y - 3, x + 6, y); g.quadraticCurveTo(x + 9, y + 3, x + 12, y); g.stroke(); }
    }),
    town: makePattern(10, PAL.town, g => { g.strokeStyle = 'rgba(138,96,56,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 10); g.lineTo(10, 0); g.stroke(); }),
    farm: makePattern(16, PAL.farm, g => { g.fillStyle = 'rgba(138,110,60,.25)'; g.fillRect(3, 3, 1.5, 1.5); g.fillRect(11, 11, 1.5, 1.5); }),
    rock: makePattern(20, PAL.rock, g => { g.strokeStyle = 'rgba(90,70,50,.4)'; g.beginPath(); g.moveTo(4, 14); g.lineTo(9, 6); g.lineTo(13, 14); g.stroke(); }),
    grave: makePattern(18, PAL.grave, g => { g.strokeStyle = 'rgba(70,60,50,.5)'; g.beginPath(); g.moveTo(9, 4); g.lineTo(9, 13); g.moveTo(5, 7); g.lineTo(13, 7); g.stroke(); }),
  };
  PAT.quarry = PAT.rock; PAT.park = makePattern(28, PAL.park, g => { g.fillStyle = 'rgba(93,116,69,.35)'; g.beginPath(); g.arc(8, 9, 3, 0, 7); g.arc(21, 21, 3, 0, 7); g.fill(); });
}

const sx = x => (x - view.x) * view.s + W / 2;
const sy = y => (y - view.y) * view.s + H / 2;
function screenToXY(px, py) { return [(px - W / 2) / view.s + view.x, (py - H / 2) / view.s + view.y]; }

function tracePath(arr, close) {
  cx.moveTo(sx(arr[0]), sy(arr[1]));
  const step = view.s < 0.02 ? 6 : view.s < 0.05 ? 4 : 2;   // skip points when zoomed far out
  for (let i = step; i < arr.length; i += step) cx.lineTo(sx(arr[i]), sy(arr[i + 1]));
  if (close) cx.closePath(); else cx.lineTo(sx(arr[arr.length - 2]), sy(arr[arr.length - 1]));
}
function visible(bb, pad = 0) {
  const [x0, y0] = screenToXY(-pad, -pad), [x1, y1] = screenToXY(W + pad, H + pad);
  return !(bb[2] < x0 || bb[0] > x1 || bb[3] < y0 || bb[1] > y1);
}

const AREA_ORDER = ['farm', 'park', 'forest', 'wetland', 'rock', 'quarry', 'grave', 'town', 'water'];
const LINE_STYLE = {
  stream: { w: 1.2, c: PAL.waterInk, minS: 0.05 },
  river:  { w: 3.2, c: PAL.waterInk, minS: 0 },
  track:  { w: 1, c: PAL.road, dash: [4, 4], minS: 0.08 },
  local:  { w: 1.3, c: PAL.road, minS: 0.06 },
  minor:  { w: 2.2, c: PAL.road, minS: 0.015 },
  major:  { w: 3.4, c: PAL.road, minS: 0 },
  rail:   { w: 1.6, c: '#3a2a1a', dash: [7, 3], minS: 0.02 },
  cliff:  { w: 1.5, c: '#5a4630', dash: [2, 2], minS: 0.05 },
};

function drawMap() {
  needDraw = false;
  cx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx.fillStyle = PAT.paper; cx.fillRect(0, 0, W, H);
  const chunks = [...CHUNKS.values()].filter(c => c.state === 'ok');

  // land areas, lowest first
  for (const kind of AREA_ORDER) {
    cx.beginPath(); let any = false;
    for (const c of chunks) for (const a of c.areas) {
      if (a.k !== kind || !visible(a.bb)) continue;
      if ((a.bb[2] - a.bb[0]) * view.s < 1.5) continue;
      for (const r of a.rings) tracePath(r, true); any = true;
    }
    if (!any) continue;
    cx.fillStyle = PAT[kind === 'wetland' ? 'wet' : kind] || PAL[kind]; cx.fill('evenodd');
    if (kind === 'water' || kind === 'town' || kind === 'forest') {
      cx.strokeStyle = kind === 'water' ? PAL.waterInk : kind === 'town' ? PAL.townInk : PAL.forestInk;
      cx.lineWidth = kind === 'water' ? 1.4 : 0.8; cx.globalAlpha = kind === 'water' ? 1 : 0.5; cx.stroke(); cx.globalAlpha = 1;
    }
  }
  // lines: rivers, rail, roads
  cx.lineJoin = 'round'; cx.lineCap = 'round';
  for (const k of ['stream', 'river', 'cliff', 'rail', 'track', 'local', 'minor', 'major']) {
    const st = LINE_STYLE[k]; if (view.s < st.minS) continue;
    cx.beginPath(); let any = false;
    for (const c of chunks) for (const l of c.lines) { if (l.k !== k || !visible(l.bb, 10)) continue; tracePath(l.pts, false); any = true; }
    if (!any) continue;
    if (k === 'major' || k === 'minor') { cx.strokeStyle = '#f3e6c4'; cx.lineWidth = st.w + 2.4; cx.setLineDash([]); cx.stroke(); }
    cx.strokeStyle = st.c; cx.lineWidth = st.w * clamp(view.s / 0.12, 0.7, 1.6); cx.setLineDash(st.dash || []); cx.stroke();
  }
  cx.setLineDash([]);

  // uncharted / loading chunks get a faint wash
  for (const [key, c] of CHUNKS) {
    if (c.state === 'ok') continue;
    const [s, w, n, e] = chunkBox(key); const [x0, y0] = toXY(n, w), [x1, y1] = toXY(s, e);
    cx.fillStyle = c.state === 'err' ? 'rgba(120,40,30,.10)' : 'rgba(74,52,32,.07)';
    cx.fillRect(sx(x0), sy(y0), (x1 - x0) * view.s, (y1 - y0) * view.s);
  }

  drawRoute();
  // landmarks
  hitIcons.length = 0;
  const iconSize = clamp(view.s * 120, 14, 26);
  if (view.s > 0.025) for (const c of chunks) for (const p of c.pois) {
    const X = sx(p.x), Y = sy(p.y); if (X < -20 || Y < -20 || X > W + 20 || Y > H + 20) continue;
    const major = /^(inn|dungeon|wonder|spring|lair|enclave)$/.test(p.role);
    if (!major && view.s < 0.06) continue;
    drawIcon(ROLES[p.role].icon, X, Y, iconSize, G.found[p.id]);
    hitIcons.push({ p, X, Y, r: iconSize * 0.8 });
    if (view.s > 0.25 && p.name) label(p.name, X, Y + iconSize * 0.9, 11, 'italic');
  }
  // town names
  const seen = new Set();
  for (const c of chunks) for (const t of c.towns) {
    if (seen.has(t.name)) continue; seen.add(t.name);
    const big = t.place === 'city' || t.place === 'town';
    if (!big && view.s < 0.05) continue; if (t.place === 'hamlet' && view.s < 0.15) continue;
    label(t.name, sx(t.x), sy(t.y), t.place === 'city' ? 20 : big ? 16 : 13, big ? 'bold' : '');
  }
  drawParty();
  drawScale();
}

function label(text, x, y, size, style) {
  cx.font = `${style} ${size}px Georgia, 'Times New Roman', serif`;
  cx.textAlign = 'center'; cx.textBaseline = 'middle';
  cx.lineWidth = 3.5; cx.strokeStyle = 'rgba(236,220,180,.9)'; cx.strokeText(text, x, y);
  cx.fillStyle = PAL.ink; cx.fillText(text, x, y);
}

const hitIcons = [];
// Hand-drawn style icons for landmarks. found = already discovered (solid), else faded.
function drawIcon(kind, x, y, s, found) {
  cx.save(); cx.translate(x, y); cx.globalAlpha = found ? 1 : 0.75;
  cx.fillStyle = '#f6ecd0'; cx.strokeStyle = PAL.ink; cx.lineWidth = 1.4;
  cx.beginPath(); cx.arc(0, 0, s * 0.55, 0, Math.PI * 2); cx.fill(); cx.stroke();
  const u = s / 20; cx.lineWidth = 1.5; cx.beginPath();
  const red = '#a8322a', blue = '#3f6b85', green = '#4f6a3a';
  switch (kind) {
    case 'bed': cx.rect(-6 * u, -1 * u, 12 * u, 5 * u); cx.moveTo(-6 * u, -4 * u); cx.lineTo(-6 * u, 6 * u); cx.moveTo(6 * u, 4 * u); cx.lineTo(6 * u, 6 * u); cx.stroke(); cx.beginPath(); cx.arc(-3 * u, -3 * u, 1.8 * u, 0, 7); cx.fillStyle = red; cx.fill(); break;
    case 'tent': cx.moveTo(-7 * u, 5 * u); cx.lineTo(0, -6 * u); cx.lineTo(7 * u, 5 * u); cx.closePath(); cx.moveTo(0, -6 * u); cx.lineTo(0, 5 * u); cx.stroke(); break;
    case 'temple': cx.moveTo(-6 * u, -2 * u); cx.lineTo(0, -7 * u); cx.lineTo(6 * u, -2 * u); cx.moveTo(-5 * u, -2 * u); cx.lineTo(-5 * u, 6 * u); cx.moveTo(0, -2 * u); cx.lineTo(0, 6 * u); cx.moveTo(5 * u, -2 * u); cx.lineTo(5 * u, 6 * u); cx.moveTo(-7 * u, 6 * u); cx.lineTo(7 * u, 6 * u); cx.stroke(); break;
    case 'tower': cx.rect(-3 * u, -3 * u, 6 * u, 10 * u); cx.moveTo(-4 * u, -3 * u); cx.lineTo(0, -9 * u); cx.lineTo(4 * u, -3 * u); cx.stroke(); cx.beginPath(); cx.arc(0, 1 * u, 1.4 * u, 0, 7); cx.fillStyle = blue; cx.fill(); break;
    case 'mug': cx.rect(-5 * u, -5 * u, 8 * u, 11 * u); cx.moveTo(3 * u, -2 * u); cx.quadraticCurveTo(7 * u, -2 * u, 7 * u, 1 * u); cx.quadraticCurveTo(7 * u, 4 * u, 3 * u, 4 * u); cx.stroke(); break;
    case 'anvil': cx.moveTo(-7 * u, -3 * u); cx.lineTo(6 * u, -3 * u); cx.lineTo(3 * u, 1 * u); cx.lineTo(3 * u, 5 * u); cx.lineTo(-3 * u, 5 * u); cx.lineTo(-3 * u, 1 * u); cx.closePath(); cx.fillStyle = PAL.ink; cx.fill(); break;
    case 'coin': cx.arc(0, 0, 5.5 * u, 0, 7); cx.fillStyle = '#d9a93a'; cx.fill(); cx.stroke(); break;
    case 'skull': cx.arc(0, -1 * u, 5 * u, 0, 7); cx.fillStyle = '#e8e0cc'; cx.fill(); cx.stroke(); cx.beginPath(); cx.arc(-2 * u, -1 * u, 1.4 * u, 0, 7); cx.arc(2 * u, -1 * u, 1.4 * u, 0, 7); cx.fillStyle = PAL.ink; cx.fill(); cx.fillRect(-2 * u, 4 * u, 4 * u, 2 * u); break;
    case 'cave': cx.moveTo(-8 * u, 6 * u); cx.lineTo(-5 * u, -3 * u); cx.lineTo(0, -7 * u); cx.lineTo(5 * u, -3 * u); cx.lineTo(8 * u, 6 * u); cx.stroke(); cx.beginPath(); cx.moveTo(-3 * u, 6 * u); cx.quadraticCurveTo(0, -4 * u, 3 * u, 6 * u); cx.fillStyle = PAL.ink; cx.fill(); break;
    case 'tree': cx.arc(0, -2 * u, 5 * u, 0, 7); cx.fillStyle = green; cx.fill(); cx.stroke(); cx.beginPath(); cx.moveTo(0, 3 * u); cx.lineTo(0, 7 * u); cx.stroke(); break;
    case 'star': for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = (i % 2 ? 2.6 : 6.5) * u; cx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } cx.closePath(); cx.fillStyle = blue; cx.fill(); break;
    case 'column': cx.moveTo(-6 * u, -6 * u); cx.lineTo(6 * u, -6 * u); cx.moveTo(-6 * u, 6 * u); cx.lineTo(6 * u, 6 * u); cx.moveTo(-3 * u, -6 * u); cx.lineTo(-3 * u, 6 * u); cx.moveTo(3 * u, -6 * u); cx.lineTo(3 * u, 2 * u); cx.stroke(); break;
    case 'drop': cx.moveTo(0, -7 * u); cx.quadraticCurveTo(6 * u, 1 * u, 0, 6 * u); cx.quadraticCurveTo(-6 * u, 1 * u, 0, -7 * u); cx.fillStyle = blue; cx.fill(); break;
    case 'peak': cx.moveTo(-8 * u, 6 * u); cx.lineTo(-2 * u, -6 * u); cx.lineTo(2 * u, 0); cx.lineTo(4 * u, -3 * u); cx.lineTo(8 * u, 6 * u); cx.closePath(); cx.fillStyle = '#8a6c4a'; cx.fill(); cx.stroke(); break;
    case 'shield': cx.moveTo(-5 * u, -6 * u); cx.lineTo(5 * u, -6 * u); cx.lineTo(5 * u, 0); cx.quadraticCurveTo(5 * u, 5 * u, 0, 7 * u); cx.quadraticCurveTo(-5 * u, 5 * u, -5 * u, 0); cx.closePath(); cx.fillStyle = red; cx.fill(); cx.stroke(); break;
    case 'chest': cx.rect(-6 * u, -3 * u, 12 * u, 8 * u); cx.moveTo(-6 * u, 0); cx.lineTo(6 * u, 0); cx.stroke(); cx.fillStyle = '#d9a93a'; cx.fillRect(-1 * u, -1 * u, 2 * u, 3 * u); break;
    case 'harp': cx.moveTo(-4 * u, 6 * u); cx.lineTo(-4 * u, -6 * u); cx.quadraticCurveTo(5 * u, -6 * u, 5 * u, 6 * u); cx.closePath(); cx.moveTo(-1 * u, -4 * u); cx.lineTo(-1 * u, 6 * u); cx.moveTo(2 * u, -3 * u); cx.lineTo(2 * u, 6 * u); cx.stroke(); break;
  }
  cx.restore();
}

// Party banner and the travel route.
function drawParty() {
  const [x, y] = toXY(G.pos.lat, G.pos.lon), X = sx(x), Y = sy(y);
  cx.save(); cx.translate(X, Y);
  cx.fillStyle = 'rgba(0,0,0,.18)'; cx.beginPath(); cx.ellipse(0, 2, 9, 4, 0, 0, 7); cx.fill();
  cx.strokeStyle = PAL.ink; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(0, 2); cx.lineTo(0, -26); cx.stroke();
  cx.fillStyle = PAL.route; cx.beginPath(); cx.moveTo(1, -26); cx.lineTo(17, -21); cx.lineTo(1, -15); cx.closePath(); cx.fill(); cx.stroke();
  cx.restore();
}
function drawRoute() {
  if (!travel) return;
  const [ax, ay] = toXY(G.pos.lat, G.pos.lon), [bx, by] = toXY(travel.to.lat, travel.to.lon);
  cx.strokeStyle = PAL.route; cx.lineWidth = 2.5; cx.setLineDash([6, 6]);
  cx.beginPath(); cx.moveTo(sx(ax), sy(ay)); cx.lineTo(sx(bx), sy(by)); cx.stroke(); cx.setLineDash([]);
  const X = sx(bx), Y = sy(by); cx.lineWidth = 3; cx.beginPath(); cx.moveTo(X - 7, Y - 7); cx.lineTo(X + 7, Y + 7); cx.moveTo(X + 7, Y - 7); cx.lineTo(X - 7, Y + 7); cx.stroke();
}
function drawScale() {
  const target = 110 / view.s, nice = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find(n => n >= target * 0.6) || 50000;
  const px = nice * view.s, x = 16, y = H - 92;
  cx.strokeStyle = PAL.ink; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(x, y - 5); cx.lineTo(x, y); cx.lineTo(x + px, y); cx.lineTo(x + px, y - 5); cx.stroke();
  cx.font = "italic 12px Georgia, serif"; cx.textAlign = 'left'; cx.fillStyle = PAL.ink; cx.fillText(fmtDist(nice), x + 4, y - 9);
}

// A queued chunk is still worth fetching if it is near the screen or the party.
chunkWanted = key => {
  const [s, w, n, e] = chunkBox(key), [x, y] = toXY((s + n) / 2, (w + e) / 2), [px, py] = toXY(G.pos.lat, G.pos.lon);
  const reach = Math.hypot(W, H) / 2 / Math.max(view.s, 0.02) + 4000;
  return Math.hypot(x - view.x, y - view.y) < reach || Math.hypot(x - px, y - py) < 5000;
};
// Loads whatever chunks the screen shows, when not zoomed out too far.
function loadVisible() {
  if (view.s < 0.02) return;
  const a = toLL(...screenToXY(0, 0)), b = toLL(...screenToXY(W, H));
  ensureBox(b.lat, a.lon, a.lat, b.lon);
}
