/* Palettes (16 of the Genesis's 512 colours each, picked per level, for the
   title and for the HUD), the wall shading map, the font and the HUD tiles. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const HEX = "0123456789abcdef";
  const rgbCss = c => `rgb(${Pix.LV[c[0]]},${Pix.LV[c[1]]},${Pix.LV[c[2]]})`;
  App.rgbCss = rgbCss;
  const lum = c => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

  /* older projects: fill in what they didn't have yet */
  App.migrate = function (P) {
    const D = ENGINE.project;
    if (!P.palettes) P.palettes = App.deep(D.palettes);
    // shading used to be one map for the whole game: each palette now has its own
    for (const p of P.palettes) if (!p.shade) p.shade = (P.shade || D.palettes[0].shade).slice();
    delete P.shade;
    if (!P.font) P.font = App.deep(D.font);
    if (!P.hud) P.hud = App.deep(D.hud);
    if (!P.title) P.title = { mode: "logo", palette: P.palettes[0].id, at: [9, 9], image: null, picture: null };
    if (!P.title.at) P.title.at = [9, 9];
    if (!P.hud_palette || !P.palettes.some(p => p.id === P.hud_palette)) P.hud_palette = P.palettes[0].id;
    if (!P.hud.arrow) P.hud.arrow = App.deep(D.hud.arrow);
    if (!P.instruments) P.instruments = App.deep(D.instruments);
    if (!P.npcs) P.npcs = [];
    for (const L of P.levels) if (!L.palette) L.palette = P.palettes[0].id;
    return P;
  };

  /* the 512-colour picker: 8 blocks (blue), each red across and green down, plus R/G/B steppers */
  App.mdColorPicker = function (cur, onPick) {
    const wrap = h("div", { class: "mdpick" });
    for (let b = 0; b < 8; b++) {
      const blk = h("div", { class: "blk", title: "blue " + b });
      for (let g = 0; g < 8; g++) for (let r = 0; r < 8; r++) {
        const c = [r, g, b], on = cur && cur[0] === r && cur[1] === g && cur[2] === b;
        blk.append(h("div", { class: "sw" + (on ? " on" : ""), title: `r${r} g${g} b${b}`, style: { background: rgbCss(c) }, onclick: () => onPick(c) }));
      }
      wrap.append(blk);
    }
    const c = (cur || [0, 0, 0]).slice();
    const sw = h("i", { class: "mini", style: { background: rgbCss(c), width: "28px", height: "20px" } });
    const step = (k, d) => { c[k] = Math.max(0, Math.min(7, c[k] + d)); sw.style.background = rgbCss(c); lbl[k].textContent = "RGB"[k] + c[k]; };
    const lbl = [0, 1, 2].map(k => h("span", { class: "mono" }, "RGB"[k] + c[k]));
    return h("div", {}, wrap, h("div", { class: "row tight", style: { marginTop: "6px" } },
      [0, 1, 2].map(k => h("span", { class: "row tight" }, h("button", { class: "small", onclick: () => step(k, -1) }, "−"), lbl[k], h("button", { class: "small", onclick: () => step(k, 1) }, "+"))),
      sw, h("button", { class: "small primary", onclick: () => onPick(c.slice()) }, "OK")));
  };
  App.smsColorPicker = App.mdColorPicker;
  App.popup = function (anchor, content) {
    document.querySelectorAll(".menu.pop").forEach(m => m.remove());
    const m = h("div", { class: "menu pop" }, content);
    const r = anchor.getBoundingClientRect();
    Object.assign(m.style, { left: Math.min(r.left, innerWidth - 300) + "px", top: Math.min(r.bottom + 4, innerHeight - 260) + "px", position: "fixed", padding: "8px" });
    document.body.append(m);
    const out = e => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("pointerdown", out, true); } };
    setTimeout(() => document.addEventListener("pointerdown", out, true));
    return () => { m.remove(); document.removeEventListener("pointerdown", out, true); };
  };

  /* slot -> a darker slot, picked from one palette */
  function autoShade(colors) {
    return colors.map((c, i) => {
      const want = c.map(v => v * 0.55);
      let best = i, bd = 1e9;
      colors.forEach((d, j) => {
        if (lum(d) >= lum(c) && !(lum(c) === 0 && j === i)) return;
        // closest to a darker version of the colour, keeping its hue: chroma changes cost double
        const md = (d[0] + d[1] + d[2]) / 3, mw = (want[0] + want[1] + want[2]) / 3;
        const dist = d.reduce((s, v, k) => s + (v - want[k]) ** 2 + 2 * ((v - md) - (want[k] - mw)) ** 2, 0);
        if (dist < bd) { bd = dist; best = j; }
      });
      return best;
    });
  }
  const ROLE = () => {
    const P = App.P, F = P.font || {};
    const r = {}; const add = (i, t) => { r[i] = r[i] ? r[i] + ", " + t : t; };
    add(F.fg === undefined ? 15 : F.fg, "text");
    if (F.shadow !== null) add(F.shadow === undefined ? 0 : F.shadow, "text shadow");
    add(3, "hit flash"); add(4, "logo shadow / arrow"); add(15, "logo, cream");
    return r;
  };

  App.tabs.palettes = function () {
    const P = App.P, pals = App.pals(), pi = Math.min(App.sel.palette || 0, pals.length - 1), Pa = pals[pi];
    App.sel.palette = pi;
    const used = id => [...P.levels.filter(l => (l.palette || pals[0].id) === id).map(l => l.id), ...(((P.title || {}).palette || pals[0].id) === id ? ["title"] : []), ...(P.hud_palette === id ? ["HUD"] : [])];
    const list = App.list(pals, pi, i => { App.sel.palette = i; App.render(); }, [
      h("button", { class: "small", disabled: pals.length >= LAY.limits.palettes || null, onclick: () => App.commit(P => {
        const c = App.deep(pals[pi]); c.id = App.uniqueId(c.id, P.palettes.map(p => p.id)); P.palettes.push(c); App.sel.palette = P.palettes.length - 1;
      }) }, "Duplicate"),
      h("button", { class: "small danger", disabled: pals.length <= 1 || null, onclick: () => {
        const u = used(Pa.id); if (u.length) return toast(`Used by ${u.join(", ")} — give them another palette first`, "bad");
        App.commit(P => { P.palettes.splice(pi, 1); App.sel.palette = Math.max(0, pi - 1); });
      } }, "Delete")],
      p => [h("div", { class: "palstrip" }, p.colors.map(c => h("i", { style: { background: rgbCss(c) } }))), h("div", { class: "nm" }, p.id, h("div", { class: "sub" }, used(p.id).join(", ") || "unused"))]);
    const roles = ROLE();
    const slots = h("div", { class: "palslots" }, Pa.colors.map((c, i) => h("div", { class: "pslot" },
      h("div", { class: "big", style: { background: rgbCss(c) }, title: "Click to pick a colour", onclick: e => {
        const close = App.popup(e.currentTarget, [h("div", { class: "hint", style: { marginBottom: "6px" } }, `Slot ${i}: the Genesis's 512 colours`),
          App.smsColorPicker(c, nc => { close(); App.commit(P => { P.palettes[pi].colors[i] = nc; }); })]);
      } }),
      h("div", { class: "t" }, `${i}`, roles[i] ? h("span", { class: "hint" }, " · " + roles[i]) : null),
      h("div", { class: "row tight", title: "On east/west walls this slot is drawn as…" }, h("span", { class: "hint" }, "shade"),
        h("select", { onchange: e => App.commit(P => { P.palettes[pi].shade[i] = Number(e.target.value); }) },
          Pa.colors.map((d, j) => h("option", { value: j, selected: Pa.shade[i] === j || null }, j))),
        h("i", { class: "mini", style: { background: rgbCss(Pa.colors[Pa.shade[i]]) } })))));
    // a preview: the first level that uses this palette, else level 1, drawn with it
    const cv = h("canvas", { class: "view3d", style: { maxWidth: "320px" } });
    const draw = () => {
      const g = App.good; if (!g) return;
      const L = P.levels.find(l => (l.palette || pals[0].id) === Pa.id) || P.levels[0];
      const gi = g.project.levels.findIndex(l => l.id === L.id); if (gi < 0) return;
      const st = (g.project.start[0] === L.id) ? g.project.start : [L.id, 1, 1, 2];
      const img = App.view3d(g, gi, st[1], st[2], st[3], 0);
      if (img) App.screen3d(cv, img, Pa.colors);
    };
    App.onCompiled = draw; setTimeout(draw);
    const samples = h("div", { class: "row" }, [P.themes[0] && P.themes[0].walls[0].tex, P.themes[0] && P.themes[0].flats[0].tex, P.monsters[0] && P.monsters[0].sprite[0], P.npcs && P.npcs[0] && P.npcs[0].sprite]
      .filter(Boolean).map(t => { const k = Pix.thumb(LAY, t, t.length <= 32 ? 2 : 1); k.style.borderRadius = "4px"; return k; }),
      P.themes[0] ? (() => { const k = Pix.thumb(LAY, P.themes[0].walls[0].tex, 1, { dark: true, shade: Pa.shade }); k.style.borderRadius = "4px"; k.title = "the same wall, shaded (east/west)"; return k; })() : null);
    return h("div", {},
      h("h2", {}, "Palettes"),
      h("div", { class: "split" },
        h("div", {}, list, h("div", { class: "hint", style: { marginTop: "6px" } }, `${pals.length}/${LAY.limits.palettes}. Each level picks one for its 3D view (Levels ▸ Level properties), and so do the title and the HUD.`),
          h("div", { class: "card", style: { marginTop: "10px" } }, h("h3", {}, "HUD palette"),
            h("div", { class: "row" }, App.sel_(P.hud_palette, pals.map(p => p.id), (P, v) => { P.hud_palette = v; }),
              h("span", { class: "hint" }, "The text, boxes and minimap use this palette on every screen (the Genesis has a palette for the view and one for the HUD).")))),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, "Palette"),
            h("div", { class: "row", style: { marginBottom: "10px" } }, h("label", {}, "Name"), h("input", { type: "text", value: Pa.id, onchange: e => {
              const v = App.uniqueId(e.target.value, pals.filter((_, i) => i !== pi).map(p => p.id));
              App.commit(P => { for (const L of P.levels) if (L.palette === Pa.id) L.palette = v; if (P.title && P.title.palette === Pa.id) P.title.palette = v; P.palettes[pi].id = v; });
            } }), h("span", { class: "hint" }, "used by " + (used(Pa.id).join(", ") || "nothing yet"))),
            slots,
            h("div", { class: "hint", style: { marginTop: "8px" } }, "Textures and sprites store slot numbers, so changing a slot recolours everything drawn with it on the levels that use this palette. Click a colour to change it."),
            h("div", { class: "row", style: { marginTop: "8px" } },
              h("button", { class: "small", onclick: () => App.commit(P => { P.palettes[pi].shade = autoShade(P.palettes[pi].colors); }) }, "Shading: pick darker slots automatically"),
              h("button", { class: "small", onclick: () => App.commit(P => { P.palettes[pi].shade = ENGINE.project.palettes[0].shade.slice(); }) }, "Shading: default"),
              h("span", { class: "hint" }, "Walls facing east or west draw each slot as its shade. Each palette has its own shading, so levels that share a texture set but not a palette are each shaded right (each such pair adds an 88 KiB texture blob to the ROM)."))),
          h("div", { class: "card" }, h("h3", {}, "Preview"), h("div", { class: "row", style: { alignItems: "flex-start", gap: "16px" } }, cv, samples)))));
  };

  // ------------------------------------------------------------------ font + HUD
  function hudTilesNow() {
    const P = App.P, F = P.font, H = P.hud;
    const un = rows => DCC.unpix(rows, LAY.transp);
    return DCC.hudTiles(un(H.bg), F.glyphs, F.fg, F.shadow, H.frame.map(un), un(H.arrow).map(r => r.map(v => v === LAY.transp ? 0 : v)));
  }
  App.hudTilesNow = hudTilesNow;
  App.textBoxMap = (text, w, n) => sampleMap(text, w, n);
  function tileCanvas(px, s) {
    const c = h("canvas", { width: 8, height: 8 }), x = c.getContext("2d");
    px.forEach((r, y) => r.forEach((v, xx) => { x.fillStyle = Pix.css(LAY, v); x.fillRect(xx, y, 1, 1); }));
    c.style.width = c.style.height = (8 * (s || 3)) + "px"; c.style.imageRendering = "pixelated";
    return c;
  }
  /* text in the game's tiles: a 32-column strip */
  App.drawTiles = function (cv, map, tiles) {
    const w = map[0].length, hh = map.length, ctx = cv.getContext("2d");
    cv.width = w * 8; cv.height = hh * 8;
    const id = ctx.createImageData(w * 8, hh * 8);
    for (let ty = 0; ty < hh; ty++) for (let tx = 0; tx < w; tx++) {
      const t = tiles[map[ty][tx]] || tiles[0];
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const [r, g, b] = Pix.rgbOf(LAY, t[y][x]), o = ((ty * 8 + y) * w * 8 + tx * 8 + x) * 4;
        id.data[o] = r; id.data[o + 1] = g; id.data[o + 2] = b; id.data[o + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
  };
  const fontIdx = ch => 1 + LAY.font.indexOf(ch);
  function sampleMap(text, w, nlines) {
    const T0 = 1 + LAY.font.length, rows = [];
    const lines = App.wrap(text, w - 2).slice(0, nlines || 3);
    while (nlines && lines.length < nlines) lines.push("");
    rows.push([T0, ...new Array(w - 2).fill(T0 + 1), T0 + 2]);
    for (const ln of lines) rows.push([T0 + 3, ...Array.from(ln.padEnd(w - 2, " "), c => c === " " ? 0 : fontIdx(c)), T0 + 4]);
    rows.push([T0 + 5, ...new Array(w - 2).fill(T0 + 6), T0 + 7]);
    return rows;
  }

  function glyphEditor(ch, rows) {
    const S = 34, cv = h("canvas", { width: 7 * S, height: 7 * S, class: "pxcanvas" });
    const ctx = cv.getContext("2d");
    let g = rows.map(r => Array.from(r)), down = false, val = "1";
    const F = App.P.font;
    const draw = () => {
      ctx.fillStyle = Pix.css(LAY, App.P.hud.bg[0] ? HEX.indexOf(App.P.hud.bg[0][0]) : 10); ctx.fillRect(0, 0, cv.width, cv.height);
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) if (g[y][x] === "1") { ctx.fillStyle = Pix.css(LAY, F.fg); ctx.fillRect(x * S + 1, y * S + 1, S - 2, S - 2); }
      ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.beginPath();
      for (let i = 1; i < 7; i++) { ctx.moveTo(i * S + .5, 0); ctx.lineTo(i * S + .5, 7 * S); ctx.moveTo(0, i * S + .5); ctx.lineTo(7 * S, i * S + .5); }
      ctx.stroke();
      ctx.strokeStyle = "rgba(224,168,79,.5)"; ctx.strokeRect(0.5, 0.5, 5 * S, 7 * S - 1);
    };
    const at = e => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * 7), Math.floor((e.clientY - r.top) / r.height * 7)]; };
    cv.onpointerdown = e => { e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (er) { } const [x, y] = at(e); if (x < 0 || y < 0 || x > 6 || y > 6) return; val = g[y][x] === "1" ? "0" : "1"; g[y][x] = val; down = true; draw(); };
    cv.onpointermove = e => { if (!down) return; const [x, y] = at(e); if (x < 0 || y < 0 || x > 6 || y > 6) return; if (g[y][x] !== val) { g[y][x] = val; draw(); } };
    cv.onpointerup = () => { if (!down) return; down = false; const nr = g.map(r => r.join("")); App.commit(P => { P.font.glyphs[ch] = nr; }); };
    cv.oncontextmenu = e => e.preventDefault();
    draw();
    const shift = (dx, dy) => App.commit(P => {
      const o = P.font.glyphs[ch].map(r => Array.from(r));
      P.font.glyphs[ch] = o.map((r, y) => r.map((_, x) => { const sx = x - dx, sy = y - dy; return sx >= 0 && sy >= 0 && sx < 7 && sy < 7 ? o[sy][sx] : "0"; }).join(""));
    });
    return h("div", {}, h("div", { class: "row tight", style: { marginBottom: "6px" } },
      h("b", { style: { fontSize: "16px", marginRight: "8px" } }, `'${ch}'`),
      [["←", -1, 0], ["→", 1, 0], ["↑", 0, -1], ["↓", 0, 1]].map(a => h("button", { class: "small", title: "Move the glyph", onclick: () => shift(a[1], a[2]) }, a[0])),
      h("button", { class: "small", onclick: () => App.commit(P => { P.font.glyphs[ch] = new Array(7).fill("0000000"); }) }, "Clear"),
      h("button", { class: "small", onclick: () => App.commit(P => { P.font.glyphs[ch] = ENGINE.project.font.glyphs[ch].slice(); }) }, "Default")),
      cv, h("div", { class: "hint" }, "Click or drag to draw. The orange box is the original 5×7 area; glyphs can use 7×7. The title logo letters are this font, doubled in height."));
  }

  function importFontSheet(file) {
    const img = new Image();
    img.onload = () => {
      const k = Math.max(1, Math.round(img.width / 128)), W = 16 * 8, Hh = Math.ceil(LAY.font.length / 16) * 8;
      const c = document.createElement("canvas"); c.width = W; c.height = Hh;
      const x = c.getContext("2d"); x.imageSmoothingEnabled = false;
      x.drawImage(img, 0, 0, img.width / k, img.height / k);
      const d = x.getImageData(0, 0, W, Hh).data, L = (px, py) => { const o = (py * W + px) * 4; return d[o] * 0.3 + d[o + 1] * 0.59 + d[o + 2] * 0.11; };
      const hist = new Map(); for (let i = 0; i < W * Hh; i++) { const v = Math.round(L(i % W, Math.floor(i / W)) / 16); hist.set(v, (hist.get(v) || 0) + 1); }
      const bgL = [...hist].sort((a, b) => b[1] - a[1])[0][0] * 16, dark = bgL < 128;
      const ink = (px, py) => dark ? L(px, py) > bgL + 40 : L(px, py) < bgL - 40;
      const glyphs = {};
      Array.from(LAY.font).forEach((ch, i) => {
        if (ch === " ") return;
        const cx = (i % 16) * 8, cy = Math.floor(i / 16) * 8;
        glyphs[ch] = Array.from({ length: 7 }, (_, y) => Array.from({ length: 7 }, (_, xx) => ink(cx + xx + 1, cy + y) ? "1" : "0").join(""));
      });
      App.commit(P => { const g = {}; for (const k of Object.keys(P.font.glyphs)) g[k] = glyphs[k]; P.font.glyphs = g; });
      toast("Font imported");
      URL.revokeObjectURL(img.src);
    };
    img.src = URL.createObjectURL(file);
  }
  function exportFontSheet() {
    const tiles = hudTilesNow(), rows = Math.ceil(LAY.font.length / 16), map = [];
    for (let r = 0; r < rows; r++) map.push(Array.from({ length: 16 }, (_, c) => { const i = r * 16 + c; return i < LAY.font.length ? 1 + i : 0; }));
    const cv = document.createElement("canvas"); App.drawTiles(cv, map, tiles);
    cv.toBlob(b => App.downloadBlob(b, "font.png", "image/png"));
  }

  App.tabs.font = function () {
    const P = App.P, F = P.font, H = P.hud;
    const tiles = hudTilesNow();
    const sel = App.sel.glyph && F.glyphs[App.sel.glyph] ? App.sel.glyph : "A";
    App.sel.glyph = sel;
    const grid = h("div", { class: "glyphs" }, Array.from(LAY.font).filter(c => c !== " ").map(ch =>
      h("div", { class: "gl" + (ch === sel ? " on" : ""), title: ch, onclick: () => { App.sel.glyph = ch; App.sel.hudTile = null; App.render(); } }, tileCanvas(tiles[fontIdx(ch)], 4))));
    const slotSel = (v, set, none) => h("select", { onchange: e => App.commit(P => set(P, e.target.value === "" ? null : Number(e.target.value))) },
      [...(none ? [h("option", { value: "", selected: v === null || null }, "none")] : []), ...Array.from({ length: 16 }, (_, i) => h("option", { value: i, selected: v === i || null }, `slot ${i}`))]);
    const file = h("input", { type: "file", accept: "image/*", style: "display:none", onchange: e => { if (e.target.files[0]) importFontSheet(e.target.files[0]); e.target.value = ""; } });
    // HUD tiles: background + frame pieces, laid out as a framed box
    const T0 = 1 + LAY.font.length, NAMES = ["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"];
    const hudSel = App.sel.hudTile;
    const cell = (label, idx, key) => h("div", { class: "gl" + (hudSel === key ? " on" : ""), title: label, onclick: () => { App.sel.hudTile = key; App.render(); } }, tileCanvas(tiles[idx], 6));
    const box = h("div", { class: "hudbox" },
      cell("top-left", T0, 0), cell("top", T0 + 1, 1), cell("top-right", T0 + 2, 2),
      cell("left", T0 + 3, 3), cell("background", 0, "bg"), cell("right", T0 + 4, 4),
      cell("bottom-left", T0 + 5, 5), cell("bottom", T0 + 6, 6), cell("bottom-right", T0 + 7, 7));
    let tileEd = null;
    if (hudSel !== null && hudSel !== undefined) {
      const rows = hudSel === "bg" ? H.bg : H.frame[hudSel];
      tileEd = h("div", { class: "card" }, h("h3", {}, `Editing: ${hudSel === "bg" ? "background tile" : "frame " + NAMES[hudSel]}`),
        Pix.editor({ LAY, rows, transparent: false, scale: 30, name: hudSel === "bg" ? "hud_bg" : "frame_" + NAMES[hudSel], preview: "tile",
          onCommit: r => App.commit(P => { if (hudSel === "bg") P.hud.bg = r; else P.hud.frame[hudSel] = r; }) }),
        h("div", { class: "row", style: { marginTop: "8px" } },
          h("button", { class: "small", onclick: () => App.commit(P => { if (hudSel === "bg") P.hud.bg = ENGINE.project.hud.bg.slice(); else P.hud.frame[hudSel] = ENGINE.project.hud.frame[hudSel].slice(); }) }, "Default"),
          hudSel !== "bg" ? h("button", { class: "small", title: "Rebuild the other 7 pieces by mirroring this one", onclick: () => App.commit(P => mirrorFrame(P, hudSel)) }, "Mirror to the other pieces") : null));
    }
    const sample = App.sel.sampleText || "THE QUICK BROWN FOX JUMPS|OVER 0123456789 LAZY DOGS!";
    const pv = h("canvas", { style: { width: "100%", maxWidth: "512px", imageRendering: "pixelated", borderRadius: "4px" } });
    App.drawTiles(pv, sampleMap(App.up(sample), 32), tiles);
    return h("div", {},
      h("h2", {}, "Font & HUD"),
      h("div", { class: "split", style: { gridTemplateColumns: "minmax(0, 1.1fr) minmax(0, 1fr)" } },
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, "Font"), grid,
            h("div", { class: "row", style: { marginTop: "10px" } },
              h("label", {}, "Text"), slotSel(F.fg, (P, v) => { P.font.fg = v === null ? 15 : v; }),
              h("label", {}, "Shadow"), slotSel(F.shadow, (P, v) => { P.font.shadow = v; }, true),
              h("span", { class: "grow", style: { flex: 1 } }),
              h("button", { class: "small", onclick: () => file.click(), title: "A PNG sheet: 16 characters per row in 8x8 cells, in the order shown (export one to see)" }, "Import sheet"),
              h("button", { class: "small", onclick: exportFontSheet }, "Export sheet"),
              h("button", { class: "small", onclick: () => App.commit(P => { P.font = App.deep(ENGINE.project.font); }) }, "Default font"), file),
            h("div", { class: "hint", style: { marginTop: "6px" } }, "Colours are slots of the HUD palette (Palettes tab).")),
          h("div", { class: "card" }, h("h3", {}, "Preview"), pv,
            h("input", { type: "text", value: sample, style: { width: "100%", marginTop: "8px" }, oninput: e => { App.sel.sampleText = e.target.value; App.drawTiles(pv, sampleMap(App.up(e.target.value), 32), tiles); } }))),
        h("div", {},
          h("div", { class: "card" }, glyphEditor(sel, F.glyphs[sel])),
          h("div", { class: "card" }, h("h3", {}, "HUD tiles"),
            h("div", { class: "row", style: { alignItems: "flex-start", gap: "16px" } }, box,
              h("div", { class: "hint", style: { maxWidth: "260px" } }, "The background tile fills every empty part of the screen (and sits behind each letter); the 8 frame pieces draw every box. Click one to edit it.")),
          ),
          tileEd)));
  };
  function mirrorFrame(P, k) {
    const src = P.hud.frame[k].map(r => Array.from(r));
    const hf = g => g.map(r => r.slice().reverse()), vf = g => g.slice().reverse(), tr = g => g.map((r, y) => r.map((_, x) => g[x][y]));
    const out = P.hud.frame.map(t => t.map(r => Array.from(r)));
    const set = (i, g) => { out[i] = g; };
    if (k === 0 || k === 2 || k === 5 || k === 7) {          // a corner -> all corners
      const tl = k === 0 ? src : k === 2 ? hf(src) : k === 5 ? vf(src) : hf(vf(src));
      set(0, tl); set(2, hf(tl)); set(5, vf(tl)); set(7, hf(vf(tl)));
    } else {                                                  // an edge -> all edges
      const top = k === 1 ? src : k === 6 ? vf(src) : k === 3 ? tr(src) : tr(hf(src));
      set(1, top); set(6, vf(top)); set(3, tr(top)); set(4, hf(tr(top)));
    }
    P.hud.frame = out.map(g => g.map(r => r.join("")));
  }
})();
