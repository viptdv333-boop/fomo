"""Check DM optimistic display with delayed/rejected mocked requests; never sends real messages."""
import asyncio,json,os
from playwright.async_api import async_playwright,expect
BASE=os.environ.get('CHECK_URL','http://127.0.0.1:8330')
async def main():
 async with async_playwright() as p:
  options={'headless':True}
  if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'):options['executable_path']=os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
  browser=await p.chromium.launch(**options)
  for mobile in [True,False]:
   ctx=await browser.new_context(viewport={'width':390 if mobile else 1280,'height':844},is_mobile=mobile,has_touch=mobile)
   await ctx.add_init_script("localStorage.setItem('fomo-cookie-consent','1')")
   saved=[];gate=asyncio.Event();started=asyncio.Event();mode={'reject':False}
   async def api(route):
    req=route.request;url=req.url
    if '/api/auth/session' in url: data={'user':{'id':'fixture-me','name':'Tester','role':'OWNER','status':'APPROVED'},'expires':'2099-01-01T00:00:00Z'}
    elif '/api/messages/conversations/fixture-conv/messages' in url:
     if req.method=='POST':
      payload=req.post_data_json;started.set();await gate.wait()
      if mode['reject']:
       await route.fulfill(status=403,json={'error':'Fixture rejection'});return
      msg=dict(id='fixture-message',text=payload['text'],createdAt='2026-11-30T07:00:00Z',senderId='fixture-me',sender={'id':'fixture-me','displayName':'Tester','avatarUrl':None},fileUrl=None,fileName=None,fileType=None,replyToId=None,replyTo=None,isPinned=False,isDeleted=False,editedAt=None,reactions=None)
      saved.append(msg);await route.fulfill(status=201,json=msg);return
     data={'messages':list(saved),'lastReadAt':None}
    elif '/api/messages/conversations' in url:data=[{'id':'fixture-conv','updatedAt':'2026-11-30T07:00:00Z','otherUser':{'id':'fixture-other','displayName':'Fixture contact','avatarUrl':None},'unread':False,'lastMessage':None}]
    elif '/api/chat/rooms' in url:data={'categories':[],'privateRooms':[],'generalRoomId':'fixture-room'}
    elif '/api/contacts' in url or '/api/users/online' in url:data=[]
    elif '/api/notifications' in url:data={'notifications':[],'unreadCount':0,'hasMore':False}
    else:
     await route.fulfill(status=401,json={});return
    await route.fulfill(status=200,json=data)
   await ctx.route('**/api/**',api)
   page=await ctx.new_page();errors=[];page.on('pageerror',lambda e:(errors.append(str(e)),print('PAGE_ERROR',str(e),flush=True)))
   await page.goto(BASE+'/messages?conversation=fixture-conv&appui='+('1' if mobile else '0'),wait_until='domcontentloaded')
   if await page.get_by_role('button',name='Понятно',exact=True).count():await page.get_by_role('button',name='Понятно',exact=True).click()
   editor=page.locator('[contenteditable="true"][role="textbox"]').last;await editor.wait_for(timeout=60000)
   await editor.fill('Instant optimistic DM fixture')
   await page.wait_for_timeout(100)
   assert not errors,errors
   await page.get_by_role('button',name='Отправить',exact=True).click()
   await asyncio.wait_for(started.wait(),5)
   await expect(page.get_by_text('Instant optimistic DM fixture',exact=True)).to_be_visible(timeout=700)
   await expect(editor).to_have_text('')
   await asyncio.sleep(.8)
   await expect(page.get_by_text('Instant optimistic DM fixture',exact=True)).to_have_count(1)
   gate.set()
   await expect(page.locator('[data-pending="queued"]')).to_have_count(0,timeout=10000)
   await expect(page.get_by_text('Instant optimistic DM fixture',exact=True)).to_have_count(1)
   gate.clear();started.clear();mode['reject']=True
   await editor.fill('Rejected DM fixture');await expect(page.get_by_role('button',name='Отправить',exact=True)).to_be_enabled();await page.get_by_role('button',name='Отправить',exact=True).click()
   await asyncio.wait_for(started.wait(),5)
   await expect(page.get_by_text('Rejected DM fixture',exact=True)).to_be_visible(timeout=700)
   gate.set();await expect(editor).to_have_text('Rejected DM fixture',timeout=10000)
   assert len(saved)==1,saved
   assert not errors,errors
   print('PASS',('mobile app' if mobile else 'desktop web'),'instant pending bubble, delayed confirmation without duplicate, rejection restores draft',flush=True)
   await ctx.close()
  await browser.close()
asyncio.run(main())
