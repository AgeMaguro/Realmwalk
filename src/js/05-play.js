// ---------- 05-play: travel, encounters, landmarks, resting, defeat ----------

let travel = null;          // { to:{lat,lon}, poi, walked } while the party is moving
let paused = false;          // true while a card (encounter, landmark) is open
let stepAcc = 0;             // metres walked since the last terrain check
let here = { biome: 'town', lvl: 1 };

const PACE = { road: 1.3, town: 1.2, wilds: 1, farm: 1, forest: 0.6, wetland: 0.45, water: 0.35, rock: 0.5, grave: 0.8, quarry: 0.7 };

function areaLevel(lat, lon, biome) {
  if (BIOMES[biome]?.safe) return 0;
  const km = distM(G.origin, { lat, lon }) / 1000;
  return clamp(1 + Math.floor(km / 6) + (BIOMES[biome]?.lvl || 0) + (isNight() ? 1 : 0), 1, 20);
}
function refreshHere() {
  const b = terrainAt(G.pos.lat, G.pos.lon);
  if (b) here = { biome: b, lvl: areaLevel(G.pos.lat, G.pos.lon, b) };
  updateHud();
}

function startTravel(lat, lon, poi) {
  if (G.hero.hp <= 0) return;
  travel = { to: { lat, lon }, poi: poi || null };
  view.follow = true; closeCard(); needDraw = true; updateHud();
}
function stopTravel() { travel = null; needDraw = true; updateHud(); }

// Called every frame. dt in seconds.
function tickTravel(dt) {
  if (!travel || paused) return;
  const [x, y] = toXY(G.pos.lat, G.pos.lon), [tx, ty] = toXY(travel.to.lat, travel.to.lon);
  const left = Math.hypot(tx - x, ty - y);
  const pace = PACE[here.biome] || 1;
  const step = Math.min(left, clamp(60 / view.s, 30, 2500) * pace * dt);
  // wait at the edge of uncharted land until its map data arrives
  const nx = x + (tx - x) / (left || 1) * step, ny = y + (ty - y) / (left || 1) * step;
  const nll = toLL(nx, ny), ck = CHUNKS.get(chunkKey(nll.lat, nll.lon));
  if (!ck || ck.state === 'loading') { ensureChunk(chunkKey(nll.lat, nll.lon)); return; }
  G.pos = nll; needDraw = true;
  stepAcc += step;
  if (stepAcc >= 100) {
    const n = Math.floor(stepAcc / 100); stepAcc -= n * 100;
    refreshHere(); discoverNear();
    for (let i = 0; i < n && travel; i++) if (rollEncounter()) return;
  }
  if (left - step < 1) {
    const poi = travel.poi; stopTravel(); refreshHere(); discoverNear(); save();
    if (poi) openLandmark(poi);
  }
}

function rollEncounter() {
  const b = BIOMES[here.biome]; if (!b || b.safe) return false;
  const chance = b.enc * (isNight() ? 1.5 : 1);
  if (Math.random() * 100 >= chance) return false;
  const table = MONSTERS[here.biome] || MONSTERS.wilds;
  const lvl = here.lvl;
  const ok = table.filter(m => m[1] <= lvl);
  const [name, mlvl] = pick(ok.slice(-3));
  const count = clamp(1 + Math.floor((lvl - mlvl) / 2) + (Math.random() < 0.4 ? 1 : 0), 1, 5);
  openEncounter({ name, lvl, count });
  return true;
}

// Prototype battle: one d20 roll for the party against the encounter's DC. Prototype 2 replaces this with auto-battle.
function fight(enc) {
  const h = G.hero, roll = rand(20), bonus = h.lvl + 2, dc = 8 + enc.lvl * 2 + (enc.count - 1);
  const win = roll === 20 || (roll !== 1 && roll + bonus >= dc);
  const lines = [`You roll ${roll} + ${bonus} = ${roll + bonus} vs DC ${dc}${roll === 20 ? ' (critical!)' : roll === 1 ? ' (fumble!)' : ''}.`];
  if (win) {
    const xp = 40 * enc.lvl * enc.count, gold = rand(6) * enc.lvl + enc.count;
    const hurt = Math.max(0, rand(6) * enc.lvl - h.lvl - (roll >= dc + 5 ? 99 : 0));
    h.hp = Math.max(1, h.hp - hurt); G.gold += gold; gainXP(xp);
    lines.push(`Victory! ${hurt ? `You take ${hurt} damage. ` : 'Not a scratch. '}+${xp} XP, +${gold} gold.`);
    logLine(`Beat ${enc.count > 1 ? enc.count + ' ' : ''}${enc.name} (Lv ${enc.lvl}).`);
  } else {
    const hurt = rand(8) * enc.lvl + 2; h.hp -= hurt;
    lines.push(`Defeat. You take ${hurt} damage and fall back.`);
    stopTravel();
    if (h.hp <= 0) { save(); return { lines, wiped: true }; }
    logLine(`Driven off by ${enc.name}.`);
  }
  save(); updateHud();
  return { lines, win };
}
function flee(enc) {
  const roll = rand(20), bonus = G.hero.lvl, dc = 10 + Math.floor(enc.lvl / 2);
  if (roll + bonus >= dc) { stopTravel(); return { lines: [`You roll ${roll} + ${bonus} vs DC ${dc}. You slip away and stop to catch your breath.`], fled: true }; }
  const r = fight(enc); r.lines.unshift(`You roll ${roll} + ${bonus} vs DC ${dc}. They cut you off. You have to fight!`); return r;
}

function defeatRespawn() {
  const lost = Math.floor(G.gold * 0.2);
  G.gold -= lost; G.hero.hp = G.hero.maxhp; G.pos = { lat: G.respawn.lat, lon: G.respawn.lon };
  logLine(`Party fell. Woke at ${G.respawn.name}, ${lost} gold lost.`);
  travel = null; view.follow = true; save(); refreshHere(); needDraw = true;
  return lost;
}

function discoverNear() {
  const [x, y] = toXY(G.pos.lat, G.pos.lon);
  const ch = CHUNKS.get(chunkKey(G.pos.lat, G.pos.lon)); if (!ch || ch.state !== 'ok') return;
  for (const p of ch.pois) {
    if (G.found[p.id] || Math.hypot(p.x - x, p.y - y) > 250) continue;
    G.found[p.id] = true; gainXP(25);
    toast(`Discovered ${esc(p.name || ROLES[p.role].name)}: ${ROLES[p.role].name}. +25 XP`);
  }
}

function innPrice(p) { return (INN_PRICE[p.sub] ?? 5) * Math.max(1, Math.ceil(G.hero.lvl / 2)); }
function restAt(p) {
  const price = innPrice(p);
  if (G.gold < price) return `You need ${price} gold to stay here.`;
  G.gold -= price; G.hero.hp = G.hero.maxhp;
  G.respawn = { lat: p.lat, lon: p.lon, name: p.name || 'the inn' };
  logLine(`Rested at ${p.name || 'an inn'} (${price} gold).`); save(); updateHud();
  return `You rest well for ${price} gold. HP restored, and ${esc(p.name || 'this inn')} is your new respawn point.`;
}
function healAt(p) {
  const price = 2 * G.hero.lvl;
  if (G.hero.hp >= G.hero.maxhp) return 'You are already at full health.';
  if (G.gold < price) return `The priests ask ${price} gold for healing.`;
  G.gold -= price; G.hero.hp = G.hero.maxhp; save(); updateHud();
  return `The priests heal your wounds for ${price} gold.`;
}
