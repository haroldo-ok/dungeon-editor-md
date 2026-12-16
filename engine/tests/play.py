#!/usr/bin/env python3
"""The whole quest, driven only by the pad, on the real ROM in Genesis Plus GX
(port of the SMS build's tests/mkplay.py).  Monster AI is frozen and the hero
boosted so the route is deterministic; monsters standing on the route are
fought (FIGHT, or FIRE against ghosts).  Route: secret wall -> key -> locked
door -> stairs -> crypt -> mines (lever, rock golem) -> catacombs -> Lich King
-> crown -> ending -> title, then the automap.  Levels, monsters and maps come
from tools/content.py.  Screenshots go to tests/shots/play_*.png."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools"))
from emu import Emu, TestFail, ROOT
import content as C
MAPW = len(C.LEVELS[0]["map"])                # level width (gen.py MAPW)
from PIL import Image

SHOTS = os.path.join(ROOT, "tests", "shots")
os.makedirs(SHOTS, exist_ok=True)
DX, DY = [0, 1, 0, -1], [-1, 0, 1, 0]
LV = {L["id"]: i for i, L in enumerate(C.LEVELS)}
SONG = {s[0]: i for i, s in enumerate(C.SONGS)}
monsters = {}
for li, L in enumerate(C.LEVELS):
    for k, x, y, n in L["objects"]:
        if k in C.MONSTERS:
            monsters[(li, x, y)] = (k, n)
opened = set()
cur = [0]
st = {"x": C.LEVELS[0].get("start", (1, 1))[0] if False else 1, "y": 1, "f": 2}
cnt = {}
battles = [0]
E = Emu()
log = lambda s: print(f"[{E.frame:6d}] {s}", flush=True)


def shot(name):
    p = os.path.join(SHOTS, name + ".ppm")
    E.shot(p)
    Image.open(p).save(p[:-4] + ".png")
    os.remove(p)


def eq(name, val, size=1):
    v = E.peek(name, size)
    E.expect(v == val, f"{name} is {v}, expected {val}")


def act(btn, counter):
    cnt[counter] = E.peek(counter, 2) + 1
    E.press(btn)
    E.wait_until(lambda: E.peek(counter, 2) >= cnt[counter], 2000, f"{counter} >= {cnt[counter]}")
    E.wait_until(lambda: E.peek("anim_pos") >= E.peek("anim_len"), 2000, "animation end")
    E.run(6)


def face(f):
    while st["f"] != f:
        if (st["f"] + 1) & 3 == f:
            act("right", "turns"); st["f"] = f
        else:
            act("left", "turns"); st["f"] = (st["f"] - 1) & 3


shot_kinds = set()


def fight(kind, n):
    battles[0] += 1
    log(f"battle: {n} x {kind}")
    E.press("up")
    E.wait_until(lambda: E.peek("in_battle") == 1, 600, "battle start")
    E.run(60)
    if kind not in shot_kinds:                   # one picture per monster kind
        shot_kinds.add(kind)
        shot("battle_" + kind.lower())
    for _ in range(n):
        if kind == "GHOST":
            E.press("right", 20); E.press("b", 20); E.press("right", 20); E.press("b", 30)
            if n > 1:
                E.press("b", 30)
            E.run(200)
            E.press("b", 30)
        elif C.MONSTERS[kind].get("boss"):
            for _ in range(4):
                E.press("b", 30); E.run(300)
        else:
            E.press("b", 30)
        if n > 1:
            E.press("b", 30)
        E.run(200)
    t0 = E.frame
    while E.peek("in_battle"):                   # misses: keep pressing B
        E.expect(E.frame - t0 < 110 * 24, "battle did not end")
        E.press("b", 20)
    eq("bt_result", 1)
    E.run(120)


def go(x, y):
    while (st["x"], st["y"]) != (x, y):
        f = 1 if x > st["x"] else 3 if x < st["x"] else 2 if y > st["y"] else 0
        face(f)
        key = (cur[0], st["x"] + DX[f], st["y"] + DY[f])
        if key in monsters:
            fight(*monsters.pop(key))
            st["f"] = E.peek("pf")               # a short fight leaves menu presses that turn you
            face(f)
        ch = C.LEVELS[cur[0]]["map"][key[2]][key[1]]
        if ch in "DLX" and key not in opened:       # doors, locked doors, secret walls: B
            log(f"open {ch} at {key[1]},{key[2]}")
            act("b", "uses")
            opened.add(key)
            E.run(30)
        act("up", "moves")
        st["x"] += DX[f]; st["y"] += DY[f]
        if (E.peek("px"), E.peek("py")) != (st["x"], st["y"]):
            raise TestFail(f"step to {st['x']},{st['y']} ended at {E.peek('px')},{E.peek('py')}")


def at_expected():
    eq("px", st["x"]); eq("py", st["y"])


def path(*pts):
    for p in pts:
        go(*p)
    at_expected()


def walk_to(tx, ty):
    """shortest walk on the content map: doors and secret walls are opened on
    the way, locked doors only while you hold a key; never over a teleporter
    or through a merchant (fights happen in go())"""
    L = C.LEVELS[cur[0]]
    m = L["map"]
    solid = {(x, y) for k, x, y in L.get("decor", []) if C.DECOR[k].get("blocks")}
    solid |= {(x, y) for k, x, y, n in L["objects"] if C.PROPS.get(k, {}).get("blocks") or k in C.NPCS}
    solid |= {e["at"] for e in L["events"] if any(a[0] == "TELE" for a in e["do"])}
    doors = "DXL" if E.peek("nkeys") else "DX"
    ok = lambda x, y: (m[y][x] in C.THEMES[L["theme"]]["opens"] or m[y][x] in doors or (cur[0], x, y) in opened) \
        and (x, y) not in solid
    prev = {(st["x"], st["y"]): None}
    q = [(st["x"], st["y"])]
    while q:
        c = q.pop(0)
        if c == (tx, ty):
            break
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nb = (c[0] + dx, c[1] + dy)
            if nb not in prev and ok(*nb):
                prev[nb] = c
                q.append(nb)
    cells, c = [], (tx, ty)
    while c != (st["x"], st["y"]):
        cells.append(c)
        c = prev[c]
    for c in reversed(cells):
        go(*c)
    at_expected()


def refill():
    for k in ("hp", "mp"):
        E.poke(k, 99)


OBJS = [o for L in C.LEVELS for o in L["objects"]]
OBJ_LV = [li for li, L in enumerate(C.LEVELS) for o in L["objects"]]
FLAGS = json.load(open(os.path.join(ROOT, "gen", "meta.json")))["flags"]
ITEM = {k: i for i, k in enumerate(C.CONSUMABLES)}


def flag(name):
    i = FLAGS[name]
    return (E.peek(f"quest_flags+{i >> 3}") >> (i & 7)) & 1


def item(name):
    return E.peek(f"items+{ITEM[name]}")


def talk_to(x, y, pages, name, snap=None):
    """walk next to the NPC on x,y, press B facing it, then B through its
    dialogue: pages = what to press at each later prompt ("b" for the next
    line or YES, "no" for NO)"""
    L = C.LEVELS[cur[0]]
    for f in range(4):
        ax, ay = x - DX[f], y - DY[f]
        ch = L["map"][ay][ax]
        if (ch in C.THEMES[L["theme"]]["opens"] and
                not any((ax, ay) == (dx, dy) for k, dx, dy in L["decor"] if C.DECOR[k].get("blocks"))):
            break
    walk_to(ax, ay)
    log(f"talk to {name}")
    use(f)
    for i, p in enumerate(pages):
        E.run(30)
        if snap and i == snap[0]:
            shot(snap[1])                        # the dialogue box on screen
        if p == "no":
            E.press("down", 10)
            p = "b"
        E.press(p)
    E.run(60)


def use(f):
    face(f)
    act("b", "uses")


def stairs(lvl, x, y, f):
    E.press("up")
    E.wait_until(lambda: E.peek("level") == lvl, 2000, f"level {lvl}")
    E.run(120)
    eq("level", lvl); eq("px", x); eq("py", y); eq("pf", f)
    cur[0] = lvl
    st.update(x=x, y=y, f=f)


try:
    # ---- boot: title, START, then boost the hero (as the SMS test did) ----
    E.wait_until(lambda: E.peek("in_title") == 1, 600, "title screen")
    E.run(120)
    eq("music_cur", SONG["TITLE"])
    shot("play_title")
    E.press("start")
    E.wait_until(lambda: E.peek("game_ready") == 1, 3000, "game_ready")
    E.wait_until(lambda: E.peek("frames_rendered", 2) >= 1, 600, "first frame")
    for k, v in (("ai_off", 1), ("quick_mode", 1), ("bt_say_frames", 4), ("patk", 60), ("maxhp", 99),
                 ("hp", 99), ("maxmp", 99), ("mp", 99)):
        E.poke(k, v)
    E.run(30)
    shot("play_start")

    # ---- the keep: the old guard, the secret passage, the iron key, the gardens ----
    pot = item("POTION")
    talk_to(10, 8, ["b", "b", "b"], "the old guard", (0, "npc_guard_talk"))
    eq("quest_flags", 1 << FLAGS["MET_GUARD"])
    E.expect(item("POTION") == pot + 2, "the guard's two potions")
    shot("npc_guard")
    walk_to(12, 5)
    log("at the hollow wall: open the secret passage")
    use(1)
    opened.add((cur[0], 13, 5))
    shot("play_secret")
    walk_to(14, 1)
    log("key chamber")
    eq("nkeys", 1)
    shot("play_key")
    walk_to(14, 16)
    log("through the locked door, out to the gardens")
    eq("nkeys", 0)
    shot("play_gardens")
    walk_to(1, 25)
    log("the key in the hedge maze")
    eq("nkeys", 1)
    walk_to(26, 29)
    log("through the mausoleum's iron door: down the stairs")
    eq("nkeys", 0)
    face(2)
    stairs(LV["CRYPT"], 14, 14, 0)
    eq("music_cur", SONG["CRYPT"])
    shot("play_crypt")
    talk_to(7, 9, ["b", "b", "b"], "Sister Mara", (1, "npc_mara_talk"))
    E.expect(flag("MET_MARA"), "MET_MARA")
    shot("npc_mara")
    # ---- the crypt: the silver key in the cloister, the vaults ----
    walk_to(29, 14)
    log("the silver key")
    eq("nkeys", 1)
    shot("play_nave")
    walk_to(1, 17)
    log("into the deep vaults")
    eq("nkeys", 0)
    walk_to(29, 29)
    log("down to the mines")
    face(2)
    stairs(LV["MINES"], 1, 1, 2)
    eq("music_cur", SONG["MINES"])
    shot("play_mines")
    walk_to(2, 13)                               # (over the chest by Brom first)
    E.poke("gold", 0)                            # (enough for Brom's deal: 100,
    E.poke("gold+1", 100)                        #  big-endian)
    talk_to(1, 13, ["b", "b", "b", "b"], "Brom: the locket, then YES to his deal", (2, "npc_brom_ask"))
    E.expect(flag("MET_BROM") and flag("HAVE_LOCKET") and flag("SHORTCUT"), "Brom's flags")
    eq(f"map_ram_+0x{12 * MAPW + 8:X}", 4)        # his blast opened the shortcut to the golem
    opened.add((cur[0], 8, 12))
    E.expect(E.peek("gold", 2) == 70, "paid 30 gold")
    shot("npc_brom")
    talk_to(1, 13, ["b"], "Brom again: the shortcut is done")
    log("back up to Mara with the locket")
    walk_to(1, 1)
    face(0)
    stairs(LV["CRYPT"], 29, 29, 0)
    eli = item("ELIXIR")
    talk_to(7, 9, ["b", "b"], "Mara: the locket")
    E.expect(flag("LOCKET_RETURNED") and not flag("HAVE_LOCKET"), "the locket returned")
    E.expect(item("ELIXIR") == eli + 1, "Mara's elixir")
    E.expect(E.peek("hp") == E.peek("maxhp"), "Mara's blessing heals")
    walk_to(29, 29)
    face(2)
    stairs(LV["MINES"], 1, 1, 2)
    # ---- the mines: two levers, the golem, the deep workings ----
    walk_to(1, 11)
    log("pull the lever: the rock wall at 4,13 opens")
    use(2)
    opened.add((cur[0], 4, 13))
    eq(f"map_ram_+0x{13 * MAPW + 4:X}", 4)
    shot("play_lever")
    walk_to(29, 13)
    log("the second lever, in the crystal caverns")
    use(1)
    opened.add((cur[0], 20, 30))
    eq(f"map_ram_+0x{30 * MAPW + 20:X}", 4)
    shot("play_caverns")
    refill()
    walk_to(26, 30)
    log("down to the catacombs")
    face(2)
    stairs(LV["CATACOMBS"], 13, 13, 3)
    shot("play_catacombs")
    pot = item("POTION")
    talk_to(12, 14, ["b", "b", "b"], "Sir Cedric", (0, "npc_cedric_talk"))
    E.expect(item("POTION") == min(99, pot + 3), "Cedric's three potions")
    E.expect(all(not (E.peek(f"obj_x+{i}") == 12 and E.peek(f"obj_y+{i}") == 14 and OBJ_LV[i] == LV["CATACOMBS"]
                      and E.peek(f"obj_type+{i}")) for i in range(len(OBJS))), "Cedric fades away")
    shot("npc_cedric_gone")
    # ---- the catacombs: the bone key, the lich ----
    walk_to(29, 19)
    log("the bone key")
    eq("nkeys", 1)
    refill()                                     # (the test hero skips the springs)
    walk_to(5, 2)
    log("the boss door")
    use(3)
    opened.add((cur[0], 4, 2))
    walk_to(1, 2)
    log("the crown and the ending")
    E.wait_until(lambda: E.peek("in_ending") == 1, 6000, "ending")
    eq("music_cur", SONG["ENDING"])
    E.run(600)
    shot("play_ending")
    E.press("b", 300)
    eq("ending_seen", 1)
    eq("in_title", 1)                        # back on the title screen
    shot("play_win")
    E.expect(E.peek("kills", 2) >= battles[0], "kills")
    log("title -> new game -> automap")
    E.press("start", 200)
    E.wait_until(lambda: E.peek("in_title") == 0, 600, "left the title")
    E.run(200)
    E.press("c", 30); E.press("b", 200)       # pause menu -> MAP
    eq("map_open", 1); eq("shown_pose", 255)
    shot("play_map")
    E.press("c", 200)
    eq("map_open", 0); eq("shown_pose", 0)
    print(f"PASS playthrough: {battles[0]} battles, {E.frame} frames")
except TestFail as e:
    shot("play_FAIL")
    print(f"FAIL playthrough at frame {E.frame}: {e} (level {E.peek('level')} at "
          f"{E.peek('px')},{E.peek('py')} facing {E.peek('pf')}; expected {st})")
    sys.exit(1)
finally:
    E.close()
