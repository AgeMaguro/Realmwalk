#!/usr/bin/env python3
"""Builds Realmwalk into one HTML file: Realmwalk.html (open in a browser) and the Android app's assets/index.html.

All JS parts in src/js/ are joined in file-name order into ONE script inside one function scope,
so they share top-level names (order matters for const/let). Run: python3 src/build.py
"""
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'

css = (SRC / 'style.css').read_text()
markup = (SRC / 'markup.html').read_text()
parts = sorted((SRC / 'js').glob('*.js'))
js = '\n'.join(p.read_text() for p in parts)

html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<title>Realmwalk</title>
<meta name="claude:search" content="Realmwalk is a fantasy role-playing game played on a real map. Pick a starting town, create a hero, and travel across a parchment-style map drawn from OpenStreetMap, where forests, marshes, inns and churches become monster lairs, inns and temples.">
<style>
{css}</style>
</head>
<body>
{markup}
<script>
(() => {{
'use strict';
{js}
}})();
</script>
</body>
</html>
"""

(ROOT / 'Realmwalk.html').write_text(html)
assets = ROOT / 'app' / 'src' / 'main' / 'assets'
assets.mkdir(parents=True, exist_ok=True)
(assets / 'index.html').write_text(html)
print(f'Built Realmwalk.html ({len(html):,} bytes) from {len(parts)} JS parts')
