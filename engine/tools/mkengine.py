#!/usr/bin/env python3
"""Everything in the engine ROM that does not depend on the content.

The Genesis Dungeon engine is built once (SGDK + m68k GCC).  The game itself,
everything tools/content.py used to compile into C tables and data banks, is
a *content blob* that the browser editor (editor/src/compiler.js) writes and
appends to the engine ROM; the engine finds it through the ROM header
(CONTENT_PTR_ADDR) and reads every table through the header at its start.

This script writes:
  res/banks.bin   the 22 camera-pose ray tables (2 x 16 KiB each): pure
                  geometry, the same for every game
  inc/gen.h       engine constants + accessors for the content header
  gen/layout.json the same layout for the editor (offsets, limits, sizes)

usage: mkengine.py
"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from proj import W, H, HALF, VK, QR, qtable

XF = W / 2.0
S = 6
MAXD = 12.0
NPOSE = 1 + 3 * (S - 1) + 6
TW, TF, SKYW, SKYH, SW = 64, 32, 128, 48, 64
MAPW = 32
BANK = 16384
POSEBANK0 = 2
POSEBANK = 2 * BANK

# ----------------------------------------------------------------------------- limits
LIMITS = dict(levels=12, themes=12, kinds=96, monsters=32, objects=160, objects_per_level=48, events=255,
              decor=255, messages=255, flags=32, weapons=8, armors=8, consumables=3, sfx=24, songs=32,
              palettes=8, sizes=5, script=65535)

# ----------------------------------------------------------------------------- fixed tile layout
FONTCHARS = " !'+,-./0123456789:>?ABCDEFGHIJKLMNOPQRSTUVWXYZ"
VIEW_TILES = 32 * 12
T_HOLE = 2 * VIEW_TILES
HUD_BASE = T_HOLE + 1
HUD_TILES = 1 + len(FONTCHARS) + 8 + 1          # background, font, 8 frame pieces, arrow
T_BG, T_FONT = HUD_BASE, HUD_BASE + 1
T_FRAME = T_FONT + len(FONTCHARS)
T_ARROW = T_FRAME + 8
MM_TILES = list(range(HUD_BASE + HUD_TILES, HUD_BASE + HUD_TILES + 9))
T_POINTER = MM_TILES[-1] + 1
SCREEN_NAMES = ["explore", "battle", "status", "ending", "title"]
FIELDS = "nhplkigsuwexqadroft"

# ----------------------------------------------------------------------------- texture blob
SKY_OFF, FLAT_OFF = 0x0000, 0x1800
WALL_OFF = FLAT_OFF + 5 * 4 * TF * TF
THEME_BYTES = WALL_OFF + 8 * 2 * TW * TW

# ----------------------------------------------------------------------------- content header
# u8 scalars from 0x08, then u32 absolute pointers from 0x40.  Every table is
# 2-byte aligned (68000 word and long accesses).
SCALARS = """NLEVELS NKINDS NMON NCONS NWEAPONS NARMORS NTHEMES NSFX START_L START_X START_Y START_F
PL_HP PL_MP PL_ATK PL_DEF PL_KEYS LV_HP LV_MP LV_ATK LV_DEF MAX_LEVEL HEAL_MP HEAL_BASE HEAL_LV
FIRE_MP FIRE_BASE FIRE_LV LOOT_ITEM LOOT_ONE_IN MUS_TITLE MUS_BATTLE MUS_BOSS MUS_VICTORY MUS_GAMEOVER
MUS_ENDING TITLE_MODE TITLE_PAL TITLE_L TITLE_X TITLE_Y HUD_PAL MSG_W MM_X MM_Y MM_W MM_H NSONGS
SAVE_ID0 SAVE_ID1 SAVE_ID2 NPALS""".split()
# name, C type of the element (for pointer tables), comment
POINTERS = [
    ("mon_tab", "const MonDef *", "monsters, MonDef (38 bytes each)"),
    ("kind_flags", "const unsigned char *", "per object kind 0..NKINDS: KF_*"),
    ("kind_cls", "const unsigned char *", "size class"),
    ("kind_frame", "const unsigned char *", "first sprite frame"),
    ("kind_bump", "const unsigned char *", "bump message id or 0xFF"),
    ("ev_start", "const unsigned char *", "per level: first event (NLEVELS + 1)"),
    ("ev_x", "const unsigned char *", ""),
    ("ev_y", "const unsigned char *", ""),
    ("ev_once", "const unsigned char *", ""),
    ("ev_code", "const unsigned short *", "script offset per event"),
    ("ev_script", "const unsigned char *", "event + NPC talk bytecode"),
    ("level_name", "const char * const *", ""),
    ("level_music", "const unsigned char *", "song id"),
    ("level_theme", "const unsigned char *", "texture set"),
    ("level_open", "const unsigned char *", "map byte an opened wall becomes"),
    ("level_pal", "const unsigned char *", "palette of the 3D view"),
    ("level_tex", "const unsigned char * const *", "texture blob (texture set x palette shading)"),
    ("level_map", "const unsigned char * const *", "MAP_CELLS bytes"),
    ("theme_kinds", "const unsigned char *", "128 per texture set: cell kinds for render.c"),
    ("theme_mapcol", "const unsigned char *", "32 per texture set: automap colour per map byte"),
    ("theme_mmt", "const unsigned char *", "288 per texture set: minimap tiles (SMS planar)"),
    ("obj_init", "const unsigned char *", "per object: kind, x, y, n (4 bytes)"),
    ("obj_start", "const unsigned char *", "per level: first object (NLEVELS + 1)"),
    ("obj_talk", "const unsigned short *", "NPC talk script or 0xFFFF"),
    ("dec_start", "const unsigned char *", "per level: first decoration (NLEVELS + 1)"),
    ("dec_kind", "const unsigned char *", ""),
    ("dec_cell", "const unsigned short *", "y*MAP_W+x"),
    ("weapon_name", "const char * const *", ""),
    ("armor_name", "const char * const *", ""),
    ("weapon_atk", "const unsigned char *", ""),
    ("armor_def", "const unsigned char *", ""),
    ("weapon_cost", "const unsigned short *", ""),
    ("armor_cost", "const unsigned short *", ""),
    ("cons_name", "const char * const *", ""),
    ("cons_hud", "const char * const *", ""),
    ("cons_use", "const char * const *", ""),
    ("cons_hp", "const unsigned char *", ""),
    ("cons_mp", "const unsigned char *", ""),
    ("cons_sfx", "const unsigned char *", "sound id"),
    ("cons_start", "const unsigned char *", ""),
    ("cons_cost", "const unsigned short *", ""),
    ("shop_wmax", "const unsigned char *", "per level"),
    ("shop_amax", "const unsigned char *", ""),
    ("shop_goods", "const unsigned char *", "bit mask of consumables"),
    ("shop_inn", "const unsigned short *", "inn price"),
    ("next_xp", "const unsigned short *", "MAX_LEVEL entries"),
    ("text_intro", "const char *", ""),
    ("text_map", "const char *", ""),
    ("text_ending", "const char * const *", "3 pages"),
    ("heal_label", "const char *", "HEAL nMP"),
    ("fire_label", "const char *", "FIRE nMP"),
    ("msg_tab", "const char * const *", "messages by id"),
    ("logo_rle", "const unsigned char *", "title logo runs (x, y, n, colour) or the title picture"),
    ("end_rle", "const unsigned char *", "THE END runs"),
    ("hud_tiles", "const unsigned char *", "HUD_TILES SMS-planar tiles"),
    ("glyph_tab", "const unsigned char *", "ASCII 32..127 -> font tile"),
    ("scr_ops", "const unsigned char *", "screen draw lists"),
    ("scr_op_start", "const unsigned short *", "per screen"),
    ("scr_fld", "const unsigned char *", "NSCREENS*NFIELDS*3: x, y, w; x = 0xFF absent"),
    ("scr_mm", "const unsigned char *", "per screen: minimap shown"),
    ("pal_tab", "const unsigned short *", "16 Genesis colours per palette"),
    ("pal_shade", "const unsigned char *", "16 per palette: east/west wall shading (unused at run time)"),
    ("spr_base", "const unsigned char *", "sprite frames, 4 KiB each"),
    ("scale_tab", "const unsigned char *", "1 KiB per size class"),
    ("song_tab", "const unsigned char * const *", "XGM2 compiled songs (256-aligned)"),
    ("sfx_tab", "const unsigned char *", "per sound: u32 sample, u16 len, u8 channel, u8 priority"),
    ("title_pic", "const unsigned char *", "128x96 title picture (one byte per pixel) or 0"),
]
assert len(SCALARS) <= 0x38
HDR_PTR0 = 0x40
HDR_SIZE = HDR_PTR0 + 4 * len(POINTERS)
CONTENT_PTR_ADDR = 0x1BC          # ROM header "modem" field: the content blob's address
SFX_ENGINE = ["STEP", "BUMP", "MENU", "HIT", "HURT", "DOOR", "PICKUP", "MAGIC", "WIN"]

# ----------------------------------------------------------------------------- poses (from gen.py)
QW, QV0, QST = qtable()
Q_FOG = int(math.ceil(VK / MAXD * QR))
W_FOG = QW[Q_FOG]
FLOOR_ROWS = HALF - W_FOG


def q_of(t):
    return max(1, min(255, int(math.floor(VK / max(t, 0.01) * QR)) + 1))


def poses():
    P = [(0.0, 0.0, 0.0)]
    for k in range(1, S):
        P.append((0.0, k / S, 0.0))
    for k in range(1, S):
        P.append((k / S, 0.0, 0.0))
    for k in range(1, S):
        P.append((0.0, 0.0, 90.0 * k / S))
    P += [(0.0, 0.25, 0.0), (0.0, 0.75, 0.0), (0.25, 0.0, 0.0), (0.75, 0.0, 0.0),
          (0.0, 0.0, 22.5), (0.0, 0.0, 67.5)]
    assert len(P) == NPOSE
    return P


def cell_of(a, b):
    return (math.floor(a + 0.5), math.floor(b + 0.5))


def build_pose(pa, pb, th):
    t = math.radians(th)
    F = (math.sin(t), math.cos(t))
    R = (math.cos(t), -math.sin(t))
    cells = {}

    def cid(c):
        if c not in cells:
            cells[c] = len(cells)
        return cells[c]

    rays, floors = [], []
    for x in range(W):
        xc = (x + 0.5 - XF) / XF
        D = (F[0] + R[0] * xc, F[1] + R[1] * xc)
        ca, cb = cell_of(pa, pb)
        stepa = 1 if D[0] > 0 else -1
        stepb = 1 if D[1] > 0 else -1
        inva = abs(1 / D[0]) if abs(D[0]) > 1e-12 else 1e30
        invb = abs(1 / D[1]) if abs(D[1]) > 1e-12 else 1e30
        ta = ((ca + 0.5 * stepa) - pa) / D[0] if abs(D[0]) > 1e-12 else 1e30
        tb = ((cb + 0.5 * stepb) - pb) / D[1] if abs(D[1]) > 1e-12 else 1e30
        ents = []
        while True:
            if ta < tb:
                tt, side = ta, 1
                ca += stepa
                ta += inva
            else:
                tt, side = tb, 0
                cb += stepb
                tb += invb
            if tt > MAXD:
                break
            ha, hb = pa + D[0] * tt, pb + D[1] * tt
            if side == 0:
                fr = (ha + 0.5) - math.floor(ha + 0.5)
                tc = fr if D[1] > 0 else 1 - fr
            else:
                fr = (hb + 0.5) - math.floor(hb + 0.5)
                tc = 1 - fr if D[0] > 0 else fr
            tci = min(TW - 1, max(0, int(tc * TW)))
            ents.append((cid((ca, cb)), q_of(tt), tci | (side << 7)))
        rays.append(ents)
        runs = []
        for j in range(FLOOR_ROWS):
            r = HALF - 0.5 - j
            d = VK / r
            Pa, Pb = pa + d * D[0], pb + d * D[1]
            c = cell_of(Pa, Pb)
            u, v = Pa + 0.5 - c[0], Pb + 0.5 - c[1]
            iu, iv = min(TF - 1, int(u * TF)), min(TF - 1, int(v * TF))
            off = iu * TF + iv
            i = cid(c)
            if runs and runs[-1][0] == i:
                runs[-1][1].append(off)
            else:
                runs.append((i, [off]))
        floors.append(runs)
    sky = int(round(th / 90.0 * 128)) & 127
    cl = sorted(cells.items(), key=lambda kv: kv[1])
    assert len(cl) < 255, f"too many cells in pose: {len(cl)}"
    return [c for c, _ in cl], rays, floors, sky


BB_DA0, BB_DA1, BB_DB0, BB_DB1 = -8, 8, -2, 12
BB_NA = BB_DA1 - BB_DA0 + 1
BB_OFF = 0x7D00
POSE_HDR = 0x0D00


def billboard_table(pa, pb, th):
    t_ = math.radians(th)
    F = (math.sin(t_), math.cos(t_))
    R = (math.cos(t_), -math.sin(t_))
    out = bytearray()
    for db in range(BB_DB0, BB_DB1 + 1):
        for da in range(BB_DA0, BB_DA1 + 1):
            va, vb = da - pa, db - pb
            t = va * F[0] + vb * F[1]
            u = va * R[0] + vb * R[1]
            if t < 0.45 or t > MAXD:
                out += bytes([0, 0, 0])
                continue
            xc = int(math.floor(XF + XF * u / t))
            q = max(1, min(255, int(round(VK / t * QR))))
            hh = q / float(QR)
            if xc + 2 * hh < -2 or xc - 2 * hh > W + 2:
                out += bytes([0, 0, 0])
                continue
            out += bytes([xc & 255, (xc >> 8) & 255, q])
    return out


def build_pose_bank(pose):
    cells, rays, floors, sky = build_pose(*pose)
    b = bytearray(POSEBANK)
    for q in range(256):
        b[0x000 + q] = QW[q]
        b[0x100 + q] = QV0[q] & 255
        b[0x200 + q] = QV0[q] >> 8
        b[0x300 + q] = QST[q] & 255
        b[0x400 + q] = QST[q] >> 8
    for f in range(4):
        for i, (a, bb) in enumerate(cells):
            dx, dy = [(a, -bb), (bb, a), (-a, bb), (-bb, -a)][f]
            dv = (dy * MAPW + dx) & 0xFFFF
            b[0x500 + f * 512 + 2 * i] = dv >> 8
            b[0x500 + f * 512 + 2 * i + 1] = dv & 255
    h = POSE_HDR
    b[h + 0] = len(cells)
    b[h + 1] = sky
    coltab = h + 16
    celltab = coltab + 4 * W
    for i, (a, bb) in enumerate(cells):
        b[celltab + 2 * i] = a & 255
        b[celltab + 2 * i + 1] = bb & 255
    p = celltab + 2 * len(cells)
    for x in range(W):
        rp = p
        for (ci, q, tcs) in rays[x]:
            b[p:p + 3] = bytes([ci, q, tcs])
            p += 3
        b[p] = 0xFF
        b[p + 1] = Q_FOG
        p += 2
        p += p & 1
        fp = p
        for ci, offs in floors[x]:
            b[p] = ci
            b[p + 1] = len(offs)
            p += 2
            for o in offs:
                b[p] = o >> 8
                b[p + 1] = o & 255
                p += 2
        b[coltab + 4 * x + 0] = (0x8000 + rp) & 255
        b[coltab + 4 * x + 1] = (0x8000 + rp) >> 8
        b[coltab + 4 * x + 2] = (0x8000 + fp) & 255
        b[coltab + 4 * x + 3] = (0x8000 + fp) >> 8
        assert p < BB_OFF, "pose bank overflow"
    bb = billboard_table(*pose)
    b[BB_OFF:BB_OFF + len(bb)] = bb
    return b


def gen_h():
    L = ["/* generated by tools/mkengine.py - do not edit.  Nothing here depends on",
         "   the content: that is the content blob (see the header accessors below). */",
         "#ifndef GEN_H", "#define GEN_H"]
    d = dict(VIEW_W=W, VIEW_H=H, VIEW_HALF=HALF, SUBSTEPS=S, NPOSE=NPOSE, VIEW_TILES=VIEW_TILES, T_HOLE=T_HOLE,
             T_POINTER=T_POINTER, SCR_ROWS=28, VIEW_TROWS=24, SKY_H=SKYH, POSE_BANK0=POSEBANK0,
             Q_FOG=Q_FOG, FLOOR_ROWS=FLOOR_ROWS, MAP_W=MAPW, MAP_SHIFT=MAPW.bit_length() - 1,
             MAP_CELLS=MAPW * MAPW, TEX_W=TW, TEX_F=TF, T_BG=T_BG, T_FONT=T_FONT, T_FRAME=T_FRAME,
             T_ARROW=T_ARROW, HUD_TILES=HUD_TILES, VIEW_TX=0, VIEW_TY=0, NSCREENS=len(SCREEN_NAMES),
             NFIELDS=len(FIELDS), BB_DA1=BB_DA1, BB_DB1=BB_DB1, BB_NA=BB_NA,
             MAX_LEVELS=LIMITS["levels"], MAX_OBJ=LIMITS["objects"], MAX_CONS=LIMITS["consumables"],
             MAX_EV=LIMITS["events"], MAX_SFX=LIMITS["sfx"], MAX_MM=16, CONTENT_PTR_ADDR=CONTENT_PTR_ADDR)
    for k, v in d.items():
        L.append(f"#define {k} {v}")
    L.append(f"#define POSE_HDR (0x8000+0x{POSE_HDR:04X})\n#define BB_TABLE (0x8000+0x{BB_OFF:04X})")
    L.append(f"#define BB_DA0 ({BB_DA0})\n#define BB_DB0 ({BB_DB0})")
    L.append(f"#define SKY_OFF 0x{SKY_OFF:04X}\n#define FLAT_OFF 0x{FLAT_OFF:04X}\n#define WALL_OFF 0x{WALL_OFF:05X}UL\n#define TEX_NONE 0xFFFF")
    L.append("#define SPR_CLEAR 0x01   /* transparent sprite texel */")
    L.append(f'#define FONTCHARS "{FONTCHARS}"')
    L += [f"#define S_{n.upper()} {i}" for i, n in enumerate(SCREEN_NAMES)]
    L += [f"#define F_{c.upper()} {i}" for i, c in enumerate(FIELDS)]
    L.append("#define MM_TILE(i) (%d + (i))   /* minimap tiles */" % MM_TILES[0])
    L.append("#define KF_MONSTER 1\n#define KF_BLOCKS 2\n#define KF_BOSS 4\n#define KF_SHOP 8\n#define KF_TALK 16")
    L.append("#define M_DOOR 20\n#define M_LOCKED 21\n#define M_STAIRS 22\n#define M_SECRET 23")
    ops = ["END", "MSG", "ITEM", "KEYS", "GOLD", "HEAL", "TELE", "STAIRS", "TAKE", "OPEN", "SOUND", "WIN", "SAY",
           "ASK", "JMP", "IFFLAG", "IFITEM", "IFGOLD", "SET", "CLEAR", "PAY", "TAKEITEM", "SHOP"]
    L += [f"#define OP_{o} {i}" for i, o in enumerate(ops)]
    L += [f"#define SND_{s} {i}" for i, s in enumerate(SFX_ENGINE)]
    L.append("""typedef struct {
    const char *name, *plural, *group, *attack, *death, *spell;
    unsigned char hp, atk, def, xp, gold, frame, cls, flags, run;
    unsigned char sp_every, sp_dmg, sp_rnd, sp_armor;   /* armour divisor, 0 = ignored */
} MonDef;
_Static_assert(sizeof(MonDef) == 38, "MonDef layout (editor/src/compiler.js writes it)");
#define MON(kind) (&mon_tab[(kind) - 1])
extern const unsigned char *content_base;          /* set from the ROM header at boot */
#define CB8(o) (content_base[o])
#define CPTR(o) (*(const unsigned long *)(content_base + (o)))""")
    for i, n in enumerate(SCALARS):
        L.append(f"#define {n} CB8(0x{8 + i:02X})")
    for i, (n, t, c) in enumerate(POINTERS):
        off = HDR_PTR0 + 4 * i
        if t.endswith("* const *") or t.endswith(" *") and n not in ("text_intro", "text_map", "heal_label", "fire_label"):
            L.append(f"#define {n} (({t})CPTR(0x{off:03X}))" + (f"   /* {c} */" if c else ""))
        else:
            L.append(f"#define {n} (({t})CPTR(0x{off:03X}))" + (f"   /* {c} */" if c else ""))
    L.append("#endif")
    return "\n".join(L) + "\n"


def main():
    os.makedirs(os.path.join(ROOT, "gen"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "inc"), exist_ok=True)
    banks = bytearray()
    for ps in poses():
        banks += build_pose_bank(ps)
    open(os.path.join(ROOT, "res", "banks.bin"), "wb").write(banks)
    open(os.path.join(ROOT, "inc", "gen.h"), "w").write(gen_h())
    lay = dict(limits=LIMITS, fontchars=FONTCHARS, screens=SCREEN_NAMES, fields=FIELDS,
               scalars={n: 8 + i for i, n in enumerate(SCALARS)},
               pointers={n: HDR_PTR0 + 4 * i for i, (n, _, _) in enumerate(POINTERS)},
               header_size=HDR_SIZE, content_ptr_addr=CONTENT_PTR_ADDR, sfx_engine=SFX_ENGINE,
               tex=dict(wall=TW, flat=TF, skyw=SKYW, skyh=SKYH, sprite=SW, sky_off=SKY_OFF, flat_off=FLAT_OFF,
                        wall_off=WALL_OFF, bytes=THEME_BYTES),
               view=dict(w=W, h=H, half=HALF, vk=VK, qr=QR, maxd=MAXD, floor_rows=FLOOR_ROWS, q_fog=Q_FOG),
               map_w=MAPW, npose=NPOSE, pose_hdr=POSE_HDR, bb=dict(da0=BB_DA0, da1=BB_DA1, db0=BB_DB0, db1=BB_DB1,
                                                                   off=BB_OFF),
               tiles=dict(view=VIEW_TILES, hole=T_HOLE, bg=T_BG, font=T_FONT, frame=T_FRAME, arrow=T_ARROW,
                          hud=HUD_TILES, mm=MM_TILES, pointer=T_POINTER),
               qw=QW, mondef_size=38)
    json.dump(lay, open(os.path.join(ROOT, "gen", "layout.json"), "w"), indent=1)
    print(f"res/banks.bin: {NPOSE} poses, {len(banks) // 1024} KiB; content header {HDR_SIZE} bytes")


if __name__ == "__main__":
    main()
