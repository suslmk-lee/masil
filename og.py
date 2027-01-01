"""공유할 때 보이는 그림(1200x630)을 그린다. 한글 글꼴이 있는 macOS 나 Noto CJK 를 깐 리눅스에서 돈다."""
import os
from PIL import Image, ImageDraw, ImageFont

FONTS = [('/System/Library/Fonts/AppleSDGothicNeo.ttc', 6, 2), ('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 1, 1)]
PATH, BOLD, TEXT = next((f for f in FONTS if os.path.exists(f[0])), (None, 0, 0))

def font(size, bold=True):
    if not PATH: raise SystemExit('한글 글꼴을 찾지 못했습니다. fonts-noto-cjk 를 설치하세요.')
    return ImageFont.truetype(PATH, size, index=BOLD if bold else TEXT)

def fit(d, s, size, width, bold=True):
    while d.textlength(s, font=font(size, bold)) > width: size -= 2
    return font(size, bold)

def draw(path, name, sub, lines):
    im = Image.new('RGB', (1200, 630), '#f3f5f4'); d = ImageDraw.Draw(im)
    d.polygon([(60, 60), (1010, 60), (1140, 215), (1010, 370), (60, 370)], fill='#0a4a9c')
    d.text((105, 190), name, font=fit(d, name, 170, 860), fill='white', anchor='lm')
    d.text((110, 320), sub, font=fit(d, sub, 38, 860, False), fill='white', anchor='lm')
    d.line([(82, 432), (82, 432 + 72 * (len(lines) - 1))], fill='#ffc400', width=12)
    for i, s in enumerate(lines):
        y = 432 + 72 * i
        d.ellipse([(64, y - 18), (100, y + 18)], fill='#0a4a9c')
        d.text((125, y), s, font=fit(d, s, 44, 760), fill='#1c2126', anchor='lm')
    d.text((1140, 570), '마실', font=font(52), fill='#0a4a9c', anchor='rm')
    os.makedirs(os.path.dirname(path), exist_ok=True); im.save(path, optimize=True)

def home(path, back, dots, ask, lines):
    """첫 페이지의 공유 그림: 시간 안에 다녀올 동네만 켜진 서울."""
    im = Image.new('RGB', (1200, 630), '#2a2f34'); im.paste(Image.open(back), (450, -5)); d = ImageDraw.Draw(im)
    for (x, y), on in sorted(dots, key=lambda p: p[1]):
        x, y, r = 450 + x * 2, y * 2 - 5, 13 if on else 5
        d.ellipse([(x - r, y - r), (x + r, y + r)], fill='#ffc400' if on else '#6b757d')
    for i, s in enumerate(ask): d.text((60, 130 + 88 * i), s, font=fit(d, s, 76, 560), fill='white', anchor='lm')
    for i, s in enumerate(lines): d.text((60, 335 + 54 * i), s, font=fit(d, s, 38, 480, not i), fill='white' if i else '#ffc400', anchor='lm')
    d.text((60, 560), '마실', font=font(52), fill='white', anchor='lm'); im.save(path, optimize=True)

def seoul(path, points, w, h):
    """음식점을 모두 점으로 찍은 서울 바탕. 점이 겹칠수록 밝다."""
    im = Image.new('L', (w * 2, h * 2)); px = im.load()
    for x, y in points:
        x, y = int(x * 2), int(y * 2)
        if 0 <= x < w * 2 and 0 <= y < h * 2: px[x, y] = min(150, px[x, y] + 38)
    Image.merge('RGB', [im.point(lambda v, a=a, b=b: int(a + (b - a) * v / 255)) for a, b in ((42, 200), (47, 210), (52, 220))]).save(path, optimize=True)
