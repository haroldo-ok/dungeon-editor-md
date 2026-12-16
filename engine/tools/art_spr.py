"""High-resolution sprites for the Genesis build: monsters, NPCs, items and
scenery at 32R x 32R (64x64), imported at the end of art.py in place of the
SMS's 32x32 painters of the same names.

Each keeps its SMS design (coordinates are still in SMS texels, drawn through
art_hd.SDraw at R times the size), with what the extra resolution allows:
smooth curves and diagonals, one-texel highlights, seams and cracks, real
eyes and teeth, textured stone, wood and fur, and a shaded rim on the lower
and right edges of every silhouette.  TRANSP = transparent."""
import math
import numpy as np
from art import PAL, DARK, pick, TRANSP, BLACK, DGRAY, GRAY, WHITE, DRED, BROWN, TAN, DGREEN, GREEN, LGREEN, \
    NAVY, BLUE, SKY, PSKY, KHAKI, CREAM
from art_hd import R, noise2, _img

SN = 32 * R


def _spr():
    return _img(fill=TRANSP, size=SN)


def finish(im, rim=True):
    """a one-texel shaded rim on the lower and right edges of the silhouette:
    gives every sprite a little volume against the walls"""
    a = np.array(im, dtype=int)
    if rim:
        op = a != TRANSP
        edge = np.zeros_like(op)
        edge[:, :-1] |= op[:, :-1] & ~op[:, 1:]          # transparent to the right
        edge[:-1, :] |= op[:-1, :] & ~op[1:, :]          # transparent below
        ys, xs = np.nonzero(edge)
        for y, x in zip(ys, xs):
            a[y, x] = DARK[a[y, x]]
    return a


def arc(d, b, a0, a1, fill):
    d.d.arc(d.box(b), a0, a1, fill=fill, width=1)


def spr_skeleton(pose):
    im, d = _spr()
    bone, dark = CREAM, KHAKI
    # legs + feet
    d.line([(14, 21), (13, 26), (13, 30)], fill=bone, width=2)
    d.line([(18, 21), (19, 26), (19, 30)], fill=bone, width=2)
    d.hair([(14.5, 22), (13.5, 26), (13.5, 30)], fill=dark)                # shin shadows
    d.hair([(18.5, 22), (19.5, 26), (19.5, 30)], fill=dark)
    d.ellipse([12.3, 25.3, 14, 27], fill=WHITE)                            # knees
    d.ellipse([18.3, 25.3, 20, 27], fill=WHITE)
    d.rectangle([11, 31, 14, 31], fill=dark)
    d.rectangle([18, 31, 21, 31], fill=dark)
    # pelvis
    d.ellipse([12, 18.5, 20, 22], fill=dark)
    d.ellipse([13.9, 19.8, 15, 20.9], fill=DGRAY)
    d.ellipse([17, 19.8, 18.1, 20.9], fill=DGRAY)
    # spine + curved ribs
    d.line([(16, 10), (16, 19)], fill=dark)
    for y in (11, 13, 15):
        d.d.arc(d.box([12, y - 0.5, 20, y + 2.5]), 180, 360, fill=bone, width=2)
        d.hair([(13, y + 0.9), (19, y + 0.9)], fill=DGRAY)
    d.hair([(13, 17), (19, 17)], fill=dark)
    d.ellipse([15.3, 10, 16.7, 18], fill=KHAKI)
    # shoulders
    d.line([(10, 10), (22, 10)], fill=bone)
    d.hair([(10, 9.6), (22, 9.6)], fill=WHITE)
    # left arm with a round shield
    d.line([(10, 10), (8, 15), (9, 19)], fill=bone, width=2)
    d.ellipse([3, 13, 10, 22], fill=BROWN, outline=DRED)
    arc(d, [3.8, 13.8, 9.2, 21.2], 160, 260, TAN)
    d.ellipse([5.5, 16.5, 7.5, 18.5], fill=GRAY, outline=DGRAY)           # boss
    d.dot(6.2, 17, WHITE)
    if pose == 0:
        d.line([(22, 10), (24, 15), (24, 18)], fill=bone, width=2)
        d.line([(25, 18), (29, 3)], fill=GRAY, width=2)                   # sword up-right
        d.hair([(25.3, 17), (29.2, 3.5)], fill=WHITE)
        d.line([(23, 18), (27, 19)], fill=TAN)                            # cross-guard
        d.ellipse([23.5, 17, 25.5, 19.5], fill=BROWN)
    else:
        d.line([(22, 10), (25, 6), (26, 3)], fill=bone, width=2)
        d.line([(27, 2), (13, 0)], fill=GRAY, width=2)                    # sword raised overhead
        d.hair([(27, 1.4), (12, -0.2)], fill=WHITE)
        d.line([(25, 0), (27, 4)], fill=TAN)
    # skull
    d.ellipse([12, 1, 20, 9], fill=bone)
    d.rectangle([13, 7, 19, 9], fill=bone)
    arc(d, [12, 1, 20, 9], 300, 360, KHAKI)
    eye = DRED if pose == 1 else BLACK
    d.ellipse([12.6, 3.6, 14.8, 5.9], fill=eye)
    d.ellipse([16.8, 3.6, 19, 5.9], fill=eye)
    if pose == 1:
        d.dot(13.6, 4.5, TAN)
        d.dot(17.8, 4.5, TAN)                                             # glowing pupils
    d.polygon([(15.5, 6), (16.5, 6), (16, 7.2)], fill=BLACK)              # nose
    d.hair([(13, 8.2), (19, 8.2)], fill=DGRAY)
    for x in (13.5, 15, 16.5, 18):
        d.hair([(x, 7.8), (x, 9)], fill=DGRAY)                            # teeth
    d.ellipse([13, 1.6, 15, 3], fill=WHITE)
    return finish(im)


def spr_hurt(src):
    return np.where(src == TRANSP, TRANSP, WHITE)


def spr_key():
    im, d = _spr()
    d.d.ellipse(d.box([0, 12, 15, 27]), outline=TAN, width=5 * R)
    d.d.arc(d.box([0.5, 12.5, 14.5, 26.5]), 190, 280, fill=CREAM, width=2)    # lit rim
    d.d.ellipse(d.box([2.2, 14.2, 12.8, 24.8]), outline=BROWN, width=1)
    d.rectangle([14, 17, 31, 22], fill=TAN)
    d.hair([(14, 17), (31, 17)], fill=CREAM)
    d.hair([(14, 18), (31, 18)], fill=KHAKI)
    d.rectangle([19, 22, 22, 30], fill=TAN)
    d.rectangle([26, 22, 29, 28], fill=TAN)
    d.hair([(15, 22.5), (31, 22.5)], fill=BROWN)
    d.hair([(20.5, 23), (20.5, 30)], fill=KHAKI)
    d.hair([(27.5, 23), (27.5, 28)], fill=KHAKI)
    d.ellipse([3.5, 12.5, 5, 14], fill=WHITE)
    d.dot(16.5, 18, WHITE)
    return finish(im)


def spr_bat(pose):
    im, d = _spr()
    tip = 4 if pose == 0 else 0
    lw = [(15, 15), (9, 10 + tip), (2, 8 + tip), (4, 15 + tip / 2), (7, 13 + tip / 2), (9, 18), (12, 16)]
    rw = [(31 - x, y) for (x, y) in lw]
    for w in (lw, rw):
        d.polygon(w, fill=BROWN, outline=DRED)
        d.line([w[0], w[2]], fill=TAN)                                     # finger bones
        d.line([w[0], w[4]], fill=TAN)
        d.hair([w[0], w[6]], fill=DRED)
        d.hair([w[1], ((w[1][0] + w[3][0]) / 2, (w[1][1] + w[3][1]) / 2 + 1)], fill=DRED)   # membrane fold
    d.ellipse([12, 11, 19, 21], fill=DRED, outline=BLACK)                 # body
    d.ellipse([13, 13, 18, 20], fill=BROWN)
    for y in (15.5, 17.5, 19):
        d.hair([(14, y), (17, y)], fill=DRED)                             # fur
    d.polygon([(12, 12), (13, 8), (14, 12)], fill=DRED)                   # ears
    d.polygon([(17, 12), (18, 8), (19, 12)], fill=DRED)
    d.hair([(13, 9.5), (13.4, 11.5)], fill=TAN)
    d.hair([(18, 9.5), (18.4, 11.5)], fill=TAN)
    eye = CREAM if pose == 0 else LGREEN
    d.ellipse([13.3, 13.3, 15, 15], fill=eye)
    d.ellipse([16.5, 13.3, 18.2, 15], fill=eye)
    d.dot(14.3, 14, BLACK)
    d.dot(17.3, 14, BLACK)
    if pose == 1:
        d.polygon([(14, 17.5), (15, 17.5), (14.5, 19.2)], fill=WHITE)      # fangs
        d.polygon([(16.5, 17.5), (17.5, 17.5), (17, 19.2)], fill=WHITE)
        d.hair([(14.5, 17.2), (17, 17.2)], fill=BLACK)
    return finish(im)


def spr_ghost(pose):
    im, d = _spr()
    body = [(8, 12), (9, 6), (13, 2), (19, 2), (23, 6), (24, 12), (26, 22), (27, 29),
            (24, 26), (21, 30), (18, 26), (15, 30), (12, 26), (9, 30), (5, 29), (6, 22)]
    d.polygon(body, fill=PSKY, outline=SKY)
    d.polygon([(10, 14), (22, 14), (24, 24), (8, 24)], fill=WHITE)
    n = noise2(SN, SN, 3 * R, 351)
    for y in range(SN):                                                   # wispy translucent folds
        for x in range(SN):
            c = im.getpixel((x, y))
            if c in (PSKY, WHITE) and n[y, x] > 0.68:
                im.putpixel((x, y), SKY if c == PSKY else PSKY)
    for x0 in (10, 14, 18, 22):                                           # trailing streaks
        d.hair([(x0, 22), (x0 - 1, 28)], fill=PSKY)
    if pose == 0:
        d.line([(8, 14), (3, 20)], fill=PSKY, width=2)
        d.line([(24, 14), (29, 20)], fill=PSKY, width=2)
        d.ellipse([12, 6, 15, 10], fill=BLACK)
        d.ellipse([17, 6, 20, 10], fill=BLACK)
        d.dot(13, 7, NAVY)
        d.dot(18, 7, NAVY)
        d.ellipse([14, 12, 18, 15], fill=NAVY)
        d.ellipse([14.7, 12.7, 17.3, 14.5], fill=BLACK)
    else:
        d.line([(8, 12), (1, 6)], fill=PSKY, width=2)                    # claws up
        d.line([(24, 12), (31, 6)], fill=PSKY, width=2)
        for (x, y) in ((0, 5), (1, 3.5), (2.3, 3.4), (31, 5), (30, 3.5), (28.7, 3.4)):
            d.hair([(x, y), (x + 0.4, y - 1.2)], fill=WHITE)
        d.ellipse([12, 6, 15, 10], fill=DRED)
        d.ellipse([17, 6, 20, 10], fill=DRED)
        d.dot(13.4, 7.5, TAN)
        d.dot(18.4, 7.5, TAN)
        d.ellipse([13, 12, 19, 18], fill=BLACK)                           # wailing mouth
        d.ellipse([14.5, 15.5, 17.5, 18], fill=DRED)
    return finish(im)


def spr_chest():
    im, d = _spr()
    n = noise2(SN, SN, 2 * R, 374)
    d.rectangle([3, 15, 28, 31], fill=BROWN, outline=DRED)
    d.pieslice([3, 6, 28, 24], 180, 360, fill=TAN, outline=DRED)
    for y in range(6 * R, 32 * R):                                        # wood grain
        for x in range(3 * R, 29 * R):
            c = im.getpixel((x, y))
            if c in (BROWN, TAN) and abs(math.sin(y * 0.9 + n[y, x] * 5)) < 0.18:
                im.putpixel((x, y), DRED if c == BROWN else BROWN)
    d.rectangle([3, 15, 28, 16], fill=DRED)
    d.hair([(4, 14.6), (27, 14.6)], fill=CREAM)
    for y in (20, 25):
        d.line([(4, y), (27, y)], fill=DRED)
        d.hair([(4, y - 0.5), (27, y - 0.5)], fill=TAN)
    for x in (6, 25):                                                     # iron bands, rivets
        d.line([(x, 9), (x, 30)], fill=GRAY)
        d.hair([(x - 0.5, 9), (x - 0.5, 30)], fill=WHITE)
        for y in (12, 18, 23, 28):
            d.dot(x + 0.5, y, DGRAY)
    d.rectangle([13, 14, 18, 20], fill=CREAM, outline=KHAKI)              # lock plate
    d.ellipse([15, 16, 16.5, 17.5], fill=BLACK)
    d.polygon([(15.3, 17), (16.2, 17), (16.2, 19), (15.3, 19)], fill=BLACK)
    d.hair([(8, 9.5), (11, 7.6)], fill=CREAM)
    return finish(im)


def spr_merchant():
    im, d = _spr()
    d.polygon([(10, 10), (22, 10), (26, 31), (6, 31)], fill=BLUE, outline=NAVY)     # robe
    for k, x in enumerate((9, 12, 20, 23)):                                       # folds
        d.hair([(16 + (x - 16) * 0.6, 13), (x, 31)], fill=NAVY if k % 2 else SKY)
    d.line([(16, 12), (16, 31)], fill=NAVY)
    d.rectangle([7, 30, 25, 31], fill=NAVY)                                       # hem
    d.hair([(9, 20), (23, 20)], fill=BROWN)                                       # belt
    d.rectangle([15, 19.5, 16.5, 21], fill=TAN)
    d.polygon([(9, 13), (6, 22), (9, 23), (12, 15)], fill=BLUE, outline=NAVY)      # sleeves
    d.polygon([(23, 13), (26, 22), (23, 23), (20, 15)], fill=BLUE, outline=NAVY)
    d.ellipse([10, 1, 22, 14], fill=BLUE, outline=NAVY)                           # hood
    arc(d, [10.5, 1.5, 21.5, 13.5], 200, 300, SKY)
    d.ellipse([12, 3.5, 20, 13], fill=NAVY)                                      # hood shadow
    d.ellipse([12.5, 5, 19.5, 13], fill=TAN)                                      # face
    arc(d, [12.5, 5, 19.5, 13], 270, 360, KHAKI)
    d.hair([(13, 5.6), (19, 5.6)], fill=BROWN)                                    # shadow under the hood
    d.ellipse([14.1, 7.9, 15, 8.7], fill=BLACK)
    d.ellipse([17, 7.9, 17.9, 8.7], fill=BLACK)
    d.hair([(13.6, 7.1), (15.2, 7.1)], fill=WHITE)                                # bushy brows
    d.hair([(16.8, 7.1), (18.4, 7.1)], fill=WHITE)
    d.polygon([(15.5, 9), (16.5, 9), (16, 10.3)], fill=BROWN)                     # nose
    d.line([(14, 11), (17, 11)], fill=WHITE)                                      # beard
    d.polygon([(13.5, 11.5), (18.5, 11.5), (16, 16.5)], fill=WHITE)
    for x in (15, 16, 17):
        d.hair([(x, 12), (16 + (x - 16) * 0.3, 15.5)], fill=GRAY)
    d.rectangle([24, 22, 28, 27], fill=TAN, outline=BROWN)                        # lantern
    d.ellipse([24.8, 22.8, 27.2, 26.4], fill=CREAM)
    d.ellipse([25.6, 23.6, 26.6, 25.4], fill=WHITE)
    d.hair([(26, 22), (26, 27)], fill=BROWN)
    d.line([(26, 21), (25, 18)], fill=DGRAY)
    d.rectangle([4, 18, 9, 24], fill=BROWN, outline=DRED)                         # pack
    d.hair([(4.5, 20), (8.5, 20)], fill=TAN)
    d.dot(6.5, 21, CREAM)
    d.ellipse([6, 22, 9, 25], fill=CREAM)                                         # hand
    d.hair([(7, 23), (8.5, 23)], fill=KHAKI)
    return finish(im)


def spr_spider(pose):
    im, d = _spr()
    lift = 0 if pose == 0 else -3
    for side in (-1, 1):                                        # 4 legs a side
        for k, (kx, ky) in enumerate([(5, 14), (8, 10), (9, 22), (6, 27)]):
            x0 = 16 + side * 4
            knee = (16 + side * (kx + 5), ky - 6 + lift * (k < 2))
            foot = (16 + side * (kx + 10), 31 if k >= 2 else ky + 6)
            d.line([(x0, 20), knee, foot], fill=BLACK, width=2)
            d.hair([(x0, 19.6), (knee[0], knee[1] - 0.4)], fill=DGRAY)
            d.hair([(knee[0], knee[1] - 0.4), ((knee[0] + foot[0]) / 2, (knee[1] + foot[1]) / 2 - 0.4)], fill=DGRAY)
            d.dot(knee[0], knee[1] - 0.5, GRAY)                 # joints
    d.ellipse([9, 15, 23, 30], fill=DGRAY, outline=BLACK)       # abdomen
    n = noise2(SN, SN, 1.5 * R, 414)
    for y in range(15 * R, 31 * R):                             # bristles
        for x in range(9 * R, 24 * R):
            if im.getpixel((x, y)) == DGRAY and n[y, x] > 0.7:
                im.putpixel((x, y), BLACK)
    d.ellipse([12, 18, 20, 27], fill=DRED)                      # hourglass marking
    d.polygon([(13.5, 19.5), (18.5, 19.5), (16, 22.5), (18.5, 25.5), (13.5, 25.5), (16, 22.5)], fill=BROWN)
    d.hair([(16, 19), (16, 26)], fill=TAN)
    d.ellipse([11, 9 + lift, 21, 18 + lift], fill=BLACK)        # head
    arc(d, [11.5, 9.5 + lift, 20.5, 17.5 + lift], 200, 320, DGRAY)
    ec = LGREEN if pose == 0 else WHITE
    for ex, ey in ((13, 12), (15, 11.4), (17, 11.4), (19, 12), (14.2, 13.6), (17.8, 13.6)):
        d.ellipse([ex - 0.6, ey + lift - 0.6, ex + 0.6, ey + lift + 0.6], fill=ec)   # a cluster of eyes
    d.line([(14, 18 + lift), (13, 21 + lift)], fill=CREAM)      # fangs
    d.line([(18, 18 + lift), (19, 21 + lift)], fill=CREAM)
    if pose == 1:
        d.dot(13, 21.6 + lift, LGREEN)
        d.dot(19, 21.6 + lift, LGREEN)                          # venom
    return finish(im)


def spr_lich(pose):
    im, d = _spr()
    d.polygon([(9, 11), (23, 11), (29, 31), (3, 31)], fill=NAVY, outline=BLACK)      # robe
    for x in (6, 10, 22, 26):
        d.hair([(16 + (x - 16) * 0.45, 13), (x, 30)], fill=BLUE if x < 16 else BLACK)
    d.polygon([(13, 11), (19, 11), (17, 31), (15, 31)], fill=DRED)                   # sash
    for y in (15, 20, 25):
        d.hair([(13.6 + (y - 11) * 0.07, y), (18.4 - (y - 11) * 0.07, y)], fill=TAN)   # gold trim
    d.hair([(16, 12), (16, 30)], fill=BROWN)
    d.line([(4, 30), (28, 30)], fill=KHAKI)
    d.polygon([(9, 3), (12, 0), (14, 3), (16, 0), (18, 3), (20, 0), (23, 3), (22, 6), (10, 6)],
              fill=TAN, outline=BROWN)                                               # crown
    d.hair([(10, 5), (22, 5)], fill=CREAM)
    d.ellipse([15.3, 1.3, 16.7, 2.8], fill=LGREEN)
    d.ellipse([11, 3.5, 12.4, 4.9], fill=DRED)
    d.ellipse([19.6, 3.5, 21, 4.9], fill=BLUE)
    d.ellipse([11, 4, 21, 13], fill=GRAY)                                            # skull
    d.ellipse([12, 4, 19, 10], fill=WHITE)
    arc(d, [11, 4, 21, 13], 0, 90, DGRAY)
    d.ellipse([11.8, 6.8, 14.6, 9.4], fill=BLACK)                                    # sockets
    d.ellipse([17.4, 6.8, 20.2, 9.4], fill=BLACK)
    gl = LGREEN if pose == 0 else WHITE
    d.ellipse([12.7, 7.6, 13.7, 8.6], fill=gl)                                       # glowing eyes
    d.ellipse([18.3, 7.6, 19.3, 8.6], fill=gl)
    d.polygon([(15.6, 9.6), (16.6, 9.6), (16.1, 10.8)], fill=BLACK)
    d.hair([(13.5, 12), (18.5, 12)], fill=DGRAY)
    for x in (14, 15.2, 16.4, 17.6):
        d.hair([(x, 11.4), (x, 12.6)], fill=BLACK)
    if pose == 0:
        d.line([(9, 13), (5, 21)], fill=NAVY, width=3)
        d.line([(23, 13), (27, 21)], fill=NAVY, width=3)
        d.line([(27, 4), (27, 31)], fill=BROWN, width=2)                             # staff
        d.hair([(26.6, 5), (26.6, 31)], fill=TAN)
        d.ellipse([24, 0, 30, 6], fill=LGREEN, outline=GREEN)
        d.ellipse([25.2, 1, 27.6, 3.4], fill=WHITE)
        for (x, y) in ((4, 22), (6, 22), (26, 22)):
            d.ellipse([x - 0.7, y - 0.5, x + 0.7, y + 0.9], fill=CREAM)              # bony fingers
    else:
        d.line([(9, 13), (2, 4)], fill=NAVY, width=3)                                # arms raised
        d.line([(23, 13), (30, 4)], fill=NAVY, width=3)
        for (x, y) in ((1, 3), (2, 2), (30, 2), (31, 3)):
            d.ellipse([x - 0.6, y - 0.6, x + 0.6, y + 0.6], fill=CREAM)
        for (x, y) in [(5, 0), (16, -1), (27, 0), (3, 8), (29, 8)]:                  # green fire
            d.ellipse([x - 2, y, x + 2, y + 4], fill=LGREEN, outline=GREEN)
            d.ellipse([x - 0.8, y + 1.5, x + 0.8, y + 3.5], fill=WHITE)
    return finish(im)


def spr_crown():
    im, d = _spr()
    d.ellipse([4, 26, 28, 31], fill=DRED)                                            # cushion
    d.ellipse([5, 26.5, 27, 29.5], fill=DGRAY)
    d.polygon([(4, 27), (4, 12), (10, 19), (16, 9), (22, 19), (28, 12), (28, 27)], fill=TAN, outline=BROWN)
    for (x, y) in ((4, 12), (16, 9), (28, 12)):
        d.ellipse([x - 1, y - 1.2, x + 1, y + 0.8], fill=CREAM, outline=BROWN)    # finials
    d.hair([(5, 13.5), (9.5, 19)], fill=CREAM)
    d.hair([(16, 10.5), (11, 19)], fill=CREAM)
    d.rectangle([4, 23, 28, 27], fill=CREAM, outline=BROWN)
    d.hair([(5, 25), (27, 25)], fill=KHAKI)
    for x, c in ((9, DRED), (16, LGREEN), (23, BLUE)):
        d.ellipse([x - 2, 23, x + 2, 27], fill=c, outline=BROWN)
        d.ellipse([x - 1.2, 23.6, x - 0.2, 24.6], fill=WHITE)
    d.dot(8, 15, WHITE)
    d.dot(20, 16, WHITE)
    return finish(im)


def spr_slime(pose):
    im, d = _spr()
    box = [3, 14, 28, 31] if pose == 0 else [7, 4, 24, 31]                          # rears up
    d.ellipse(box, fill=GREEN, outline=DGREEN)
    x0, y0, x1, y1 = box
    d.ellipse([x0 + 3, y0 + 2, x1 - 8, y0 + (y1 - y0) // 2], fill=LGREEN)          # sheen
    d.ellipse([x0 + 4, y0 + 3, x0 + 8, y0 + 5], fill=PSKY)
    d.rectangle([x0 + 1, 29, x1 - 1, 31], fill=DGREEN)
    d.hair([(x0 + 2, 28.6), (x1 - 2, 28.6)], fill=GREEN)
    ey = y0 + (y1 - y0) // 3 + 2
    for ex in (13, 19):
        d.ellipse([ex - 2, ey - 2, ex + 2, ey + 2], fill=WHITE, outline=DGREEN)
        d.ellipse([ex - 0.8, ey - 0.6, ex + 0.8, ey + 1], fill=BLACK)
        d.dot(ex - 0.6, ey - 0.6, WHITE)
    if pose == 1:
        d.ellipse([12, ey + 5, 19, ey + 11], fill=BLACK)                            # open maw
        d.ellipse([13, ey + 8, 18, ey + 11], fill=DRED)
        for (x, y) in ((15, 0), (16.5, 2), (12, 1)):                                # acid drops
            d.ellipse([x - 0.6, y - 0.4, x + 0.6, y + 1.2], fill=LGREEN)
    for (x, y, r_) in ((6, 26, 1), (25, 24, 0.8), (10, 28.5, 0.7), (21, 27, 1.2)):     # bubbles
        d.d.ellipse(d.box([x - r_, y - r_, x + r_, y + r_]), outline=DGREEN, width=1)
        d.dot(x - r_ / 2, y - r_ / 2, LGREEN)
    return finish(im)


def spr_golem(pose):
    im, d = _spr()
    rock, lit, dark = BROWN, TAN, DRED
    d.rectangle([10, 22, 14, 31], fill=rock, outline=dark)                    # legs
    d.rectangle([18, 22, 22, 31], fill=rock, outline=dark)
    d.polygon([(7, 9), (25, 9), (23, 24), (9, 24)], fill=rock, outline=dark)   # torso
    if pose == 0:
        d.rectangle([2, 10, 7, 23], fill=rock, outline=dark)                  # arms down
        d.rectangle([25, 10, 30, 23], fill=rock, outline=dark)
        d.rectangle([1, 22, 8, 27], fill=rock, outline=dark)                  # fists
        d.rectangle([24, 22, 31, 27], fill=rock, outline=dark)
    else:
        d.rectangle([2, 0, 7, 11], fill=rock, outline=dark)                   # arms up
        d.rectangle([25, 0, 30, 11], fill=rock, outline=dark)
        d.rectangle([0, 0, 31, 4], fill=GRAY, outline=DGRAY)                  # boulder overhead
    d.rectangle([12, 3 if pose == 0 else 5, 20, 10], fill=rock, outline=dark)   # head
    n = noise2(SN, SN, 2 * R, 880)
    n3 = noise2(SN, SN, 1 * R, 881)
    for y in range(SN):                                                       # stone texture
        for x in range(SN):
            c = im.getpixel((x, y))
            if c == rock:
                v = 0.35 + 0.35 * n[y, x] + 0.15 * n3[y, x]          # mostly flat: stands out from the rock
                im.putpixel((x, y), TAN if v > 0.74 else DRED if v < 0.36 else BROWN)
            elif c == GRAY:
                im.putpixel((x, y), pick([DGRAY, GRAY, GRAY, WHITE], 0.2 + 0.6 * n[y, x], x, y))
    d.hair([(9, 10), (23, 10)], fill=lit)
    d.hair([(12, 14), (15, 18), (13, 22)], fill=BLACK)                        # cracks
    d.hair([(20, 12), (18, 17), (19.5, 20)], fill=BLACK)
    d.hair([(11, 25), (12.5, 29)], fill=dark)
    d.polygon([(13, 15), (19, 15), (16, 19.5)], fill=BLUE, outline=NAVY)      # crystal heart
    d.polygon([(14, 15.5), (16, 15.5), (16, 18)], fill=SKY)
    d.dot(15, 16, WHITE)
    ey = 6 if pose == 0 else 8
    for ex in (14, 18):
        d.ellipse([ex - 0.9, ey - 0.4, ex + 0.9, ey + 1], fill=LGREEN if pose == 0 else CREAM)
    d.hair([(13, ey - 0.9), (15.5, ey - 0.3)], fill=BLACK)                   # brow
    d.hair([(19, ey - 0.9), (16.5, ey - 0.3)], fill=BLACK)
    return finish(im)


def spr_tree():
    im, d = _spr()
    d.rectangle([13, 18, 18, 31], fill=BROWN, outline=DRED)                  # trunk
    for x in (14, 15.5, 17):
        d.hair([(x, 19), (x + 0.3, 30)], fill=TAN if x < 15 else DRED)        # bark
    d.polygon([(12, 31), (19, 31), (21, 29), (10, 29)], fill=DRED)            # roots
    n = noise2(SN, SN, 4 * R, 91)
    n3 = noise2(SN, SN, 1.2 * R, 92)
    for (cx, cy, r_) in ((16, 9, 9), (9, 13, 7), (23, 13, 7), (16, 16, 7), (12, 6, 5), (21, 6, 5)):
        for y in range(SN):
            for x in range(SN):
                xs, ys = (x + 0.5) / R, (y + 0.5) / R
                if (xs - cx) ** 2 + (ys - cy) ** 2 <= r_ * r_ + 0.5:
                    v = 0.25 + 0.5 * n[y, x] + 0.2 * n3[y, x] - 0.25 * ((ys - cy) / r_) + 0.15 * ((cx - xs) / r_)
                    im.putpixel((x, y), pick([DGREEN, DGREEN, GREEN, LGREEN], v, x, y))
    for (x, y) in ((10, 10), (20, 8), (15, 14), (24, 14), (8, 15)):          # apples
        d.ellipse([x - 0.9, y - 0.9, x + 0.9, y + 0.9], fill=DRED)
        d.dot(x - 0.4, y - 0.4, TAN)
    return finish(im)


def spr_column():
    im, d = _spr()
    d.rectangle([10, 0, 21, 3], fill=GRAY, outline=DGRAY)                     # capital
    d.hair([(10.5, 0.3), (21, 0.3)], fill=WHITE)
    arc(d, [9, 1, 12, 4], 90, 360, DGRAY)                                     # volutes
    arc(d, [19, 1, 22, 4], 180, 450, DGRAY)
    d.rectangle([11, 4, 20, 5], fill=WHITE)
    n = noise2(SN, SN, 2 * R, 954)
    for y in range(6 * R, 28 * R):
        for x in range(12 * R, 20 * R):
            f = (x - 12 * R) % (3 * R)                                         # fluting, 1-texel shading
            c = [WHITE, WHITE, GRAY, GRAY, DGRAY, GRAY][f] if x < 18 * R else (DGRAY if f < 4 else BLACK)
            if n[y, x] > 0.75 and c != BLACK:
                c = DGRAY if c != DGRAY else BLACK                             # weathering
            im.putpixel((x, y), c)
    d.rectangle([10, 28, 21, 29], fill=GRAY)                                  # base
    d.hair([(10, 28), (21, 28)], fill=WHITE)
    d.rectangle([9, 30, 22, 31], fill=DGRAY)
    d.hair([(13.5, 11), (14.5, 14)], fill=BLACK)                              # crack
    return finish(im)


def spr_statue():
    im, d = _spr()
    n = noise2(SN, SN, 2 * R, 968)
    d.rectangle([8, 24, 23, 31], fill=GRAY, outline=DGRAY)                    # plinth
    d.hair([(9, 25), (22, 25)], fill=WHITE)
    d.hair([(9, 28), (22, 28)], fill=DGRAY)
    d.polygon([(11, 9), (20, 9), (22, 23), (9, 23)], fill=GRAY, outline=DGRAY)   # robe
    for x in (12.5, 15, 17.5):
        d.hair([(x + 0.5, 10), (x - 0.5 + (x - 15) * 0.3, 22.5)], fill=DGRAY)   # folds
        d.hair([(x + 1, 10), (x + (x - 15) * 0.3, 22.5)], fill=WHITE)
    d.line([(20, 10), (24, 3)], fill=GRAY, width=2)                           # raised sword arm
    d.line([(24, 3), (26, 0)], fill=WHITE)
    d.ellipse([13, 2, 18, 8], fill=GRAY, outline=DGRAY)                       # head
    d.polygon([(12, 1), (14, 3), (16, 0), (18, 3), (20, 1), (19, 4), (13, 4)], fill=KHAKI)   # crown
    d.ellipse([13.8, 4.6, 15, 5.8], fill=DGRAY)
    d.ellipse([16.4, 4.6, 17.6, 5.8], fill=DGRAY)
    d.hair([(14.5, 7), (16.5, 7)], fill=DGRAY)
    for y in range(SN):                                                       # weathered stone
        for x in range(SN):
            c = im.getpixel((x, y))
            if c == GRAY and n[y, x] > 0.72:
                im.putpixel((x, y), DGREEN if n[y, x] > 0.82 and y > 22 * R else DGRAY)
    return finish(im)


def spr_barrel():
    im, d = _spr()
    for y in range(8 * R, SN):
        ys = (y + 0.5) / R
        bulge = 2 * math.sin((ys - 8) / 24 * math.pi)
        for x in range(SN):
            xs = (x + 0.5) / R
            if not (8 - bulge <= xs < 24 + bulge):
                continue
            u = (xs - 8 + bulge) / (16 + 2 * bulge)                             # around the curve
            c = pick([DRED, BROWN, TAN], 0.15 + 0.6 * math.sin(u * math.pi) - (0.3 if u > 0.78 else 0), x, y)
            if (u * 5) % 1 < 0.06:
                c = DRED                                                         # stave joints
            im.putpixel((x, y), c)
    for y in (11, 20, 29):                                                       # iron hoops
        d.line([(7, y), (24, y)], fill=DGRAY)
        d.hair([(7, y - 0.3), (24, y - 0.3)], fill=GRAY)
        d.dot(10, y, WHITE)
    d.ellipse([8, 5, 23, 11], fill=BROWN, outline=DRED)                       # lid
    for y_ in (7, 8.5):
        d.hair([(10, y_), (21, y_)], fill=DRED)
    arc(d, [8, 5, 23, 11], 180, 260, TAN)
    return finish(im)


def spr_grave():
    im, d = _spr()
    n = noise2(SN, SN, 4 * R, 93)
    n3 = noise2(SN, SN, 1.2 * R, 94)
    d.rectangle([9, 10, 22, 29], fill=GRAY)
    d.ellipse([9, 4, 22, 17], fill=GRAY)
    for y in range(SN):
        for x in range(SN):
            if im.getpixel((x, y)) == GRAY:
                im.putpixel((x, y), pick([DGRAY, GRAY, GRAY, WHITE],
                                         0.2 + 0.5 * n[y, x] + 0.2 * n3[y, x] - (0.3 if x > 19.5 * R else 0), x, y))
    d.line([(15.5, 8.5), (15.5, 17.5)], fill=DGRAY, width=2)                 # carved cross
    d.line([(12, 11.5), (19, 11.5)], fill=DGRAY, width=2)
    d.hair([(16.3, 9), (16.3, 17)], fill=WHITE)
    d.hair([(12, 12.3), (19, 12.3)], fill=WHITE)
    for y in (20.5, 22.5, 24.5):                                              # inscription
        for x in range(11, 21):
            if (x * 5 + int(y) * 3) % 4:
                d.hair([(x, y), (x + 0.6, y)], fill=DGRAY)
    d.rectangle([6, 29, 25, 31], fill=DGREEN)                                 # grass at the foot
    for x in range(6, 26):
        h = 0.8 + ((x * 7) % 3) * 0.6
        d.hair([(x + 0.3, 29), (x + 0.6, 29 - h)], fill=GREEN if x % 3 else LGREEN)
    return finish(im)


def spr_candles():
    im, d = _spr()
    d.polygon([(11, 31), (20, 31), (17, 27), (14, 27)], fill=TAN, outline=BROWN)   # foot
    d.hair([(12, 30.5), (19, 30.5)], fill=CREAM)
    d.line([(15, 12), (15, 27)], fill=TAN, width=2)                           # stem
    d.hair([(15, 12), (15, 27)], fill=CREAM)
    for y in (17, 22):
        d.ellipse([14, y - 0.8, 17, y + 0.8], fill=TAN, outline=BROWN)        # knops
    d.line([(6, 14), (25, 14)], fill=TAN)                                     # arms
    d.hair([(6, 13.6), (25, 13.6)], fill=CREAM)
    for x in (6, 15, 25):
        d.line([(x, 14), (x, 11)], fill=TAN)
        d.ellipse([x - 1.6, 10, x + 1.6, 11.6], fill=TAN, outline=BROWN)     # drip pans
        d.rectangle([x - 1, 5, x + 1, 10], fill=CREAM)                        # candles
        d.hair([(x + 0.8, 5), (x + 0.8, 10)], fill=KHAKI)
        d.hair([(x - 0.8, 5.5), (x - 0.8, 7.5)], fill=WHITE)                  # wax drip
        d.ellipse([x - 1.2, -0.2, x + 1.2, 4.2], fill=DRED)                   # flames
        d.ellipse([x - 0.9, 0.6, x + 0.9, 4], fill=TAN)
        d.ellipse([x - 0.5, 1.8, x + 0.5, 3.8], fill=WHITE)
        d.hair([(x, 4), (x, 5)], fill=BLACK)                                  # wick
    return finish(im)


def spr_cart():
    im, d = _spr()
    d.polygon([(4, 12), (27, 12), (25, 26), (6, 26)], fill=DGRAY, outline=BLACK)   # tub
    d.line([(5, 13), (26, 13)], fill=GRAY)
    d.hair([(5, 12.6), (26, 12.6)], fill=WHITE)
    for x in (9, 16, 22):
        d.line([(x, 14), (x, 25)], fill=BLACK)
        d.hair([(x + 0.6, 14), (x + 0.6, 25)], fill=GRAY)
        for y in (16, 23):
            d.dot(x + 1.3, y, GRAY)                                           # rivets
    for (x, y, c) in ((8, 9, KHAKI), (12, 7, TAN), (16, 9, BLUE), (20, 8, KHAKI), (24, 10, TAN), (14, 10, SKY)):
        d.ellipse([x - 3, y - 2, x + 3, y + 3], fill=c, outline=BROWN)        # ore load
        d.ellipse([x - 2, y - 1.4, x - 0.4, y + 0.2], fill=WHITE if c in (BLUE, SKY) else CREAM)
        d.hair([(x - 1, y + 1.5), (x + 1.5, y + 0.5)], fill=DARK[c])
    for x in (9, 22):
        d.ellipse([x - 4, 24, x + 4, 31], fill=BLACK, outline=GRAY)           # wheels
        d.d.ellipse(d.box([x - 2.5, 25.5, x + 2.5, 29.5]), outline=DGRAY, width=1)
        d.hair([(x - 3, 27.5), (x + 3, 27.5)], fill=DGRAY)                    # spokes
        d.hair([(x, 24.8), (x, 30.2)], fill=DGRAY)
        d.ellipse([x - 0.7, 27, x + 0.7, 28.4], fill=GRAY)
    return finish(im)


def spr_crystals():
    im, d = _spr()
    d.ellipse([3, 26, 28, 31], fill=DRED)                                     # rock base
    d.ellipse([5, 26.5, 22, 29], fill=BROWN)
    for (cx, h, w, c) in ((9, 18, 3, BLUE), (16, 27, 4, SKY), (23, 15, 3, BLUE), (12, 11, 2, PSKY), (20, 20, 3, SKY)):
        d.polygon([(cx - w, 29), (cx - w, 29 - h + w), (cx, 29 - h), (cx + w, 29 - h + w), (cx + w, 29)], fill=c, outline=NAVY)
        d.polygon([(cx, 29 - h), (cx + w, 29 - h + w), (cx + w, 29), (cx + 0.3, 29)], fill=DARK[c])   # shaded facet
        d.hair([(cx, 29 - h + 0.5), (cx, 29)], fill=NAVY)                     # ridge
        d.hair([(cx - w + 0.8, 29 - h + w + 0.5), (cx - w + 0.8, 27.5)], fill=WHITE if c != BLUE else PSKY)
        d.dot(cx - 0.6, 29 - h + 1, WHITE)
    return finish(im)


def spr_brazier():
    im, d = _spr()
    d.line([(10, 31), (15, 18)], fill=DGRAY, width=2)                         # tripod
    d.line([(21, 31), (16, 18)], fill=DGRAY, width=2)
    d.line([(15, 31), (15, 18)], fill=GRAY)
    d.hair([(10.5, 30.5), (15.3, 18.5)], fill=GRAY)
    d.polygon([(7, 13), (24, 13), (21, 19), (10, 19)], fill=DGRAY, outline=BLACK)  # bowl
    d.line([(8, 14), (23, 14)], fill=GRAY)
    d.hair([(9, 16.5), (22, 16.5)], fill=BLACK)
    for x in (11, 15.5, 20):
        d.dot(x, 15.5, GRAY)
    d.polygon([(9, 13), (12, 4), (14, 9), (16, 0), (18, 8), (20, 3), (22, 13)], fill=DRED)   # fire
    d.polygon([(11, 13), (13, 7), (16, 4), (19, 7), (20, 13)], fill=TAN)
    d.polygon([(13, 13), (16, 7), (18, 13)], fill=CREAM)
    d.polygon([(14.6, 13), (16, 9.5), (17, 13)], fill=WHITE)
    for (x, y) in ((11, 2), (19.5, 0.5), (14, 1.5)):                          # sparks
        d.dot(x, y, TAN)
    return finish(im)


def spr_bonepile():
    im, d = _spr()
    for (x0, y0, x1, y1) in ((4, 29, 20, 25), (10, 30, 27, 27), (7, 26, 15, 30), (18, 24, 26, 30)):
        d.line([(x0, y0), (x1, y1)], fill=CREAM, width=2)
        d.hair([(x0, y0 - 0.5), (x1, y1 - 0.5)], fill=WHITE)
        for (x, y) in ((x0, y0), (x1, y1)):                                   # knobbly ends
            d.ellipse([x - 1.2, y - 1.4, x + 0.2, y], fill=WHITE)
            d.ellipse([x - 0.2, y - 0.2, x + 1.2, y + 1.2], fill=CREAM)
    d.ellipse([12, 19, 20, 27], fill=KHAKI)                                   # skull
    d.ellipse([12.6, 19.3, 18, 24], fill=CREAM)
    d.rectangle([14, 25, 18, 28], fill=KHAKI)
    d.ellipse([13.2, 21.6, 15.2, 23.6], fill=BLACK)
    d.ellipse([16.8, 21.6, 18.8, 23.6], fill=BLACK)
    d.polygon([(15.6, 24), (16.4, 24), (16, 25)], fill=BLACK)
    for x in (14.5, 15.7, 16.9):
        d.hair([(x, 26), (x, 27.5)], fill=DGRAY)
    d.hair([(13, 20), (15, 19.6)], fill=WHITE)
    return finish(im)


# ============================================================================ people (NPCs)
def _face(d, cx, cy, skin=TAN, eyes=BLACK):
    d.ellipse([cx - 3, cy - 3, cx + 3, cy + 4], fill=skin, outline=BROWN)
    arc(d, [cx - 2.4, cy - 2.4, cx + 2.4, cy + 3.4], 200, 250, CREAM if skin != CREAM else WHITE)   # lit brow
    d.dot(cx - 1, cy + 0.2, eyes)                                             # small eyes
    d.dot(cx + 2, cy + 0.2, eyes)
    d.dot(cx - 1.5, cy + 0.2, BROWN if skin != CREAM else KHAKI)
    d.dot(cx + 2.5, cy + 0.2, BROWN if skin != CREAM else KHAKI)
    d.dot(cx + 0.5, cy + 1.7, BROWN if skin != CREAM else KHAKI)             # nose
    d.hair([(cx - 0.2, cy + 3), (cx + 1.2, cy + 3)], fill=DRED if skin != CREAM else BROWN)   # mouth


def spr_guard():
    """an old guard in a tabard, with a spear"""
    im, d = _spr()
    d.line([(25, 0), (25, 31)], fill=BROWN, width=2)                          # spear shaft
    d.hair([(24.6, 4), (24.6, 31)], fill=TAN)
    d.polygon([(23, 4), (25, -1), (27, 4)], fill=WHITE, outline=GRAY)
    d.hair([(25, 0), (25, 4)], fill=GRAY)
    d.rectangle([23.5, 4, 26.5, 5], fill=DRED)                                # pennant binding
    d.rectangle([10, 24, 13, 31], fill=DGRAY)                                 # legs
    d.rectangle([17, 24, 20, 31], fill=DGRAY)
    d.hair([(11, 25), (11, 29)], fill=GRAY)
    d.hair([(18, 25), (18, 29)], fill=GRAY)
    d.rectangle([9, 30, 13, 31], fill=BLACK)
    d.rectangle([17, 30, 21, 31], fill=BLACK)
    d.polygon([(8, 11), (22, 11), (23, 25), (7, 25)], fill=GRAY, outline=DGRAY)    # mail
    for y in range(12, 25):                                                   # mail rings
        for x in range(8, 23):
            if (x + y) % 2 == 0:
                d.dot(x + 0.5 * (y % 2), y + 0.5, DGRAY)
    d.rectangle([11, 11, 19, 25], fill=DRED, outline=BROWN)                   # tabard
    d.hair([(12, 12), (12, 24)], fill=BROWN)
    d.line([(15, 13), (15, 22)], fill=KHAKI)                                  # the keep's cross
    d.line([(12, 16), (18, 16)], fill=KHAKI)
    d.hair([(15.4, 13), (15.4, 22)], fill=CREAM)
    d.rectangle([10.5, 19.5, 19.5, 20.5], fill=BROWN)                         # belt
    d.rectangle([14.5, 19.5, 15.5, 20.5], fill=TAN)
    d.rectangle([22, 13, 24, 17], fill=TAN)                                   # hand on spear
    d.hair([(22.5, 14), (24, 14)], fill=BROWN)
    d.hair([(22.5, 15.5), (24, 15.5)], fill=BROWN)
    _face(d, 15, 7)
    d.polygon([(10, 5), (15, 0), (20, 5)], fill=GRAY, outline=DGRAY)          # helm
    d.hair([(11, 4.5), (15, 0.6)], fill=WHITE)
    d.rectangle([9.5, 4.5, 20.5, 5.5], fill=DGRAY)
    d.line([(12, 10), (18, 10)], fill=WHITE)                                  # white moustache
    d.hair([(12, 10.6), (13, 11.4)], fill=WHITE)
    d.hair([(18, 10.6), (17, 11.4)], fill=WHITE)
    d.hair([(13, 6), (14.5, 6.3)], fill=WHITE)                                # bushy brows
    d.hair([(16, 6.3), (17.5, 6)], fill=WHITE)
    return finish(im)


def spr_pilgrim():
    """Sister Mara: a hooded pilgrim with a lantern"""
    im, d = _spr()
    d.polygon([(9, 9), (21, 9), (25, 31), (5, 31)], fill=NAVY, outline=BLACK)      # robe
    for x, c in ((8, BLUE), (11, BLUE), (19, BLACK), (22, BLACK)):                # folds
        d.hair([(15 + (x - 15) * 0.5, 12), (x, 31)], fill=c)
    d.line([(15, 12), (13, 31)], fill=BLUE)
    d.rectangle([6, 30, 24, 31], fill=BLACK)
    d.hair([(9, 19), (21, 19)], fill=GRAY)                                    # rope belt
    d.line([(12, 19), (11, 24)], fill=GRAY)
    d.ellipse([10.3, 23.5, 11.7, 25], fill=KHAKI)                             # tassel
    d.ellipse([9, 1, 21, 13], fill=NAVY, outline=BLACK)                       # hood
    arc(d, [9.6, 1.6, 20.4, 12.4], 190, 290, BLUE)
    d.ellipse([10.5, 2.8, 19.5, 13], fill=BLACK)
    d.ellipse([11.2, 3.4, 18.8, 12.6], fill=NAVY)                             # hood lining
    _face(d, 15, 7, TAN)
    d.hair([(12, 4.8), (18, 4.8)], fill=GRAY)                                 # wimple edge
    d.line([(12, 15), (18, 15)], fill=GRAY)                                   # collar
    d.hair([(12, 14.5), (18, 14.5)], fill=WHITE)
    d.ellipse([14.3, 15.8, 15.7, 17.4], fill=KHAKI)                           # pendant
    d.line([(20, 16), (24, 20)], fill=NAVY, width=2)                          # arm
    d.ellipse([23.6, 19.2, 25.6, 21], fill=CREAM)                             # hand
    d.line([(25, 20), (25, 22)], fill=DGRAY)
    d.rectangle([23, 22, 27, 27], fill=TAN, outline=BROWN)                    # lantern
    d.ellipse([23.8, 22.8, 26.2, 26.4], fill=CREAM)
    d.ellipse([24.6, 23.6, 25.6, 25.4], fill=WHITE)
    d.hair([(25, 22), (25, 27)], fill=BROWN)
    d.rectangle([22.5, 21.5, 27.5, 22], fill=BROWN)
    return finish(im)


def spr_miner():
    """Brom the dwarf: helmet lamp, big beard, pickaxe"""
    im, d = _spr()
    d.line([(4, 12), (10, 30)], fill=BROWN, width=2)                          # pickaxe
    d.hair([(3.6, 12.5), (9.6, 30)], fill=TAN)
    d.polygon([(0, 13), (4, 10), (9, 12), (4, 13)], fill=GRAY, outline=DGRAY)
    d.hair([(1, 12.6), (4, 10.6), (8, 11.8)], fill=WHITE)
    d.rectangle([9, 26, 14, 31], fill=DRED)                                   # boots
    d.rectangle([17, 26, 22, 31], fill=DRED)
    d.hair([(9, 27), (14, 27)], fill=BROWN)
    d.hair([(17, 27), (22, 27)], fill=BROWN)
    d.ellipse([7, 13, 24, 29], fill=BROWN, outline=DRED)                      # stout body
    arc(d, [7.6, 13.6, 23.4, 28.4], 160, 250, TAN)
    for x in (10, 13, 18, 21):
        d.hair([(x, 17), (x - 0.5 + (x - 15.5) * 0.1, 27)], fill=DRED)        # jerkin seams
    d.rectangle([8, 22, 23, 24], fill=DRED)                                   # belt
    d.rectangle([14, 22, 17, 24], fill=KHAKI, outline=TAN)                    # buckle
    d.rectangle([15, 22.8, 16, 23.2], fill=DRED)
    d.ellipse([19.5, 23.5, 22.5, 27], fill=TAN, outline=BROWN)                # pouch
    _face(d, 15, 10)
    d.polygon([(10, 11), (21, 11), (19, 21), (15, 23), (12, 21)], fill=KHAKI, outline=TAN)   # beard
    for x in (12.5, 14, 15.5, 17, 18.5):                                      # beard strands
        d.hair([(x, 12.5), (15 + (x - 15.5) * 0.6, 21)], fill=TAN)
    d.hair([(12, 13), (14.5, 12.3)], fill=CREAM)                              # moustache
    d.hair([(16.5, 12.3), (19, 13)], fill=CREAM)
    d.ellipse([9, 2, 22, 9], fill=KHAKI, outline=BROWN)                       # helmet
    arc(d, [9.6, 2.6, 21.4, 8.4], 190, 270, CREAM)
    d.rectangle([9, 7, 22, 8], fill=BROWN)
    d.hair([(9.5, 7.3), (22, 7.3)], fill=TAN)
    d.ellipse([13, 2, 18, 6], fill=CREAM, outline=TAN)                        # lamp
    d.ellipse([14.2, 2.8, 16.4, 5], fill=WHITE)
    d.dot(15, 3, WHITE)
    return finish(im)


def spr_ghost_knight():
    """Sir Cedric: the pale ghost of a knight, sword point down"""
    im, d = _spr()
    d.polygon([(9, 10), (22, 10), (24, 24), (20, 31), (11, 31), (7, 24)], fill=SKY, outline=BLUE)   # body
    n = noise2(SN, SN, 3 * R, 377)
    for y in range(20 * R, SN):                                               # dissolving below
        for x in range(SN):
            c = im.getpixel((x, y))
            if c in (SKY, BLUE) and n[y, x] > 0.75 - (y - 20 * R) / (12 * R) * 0.35:
                im.putpixel((x, y), TRANSP if n[y, x] > 0.86 else PSKY)
    for y in range(26, 32, 2):
        d.hair([(10, y), (21, y)], fill=PSKY)                                 # fading wisps
    d.polygon([(8, 10), (11, 10), (10, 14), (7, 13)], fill=PSKY, outline=BLUE)      # pauldrons
    d.polygon([(20, 10), (23, 10), (24, 13), (21, 14)], fill=PSKY, outline=BLUE)
    d.rectangle([12, 13, 19, 22], fill=PSKY, outline=BLUE)                    # breastplate
    d.line([(15, 13), (15, 22)], fill=WHITE)
    d.hair([(12.5, 13.5), (12.5, 21.5)], fill=WHITE)
    d.hair([(13, 17.5), (18.5, 17.5)], fill=SKY)
    d.ellipse([10, 1, 21, 12], fill=PSKY, outline=BLUE)                       # great helm
    arc(d, [10.6, 1.6, 20.4, 11.4], 190, 280, WHITE)
    d.line([(12, 6), (19, 6)], fill=NAVY)                                     # visor slit
    for x in (13, 15, 17, 19):
        d.hair([(x, 7.5), (x, 9.5)], fill=SKY)                                # breaths
    d.ellipse([13.4, 5.6, 14.6, 6.6], fill=WHITE)                             # glowing eyes
    d.ellipse([16.4, 5.6, 17.6, 6.6], fill=WHITE)
    d.line([(15, 0), (15, 1)], fill=WHITE)
    d.line([(26, 6), (26, 28)], fill=WHITE, width=2)                          # sword
    d.hair([(26.6, 6), (26.6, 28)], fill=PSKY)
    d.line([(23, 10), (29, 10)], fill=GRAY, width=2)                          # cross-guard
    d.ellipse([25, 4, 27, 6.5], fill=GRAY)                                    # pommel
    d.dot(26, 29, PSKY)
    return finish(im)
