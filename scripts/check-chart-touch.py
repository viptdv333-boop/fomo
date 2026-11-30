"""Exercise the real chart engine with Chromium touch events, without market APIs."""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
import json, os, subprocess, tempfile
from playwright.sync_api import sync_playwright

repo = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory(prefix='fomo-chart-touch-') as work:
 root=Path(work)
 source='''import { ChartEngine } from ENGINE;
 const engine = new ChartEngine(document.getElementById('chart')!);
 engine.setData(Array.from({length:500},(_,i)=>({t:1700000000000+i*900000,o:100+Math.sin(i/8),h:102+Math.sin(i/8),l:98+Math.sin(i/8),c:100+Math.cos(i/8),v:1000+i})));
 const e=engine as any;
 (window as any).fixture={engine,snapshot:()=>({r:e.r,spacing:e.barSpacing,crosshair:e.touchCrosshair,hover:e.hover?{x:e.hover.x,y:e.hover.y}:null}),menus:0};
 engine.onPriceAxisMenu=()=>{(window as any).fixture.menus++};
 '''.replace('ENGINE',json.dumps((repo/'src/lib/chart/engine.ts').as_posix()))
 (root/'fixture.ts').write_text(source,encoding='utf-8')
 subprocess.run(['node','-e',"require('esbuild').buildSync({entryPoints:[process.argv[1]],outfile:process.argv[2],bundle:true,tsconfig:'tsconfig.json'})",str(root/'fixture.ts'),str(root/'fixture.js')],cwd=repo,check=True)
 (root/'index.html').write_text('<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><div id="chart" style="width:390px;height:700px"></div><script src="fixture.js"></script>',encoding='utf-8')
 class QuietHandler(SimpleHTTPRequestHandler):
  def log_message(self,*args):pass
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=str(root)))
 Thread(target=server.serve_forever,daemon=True).start()
 try:
  with sync_playwright() as p:
   options={'headless':True}
   if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'):options['executable_path']=os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
   b=p.chromium.launch(**options);ctx=b.new_context(viewport={'width':390,'height':750},is_mobile=True,has_touch=True)
   page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(f'http://127.0.0.1:{server.server_port}');page.wait_for_function('!!window.fixture');page.wait_for_timeout(150)
   cdp=ctx.new_cdp_session(page)
   def touch(kind,points):cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'x':x,'y':y,'id':i} for i,(x,y) in enumerate(points)]})
   def snap():return page.evaluate('window.fixture.snapshot()')
   before=snap()
   touch('touchStart',[(170,220)]);page.wait_for_timeout(110)
   touch('touchMove',[(176,223)]);page.wait_for_timeout(430)
   active=snap();print('HOLD_WITH_DRIFT',before,active,flush=True)
   assert active['crosshair'] and active['hover'],'Small finger jitter cancelled inspection'
   assert abs(active['r']-before['r'])<1e-6,'Inspection moved the chart'
   touch('touchMove',[(230,280)]);page.wait_for_timeout(50)
   moved=snap();assert moved['crosshair'] and moved['hover']['x']>active['hover']['x']+30
   assert abs(moved['r']-before['r'])<1e-6,'Dragging the crosshair panned the chart'
   touch('touchEnd',[]);assert not snap()['crosshair']
   print('PASS touch hold/drift: crosshair follows finger, chart stays fixed',flush=True)
   before=snap();touch('touchStart',[(230,220)]);touch('touchMove',[(150,220)]);page.wait_for_timeout(50)
   panned=snap();assert abs(panned['r']-before['r'])>1 and panned['hover'] is None and not panned['crosshair'],panned
   touch('touchEnd',[]);page.wait_for_timeout(250)
   print('PASS pan: moves chart without a misleading inspection crosshair',flush=True)
   touch('touchStart',[(170,220)]);page.wait_for_timeout(430);assert snap()['crosshair']
   touch('touchStart',[(170,220),(270,220)]);page.wait_for_timeout(30)
   assert not snap()['crosshair'] and snap()['hover'] is None,snap()
   spacing=snap()['spacing'];touch('touchMove',[(140,220),(300,220)]);page.wait_for_timeout(30)
   assert abs(snap()['spacing']-spacing)>0.1
   touch('touchEnd',[])
   print('PASS pinch: exits inspection and zooms with two fingers',flush=True)
   box=page.locator('canvas').last.bounding_box();x=box['width']-5
   touch('touchStart',[(x,220)]);page.wait_for_timeout(450)
   assert page.evaluate('window.fixture.menus')==1
   touch('touchEnd',[])
   print('PASS price-axis hold: opens the axis menu',flush=True)
   page.mouse.move(180,220);page.wait_for_timeout(50);assert snap()['hover']
   assert not errors,errors
   print('PASS desktop hover preserved; no browser errors',flush=True)
   b.close()
 finally:server.shutdown()
