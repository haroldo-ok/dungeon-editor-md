#!/usr/bin/env python3
"""The merchant (weapon, armour, potion, ether, inn), the pause menu (status,
item, save), a battery-save round trip (spoil the state, die, continue ->
everything comes back from cartridge RAM), a console reset that offers
CONTINUE from the title, and a three-bat battle with the target arrow (port
of the SMS build's tests/mkshop.py)."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from emu import Emu, TestFail, ROOT
from PIL import Image

SHOTS = os.path.join(ROOT, "tests", "shots")
os.makedirs(SHOTS, exist_ok=True)
E = Emu()


def shot(name):
    p = os.path.join(SHOTS, name + ".ppm")
    E.shot(p)
    Image.open(p).save(p[:-4] + ".png")
    os.remove(p)


def eq(name, val, size=1):
    v = E.peek(name, size)
    E.expect(v == val, f"{name} is {v}, expected {val}")


def press(btn, after=40):
    E.press(btn, after)


def boot():
    E.wait_until(lambda: E.peek("in_title") == 1, 900, "title")
    E.run(60)
    press("start", 60)


try:
    boot()
    E.wait_until(lambda: E.peek("game_ready") == 1, 3000, "game_ready")
    E.poke("ai_off", 1); E.poke("bt_say_frames", 6)
    E.run(100)
    print("the merchant in the courtyard")
    E.poke("px", 11); E.poke("py", 9); E.poke("pf", 0)
    press("right", 200)
    eq("pf", 1)
    shot("merchant")
    E.poke("gold", 244, 2)
    press("up", 60)
    eq("px", 11)                                   # he blocks the way
    press("b", 80)                                 # trade
    press("b", 30); press("b", 80)                 # WEAPON > BUY
    eq("weapon", 1); eq("gold", 214, 2)
    press("right", 20); press("b", 30); press("b", 80)     # ARMOR > BUY
    eq("armor", 1); eq("gold", 189, 2)
    press("right", 20); press("right", 20); press("b", 30); press("b", 80)   # ITEMS > POTION
    eq("items", 2); eq("gold", 179, 2)
    press("right", 20); press("b", 80)             # ETHER
    eq("items+1", 1); eq("gold", 154, 2)
    shot("shop")
    press("c", 40)
    E.poke("hp", 5)
    press("left", 20); press("b", 30); press("b", 80)      # INN > BUY
    eq("hp", 24); eq("gold", 146, 2)
    press("c", 120)
    print("pause menu (Start): status screen")
    press("start", 40); press("right", 20); press("right", 20); press("b", 60)
    shot("status")
    press("b", 60)
    print("pause menu: drink the ether")
    E.poke("mp", 0)
    press("c", 40); press("right", 20); press("b", 30); press("right", 20); press("b", 80)
    eq("items+1", 0); eq("mp", 6)
    print("pause menu: save")
    press("c", 40); press("left", 20); press("b", 200)
    eq("saves_made", 1)
    sram = E.sram(16)
    E.expect(sram[1:2] == b"E" or sram[0:1] == b"E", f"SRAM has no save header: {sram.hex()}")
    print("spoil the state, then die")
    for k, v in (("weapon", 0), ("items", 0), ("px", 5), ("py", 13), ("pf", 1), ("hp", 1), ("pdef", 0), ("patk", 1)):
        E.poke(k, v)
    E.poke("gold", 0, 2)
    press("up", 0)
    E.wait_until(lambda: E.peek("in_battle") == 1, 600, "battle")
    E.run(100)
    press("b", 400)
    E.wait_until(lambda: E.peek("dead") == 1, 3000, "death")
    shot("fallen")
    press("b", 300)
    print("continued from the battery save")
    eq("loads_made", 1); eq("dead", 0); eq("gold", 146, 2); eq("weapon", 1); eq("armor", 1)
    eq("items", 2); eq("px", 11); eq("py", 9); eq("pf", 1); eq("hp", 24); eq("patk", 6)
    eq("shown_cx", 11)
    shot("continued")
    print("console reset: the title, then CONTINUE")
    E.poke("gold", 7, 2)
    E.reset()
    boot()
    E.wait_until(lambda: E.peek("game_ready") == 0 and E.peek("in_title") == 0, 600, "menu")
    E.run(200)
    shot("continue_menu")
    press("b", 300)
    eq("loads_made", 1); eq("gold", 146, 2); eq("weapon", 1); eq("px", 11); eq("py", 9); eq("level", 0)
    print("three bats: the target arrow")
    E.poke("ai_off", 1); E.poke("bt_say_frames", 6)
    E.poke("px", 9); E.poke("py", 7); E.poke("pf", 1)
    E.run(100)
    press("up", 0)
    E.wait_until(lambda: E.peek("in_battle") == 1, 600, "battle")
    E.run(150)
    press("b", 60)                                  # FIGHT -> WHICH ONE?
    press("right", 30)
    shot("battle_arrow")
    print("PASS shop, save, continue, reset, battle arrow")
except TestFail as e:
    shot("shop_FAIL")
    print(f"FAIL at frame {E.frame}: {e}")
    sys.exit(1)
finally:
    E.close()
