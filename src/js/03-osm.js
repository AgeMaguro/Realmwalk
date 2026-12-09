// ---------- 03-osm: OpenStreetMap data (Overpass API), offline cache, terrain and landmark classification ----------

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const CH_LAT = 0.03, CH_LON = 0.04;          // one map chunk is about 3.3 x 3.6 km
const CHUNKS = new Map();                    // key -> { state, areas, lines, pois, towns }
let netBusy = 0, netQueue = [], onChunkReady = () => {};

// ---- small IndexedDB cache so visited areas work offline ----
let idb = null;
const idbReady = new Promise(res => {
  try {
    const r = indexedDB.open('realmwalk-map', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('chunks');
    r.onsuccess = () => { idb = r.result; res(); };
    r.onerror = () => res();
  } catch (e) { res(); }
});
async function idbGet(k) {
  await idbReady; if (!idb) return null;
  return new Promise(res => { try { const q = idb.transaction('chunks').objectStore('chunks').get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } });
}
async function idbPut(k, v) {
  await idbReady; if (!idb) return;
  try { idb.transaction('chunks', 'readwrite').objectStore('chunks').put(v, k); } catch (e) {}
}

// ---- Overpass requests (one at a time, with a fallback server) ----
// In the Android app the request goes through Java (RealmApp.overpass): no web-page limits, and it sends a proper
// app name, which the map server asks for. In a browser it uses fetch.
const bridgeWaits = new Map(); let bridgeSeq = 0, netErr = '';
const SKIP = new Error('skipped');
window.__ovp = (id, status, text) => { const w = bridgeWaits.get(id); if (w) { bridgeWaits.delete(id); w(status, text); } };
function post(url, query) {
  if (window.RealmApp && RealmApp.overpass) {
    return new Promise((res, rej) => {
      const id = 'q' + (++bridgeSeq);
      const t = setTimeout(() => { bridgeWaits.delete(id); rej(new Error('the map server took too long')); }, 95000);
      bridgeWaits.set(id, (status, text) => { clearTimeout(t); status ? res({ status, text }) : rej(new Error(text || 'no connection')); });
      RealmApp.overpass(id, url, query);
    });
  }
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 60000);
  return fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), signal: ctl.signal,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
    .then(async r => ({ status: r.status, text: await r.text() }))
    .catch(e => { throw new Error(e.name === 'AbortError' ? 'the map server took too long' : (e.message || 'no connection')); })
    .finally(() => clearTimeout(t));
}
async function overpass(query) {
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    const url = OVERPASS[attempt % OVERPASS.length];
    try {
      const r = await post(url, query);
      if (r.status === 200) {
        // a busy server can answer 200 with an HTML error page or a JSON "remark" instead of data
        let j = null; try { j = JSON.parse(r.text); } catch (e) {}
        if (j && !(j.remark && /error|timed out|rate_limited|out of memory/i.test(j.remark))) { netErr = ''; updateNetBadge(); return j; }
        lastErr = new Error('the map server is busy');
      } else lastErr = new Error('the map server answered ' + r.status);
    } catch (e) { lastErr = e; }
    netErr = lastErr.message; updateNetBadge();
    await new Promise(z => setTimeout(z, 1500 * (attempt + 1)));
  }
  throw lastErr || new Error('no connection');
}
// Queue of map requests. key = chunk key; chunks that scrolled far off screen are dropped before they are sent.
let chunkWanted = () => true;
function runQueued(fn, key) {
  return new Promise((res, rej) => { netQueue.push({ fn, res, rej, key }); pump(); });
}
function pump() {
  if (netBusy) return;
  let job;
  while ((job = netQueue.shift()) && job.key && !chunkWanted(job.key)) job.rej(SKIP);
  updateNetBadge();
  if (!job) return;
  netBusy = 1; updateNetBadge();
  job.fn().then(job.res, job.rej).finally(() => { netBusy = 0; updateNetBadge(); pump(); });
}
function updateNetBadge() {
  const b = $('#net'); if (!b) return;
  const n = netQueue.length + netBusy;
  b.hidden = !n && !netErr;
  b.classList.toggle('bad', !!netErr);
  b.textContent = netErr ? `Can't reach the map: ${netErr}.${n ? ' Retrying…' : ''}` : n > 1 ? `Charting the land… (${n})` : 'Charting the land…';
}

// ---- city search ----
async function searchPlaces(name, bbox) {
  const safe = name.replace(/["\\]/g, '').trim();
  if (!safe) return [];
  const area = bbox ? `(${bbox.join(',')})` : '';
  const q = `[out:json][timeout:25];node["place"~"^(city|town|village|hamlet)$"]["name"~"^${safe}",i]${area};out 15;`;
  const d = await runQueued(() => overpass(q));
  const rank = { city: 0, town: 1, village: 2, hamlet: 3 };
  return d.elements.map(e => ({
    name: e.tags.name, lat: e.lat, lon: e.lon, place: e.tags.place,
    where: e.tags['is_in:state'] || e.tags['addr:state'] || e.tags['is_in'] || e.tags['is_in:country'] || '',
    pop: +e.tags.population || 0,
  })).sort((a, b) => rank[a.place] - rank[b.place] || b.pop - a.pop);
}

// ---- classification ----
function areaKind(t) {
  if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.waterway === 'riverbank') return 'water';
  if (t.natural === 'wetland') return 'wetland';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'forest';
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 'grave';
  if (t.landuse === 'quarry') return 'quarry';
  if (/^(residential|commercial|retail|industrial)$/.test(t.landuse)) return 'town';
  if (/^(farmland|meadow|grass|orchard|vineyard)$/.test(t.landuse) || t.natural === 'grassland') return 'farm';
  if (/^(bare_rock|scree|cliff)$/.test(t.natural)) return 'rock';
  if (t.leisure === 'park' || t.leisure === 'nature_reserve') return 'park';
  if (t.natural === 'scrub' || t.natural === 'heath') return 'farm';
  return null;
}
function lineKind(t) {
  if (t.waterway === 'river' || t.waterway === 'canal') return 'river';
  if (t.waterway === 'stream') return 'stream';
  if (t.railway === 'rail') return 'rail';
  const h = t.highway;
  if (/^(motorway|trunk|primary)$/.test(h)) return 'major';
  if (/^(secondary|tertiary)$/.test(h)) return 'minor';
  if (/^(unclassified|residential)$/.test(h)) return 'local';
  if (h === 'track') return 'track';
  if (t.natural === 'cliff') return 'cliff';
  return null;
}
function poiRole(t) {
  const tu = t.tourism, am = t.amenity;
  if (/^(hotel|motel|guest_house|hostel)$/.test(tu)) return 'inn';
  if (tu === 'camp_site') return 'camp';
  if (am === 'place_of_worship') return 'temple';
  if (am === 'library') return 'tower';
  if (am === 'bar' || am === 'pub') return 'tavern';
  if (t.shop === 'hardware' || t.shop === 'doityourself' || t.craft === 'blacksmith') return 'forge';
  if (am === 'fuel' || am === 'marketplace') return 'post';
  if (am === 'grave_yard' || t.landuse === 'cemetery') return 'lair';
  if (t.landuse === 'quarry' || t.man_made === 'mineshaft' || t.man_made === 'adit' || t.natural === 'cave_entrance') return 'dungeon';
  if (am === 'university' || am === 'college') return 'enclave';
  if (t.natural === 'spring') return 'spring';
  if (/^(sinkhole|gorge|arch|waterfall)$/.test(t.natural) || t.waterway === 'waterfall') return 'wonder';
  if (t.leisure === 'nature_reserve' || (t.leisure === 'park' && /state park|national|natural/i.test(t.name || ''))) return /gulf|canyon|cave|falls|natural bridge/i.test(t.name || '') ? 'wonder' : 'grove';
  if (t.leisure === 'park') return 'grove';
  if (am === 'police' || am === 'fire_station') return 'guard';
  if (am === 'bank') return 'vault';
  if (am === 'theatre' || am === 'arts_centre') return 'stage';
  if (tu === 'museum' || /^(ruins|archaeological_site|castle|fort)$/.test(t.historic)) return 'ruins';
  return null;
}

function chunkKey(lat, lon) { return Math.floor(lat / CH_LAT) + ':' + Math.floor(lon / CH_LON); }
function chunkBox(key) { const [a, b] = key.split(':').map(Number); return [a * CH_LAT, b * CH_LON, (a + 1) * CH_LAT, (b + 1) * CH_LON]; }

function chunkQuery([s, w, n, e]) {
  const bb = `(${s.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)})`;
  return `[out:json][timeout:40];(
way["natural"~"^(wood|water|wetland|scrub|heath|grassland|bare_rock|scree)$"]${bb};
relation["natural"~"^(wood|water|wetland)$"]${bb};
way["landuse"~"^(forest|residential|commercial|retail|industrial|farmland|meadow|grass|orchard|quarry|cemetery|reservoir|basin)$"]${bb};
relation["landuse"~"^(forest|residential|quarry|reservoir)$"]${bb};
way["leisure"~"^(park|nature_reserve)$"]${bb};
way["amenity"="grave_yard"]${bb};
way["waterway"~"^(river|stream|canal|riverbank)$"]${bb};
way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|track)$"]${bb};
way["railway"="rail"]${bb};
way["natural"="cliff"]${bb};
node["place"~"^(city|town|village|hamlet)$"]${bb};
nwr["tourism"~"^(hotel|motel|guest_house|hostel|camp_site|museum)$"]${bb};
nwr["amenity"~"^(place_of_worship|library|bar|pub|fuel|marketplace|university|college|police|fire_station|bank|theatre|arts_centre)$"]${bb};
nwr["shop"~"^(hardware|doityourself)$"]${bb};
nwr["craft"="blacksmith"]${bb};
nwr["natural"~"^(spring|cave_entrance|peak|sinkhole|gorge|arch)$"]${bb};
nwr["man_made"~"^(mineshaft|adit)$"]${bb};
nwr["historic"~"^(ruins|archaeological_site|castle|fort)$"]${bb};
relation["leisure"~"^(park|nature_reserve)$"]${bb};
);out geom qt;`;
}

const r5 = v => Math.round(v * 1e5) / 1e5;
// Joins way pieces of a relation into closed rings.
function stitch(parts) {
  const rings = [], open = parts.filter(p => p.length > 1).map(p => p.slice());
  while (open.length) {
    let ring = open.shift(), grew = true;
    while (grew && !(ring.length > 3 && same(ring[0], ring[ring.length - 1]))) {
      grew = false;
      for (let i = 0; i < open.length; i++) {
        const p = open[i], end = ring[ring.length - 1];
        if (same(end, p[0])) { ring = ring.concat(p.slice(1)); }
        else if (same(end, p[p.length - 1])) { ring = ring.concat(p.slice(0, -1).reverse()); }
        else if (same(ring[0], p[p.length - 1])) { ring = p.slice(0, -1).concat(ring); }
        else if (same(ring[0], p[0])) { ring = p.slice(1).reverse().concat(ring); }
        else continue;
        open.splice(i, 1); grew = true; break;
      }
    }
    if (ring.length > 3) rings.push(ring);
  }
  return rings;
  function same(a, b) { return Math.abs(a.lat - b.lat) < 1e-7 && Math.abs(a.lon - b.lon) < 1e-7; }
}
const flatLL = pts => { const o = []; for (const p of pts) o.push(r5(p.lat), r5(p.lon)); return o; };

// Turns an Overpass answer into a compact, cacheable chunk (lat/lon, so it works from any starting city).
function digest(d) {
  const out = { a: [], l: [], p: [], t: [] };
  for (const e of d.elements) {
    const t = e.tags || {};
    if (e.type === 'node') {
      if (t.place && t.name) { out.t.push([t.name, t.place, e.lat, e.lon]); continue; }
      const role = poiRole(t);
      if (role) out.p.push(['n' + e.id, role, t.name || '', t.tourism || t.amenity || t.natural || '', e.lat, e.lon]);
      continue;
    }
    const role = poiRole(t);
    if (role && e.bounds && (t.name || role !== 'grove')) {
      const b = e.bounds; out.p.push([e.type[0] + e.id, role, t.name || '', t.tourism || t.amenity || t.natural || t.landuse || '', (b.minlat + b.maxlat) / 2, (b.minlon + b.maxlon) / 2]);
    }
    if (e.type === 'way' && e.geometry) {
      const g = e.geometry, closed = g.length > 3 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
      const ak = closed ? areaKind(t) : null, lk = lineKind(t);
      if (ak) out.a.push([ak, [flatLL(g)]]);
      else if (lk) out.l.push([lk, flatLL(g)]);
    } else if (e.type === 'relation' && e.members) {
      const ak = areaKind(t); if (!ak) continue;
      const rings = stitch(e.members.filter(m => m.type === 'way' && m.geometry).map(m => m.geometry));
      if (rings.length) out.a.push([ak, rings.map(flatLL)]);
    }
  }
  return out;
}

// Projects a cached chunk into map metres for drawing and terrain checks.
function hydrate(c) {
  const bbOf = arr => { let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12; for (let i = 0; i < arr.length; i += 2) { x0 = Math.min(x0, arr[i]); x1 = Math.max(x1, arr[i]); y0 = Math.min(y0, arr[i + 1]); y1 = Math.max(y1, arr[i + 1]); } return [x0, y0, x1, y1]; };
  const proj = ll => { const o = new Float64Array(ll.length); for (let i = 0; i < ll.length; i += 2) { const [x, y] = toXY(ll[i], ll[i + 1]); o[i] = x; o[i + 1] = y; } return o; };
  const areas = c.a.map(([k, rings]) => { const rs = rings.map(proj); return { k, rings: rs, bb: bbOf(rs[0]) }; });
  const lines = c.l.map(([k, ll]) => { const pts = proj(ll); return { k, pts, bb: bbOf(pts) }; });
  const pois = c.p.map(([id, role, name, sub, lat, lon]) => { const [x, y] = toXY(lat, lon); return { id, role, name, sub, lat, lon, x, y }; });
  const towns = c.t.map(([name, place, lat, lon]) => { const [x, y] = toXY(lat, lon); return { name, place, lat, lon, x, y }; });
  return { state: 'ok', areas, lines, pois, towns };
}

async function ensureChunk(key) {
  if (CHUNKS.has(key)) return CHUNKS.get(key);
  const rec = { state: 'loading', areas: [], lines: [], pois: [], towns: [] };
  CHUNKS.set(key, rec);
  try {
    let c = await idbGet(key);
    if (!c) {
      c = await runQueued(() => overpass(chunkQuery(chunkBox(key))).then(digest), key);
      idbPut(key, c);
    }
    Object.assign(rec, hydrate(c));
  } catch (e) {
    if (e === SKIP) { if (CHUNKS.get(key) === rec) CHUNKS.delete(key); return rec; }   // scrolled away before it was sent
    rec.state = 'err'; rec.err = String(e.message || e);
    setTimeout(() => { if (CHUNKS.get(key) === rec) CHUNKS.delete(key); }, 20000);   // retry later
  }
  onChunkReady(key);
  return rec;
}
// Loads the chunks covering a lat/lon box (nearest to the party first).
function ensureBox(s, w, n, e, maxNew = 6) {
  if (netQueue.length >= 6) return;        // don't pile up requests faster than the server answers
  const keys = [];
  for (let a = Math.floor(s / CH_LAT); a <= Math.floor(n / CH_LAT); a++)
    for (let b = Math.floor(w / CH_LON); b <= Math.floor(e / CH_LON); b++) keys.push(a + ':' + b);
  const me = chunkKey(G.pos.lat, G.pos.lon).split(':').map(Number);
  keys.sort((p, q) => { const [a1, b1] = p.split(':').map(Number), [a2, b2] = q.split(':').map(Number); return Math.hypot(a1 - me[0], b1 - me[1]) - Math.hypot(a2 - me[0], b2 - me[1]); });
  let n2 = 0;
  for (const k of keys) { if (CHUNKS.has(k)) continue; if (n2++ >= maxNew) break; ensureChunk(k); }
}

// ---- what is under a point ----
function inRing(x, y, r) {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function distToLine(x, y, p) {
  let best = 1e12;
  for (let i = 0; i < p.length - 2; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3], dx = bx - ax, dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}
const TOWN_RADIUS = { city: 3000, town: 1200, village: 500 };
const AREA_PRIORITY = { water: 6, town: 5, grave: 4, quarry: 4, wetland: 3, rock: 3, forest: 2, park: 1, farm: 1 };
function terrainAt(lat, lon) {
  const [x, y] = toXY(lat, lon);
  const ch = CHUNKS.get(chunkKey(lat, lon));
  if (!ch || ch.state !== 'ok') return null;
  let best = null, bp = 0, nearRoad = false;
  for (const a of ch.areas) {
    const p = AREA_PRIORITY[a.k] || 0;
    if (p <= bp || x < a.bb[0] || x > a.bb[2] || y < a.bb[1] || y > a.bb[3]) continue;
    let ins = false; for (const r of a.rings) if (inRing(x, y, r)) ins = !ins;
    if (ins) { best = a.k; bp = p; }
  }
  for (const l of ch.lines) {
    if (!/^(major|minor|local|track)$/.test(l.k)) continue;
    if (x < l.bb[0] - 40 || x > l.bb[2] + 40 || y < l.bb[1] - 40 || y > l.bb[3] + 40) continue;
    if (distToLine(x, y, l.pts) < 35) { nearRoad = true; break; }
  }
  if (best === 'park') best = nearRoad ? 'road' : 'forest';
  // many small towns have no residential outline in OpenStreetMap: count the ground near the town's centre as town
  if (best !== 'town' && best !== 'water') {
    for (const c of CHUNKS.values()) if (c.state === 'ok') for (const t of c.towns) {
      const r = TOWN_RADIUS[t.place] || 0;
      if (r && Math.abs(t.x - x) < r && Math.abs(t.y - y) < r && Math.hypot(t.x - x, t.y - y) < r) return 'town';
    }
  }
  if (best === 'town' || best === 'water' || best === 'grave' || best === 'quarry') return best;
  if (nearRoad) return 'road';
  return best || 'wilds';
}

// ---- regional training scan: counts real features within 15 km ----
async function regionScan(lat, lon) {
  const cell = (Math.round(lat * 20) / 20).toFixed(2) + ',' + (Math.round(lon * 20) / 20).toFixed(2);
  const ck = 'realmwalk.region.' + cell;
  try { const c = JSON.parse(localStorage.getItem(ck)); if (c && c.f) return c; } catch (e) {}
  const R = 15000, A = `(around:${R},${lat.toFixed(4)},${lon.toFixed(4)})`;
  const q = `[out:json][timeout:60];(
nwr["boundary"~"^(protected_area|national_park)$"]${A};
way["landuse"="forest"]${A};way["natural"~"^(wood|wetland|water|coastline)$"]${A};
way["waterway"="river"]${A};
nwr["natural"~"^(spring|cave_entrance|peak|sinkhole|gorge|arch)$"]${A};
nwr["leisure"~"^(nature_reserve|park|marina)$"]${A};
nwr["amenity"~"^(place_of_worship|library|university|college|bank|bar|pub|police|fire_station|theatre|arts_centre|hospital|grave_yard|monastery)$"]${A};
way["landuse"~"^(quarry|cemetery)$"]${A};nwr["man_made"~"^(mineshaft|adit)$"]${A};
nwr["historic"~"^(ruins|archaeological_site|castle|fort|memorial|monument|mine)$"]${A};
nwr["shop"~"^(hardware|doityourself)$"]${A};
way["railway"="rail"]${A};way["highway"~"^(motorway|trunk|primary)$"]${A};
);out tags qt;
is_in(${lat.toFixed(5)},${lon.toFixed(5)})->.a;area.a["boundary"~"^(protected_area|national_park)$"];out tags;`;
  const d = await runQueued(() => overpass(q));
  const f = { natForest: 0, hunt: 0, forest: 0, river: 0, spring: 0, reserve: 0, wetland: 0, wonder: 0, peak: 0, cave: 0, grave: 0,
    ruins: 0, memorial: 0, coast: 0, marina: 0, bank: 0, bar: 0, guard: 0, quarry: 0, mine: 0, uni: 0, library: 0, worship: 0,
    monastery: 0, stage: 0, hospital: 0, rail: 0, bigroad: 0, forge: 0, lake: 0, park: 0 };
  const names = new Set();
  for (const e of d.elements) {
    const t = e.tags || {}, nm = t.name || '';
    if (t.boundary) {
      if (/national forest/i.test(nm)) { f.natForest = 1; names.add(nm); }
      if (/wildlife|conservation area|hunting/i.test(nm) || t.hunting === 'yes') f.hunt = Math.min(2, f.hunt + 1);
      if (/gulf|canyon|cave|falls|natural bridge/i.test(nm)) { f.wonder++; names.add(nm); }
      continue;
    }
    if (t.landuse === 'forest' || t.natural === 'wood') f.forest++;
    else if (t.natural === 'wetland') f.wetland++;
    else if (t.natural === 'water') f.lake++;
    else if (t.natural === 'coastline') f.coast = 1;
    else if (t.waterway === 'river') f.river++;
    else if (t.natural === 'spring') { f.spring++; if (nm) names.add(nm); }
    else if (t.natural === 'cave_entrance') f.cave++;
    else if (t.natural === 'peak') f.peak++;
    else if (/^(sinkhole|gorge|arch)$/.test(t.natural)) f.wonder++;
    else if (t.leisure === 'nature_reserve') f.reserve++;
    else if (t.leisure === 'marina') f.marina++;
    else if (t.leisure === 'park') { f.park++; if (/gulf|canyon|cave|falls|natural bridge/i.test(nm)) { f.wonder++; names.add(nm); } }
    else if (t.amenity === 'place_of_worship') { f.worship++; if (t.religion === 'buddhist') f.monastery++; }
    else if (t.amenity === 'monastery') f.monastery++;
    else if (t.amenity === 'library') f.library++;
    else if (t.amenity === 'university' || t.amenity === 'college') f.uni++;
    else if (t.amenity === 'bank') f.bank++;
    else if (t.amenity === 'bar' || t.amenity === 'pub') f.bar++;
    else if (t.amenity === 'police' || t.amenity === 'fire_station') f.guard++;
    else if (t.amenity === 'theatre' || t.amenity === 'arts_centre') f.stage++;
    else if (t.amenity === 'hospital') f.hospital++;
    else if (t.amenity === 'grave_yard' || t.landuse === 'cemetery') f.grave++;
    else if (t.landuse === 'quarry') f.quarry++;
    else if (t.man_made || t.historic === 'mine') f.mine++;
    else if (/^(ruins|archaeological_site|castle|fort)$/.test(t.historic)) f.ruins++;
    else if (t.historic) f.memorial++;
    else if (t.shop) f.forge++;
    else if (t.railway) f.rail++;
    else if (t.highway) f.bigroad++;
  }
  // cap counts so one huge city doesn't swamp everything
  for (const k in f) f[k] = Math.min(f[k], k === 'forest' ? 60 : 20);
  const res = { f, names: [...names].slice(0, 6), at: Date.now() };
  try { localStorage.setItem(ck, JSON.stringify(res)); } catch (e) {}
  return res;
}
function trainingFrom(f) {
  const list = Object.entries(TRAINING).map(([id, fn]) => ({ id, score: fn(f) })).filter(x => x.score >= TRAIN_MIN);
  list.sort((a, b) => b.score - a.score);
  return {
    classes: list.filter(x => CLASSES.some(c => c.id === x.id)).map(x => x.id),
    trades: list.filter(x => TRADES.some(c => c.id === x.id)).map(x => x.id),
  };
}
