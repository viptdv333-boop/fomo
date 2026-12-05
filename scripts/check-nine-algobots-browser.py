"""Real catalogue/controller/canvas/monitor. Mock only read-only market HTTP."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import json
import os
import subprocess
import tempfile
import threading
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[1]
NAMES=['Noise Area + VWAP','RSI(2) · откат по тренду','Bollinger · возврат в диапазон','Double Seven',
       'IBS · крайнее закрытие','ORB · пробой открытия','Внутридневной импульс','Time-series momentum','Элдер · три экрана 4H/1H/15m']


def main():
    with tempfile.TemporaryDirectory(prefix='fomo-nine-bots-') as tmp:
        bundle=Path(tmp)/'fixture.js'
        options=dict(entryPoints=['scripts/nine-algobots-browser-fixture.tsx'],outfile=str(bundle),bundle=True,
                     platform='browser',format='iife',jsx='automatic',define={'process.env.NODE_ENV':'"production"','process.env':'{}'})
        subprocess.run(['node','-e','require("esbuild").buildSync('+json.dumps(options)+')'],cwd=ROOT,check=True)
        html='''<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>:root{--tv3-card:#fff;--tv3-text:#202530;--tv3-muted:#64748b;--tv3-line:#d5dae3;--tv3-fill2:#edf0f5}
        body{margin:0;background:#f5f6fa;font:13px Segoe UI,sans-serif}button{cursor:pointer;padding:6px 9px;border:1px solid #ddd;border-radius:6px;background:#f5f6fa}
        [role=dialog]{position:fixed;z-index:400;left:6%;top:5%;width:88%;height:85%;background:white;overflow:auto;border:1px solid #ccc;border-radius:14px;padding:8px}
        [role=dialog] nav{display:flex;flex-wrap:wrap;gap:5px}[role=dialog] button{margin:3px}
        </style><div id="root"></div><script src="/fixture.js"></script>'''
        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                body=bundle.read_bytes() if self.path=='/fixture.js' else html.encode()
                self.send_response(200);self.send_header('Content-Type','text/javascript' if self.path=='/fixture.js' else 'text/html; charset=utf-8');self.end_headers();self.wfile.write(body)
            def log_message(self,*_):pass
        server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        calls=[];market=[]
        def api(route):
            import time
            data=route.request.post_data_json;calls.append(data)
            time.sleep(.25)  # Several stream ticks arrive while calculation is pending.
            last=data['bars'][-1];at=last['t']+data['seconds'];bots={}
            for k in range(9):
                id='test'+str(k+2);entry=100+(k-4)*.1
                allowed=(k<5 or k in (5,6,8) and data['seconds']==900 or k==7 and data['seconds']==3600)
                active=dict(t=last['t'],at=at,side=1,entry=entry,stop=entry-.8) if allowed else None
                if active and k in (4,6):active['exitAt']=at+data['seconds']
                bots[id]=dict(events=[dict(t=last['t'],at=at,side=1,price=entry,kind='entry')] if active else [],
                    active=active,rule='Выход по условию стратегии',status='' if allowed else 'Другой рабочий ТФ',
                    dynamicLevel=entry+.6 if active and k not in (4,6,8) else None,
                    exitKind='time' if k in (4,6) else 'condition' if k==8 else 'price',
                    trades=[dict(t=last['t']-5*data['seconds'],endT=last['t']-3*data['seconds'],entry=entry,stop=entry-.8,exit=entry+.4,side=1,kind='exit')])
            route.fulfill(status=200,content_type='application/json',body=json.dumps(dict(bots=bots,evaluatedAt=at,version='fixture')))
        def klines(route):
            market.append(route.request.url)
            import urllib.parse,time
            seconds=14400 if 'interval=240' in route.request.url else 3600
            end=int(time.time())//seconds*seconds
            rows=[dict(timestamp=(end-(200-i)*seconds)*1000,open=100,close=100,high=101,low=99,volume=1000) for i in range(200)]
            route.fulfill(status=200,content_type='application/json',body=json.dumps(dict(candles=rows,serverTzOffsetMin=0)))
        try:
            with sync_playwright() as pw:
                browser=pw.chromium.launch(channel='msedge',headless=True)
                for width,height in ((1440,950),(390,844)):
                    page=browser.new_page(viewport=dict(width=width,height=height));errors=[]
                    page.on('pageerror',lambda e:(errors.append(str(e)),print('BROWSER ERROR:',str(e),flush=True)))
                    page.route('**/api/**',lambda r:r.fulfill(status=200,content_type='application/json',body='{"items":[]}'))
                    page.route('**/api/algobots/signals',api);page.route('**/api/klines?**',klines)
                    page.goto(f'http://127.0.0.1:{server.server_port}/');page.wait_for_function('!!window.botsFixture')
                    before=len(calls);page.get_by_role('button',name='Включить 9',exact=True).click();page.wait_for_timeout(300)
                    assert len(calls)==before and page.evaluate('window.botsFixture.controller.botInputs().length')==0
                    page.get_by_role('button',name='OWNER',exact=True).click()
                    if width==1440:
                        page.get_by_role('button',name='Каталог',exact=True).click()
                        page.get_by_role('button',name='Алгоботы',exact=False).click()
                        for name in NAMES:expect(page.get_by_text(name,exact=True).first).to_be_visible()
                        page.keyboard.press('Escape')
                    page.get_by_role('button',name='Включить 9',exact=True).click()
                    page.wait_for_function('[...window.botsFixture.painted].some(v=>v.startsWith("ELD ВХОД"))')
                    assert any('interval=240' in url for url in market) and any('interval=60' in url for url in market)
                    assert len(calls[-1]['bots'])==9 and calls[-1]['contexts']['fourHour']
                    painted=page.evaluate('[...window.botsFixture.painted]')
                    for tag in ('NA','RSI2','BB','DS','IBS','ORB','IM','ELD'):
                        assert any(v.startswith(tag+' ВХОД') for v in painted),(tag,painted[-20:])
                    assert not any('ТЕЙК' in v for v in painted)
                    for theme in ('Светлая','Тёмная'):
                        page.get_by_role('button',name=theme,exact=True).click();page.wait_for_timeout(150)
                        output=ROOT/'output'/f'nine-bots-{width}-{theme}.png';output.parent.mkdir(exist_ok=True)
                        page.screenshot(path=str(output))
                    page.get_by_role('button',name='Часовой',exact=True).click()
                    page.wait_for_function('[...window.botsFixture.painted].some(v=>v.startsWith("TSM ВХОД"))')
                    page.get_by_role('button',name='USER',exact=True).click();page.wait_for_timeout(200)
                    assert page.evaluate('window.botsFixture.controller.botInputs().length')==0
                    assert not errors,errors
                    page.close()
                browser.close()
        finally:server.shutdown()
    print('PASS: real nine-bot catalogue + canvas, independent enable, native TF requests, hourly bot, role revocation, desktop/mobile light/dark')


if __name__=='__main__':main()
