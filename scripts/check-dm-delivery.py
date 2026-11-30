"""DM races in the actual app UI. Every API response is mocked; no real messages."""
import asyncio, os, re, json
from playwright.async_api import async_playwright, expect

BASE = os.environ.get('CHECK_URL', 'http://127.0.0.1:8332')

def msg(text, identity, client_id=None):
    return dict(id=identity, clientId=client_id, text=text, createdAt='2026-11-30T14:30:00Z',
                senderId='fixture-me', sender={'id':'fixture-me','displayName':'Tester','avatarUrl':None},
                fileUrl=None,fileName=None,fileType=None,replyToId=None,replyTo=None,
                isPinned=False,isDeleted=False,editedAt=None,reactions=None)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for mode in ['desktop-shell','mobile','desktop-web']:
            if os.environ.get('CHECK_DM_MODE') and mode != os.environ['CHECK_DM_MODE']: continue
            mobile = mode == 'mobile'
            ctx = await browser.new_context(viewport={'width':390 if mobile else 1440,'height':900},
                                            is_mobile=mobile,has_touch=mobile,service_workers='block')
            await ctx.add_init_script("localStorage.setItem('fomo-cookie-consent','1')")
            gates, started, saved = {}, {}, []
            packets=asyncio.Queue(); socket_ready=asyncio.Event(); history_gate=asyncio.Event(); history_gate.set()
            state = {'fresh':False, 'reject':False, 'duplicate':False, 'gets':0}
            async def api(route):
                request=route.request; url=request.url
                if '/api/socketio' in url:
                    if 'sid=' not in url:
                        data='0'+json.dumps({'sid':'fixture-engine','upgrades':[],'pingInterval':25000,'pingTimeout':20000,'maxPayload':1000000})
                    elif request.method=='POST':
                        if (request.post_data or '').startswith('40'):
                            await packets.put('40'+json.dumps({'sid':'fixture-socket'}));socket_ready.set()
                        data='ok'
                    else:
                        try: data=await asyncio.wait_for(packets.get(),10)
                        except asyncio.TimeoutError:data='2'
                    try: await route.fulfill(status=200,content_type='text/plain',body=data)
                    except Exception:pass # the fixture context may close a long poll
                    return
                if '/api/auth/session' in url:
                    data={'user':{'id':'fixture-me','name':'Tester','role':'OWNER','status':'APPROVED'},'expires':'2099-01-01T00:00:00Z'}
                elif '/api/messages/conversations/fixture-conv/messages' in url:
                    if request.method == 'POST':
                        body=request.post_data_json; text=body['text']
                        saved.append(msg(text,'server-'+text,body.get('clientId')))
                        started.setdefault(text,asyncio.Event()).set()
                        await gates.setdefault(text,asyncio.Event()).wait()
                        if state['reject']:
                            await route.fulfill(status=403,json={'error':'Fixture rejection'});return
                        response={'duplicate':True,'id':'server-'+text} if state['duplicate'] else saved[-1]
                        # Responses must belong to their own request even when two are pending.
                        if not state['duplicate']: response=next(m for m in saved if m['text']==text)
                        await route.fulfill(status=201,json=response);return
                    state['gets']+=1
                    await history_gate.wait()
                    data={'messages':list(saved) if state['fresh'] else [],'lastReadAt':None}
                elif '/api/messages/conversations' in url:
                    incoming=state.get('incoming')
                    data=[{'id':'fixture-conv','updatedAt':'2026-11-30T14:30:00Z','otherUser':{'id':'fixture-other','displayName':'Fixture contact','avatarUrl':None},'unread':bool(incoming),'unreadCount':1 if incoming else 0,'lastMessage':incoming}]
                elif '/api/chat/rooms' in url: data={'categories':[],'privateRooms':[],'generalRoomId':'fixture-room'}
                elif '/api/contacts' in url or '/api/users/online' in url: data=[]
                elif '/api/notifications' in url: data={'notifications':[],'unreadCount':0,'hasMore':False}
                else:
                    await route.fulfill(status=401,json={});return
                await route.fulfill(status=200,json=data)
            await ctx.route('**/api/**',api)
            page=await ctx.new_page();errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            path='/chat?seg=dms&dm=fixture-conv&appui=1&appdesktop=1' if mode=='desktop-shell' else '/messages?conversation=fixture-conv&appui='+('1' if mobile else '0')
            await page.goto(BASE+path,wait_until='domcontentloaded')
            editor=page.locator('[contenteditable="true"][role="textbox"]').last
            await editor.wait_for(timeout=60000)
            def bubble(text):
                return page.locator('.ac-text, p.whitespace-pre-wrap').filter(has_text=re.compile('^'+re.escape(text)+'$'))
            await asyncio.wait_for(socket_ready.wait(),8)
            history_gate.clear()
            incoming=dict(msg('Instant incoming fixture','incoming-message'),conversationId='fixture-conv',senderId='fixture-other',sender={'id':'fixture-other','displayName':'Fixture contact','avatarUrl':None})
            state['incoming']=incoming
            await packets.put('42'+json.dumps(['new_dm',incoming]))
            # The history HTTP request is held indefinitely. The real Socket.IO
            # client must paint the packet immediately, along with the sidebar.
            await expect(bubble(incoming['text'])).to_be_visible(timeout=700)
            if mode=='desktop-shell':
                await expect(page.locator('.ac-split-list .ac-rlast').filter(has_text=incoming['text'])).to_be_visible()
                await expect(page.locator('.ac-split-list .ac-badge')).to_be_visible()
            foreign=dict(incoming,id='foreign-message',conversationId='different-conversation',text='Foreign dialog must stay hidden')
            await packets.put('42'+json.dumps(['new_dm',foreign]))
            await page.wait_for_timeout(100)
            await expect(bubble(foreign['text'])).to_have_count(0)
            history_gate.set()
            await page.wait_for_timeout(200)
            await expect(bubble(incoming['text'])).to_have_count(1)
            print('PASS',mode,'incoming bubble arrives with sidebar notification while history is blocked; other conversations excluded',flush=True)
            async def send(text):
                await editor.fill(text)
                await editor.press('Enter')
                try:
                    await expect(bubble(text)).to_be_visible(timeout=700)
                except AssertionError:
                    print('SEND_DIAGNOSTIC',mode,text,'editor=',await editor.text_content(),'posted=',[m['text'] for m in saved],flush=True)
                    raise
                await expect(editor).to_have_text('')
                await asyncio.wait_for(started.setdefault(text,asyncio.Event()).wait(),3)
            await send('Pending A')
            await send('Pending B')
            for i in range(8): await send('Rapid message '+str(i))
            print('PASS',mode,'two instant bubbles before either POST acknowledges',flush=True)
            for gate in gates.values(): gate.set()
            await expect(page.locator('[data-pending="queued"]')).to_have_count(0,timeout=10000)
            await page.wait_for_timeout(700)
            for text in ['Pending A','Pending B']:
                await expect(bubble(text)).to_have_count(1)
            print('PASS',mode,'stale history after POST cannot erase accepted bubbles',flush=True)
            state['duplicate']=True
            await send('Duplicate acknowledgement');gates['Duplicate acknowledgement'].set()
            await expect(page.locator('[data-pending="queued"]')).to_have_count(0,timeout=10000)
            await page.wait_for_timeout(400)
            await expect(bubble('Duplicate acknowledgement')).to_have_count(1)
            state['duplicate']=False;state['fresh']=True
            await send('Server before acknowledgement')
            gets=state['gets']
            deadline=asyncio.get_running_loop().time()+12
            while state['gets']==gets and asyncio.get_running_loop().time()<deadline:
                await page.wait_for_timeout(100)
            assert state['gets']>gets,'history poll did not run'
            await page.wait_for_timeout(300)
            await expect(bubble('Server before acknowledgement')).to_have_count(1)
            gates['Server before acknowledgement'].set()
            await expect(page.locator('[data-pending="queued"]')).to_have_count(0,timeout=10000)
            state['fresh']=False;state['reject']=True
            await send('Rejected draft')
            await editor.fill('New draft must survive')
            gates['Rejected draft'].set()
            await expect(bubble('Rejected draft')).to_have_count(0)
            await expect(editor).to_have_text('New draft must survive')
            assert not errors,errors
            print('PASS',mode,'duplicate acknowledgement, server-first deduplication, rejection preserves newer draft; no browser errors',flush=True)
            await ctx.close()
        await browser.close()

asyncio.run(main())
