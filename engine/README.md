# Genesis Dungeon engine (data-driven)

The engine behind the [Genesis Dungeon Editor](../editor/README.md): the Sega
Genesis / Mega Drive first-person dungeon crawler of
[dungeon-crawler-md](https://github.com/haroldo-ok/dungeon-crawler-md), changed
so that **nothing in the ROM's code depends on the game**. The game itself is a
*content blob* that the browser editor writes and appends to this ROM, so a
game is built without a compiler. The original game's description is in
[docs/GAME_README.md](docs/GAME_README.md).

## How the ROM is split

| Part | What | Built by |
|---|---|---|
| code | renderer (68000 kernels), game logic, HUD, battles, menus, script interpreter, SGDK + its XGM2 Z80 sound driver | this Makefile (SGDK) |
| `banks_bin` | the 22 camera-pose ray tables (2 × 16 KiB each): pure geometry | `tools/mkengine.py` |
| content blob | everything else, appended after the code | the editor (`editor/src/compiler.js`) |

The engine reads the blob's address from the ROM header (offset `0x1BC`, the
"modem" field) and checks its `DCMD` magic; a ROM without content shows a red
screen. The blob starts with a header: byte-sized settings (counts, start
position, hero stats, song roles, title mode, minimap rectangle, message width,
a save id) and 32-bit pointers to every table:

- monsters (`MonDef`, 38 bytes: 6 string pointers + stats), object kinds,
  events and their bytecode (also the NPC talk scripts), objects, scenery
- levels: name, song, texture set, palette, map (32×32), and a pointer to the
  level's **texture blob** (one per texture set × palette pair: sky, 5 floors ×
  4 rotations, 8 wall types × 2 shades, texels doubled; walls are pre-shaded
  with the palette's east/west shading map)
- items, shops, XP curve, texts, messages, the HUD tiles (font, frame, arrow),
  the screen layouts (draw lists + field table, from the project's
  `screens.txt` text), minimap tiles per texture set, title logo / picture,
  THE END
- palettes (Genesis colours: each level picks one for the 3D view; the title
  and the HUD pick theirs)
- sprites (64×64, 4 KiB each), sprite scale tables (per size class)
- songs: XGM2 data, compiled and packed by the editor (256-byte aligned);
  sound effects: 13,300 Hz 8-bit samples (256-byte aligned) with their PCM
  channel and priority

`tools/mkengine.py` is the one place that defines the layout: it writes
`inc/gen.h` (constants and header accessors such as `#define mon_tab
((const MonDef *)CPTR(0x040))`) and `gen/layout.json` for the editor.

Engine limits: 12 levels, 12 texture sets, 8 palettes, 96 object kinds, 32
monsters, 160 objects (48 per level), 255 events, 255 scenery pieces, 255
messages, 32 quest flags, 8 weapons, 8 armours, 3 consumables, 24 sound
effects, 32 songs, 5 sprite sizes, a 4 MiB ROM.

Saves (cartridge SRAM) carry a 3-byte id of the content, so a save made with
one game is never loaded by another.

## Changes from dungeon-crawler-md

- `gen.c` / `gen_nt.c` / `music.c` and the rescomp audio are gone: their
  tables are read through `inc/gen.h` accessors from the blob.
- `render_set_level()` takes the level's texture blob and palette (the fixed
  per-dungeon tint table is now data: the sample project's palettes are those
  tints).
- `md_view_palette()` / `md_hud_palette()` load palettes from the blob; the
  HUD still gets a black stand-in in a slot its tiles don't use.
- Title: a logo over the turning view at a configurable cell, or a 128×96
  picture (`TITLE_MODE`).
- Objects are stored per level (`obj_start` ranges); arrays are sized by the
  engine limits.
- Sound effects and music come from tables (`sfx_tab`, `song_tab`).

## Building

Needs SGDK 2.x, an m68k GCC (`PREFIX=m68k-linux-gnu-` works), Java (SGDK's
tools) and Python 3.

```sh
make            # tools/mkengine.py + tools/mkkernels.py, then SGDK -> out/rom.bin
```

`tools/project.py out.json [--rom ORIGINAL.bin --symbols symbol.txt]` exports
the original game (`tools/content.py` + its HD art in `art_hd.py` /
`art_spr.py`, songs from `mkvgm.py`) as an editor project; that is
`editor/default.json`.

## Tests

`tests/run_tests.sh` builds a ROM from the sample project with the editor's
compiler (`node ../editor/tools/mkrom.js`) and runs the original game's
headless tests in Genesis Plus GX (`GPGX_CORE`): `play.py` plays the whole
quest on the pad (18 battles, every NPC, the ending), `audio.py` checks the
music's pitch, loop and the effects over it, `shop_save.py` the merchant,
status, items, battery save, continue, reset and the battle arrow. All three
pass on the data-driven ROM.
