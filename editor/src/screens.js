/* Screens: every screen laid out as a 32x28 grid of tiles (the original
   game's tools/screens.txt): literal text, frames (# @), the 3D view (v, the
   top 32x24 tiles), the minimap (m) and live fields (lowercase letters). */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const SAMPLE = { n: "THE KEEP", h: "24/24", p: "06/06", l: "01", k: "0", i: "POT01 ETH00 ELX00", g: "0000", s: "A MESSAGE APPEARS HERE", u: "> FIGHT  MAGIC  ITEM  RUN", w: "L/R CHOOSE  B OK  C BACK", e: "A PACK OF 3 SKELETONS", x: "0000", q: "0025", a: "06", d: "02", r: "DAGGER", o: "CLOTH", f: "000", t: "00000" };
  const ROWS = 28, VROWS = 24, HOLE = -1;

  function sections(text) {
    const secs = {}; let cur = null; const head = [];
    for (const ln of text.split("\n")) {
      const m = /^\[(\w+)\]\s*$/.exec(ln);
      if (m) { cur = m[1]; secs[cur] = []; continue; }
      if (cur === null) { head.push(ln); continue; }
      if (ln.startsWith(";")) continue;
      secs[cur].push(ln.replace(/\s+$/, ""));
    }
    for (const k in secs) { while (secs[k].length && !secs[k][secs[k].length - 1]) secs[k].pop(); while (secs[k].length < ROWS) secs[k].push(""); }
    return { head, secs };
  }
  function join(head, secs) {
    return head.join("\n").replace(/\n+$/, "") + "\n\n" + LAY.screens.map(n => `[${n}]\n` + secs[n].join("\n").replace(/\n+$/, "") + "\n").join("\n");
  }
  /* replay the engine's draw lists (hud.c draw_screen) into a 32x28 tile map;
     HOLE = see-through (the view shows) */
  function tileMap(ops, info, nm) {
    const T0 = 1 + LAY.fontchars.length, map = Array.from({ length: ROWS }, (_, y) => new Array(32).fill(y < VROWS ? HOLE : 0));
    const blank = y => (y < VROWS ? HOLE : 0);
    const run = list => {
      let p = 0;
      for (;;) {
        const op = list[p++];
        if (op === 1) { const y = list[p++]; map[y].fill(blank(y)); }
        else if (op === 2 || op === 5) { const [x, y, n] = list.slice(p, p + 3); p += 3; for (let i = 0; i < n; i++) map[y][x + i] = op === 5 ? 0 : blank(y); }
        else if (op === 3) {
          const [x0, y0, x1, y1] = list.slice(p, p + 4); p += 4;
          map[y0][x0] = T0; map[y0][x1] = T0 + 2; map[y1][x0] = T0 + 5; map[y1][x1] = T0 + 7;
          for (let i = x0 + 1; i < x1; i++) { map[y0][i] = T0 + 1; map[y1][i] = T0 + 6; }
          for (let i = y0 + 1; i < y1; i++) { map[i][x0] = T0 + 3; map[i][x1] = T0 + 4; }
        } else if (op === 4) {
          const [x, y, n] = list.slice(p, p + 3); p += 3;
          for (let i = 0; i < n; i++) { const ch = String.fromCharCode(list[p++]); map[y][x + i] = ch === " " ? 0 : 1 + LAY.fontchars.indexOf(ch); }
        } else break;
      }
    };
    run(ops.explore);
    if (nm !== "explore") run(ops[nm]);
    const F = info[nm].fields;
    const put = (f, txt, whole) => {
      const [x, y, w] = F[f];
      if (whole) map[y].fill(0);
      const s = (txt || "").slice(0, w);
      for (let i = 0; i < w; i++) map[y][x + i] = s[i] && s[i] !== " " ? 1 + LAY.fontchars.indexOf(s[i]) : 0;
    };
    for (const f of Object.keys(F)) {
      if (f === "s" || f === "u" || f === "w") continue;
      put(f, SAMPLE[f]);
    }
    if (nm === "battle" && F.u) { put("u", SAMPLE.u, true); if (F.w) put("w", SAMPLE.w, true); }
    if (F.s && (nm === "explore" || nm === "ending")) {
      const [x, y, w] = F.s, L = App.wrap(SAMPLE.s, w);
      map[y].fill(0); map[y + 1].fill(0);
      for (let k = 0; k < 2; k++) for (let i = 0; i < (L[k] || "").length; i++) map[y + k][x + i] = L[k][i] === " " ? 0 : 1 + LAY.fontchars.indexOf(L[k][i]);
    }
    return map;
  }
  function drawScreen(cv, nm, base, info) {
    const g = App.good; if (!g || !g.info.SCREEN_OPS) return;
    const map = tileMap(g.info.SCREEN_OPS, info, nm), tiles = App.hudTilesNow();
    cv.width = 256; cv.height = ROWS * 8;
    const ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 256, ROWS * 8);
    if (base) ctx.drawImage(base, 0, 0, 256, 192);
    const id = ctx.getImageData(0, 0, 256, ROWS * 8), hp = App.palById(App.P.hud_palette).colors, LV = Pix.LV;
    for (let ty = 0; ty < ROWS; ty++) for (let tx = 0; tx < 32; tx++) {
      if (map[ty][tx] === HOLE) continue;
      const t = tiles[map[ty][tx]] || tiles[0];
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const c = hp[t[y][x]], o = ((ty * 8 + y) * 256 + tx * 8 + x) * 4;
        id.data[o] = LV[c[0]]; id.data[o + 1] = LV[c[1]]; id.data[o + 2] = LV[c[2]]; id.data[o + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
    const mm = info.explore.mm;
    if (mm && info[nm].mm) { ctx.fillStyle = "rgba(10,20,60,.75)"; ctx.fillRect(mm[0] * 8, mm[1] * 8, mm[2] * 8, mm[3] * 8); ctx.fillStyle = "#e6e1d3"; ctx.fillRect(mm[0] * 8 + mm[2] * 4 - 2, mm[1] * 8 + mm[3] * 4 - 2, 4, 4); }
  }

  App.tabs.screens = function () {
    const P = App.P, { head, secs } = sections(P.screens);
    const nm = LAY.screens.includes(App.sel.screen) ? App.sel.screen : "explore";
    App.sel.screen = nm;
    const rows = secs[nm] || [];
    const base = h("canvas", { width: 256, height: 192 });
    const cv = h("canvas", { width: 256, height: 224, style: { width: "512px", maxWidth: "100%", imageRendering: "pixelated", borderRadius: "6px" } });
    const errs = (App.result && App.result.errors || []).filter(e => e.where && e.where.tab === "screens");
    const ta = h("textarea", { rows: ROWS + 1, cols: 34, spellcheck: "false", class: "mono", style: { width: "34ch", fontSize: "13px", lineHeight: "1.25", whiteSpace: "pre", overflow: "auto" },
      onchange: e => {
        const lines = e.target.value.split("\n").slice(0, ROWS).map(r => r.replace(/\s+$/, "").slice(0, 32));
        App.commit(P => { const s = sections(P.screens); s.secs[nm] = lines; P.screens = join(s.head, s.secs); });
      } });
    ta.value = rows.join("\n");
    const draw = () => {
      const g = App.good;
      if (!g) return;
      const li = Math.max(0, g.project.levels.findIndex(l => l.id === g.project.start[0]));
      const st = g.project.start, img = nm === "title" ? App.view3d(g, li, (g.project.title.at || [9, 9])[0], (g.project.title.at || [9, 9])[1], 1, 0) : App.view3d(g, li, st[1], st[2], st[3], 0);
      if (img) App.screen3d(base, img, App.palById(nm === "title" ? g.project.title.palette : g.project.levels[li].palette).colors);
      drawScreen(cv, nm, base, g.info.SCR_INFO);
    };
    App.onCompiled = draw;
    setTimeout(draw);
    const KEY = [["v", "the 3D view (the top 32x24, every screen)"], ["m", "the minimap (up to 16x16)"], ["# @", "frames (each outlines a rectangle; @ where it touches a #)"],
      ["n", "level name"], ["h p", "HP, MP"], ["l", "hero level"], ["k i g", "keys, items, gold"], ["s", "the 2-line message box"], ["u w", "menu row and its hint"],
      ["e", "monster name (battle)"], ["x q a d r o", "status: XP, next, attack, defence, weapon, armour"], ["f t", "ending: foes, steps"]];
    return h("div", {},
      h("h2", {}, "Screens"),
      h("div", { class: "row", style: { marginBottom: "10px" } }, LAY.screens.map(n => h("button", { class: "small" + (n === nm ? " primary" : ""), onclick: () => { App.sel.screen = n; App.render(); } }, n)),
        h("span", { class: "grow" }),
        h("button", { class: "small", onclick: () => App.commit(P => { const s = sections(P.screens), d = sections(ENGINE.project.screens); s.secs[nm] = d.secs[nm]; P.screens = join(s.head, s.secs); }) }, "Reset this screen")),
      h("div", { class: "row", style: { alignItems: "flex-start", gap: "18px" } },
        h("div", {}, ta, errs.length ? h("div", { class: "hint", style: { color: "var(--bad)", maxWidth: "34ch" } }, errs.map(e => h("div", {}, e.message))) : null),
        h("div", {}, cv,
          h("div", { class: "card", style: { marginTop: "10px", maxWidth: "512px" } },
            h("div", { class: "hint", style: { marginBottom: "6px" } }, "Uppercase letters, digits and ! ' + , - . / : > ? are drawn as they are. Blank cells over the view are see-through. The other screens are drawn over the explore screen: rows identical to it are left alone. Every change is checked (field widths against your content, frames, the view)."),
            h("table", { class: "grid" }, KEY.map(([k, d]) => h("tr", {}, h("td", { class: "mono" }, k), h("td", { class: "hint" }, d))))))));
  };
})();
