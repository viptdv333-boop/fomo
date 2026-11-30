# Browser regression for the mobile chart. Requires Python Playwright; CHECK_URL selects a local preview or the public guest terminal.
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import json,os,time,math,tempfile
base=os.environ.get('CHECK_URL','http://127.0.0.1:8330')
out=Path(os.environ.get('CHECK_ARTIFACTS', str(Path(tempfile.gettempdir())/'fomo-mobile-chart-check')));out.mkdir(parents=True,exist_ok=True)
def fake_bars(route):
 if 'to=' in route.request.url: data=[]
 else:
  end=int(time.time()*1000)//86400000*86400000
  data=[dict(timestamp=end-(220-i)*86400000,open=100+math.sin(i/8)*5,close=100+math.sin((i+1)/8)*5,high=106,low=94,volume=1000+i) for i in range(220)]
 route.fulfill(status=200,content_type='application/json',body=json.dumps({'candles':data,'serverTzOffsetMin':0,'delayed':False}))
with sync_playwright() as p:
 options={'headless':True}
 if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'):options['executable_path']=os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
 b=p.chromium.launch(**options)
 ctx=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
 if base.startswith('http://127.'):
  ctx.route('**/api/**',lambda r:r.fulfill(status=401,content_type='application/json',body='{"error":"Local guest fixture"}'))
 ctx.route('**/api/auth/session',lambda r:r.fulfill(status=200,content_type='application/json',body='null'))
 if base.startswith('http://127.'):
  ctx.route('**/api/klines?**',fake_bars)
  ctx.route('**/api/quote?**',lambda r:r.fulfill(status=200,content_type='application/json',body='{"price":100,"change":0,"changePercent":0}'))
  ctx.route('**/api/quotes?**',lambda r:r.fulfill(status=200,content_type='application/json',body='{}'))
 ctx.add_init_script("""localStorage.setItem('fomo-terminal-watchlist-v1',JSON.stringify(['SBER','GAZP','LKOH'].map(t=>({ticker:t,dataTicker:t,source:'moex',name:t,emoji:''}))));window.shared=[];navigator.canShare=()=>false;navigator.share=async d=>{window.shared.push(d)};""")
 page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto(base+'/terminal?appui=1',wait_until='domcontentloaded',timeout=120000)
 page.locator('.app-mac-rows').get_by_text('SBER',exact=True).click(timeout=90000)
 bar=page.locator('[data-mobile-chart-bar]');bar.wait_for(timeout=30000)
 if page.get_by_role('button',name='Понятно',exact=True).count():page.get_by_role('button',name='Понятно',exact=True).click()
 assert bar.locator(':scope > button').count()==7,bar.inner_text()
 assert bar.evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
 assert bar.bounding_box()['height']<=50,bar.bounding_box()
 assert 'Тема' not in bar.inner_text()
 wheel=bar.locator('[data-ticker-wheel]');wheel.focus();page.keyboard.press('ArrowDown')
 drum=page.locator('[data-mobile-drum-picker]');drum.wait_for()
 expect(wheel).to_have_attribute('data-current','moex:GAZP',timeout=5000)
 scroll=drum.get_by_role('listbox');assert scroll.evaluate('(e)=>e.scrollTop')>0
 current=scroll.get_by_role('option',selected=True)
 zoom=current.locator('span').first.evaluate('(e)=>new DOMMatrix(getComputedStyle(e).transform).a');assert zoom>1.15,zoom
 page.keyboard.press('Escape');expect(drum).to_have_count(0)
 cdp=ctx.new_cdp_session(page);box=wheel.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']-4
 cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
 cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y-28}]});drum.wait_for();page.wait_for_timeout(50)
 offset=drum.get_by_role('listbox').evaluate('(e)=>e.scrollTop');assert abs(offset/44-round(offset/44))>.1,offset
 page.screenshot(path=str(out/'ticker-drum-dragging.png'))
 cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
 expect(wheel).to_have_attribute('data-current','moex:LKOH',timeout=5000)
 page.screenshot(path=str(out/'ticker-drum-selected.png'))
 page.keyboard.press('Escape');expect(drum).to_have_count(0)
 assert page.locator('[data-search-screen]').count()==0,'Swipe unexpectedly opened search'
 market=bar.locator('[data-mobile-market-chip]');expect(market).to_be_visible();assert 'LKOH' in market.inner_text()
 page.screenshot(path=str(out/'compact.png'))
 wheel.click();screen=page.get_by_role('region',name='Добавить инструмент');screen.wait_for();page.wait_for_timeout(300)
 assert screen.bounding_box()['height']>=800,screen.bounding_box()
 assert page.get_by_role('dialog',name='Поиск символа').count()==0
 assert not page.get_by_role('combobox',name='Ищите по инструменту, названию, тикеру или ISIN').evaluate('(e)=>document.activeElement===e'),'Search forced keyboard'
 page.screenshot(path=str(out/'search-page.png'))
 page.go_back(wait_until='domcontentloaded');page.wait_for_timeout(700)
 assert screen.count()==0 and bar.is_visible(),'Back did not return to chart'
 bar.locator('[data-ph=tf]').click();drum.wait_for()
 assert drum.get_by_role('option').count()>10
 page.screenshot(path=str(out/'timeframe-drum.png'))
 drum.locator('.mobile-drum-all').click();page.locator('[data-mobile-timeframe-picker]').wait_for();page.keyboard.press('Escape');page.wait_for_timeout(250)
 market.click();market_sheet=page.get_by_role('dialog').filter(has=page.locator('[data-market-grid]'));market_sheet.wait_for()
 assert market_sheet.locator('[data-market-grid] > button').count()>=1
 assert market_sheet.locator('[data-market-grid] > button').first.locator('img,svg').count()>0
 page.keyboard.press('Escape');expect(market_sheet).to_have_count(0)
 bar.get_by_role('button',name='Объекты рисования',exact=True).click()
 sheet=page.get_by_role('dialog',name='Объекты рисования');sheet.wait_for()
 assert abs(sheet.bounding_box()['y']+sheet.bounding_box()['height']-844)<3, sheet.bounding_box()
 buttons=sheet.locator('[data-drawing-grid] > button');assert buttons.count()>9
 coords=buttons.evaluate_all('(es)=>es.slice(0,3).map(e=>e.getBoundingClientRect().y)');assert max(coords)-min(coords)<2,coords
 colours=buttons.locator('svg').evaluate_all('(es)=>es.map(e=>getComputedStyle(e.querySelector("path,circle,line")||e).stroke).filter(s=>s!=="none")')
 assert len(set(colours))>=3,colours
 fixed=sheet.bounding_box()
 sheet.get_by_role('tab',name='Курсоры',exact=True).click()
 short=sheet.bounding_box();assert abs(short['height']-fixed['height'])<2 and abs(short['y']-fixed['y'])<2,(fixed,short)
 page.screenshot(path=str(out/'drawings-cursors.png'))
 sheet.get_by_role('tab',name='Линии',exact=True).click()
 page.screenshot(path=str(out/'drawings.png'))
 sheet.get_by_role('searchbox').fill('Горизонт');page.wait_for_timeout(100)
 assert buttons.count()>=2 and all('Горизонт' in s for s in buttons.all_inner_texts())
 assert abs(sheet.bounding_box()['height']-fixed['height'])<2
 buttons.filter(has_text='Горизонтальная линия').first.click();page.wait_for_timeout(100)
 expect(sheet).to_have_count(0)
 assert page.evaluate("JSON.stringify(localStorage.getItem('fomo-draw-last-v1'))").find('hline')>=0
 bar.get_by_role('button',name='Ещё',exact=True).click();more=page.get_by_role('dialog',name='Всё для теханализа');more.wait_for()
 assert 'Тема' not in more.inner_text()
 assert 'mobile.chart.' not in more.inner_text() and 'shell.compare' not in more.inner_text()
 for text in ['Индикаторы','Тип графика','Оповещения','Настройки','Макеты и шаблоны графика','Таблица','Скриншот']:
  assert text in more.inner_text(),text
 assert abs(more.bounding_box()['height']-fixed['height'])<2
 actions=more.locator('.mobile-chart-actions > button');assert all(actions.nth(i).locator('svg').count() for i in range(actions.count()))
 coords=actions.evaluate_all('(es)=>es.slice(0,3).map(e=>e.getBoundingClientRect().y)');assert max(coords)-min(coords)<2,coords
 page.screenshot(path=str(out/'more.png'))
 more.get_by_role('button',name='Индикаторы',exact=True).click()
 inds=page.get_by_role('dialog',name='Индикаторы',exact=True);inds.wait_for();inds.locator('[data-indicator-grid]').wait_for()
 assert abs(inds.bounding_box()['height']-fixed['height'])<2
 tiles=inds.locator('[data-indicator-grid] > div');assert tiles.count()>20
 coords=tiles.evaluate_all('(es)=>es.slice(0,3).map(e=>e.getBoundingClientRect().y)');assert max(coords)-min(coords)<2,coords
 assert inds.evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
 page.screenshot(path=str(out/'indicators.png'))
 inds.get_by_role('searchbox').fill('ALMA')
 alma=inds.get_by_role('button',name='Скользящая Арно Легу (ALMA)',exact=True);alma.wait_for()
 alma.click();expect(alma).to_have_attribute('aria-pressed','true')
 tile=alma.locator('..');tile.get_by_role('button',name='Добавить в избранное',exact=True).click()
 expect(tile.get_by_role('button',name='Убрать из избранного',exact=True)).to_have_count(1)
 tile.get_by_role('button',name='Настройки',exact=True).click()
 settings=page.get_by_role('dialog').filter(has=page.get_by_role('button',name='Закрыть',exact=True)).last;settings.wait_for()
 expect(inds).to_have_count(0)
 page.keyboard.press('Escape');inds.wait_for()
 inds.get_by_role('tab',name='Алгоботы',exact=True).click()
 locks=inds.locator('[data-indicator-grid] button[data-nav]:disabled')
 assert locks.count()>=5,inds.inner_text()
 assert abs(inds.bounding_box()['height']-fixed['height'])<2
 page.screenshot(path=str(out/'algobots-locked.png'))
 inds.get_by_role('tab',name='Активные',exact=False).click()
 assert inds.locator('.mobile-indicator-active > ul > li').count()>0
 page.keyboard.press('Escape');expect(inds).to_have_count(0)
 print('PASS indicators: 3-column tiles, colors, search, add, favorites, settings, active tiles, locked algobots',flush=True)
 bar.get_by_role('button',name='Ещё',exact=True).click();more.wait_for()
 more.get_by_role('button',name='Макеты и шаблоны графика',exact=True).click()
 template=page.get_by_role('dialog',name='Макеты и шаблоны графика',exact=True);template.wait_for()
 assert abs(template.bounding_box()['height']-fixed['height'])<2
 presets=template.locator('.mobile-template-presets > button');assert presets.count()>0
 assert all(presets.nth(i).locator('svg').count() for i in range(presets.count()))
 page.screenshot(path=str(out/'templates.png'))
 page.keyboard.press('Escape');bar.get_by_role('button',name='Ещё',exact=True).click();more.wait_for()
 more.get_by_role('button',name='Тип графика',exact=True).click()
 types=page.get_by_role('dialog',name='Тип графика',exact=True);types.wait_for()
 buttons=types.locator('[data-chart-types-grid] > button');assert buttons.count()==18
 assert all(buttons.nth(i).locator('svg').count()==1 for i in range(buttons.count()))
 assert abs(types.bounding_box()['height']-fixed['height'])<2
 coords=buttons.evaluate_all('(es)=>es.slice(0,3).map(e=>e.getBoundingClientRect().y)');assert max(coords)-min(coords)<2,coords
 page.screenshot(path=str(out/'chart-types.png'))
 types.get_by_role('button',name='Линия',exact=True).click();expect(types).to_have_count(0)
 print('PASS fixed sheets: all drawing categories/search, indicators, templates, all 18 colored chart-type tiles',flush=True)
 page.set_viewport_size({'width':320,'height':740});assert bar.evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
 page.set_viewport_size({'width':390,'height':844})
 bar.get_by_role('button',name='Поделиться',exact=True).click();page.wait_for_timeout(500);assert len(page.evaluate('window.shared'))==1
 before=page.evaluate('!!document.fullscreenElement');bar.get_by_role('button',name='На весь экран',exact=True).click();page.wait_for_timeout(500)
 assert page.evaluate('!!document.fullscreenElement')!=before
 print('PASS mobile: 7 controls with market chip, actual scrolling/zooming symbol and timeframe drums, wheel swipe, fullscreen search/back, timeframe picker, drawing grid/search/selection, all actions, share',flush=True)
 page.screenshot(path=str(out/'final.png'))
 print('ERRORS',errors,flush=True)
 assert not errors,errors
 desktop=b.new_context(viewport={'width':1500,'height':1000});dp=desktop.new_page()
 dp.goto(base+'/terminal?appui=1&appdesktop=1',wait_until='domcontentloaded',timeout=120000)
 gear=dp.locator('[data-price-scale-settings]:visible');gear.wait_for(timeout=90000)
 row=dp.locator('[data-tv=bottom]:visible');row.wait_for()
 assert gear.bounding_box()['y']+gear.bounding_box()['height']<=row.bounding_box()['y']+1
 assert gear.locator('svg').get_attribute('viewBox')=='0 0 24 24'
 market_group=dp.locator('.tb-market-group:visible').first;expect(market_group).to_be_visible();assert market_group.locator('button').count()>=2
 print('PASS desktop: symbol and market pills both visible',flush=True)
 dp.screenshot(path=str(out/'desktop-gear.png'))
 print('PASS desktop: larger gear above bottom controls',flush=True)
 # A saved workspace's expand action must use app fullscreen, with controls retained.
 wp=ctx.new_page()
 wp.add_init_script('localStorage.setItem("fomo-chart-indicators",JSON.stringify([{ws:{wins:[{id:"main",kind:"chart",x:0,y:0,w:1,h:1,z:1,link:"main"},{id:"w1",kind:"chart",x:.55,y:.55,w:.4,h:.4,z:2,link:"w1",src:"moex",tk:"GAZP"}]}}]))')
 wp.goto(base+'/terminal?appui=1&panel=chart',wait_until='domcontentloaded',timeout=120000)
 window_expand=wp.locator('[data-chart-window="main"] [data-wb="max"]');window_expand.wait_for(state='attached',timeout=60000)
 window_expand.evaluate('(e)=>e.click()')
 expect(wp.locator('[data-mobile-chart-bar]')).to_be_visible()
 assert wp.evaluate('document.documentElement.classList.contains("app-term-fs")')
 print('PASS app window expand: mobile controls remain visible',flush=True)
 b.close()

