/* Pixel editor for textures and sprites: palette-indexed rows ("0".."f",
   "." = transparent).  Tools: pencil, line, rectangle, fill, picker, wrap
   scroll, mirror, rotate, PNG import (matched to the palette) / export.
   Colours are Genesis colours: 0-7 per channel. */
(function (root) {
  "use strict";
  const HEX = "0123456789abcdef";
  let clipboard = null;

  /* the palette the editor draws with: set by the app per tab (a level's palette, ...) */
  let curPal = null, curKey = "", curShade = null;
  function setPal(colors, shade) {
    curPal = colors; curShade = shade || null;
    curKey = (colors ? colors.map(c => c.join("")).join("") : "") + "|" + (shade ? shade.join(",") : "");
  }
  const LV = [0, 52, 87, 116, 144, 172, 206, 255];   /* the Genesis DAC levels */
  function rgbOf(LAY, i) { const p = (curPal || LAY.pal)[i] || [0, 0, 0]; return [LV[p[0]], LV[p[1]], LV[p[2]]]; }
  function css(LAY, i) { const [r, g, b] = rgbOf(LAY, i); return `rgb(${r},${g},${b})`; }

  /* draw rows onto a canvas context at scale s */
  function paint(ctx, LAY, rows, s, ox, oy, opts) {
    opts = opts || {};
    const h = rows.length, w = rows[0].length;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = rows[y][x];
      if (c === ".") {
        if (opts.checker) { ctx.fillStyle = ((x + y) & 1) ? "#2a2f3a" : "#343a47"; ctx.fillRect(ox + x * s, oy + y * s, s, s); }
        continue;
      }
      let i = HEX.indexOf(c);
      if (opts.dark) i = (opts.shade || curShade || LAY.dark)[i];
      if (opts.flash) i = 3;
      ctx.fillStyle = css(LAY, i);
      ctx.fillRect(ox + x * s, oy + y * s, s, s);
    }
  }
  /* a small canvas thumbnail */
  function thumb(LAY, rows, s, opts) {
    const c = document.createElement("canvas");
    c.width = rows[0].length * s; c.height = rows.length * s;
    paint(c.getContext("2d"), LAY, rows, s, 0, 0, Object.assign({ checker: true }, opts || {}));
    return c;
  }

  function nearest(LAY, r, g, b) {
    let best = 0, bd = 1e9;
    (curPal || LAY.pal).forEach((p, i) => {
      const d = (LV[p[0]] - r) ** 2 + (LV[p[1]] - g) ** 2 + (LV[p[2]] - b) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  function importPNG(LAY, file, w, h, transparent) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const x = c.getContext("2d");
        x.imageSmoothingEnabled = img.width > w * 2;
        x.drawImage(img, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h).data, rows = [];
        for (let y = 0; y < h; y++) {
          let r = "";
          for (let xx = 0; xx < w; xx++) {
            const o = (y * w + xx) * 4;
            const magenta = d[o] > 200 && d[o + 1] < 60 && d[o + 2] > 200;
            if (transparent && (d[o + 3] < 128 || magenta)) r += ".";
            else r += HEX[nearest(LAY, d[o], d[o + 1], d[o + 2])];
          }
          rows.push(r);
        }
        URL.revokeObjectURL(img.src);
        resolve(rows);
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
  function exportPNG(LAY, rows, name) {
    const c = document.createElement("canvas");
    c.width = rows[0].length; c.height = rows.length;
    const x = c.getContext("2d");
    const id = x.createImageData(c.width, c.height);
    rows.forEach((r, y) => Array.from(r).forEach((ch, xx) => {
      const o = (y * c.width + xx) * 4;
      if (ch === ".") { id.data[o] = 255; id.data[o + 1] = 0; id.data[o + 2] = 255; id.data[o + 3] = 0; return; }
      const [R, G, B] = rgbOf(LAY, HEX.indexOf(ch));
      id.data[o] = R; id.data[o + 1] = G; id.data[o + 2] = B; id.data[o + 3] = 255;
    }));
    x.putImageData(id, 0, 0);
    c.toBlob(b => { if (root.App && App.downloadBlob) return App.downloadBlob(b, name + ".png", "image/png"); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name + ".png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
  }

  /* editor(opts): {LAY, rows, transparent, scale, preview: "tile"|"wall"|"sprite"|"sky"|null, onCommit(rows), name} */
  function editor(o) {
    const LAY = o.LAY, W = o.rows[0].length, H = o.rows.length, S = o.scale;
    let grid = o.rows.map(r => Array.from(r));
    let tool = editor.tool || "pencil", prim = editor.prim != null ? editor.prim : 2, sec = editor.sec != null ? editor.sec : 0;
    if (!o.transparent) { if (prim === ".") prim = 0; if (sec === ".") sec = 0; }
    const wrap = h("div", { class: "pxed" });
    const tools = h("div", { class: "pxtools" });
    const TOOLS = [["pencil", "✎", "Pencil (P)"], ["line", "╱", "Line (L)"], ["rect", "▭", "Rectangle (R)"], ["fill", "◧", "Fill (F)"], ["pick", "⌖", "Pick colour (I)"]];
    const tb = {};
    for (const [t, ic, tip] of TOOLS) {
      tb[t] = h("button", { class: "tbtn" + (t === tool ? " on" : ""), title: tip, onclick: () => setTool(t) }, ic);
      tools.append(tb[t]);
    }
    tools.append(h("span", { class: "sep" }));
    const act = (ic, tip, fn) => tools.append(h("button", { class: "tbtn", title: tip, onclick: fn }, ic));
    act("⇆", "Mirror left-right", () => mutate(g => g.map(r => r.slice().reverse())));
    act("⇅", "Flip upside down", () => mutate(g => g.slice().reverse()));
    if (W === H) act("⟳", "Rotate 90°", () => mutate(g => g.map((r, y) => r.map((_, x) => g[W - 1 - x][y]))));
    act("←", "Scroll left (wraps)", () => mutate(g => g.map(r => [...r.slice(1), r[0]])));
    act("↑", "Scroll up (wraps)", () => mutate(g => [...g.slice(1), g[0]]));
    tools.append(h("span", { class: "sep" }));
    act("⧉", "Copy image", () => { clipboard = { w: W, h: H, g: grid.map(r => r.slice()) }; toast("Copied"); });
    act("⎘", "Paste image (same size)", () => {
      if (!clipboard) return toast("Nothing copied yet");
      if (clipboard.w !== W || clipboard.h !== H) return toast(`The copied image is ${clipboard.w}×${clipboard.h}`);
      mutate(() => clipboard.g.map(r => r.map(c => (c === "." && !o.transparent) ? "0" : c)));
    });
    const file = h("input", { type: "file", accept: "image/*", style: "display:none", onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      const rows = await importPNG(LAY, f, W, H, o.transparent);
      mutate(() => rows.map(r => Array.from(r)));
      e.target.value = "";
    } });
    act("⤒", `Import PNG (scaled to ${W}×${H}, matched to the palette${o.transparent ? "; magenta/alpha = transparent" : ""})`, () => file.click());
    act("⤓", "Export PNG", () => exportPNG(LAY, grid.map(r => r.join("")), o.name || "image"));
    tools.append(file);

    const cv = h("canvas", { class: "pxcanvas", width: W * S, height: H * S });
    const ctx = cv.getContext("2d");
    const pal = h("div", { class: "pxpal" });
    const swatch = {};
    const cols = [...(o.transparent ? ["."] : []), ...Array.from(HEX)];
    for (const c of cols) {
      const sw = h("div", { class: "sw" + (c === "." ? " tr" : ""), title: c === "." ? "transparent" : "colour " + HEX.indexOf(c) });
      if (c !== ".") sw.style.background = css(LAY, HEX.indexOf(c));
      sw.onpointerdown = e => { e.preventDefault(); if (e.button === 2) sec = c; else prim = c; editor.prim = prim; editor.sec = sec; markPal(); };
      sw.oncontextmenu = e => e.preventDefault();
      swatch[c] = sw; pal.append(sw);
    }
    const cur = h("div", { class: "pxcur" });
    pal.append(cur);
    function markPal() {
      for (const [c, sw] of Object.entries(swatch)) sw.classList.toggle("p1", c === prim), sw.classList.toggle("p2", c === sec);
      cur.textContent = "";
      cur.append(h("span", {}, "L"), swatchMini(prim), h("span", {}, "R"), swatchMini(sec));
    }
    function swatchMini(c) { const d = h("i", { class: "mini" + (c === "." ? " tr" : "") }); if (c !== ".") d.style.background = css(LAY, HEX.indexOf(c)); return d; }
    const prev = o.preview ? h("canvas", { class: "pxprev" }) : null;

    function draw(over) {
      const g = over || grid;
      ctx.fillStyle = "#1b1f27"; ctx.fillRect(0, 0, cv.width, cv.height);
      paint(ctx, LAY, g.map(r => r.join("")), S, 0, 0, { checker: true });
      if (S >= 8) {
        ctx.strokeStyle = "rgba(255,255,255,0.06)"; ctx.lineWidth = 1; ctx.beginPath();
        for (let x = 1; x < W; x++) { ctx.moveTo(x * S + 0.5, 0); ctx.lineTo(x * S + 0.5, H * S); }
        for (let y = 1; y < H; y++) { ctx.moveTo(0, y * S + 0.5); ctx.lineTo(W * S, y * S + 0.5); }
        ctx.stroke();
        if (W === H) {
          ctx.strokeStyle = "rgba(255,255,255,0.13)"; ctx.beginPath();
          ctx.moveTo(W * S / 2 + 0.5, 0); ctx.lineTo(W * S / 2 + 0.5, H * S); ctx.moveTo(0, H * S / 2 + 0.5); ctx.lineTo(W * S, H * S / 2 + 0.5); ctx.stroke();
        }
      }
      drawPrev(g);
    }
    function drawPrev(g) {
      if (!prev) return;
      const rows = g.map(r => r.join("")), px = prev.getContext("2d");
      if (o.preview === "tile" || o.preview === "wall") {
        const k = o.preview === "wall" ? 2 : 3, s = o.preview === "wall" ? 2 : 3;
        prev.width = W * s * k + (o.preview === "wall" ? W * s * 2 + 8 : 0); prev.height = H * s * k;
        for (let ty = 0; ty < k; ty++) for (let tx = 0; tx < k; tx++) paint(px, LAY, rows, s, tx * W * s, ty * H * s);
        if (o.preview === "wall") for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) paint(px, LAY, rows, s, W * s * k + 8 + tx * W * s, ty * H * s, { dark: true });
      } else if (o.preview === "sky") {
        prev.width = W * 2 * 3; prev.height = H * 2;
        for (let t = 0; t < 3; t++) paint(px, LAY, rows, 2, t * W * 2, 0);
      } else if (o.preview === "sprite") {
        prev.width = W + W * 2 + 24; prev.height = H * 2;
        px.fillStyle = "#4a5466"; px.fillRect(0, 0, prev.width, prev.height);
        paint(px, LAY, rows, 1, 4, H);
        paint(px, LAY, rows, 2, W + 16, 0);
      }
    }
    let down = false, start = null, btn = 0, last = null;
    const at = e => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) * cv.width / r.width / S), Math.floor((e.clientY - r.top) * cv.height / r.height / S)]; };
    const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    function linePts(x0, y0, x1, y1) {
      const pts = []; let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, er = dx + dy;
      for (;;) { pts.push([x0, y0]); if (x0 === x1 && y0 === y1) break; const e2 = 2 * er; if (e2 >= dy) { er += dy; x0 += sx; } if (e2 <= dx) { er += dx; y0 += sy; } }
      return pts;
    }
    function shape(a, b, c) {
      const g = grid.map(r => r.slice());
      if (tool === "line") for (const [x, y] of linePts(a[0], a[1], b[0], b[1])) { if (inb(x, y)) g[y][x] = c; }
      else if (tool === "rect") {
        const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inb(x, y) && (x === x0 || x === x1 || y === y0 || y === y1)) g[y][x] = c;
      }
      return g;
    }
    cv.oncontextmenu = e => e.preventDefault();
    cv.onpointerdown = e => {
      try { cv.setPointerCapture(e.pointerId); } catch (er) { }
      e.preventDefault();
      btn = e.button; const c = btn === 2 ? sec : prim, [x, y] = at(e);
      if (!inb(x, y)) return;
      if (tool === "pick" || e.altKey) { const v = grid[y][x]; if (btn === 2) sec = v; else prim = v; editor.prim = prim; editor.sec = sec; markPal(); return; }
      if (tool === "fill") {
        const from = grid[y][x]; if (from === c) return;
        const st = [[x, y]];
        while (st.length) { const [px, py] = st.pop(); if (!inb(px, py) || grid[py][px] !== from) continue; grid[py][px] = c; st.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]); }
        draw(); commit(); return;
      }
      down = true; start = [x, y]; last = [x, y];
      if (tool === "pencil") { grid[y][x] = c; draw(); }
    };
    cv.addEventListener("pointermove", e => {
      if (!down) return;
      const [x, y] = at(e), c = btn === 2 ? sec : prim;
      if (tool === "pencil") { for (const [px, py] of linePts(last[0], last[1], x, y)) if (inb(px, py)) grid[py][px] = c; last = [x, y]; draw(); }
      else draw(shape(start, [x, y], c));
    });
    cv.addEventListener("pointerup", e => {
      if (!down) return;
      down = false;
      if (tool === "line" || tool === "rect") grid = shape(start, at(e), btn === 2 ? sec : prim);
      draw(); commit();
    });
    function commit() { o.onCommit(grid.map(r => r.join(""))); }
    function mutate(fn) { grid = fn(grid); draw(); commit(); }
    function setTool(t) { tool = t; editor.tool = t; for (const [k, b] of Object.entries(tb)) b.classList.toggle("on", k === t); }
    wrap.tabIndex = 0;
    wrap.onkeydown = e => {
      const k = { p: "pencil", l: "line", r: "rect", f: "fill", i: "pick" }[e.key.toLowerCase()];
      if (k && !e.ctrlKey && !e.metaKey) { setTool(k); e.preventDefault(); }
    };
    markPal(); draw();
    wrap.append(tools, h("div", { class: "pxbody" }, cv, h("div", { class: "pxside" }, pal, prev ? h("div", { class: "pxprevwrap" }, h("div", { class: "lbl" }, o.preview === "wall" ? "tiled · east/west shade" : o.preview === "sprite" ? "sizes" : "tiled"), prev) : "")));
    return wrap;
  }

  // tiny DOM helper shared with app.js
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") e[k] = v;
      else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
      else if (k === "value") e.value = v;
      else if (k === "checked") e.checked = !!v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false && c !== "") e.append(c instanceof Node ? c : String(c));
    return e;
  }
  function toast(msg, kind) {
    let t = document.getElementById("toast");
    if (!t) { t = h("div", { id: "toast" }); document.body.append(t); }
    t.textContent = msg; t.className = "show " + (kind || "");
    clearTimeout(toast.tm); toast.tm = setTimeout(() => { t.className = ""; }, 2600);
  }
  root.Pix = { LV, editor, thumb, paint, css, rgbOf, importPNG, exportPNG, setPal, nearest, palKey: () => curKey, pal: () => curPal };
  root.h = h; root.toast = toast;
})(typeof globalThis !== "undefined" ? globalThis : this);
