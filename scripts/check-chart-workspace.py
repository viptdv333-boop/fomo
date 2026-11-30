"""Browser regression for shared watchlist selection and non-destructive chart layouts."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import json, math, os, time

base = os.environ.get('CHECK_URL', 'http://127.0.0.1:8330')
def bars(route):
 end = int(time.time() * 1000) // 86400000 * 86400000
 data = [] if 'to=' in route.request.url else [dict(timestamp=end-(220-i)*86400000,open=100+math.sin(i/8)*5,close=100+math.sin((i+1)/8)*5,high=106,low=94,volume=1000+i) for i in range(220)]
 route.fulfill(status=200,content_type='application/json',body=json.dumps({'candles':data,'serverTzOffsetMin':0,'delayed':False}))

with sync_playwright() as p:
 opts = {'headless':True}
 if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'): opts['executable_path'] = os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
 b = p.chromium.launch(**opts)
 ctx = b.new_context(viewport={'width':1500,'height':1000}, service_workers='block')
 ctx.route('**/api/**',lambda r:r.fulfill(status=401,content_type='application/json',body='{}'))
 ctx.route('**/api/auth/session',lambda r:r.fulfill(status=200,content_type='application/json',body='null'))
 ctx.route('**/api/klines?**',bars)
 ctx.route('**/api/quote?**',lambda r:r.fulfill(status=200,content_type='application/json',body='{"price":100,"change":0,"changePercent":0}'))
 ctx.route('**/api/quotes?**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
 ctx.add_init_script("""
 if (!localStorage.getItem('workspace-fixture')) {
  localStorage.setItem('workspace-fixture','1');
  localStorage.setItem('fomo-terminal-last-v1',JSON.stringify({source:'moex',dataTicker:'SBER'}));
  localStorage.setItem('fomo-terminal-watchlist-v1',JSON.stringify(['SBER','GAZP','LKOH','ROSN'].map(t=>({ticker:t,dataTicker:t,source:'moex',name:t,emoji:''}))));
  localStorage.setItem('fomo-chart-indicators',JSON.stringify([{ws:{v:2,wins:[
   {id:'main',kind:'chart',x:0,y:0,w:1,h:1,z:1,link:'main'},
   {id:'w1',kind:'chart',src:'moex',tk:'LKOH',x:.05,y:.1,w:.42,h:.45,z:2,link:'w1'},
   {id:'w2',kind:'chart',src:'moex',tk:'ROSN',x:.52,y:.5,w:.42,h:.45,z:3,link:'w2'}
  ]}}]));
 }
 """)
 page = ctx.new_page(); errors = []; page.on('pageerror',lambda e:errors.append(str(e)))
 def workspace(): return page.evaluate("JSON.parse(localStorage.getItem('fomo-chart-indicators')).find(x=>x.ws).ws.wins")
 def symbol(wid): return next(w.get('tk') for w in workspace() if w['id']==wid)
 def wait_symbol(wid,tk): page.wait_for_function("([id,tk])=>JSON.parse(localStorage.getItem('fomo-chart-indicators')).find(x=>x.ws).ws.wins.some(w=>w.id===id&&w.tk===tk)",arg=[wid,tk])
 page.goto(base+'/terminal',wait_until='domcontentloaded',timeout=120000)
 page.locator('[data-chart-window="w2"]').wait_for(timeout=90000)
 if page.get_by_role('button',name='Понятно',exact=True).count(): page.get_by_role('button',name='Понятно',exact=True).click()
 page.locator('[data-chart-window="w1"] [data-win-head]').first.click(position={'x':8,'y':10})
 page.get_by_text('GAZP',exact=True).last.click()
 wait_symbol('w1','GAZP')
 assert symbol('w2')=='ROSN'
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-terminal-last-v1')).dataTicker")=='SBER'
 print('PASS watchlist: changes active extra chart, leaves main and other chart untouched',flush=True)
 page.evaluate("window.originalChartCanvases=[...document.querySelectorAll('[data-chart-window]')].map(w=>[w.dataset.chartWindow,w.querySelector('canvas')])")
 page.get_by_role('button',name='Раскладка графиков',exact=True).first.click()
 page.get_by_role('button',name='Три графика',exact=True).click()
 page.keyboard.press('Escape');page.wait_for_timeout(350)
 assert len(workspace())==3 and symbol('w1')=='GAZP' and symbol('w2')=='ROSN'
 assert page.evaluate("window.originalChartCanvases.every(([id,c])=>document.querySelector('[data-chart-window='+id+'] canvas')===c)")
 a=page.locator('[data-chart-window="main"]').bounding_box();c=page.locator('[data-chart-window="w2"]').bounding_box()
 assert c['x']>a['x']+a['width']-2 and c['y']>a['y']+a['height']*.4,(a,c)
 print('PASS layout: existing windows tiled in place, symbols and live canvases preserved',flush=True)
 page.get_by_role('button',name='Раскладка графиков',exact=True).first.click()
 page.get_by_role('button',name='Один график',exact=True).click();page.keyboard.press('Escape')
 assert len(workspace())==3
 page.reload(wait_until='domcontentloaded');page.locator('[data-chart-window="w2"]').wait_for(timeout=60000)
 expect(page.locator('[data-chart-window="w1"]')).to_have_attribute('data-active-chart','true')
 page.get_by_role('button',name='Раскладка графиков',exact=True).first.click()
 page.get_by_role('button',name='Три графика',exact=True).click();page.keyboard.press('Escape')
 page.reload(wait_until='domcontentloaded');page.locator('[data-chart-window="w2"]').wait_for(timeout=60000)
 assert symbol('w1')=='GAZP' and symbol('w2')=='ROSN' and len(workspace())==3
 print('PASS one/three layouts and reload preserve workspace',flush=True)
 page.locator('[data-chart-window="main"] [data-win-head]').first.click(position={'x':8,'y':10})
 page.get_by_text('LKOH',exact=True).last.click()
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-terminal-last-v1')).dataTicker==='LKOH'")
 assert symbol('w1')=='GAZP' and symbol('w2')=='ROSN'
 print('PASS main selection works after focus returns',flush=True)
 # Synchronization is explicit; independent selection remains the default.
 page.locator('[data-chart-window="w2"] [data-win-head]').first.click(position={'x':8,'y':10})
 page.get_by_role('button',name='Раскладка графиков',exact=True).first.click()
 page.get_by_label('Инструмент',exact=True).check()
 page.keyboard.press('Escape')
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-terminal-last-v1')).dataTicker==='ROSN'")
 wait_symbol('w1','ROSN')
 page.get_by_text('SBER',exact=True).last.click();wait_symbol('w1','SBER');wait_symbol('w2','SBER')
 page.get_by_role('button',name='Раскладка графиков',exact=True).first.click()
 page.get_by_label('Инструмент',exact=True).uncheck();page.keyboard.press('Escape')
 print('PASS optional symbol sync broadcasts only when enabled',flush=True)
 # Migrate an old three-pane grid without discarding per-pane indicators/preferences.
 page.evaluate("""localStorage.setItem('fomo-chart-indicators','[]');localStorage.setItem('fomo-chart-multi-v1',JSON.stringify({v:1,at:Date.now(),layout:'3',panes:[{source:'moex',ticker:'LKOH'},{source:'moex',ticker:'GAZP'}],sync:{symbol:false,interval:false,crosshair:true,range:false}}));localStorage.setItem('fomo-chart-prefs-v1:p1',JSON.stringify({interval:'60'}));localStorage.setItem('fomo-chart-indicators:p1',JSON.stringify([{id:'rsi',params:{period:14},visible:true}]))""")
 page.reload(wait_until='domcontentloaded');page.locator('[data-chart-window="p2"]').wait_for(timeout=60000)
 assert symbol('p1')=='LKOH' and symbol('p2')=='GAZP'
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-chart-prefs-v1:p1')).interval")=="60"
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-chart-multi-v1')).workspace")
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-chart-indicators:p1')).some(i=>i.id==='rsi')")
 assert not errors,errors
 print('PASS legacy grid migrates with independent tickers; no browser errors',flush=True)
 b.close()
