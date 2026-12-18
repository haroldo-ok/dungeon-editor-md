# Genesis Dungeon Editor

A browser-only editor for first-person dungeon crawlers on the **Sega Genesis /
Mega Drive**, on top of the Genesis Dungeon engine (`../engine`). Everything
runs in the page: no server, no compiler. It loads, edits, checks, previews and
exports Genesis ROMs.

Open `index.html` in a modern browser (Chrome, Edge, Firefox or Safari). Your
work is saved in the browser as you go; **Save project** downloads it as a
`.json` file and **Open…** loads one back. **Export ROM (.bin)** builds the
cartridge image: play it in any Genesis emulator (Genesis Plus GX, BlastEm,
Kega Fusion, …) or on a flash cart.

It is the Genesis counterpart of the
[SMS Dungeon Editor](https://github.com/haroldo-ok/dungeon-editor-sms), whose
interface it shares, with everything the Genesis version of the game has:
64×64 textures and sprites, 32×32 levels, 512-colour palettes, FM music.

## What you can edit

| Tab | |
|---|---|
| **Game** | the title screen: a text logo (from the font) or a 64×48 image over the view turning around a cell you pick, or a full-screen 128×96 picture (import any image: it can make a 16-colour palette for it); intro and ending texts; the start position; the hero's stats and level-up gains, the XP curve, HEAL and FIRE |
| **Levels** | up to 12 levels of 32×32 cells: walls, doors, locked doors, stairs, secret walls, an extra wall, and open cells with their own floor and ceiling (or open sky). Place monster groups, people, props and scenery; write events with the script editor (messages, items, keys, gold, healing, teleports, stairs, levers, sounds, winning, dialogue, questions, conditions, quest flags). Name, texture set, palette, music and merchant per level. The live first-person view is the engine's own renderer: walk around in it with the arrow keys (steps and turns animate with the engine's camera poses). **Test ROM from here** downloads a ROM that starts on the selected cell. |
| **Texture sets** | up to 4 walls, door, locked door, stairs, an optional extra wall (64×64), up to 5 floor/ceiling textures (32×32), a sky (128×48), and the open cell types |
| **Monsters / People / Props / Scenery** | 64×64 sprites (monsters: idle and attack, the hit flash is made for you), size, stats, flee chance, fire weakness, boss, special attacks, battle texts; people with branching talk scripts and a **Try the conversation** simulator with editable flags, items, keys and gold; merchants; solid scenery with bump messages |
| **Items** | weapons and armour (up to 8 each), up to 3 consumables, battle loot |
| **Sounds** | the 9 engine effects plus up to 15 of your own: 13,300 Hz samples played by the XGM2 driver over the music, with PCM channel and priority. **Import audio** (any file the browser can decode), **Export WAV**, or design one with the layered synthesiser (waves, pitch glides, envelopes, filters, tremolo; presets) |
| **Music** | up to 32 songs: melody and bass on a piano roll or as note text, a PSG drum pattern, the lead and bass FM instruments, an echo channel; edit the YM2612 instruments (algorithm, feedback, 4 operators). Or **Import VGM** (.vgm / .vgz from DefleMask, Furnace, a rip…): its YM2612 and PSG writes are played as recorded, with its loop point, and its PCM (DAC) samples are extracted (from 0x8n/0xE0 runs, direct DAC writes or DAC streams), resampled to 13.3 or 6.65 kHz and played on XGM2 PCM channel 0, mixed with the effects on channels 1 and 2. The editor compiles all songs to XGM2 itself |
| **Palettes** | up to 8 palettes of 16 of the Genesis's 512 colours; each level picks one for its 3D view, the title and the HUD pick theirs; each palette has its own east/west wall shading |
| **Font & HUD** | the 46 characters (7×7), text and shadow colours, PNG sheet import/export, the background and 8 frame tiles |
| **Screens** | every screen (explore, battle, status, ending, title) as a 32×28 grid of text: literal text, frames, the minimap and the live fields, checked against your content |

The pixel editor has pencil, line, rectangle, fill, picker, mirror, rotate,
wrap-scroll, copy/paste, PNG import (matched to the palette; magenta or alpha =
transparent in sprites) and export.

Every change is checked as you go: the bar at the bottom lists the problems
(unreachable cells, stairs into walls, texts that don't fit the message box,
fields too narrow for your names, engine limits…); click one to jump to it.

## How it works

- `src/compiler.js` turns the project into the engine's content blob and the
  ROM: a JavaScript port of the original game's content compiler
  (`tools/gen.py`: checks, maps, scripts, texture blobs, sprites, scale tables,
  HUD tiles, screens), of its song renderer (`tools/mkvgm.py`) and of the XGM2
  encoding and packing that SGDK's rescomp / xgm2tool do. The engine ROM
  (code and the camera-pose tables) is embedded once, gzipped. The sample
  project compiled in the browser is byte-identical to the command-line build
  (`tools/mkrom.js`), and that ROM passes the original game's headless
  playthrough, audio and save tests.
- `src/render3d.js` is the first-person preview: a port of the engine's
  renderer (`render.c`) walking the same pose tables and compiled content. It
  is pixel-identical to the emulator's frames.
- `src/snd.js` previews songs (the same register writes the ROM's songs make,
  through a small YM2612 + SN76489 model: close, not exact), plays and makes
  sound effects.

## Building

```sh
make -C ../engine                                    # the engine ROM (SGDK)
python3 ../engine/tools/project.py default.json      # the sample project (optional)
python3 build.py ../engine out/index.html            # the single-file editor
node tools/mkrom.js default.json ../engine game.bin  # a ROM from the command line
```

Tests: `test/ui.py` (every tab renders without errors), `test/interact.py`
(browser ROM = node ROM, edits reach the ROM, errors are reported, an empty
game, a new texture set, a synthesised sound and a new song compile, walking in
the preview), `test/scenario.js` (a modified project for the emulator), and
`../engine/tests/run_tests.sh`.

## Built-in emulator

**▶ Play** (top bar) and **▶ Play from here** (Levels) build the ROM and run it in
the page, in [Genesis Plus GX](https://github.com/libretro/Genesis-Plus-GX)
compiled to WebAssembly (`vendor/gpgx.wasm`, embedded gzipped in the page and
unpacked on first use). Keyboard (arrows/WASD, Z X C or J K L = A B C, Enter =
Start, P pause, F2/F4 save/load state, Esc close), gamepads, and on-screen
buttons on touch screens. Sound through Web Audio; battery saves are kept in
the browser (localStorage, per ROM name); one quick save-state slot;
**Restart with my edits** rebuilds the ROM and restarts.

- `src/gpgx.js`: loads the core (no files: the WASI imports are stubs) and
  runs it a frame at a time. `src/emulator.js`: the player.
- `emu/`: the glue (`front.c`, a tiny libretro frontend) and `build.sh`, which
  builds the core with plain clang + wasm-ld + the WASI sysroot (no Emscripten)
  from unmodified Genesis Plus GX sources (commit 51348f6). setjmp is only used
  to raise a 68000 address error; `emu/fake/setjmp.h` turns that into a stop.
- Genesis Plus GX is free for non-commercial use only: see
  `vendor/GPGX-LICENSE.txt`.
