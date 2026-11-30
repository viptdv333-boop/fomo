"""Real desktop/app DM scroll regression using mocked APIs; sends no real messages."""
import asyncio, os
from playwright.async_api import async_playwright, expect

BASE = os.environ.get('CHECK_URL', 'http://127.0.0.1:8330')

def message(i, mine=False, image=False):
    return dict(id=f'm{i}', text=f'Fixture message {i}', createdAt=f'2026-11-30T07:{i % 60:02d}:00Z',
                senderId='fixture-me' if mine else 'fixture-other',
                sender={'id':'fixture-me' if mine else 'fixture-other','displayName':'Fixture contact','avatarUrl':None},
                fileUrl='/fixture-late.svg' if image else None, fileName='late image' if image else None,
                fileType='image' if image else None, replyToId=None, replyTo=None,
                isPinned=False, isDeleted=False, editedAt=None, reactions=None)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        for mobile in [False, True]:
            ctx = await browser.new_context(viewport={'width':390 if mobile else 1280,'height':844},
                                            is_mobile=mobile, has_touch=mobile, service_workers='block')
            await ctx.add_init_script("localStorage.setItem('fomo-cookie-consent','1')")
            saved = [message(i, image=i == 49) for i in range(50)]
            image_gate = asyncio.Event()
            async def api(route):
                url = route.request.url
                if '/api/auth/session' in url:
                    data = {'user':{'id':'fixture-me','name':'Tester','role':'OWNER','status':'APPROVED'},'expires':'2099-01-01T00:00:00Z'}
                elif '/api/messages/conversations/fixture-conv/messages' in url:
                    data = {'messages':list(saved),'lastReadAt':'2026-11-30T07:20:00Z'}
                elif '/api/messages/conversations' in url:
                    data = [{'id':'fixture-conv','updatedAt':'2026-11-30T07:50:00Z','otherUser':{'id':'fixture-other','displayName':'Fixture contact','avatarUrl':None},'unread':True,'lastMessage':None}]
                elif '/api/chat/rooms' in url: data = {'categories':[],'privateRooms':[],'generalRoomId':'fixture-room'}
                elif '/api/contacts' in url or '/api/users/online' in url: data = []
                elif '/api/notifications' in url: data = {'notifications':[],'unreadCount':0,'hasMore':False}
                else:
                    await route.fulfill(status=401,json={}); return
                await route.fulfill(status=200,json=data)
            async def image(route):
                await image_gate.wait()
                await route.fulfill(content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><rect width="240" height="240" fill="green"/></svg>')
            await ctx.route('**/api/**',api)
            await ctx.route('**/fixture-late.svg',image)
            page = await ctx.new_page()
            errors = []
            page.on('pageerror',lambda e:errors.append(str(e)))
            await page.goto(BASE+'/messages?conversation=fixture-conv&appui='+('1' if mobile else '0'),wait_until='domcontentloaded')
            last = page.get_by_text('Fixture message 49',exact=True)
            await expect(last).to_be_visible(timeout=60000)
            box = page.locator('.ac-msgs') if mobile else last.locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]')
            async def bottom():
                await page.wait_for_function('(el) => el.scrollHeight-el.clientHeight-el.scrollTop < 2', arg=await box.element_handle())
            await bottom()
            image_gate.set()
            await page.wait_for_function("Array.from(document.images).some(i=>i.src.endsWith('fixture-late.svg') && i.complete && i.naturalWidth>0)")
            await page.wait_for_timeout(200)
            await bottom()
            await page.set_viewport_size({'width':390 if mobile else 1280,'height':650})
            await page.wait_for_timeout(200)
            await bottom()
            await box.evaluate('(el)=>el.scrollTop-=500')
            await page.wait_for_timeout(200)
            before = await box.evaluate('(el)=>el.scrollTop')
            saved.append(message(50))
            await expect(page.get_by_text('Fixture message 50',exact=True)).to_have_count(1,timeout=15000)
            await page.wait_for_timeout(200)
            after = await box.evaluate('(el)=>el.scrollTop')
            assert abs(after-before)<2,(before,after)
            await box.evaluate('(el)=>el.scrollTop=el.scrollHeight')
            await page.wait_for_timeout(200)
            saved.append(message(51))
            await expect(page.get_by_text('Fixture message 51',exact=True)).to_have_count(1,timeout=15000)
            await bottom()
            assert not errors,errors
            print('PASS', 'mobile app' if mobile else 'desktop web', 'opens at latest despite unread marker; late image; viewport resize; history reading preserved; follows incoming message',flush=True)
            await ctx.close()
        await browser.close()

asyncio.run(main())
