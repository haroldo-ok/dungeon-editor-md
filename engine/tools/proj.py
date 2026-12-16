"""The view's projection, shared by gen.py (ray tables) and mkkernels.py
(the compiled wall scalers in src/kernels.s)."""
import math

W, H, HALF = 128, 96, 48         # logical view: full screen, each logical pixel 2x2 screen pixels
VK = 32.0                        # half wall height in rows at distance 1 (a third of the view)
QR = 2                           # q (the depth/size index of every table) counts half rows
TW = 64                          # wall texture size


def qtable():
    """per q: W (visible half height, rows), v0 and step (8.8 texel rows) of a
    wall column.  q = round(QR*hh), hh = half wall height in rows = VK/perp; a
    wall column is TW texels over 2*hh rows"""
    Wt, V0, ST = [], [], []
    for q in range(256):
        hh = max(q, 1) / float(QR)
        w = 0
        while w < HALF and w + 0.5 < hh:
            w += 1
        step = TW / 2.0 / hh
        st = min(65535, int(step * 256))        # floor: never overshoot
        v0 = TW / 2.0 - (w - 0.5) * step if w else 0.0
        v0i = int(math.ceil(v0 * 256)) if w else 0
        if w:
            last = v0i + st * (2 * w - 1)
            while last >= TW * 256:             # keep inside the column
                v0i -= 1
                last -= 1
            assert v0i >= 0
        Wt.append(w)
        V0.append(v0i)
        ST.append(st)
    return Wt, V0, ST
