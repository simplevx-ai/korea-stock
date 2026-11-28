"""한국 주식 스캐너 아이콘 — 남색 바탕, 빨강(오름)·파랑(내림) 캔들, 태극 느낌 빨강·파랑 원, 'KR' 글자, 아래 '한국 주식'.
사용: python make_icon.py OUT_DIR"""
import sys
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1]
FONT = r'C:\Windows\Fonts\malgunbd.ttf'
C1, C2 = (8, 26, 58), (18, 62, 120)
RED, BLUE, WHITE, GOLD = (230, 57, 70), (47, 111, 224), (255, 255, 255), (255, 200, 61)


def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw(S, maskable):
    g = Image.new('RGB', (64, 64)); px = g.load()
    for y in range(64):
        for x in range(64):
            px[x, y] = lerp(C1, C2, (x + y) / 126)
    im = g.resize((S, S), Image.BICUBIC).convert('RGBA')
    d = ImageDraw.Draw(im, 'RGBA')
    k = 0.72 if maskable else 1.0
    u = S * k / 100; o = (S - S * k) / 2
    X = lambda v: o + v * u
    # 태극 느낌 원(오른쪽 위): 위 빨강 반원 + 아래 파랑 반원
    cx, cy, r = 74, 24, 14
    d.pieslice([X(cx - r), X(cy - r), X(cx + r), X(cy + r)], 180, 360, fill=RED)
    d.pieslice([X(cx - r), X(cy - r), X(cx + r), X(cy + r)], 0, 180, fill=BLUE)
    d.ellipse([X(cx - r), X(cy - r / 2), X(cx), X(cy + r / 2)], fill=RED)
    d.ellipse([X(cx), X(cy - r / 2), X(cx + r), X(cy + r / 2)], fill=BLUE)
    # 캔들 (x, 시가, 종가, 고가, 저가) 화면 좌표
    cs = [(14, 58, 50, 46, 62), (25, 50, 56, 46, 60), (36, 56, 44, 40, 59), (47, 44, 34, 30, 48), (58, 36, 40, 32, 44)]
    for x, op, cl, hi, lo in cs:
        col = RED if cl < op else BLUE
        d.line([X(x), X(hi), X(x), X(lo)], fill=col, width=max(1, int(1.6 * u)))
        d.rectangle([X(x - 3.5), X(min(op, cl)), X(x + 3.5), X(max(op, cl))], fill=col)
    # 오름 화살표 선
    d.line([X(10), X(66), X(30), X(56), X(44), X(60), X(66), X(38)], fill=GOLD + (230,), width=max(2, int(2.4 * u)), joint='curve')
    f = ImageFont.truetype(FONT, int(15 * u))
    d.text((X(8), X(8)), 'KR', font=f, fill=WHITE)
    f2 = ImageFont.truetype(FONT, int(14 * u))
    t = '한국 주식'
    w = d.textlength(t, font=f2)
    d.text(((S - w) / 2, X(74)), t, font=f2, fill=WHITE)
    return im


draw(192, False).save(f'{OUT}/icon-192.png')
draw(512, False).save(f'{OUT}/icon-512.png')
draw(512, True).save(f'{OUT}/icon-maskable-512.png')
print('ok')
