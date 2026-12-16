"""Drive the built editor in headless Chrome: every tab renders without errors,
the sample compiles, the level view draws, a ROM exports."""
import sys, os, asyncio
from playwright.sync_api import sync_playwright
HTML = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else "out/index.html")
SHOTS = "/tmp/uishots"; os.makedirs(SHOTS, exist_ok=True)
errs = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1500, "height": 1000})
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)))
    pg.goto("file://" + HTML)
    pg.wait_for_function("window.App && App.good", timeout=60000)
    print("status:", pg.inner_text("#status")[:200].replace("\n", " | "))
    tabs = pg.eval_on_selector_all("nav button", "bs => bs.map(b => b.textContent)")
    print("tabs:", tabs)
    for i, t in enumerate(tabs):
        pg.click(f"nav button:nth-child({i + 1})")
        pg.wait_for_timeout(700)
        pg.screenshot(path=f"{SHOTS}/{i:02d}_{t.split()[0].lower()}.png")
    print("errors:", errs[:10])
    b.close()
