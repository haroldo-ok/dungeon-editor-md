#!/usr/bin/env python3
"""Assemble the editor into one self-contained HTML file.
usage: build.py ENGINE_DIR out.html
ENGINE_DIR is the built engine (out/rom.bin, out/release/symbol.txt, gen/layout.json)."""
import base64, gzip, json, os, sys
E, OUT = sys.argv[1], sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
lay = json.load(open(os.path.join(E, "gen/layout.json")))
rom = open(os.path.join(E, "out/rom.bin"), "rb").read()
syms = {}
for ln in open(os.path.join(E, "out/release/symbol.txt")):
    p = ln.split()
    if len(p) >= 3:
        syms.setdefault(p[2], int(p[0], 16))
end = (syms["_stext"] + syms["_sdata"] + 255) // 256 * 256
project = json.load(open(os.path.join(HERE, "default.json")))
pal0 = project["palettes"][0]
lay.update(engine_end=end, poses_at=syms["banks_bin"], pal=pal0["colors"], dark=pal0["shade"], msg_w=28,
           font=lay["fontchars"], fontset=lay["fontchars"] + "|", transp=255,
           syms={k: syms[k] for k in ("px", "py", "pf", "level", "game_ready")})
engine = dict(layout=lay,
              projectGz=base64.b64encode(gzip.compress(json.dumps(project, separators=(",", ":")).encode(), 9, mtime=0)).decode(),
              template=base64.b64encode(gzip.compress(rom[:end], 9, mtime=0)).decode())
wasm = open(os.path.join(HERE, "vendor", "gpgx.wasm"), "rb").read()
wasm_b64 = base64.b64encode(gzip.compress(wasm, 9, mtime=0)).decode()
src = lambda f: open(os.path.join(HERE, "src", f)).read()
js = "\n".join(src(f) for f in ["compiler.js", "render3d.js", "snd.js", "pixel.js", "app.js", "looks.js", "title.js", "script_ed.js",
                                 "npcs.js", "levels.js", "themes.js", "actors.js", "items.js", "music.js", "screens.js", "gpgx.js", "emulator.js"])
html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Genesis Dungeon Editor</title>
<meta name="claude:search" content="A browser-based game editor for first-person dungeon crawlers on the Sega Genesis / Mega Drive. Paint 32x32 levels, draw 64x64 textures and sprites, write events and NPC dialogue, compose FM music and sound effects, preview the 3D view, play the game in a built-in Genesis emulator, and export a playable ROM. A retro homebrew game maker in a dark editor interface.">
<style>
{src("style.css")}
</style>
</head>
<body>
<script type="application/octet-stream" id="gpgx-wasm">
{wasm_b64}
</script>
<script>
window.ENGINE = {json.dumps(engine, separators=(",", ":"))};
</script>
<script>
{js}
</script>
</body>
</html>
"""
open(OUT, "w").write(html)
print(f"{OUT}: {len(html) // 1024} KiB (emulator {len(wasm_b64) // 1024} KiB b64, engine {len(engine['template']) // 1024} KiB b64, project {len(engine['projectGz']) // 1024} KiB b64)")
