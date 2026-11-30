"""Check compact desktop chrome and account-synced watchlist pins in the actual terminal UI."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse, parse_qs
import json, os

base=os.environ.get('CHECK_URL','http://127.0.0.1:8330')
out=Path(os.environ.get('CHECK_ARTIFACTS',str(Path(os.environ.get('TEMP','.'))/'fomo-chart-compact')));out.mkdir(parents=True,exist_ok=True)
items=[dict(source='moex',ticker=t,dataTicker=t,name=t,emoji='') for t in ['PLD','NG','COCOA']]
blobs={}
def api(route):
 global items
 req=route.request;path=urlparse(req.url);q=parse_qs(path.query)
 data={}
 if path.path.endswith('/auth/session'): data=None
 elif path.path.endswith('/watchlist'):
  if req.method=='PUT': items=req.post_data_json['items'];data={'ok':True}
  else: data=dict(items=items,uid='fixture-user')
 elif path.path.endswith('/userdata'):
  if req.method=='PUT':
   body=req.post_data_json;blobs[(body['kind'],body['key'])]=body['data'];data={'ok':True}
  else:
   key=(q.get('kind',[''])[0],q.get('key',[''])[0]);data=dict(uid='fixture-user',items=[dict(key=key[1],data=blobs[key])] if key in blobs else [])
 else: return route.fulfill(status=401,content_type='application/json',body='{}')
 route.fulfill(status=200,content_type='application/json',body=json.dumps(data))

with sync_playwright() as p:
 opts={'headless':True}
 if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'): opts['executable_path']=os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
 b=p.chromium.launch(**opts);app=b.new_context(viewport={'width':1500,'height':1000});web=b.new_context(viewport={'width':1500,'height':1000})
 app.add_init_script("localStorage.setItem('fomo-terminal-wl-pins-v1',JSON.stringify({main:['moex:COCOA','moex:NG']}))")
 for ctx in [app,web]: ctx.route('**/api/**',api)
 ap=app.new_page();wp=web.new_page();errors=[]
 for page in [ap,wp]:page.on('pageerror',lambda e:errors.append(str(e)))
 ap.goto(base+'/terminal?appui=1&appdesktop=1',wait_until='domcontentloaded',timeout=120000)
 ap.locator('[data-tv=tools]').wait_for(timeout=90000)
 ap.wait_for_function("JSON.parse(localStorage.getItem('fomo-terminal-wl-pins-v1:main')||'[]').length===2")
 ap.wait_for_timeout(1800)
 wp.goto(base+'/terminal',wait_until='domcontentloaded',timeout=120000);wp.locator('[data-tv=tools]').wait_for(timeout=90000)
 wp.wait_for_function("JSON.parse(localStorage.getItem('fomo-terminal-wl-pins-v1:main')||'[]').length===2")
 def rows(page): return page.locator('[data-panel-tab=watchlist] [data-row-key]').evaluate_all('(es)=>es.map(e=>e.dataset.rowKey)')
 assert rows(ap)==rows(wp) and rows(ap)[:2]==['moex:NG','moex:COCOA'],(rows(ap),rows(wp))
 for page in [ap,wp]: assert page.locator('[data-panel-tab=watchlist] [data-row-key][data-wl-pinned="true"]').count()==2
 print('PASS actual app and browser: same pinned-first order and pin markers',flush=True)
 for width,height in [(1280,720),(1500,1000),(1920,1080),(3400,1300)]:
  wp.set_viewport_size(dict(width=width,height=height));wp.wait_for_timeout(150)
  rails=wp.locator('[data-tv=tools], [data-tv=sidetabs]')
  for rail in rails.all():
   box=rail.bounding_box();assert box and 40<=box['width']<=46,(width,box)
   btns=rail.locator('button.tv3-rbtn');glyph=btns.first.locator('.mg').bounding_box();assert glyph and glyph['width']>=19,(width,glyph)
  right=wp.locator('[data-tv=sidetabs]').bounding_box();assert right['height']<height*.75,(width,right)
  toolbar=wp.locator('.tvmac [data-tv=toolbar]').first
  compare=toolbar.locator('.tb-compare').bounding_box();ind=toolbar.locator('.tb-ind').bounding_box()
  assert ind['x']-compare['x']<=78,(width,compare,ind)
  if width>=1500:
   shot=toolbar.locator('.tb-shot').bounding_box();assert abs(shot['y']-compare['y'])<2,(width,shot,compare)
  for button in toolbar.locator('.tb-compare,.tb-ind,.tb-alert').all():
   color=button.evaluate('(e)=>getComputedStyle(e).getPropertyValue("--tb-c").trim()');assert color and color not in ['#000','#000000','black'],color
  wp.screenshot(path=str(out/f'compact-{width}.png'))
  print(f'PASS compact {width}x{height}: narrow rails, natural height, adjacent toolbar buttons, existing colored icons',flush=True)
 wp.evaluate("document.documentElement.classList.add('dark')");wp.wait_for_timeout(150);wp.screenshot(path=str(out/'compact-dark.png'))
 assert not errors,errors
 b.close()
