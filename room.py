# Комната на шестерых: шесть игроков в браузере, приглашение друга, отсчёт и раздача.
import os, subprocess, time, shutil, tempfile
from playwright.sync_api import sync_playwright
root = os.path.join(os.path.dirname(__file__), '..')
data = tempfile.mkdtemp()
srv = subprocess.Popen(['node', 'server/index.js'], cwd=root, env={**os.environ, 'PORT': '3113', 'DATA_DIR': data})
shots = os.environ.get('SHOTS', tempfile.mkdtemp())
time.sleep(1); errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        def player(name):
            pg = b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2).new_page()
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and errors.append(m.text))
            pg.goto('http://localhost:3113'); pg.wait_for_selector('#splash', state='detached')
            pg.fill('input[name=name]', name); pg.fill('input[name=password]', 'secret1')
            pg.click('button[value=register]'); pg.wait_for_selector('.menu')
            return pg
        names = ['groom', 'Andre', 'Данил', 'Вася', 'Света', 'Олег']
        ps = [player(n) for n in names]
        host = ps[0]
        host.click('nav [data-go=create]'); host.click('[data-set=players][data-v="6"]'); host.click('[data-set=private]')
        host.fill('#roompass', '1234'); host.click('[data-do=create]'); host.wait_for_selector('.invite')
        assert host.locator('.wait').count() == 5
        host.click('.invite'); host.fill('#modal input[name=name]', 'Andre'); host.press('#modal input[name=name]', 'Enter')
        host.wait_for_selector('#modal [data-do=invite]:not([disabled])'); time.sleep(.5)
        host.screenshot(path=f'{shots}/friends.png')
        host.click('#modal [data-do=invite]'); host.click('#modal [data-do=close]')
        ps[1].click('[data-do=accept]'); ps[1].wait_for_selector('#felt')     # по приглашению пароль не нужен
        time.sleep(1); host.screenshot(path=f'{shots}/waiting.png')
        assert host.locator('.wait').count() == 4
        for pg in ps[2:]:
            pg.click('nav [data-go=private]'); pg.click('.room'); pg.fill('#modal input', '1234'); pg.press('#modal input', 'Enter'); pg.wait_for_selector('#felt')
        host.wait_for_selector('text=Стол собран')
        for pg in ps[:3]: pg.click('[data-do=ready]')
        time.sleep(.8); host.screenshot(path=f'{shots}/ready.png')
        for pg in ps[3:]: pg.click('[data-do=ready]')
        host.wait_for_selector('text=Начинаем через'); print('countdown ok')
        for pg in ps: pg.wait_for_selector('[data-hand]', timeout=8000)
        assert all(pg.locator('[data-hand]').count() == 6 for pg in ps)
        time.sleep(1); host.screenshot(path=f'{shots}/game.png'); print('six players dealt')
        assert host.locator('.invite').count() == 0
finally:
    srv.terminate(); srv.wait(); shutil.rmtree(data)
    print('errors:', errors)
