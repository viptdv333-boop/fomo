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
 import { DrawingsController } from DRAWINGS;
 const engine = new ChartEngine(document.getElementById('chart')!);
 engine.setData(Array.from({length:500},(_,i)=>({t:1700000000000+i*900000,o:100+Math.sin(i/8),h:102+Math.sin(i/8),l:98+Math.sin(i/8),c:100+Math.cos(i/8),v:1000+i})));
 const drawings = new DrawingsController(); drawings.attach(engine);
 const e=engine as any;
 (window as any).fixture={engine,drawings,snapshot:()=>({r:e.r,spacing:e.barSpacing,crosshair:e.touchCrosshair,hover:e.hover?{x:e.hover.x,y:e.hover.y}:null}),menus:0};
 engine.onPriceAxisMenu=()=>{(window as any).fixture.menus++};
 '''.replace('ENGINE',json.dumps((repo/'src/lib/chart/engine.ts').as_posix())).replace('DRAWINGS',json.dumps((repo/'src/lib/chart/drawings/controller.ts').as_posix()))
 (root/'fixture.ts').write_text(source,encoding='utf-8')
 subprocess.run(['node','-e',"require('esbuild').buildSync({entryPoints:[process.argv[1]],outfile:process.argv[2],bundle:true,tsconfig:'tsconfig.json'})",str(root/'fixture.ts'),str(root/'fixture.js')],cwd=repo,check=True)
 (root/'index.html').write_text('<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><div id="chart" style="width:900px;height:700px"></div><script src="fixture.js"></script>',encoding='utf-8')
 class QuietHandler(SimpleHTTPRequestHandler):
  def log_message(self,*args):pass
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(QuietHandler,directory=str(root)))
 Thread(target=server.serve_forever,daemon=True).start()
 try:
  with sync_playwright() as p:
   options={'headless':True}
   if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'):options['executable_path']=os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
   b=p.chromium.launch(**options);ctx=b.new_context(viewport={'width':1000,'height':750})
   page=ctx.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(f'http://127.0.0.1:{server.server_port}');page.wait_for_function('!!window.fixture');page.wait_for_timeout(150)
   def snap():return page.evaluate('window.fixture.snapshot()')
   def state():return page.evaluate("({tool:fixture.drawings.getTool(),json:fixture.drawings.serialize(),pending:JSON.stringify(fixture.drawings.pending)})")
   for tool in ['trend','fib_channel','triangle','hline']:
    page.evaluate('(tool)=>fixture.drawings.setTool(tool)',tool)
    initial=state(); before=snap()
    page.mouse.move(200,240);page.keyboard.down('Space');page.mouse.down();page.mouse.move(350,240,steps=10);page.mouse.up();page.keyboard.up('Space');page.wait_for_timeout(160)
    after=state();assert after==initial,(tool,initial,after)
    assert abs(snap()['r']-before['r'])>2
    before=snap();page.mouse.move(350,240);page.mouse.down(button='middle');page.mouse.move(200,240,steps=10);page.mouse.up(button='middle');page.wait_for_timeout(160)
    assert state()==initial and abs(snap()['r']-before['r'])>2
    print('PASS',tool,'Space/left drag and middle drag pan without placing anchors or resetting tool',flush=True)
   # Pause a three-anchor drawing after its first point. Panning must preserve the fixed anchor.
   page.evaluate("fixture.drawings.setTool('triangle')")
   page.mouse.click(180,200);before=state()
   assert before['pending']!='null'
   page.keyboard.down('Space');page.mouse.down();page.mouse.move(300,200,steps=10);page.mouse.up();page.keyboard.up('Space')
   after=state();assert after==before,(before,after)
   page.mouse.click(400,280);page.mouse.click(550,160)
   assert page.evaluate("JSON.parse(fixture.drawings.serialize()).drawings.some(d=>d.tool==='triangle'&&d.points.length===3)")
   print('PASS interrupted triangle: fixed anchor survives pan, drawing resumes and completes',flush=True)
   # Toolbar focus must not swallow Space after choosing a drawing tool.
   page.evaluate("document.body.insertAdjacentHTML('beforeend','<button id=tool>Tool</button>');document.getElementById('tool').focus();fixture.drawings.setTool('trend')")
   page.mouse.move(230,240);before=state();pos=snap()
   page.keyboard.down('Space');page.mouse.down();page.mouse.move(380,240,steps=8);page.mouse.up();page.keyboard.up('Space')
   assert state()==before and abs(snap()['r']-pos['r'])>2,(before,state(),pos,snap(),page.evaluate('({panKey:fixture.engine.panKey,hover:fixture.engine.over.matches(":hover"),active:document.activeElement.outerHTML})'))
   print('PASS Space pans after a drawing-toolbar button retained keyboard focus',flush=True)
   # Space in text input remains a space, never a chart shortcut.
   page.evaluate("document.body.insertAdjacentHTML('beforeend','<input id=entry>');document.getElementById('entry').focus()")
   page.keyboard.press('Space');assert page.locator('#entry').input_value()==' '
   assert not page.evaluate('fixture.engine.panKey')
   assert not errors,errors
   print('PASS input typing preserved; no browser errors',flush=True)
   b.close()
 finally:server.shutdown()
