"""Seconds chart regression: archive loads without waiting for a live snapshot; scroll loads older pages."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse, parse_qs
import json, math, os, time

base = os.environ.get('CHECK_URL', 'http://127.0.0.1:8330')
end = int(time.time() * 1000 + 10800000) // 5000 * 5000 - 5000
requests = []
def history(route):
    query = parse_qs(urlparse(route.request.url).query)
    to = int(query.get('to', [end])[0]) // 5000 * 5000
    count = int(query.get('limit', ['600'])[0])
    requests.append(to)
    bars = []
    for i in range(count):
        t = to - (count - i - 1) * 5000
        price = 900 + math.sin(t / 100000) * 3
        bars.append(dict(timestamp=t, open=price, high=price + .4, low=price - .4, close=price + .2, volume=10))
    route.fulfill(status=200, content_type='application/json', body=json.dumps(dict(candles=bars, history=dict(state='ready', exhausted=False))))

with sync_playwright() as p:
    options = dict(headless=True)
    if os.environ.get('PLAYWRIGHT_CHROMIUM_EXECUTABLE'):
        options['executable_path'] = os.environ['PLAYWRIGHT_CHROMIUM_EXECUTABLE']
    browser = p.chromium.launch(**options)
    context = browser.new_context(viewport=dict(width=1500, height=950), service_workers='block')
    context.route('**/api/**', lambda r: r.fulfill(status=401, content_type='application/json', body='{}'))
    context.route('**/api/auth/session', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(dict(user=dict(id='seconds-fixture', role='ADMIN', status='APPROVED', name='History test'), expires='2099-01-01'))))
    context.route('**/api/moex-seconds', lambda r: r.fulfill(status=200, content_type='application/json', body='{"enabled":true}'))
    context.route('**/api/seconds-history?**', history)
    context.add_init_script("""
    localStorage.setItem('fomo-terminal-last-v1',JSON.stringify({source:'moex',dataTicker:'PLD1!',name:'Палладий'}));
    localStorage.setItem('fomo-chart-prefs-v1',JSON.stringify({interval:'5s',panelOpen:false}));
    """)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(base + '/terminal', wait_until='domcontentloaded', timeout=120000)
    page.locator('[data-seconds-note]').wait_for(timeout=90000)
    page.wait_for_function("!document.querySelector('[data-seconds-wait]')", timeout=60000)
    assert requests, 'Chart never requested seconds history'
    if page.get_by_role('button',name='Понятно',exact=True).count():
        page.get_by_role('button',name='Понятно',exact=True).click()
    print('PASS archive renders before any live snapshot', flush=True)
    chart = page.locator('[data-chart-window="main"] canvas').last
    if not chart.count():
        chart = page.locator('canvas').last
    box = chart.bounding_box()
    for _ in range(8):
        page.mouse.move(box['x'] + 80, box['y'] + 150)
        page.mouse.down()
        page.mouse.move(box['x'] + box['width'] - 100, box['y'] + 150, steps=14)
        page.mouse.up()
        page.wait_for_timeout(250)
        if len(requests) > 1: break
    assert len(requests) > 1 and min(requests) < max(requests), requests
    assert not errors, errors
    print('PASS scrolling requests older seconds, no browser errors', flush=True)
    output = os.environ.get('CHECK_SCREENSHOT')
    if output:
        page.screenshot(path=output)
    context.close()
    browser.close()
