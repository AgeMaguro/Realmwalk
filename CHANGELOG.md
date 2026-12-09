# Changelog

## 1.0.3 (2026-12-09)
- Map data didn't load on the phone (page requests from the app's WebView never came back). Map requests now go
  through the app's Java side (`RealmApp.overpass`) with a proper app name for the map server.
- The party keeps walking over land whose map hasn't loaded yet (it used to stand still waiting).
- If the map server can't be reached, the badge says why (red) instead of "Charting the land…" forever.
- Fewer queued requests: at most 6 waiting, and chunks that scrolled far away are dropped before they are sent.

## 1.0.2 (2026-12-09)
- Small towns without a mapped residential area now count as safe town near their centre (Thayer started as "Wilds").
- A busy map server's error pages are retried instead of leaving a blank patch of map.

## 1.0.1 (2026-12-09): first prototype, the world
- Title screen, choose a starting town (Thayer quick pick, or search any town on OpenStreetMap).
- Character creation: 9 races; classes limited to the trainers found near the starting town (Fighter always).
- Parchment-style map drawn from live OpenStreetMap data: forests, marsh, water, towns, farmland, rivers, roads, rail.
- Real places become landmarks: inns, temples, wizard towers, taverns, blacksmiths, trading posts, undead lairs,
  dungeons, druid groves, wizard enclaves, ruins, sacred springs, natural wonders, guard posts, guild vaults.
- Tap to travel. Terrain sets speed, encounter chance and monsters; danger rises with distance from the start and at night.
- Placeholder battles (one d20 roll), XP and levels, gold, rest at inns (sets respawn), healing at temples,
  defeat = wake at the last inn and lose 20% of carried gold. Discovering a landmark gives 25 XP.
- Region panel lists the class trainers and trades for the area around the party.
- Visited map areas are cached on the phone for offline play.
