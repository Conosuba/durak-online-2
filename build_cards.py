# Собирает public/cards/*.webp и значки. Нужны: Python, Pillow, Playwright (Chromium).
# Источник графики: колода «Атласные» (см. public/cards/SOURCE.txt).
import base64, io, pathlib, sys
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
out = root / 'public' / 'cards'
W, H = 6240, 3600          # лист: 13 x 5 карт по 480 x 720
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': W, 'height': H})
    pg.goto((root / 'tools' / 'atlasnye-ru.svg').as_uri())
    pg.evaluate(f"() => {{ const s = document.documentElement; s.setAttribute('width', {W}); s.setAttribute('height', {H}); }}")
    sheet = Image.open(io.BytesIO(pg.screenshot(omit_background=True))).convert('RGBA')

    def cell(col, row): return sheet.crop((col * 480, row * 720, (col + 1) * 480, (row + 1) * 720))
    rows = {'C': 0, 'D': 1, 'H': 2, 'S': 3}
    pips = {s: cell(0, r).crop((176, 296, 304, 424)) for s, r in rows.items()}   # значок масти из туза
    colors = {'C': '#222', 'S': '#222', 'D': '#e8392f', 'H': '#e8392f'}
    uri = lambda im: 'data:image/png;base64,' + base64.b64encode((lambda b_: (im.save(b_, 'PNG'), b_.getvalue())[1])(io.BytesIO())).decode()
    fonts = root / 'node_modules/@fontsource/roboto-condensed/files'
    face_css = ''.join(f"@font-face{{font-family:ix;src:url(data:font/woff2;base64,{base64.b64encode((fonts / f'roboto-condensed-{s}-300-normal.woff2').read_bytes()).decode()});unicode-range:{u}}}"
                       for s, u in [('cyrillic', 'U+0400-04FF'), ('latin', 'U+0000-00FF')])

    card = b.new_page(viewport={'width': 300, 'height': 435})
    def shot(name, body):
        card.set_content(f"<style>{face_css}body{{margin:0;width:300px;height:435px;background:#fff;position:relative;overflow:hidden}}img{{position:absolute;mix-blend-mode:multiply}}</style>{body}")
        card.evaluate('document.fonts.ready')
        Image.open(io.BytesIO(card.screenshot())).convert('RGB').save(out / f'{name}.webp', quality=86)

    # (центр по x, центр по y) крупных значков
    L, M, R = 160, 208, 256
    layout = {
        '2': [(M, 80), (M, 350)], '3': [(M, 70), (M, 217), (M, 365)],
        '4': [(L, 90), (R, 90), (L, 340), (R, 340)], '5': [(L, 90), (R, 90), (M, 217), (L, 340), (R, 340)],
        '6': [(L, 80), (R, 80), (L, 217), (R, 217), (L, 355), (R, 355)],
        '7': [(L, 70), (R, 70), (M, 143), (L, 217), (R, 217), (L, 365), (R, 365)],
        '8': [(L, 70), (R, 70), (M, 143), (L, 217), (R, 217), (M, 291), (L, 365), (R, 365)],
        '9': [(L, 55), (R, 55), (L, 163), (R, 163), (M, 217), (L, 271), (R, 271), (L, 380), (R, 380)],
        'T': [(L, 55), (R, 55), (M, 109), (L, 163), (R, 163), (L, 271), (R, 271), (M, 325), (L, 380), (R, 380)],
    }
    names = {'J': 'В', 'Q': 'Д', 'K': 'К', 'A': 'Т', 'T': '10'}
    cols = {'J': 10, 'Q': 11, 'K': 12}
    def index(r, s):
        return (f"<div style=\"position:absolute;left:6px;top:2px;width:104px;text-align:center;font:300 {112 if r == 'T' else 132}px/1 ix;letter-spacing:{'-9px' if r == 'T' else '0'};color:{colors[s]};z-index:2\">{names.get(r, r)}</div>"
                f"<img src=\"{uri(pips[s])}\" style=\"left:16px;top:136px;width:84px;z-index:2\">")
    for s, row in rows.items():
        for r in '23456789TJQKA':
            body = index(r, s)
            if r in cols:
                # верхняя половина фигуры, без маленького значка масти в углу рамки
                fig = cell(cols[r], row).crop((78, 46, 438, 356)).convert('RGB')
                ImageDraw.Draw(fig).rectangle((0, 0, 112, 124), fill='white')
                body += f"<img src=\"{uri(fig)}\" style=\"right:-34px;bottom:0;width:340px\">"
            elif r == 'A':
                body += f"<img src=\"{uri(pips[s])}\" style=\"left:105px;top:190px;width:180px\">"
            else:
                body += ''.join(f"<img src=\"{uri(pips[s])}\" style=\"left:{x - 41}px;top:{y - 41}px;width:82px;{'transform:rotate(180deg)' if y > 230 else ''}\">" for x, y in layout[r])
            shot(r + s, body)
    for name, col in [('XB', 0), ('XR', 1)]:
        Image.alpha_composite(Image.new('RGBA', (480, 720), 'white'), cell(col, 4)).resize((300, 435), Image.LANCZOS).convert('RGB').save(out / f'{name}.webp', quality=86)
    b.close()

if len(sys.argv) > 1:      # python3 tools/build_cards.py путь/к/логотипу.png
    logo = Image.open(sys.argv[1]).convert('RGBA')
    img = root / 'public' / 'assets' / 'images'
    logo.resize((840, round(840 * logo.height / logo.width)), Image.LANCZOS).save(img / 'durak-logo.webp', quality=92)
    for n in (192, 512):
        logo.resize((n, n), Image.LANCZOS).save(img / f'icon-{n}.png', optimize=True)
