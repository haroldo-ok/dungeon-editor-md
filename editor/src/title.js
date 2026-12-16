/* The title screen: a text logo or an image over the slowly turning view, or
   a full-screen picture (128x96, drawn with 2x2 pixels like the view, in the
   title palette). */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const HEX = "0123456789abcdef";
  const ui = { palMode: "title", dither: false, fit: "cover" };
  const lv = () => Pix.LV;

  function loadImage(file) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  function pixelsOf(img, w, hh, fit, transparent) {
    const c = document.createElement("canvas"); c.width = w; c.height = hh;
    const x = c.getContext("2d");
    x.imageSmoothingEnabled = img.width > w * 1.5;
    if (fit === "stretch") x.drawImage(img, 0, 0, w, hh);
    else {
      const s = fit === "cover" ? Math.max(w / img.width, hh / img.height) : Math.min(w / img.width, hh / img.height);
      const dw = img.width * s, dh = img.height * s;
      if (!transparent) { x.fillStyle = "#000"; x.fillRect(0, 0, w, hh); }
      x.drawImage(img, (w - dw) / 2, (hh - dh) / 2, dw, dh);
    }
    return x.getImageData(0, 0, w, hh).data;
  }
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const snap = v => { let best = 0, bd = 1e9; lv().forEach((l, i) => { const d = Math.abs(l - v); if (d < bd) { bd = d; best = i; } }); return best; };
  /* 16 Genesis colours (0-7 per channel) for an image: k-means, then snapped */
  function autoPalette(data) {
    const n = data.length / 4, pts = [];
    for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 6000))) pts.push([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]);
    let cent = [];
    for (let k = 0; k < 16; k++) cent.push(pts[Math.floor((k + 0.5) / 16 * pts.length)].slice());
    for (let round = 0; round < 8; round++) {
      const sum = cent.map(() => [0, 0, 0, 0]);
      for (const p of pts) { let bi = 0, bd = 1e9; cent.forEach((c, k) => { const d = d2(p, c); if (d < bd) { bd = d; bi = k; } }); for (let t = 0; t < 3; t++) sum[bi][t] += p[t]; sum[bi][3]++; }
      cent = cent.map((c, k) => sum[k][3] ? [0, 1, 2].map(t => sum[k][t] / sum[k][3]) : c);
    }
    let pal = cent.map(c => c.map(snap));
    const key = c => c.join();
    pal = pal.filter((c, i) => pal.findIndex(q => key(q) === key(c)) === i);
    pal.sort((a, b) => (a[0] * .3 + a[1] * .59 + a[2] * .11) - (b[0] * .3 + b[1] * .59 + b[2] * .11));
    while (pal.length < 16) pal.push([0, 0, 0]);
    return pal;
  }
  /* image -> palette indices, optionally Floyd-Steinberg dithered; alpha < 128 -> '.' when transparent */
  function quantize(data, w, hh, colors, dither, transparent) {
    const P = colors.map(c => c.map(v => lv()[v])), buf = Float32Array.from(data), rows = [];
    for (let y = 0; y < hh; y++) {
      let r = "";
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (transparent && (data[o + 3] < 128 || (data[o] > 200 && data[o + 1] < 60 && data[o + 2] > 200))) { r += "."; continue; }
        const p = [buf[o], buf[o + 1], buf[o + 2]];
        let bi = 0, bd = 1e9; P.forEach((c, k) => { const d = d2(p, c); if (d < bd) { bd = d; bi = k; } });
        r += HEX[bi];
        if (dither) {
          const e = [0, 1, 2].map(t => p[t] - P[bi][t]);
          const add = (dx, dy, f) => { const xx = x + dx, yy = y + dy; if (xx < 0 || xx >= w || yy >= hh) return; const q = (yy * w + xx) * 4; for (let t = 0; t < 3; t++) buf[q + t] += e[t] * f; };
          add(1, 0, 7 / 16); add(-1, 1, 3 / 16); add(0, 1, 5 / 16); add(1, 1, 1 / 16);
        }
      }
      rows.push(r);
    }
    return rows;
  }
  App.titleTools = { autoPalette, quantize, pixelsOf, loadImage };

  App.titleCard = function (pv, titleCellWall) {
    const P = App.P, TI = P.title, pals = App.pals();
    const modeBtn = (m, label) => h("button", { class: "small" + (TI.mode === m ? " primary" : ""), onclick: () => App.commit(P => {
      P.title.mode = m;
      if (m === "image" && !P.title.image) P.title.image = Array.from({ length: 48 }, () => ".".repeat(64));
      if (m === "picture" && !P.title.picture) P.title.picture = Array.from({ length: 96 }, () => "a".repeat(128));
    }) }, label);
    const card = h("div", { class: "card" }, h("h3", {}, "Title screen"),
      h("div", { class: "row", style: { marginBottom: "10px" } }, modeBtn("logo", "Text logo"), modeBtn("image", "Image logo"), modeBtn("picture", "Full-screen picture")),
      h("div", { class: "row", style: { marginBottom: "8px" } }, h("label", {}, "Palette"),
        App.sel_(TI.palette, pals.map(p => p.id), (P, v) => { P.title.palette = v; })));
    if (TI.mode !== "picture") {
      const at = TI.at || [9, 9];
      card.append(h("div", { class: "row", style: { marginBottom: "8px" } }, h("label", {}, "The view turns around cell"),
        "x", App.num(at[0], (P, v) => { P.title.at = [v, (P.title.at || [9, 9])[1]]; }, 1, 30),
        "y", App.num(at[1], (P, v) => { P.title.at = [(P.title.at || [9, 9])[0], v]; }, 1, 30),
        h("span", { class: "hint" }, "of the starting level"), titleCellWall ? h("span", { class: "pill warn" }, "that cell is a wall") : null));
    }
    if (TI.mode === "logo") {
      card.append(h("div", { class: "form" },
        ...App.field("Logo line 1", App.text((P.text.logo || [])[0] || "", (P, v) => { P.text.logo[0] = v; }, { max: 10 })),
        ...App.field("Logo line 2", App.text((P.text.logo || [])[1] || "", (P, v) => { if (v) P.text.logo[1] = v; else P.text.logo.splice(1); }, { max: 10, ph: "(optional)" }))),
        h("div", { style: { marginTop: "10px" } }, pv),
        h("div", { class: "hint" }, "The letters are the game's font (Font & HUD tab), with a gradient, outline and shadow."));
    } else if (TI.mode === "image") {
      const file = h("input", { type: "file", accept: "image/*", style: "display:none", onchange: async e => {
        const f = e.target.files[0]; if (!f) return; e.target.value = "";
        const img = await loadImage(f);
        const rows = quantize(pixelsOf(img, 64, 48, ui.fit === "cover" ? "fit" : ui.fit, true), 64, 48, App.palById(TI.palette).colors, ui.dither, true);
        App.commit(P => { P.title.image = rows; });
      } });
      card.append(h("div", { class: "row", style: { marginBottom: "8px" } },
        h("button", { class: "small", onclick: () => file.click() }, "Import image…"), file,
        App.check(ui.dither, () => { ui.dither = !ui.dither; }, "dither"),
        h("span", { class: "hint" }, "64×48, drawn over the turning view at 4× (a pixel is 4×4 on screen); transparent (or magenta) pixels let the view show through.")),
        h("div", { class: "row", style: { alignItems: "flex-start", gap: "14px" } },
          Pix.editor({ LAY, rows: TI.image, transparent: true, scale: 6, name: "title_image", onCommit: r => App.commit(P => { P.title.image = r; }) }),
          pv));
    } else {
      const file = h("input", { type: "file", accept: "image/*", style: "display:none", onchange: async e => {
        const f = e.target.files[0]; if (!f) return; e.target.value = "";
        toast("Converting…");
        const img = await loadImage(f), data = pixelsOf(img, 128, 96, ui.fit);
        if (ui.palMode === "auto") {
          const colors = autoPalette(data);
          App.commit(P => {
            let p = P.palettes.find(q => q.id === "TITLE");
            if (!p) {
              if (P.palettes.length >= LAY.limits.palettes) { toast(`No room for a new palette (at most ${LAY.limits.palettes}): pick an existing one`, "bad"); return; }
              p = { id: "TITLE", colors, shade: Array.from({ length: 16 }, (_, i) => i) }; P.palettes.push(p);
            } else p.colors = colors;
            P.title.palette = "TITLE";
            P.title.picture = quantize(data, 128, 96, colors, ui.dither, false);
          });
        } else App.commit(P => { P.title.picture = quantize(data, 128, 96, App.palById(P.title.palette).colors, ui.dither, false); });
        toast("Picture converted");
      } });
      card.append(
        h("div", { class: "row", style: { marginBottom: "8px" } },
          h("button", { class: "small primary", onclick: () => file.click() }, "Import picture…"), file,
          h("label", {}, "colours"), h("select", { onchange: e => { ui.palMode = e.target.value; } },
            [h("option", { value: "title", selected: ui.palMode === "title" || null }, "the title palette"), h("option", { value: "auto", selected: ui.palMode === "auto" || null }, "best 16 (palette TITLE)")]),
          h("select", { onchange: e => { ui.fit = e.target.value; } }, [["cover", "fill (crop)"], ["fit", "fit (bars)"], ["stretch", "stretch"]].map(([v, t]) => h("option", { value: v, selected: ui.fit === v || null }, t))),
          App.check(ui.dither, () => { ui.dither = !ui.dither; }, "dither")),
        h("div", { class: "hint", style: { marginBottom: "8px" } }, "128×96, shown with 2×2 pixels over the whole view (256×192); the text rows below it come from the Screens tab. Music: the title song."),
        Pix.editor({ LAY, rows: TI.picture, transparent: false, scale: 4, name: "title_picture", onCommit: r => App.commit(P => { P.title.picture = r; }) }));
    }
    return card;
  };
})();
