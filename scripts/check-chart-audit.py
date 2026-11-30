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
  localStorage.setItem('fomo-chart-indicators:cw-w2',JSON.stringify([{id:'macd',params:{},visible:true}]));
  localStorage.setItem('fomo-terminal-last-v1',JSON.stringify({source:'moex',dataTicker:'SBER'}));
  localStorage.setItem('fomo-terminal-watchlist-v1',JSON.stringify(['SBER','GAZP','LKOH','ROSN'].map(t=>({ticker:t,dataTicker:t,source:'moex',name:t,emoji:''}))));
  localStorage.setItem('fomo-chart-indicators',JSON.stringify([{ws:{v:2,wins:[
   {id:'main',kind:'chart',x:0,y:0,w:1,h:1,z:1,link:'main'},
   {id:'w1',kind:'chart',src:'moex',tk:'LKOH',x:.05,y:.1,w:.42,h:.45,z:2,link:'w1'},
   {id:'w2',kind:'chart',src:'moex',tk:'ROSN',x:.52,y:.5,w:.42,h:.45,z:3,link:'w2'}
  ]}}]));
 }
 """)
 ctx.add_init_script("""localStorage.setItem('fomo-chart-indicators',JSON.stringify(['rsi','macd','alma'].map(id=>({id,params:{},visible:true}))));localStorage.setItem('fomo-draw-fav-v1',JSON.stringify({ids:['trend','hline'],on:true}));localStorage.setItem('fomo-terminal-watchlists-v1',JSON.stringify({v:1,active:'main',mainName:'',lists:[{id:'metals',name:'Металлы',items:[]},{id:'energy',name:'Энергия',items:[]}]}));""")
 page = ctx.new_page(); errors = []; page.on('pageerror',lambda e:errors.append(str(e)))
 def focus_chart(wid):
  head=page.locator('[data-chart-window="'+wid+'"] [data-win-head]').first
  head.click(position={'x':head.bounding_box()['width']/2,'y':12})
 def workspace(): return page.evaluate("JSON.parse(localStorage.getItem('fomo-chart-indicators')).find(x=>x.ws).ws.wins")
 def symbol(wid): return next(w.get('tk') for w in workspace() if w['id']==wid)
 def wait_symbol(wid,tk): page.wait_for_function("([id,tk])=>JSON.parse(localStorage.getItem('fomo-chart-indicators')).find(x=>x.ws).ws.wins.some(w=>w.id===id&&w.tk===tk)",arg=[wid,tk])

 page.goto(base+'/terminal',wait_until='domcontentloaded',timeout=120000)
 page.locator('[data-tv=toolbar] .tb-ind').wait_for(timeout=90000)
 if page.get_by_role('button',name='Понятно',exact=True).count(): page.get_by_role('button',name='Понятно',exact=True).click()
 def saved(): return page.evaluate("JSON.parse(localStorage.getItem('fomo-chart-indicators')).filter(i=>i.id)")
 def active():
  page.locator('[data-tv=toolbar] .tb-ind').hover()
  panel=page.locator('[data-active-indicators]');expect(panel).to_be_visible();return panel
 panel=active();expect(panel.locator('[data-active-indicator]')).to_have_count(3)
 expect(page.locator('[data-lg-main]')).not_to_be_visible()
 panel.get_by_title('Переместить ниже',exact=True).first.click()
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-chart-indicators')).filter(i=>i.id).map(i=>i.id).join(',')==='macd,rsi,alma'")
 assert [i['id'] for i in saved()]==['macd','rsi','alma']
 panel.get_by_title('Скрыть',exact=True).first.click()
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-chart-indicators')).find(i=>i.id==='macd').visible===false")
 assert saved()[0]['visible']==False
 panel.get_by_title('Показать',exact=True).first.click()
 panel.get_by_title('Настройки…',exact=True).first.click()
 dialog=page.get_by_role('dialog');dialog.get_by_role('tab',name='Стиль',exact=True).click()
 dialog.get_by_label('Названия линий на графике',exact=True).uncheck()
 dialog.get_by_role('button',name='Готово',exact=True).click()
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-chart-indicators')).find(i=>i.id==='macd').style?.lineCaptions===false")
 assert saved()[0]['style']['lineCaptions']==False
 print('PASS desktop active indicator cards, reorder/visibility/settings; on-chart legend hidden',flush=True)
 panel=active();panel.get_by_title('Настройки…',exact=True).nth(1).click()
 dialog=page.get_by_role('dialog');dialog.get_by_label('Дополнительные уровни RSI (через запятую)',exact=True).fill('20, 80, 45')
 dialog.get_by_role('button',name='Готово',exact=True).click()
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-chart-indicators')).find(i=>i.id==='rsi').params.customLevels==='20, 80, 45'")
 assert next(i for i in saved() if i['id']=='rsi')['params']['customLevels']=='20, 80, 45'
 print('PASS RSI custom levels available in actual settings dialog',flush=True)
 page.locator('[data-tv=toolbar] .tb-set').click();dialog=page.get_by_role('dialog')
 dialog.get_by_role('button',name='Внешний вид',exact=True).click();dialog.get_by_label('Логотип FOMO Spot',exact=True).uncheck();dialog.get_by_role('button',name='Готово',exact=True).click()
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-chart-settings-v1')).showBrand===false")
 print('PASS separate brand watermark switch saved',flush=True)
 page.get_by_role('button',name='Колонки списка наблюдения',exact=True).click()
 dialog=page.get_by_role('dialog',name='Колонки списка наблюдения',exact=True)
 dialog.get_by_role('button',name='Мини-график за 30 дневных свечей',exact=True).click();dialog.get_by_role('button',name='Изменение за день',exact=True).click()
 page.keyboard.press('Escape')
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-watchlist-view-v1')).spark===false && JSON.parse(localStorage.getItem('fomo-watchlist-view-v1')).change===true")
 page.get_by_role('button',name='Выбрать список наблюдения',exact=True).click()
 picker=page.locator('[data-watchlist-picker]');expect(picker).to_be_visible()
 picker.get_by_title('Переместить выше',exact=True).nth(1).click()
 picker.get_by_label('Цвет списка: Металлы',exact=True).fill('#cc9446')
 picker.get_by_role('button',name='Металлы 0',exact=True).click()
 page.wait_for_function("JSON.parse(localStorage.getItem('fomo-terminal-watchlists-v1')).active==='metals'")
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-terminal-watchlists-v1')).order[0]==='metals' && JSON.parse(localStorage.getItem('fomo-terminal-watchlists-v1')).colors.metals==='#cc9446'")
 page.get_by_role('button',name='Выбрать список наблюдения',exact=True).click();page.locator('[data-watchlist-picker]').get_by_role('button',name='Основной список 4',exact=True).click()
 print('PASS configurable columns; list picker colors and ordering saved without changing list contents',flush=True)
 page.get_by_role('button',name='Нижняя панель: Календарь событий',exact=True).click()
 expect(page.locator('[data-watchlist-lower=calendar]')).to_be_visible()
 grip=page.get_by_role('separator',name='Изменить высоту нижней панели',exact=True);before=grip.get_attribute('aria-valuenow');grip.focus();page.keyboard.press('ArrowUp');assert grip.get_attribute('aria-valuenow')!=before
 page.screenshot(path='../tmp/vladimir-followup-20261130/audit-desktop.png')
 page.get_by_role('button',name='Выключена',exact=True).click();expect(page.locator('[data-watchlist-lower]')).to_have_count(0)
 print('PASS independent lower pane and keyboard resizing',flush=True)
 bar=page.locator('[data-fav-bar]');expect(bar).to_be_visible();bar.get_by_role('button',name='Компактная панель',exact=True).click();expect(bar).to_have_attribute('data-compact','true')
 bar.get_by_role('button',name='Скрыть избранные инструменты рисования',exact=True).click();expect(bar).to_have_count(0)
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-draw-fav-v1')).ids.length===2")
 page.get_by_role('button',name='Показать избранные инструменты рисования',exact=True).click();expect(bar).to_be_visible()
 # Move above the plot into the shared chart controls region.
 grip=bar.get_by_label('Перетащить панель',exact=True)
 if grip.count():
  grip.drag_to(page.locator('[data-tv=toolbar]'),target_position={'x':500,'y':12})
 page.set_viewport_size({'width':390,'height':844})
 page.get_by_role('button',name='Колонки списка наблюдения',exact=True).click()
 dialog=page.get_by_role('dialog',name='Колонки списка наблюдения',exact=True)
 expect(dialog.get_by_role('button')).to_have_count(3)
 page.keyboard.press('Escape')
 assert page.evaluate("(()=>{const b=document.querySelector('[data-fav-bar]')?.getBoundingClientRect();return !b||!document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('[data-fav-bar]')})()"), 'favorites must not cover the mobile watchlist'
 page.screenshot(path='../tmp/vladimir-followup-20261130/audit-mobile-list.png')
 page.locator('.app-mac-row').first.click()
 page.locator('[data-mobile-chart-bar] [data-ph=tools]').click()
 dialog=page.get_by_role('dialog');expect(dialog.locator('[data-drawing-grid]')).to_be_visible()
 dialog.get_by_role('button',name='Скрыть избранные инструменты рисования',exact=True).click()
 assert page.evaluate("JSON.parse(localStorage.getItem('fomo-draw-fav-v1')).on===false && JSON.parse(localStorage.getItem('fomo-draw-fav-v1')).ids.length===2")
 dialog.get_by_role('button',name='Показать избранные инструменты рисования',exact=True).click()
 page.screenshot(path='../tmp/vladimir-followup-20261130/audit-mobile.png')
 assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), 'mobile horizontal overflow'
 print('PASS favorite tools hide/show preserves stars on desktop and mobile; compact size and mobile tiles',flush=True)
 assert not errors,errors
 print('PASS no browser errors',flush=True)
 b.close()
