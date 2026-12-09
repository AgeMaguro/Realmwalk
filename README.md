# Realmwalk

Personal project, shared publicly so the app can update itself.

A fantasy RPG played on the real world. Pick a starting town, create a hero (D&D SRD 5.1 races and classes), and travel
across a parchment-style map drawn from OpenStreetMap. Real terrain sets the monsters and danger; real places become
inns, temples, dungeons and wizard towers. Design doc: the "Real-Map Fantasy RPG — Design Doc" artifact.

## Play it
- **Android app:** https://github.com/AgeMaguro/Realmwalk/releases/latest/download/Realmwalk.apk
  Download on the phone and open it to install (allow "install unknown apps" for the browser). After that, use the
  title screen's **Check for updates** button.
- **Browser:** `Realmwalk.html` (same game file the app uses). Needs internet for map data.

Map data © OpenStreetMap contributors (ODbL). Rules from the System Reference Document 5.1 (CC BY 4.0).

## Editing (for Claude)
- Source is in `src/`. Never hand-edit `Realmwalk.html` or `app/src/main/assets/index.html`; edit the parts, then run
  `python3 src/build.py`.
  - `src/js/01-data.js` rules tables: races, classes, trades, biomes, monsters, landmark roles, training formulas.
  - `02-core.js` save game (`G`, localStorage `realmwalk.save`), projection (metres from the starting town), dice, time.
  - `03-osm.js` Overpass queries, IndexedDB chunk cache (`realmwalk-map`), tag classification, `terrainAt`,
    `regionScan` + `trainingFrom` (cached in localStorage `realmwalk.region.*`).
  - `04-map.js` canvas renderer (parchment patterns, landmark icons, labels, route, party).
  - `05-play.js` travel, encounters, prototype d20 battle, discovery, inn rest, temple heal, defeat/respawn.
  - `06-ui.js` screens, HUD, bottom-sheet cards, touch input, main loop, updater button.
  - All JS parts are joined in file-name order into one script in one scope (order matters for const/let).
- Map chunks are 0.03° x 0.04° (about 3.3 x 3.6 km), loaded one request at a time from overpass-api.de
  (fallback overpass.kumi.systems).
- Android wrapper: `app/src/main/java/com/agemaguro/realmwalk/MainActivity.java` (plain WebView, portrait).
  The page may only reach the Overpass hosts listed in `MAP_HOSTS`. Bridge `window.RealmApp` = updater.
- Build: `.github/workflows/apk.yml`; any push to main (except `*.md`, `tools/**`) rebuilds the `latest` release
  ("Realmwalk 1.0.N", N = run number = versionCode). Signing key `realmwalk.keystore` (password "android") is public
  on purpose: personal hobby app, not for the Play Store.
- Testing: `python3 -I tools/smoke.py "$PWD" /tmp/shots` (Playwright, phone size). Map requests are served from
  `tools/fixtures/` (real Overpass answers for a Thayer run). To record new ones (cloud sessions can't reach Overpass),
  bump the number in `tools/record.txt` and push: `.github/workflows/fixtures.yml` runs the test with RECORD=1 on
  GitHub and commits the fixtures and screenshots (`tools/shots/`).
