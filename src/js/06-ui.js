// ---------- 06-ui: screens, HUD, cards, touch input, main loop ----------

const THAYER_BOX = [36.3, -91.8, 36.75, -91.3];
let screen = 'title', regionNow = null, lastLoad = 0;

function show(id) {
  screen = id;
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  if (id === 'game') { resize(); needDraw = true; }
  if (id === 'title') renderTitle();
}
function toast(html) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = html;
  $('#toasts').prepend(t); setTimeout(() => t.remove(), 4200);
}

// ---------- title ----------
function renderTitle() {
  $('#btnContinue').hidden = !load();
  if (G) $('#btnContinue').textContent = `Continue: ${G.hero.name}, level ${G.hero.lvl} ${CLASSES.find(c => c.id === G.hero.cls).name}`;
}

// ---------- new journey: pick a starting city ----------
async function doSearch(name, box) {
  const list = $('#cityList'); list.innerHTML = '<p class="muted">Searching the map…</p>';
  try {
    const res = await searchPlaces(name, box);
    if (!res.length) { list.innerHTML = '<p class="muted">No town by that name. Try the full name, like "Springfield".</p>'; return; }
    list.innerHTML = res.map((r, i) => `<button class="row" data-i="${i}"><b>${esc(r.name)}</b><span>${esc(r.place)}${r.where ? ', ' + esc(r.where) : ''} · ${r.lat.toFixed(3)}, ${r.lon.toFixed(3)}</span></button>`).join('');
    list.querySelectorAll('.row').forEach(b => b.onclick = () => chooseStart(res[+b.dataset.i]));
  } catch (e) {
    list.innerHTML = `<p class="err">Couldn't reach the map server (${esc(e.message)}). Check your internet connection and try again.</p>`;
  }
}

let pendingStart = null;
async function chooseStart(place) {
  pendingStart = place;
  show('create');
  $('#createWhere').textContent = place.name;
  $('#trainInfo').innerHTML = '<p class="muted">Scouting the area for trainers…</p>';
  $('#classGrid').innerHTML = '';
  let avail = ['fighter'], tr = { classes: ['fighter'], trades: [] }, names = [];
  try {
    const r = await regionScan(place.lat, place.lon);
    tr = trainingFrom(r.f); names = r.names; avail = tr.classes.length ? tr.classes : ['fighter'];
  } catch (e) {
    $('#trainInfo').innerHTML = `<p class="err">Couldn't scout the area (${esc(e.message)}). Only Fighter is available for now.</p>`;
  }
  pendingStart.trainOk = avail;
  if (!$('#trainInfo').querySelector('.err')) $('#trainInfo').innerHTML =
    `<p>Trainers near <b>${esc(place.name)}</b>: ${avail.map(id => CLASSES.find(c => c.id === id).name).join(', ')}.</p>` +
    (tr.trades.length ? `<p class="muted">Trades taught here: ${tr.trades.map(id => TRADES.find(t => t.id === id).name).join(', ')}.</p>` : '') +
    (names.length ? `<p class="muted">Notable places: ${names.map(esc).join(', ')}.</p>` : '');
  $('#classGrid').innerHTML = CLASSES.map(c => {
    const ok = avail.includes(c.id);
    return `<label class="opt${ok ? '' : ' off'}"><input type="radio" name="cls" value="${c.id}" ${ok ? '' : 'disabled'}><b>${c.name}</b><span>${ok ? c.role : 'No trainer here'}</span></label>`;
  }).join('');
  const first = $('#classGrid input:not([disabled])'); if (first) first.checked = true;
}
function renderRaces() {
  $('#raceGrid').innerHTML = RACES.map((r, i) => `<label class="opt"><input type="radio" name="race" value="${r.id}" ${i ? '' : 'checked'}><b>${r.name}</b><span>${r.trait}</span></label>`).join('');
}
function beginJourney() {
  const name = $('#heroName').value.trim() || 'Wanderer';
  const race = document.querySelector('input[name=race]:checked')?.value || 'human';
  const cls = document.querySelector('input[name=cls]:checked')?.value || 'fighter';
  newGame(pendingStart, { name: name.slice(0, 24), race, cls, trainOk: pendingStart.trainOk });
  enterGame();
  toast(`${esc(name)} sets out from ${esc(pendingStart.name)}. Tap the map to travel.`);
}

// ---------- game ----------
function enterGame() {
  setOrigin(); CHUNKS.clear(); travel = null; paused = false; view.follow = true; view.s = 0.12;
  const [x, y] = toXY(G.pos.lat, G.pos.lon); view.x = x; view.y = y;
  show('game');
  ensureChunk(chunkKey(G.pos.lat, G.pos.lon)).then(() => { refreshHere(); discoverNear(); });
  loadVisible(); updateHud();
}
function updateHud() {
  if (!G || screen !== 'game') return;
  const h = G.hero, cls = CLASSES.find(c => c.id === h.cls).name, race = RACES.find(r => r.id === h.race).name;
  $('#hudHero').textContent = `${h.name} · ${race} ${cls} ${h.lvl}`;
  $('#hpBar').style.width = clamp(h.hp / h.maxhp * 100, 0, 100) + '%';
  $('#hpText').textContent = `${Math.max(0, h.hp)}/${h.maxhp} HP`;
  $('#gold').textContent = `${G.gold} gold`;
  const b = BIOMES[here.biome] || BIOMES.wilds, hr = localHour();
  $('#hudPlace').textContent = `${b.name}${b.safe ? ' · safe' : ' · danger Lv ' + here.lvl}`;
  $('#hudTime').textContent = `${isNight() ? '☾' : '☀'} ${fmtHour(hr)}`;
  $('#btnStop').hidden = !travel;
}

// ---------- cards (bottom sheet) ----------
function openCard(html, onWire) {
  paused = true; const c = $('#card'); c.innerHTML = html; c.hidden = false;
  c.querySelectorAll('[data-close]').forEach(b => b.onclick = closeCard);
  if (onWire) onWire(c);
}
function closeCard() { $('#card').hidden = true; paused = false; }

function openTravelCard(lat, lon) {
  const d = distM(G.pos, { lat, lon }), b = terrainAt(lat, lon);
  openCard(`<h3>Travel ${fmtDist(d)}?</h3><p>${b ? 'Destination: ' + BIOMES[b].name + (BIOMES[b].safe ? '' : ', danger Lv ' + areaLevel(lat, lon, b)) : 'Destination: uncharted land'}.</p>
    <div class="btns"><button class="pri" id="go">Travel</button><button data-close>Cancel</button></div>`,
    c => c.querySelector('#go').onclick = () => startTravel(lat, lon));
}
function openLandmark(p) {
  const role = ROLES[p.role], d = distM(G.pos, p), near = d < 300;
  let acts = '';
  if (near && p.role === 'inn') acts = `<button class="pri" id="rest">Rest (${innPrice(p)} gold)</button>`;
  else if (near && p.role === 'temple') acts = `<button class="pri" id="heal">Healing (${2 * G.hero.lvl} gold)</button>`;
  else if (!near) acts = `<button class="pri" id="go">Travel here (${fmtDist(d)})</button>`;
  const soon = near && !/^(inn|temple)$/.test(p.role) ? '<p class="muted">Its services open in a later prototype.</p>' : '';
  openCard(`<h3>${esc(p.name || role.name)}</h3><p class="tag">${role.name}${G.found[p.id] ? '' : ' · undiscovered'}</p><p>${role.desc}</p>${soon}<p class="out" id="out"></p>
    <div class="btns">${acts}<button data-close>Close</button></div>`, c => {
    const go = c.querySelector('#go'); if (go) go.onclick = () => startTravel(p.lat, p.lon, p);
    const rest = c.querySelector('#rest'); if (rest) rest.onclick = () => { $('#out').innerHTML = restAt(p); rest.remove(); };
    const heal = c.querySelector('#heal'); if (heal) heal.onclick = () => { $('#out').innerHTML = healAt(p); heal.remove(); };
  });
}
function openEncounter(enc) {
  const many = enc.count > 1 ? `${enc.count} ${enc.name}${/s$/.test(enc.name) ? '' : 's'}` : `A ${enc.name.toLowerCase()}`;
  openCard(`<h3>Ambush!</h3><p>${esc(many)} (Lv ${enc.lvl}) ${enc.count > 1 ? 'emerge' : 'emerges'} from the ${esc(BIOMES[here.biome].name)}.</p>
    <p class="out" id="out"></p><div class="btns" id="encBtns"><button class="pri" id="fight">Fight</button><button id="flee">Flee</button></div>`, c => {
    const done = r => {
      $('#out').innerHTML = r.lines.map(esc).join('<br>');
      const btns = $('#encBtns');
      if (r.wiped) { btns.innerHTML = '<button class="pri" id="wake">Your party falls…</button>'; btns.querySelector('#wake').onclick = () => { const lost = defeatRespawn(); closeCard(); toast(`You wake at ${esc(G.respawn.name)}. ${lost} gold lost.`); }; }
      else { btns.innerHTML = `<button class="pri" id="on">${travel ? 'Continue' : 'OK'}</button>`; btns.querySelector('#on').onclick = closeCard; }
      updateHud();
    };
    c.querySelector('#fight').onclick = () => done(fight(enc));
    c.querySelector('#flee').onclick = () => done(flee(enc));
  });
}
async function openRegion() {
  openCard('<h3>This region</h3><p class="muted">Scouting for trainers…</p>');
  try {
    const r = await regionScan(G.pos.lat, G.pos.lon), tr = trainingFrom(r.f);
    if ($('#card').hidden) return;
    const b = BIOMES[here.biome];
    openCard(`<h3>This region</h3><p><b>${b.name}</b>${b.safe ? ' (safe)' : `, danger Lv ${here.lvl}`}. ${b.desc}</p>
      <p><b>Class trainers:</b> ${tr.classes.map(id => CLASSES.find(c => c.id === id).name).join(', ') || 'none'}</p>
      <p><b>Trades:</b> ${tr.trades.map(id => TRADES.find(t => t.id === id).name).join(', ') || 'none'}</p>
      ${r.names.length ? `<p class="muted">Notable places: ${r.names.map(esc).join(', ')}</p>` : ''}
      <p class="muted">Multiclassing and trades open in a later prototype. ${isNight() ? 'Night: monsters are one level higher.' : ''}</p>
      <div class="btns"><button data-close>Close</button></div>`);
  } catch (e) { openCard(`<h3>This region</h3><p class="err">Couldn't scout the area (${esc(e.message)}).</p><div class="btns"><button data-close>Close</button></div>`); }
}
function openHero() {
  const h = G.hero, next = XP_LEVELS[h.lvl] ?? null;
  openCard(`<h3>${esc(h.name)}</h3><p>${RACES.find(r => r.id === h.race).name} ${CLASSES.find(c => c.id === h.cls).name}, level ${h.lvl}</p>
    <p>${h.hp}/${h.maxhp} HP · ${G.gold} gold · ${h.xp}${next ? ' / ' + next : ''} XP</p>
    <p class="muted">Respawn point: ${esc(G.respawn.name)}. Landmarks discovered: ${Object.keys(G.found).length}.</p>
    <h4>Journal</h4><ul class="log">${G.log.slice(0, 12).map(l => `<li>${esc(l)}</li>`).join('') || '<li>Nothing yet.</li>'}</ul>
    <div class="btns"><button data-close>Close</button></div>`);
}

// ---------- touch and mouse ----------
const ptrs = new Map(); let gesture = null;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); gesture = gesture || { moved: false }; if (ptrs.size === 2) gesture.pinch = pinchInfo(); });
cv.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (Math.hypot(p.x - p.x0, p.y - p.y0) > 8) gesture.moved = true;
  if (ptrs.size === 1 && gesture.moved) { view.x -= dx / view.s; view.y -= dy / view.s; view.follow = false; needDraw = true; }
  else if (ptrs.size === 2 && gesture.pinch) {
    const now = pinchInfo(); zoomAt(now.cx, now.cy, now.d / gesture.pinch.d); gesture.pinch = now; view.follow = false;
  }
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return; const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
  if (!ptrs.size) { if (gesture && !gesture.moved && !gesture.pinch) tapAt(p.x, p.y); gesture = null; }
  else if (gesture) gesture.pinch = ptrs.size === 2 ? pinchInfo() : null;
}
cv.addEventListener('pointerup', endPtr); cv.addEventListener('pointercancel', endPtr);
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
function pinchInfo() { const [a, b] = [...ptrs.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }; }
function zoomAt(px, py, f) {
  const r = cv.getBoundingClientRect(), [wx, wy] = screenToXY(px - r.left, py - r.top);
  view.s = clamp(view.s * f, 0.008, 2.5);
  view.x = wx - (px - r.left - W / 2) / view.s; view.y = wy - (py - r.top - H / 2) / view.s; needDraw = true;
}
function tapAt(px, py) {
  if (paused && !$('#card').hidden) { closeCard(); return; }
  const r = cv.getBoundingClientRect(), X = px - r.left, Y = py - r.top;
  const hit = hitIcons.filter(h => Math.hypot(h.X - X, h.Y - Y) < h.r + 6).sort((a, b) => Math.hypot(a.X - X, a.Y - Y) - Math.hypot(b.X - X, b.Y - Y))[0];
  if (hit) { openLandmark(hit.p); return; }
  const ll = toLL(...screenToXY(X, Y));
  openTravelCard(ll.lat, ll.lon);
}

// ---------- main loop ----------
let lastT = performance.now();
function frame(t) {
  const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
  if (screen === 'game' && G) {
    tickTravel(dt);
    if (view.follow) { const [x, y] = toXY(G.pos.lat, G.pos.lon); if (Math.abs(x - view.x) + Math.abs(y - view.y) > 0.5) { view.x = x; view.y = y; needDraw = true; } }
    if (t - lastLoad > 600) { lastLoad = t; loadVisible(); }
    if (needDraw) drawMap();
  }
  requestAnimationFrame(frame);
}

// ---------- wiring ----------
onChunkReady = () => { needDraw = true; if (G && screen === 'game') refreshHere(); };
window.addEventListener('resize', () => { if (screen === 'game') resize(); });
window.addEventListener('blur', save);
setInterval(() => { if (screen === 'game') updateHud(); }, 30000);
window.onBack = () => {
  if (!$('#card').hidden) { closeCard(); return true; }
  if (screen === 'game') { save(); show('title'); return true; }
  if (screen === 'start' || screen === 'create') { show('title'); return true; }
  return false;
};

$('#btnNew').onclick = () => { if (G && !confirmNew()) return; show('start'); $('#cityList').innerHTML = ''; };
function confirmNew() { const b = $('#btnNew'); if (b.dataset.sure) { delete b.dataset.sure; b.textContent = 'New journey'; return true; } b.dataset.sure = 1; b.textContent = 'Tap again: this replaces your saved hero'; return false; }
$('#btnContinue').onclick = () => { if (load()) enterGame(); };
$('#btnThayer').onclick = () => doSearch('Thayer', THAYER_BOX);
$('#citySearch').onsubmit = e => { e.preventDefault(); doSearch($('#cityName').value); };
$('#btnBegin').onclick = beginJourney;
$('#btnBackStart').onclick = () => show('start');
$('#btnBackTitle').onclick = () => show('title');
$('#btnRegion').onclick = openRegion;
$('#btnHero').onclick = openHero;
$('#btnCenter').onclick = () => { view.follow = true; needDraw = true; };
$('#btnMenu').onclick = () => { save(); show('title'); };
$('#btnStop').onclick = () => { stopTravel(); save(); };
$('#zoomIn').onclick = () => zoomAt(innerWidth / 2, innerHeight / 2, 1.5);
$('#zoomOut').onclick = () => zoomAt(innerWidth / 2, innerHeight / 2, 1 / 1.5);

// app updates (Android app only)
if (window.RealmApp) {
  const b = $('#btnUpdate'), n = $('#updNote'); b.hidden = false;
  window.__updateStatus = st => {
    window.__lastUpdate = st;
    b.textContent = st.state === 'available' ? 'Install update ' + (st.latest || '') : 'Check for updates';
    b.disabled = ['checking', 'downloading', 'installing'].includes(st.state);
    n.textContent = { checking: 'Checking…', current: 'You have the newest version.', downloading: `Downloading… ${st.pct >= 0 ? st.pct + '%' : ''}`,
      installing: 'Installing…', permission: 'Allow "Install unknown apps" for Realmwalk, then tap again.', error: 'Update failed: ' + (st.msg || ''),
      idle: 'Version ' + (st.current || '') }[st.state] || '';
  };
  b.onclick = () => { const st = window.__lastUpdate || {}; if (st.state === 'available' || st.state === 'error') RealmApp.installUpdate(); else RealmApp.checkForUpdate(true); };
  window.__updateStatus({ state: 'idle', current: RealmApp.version() });
  setTimeout(() => RealmApp.checkForUpdate(false), 1500);
}

buildPatterns(); renderRaces(); show('title');
requestAnimationFrame(frame);
