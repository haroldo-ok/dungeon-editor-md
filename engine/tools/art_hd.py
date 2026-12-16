"""High-resolution textures for the Genesis build (imported at the end of
art.py, replacing the SMS-sized painters of the same names).

R = texels per SMS texel.  Walls are 32R x 32R (64x64), floors/ceilings
16R x 16R (32x32), skies 128 x 48 (one texel per view column over 90 deg).
Every texture keeps the SMS design in world units (a brick is still a
quarter of a wall high), drawn natively at the higher resolution: noise and
ordered dithering at full resolution, one-texel mortar, grout and plank
lines, extra grain, and shapes (PIL) drawn at R-times the coordinates so
curves and diagonals come out smooth.  Sprites: tools/art_spr.py."""
import math, random
import numpy as np
from PIL import Image, ImageDraw
import art
from art import (PAL, DARK, BAYER4, pick, TRANSP, BLACK, DGRAY, GRAY, WHITE, DRED, BROWN, TAN, DGREEN,
                 GREEN, LGREEN, NAVY, BLUE, SKY, PSKY, KHAKI, CREAM)

R = 2
WN = 32 * R            # wall size
FN = 16 * R            # floor / ceiling size
SKY_W, SKY_H = 128, 48


def noise2(w, h, scale, seed, wrapx=True, scale_y=None):
    """art.noise2 (same lattice for the same seed and w/scale), vectorised;
    scale_y: a different feature size down (the skies doubled only in width)"""
    r = np.random.RandomState(seed)
    gw, gh = max(1, int(w / scale)), max(1, int(h / (scale_y or scale)))
    g = r.rand(gh + 1, gw + 1)
    if wrapx:
        g[:, gw] = g[:, 0]
    g[gh, :] = g[0, :]
    fx = np.arange(w) / w * gw
    fy = np.arange(h) / h * gh
    ix, iy = fx.astype(int), fy.astype(int)
    tx, ty = fx - ix, fy - iy
    tx = tx * tx * (3 - 2 * tx)
    ty = ty * ty * (3 - 2 * ty)
    a = g[iy][:, ix] * (1 - tx) + g[iy][:, ix + 1] * tx
    b = g[iy + 1][:, ix] * (1 - tx) + g[iy + 1][:, ix + 1] * tx
    return a * (1 - ty[:, None]) + b * ty[:, None]


class SDraw:
    """ImageDraw taking SMS-texel coordinates on an R-times larger image"""

    def __init__(self, im):
        self.d = ImageDraw.Draw(im)

    @staticmethod
    def p(x, y):
        return (x * R + (R - 1) / 2, y * R + (R - 1) / 2)

    @staticmethod
    def box(b):
        x0, y0, x1, y1 = b
        return [x0 * R, y0 * R, x1 * R + R - 1, y1 * R + R - 1]

    def rectangle(self, b, fill=None, outline=None):
        bb = self.box(b)
        if fill is not None:
            self.d.rectangle(bb, fill=fill)
        if outline is not None:
            self.d.rectangle(bb, outline=outline, width=max(1, R // 2))

    def ellipse(self, b, fill=None, outline=None):
        bb = self.box(b)
        if fill is not None:
            self.d.ellipse(bb, fill=fill)
        if outline is not None:
            self.d.ellipse(bb, outline=outline, width=max(1, R // 2))

    def line(self, pts, fill=None, width=1):
        self.d.line([self.p(*q) for q in pts], fill=fill, width=width * R)

    def point(self, pts, fill=None):
        for (x, y) in pts:
            self.d.rectangle([x * R, y * R, x * R + R - 1, y * R + R - 1], fill=fill)

    def pieslice(self, b, start, end, fill=None, outline=None):
        self.d.pieslice(self.box(b), start, end, fill=fill, outline=outline, width=max(1, R // 2) if outline is not None else 0)

    def hair(self, pts, fill=None):
        """a one-texel line (half an SMS texel): highlights, seams, cracks"""
        self.d.line([self.p(*q) for q in pts], fill=fill, width=1)

    def dot(self, x, y, fill):
        """a single hi-res texel at SMS coordinate (x, y) (top-left of the SMS texel + offset)"""
        self.d.point([(int(x * R), int(y * R))], fill=fill)

    def polygon(self, pts, fill=None, outline=None):
        q = [(x * R + R / 2, y * R + R / 2) for (x, y) in pts]
        if fill is not None:
            self.d.polygon(q, fill=fill)
        if outline is not None:
            self.d.line(q + [q[0]], fill=outline, width=max(1, R // 2))


def _img(t=None, fill=TRANSP, size=WN):
    im = Image.fromarray(t.astype(np.uint8), "L") if t is not None else Image.new("L", (size, size), fill)
    return im, SDraw(im)


def _arr(im):
    return np.array(im, dtype=int)


def area(im, b, fn):
    """call fn(x, y) -> colour (or None) for every texel inside SMS box b"""
    x0, y0, x1, y1 = b
    for y in range(y0 * R, y1 * R + R):
        for x in range(x0 * R, x1 * R + R):
            c = fn(x, y)
            if c is not None:
                im.putpixel((x, y), c)


# ---- walls -----------------------------------------------------------------------------
def tex_bricks(colors, mortar, seed, moss=None):
    N, BH, BW = WN, 8 * R, 16 * R
    n = noise2(N, N, 6 * R, seed)
    n2 = noise2(N, N, 3 * R, seed + 7)
    n3 = noise2(N, N, 1.2 * R, seed + 13)                 # fine grain
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        row = y // BH
        for x in range(N):
            xo = (x + (8 * R if row & 1 else 0)) % N
            yb, xb = y % BH, xo % BW
            if yb == BH - 1 or xb == BW - 1:
                t[y, x] = mortar
            else:
                v = 0.2 + 0.55 * n2[y, x] + 0.2 * n3[y, x] + 0.15 * ((xo // BW + row) % 2)
                if yb == 0 or xb == 0:
                    v += 0.3                                  # lit top/left edge
                elif yb == 1 or xb == 1:
                    v += 0.1
                if yb == BH - 2 or xb == BW - 2:
                    v -= 0.3                                  # shadowed bottom/right
                if n3[y, x] > 0.82:
                    v -= 0.35                                 # pits and chips
                t[y, x] = pick(colors, v, x, y)
            if moss and n[y, x] > 0.58:
                t[y, x] = pick(moss, (n[y, x] - 0.58) * 2.4 + n2[y, x] * 0.3 + 0.15 * n3[y, x], x, y)
    return t


def tex_planks():
    N, PW = WN, 8 * R
    n = noise2(N, N, 4 * R, 99)
    n3 = noise2(N, N, 1.5 * R, 98)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            p, xp = x // PW, x % PW
            if xp == PW - 1:
                t[y, x] = DRED
                continue
            grain = math.sin((y / R + p * 13) * 0.9 + n[y, x] * 6 + 0.6 * math.sin(xp * 1.3)) * 0.5 + 0.5
            v = 0.15 + 0.5 * grain + 0.15 * n3[y, x] + 0.2 * (p % 2)
            if xp == 0:
                v += 0.25
            elif xp == PW - 2:
                v -= 0.2
            t[y, x] = pick([DRED, BROWN, TAN], v, x, y)
    for p in range(4):                                       # nails
        for ny in (4, 27):
            cx, cy = p * PW + 3 * R, ny * R
            t[cy, cx] = DGRAY; t[cy, cx + 1] = GRAY; t[cy + 1, cx] = BLACK
    return t


def tex_hedge():
    N = WN
    n = noise2(N, N, 3 * R, 55)
    n2 = noise2(N, N, 8 * R, 56)
    n3 = noise2(N, N, 1.2 * R, 57)
    r = random.Random(55)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            v = n[y, x] * 0.7 + n2[y, x] * 0.35 + n3[y, x] * 0.25 - 0.15
            t[y, x] = pick([BLACK, DGREEN, GREEN, LGREEN], v, x, y)
    for _ in range(14):                                      # small flowers
        x, y = r.randrange(1, N - 1), r.randrange(1, N - 1)
        t[y, x] = CREAM; t[y - 1, x] = t[y + 1, x] = t[y, x - 1] = t[y, x + 1] = KHAKI if r.random() < .5 else CREAM
    return t


def canvas(fill=0):
    return np.full((WN, WN), fill, dtype=int)


def tex_door(locked=False):
    N = WN
    t = canvas()
    n = noise2(N, N, 4 * R, 17)
    n3 = noise2(N, N, 1.5 * R, 18)
    for y in range(N):
        for x in range(N):
            xs, ys = x / R, y / R
            if xs < 3 or xs >= 29 or ys < 3:                 # stone frame
                v = 0.3 + 0.4 * n[y, x] + 0.2 * n3[y, x]
                t[y, x] = pick([DGRAY, GRAY], v, x, y) if (x % (3 * R) and y % (4 * R)) else DGRAY
                continue
            p, xp = int((xs - 3) // 6), (x - 3 * R) % (6 * R)
            grain = math.sin(ys * 0.7 + p * 5 + n[y, x] * 5 + 0.4 * math.sin(xp)) * 0.5 + 0.5
            c = pick([DRED, BROWN, TAN], 0.15 + 0.55 * grain + 0.15 * n3[y, x], x, y)
            if xp == 6 * R - 1:
                c = DRED
            elif xp == 0:
                c = TAN if (x + y) % 3 else c
            yi = int(ys)
            if yi in (9, 10, 23, 24):                        # iron bands, rivets
                c = GRAY if yi in (9, 23) else DGRAY
                if y % R == 0 and yi in (9, 23):
                    c = WHITE if n3[y, x] > 0.6 else GRAY
                if int(xs) % 5 == 0 and yi in (9, 23):
                    c = WHITE
            t[y, x] = c
    im, d = _img(t)
    d.ellipse([21, 14, 26, 20], outline=GRAY)                 # ring handle
    d.point([(23, 14), (24, 14)], fill=DGRAY)
    if locked:
        d.rectangle([10, 13, 16, 20], fill=TAN, outline=CREAM)
        d.rectangle([10, 13, 16, 13], fill=CREAM)
        d.ellipse([12, 15, 14, 17], fill=BLACK)
        d.rectangle([13, 17, 13, 18], fill=BLACK)
    return _arr(im)


def tex_stairs(base=None, post=(CREAM, KHAKI)):
    """an arch opening with steps going down into the dark, cut into `base`"""
    N = WN
    t = tex_bricks([DGRAY, GRAY, GRAY], BLACK, 3) if base is None else base.copy()
    for y in range(5 * R, N):
        for x in range(6 * R, 26 * R):
            xs, ys = (x + 0.5) / R, (y + 0.5) / R
            if ys < 9 and (xs - 16) ** 2 + (ys - 9) ** 2 * 2.2 > 100:
                continue
            k = N - 1 - y
            step = k // (4 * R)
            shade = [GRAY, DGRAY, DGRAY, BLACK, BLACK, BLACK, BLACK, BLACK][min(step, 7)]
            if k % (4 * R) == 0 and step < 4:
                shade = WHITE if step == 0 else GRAY
            elif k % (4 * R) == 1 and step < 3:
                shade = GRAY if step == 0 else DGRAY
            t[y, x] = shade
    for y in range(5 * R, N):
        for x in list(range(5 * R, 6 * R)) + list(range(26 * R, 27 * R)):
            t[y, x] = post[0] if (y // R) % 2 else post[1]
    return t


def tex_bones():
    """dark catacomb stone with rows of small skulls in shadowed niches"""
    im, d = _img(tex_bricks([BLACK, DGRAY, DGRAY, GRAY], BLACK, 9))
    for row, cy in enumerate((7, 23)):
        for cx in ((4, 12, 20, 28) if row == 0 else (8, 16, 24)):
            d.rectangle([cx - 4, cy - 5, cx + 3, cy + 4], fill=BLACK)          # niche
            d.ellipse([cx - 3, cy - 4, cx + 2, cy + 1], fill=GRAY)             # skull
            d.ellipse([cx - 3, cy - 4, cx + 1, cy - 1], fill=KHAKI)            # lit dome
            d.rectangle([cx - 2, cy, cx + 1, cy + 2], fill=GRAY)
            d.ellipse([cx - 2.5, cy - 2.5, cx - 1, cy - 1], fill=BLACK)        # eyes
            d.ellipse([cx + 0, cy - 2.5, cx + 1.5, cy - 1], fill=BLACK)
            d.point([(cx - 1, cy + 2), (cx + 1, cy + 2)], fill=DGRAY)          # teeth
        d.line([(0, cy + 6), (31, cy + 6)], fill=DGRAY)                        # shelf
    return _arr(im)


def tex_ashlar(seed=21):
    return tex_bricks([NAVY, DGRAY, DGRAY, GRAY, BLUE], BLACK, seed)


def tex_tomb():
    im, d = _img(tex_ashlar(22))
    n = noise2(WN, WN, 4 * R, 23)
    n3 = noise2(WN, WN, 1.5 * R, 27)
    d.rectangle([4, 5, 27, 29], fill=BLACK)                                    # recess
    area(im, [6, 7, 25, 27], lambda x, y: pick([GRAY, KHAKI, CREAM], 0.2 + 0.55 * n[y, x] + 0.2 * n3[y, x], x, y))
    d.rectangle([6, 7, 25, 27], outline=DGRAY)
    d.line([(15.5, 10), (15.5, 18)], fill=DGRAY, width=2)                     # carved cross
    d.line([(11, 13), (20, 13)], fill=DGRAY, width=2)
    d.line([(16.5, 10), (16.5, 18)], fill=KHAKI)
    for y in (21, 23, 25):                                                     # inscription
        for x in range(9, 23):
            if (x * 7 + y * 3) % 5:
                d.point([(x, y)], fill=DGRAY)
    d.line([(4, 30), (27, 30)], fill=GRAY)                                     # ledge
    return _arr(im)


def tex_window():
    """a moonlit stained-glass lancet in ashlar"""
    im, d = _img(tex_ashlar(24))
    d.rectangle([8, 9, 23, 31], fill=BLACK)
    d.ellipse([8, 2, 23, 17], fill=BLACK)
    panes = [BLUE, SKY, DRED, NAVY, TAN, BLUE, PSKY, DRED]
    for y in range(4 * R, 31 * R):
        for x in range(10 * R, 22 * R):
            xs, ys = (x + 0.5) / R, (y + 0.5) / R
            if ys < 10 and (xs - 16) ** 2 + (ys - 10) ** 2 > 36:
                continue
            k = (int(xs - 10) // 3 + int(ys - 4) // 5) % len(panes)
            c = panes[k]
            if (x - 10 * R) % (3 * R) == 3 * R - 1 or (y - 4 * R) % (5 * R) == 5 * R - 1:
                c = BLACK                                                      # lead came
            elif (x + y) % 7 == 0:
                c = PSKY if c in (BLUE, SKY) else c                            # glints
            im.putpixel((x, y), c)
    d.ellipse([13, 5, 18, 10], fill=CREAM, outline=BLACK)                      # rose
    d.ellipse([14.5, 6.5, 16.5, 8.5], fill=TAN)
    d.line([(15.5, 14), (15.5, 30)], fill=DGRAY)                               # mullion
    return _arr(im)


def tex_gate():
    """iron portcullis gate (the crypt's doors)"""
    t = tex_ashlar(25)
    for y in range(3 * R, WN):
        for x in range(3 * R, 29 * R):
            bx = (x - 3 * R) % (5 * R)
            bar = bx < 2 * R
            rail = (y // R) in (8, 9, 22, 23)
            if bar or rail:
                lit = bx == 0 or (rail and y % (14 * R) == 8 * R)
                t[y, x] = WHITE if (lit and (y + x) % 9 == 0) else GRAY if lit else DGRAY
                if bx == 2 * R - 1 and not rail:
                    t[y, x] = BLACK
            else:
                t[y, x] = BLACK if (x + y) % 11 else NAVY
    for x in range(4, 28, 5):                                                  # spikes
        t[WN - R:, x * R:x * R + R] = WHITE
    return t


def tex_gate_locked():
    im, d = _img(tex_gate())
    d.rectangle([12, 12, 19, 20], fill=TAN, outline=BROWN)
    d.rectangle([12, 12, 19, 12], fill=CREAM)
    d.ellipse([14.5, 14.5, 16.5, 16.5], fill=BLACK)
    d.rectangle([15, 16, 15, 18], fill=BLACK)
    d.line([(4, 11), (27, 19)], fill=DGRAY, width=2)                           # chain
    d.line([(4, 19), (27, 11)], fill=DGRAY, width=2)
    d.line([(4, 10.5), (27, 18.5)], fill=GRAY)
    d.line([(4, 18.5), (27, 10.5)], fill=GRAY)
    return _arr(im)


def tex_rock(seed=31, colors=None):
    colors = colors or [BLACK, DRED, DRED, BROWN, BROWN, TAN]
    N = WN
    n = noise2(N, N, 5 * R, seed)
    n2 = noise2(N, N, 2 * R, seed + 1)
    n3 = noise2(N, N, 1 * R, seed + 2)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            v = 0.0 + 0.55 * n[y, x] + 0.3 * n2[y, x] + 0.2 * n3[y, x]
            crack = abs(n[y, x] - 0.5) < 0.018 or abs(n2[y, x] - 0.45) < 0.014
            t[y, x] = BLACK if crack else pick(colors, v, x, y)
    return t


def tex_shored():
    t = tex_rock(33)
    n3 = noise2(WN, WN, 1.5 * R, 39)
    for y in range(WN):
        for x in range(WN):
            xs, ys = x // R, y // R
            post = xs in range(2, 7) or xs in range(25, 30)
            lintel = ys in range(1, 6)
            if post or lintel:
                a, b = (y, x) if post else (x, y)
                grain = math.sin(a / R * 0.9 + b / R * 2.1 + 0.8 * n3[y, x]) * 0.5 + 0.5
                c = pick([DRED, BROWN, TAN], 0.2 + 0.5 * grain + 0.15 * n3[y, x], x, y)
                if (post and x in (2 * R, 25 * R)) or (lintel and y == R):
                    c = TAN
                if (post and x in (7 * R - 1, 30 * R - 1)) or (lintel and y == 6 * R - 1):
                    c = DRED
                t[y, x] = c
    im, d = _img(t)
    for (x, y) in ((4, 3), (27, 3)):
        d.ellipse([x - 0.5, y - 0.5, x + 0.5, y + 0.5], fill=GRAY)              # bolts
        d.point([(x, y)], fill=WHITE)
    return _arr(im)


def tex_crystal():
    im, d = _img(tex_rock(34))
    for (cx, cy, h) in ((8, 22, 10), (13, 26, 7), (22, 12, 9), (26, 16, 6), (18, 28, 5), (5, 9, 5)):
        d.polygon([(cx - 2, cy), (cx, cy - h), (cx + 2, cy)], fill=BLUE, outline=NAVY)
        d.polygon([(cx - 0.5, cy), (cx, cy - h + 1), (cx + 1.5, cy)], fill=SKY)
        d.line([(cx - 1, cy - 1), (cx - 1, cy - 3)], fill=PSKY)
        d.point([(cx, cy - h + 1)], fill=WHITE)
    return _arr(im)


def tex_lantern():
    t = tex_rock(35)
    im, d = _img(t)
    for r_, c in ((11, BROWN), (8, TAN), (5, KHAKI)):                          # glow on the rock
        for y in range(WN):
            for x in range(WN):
                if ((x + 0.5) / R - 16) ** 2 + ((y + 0.5) / R - 17) ** 2 < r_ * r_ and t[y, x] != BLACK \
                        and (x + y) % 2:
                    im.putpixel((x, y), c)
    d.line([(16, 3), (16, 9)], fill=DGRAY)                                     # hook + chain
    d.line([(12, 3), (20, 3)], fill=GRAY)
    d.rectangle([12, 10, 20, 22], fill=BLACK, outline=DGRAY)
    d.rectangle([13, 12, 19, 20], fill=TAN)
    d.ellipse([14, 13, 18, 19], fill=CREAM)
    d.ellipse([15, 14.5, 17, 17], fill=WHITE)
    d.line([(11, 10), (21, 10)], fill=GRAY)
    d.line([(12, 22), (20, 22)], fill=GRAY)
    d.line([(16, 12), (16, 20)], fill=BROWN)                                   # frame bar
    return _arr(im)


def tex_mine_door(locked=False):
    im, d = _img(tex_rock(36))
    n3 = noise2(WN, WN, 1.5 * R, 37)
    d.rectangle([4, 4, 27, 31], fill=DRED)

    def plank(x, y):
        xs, ys = x / R, y / R
        p, xp = int((xs - 5) // 5), (x - 5 * R) % (5 * R)
        if xp == 5 * R - 1:
            return DRED
        g = math.sin(ys * 0.8 + p * 3 + n3[y, x]) * 0.5 + 0.5
        return pick([BROWN, TAN], 0.15 + 0.6 * g + 0.15 * n3[y, x], x, y)
    area(im, [5, 5, 26, 31], plank)
    d.line([(5, 6), (26, 30)], fill=DRED, width=3)                             # cross brace
    d.line([(26, 6), (5, 30)], fill=DRED, width=3)
    d.line([(5, 6), (26, 30)], fill=TAN)
    d.line([(26, 6), (5, 30)], fill=TAN)
    d.rectangle([2, 2, 29, 4], fill=BROWN)
    d.rectangle([2, 2, 29, 2], fill=TAN)
    if locked:
        d.rectangle([12, 14, 19, 22], fill=DGRAY, outline=BLACK)
        d.ellipse([14.5, 16, 16.5, 18], fill=BLACK)
    return _arr(im)


def tex_catastone():
    return tex_rock(41, [BLACK, BLACK, DGRAY, DGRAY, GRAY, KHAKI])


def tex_torch():
    im, d = _img(tex_catastone())
    for y in range(WN):
        for x in range(WN):
            r2 = ((x + 0.5) / R - 16) ** 2 + ((y + 0.5) / R - 11) ** 2
            if r2 < 100 and (x + y) % 2 and im.getpixel((x, y)) != BLACK:
                im.putpixel((x, y), BROWN if r2 > 49 else TAN)
    d.polygon([(13, 16), (19, 16), (17, 26), (15, 26)], fill=BROWN, outline=DRED)   # sconce
    d.line([(12, 16), (20, 16)], fill=GRAY)
    d.ellipse([12, 4, 20, 16], fill=DRED)                                      # flame
    d.ellipse([13, 6, 19, 15], fill=TAN)
    d.ellipse([14, 9, 18, 15], fill=CREAM)
    d.ellipse([15, 11, 17, 14], fill=WHITE)
    d.point([(16, 3)], fill=DRED)
    return _arr(im)


def tex_skullpile():
    im, d = _img(np.full((WN, WN), BLACK, dtype=int))
    for row in range(5):
        cy = 3 + row * 7
        for k in range(5):
            cx = 3 + k * 7 + (3 if row % 2 else 0)
            col = [KHAKI, GRAY, KHAKI, CREAM][(row * 3 + k) % 4]
            d.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=col)
            d.rectangle([cx - 2, cy + 1, cx + 2, cy + 3], fill=col)
            d.ellipse([cx - 2, cy - 3, cx + 1, cy - 1], fill=CREAM if col != CREAM else WHITE)
            d.ellipse([cx - 1.8, cy - 0.5, cx - 0.2, cy + 1], fill=BLACK)      # eyes
            d.ellipse([cx + 0.2, cy - 0.5, cx + 1.8, cy + 1], fill=BLACK)
            d.point([(cx, cy + 3)], fill=DGRAY)
    return _arr(im)


def tex_slab_door(locked=False):
    im, d = _img(tex_catastone())
    n = noise2(WN, WN, 4 * R, 45)
    n3 = noise2(WN, WN, 1.5 * R, 46)
    d.rectangle([4, 3, 27, 31], fill=BLACK)
    area(im, [6, 5, 25, 31], lambda x, y: pick([DGRAY, GRAY, KHAKI], 0.2 + 0.55 * n[y, x] + 0.2 * n3[y, x], x, y))
    d.ellipse([11, 8, 20, 17], fill=DGRAY)                                     # carved skull
    d.rectangle([13, 15, 18, 19], fill=DGRAY)
    d.ellipse([12.5, 11, 14.5, 13.5], fill=BLACK)
    d.ellipse([16.5, 11, 18.5, 13.5], fill=BLACK)
    d.line([(6, 24), (25, 24)], fill=DGRAY)
    if locked:
        d.rectangle([13, 25, 18, 30], fill=TAN, outline=BROWN)
        d.ellipse([15, 26.5, 16, 28], fill=BLACK)
    return _arr(im)


def tex_lever():
    """a rusty lever set in the rock"""
    im, d = _img(tex_rock(37))
    d.rectangle([10, 14, 21, 25], fill=DGRAY, outline=BLACK)                   # mounting plate
    d.point([(11, 15), (20, 15), (11, 24), (20, 24)], fill=GRAY)
    d.line([(16, 20), (22, 6)], fill=GRAY, width=2)                            # handle
    d.line([(17, 20), (23, 6)], fill=WHITE)
    d.ellipse([20, 3, 26, 9], fill=DRED, outline=BLACK)                        # knob
    d.ellipse([21, 4, 23.5, 6.5], fill=BROWN)
    d.ellipse([14, 18, 18, 22], fill=BLACK)
    return _arr(im)


# ---- floors and ceilings (16R x 16R) ----------------------------------------------------
def _flat(fn, seeds):
    return fn


def tex_flag(seed):
    N, S = FN, 8 * R
    n = noise2(N, N, 4 * R, seed)
    n3 = noise2(N, N, 1.2 * R, seed + 50)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            if x % S == S - 1 or y % S == S - 1:
                t[y, x] = DGRAY
            else:
                v = 0.25 + n[y, x] * 0.55 + 0.2 * n3[y, x] + 0.12 * (((x // S) + (y // S)) % 2)
                if x % S == 0 or y % S == 0:
                    v += 0.2
                t[y, x] = pick([DGRAY, GRAY, KHAKI, GRAY], v, x, y)
    return t


def tex_grass():
    N = FN
    n = noise2(N, N, 3 * R, 77)
    n3 = noise2(N, N, 1 * R, 78)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            t[y, x] = pick([DGREEN, GREEN, GREEN, LGREEN], 0.8 * n[y, x] + 0.3 * n3[y, x] - 0.05, x, y)
            if n3[y, x] > 0.8 and (x + 2 * y) % 3 == 0:
                t[y, x] = LGREEN                                               # blades
    for (x, y) in ((4, 3), (12, 11), (9, 6)):
        t[y * R, x * R] = CREAM; t[y * R + 1, x * R + 1] = KHAKI
    return t


def tex_boards():
    N, BH = FN, 4 * R
    n = noise2(N, N, 4 * R, 31)
    n3 = noise2(N, N, 1.2 * R, 32)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            if y % BH == BH - 1 or x == ((y // BH) * 5 * R) % N:
                t[y, x] = DRED
            else:
                grain = math.sin(x / R * 0.9 + (y // BH) * 2 + n[y, x] * 4) * 0.5 + 0.5
                t[y, x] = pick([BROWN, TAN], 0.6 * n[y, x] + 0.25 * grain + 0.15 * n3[y, x]
                               + 0.15 * (y % BH == 0), x, y)
    return t


def tex_beams():
    N = FN
    n3 = noise2(N, N, 1.2 * R, 33)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            xs, ys = x // R, y // R
            if xs in (0, 1, 8, 9):
                lit = x in (0, 8 * R)
                t[y, x] = TAN if lit else BROWN if xs in (0, 8) else (DRED if x % (2 * R) == 2 * R - 1 else BROWN)
            elif ys in (0, 1):
                t[y, x] = TAN if y == 0 else BROWN if ys == 0 else DRED
            else:
                t[y, x] = BLACK if ((x + y) % 9 == 0 or n3[y, x] > 0.85) else DGRAY
    return t


def tex_ceilstone():
    N = FN
    n = noise2(N, N, 4 * R, 11)
    n3 = noise2(N, N, 1.2 * R, 12)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            if x == N - 1 or y % (8 * R) == 8 * R - 1 or (x == 8 * R - 1 and y < 8 * R) or (x == 4 * R - 1 and y >= 8 * R):
                t[y, x] = BLACK
            else:
                t[y, x] = pick([BLACK, DGRAY, GRAY], 0.3 + n[y, x] * 0.45 + 0.2 * n3[y, x], x, y)
    return t


def tex_marble():
    N = FN
    n = noise2(N, N, 4 * R, 61)
    n3 = noise2(N, N, 1.5 * R, 64)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            light = ((x // (8 * R)) + (y // (8 * R))) % 2 == 0
            v = 0.25 + 0.5 * n[y, x] + 0.15 * n3[y, x]
            vein = abs(math.sin((x / R + y / R * 0.6) * 0.8 + n[y, x] * 4 + n3[y, x])) < 0.07
            if light:
                t[y, x] = DGRAY if vein else pick([GRAY, WHITE], v, x, y)
            else:
                t[y, x] = GRAY if vein else pick([BLACK, NAVY], v, x, y)
    return t


def tex_vault():
    N = FN
    n = noise2(N, N, 4 * R, 62)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            rib = x < R or x >= N - R or y < R or y >= N - R or abs(x - y) < R or abs(x - (N - 1 - y)) < R
            edge = rib and (x == y or x == N - 1 - y or x == 0 or y == 0)
            t[y, x] = WHITE if edge and (x + y) % 5 == 0 else GRAY if rib and (x + y) % 3 else DGRAY if rib else \
                pick([BLACK, NAVY], 0.3 + 0.5 * n[y, x], x, y)
    return t


def tex_darkflag():
    N, S = FN, 8 * R
    n = noise2(N, N, 4 * R, 63)
    n3 = noise2(N, N, 1.2 * R, 65)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            if x % S == S - 1 or y % S == S - 1:
                t[y, x] = BLACK
            else:
                t[y, x] = pick([NAVY, DGRAY, GRAY], 0.15 + 0.55 * n[y, x] + 0.2 * n3[y, x], x, y)
                if n[y, x] > 0.78 and n3[y, x] > 0.4:
                    t[y, x] = DGREEN                                           # moss
    return t


def tex_dirt():
    N = FN
    n = noise2(N, N, 3 * R, 71)
    n3 = noise2(N, N, 1 * R, 73)
    r = random.Random(71)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            t[y, x] = pick([DRED, BROWN, BROWN, TAN], 0.1 + 0.6 * n[y, x] + 0.25 * n3[y, x], x, y)
    for _ in range(14):                                                        # pebbles
        x, y = r.randrange(N - 2), r.randrange(N - 2)
        t[y, x] = KHAKI; t[y, x + 1] = TAN; t[y + 1, x] = DGRAY; t[y + 1, x + 1] = DGRAY
    return t


def tex_rails():
    t = tex_dirt()
    N = FN
    for y in range(N):
        for x in range(N):
            ys, xs = y // R, x // R
            if ys % 4 == 1 and 2 <= xs <= 13:
                t[y, x] = TAN if y % R == 0 else BROWN if x % 3 else DRED              # sleepers
            if xs in (4, 11):
                t[y, x] = WHITE if (x % R == 0 and y % 5 == 0) else GRAY               # rails
            if xs in (5, 12):
                t[y, x] = DGRAY
    return t


def tex_rock_ceil():
    N = FN
    n = noise2(N, N, 4 * R, 72)
    n3 = noise2(N, N, 1 * R, 74)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            t[y, x] = pick([BLACK, DRED, BROWN], 0.05 + 0.7 * n[y, x] + 0.25 * n3[y, x], x, y)
    return t


def tex_bone_floor():
    N = FN
    n = noise2(N, N, 3 * R, 81)
    n3 = noise2(N, N, 1 * R, 83)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            t[y, x] = pick([BLACK, DGRAY, BROWN], 0.1 + 0.6 * n[y, x] + 0.25 * n3[y, x], x, y)
    im = Image.fromarray(t.astype(np.uint8), "L")
    d = SDraw(im)
    for (x0, y0, x1, y1) in ((2, 3, 6, 5), (9, 11, 13, 9), (10, 2, 11, 6)):      # bones
        d.line([(x0, y0), (x1, y1)], fill=CREAM)
        d.ellipse([x0 - 0.4, y0 - 0.4, x0 + 0.4, y0 + 0.4], fill=CREAM)
        d.ellipse([x1 - 0.4, y1 - 0.4, x1 + 0.4, y1 + 0.4], fill=CREAM)
    d.ellipse([2.5, 12, 4.5, 14], fill=KHAKI)                                  # a little skull
    d.point([(3, 13)], fill=BLACK)
    return np.array(im, dtype=int)


def tex_low_ceil():
    N = FN
    n = noise2(N, N, 4 * R, 82)
    n3 = noise2(N, N, 1.2 * R, 84)
    t = np.zeros((N, N), dtype=int)
    for y in range(N):
        for x in range(N):
            t[y, x] = BLACK if (y % (8 * R) == 8 * R - 1 or (x + (y // (8 * R)) * 4 * R) % (8 * R) == 8 * R - 1) else \
                pick([BLACK, DGRAY], 0.15 + 0.6 * n[y, x] + 0.25 * n3[y, x], x, y)
    return t


# ---- skies (128 x 48: one texel per view column over 90 degrees, one per row) -----------
# Painted at 48 rows; ys = y / 2 is the height in the SMS's 24-row sky.
def tex_sky():
    W, H = SKY_W, SKY_H
    n = noise2(W, H, 16, 4242, scale_y=16)
    n2 = noise2(W, H, 8, 4243, scale_y=8)
    n3 = noise2(W, H, 3, 4244, scale_y=4)
    t = np.zeros((H, W), dtype=int)
    for y in range(H):
        ys = y / 2.0
        for x in range(W):
            c = pick([NAVY, BLUE, SKY, PSKY], ys / 23.0 * 1.05, x, y)
            cl = n[y, x] * 0.65 + n2[y, x] * 0.35 + n3[y, x] * 0.15 - (0.62 - 0.25 * abs(ys - 9) / 12.0)
            if cl > 0.18:
                c = pick([SKY, PSKY, CREAM, WHITE], (cl - 0.18) * 2.2, x, y)
            hh = 21 + 2.5 * (math.sin(x * 2 * math.pi / W * 2) * 0.5 + 0.5) + 0.6 * math.sin(x * 0.9)
            if ys >= hh:                                                        # distant hills
                c = DGREEN if ys >= 23 or (x + y) & 1 else GREEN
            t[y, x] = c
    return t


def tex_night_sky():
    W, H = SKY_W, SKY_H
    n = noise2(W, H, 16, 4300, scale_y=16)
    r = random.Random(77)
    t = np.zeros((H, W), dtype=int)
    for y in range(H):
        for x in range(W):
            t[y, x] = pick([BLACK, NAVY, NAVY, BLUE], y / 2.0 / 23.0 * 0.9 + n[y, x] * 0.15, x, y)
    for _ in range(80):
        x, y = r.randrange(W), r.randrange(36)
        t[y, x] = WHITE if r.random() < 0.4 else PSKY
    for x in range(W):                                                         # tree line
        h = 20 + 2.5 * (math.sin(x * 0.35) * 0.5 + 0.5) + (x * 7 % 9 == 0) + 0.8 * math.sin(x * 1.7)
        for y in range(max(0, int(h * 2)), H):
            t[y, x] = BLACK
    return t


def tex_dusk_sky():
    W, H = SKY_W, SKY_H
    n = noise2(W, H, 16, 4400, scale_y=16)
    n3 = noise2(W, H, 4, 4401, scale_y=4)
    t = np.zeros((H, W), dtype=int)
    for y in range(H):
        ys = y / 2.0
        for x in range(W):
            c = pick([NAVY, DRED, BROWN, TAN, KHAKI], ys / 23.0 * 1.05 + n[y, x] * 0.12, x, y)
            cl = n[y, x] * 0.8 + n3[y, x] * 0.3
            if 6 <= ys <= 12 and cl > 0.72:
                c = DGRAY if cl > 0.82 else DRED                               # dark clouds
            t[y, x] = c
    for x in range(W):                                                         # crags
        h = 19 + 4 * abs(math.sin(x * 0.105)) * (0.6 + 0.4 * math.sin(x * 0.45))
        for y in range(int(h * 2), H):
            t[y, x] = BLACK
    return t


def load_png(path, transparent=(255, 0, 255)):
    """an image as palette indices (nearest colour; magenta = transparent).
    Walls 64x64, flats 32x32, skies 128x48, sprites 64x64."""
    return art.load_png(path, transparent)
