"""Editor interactions: the browser compile matches the node build byte for
byte; edits reach the ROM; an empty game, a new texture set, a synthesised
sound and a new song all compile."""
import sys, os, hashlib, base64
from playwright.sync_api import sync_playwright
HTML = os.path.abspath(sys.argv[1]); REF = sys.argv[2]
errs = []
def ok(c, what):
    print(("PASS " if c else "FAIL ") + what)
    if not c: errs.append(what)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1400, "height": 900})
    pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)))
    pg.goto("file://" + HTML)
    pg.wait_for_function("window.App && App.good", timeout=60000)
    rom = base64.b64decode(pg.evaluate("(() => { const r = App.compileNow(); let s=''; for (let i=0;i<r.rom.length;i+=8192) s+=String.fromCharCode.apply(null, r.rom.subarray(i,i+8192)); return btoa(s); })()"))
    ok(rom == open(REF, "rb").read(), f"browser ROM == node ROM ({len(rom)} bytes)")
    # an edit: the intro text
    pg.evaluate("App.commit(P => { P.text.intro = 'HELLO FROM THE EDITOR' }); App.compileNow()")
    ok(pg.evaluate("App.result.errors.length") == 0, "edited intro compiles")
    has = pg.evaluate("(() => { const r = App.result.rom; const t = 'HELLO FROM THE EDITOR'; outer: for (let i = 0; i < r.length - t.length; i++) { for (let k = 0; k < t.length; k++) if (r[i+k] !== t.charCodeAt(k)) continue outer; return true; } return false; })()")
    ok(has, "the new intro text is in the ROM")
    # an error is reported and points somewhere
    pg.evaluate("App.commit(P => { P.levels[0].map[5] = 'Q' + P.levels[0].map[5].slice(1) }); App.compileNow()")
    e = pg.evaluate("App.result.errors.map(e => e.message)")
    ok(any("map char" in m or "border" in m for m in e), "a bad map character is reported: " + (e[0] if e else "none"))
    pg.evaluate("App.doUndo(); App.compileNow()")
    ok(pg.evaluate("App.result.errors.length") == 0, "undo fixes it")
    # empty game
    pg.evaluate("App.load(App.blankProject()); App.compileNow()")
    e = pg.evaluate("App.result.errors.map(e => e.message)")
    ok(not e, "empty game compiles " + str(e[:3]))
    # new texture set (+ Blank), a level using it
    pg.evaluate("App.tab = 'themes'; App.render()")
    pg.click("text=+ Blank")
    pg.evaluate("App.commit(P => { P.levels[0].theme = P.themes[P.themes.length-1].id; P.levels[0].map = P.levels[0].map.map(r => r.replace(/[^#]/g, '.')) }); App.compileNow()")
    e = pg.evaluate("App.result.errors.map(e => e.message)")
    ok(not e, "blank texture set compiles " + str(e[:3]))
    # a synthesised sound + a new song
    pg.evaluate("App.tab = 'sounds'; App.render()")
    pg.click("text=+ New")
    pg.evaluate("App.compileNow()")
    ok(pg.evaluate("App.result.errors.length") == 0 and pg.evaluate("App.P.sounds.length") == 10, "a synthesised sound compiles")
    pg.evaluate("App.tab = 'music'; App.render()")
    pg.click("main >> text=+ New")
    pg.evaluate("App.compileNow()")
    ok(pg.evaluate("App.result.errors.length") == 0 and pg.evaluate("App.P.songs.length") == 11, "a new song compiles")
    # walk the level preview with the keyboard
    pg.evaluate("App.load(JSON.parse(JSON.stringify(ENGINE.project))); App.tab = 'levels'; App.sel.level = 0; App.sel.cell = [1, 1]; App.sel.facing = 2; App.render()")
    pg.wait_for_timeout(500)
    pg.click("canvas.view3d")
    pg.keyboard.press("ArrowDown" if False else "ArrowUp")
    pg.wait_for_timeout(800)
    ok(pg.evaluate("App.sel.cell.join()") == "1,2", "walked forward in the preview: " + pg.evaluate("App.sel.cell.join()"))
    pg.keyboard.press("ArrowLeft")
    pg.wait_for_timeout(800)
    ok(pg.evaluate("App.sel.facing") == 1, "turned left in the preview")
    print("errors:", [x for x in errs if x.startswith("PAGE")])
    b.close()
sys.exit(1 if errs else 0)
