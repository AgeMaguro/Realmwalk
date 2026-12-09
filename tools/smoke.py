"""Playwright smoke test. Map-server requests are answered from tools/fixtures/<sha1 of query>.json when present;
missing queries are written to tools/queries.json so the GitHub workflow can fetch them.
With RECORD=1 (GitHub workflow), missing queries are fetched from the real map server and saved as fixtures.
Usage: python3 -I tools/smoke.py <repo dir> [shots dir]"""
import sys, os, json, hashlib, pathlib, urllib.parse
RECORD = os.environ.get('RECORD') == '1'
WAIT = 4 if RECORD else 1
from playwright.sync_api import sync_playwright
root = pathlib.Path(sys.argv[1]); shots = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else '/tmp/shots'); shots.mkdir(exist_ok=True)
fx = root / 'tools' / 'fixtures'; qfile = root / 'tools' / 'queries.json'
queries = json.loads(qfile.read_text()) if qfile.exists() else {}
errors, missing = [], []
def handle(route):
    body = route.request.post_data or ''
    q = urllib.parse.unquote_plus(body[5:]) if body.startswith('data=') else ''
    h = hashlib.sha1(q.encode()).hexdigest()[:16]
    f = fx / (h + '.json')
    if f.exists():
        route.fulfill(status=200, content_type='application/json', body=f.read_text(), headers={'Access-Control-Allow-Origin': '*'})
    elif RECORD:
        queries[h] = q
        try:
            r = route.fetch(timeout=120000)
            print('fetched', h, r.status, len(r.body()), 'bytes', flush=True)
            good = r.ok
            try:
                j = json.loads(r.text()); good = good and not ('error' in (j.get('remark') or '') or 'timed out' in (j.get('remark') or ''))
            except Exception: good = False
            if good:
                fx.mkdir(parents=True, exist_ok=True); f.write_text(r.text())
                route.fulfill(response=r, headers={**r.headers, 'Access-Control-Allow-Origin': '*'})
            else:
                missing.append(h); route.fulfill(response=r)
        except Exception as e:
            print('fetch failed', h, e, flush=True); missing.append(h); route.abort()
    else:
        queries[h] = q; missing.append(h)
        route.fulfill(status=200, content_type='application/json', body='{"elements":[]}', headers={'Access-Control-Allow-Origin': '*'})
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 412, 'height': 900}, device_scale_factor=2)
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: m.type == 'error' and errors.append('console: ' + m.text))
    pg.route('https://overpass-api.de/**', handle); pg.route('https://overpass.kumi.systems/**', handle)
    pg.goto((root / 'Realmwalk.html').as_uri()); pg.wait_for_timeout(500)
    pg.screenshot(path=str(shots / '1-title.png'))
    pg.click('#btnNew'); pg.click('#btnThayer')
    try: pg.wait_for_selector('#cityList .row, #cityList .err', timeout=150000 if RECORD else 3000)
    except Exception as e: print('no search result:', e)
    pg.screenshot(path=str(shots / '2-start.png'))
    rows = pg.query_selector_all('#cityList .row')
    print('search rows:', len(rows))
    if rows:
        rows[0].click(); pg.wait_for_timeout(30000 if RECORD else 2500)
        pg.fill('#heroName', 'Tester'); pg.screenshot(path=str(shots / '3-create.png'), full_page=True)
        print('classes available:', pg.eval_on_selector_all('#classGrid input:not([disabled])', 'els => els.map(e => e.value)'))
        pg.click('#btnBegin'); pg.wait_for_timeout(60000 if RECORD else 6000)
        pg.screenshot(path=str(shots / '4-map.png'))
        for _ in range(3 if RECORD else 1): pg.click('#zoomOut'); pg.wait_for_timeout(500)
        pg.wait_for_timeout(240000 if RECORD else 3000)
        pg.screenshot(path=str(shots / '5-zoomout.png'))
        # travel: tap 120 px north-east of center
        pg.mouse.click(206 + 120, 450 - 120); pg.wait_for_timeout(300)
        pg.screenshot(path=str(shots / '6-travelcard.png'))
        if pg.query_selector('#go'): pg.click('#go')
        pg.wait_for_timeout(5000)
        pg.screenshot(path=str(shots / '7-after-travel.png'))
        if pg.query_selector('#fight'): pg.click('#fight'); pg.wait_for_timeout(300); pg.screenshot(path=str(shots / '8-fight.png'))
        pg.click('#btnRegion') if pg.query_selector('#card[hidden]') else None; pg.wait_for_timeout(30000 if RECORD else 2500)
        pg.screenshot(path=str(shots / '9-region.png'))
        print('hud:', pg.inner_text('.hud'))
    b.close()
qfile.write_text(json.dumps(queries, indent=1))
print('missing fixtures:', len(set(missing)))
print('errors:', errors or 'none')
