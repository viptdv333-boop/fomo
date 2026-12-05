"""Real chart/controller/monitor lifecycle, with only the forecast HTTP response mocked."""
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import hashlib
import json
import os
import subprocess
import tempfile
import threading
import time
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix='fomo-math-browser-') as directory:
    bundle = Path(directory) / 'fixture.js'
    options = dict(entryPoints=['scripts/math-forecast-browser-fixture.tsx'], outfile=str(bundle),
                   bundle=True, platform='browser', format='iife', jsx='automatic',
                   define={'process.env.NODE_ENV': '"production"'})
    subprocess.run(['node', '-e', 'require("esbuild").buildSync(' + json.dumps(options) + ')'], cwd=root, check=True)
    html = '''<!doctype html><meta charset="utf-8"><style>
    :root{--tv3-card:#fff;--tv3-fill2:#edf0f5;--tv3-text:#202530;--tv3-muted:#64748b;--tv3-line:#d5dae3}
    body{margin:0;background:#f5f6fa;font:13px Segoe UI,sans-serif}button{cursor:pointer;border:1px solid #d5dae3;border-radius:8px;padding:6px 9px;margin:3px;background:#eef1f6;color:#263044}
    .absolute{position:absolute}.bottom-9{bottom:36px}.left-3{left:12px}.z-30{z-index:30}.p-2{padding:8px}.rounded-xl{border-radius:12px}.border{border:1px solid #d5dae3}
    [data-math-forecast-panel]{background:white;box-shadow:0 3px 14px #0002;max-width:390px}[data-math-history]{max-height:245px;overflow:auto}
    [data-forecast-id]{display:block;text-align:left;width:100%}[data-forecast-id] span{display:block}
    </style><div id="root"></div><script src="/fixture.js"></script>'''
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            body = bundle.read_bytes() if self.path == '/fixture.js' else html.encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/javascript' if self.path == '/fixture.js' else 'text/html; charset=utf-8')
            self.end_headers()
            self.wfile.write(body)
        def log_message(self, *_): pass
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    calls, archived = [], {}
    def forecast(route):
        data = route.request.post_data_json
        calls.append(data)
        scope = hashlib.sha256(json.dumps({k: v for k, v in data.items() if k != 'bars'}, sort_keys=True).encode()).hexdigest()
        origin, price = data['bars'][-1]['t'], data['bars'][-1]['c']
        points = [dict(step=i, median=price+i*.025, low=price-i*.04, high=price+i*.08) for i in range(data['horizon']+1)]
        item = dict(id=f'{origin}-{scope}', scope=scope, revision='fixture', modelVersion='fixture', origin=origin,
                    originClose=origin+data['seconds']*1000, originPrice=price, issuedAt=int(time.time()*1000), requestedAt=int(time.time()*1000),
                    seconds=data['seconds'], source=data['source'], ticker=data['ticker'], horizon=data['horizon'], history=data['history'], adjusted=data['adjusted'],
                    inputHash='fixture', points=points, direction='UP', probabilities=dict(p_up=.6, p_down=.25, p_flat=.15),
                    observations=len(data['bars']), trajectoryCount=10000, probabilityKind='model', warnings=[], elapsedSeconds=1)
        items = archived.setdefault(scope, {})
        items.setdefault(item['id'], item)
        score = dict(observed=0, eligible=0, lateBars=0, complete=False, maePercent=None, corridorCoverage=None, terminalDirectionCorrect=None)
        packet = dict(state='ready', forecast=items[item['id']], archived=len(items), history=[dict(forecast=f, score=score) for f in reversed(list(items.values()))])
        route.fulfill(status=200, content_type='application/json', body=json.dumps(packet))
    try:
        with sync_playwright() as p:
            args = dict(headless=True)
            if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'): args['executable_path'] = os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
            browser = p.chromium.launch(**args)
            page = browser.new_page(viewport=dict(width=1400, height=800))
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.clock.install()
            page.route('**/api/algobots/math', forecast)
            page.route('**/api/algobots/math/history?**', lambda r: r.fulfill(status=200,content_type='application/json',body='{"history":[],"hasMore":false}'))
            page.goto(f'http://127.0.0.1:{server.server_port}/', wait_until='load')
            page.wait_for_function('!!window.mathFixture')
            assert not page.evaluate('window.mathFixture.controller.canOpen("math_route")')
            page.get_by_role('button', name='Включить модель', exact=True).click()
            page.wait_for_timeout(1200)
            assert not calls, 'USER must not calculate a restricted model'
            page.get_by_role('button', name='OWNER', exact=True).click()
            page.get_by_role('button', name='Включить модель', exact=True).click()
            page.wait_for_function('!!document.querySelector("[data-math-forecast-panel]")')
            page.wait_for_timeout(1200)
            assert len(calls) == 1, len(calls)
            initial = calls[0]['bars'][-1]['t']
            n = page.evaluate('window.mathFixture.engine.getCandles().length')
            page.get_by_role('button', name='Маршрут целиком', exact=True).click()
            page.wait_for_timeout(300)
            assert page.evaluate('window.mathFixture.engine.getCandles().length') == n, 'future prices must not become candles'
            colors = page.evaluate('''() => {
              let purple=0,cyan=0;
              for(const c of document.querySelectorAll('canvas')){const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
                for(let i=0;i<d.length;i+=4){if(d[i]>100&&d[i]<175&&d[i+1]<140&&d[i+2]>180)purple++;if(d[i]<235&&d[i+1]>d[i]+5&&d[i+2]>d[i]+10&&d[i+2]>180)cyan++;}}
              return {purple,cyan};}''')
            screenshot = os.environ.get('CHECK_SCREENSHOT')
            if screenshot: page.screenshot(path=screenshot)
            assert colors['purple'] > 30 and colors['cyan'] > 30, colors
            scale = page.evaluate('window.mathFixture.engine.getPaneRange("main")')
            price = calls[-1]['bars'][-1]['c']
            assert scale['max'] >= price+30*.08 and scale['min'] <= price-30*.04, 'full corridor must fit default price autoscale'
            page.evaluate('''() => {const e=window.mathFixture.engine;const c=e.getCandles().at(-1);e.upsertCandle({...c,c:c.c+.1,h:c.h+.1});}''')
            page.wait_for_timeout(1200)
            assert len(calls) == 1, 'open-bar updates must not rerun the model'
            page.clock.fast_forward(65000)
            page.wait_for_timeout(1600)
            assert len(calls) == 2 and calls[-1]['bars'][-1]['t'] > initial, 'one new forecast after bar closes'
            page.get_by_role('button', name='Математик · Архив 2', exact=True).click()
            assert page.locator('[data-forecast-id]').count() == 2
            page.locator('[data-forecast-id]').last.click()
            page.get_by_role('button', name='Последний прогноз', exact=True).click()
            screenshot = os.environ.get('CHECK_SCREENSHOT')
            if screenshot: page.screenshot(path=screenshot)
            page.evaluate('''() => {const f=window.mathFixture,e=f.engine; e.setOptions({intervalMs:900000,intervalLabel:'15м'});
              const t=Math.floor(Date.now()/900000)*900000;e.setData(Array.from({length:601},(_,i)=>({t:t+(i-600)*900000,o:100,h:101,l:99,c:100,v:1000+i})));f.controller.refresh();}''')
            page.wait_for_timeout(1600)
            assert calls[-1]['seconds'] == 900, 'current chart TF must control model'
            page.get_by_role('button', name='USER', exact=True).click()
            page.wait_for_timeout(500)
            assert not page.locator('[data-math-forecast-panel]').count(), 'revocation hides predictions and archive'
            assert not errors, errors
            print('PASS real canvas route/corridor, role lock/revocation, no artificial candles, no recalculation on ticks, one forecast per close, history selection and TF switch.', flush=True)
            browser.close()
    finally:
        server.shutdown()
