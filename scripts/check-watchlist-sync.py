"""Two isolated browsers, the real watchlist sync modules, and a controllable in-memory API."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread, Lock
from urllib.parse import urlparse, parse_qs
import json, os, subprocess, tempfile, time
from playwright.sync_api import sync_playwright

repo = Path(__file__).resolve().parent.parent
def items(*symbols): return [dict(source='moex',ticker=t,dataTicker=t,name=t,emoji='') for t in symbols]
state = dict(items=items('PLD','NG','COCOA'), blobs={}, get_delay=0, put_delay=0, fail_put=0, offline=False, gets=0, puts=0)
lock = Lock()

class API(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
 def respond(self,data,status=200):
  body=json.dumps(data).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def do_GET(self):
  path=urlparse(self.path)
  if not path.path.startswith('/api/'): return super().do_GET()
  with lock:
   if state['offline']: return self.respond({},503)
   if path.path.endswith('/watchlist'):
    state['gets']+=1;body=dict(items=state['items'][:],uid='fixture-account');delay=state['get_delay'];state['get_delay']=0
   else:
    q=parse_qs(path.query);key=(q.get('kind',[''])[0],q.get('key',[''])[0]);value=state['blobs'].get(key)
    body=dict(uid='fixture-account',items=[dict(key=key[1],data=value)] if value else []);delay=0
  time.sleep(delay);self.respond(body)
 def do_PUT(self):
  body=json.loads(self.rfile.read(int(self.headers.get('Content-Length',0))))
  with lock:
   if state['offline']: return self.respond({},503)
   if self.path.endswith('/watchlist'):
    state['puts']+=1
    if state['fail_put']:
     state['fail_put']-=1;return self.respond({},500)
    state['items']=body['items'];delay=state['put_delay'];state['put_delay']=0
   else:
    state['blobs'][(body['kind'],body['key'])]=body['data'];delay=0
  time.sleep(delay);self.respond({'ok':True})

def wait_for(predicate):
 end=time.monotonic()+6
 while time.monotonic()<end:
  if predicate(): return
  time.sleep(.02)
 raise AssertionError('In-memory API did not reach the expected state')
def server_order(): return [i['ticker'] for i in state['items']]

with tempfile.TemporaryDirectory(prefix='fomo-watchlist-check-') as work:
 root=Path(work).resolve();assert root.parent==Path(tempfile.gettempdir()).resolve() and root.name.startswith('fomo-watchlist-check-')
 source='''import * as main from MAIN;
 import * as pins from PINS;
 import {timing} from SYNC;
 timing.debounce=25;timing.gap=20;main.watchlistSyncTiming.debounce=25;main.watchlistSyncTiming.retry=50;
 (window as any).fixture={
  start:()=>Promise.all([main.refreshMainWatchlist(),pins.startWatchlistPins('main'),pins.startWatchlistPins('extra')]),
  refresh:()=>{pins.refreshWatchlistPins('main');pins.refreshWatchlistPins('extra');return main.refreshMainWatchlist()},
  edit:(keys:string[])=>main.editMainWatchlist(keys.map(t=>({ticker:t,dataTicker:t,source:'moex',name:t,emoji:''}))),
  pin:(list:string,keys:string[])=>pins.writeWatchlistPins(list,new Set(keys)),
  snapshot:()=>({order:main.readMainWatchlist().map(i=>i.ticker),pins:[...pins.readWatchlistPins('main')],extra:[...pins.readWatchlistPins('extra')]})
 };
 '''
 for token,path in [('MAIN','watchlist-main-sync.ts'),('PINS','watchlist-pins.ts'),('SYNC','account-sync.ts')]: source=source.replace(token,json.dumps((repo/'src/lib/chart'/path).as_posix()))
 (root/'fixture.ts').write_text(source,encoding='utf-8')
 subprocess.run(['node','-e',"require('esbuild').buildSync({entryPoints:[process.argv[1]],outfile:process.argv[2],bundle:true,tsconfig:'tsconfig.json'})",str(root/'fixture.ts'),str(root/'fixture.js')],cwd=repo,check=True)
 (root/'index.html').write_text('<script src="fixture.js"></script>',encoding='utf-8')
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(API,directory=str(root)));Thread(target=server.serve_forever,daemon=True).start()
 try:
  with sync_playwright() as p:
   options={'headless':True}
   if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'): options['executable_path']=os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
   browser=p.chromium.launch(**options);app=browser.new_context();web=browser.new_context()
   app.add_init_script("if(!localStorage.getItem('pin-fixture')){localStorage.setItem('pin-fixture','1');localStorage.setItem('fomo-terminal-wl-pins-v1',JSON.stringify({main:['moex:COCOA','moex:NG']}))}")
   ap=app.new_page();wp=web.new_page();url=f'http://127.0.0.1:{server.server_port}'
   errors=[]
   for page in [ap,wp]: page.on('pageerror',lambda e:errors.append(str(e)));page.goto(url);page.wait_for_function('!!window.fixture')
   ap.evaluate('fixture.start()')
   wait_for(lambda: ('terminal_watchlist_pins','main') in state['blobs'])
   wp.evaluate('fixture.start()');assert wp.evaluate('fixture.snapshot().pins')==['moex:COCOA','moex:NG']
   print('PASS legacy device-only pins migrate to the account and appear in a fresh browser',flush=True)
   ap.evaluate("fixture.pin('extra',['moex:PLD'])");ap.evaluate("fixture.pin('main',[])")
   wait_for(lambda: state['blobs'].get(('terminal_watchlist_pins','main'),{}).get('data')==[])
   wp.evaluate('fixture.refresh()');wp.wait_for_function("fixture.snapshot().pins.length===0&&fixture.snapshot().extra.includes('moex:PLD')")
   print('PASS unpin propagates; separate lists keep independent pin states',flush=True)
   ap.evaluate("fixture.edit(['NG','COCOA','PLD'])");wait_for(lambda: server_order()==['NG','COCOA','PLD'])
   wp.evaluate('fixture.refresh()');assert wp.evaluate('fixture.snapshot().order')==['NG','COCOA','PLD']
   print('PASS drag order follows the account across isolated browsers',flush=True)
   # A stale GET arrives after the newer order's successful PUT.
   state['get_delay']=.35;reads=state['gets'];ap.evaluate('void fixture.refresh()');wait_for(lambda: state['gets']>reads)
   ap.evaluate("fixture.edit(['PLD','COCOA','NG'])");wait_for(lambda: server_order()==['PLD','COCOA','NG']);ap.wait_for_timeout(450)
   assert ap.evaluate('fixture.snapshot().order')==['PLD','COCOA','NG']
   print('PASS late GET cannot roll back a successfully saved order',flush=True)
   state['put_delay']=.35;writes=state['puts'];ap.evaluate("fixture.edit(['COCOA','PLD','NG'])");wait_for(lambda: state['puts']>writes)
   ap.evaluate("fixture.edit(['NG','PLD','COCOA'])");wait_for(lambda: server_order()==['NG','PLD','COCOA'])
   print('PASS a second reorder during an in-flight save is sent after it, not lost',flush=True)
   state['fail_put']=1;ap.evaluate("fixture.edit(['COCOA','NG','PLD'])");wait_for(lambda: server_order()==['COCOA','NG','PLD'])
   print('PASS rejected save retries instead of silently losing the order',flush=True)
   ap.wait_for_function("!JSON.parse(localStorage.getItem('fomo-terminal-watchlist-edit-v1')).dirty")
   state['offline']=True;ap.evaluate("fixture.edit(['NG','COCOA','PLD'])");ap.wait_for_timeout(80);ap.reload();ap.wait_for_function('!!window.fixture')
   assert ap.evaluate('fixture.snapshot().order')==['NG','COCOA','PLD']
   state['offline']=False;ap.evaluate('fixture.start()');wait_for(lambda: server_order()==['NG','COCOA','PLD'])
   wp.evaluate('fixture.refresh()');assert wp.evaluate('fixture.snapshot().order')==['NG','COCOA','PLD']
   print('PASS offline reorder survives reload, reconnect and refresh on another browser',flush=True)
   assert not errors,errors
   browser.close()
 finally: server.shutdown()
