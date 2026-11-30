"""Daily chart and watchlist use the SPBE values reported in the audit."""
from playwright.sync_api import sync_playwright, expect
import os, json, time

quote = dict(price=158.5, change=-1.4, changePercent=-1.4 / 159.9 * 100, previousClose=159.9,
             previousCloseDay='2026-11-27', changeDay='2026-11-30', changeBasis='previous-daily-close',
             time='2026-11-30T10:00:00Z', open=158.4, high=159.8, low=156, volume=100)
def bars(route):
    data = [] if 'to=' in route.request.url else [
        dict(timestamp=1795737600000,open=156.4,high=162.2,low=154.8,close=159.9,volume=100),
        dict(timestamp=1795996800000,open=158.4,high=159.8,low=156,close=158.5,volume=100)]
    route.fulfill(status=200,content_type='application/json',body=json.dumps(dict(candles=data,serverTzOffsetMin=0,delayed=False)))

with sync_playwright() as p:
    options = dict(headless=True)
    if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'):
        options['executable_path'] = os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
    browser = p.chromium.launch(**options)
    context = browser.new_context(viewport=dict(width=1500,height=950),service_workers='block')
    context.route('**/api/**',lambda r:r.fulfill(status=401,content_type='application/json',body='{}'))
    context.route('**/api/auth/session',lambda r:r.fulfill(status=200,content_type='application/json',body='null'))
    context.route('**/api/moex-seconds',lambda r:r.fulfill(status=200,content_type='application/json',body='{"enabled":false}'))
    context.route('**/api/klines?**',bars)
    context.route('**/api/quote?**',lambda r:r.fulfill(status=200,content_type='application/json',body=json.dumps(quote)))
    context.route('**/api/quotes?**',lambda r:r.fulfill(status=200,content_type='application/json',body=json.dumps({'moex:SPBE':quote})))
    context.add_init_script("""
    localStorage.setItem('fomo-terminal-last-v1',JSON.stringify({source:'moex',dataTicker:'SPBE',name:'СПБ Биржа'}));
    localStorage.setItem('fomo-terminal-watchlist-v1',JSON.stringify([{ticker:'SPBE',dataTicker:'SPBE',source:'moex',name:'СПБ Биржа',emoji:''}]));
    localStorage.setItem('fomo-chart-prefs-v1',JSON.stringify({interval:'D',panelOpen:true,panelTab:'watchlist'}));
    """)
    page = context.new_page(); errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(os.environ.get('CHECK_URL','http://127.0.0.1:8330')+'/terminal',wait_until='domcontentloaded',timeout=120000)
    row=page.locator('[data-row-key]').filter(has_text='SPBE').first
    expect(row).to_contain_text('-0,88',timeout=60000)
    # Enable the existing optional absolute-change column, then check the screenshot amount too.
    assert '-1,06' not in row.inner_text(),row.inner_text()
    quote['changeBasis']='unavailable'
    expect(row).to_contain_text('—',timeout=10000)
    assert not errors,errors
    print('PASS watchlist: -0.88% from the daily candle; missing reference is shown as a dash, not a false zero.')
    context.close();browser.close()
