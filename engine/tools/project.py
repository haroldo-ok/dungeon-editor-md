#!/usr/bin/env python3
"""Export the original Genesis Dungeon game (tools/content.py and its HD art)
as an editor project (JSON).  The browser editor compiles projects to the
content blob; this is how its sample project (editor/default.json) is made.

usage: project.py out.json [--rom original_rom.bin --symbols symbol.txt]
  With the original game's ROM and symbol map, the 9 sound effects are taken
  byte for byte from it (rescomp's 8-bit conversion); otherwise they are
  synthesised again with tools/mksfx.py.
"""
import base64, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
args = [a for a in sys.argv[1:]]
OUT = args[0]
opt = {args[i]: args[i + 1] for i in range(1, len(args) - 1) if args[i].startswith("--")}
sys.argv = [sys.argv[0], "--check"]                 # gen.py: import its tables, build nothing
import gen                                          # noqa: E402  (validates content.py too)
import mkvgm                                        # noqa: E402
C = gen.C
from art import PAL, DARK, TRANSP                   # noqa: E402

HEX = "0123456789abcdef"


def rows(tex):
    return ["".join(HEX[int(c)] for c in r) for r in tex]


def sprite(tex):
    return ["".join("." if int(c) == TRANSP else HEX[int(c)] for c in r) for r in tex]


# ---- palettes: the SMS colours, tinted per dungeon as md.c did (TINT) ----
TINTS = [("KEEP", (16, 16, 16)), ("CRYPT", (13, 14, 18)), ("MINES", (18, 15, 11)), ("CATACOMBS", (14, 15, 11))]


def tinted(m):
    out = []
    for (r, g, b) in PAL:
        c = []
        for k, lvl in enumerate((r, g, b)):
            v = min(255, lvl * 85 * m[k] // 16)
            c.append((v * 7 + 127) // 255)
        out.append(c)
    return out


palettes = [dict(id=n, colors=tinted(m), shade=list(DARK)) for n, m in TINTS]
THEME_PAL = {"KEEP": "KEEP", "CRYPT": "CRYPT", "MINES": "MINES", "CATACOMBS": "CATACOMBS"}

themes = []
for tn, T in C.THEMES.items():
    themes.append(dict(
        id=tn,
        walls=[dict(ch=ch, tex=rows(t)) for ch, t in T["walls"].items()],
        door=rows(T["door"]), locked=rows(T["locked"]), stairs=rows(T["stairs"]),
        extra=dict(ch=T["extra"][0], tex=rows(T["extra"][1])) if T.get("extra") else None,
        flats=[dict(name=n, tex=rows(t)) for n, t in T["flats"].items()],
        opens=[dict(ch=ch, floor=f, ceil=c) for ch, (f, c) in T["opens"].items()],
        sky=rows(T["sky"]), open_as=T["open_as"]))

sizes = [dict(id=k, height=v[0], lift=v[1]) for k, v in C.SIZES.items()]
monsters = []
for k, m in C.MONSTERS.items():
    monsters.append(dict(id=k, name=m["name"], plural=m["plural"], group=m["group"], attack=m["attack"],
                         death=m["death"], hp=m["hp"], atk=m["atk"], df=m["df"], xp=m["xp"], gold=m["gold"],
                         run=m["run"], size=m["size"], boss=bool(m.get("boss")), fire_weak=bool(m.get("fire_weak")),
                         spell=m.get("spell"), sprite=[sprite(m["sprite"][0]), sprite(m["sprite"][1])]))
props = [dict(id=k, size=p["size"], blocks=bool(p.get("blocks")), shop=bool(p.get("shop")), bump=p.get("bump"),
              sprite=sprite(p["sprite"])) for k, p in C.PROPS.items()]
decor = [dict(id=k, size=p["size"], blocks=bool(p.get("blocks")), bump=p.get("bump"), sprite=sprite(p["sprite"]))
         for k, p in C.DECOR.items()]
npcs = [dict(id=k, name=p["name"], size=p["size"], sprite=sprite(p["sprite"]), talk=p["talk"])
        for k, p in getattr(C, "NPCS", {}).items()]


def acts(a):
    """content.py actions -> JSON (tuples become lists; SOUND names stay names)"""
    return json.loads(json.dumps(a))


levels = []
for L in C.LEVELS:
    levels.append(dict(id=L["id"], name=L["name"], theme=L["theme"], music=L["music"],
                       palette=THEME_PAL.get(L["theme"], "KEEP"), map=list(L["map"]),
                       events=[dict(at=list(e["at"]), once=bool(e.get("once")), do=acts(e["do"])) for e in L["events"]],
                       objects=[list(o) for o in L.get("objects", [])], decor=[list(d) for d in L.get("decor", [])],
                       shop=L.get("shop")))

# ---- sounds -------------------------------------------------------------------
SFX = ["STEP", "BUMP", "MENU", "HIT", "HURT", "DOOR", "PICKUP", "MAGIC", "WIN"]
SFX_CH = dict(STEP=3, MENU=3)
SFX_PRIO = dict(STEP=2, MENU=3, BUMP=6, DOOR=8, PICKUP=9, MAGIC=9, HIT=10, HURT=10, WIN=11)
pcm = {}
if "--rom" in opt:
    rom = open(opt["--rom"], "rb").read()
    syms = {}
    for ln in open(opt["--symbols"]):
        p = ln.split()
        if len(p) >= 3:
            syms[p[2]] = int(p[0], 16)
    import re
    hdr = open(os.path.join(os.path.dirname(opt["--rom"]), "..", "res", "audio.h")).read() \
        if os.path.exists(os.path.join(os.path.dirname(opt["--rom"]), "..", "res", "audio.h")) else ""
    sz = {m.group(1): int(m.group(2)) for m in re.finditer(r"u8 (\w+)\[(\d+)\]", hdr)}
    for s in SFX:
        a, n = syms["sfx_" + s.lower()], sz["sfx_" + s.lower()]
        pcm[s] = rom[a:a + n]
else:
    import mksfx
    import numpy as np
    for s in SFX:
        x = dict(mksfx.SFX)[s.lower()]()
        v = np.clip(np.round(np.clip(x, -1, 1) * 127), -128, 127).astype(np.int8).tobytes()
        v += bytes((-len(v)) % 256)
        pcm[s] = v
sounds = [dict(id=s, channel=SFX_CH.get(s, 2), priority=SFX_PRIO[s],
               pcm=base64.b64encode(pcm[s]).decode()) for s in SFX]

# ---- music: the notes (tools/music.py format) + the Genesis arrangement (mkvgm.py)
def patch(p):
    fbalg, ops = p
    return dict(alg=fbalg & 7, fb=(fbalg >> 3) & 7,
                ops=[dict(dtmul=o[0], tl=o[1], rsar=o[2], amd1r=o[3], d2r=o[4], d1lrr=o[5]) for o in ops])


instruments = [dict(id="LEAD", **patch(mkvgm.LEAD)), dict(id="BASS", **patch(mkvgm.BASS))]
songs = [dict(id=n, tempo=t, loop=bool(lp), melody=m, bass=b, drums=mkvgm.DRUMS.get(n, ""),
              lead="LEAD", bass_inst="BASS", echo=True) for n, t, lp, m, b in C.SONGS]

font = {ch: [r + "00" for r in g] for ch, g in gen.FONT.items()}   # 5x7 glyphs in a 7x7 cell
P = dict(
    format="md-dungeon-project", version=1,
    themes=themes, sizes=sizes, monsters=monsters, props=props, npcs=npcs, decor=decor,
    weapons=[dict(name=n, bonus=b, price=p) for n, b, p in C.WEAPONS],
    armors=[dict(name=n, bonus=b, price=p) for n, b, p in C.ARMORS],
    consumables=[dict(id=k, **v) for k, v in C.CONSUMABLES.items()],
    loot=dict(C.LOOT), player=C.PLAYER, levels=levels, start=list(C.START),
    text=dict(intro=C.TEXT["intro"], ending=list(C.TEXT["ending"]), logo=["GENESIS", "DUNGEON"], the_end="THE END"),
    sounds=sounds, instruments=instruments, songs=songs,
    music=dict(TITLE="TITLE", BATTLE="BATTLE", BOSS="BOSS", VICTORY="VICTORY", GAMEOVER="GAMEOVER", ENDING="ENDING"),
    screens=open(gen.SCREENS_FILE).read(),
    palettes=palettes, hud_palette="KEEP",
    font=dict(glyphs=font, fg=15, shadow=0),
    hud=dict(bg=None, frame=None),
    title=dict(mode="logo", palette="KEEP", at=[9, 9], image=None, picture=None),
)
# the HUD background and frame tiles, as the generator draws them
hud = gen.hud_tiles()


def unplanar(t):
    out = []
    for y in range(8):
        r = ""
        for x in range(8):
            c = 0
            for p in range(4):
                if t[y * 4 + p] & (0x80 >> x):
                    c |= 1 << p
            r += HEX[c]
        out.append(r)
    return out


P["hud"]["bg"] = unplanar(hud[0])
P["hud"]["frame"] = [unplanar(hud[1 + len(gen.FONTCHARS) + k]) for k in range(8)]
P["hud"]["arrow"] = unplanar(hud[1 + len(gen.FONTCHARS) + 8])
from art import NAVY, CREAM, BLACK                  # noqa: E402
P["font"]["fg"], P["font"]["shadow"], P["font"]["bg"] = CREAM, BLACK, NAVY
json.dump(P, open(OUT, "w"), separators=(",", ":"))
print(f"{OUT}: {os.path.getsize(OUT) // 1024} KiB, {len(levels)} levels, {len(themes)} texture sets, "
      f"{len(monsters)} monsters, {len(songs)} songs, {len(sounds)} sounds")
