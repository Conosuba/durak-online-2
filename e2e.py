# Две вкладки — два игрока: регистрация, комната, полная партия кликами, переподключение.
import os, subprocess, time, random, shutil, tempfile
from playwright.sync_api import sync_playwright

root = os.path.join(os.path.dirname(__file__), '..')
data = tempfile.mkdtemp()
srv = subprocess.Popen(['node', 'server/index.js'], cwd=root, env={**os.environ, 'PORT': '3111', 'DATA_DIR': data, 'BOT_DELAY': '150'})
shots = os.environ.get('SHOTS', tempfile.mkdtemp())
time.sleep(1)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        def player(name):
            pg = b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, has_touch=False).new_page()
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            pg.on('dialog', lambda d: d.accept())
            pg.goto('http://localhost:3111')
            pg.fill('input[name=name]', name); pg.fill('input[name=password]', 'secret1')
            pg.click('button[value=register]'); pg.wait_for_selector('.menu')
            return pg
        g = b.new_page(viewport={'width': 390, 'height': 800}, device_scale_factor=2); g.goto('http://localhost:3111'); g.wait_for_selector('#splash', state='detached'); g.wait_for_selector('.game-logo.auth'); g.screenshot(path=f'{shots}/0-login.png'); g.close()
        a, c = player('groom'), player('Данил')
        a.screenshot(path=f'{shots}/1-menu.png')
        a.click('nav [data-go=create]'); a.click('[data-set=players][data-v="2"]'); a.click('[data-set=deck][data-v="24"]')
        a.screenshot(path=f'{shots}/2-create.png')
        a.click('[data-do=create]'); a.wait_for_selector('#felt')
        c.click('nav [data-go=open]'); c.wait_for_selector('.room')
        c.screenshot(path=f'{shots}/3-rooms.png')
        c.click('.room'); c.wait_for_selector('[data-do=ready]:not([disabled])')
        a.click('[data-do=ready]'); c.click('[data-do=ready]')
        a.wait_for_selector('[data-hand]'); c.wait_for_selector('[data-hand]')
        time.sleep(.6)
        shot = reloaded = False
        for step in range(500):
            if a.locator('#modal .box').count(): break
            moved = False
            for pg in random.sample([a, c], 2):
                for sel in ['[data-target].target', '[data-do=play]', '.c.can[data-hand]', '[data-do=pass]', '[data-do=take]']:
                    loc = pg.locator(sel)
                    # изредка берём или пасуем, чтобы проверить все ветки
                    if sel == '.c.can[data-hand]' and random.random() < .15 and pg.locator('[data-do=take],[data-do=pass]').count(): continue
                    if not loc.count(): continue
                    # у веера карт виден только левый край, кликаем туда
                    try: loc.last.click(position={'x': 10, 'y': 14}, timeout=1000, force=sel.startswith('.c'))
                    except Exception: continue
                    moved = True; break
                if moved: break
            time.sleep(.12)
            if not shot and a.locator('[data-target]').count() >= 2:
                time.sleep(.5); a.screenshot(path=f'{shots}/4-table.png'); shot = True
            if not reloaded and step == 8:
                a.reload(); a.wait_for_selector('[data-hand]'); reloaded = True; print('reconnect ok')
        a.wait_for_selector('#modal .box', timeout=3000)
        print('finished after', step, 'steps:', a.inner_text('#modal h2'), '/', c.inner_text('#modal h2'))
        a.screenshot(path=f'{shots}/5-result.png')
        a.click('[data-do=close]'); a.click('[data-do=leave]'); c.click('[data-do=close]'); c.click('[data-do=leave]')
        a.wait_for_selector('.menu'); print('balances', a.inner_text('.money'), '|', c.inner_text('.money'))
        # стол с ботами на 6 игроков на широком экране
        a.set_viewport_size({'width': 640, 'height': 900})
        a.click('nav [data-go=create]'); a.click('[data-set=deck][data-v="52"]'); a.click('[data-set=players][data-v="6"]'); a.click('[data-go=menu]')
        a.click('[data-do=train]'); a.wait_for_selector('[data-do=ready]'); a.click('[data-do=ready]'); a.wait_for_selector('[data-hand]'); time.sleep(2)
        a.screenshot(path=f'{shots}/6-six.png')
finally:
    srv.terminate(); srv.wait(); shutil.rmtree(data)
    print('errors:', errors)
