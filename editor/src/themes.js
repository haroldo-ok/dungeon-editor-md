/* Texture sets: up to 4 walls, door / locked door / stairs, an optional extra
   wall, up to 5 floor-ceiling textures, a sky, and the open cell types. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const blank = (w, hh, c) => Array.from({ length: hh }, () => (c || "2").repeat(w));

  function slotList(T) {
    const S = [];
    T.walls.forEach((w, i) => S.push({ key: "w" + i, label: `Wall ${i + 1}`, tex: w.tex, ch: w.ch, kind: "wall", i }));
    S.push({ key: "door", label: "Door", tex: T.door, kind: "door" }, { key: "locked", label: "Locked door", tex: T.locked, kind: "door" }, { key: "stairs", label: "Stairs", tex: T.stairs, kind: "door" });
    if (T.extra) S.push({ key: "extra", label: "Extra wall", tex: T.extra.tex, ch: T.extra.ch, kind: "extra" });
    T.flats.forEach((f, i) => S.push({ key: "f" + i, label: f.name, tex: f.tex, kind: "flat", i }));
    S.push({ key: "sky", label: "Sky", tex: T.sky, kind: "sky" });
    return S;
  }
  function getTex(T, key) {
    if (key[0] === "w") return T.walls[+key.slice(1)] && T.walls[+key.slice(1)].tex;
    if (key[0] === "f") return T.flats[+key.slice(1)] && T.flats[+key.slice(1)].tex;
    if (key === "extra") return T.extra && T.extra.tex;
    return T[key];
  }
  function setTex(T, key, rows) {
    if (key[0] === "w") T.walls[+key.slice(1)].tex = rows;
    else if (key[0] === "f") T.flats[+key.slice(1)].tex = rows;
    else if (key === "extra") T.extra.tex = rows;
    else T[key] = rows;
  }
  function usedChars(T) { return new Set([...T.walls.map(w => w.ch), ...T.opens.map(o => o.ch), "D", "L", "S", "X", T.extra ? T.extra.ch : ""]); }
  function charUse(P, T, ch) {
    let n = 0; for (const L of P.levels) if (L.theme === T.id) for (const r of L.map) for (const c of r) if (c === ch) n++;
    return n;
  }
  function charInput(P, ti, T, cur, onSet) {
    return h("input", { type: "text", value: cur, maxlength: 1, title: "map character", onclick: e => e.stopPropagation(), onchange: e => {
      const v = e.target.value; if (!v || v === cur) return;
      if (usedChars(T).has(v) || "DLSX ".includes(v)) { toast(`'${v}' is already used in this texture set`, "bad"); e.target.value = cur; return; }
      App.commit(P => {
        const T2 = P.themes[ti]; onSet(T2, v);
        for (const L of P.levels) if (L.theme === T2.id) L.map = L.map.map(r => r.split(cur).join(v));
        if (T2.open_as === cur) T2.open_as = v;
      });
    } });
  }

  App.tabs.themes = function () {
    const P = App.P, ti = Math.min(App.sel.theme, P.themes.length - 1), T = P.themes[ti];
    App.sel.theme = ti;
    const list = App.list(P.themes, ti, i => { App.sel.theme = i; App.sel.slot = "w0"; App.render(); }, [
      h("button", { class: "small", disabled: P.themes.length >= LAY.limits.themes || null, onclick: () => App.commit(P => {
        const c = App.deep(P.themes[ti]); c.id = App.uniqueId(c.id, P.themes.map(t => t.id)); P.themes.push(c); App.sel.theme = P.themes.length - 1;
      }) }, "Duplicate"),
      h("button", { class: "small", disabled: P.themes.length >= LAY.limits.themes || null, onclick: () => App.commit(P => {
        const id = App.uniqueId("SET", P.themes.map(t => t.id));
        P.themes.push({ id, walls: [{ ch: "#", tex: blank(64, 64, "2") }], door: blank(64, 64, "5"), locked: blank(64, 64, "6"), stairs: blank(64, 64, "1"), extra: null,
          flats: [{ name: "floor", tex: blank(32, 32, "e") }, { name: "ceiling", tex: blank(32, 32, "1") }], opens: [{ ch: ".", floor: "floor", ceil: "ceiling" }, { ch: ",", floor: "floor", ceil: null }],
          sky: blank(128, 48, "c"), open_as: "." });
        App.sel.theme = P.themes.length - 1;
      }) }, "+ Blank"),
      h("button", { class: "small danger", disabled: P.themes.length <= 1 || null, onclick: () => {
        const u = App.usage("theme", T.id);
        if (u.length) return toast(`Used by ${u.join(", ")} — give those levels another texture set first`, "bad");
        App.ask(`Delete texture set ${T.id}?`).then(ok => ok && App.commit(P => { P.themes.splice(ti, 1); App.sel.theme = Math.max(0, ti - 1); }));
      } }, "Delete")],
      t => { const k = h("canvas", { width: 32, height: 32, style: { width: "28px", height: "28px", borderRadius: "3px" } }); k.getContext("2d").drawImage(App.texCanvas(t.walls[0].tex), 0, 0, 32, 32); return [k, h("div", { class: "nm" }, t.id, h("div", { class: "sub" }, App.usage("theme", t.id).join(", ") || "unused"))]; });

    const slots = slotList(T);
    if (!slots.some(s => s.key === App.sel.slot)) App.sel.slot = "w0";
    const cur = slots.find(s => s.key === App.sel.slot);
    const slotEl = s => {
      const sw = s.kind === "sky" ? 96 : 48, sh = s.kind === "sky" ? 36 : 48;
      const k = h("canvas", { width: sw, height: sh, class: s.kind === "sky" ? "wide" : "" });
      const kx = k.getContext("2d"); kx.imageSmoothingEnabled = false; kx.drawImage(App.texCanvas(s.tex), 0, 0, sw, sh);
      const kids = [k, s.kind === "flat" ? null : h("div", { class: "t" }, s.label)];
      if (s.kind === "wall") kids.push(h("div", { class: "row tight" }, charInput(P, ti, T, s.ch, (T2, v) => { T2.walls[s.i].ch = v; }),
        T.walls.length > 1 ? h("button", { class: "small danger", title: "Remove this wall", onclick: e => {
          e.stopPropagation();
          const n = charUse(P, T, s.ch); if (n) return toast(`'${s.ch}' is used in ${n} map cells — paint them over first`, "bad");
          App.commit(P => { P.themes[ti].walls.splice(s.i, 1); });
        } }, "✕") : null));
      if (s.kind === "extra") kids.push(h("div", { class: "row tight" }, charInput(P, ti, T, s.ch, (T2, v) => { T2.extra.ch = v; }),
        h("button", { class: "small danger", onclick: e => { e.stopPropagation(); const n = charUse(P, T, s.ch); if (n) return toast(`'${s.ch}' is used in ${n} map cells`, "bad"); App.commit(P => { P.themes[ti].extra = null; }); } }, "✕")));
      if (s.kind === "flat") kids.push(h("div", { class: "row tight" }, h("input", { type: "text", value: s.label, onclick: e => e.stopPropagation(), onchange: e => {
        const v = e.target.value.trim().toLowerCase().replace(/[^a-z0-9_]/g, ""); if (!v || v === s.label) return;
        if (T.flats.some(f => f.name === v)) return toast("That name is taken", "bad");
        App.commit(P => { const T2 = P.themes[ti]; T2.flats[s.i].name = v; for (const o of T2.opens) { if (o.floor === s.label) o.floor = v; if (o.ceil === s.label) o.ceil = v; } });
      } }), T.flats.length > 1 ? h("button", { class: "small danger", onclick: e => {
        e.stopPropagation();
        if (T.opens.some(o => o.floor === s.label || o.ceil === s.label)) return toast("An open cell type uses it — change that first", "bad");
        App.commit(P => { P.themes[ti].flats.splice(s.i, 1); });
      } }, "✕") : null));
      return h("div", { class: "slot" + (s.key === App.sel.slot ? " on" : ""), onclick: () => { App.sel.slot = s.key; App.render(); } }, kids);
    };
    const adds = [];
    if (T.walls.length < 4) adds.push(h("div", { class: "slot add", onclick: () => App.commit(P => {
      const T2 = P.themes[ti], ch = Array.from(App.WALL_POOL).find(c => !usedChars(T2).has(c));
      T2.walls.push({ ch, tex: App.deep(T2.walls[0].tex) }); App.sel.slot = "w" + (T2.walls.length - 1);
    }) }, "+ wall"));
    if (!T.extra) adds.push(h("div", { class: "slot add", title: "One more wall type, e.g. a lever", onclick: () => App.commit(P => {
      const T2 = P.themes[ti], ch = Array.from(App.WALL_POOL).find(c => !usedChars(T2).has(c));
      T2.extra = { ch, tex: App.deep(T2.walls[0].tex) }; App.sel.slot = "extra";
    }) }, "+ extra wall"));
    if (T.flats.length < 5) adds.push(h("div", { class: "slot add", onclick: () => App.commit(P => {
      const T2 = P.themes[ti]; let n = "flat" + (T2.flats.length + 1); while (T2.flats.some(f => f.name === n)) n += "x";
      T2.flats.push({ name: n, tex: App.deep(T2.flats[0].tex) }); App.sel.slot = "f" + (T2.flats.length - 1);
    }) }, "+ floor / ceiling"));

    const W = cur.tex[0].length, H = cur.tex.length;
    const ed = Pix.editor({ LAY, rows: cur.tex, transparent: false, scale: W === 128 ? 5 : W === 32 ? 12 : 7, name: `${T.id}_${cur.label}`.replace(/\s+/g, "_"),
      preview: cur.kind === "sky" ? "sky" : cur.kind === "flat" ? "tile" : "wall",
      onCommit: rows => App.commit(P => setTex(P.themes[ti], cur.key, rows)) });

    const flats = T.flats.map(f => f.name);
    const opens = h("table", { class: "grid" },
      h("tr", {}, h("th", {}, "map char"), h("th", {}, "floor"), h("th", {}, "ceiling"), h("th", {}, "cells using it"), h("th", {}, "")),
      T.opens.map((o, oi) => h("tr", {},
        h("td", {}, charInput(P, ti, T, o.ch, (T2, v) => { T2.opens[oi].ch = v; })),
        h("td", {}, App.sel_(o.floor, flats, (P, v) => { P.themes[ti].opens[oi].floor = v; })),
        h("td", {}, App.sel_(o.ceil, [[null, "— open sky —"], ...flats], (P, v) => { P.themes[ti].opens[oi].ceil = v; })),
        h("td", { class: "hint" }, charUse(P, T, o.ch)),
        h("td", {}, T.opens.length > 1 ? h("button", { class: "small danger", onclick: () => {
          const n = charUse(P, T, o.ch); if (n) return toast(`Used in ${n} map cells — paint them over first`, "bad");
          if (T.open_as === o.ch) return toast("Opened doors turn into this one — pick another below first", "bad");
          App.commit(P => { P.themes[ti].opens.splice(oi, 1); });
        } }, "✕") : null))));

    return h("div", {},
      h("h2", {}, "Texture sets"),
      h("div", { class: "split" },
        h("div", {}, list,
          h("div", { class: "card", style: { marginTop: "12px" } }, h("h3", {}, "Set"),
            h("div", { class: "form stack" }, ...App.field("Id", h("input", { type: "text", value: T.id, onchange: e => {
              const v = App.uniqueId(e.target.value, P.themes.filter((_, i) => i !== ti).map(t => t.id));
              App.commit(P => { App.renameRefs(P, "theme", T.id, v); P.themes[ti].id = v; });
            } }))),
            h("div", { class: "hint", style: { marginTop: "6px" } }, "Each set used with a palette is one 88 KiB texture blob in the ROM (the walls are pre-shaded with that palette's shading)."))),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, "Textures"), h("div", { class: "slots" }, slots.map(slotEl), adds),
            h("div", { class: "hint", style: { marginTop: "8px" } }, "Walls, doors and stairs are 64×64; floors and ceilings 32×32 (they tile); the sky is 128×48 and repeats 4 times around you. A secret wall (X) looks like wall 1.")),
          h("div", { class: "card" }, h("h3", {}, `Editing: ${cur.label}`), ed),
          h("div", { class: "card" }, h("h3", {}, "Open cell types"),
            h("div", { class: "hint", style: { marginBottom: "6px" } }, "Each open map character pairs a floor with a ceiling (or open sky). At most 4 different floors and 3 different ceilings per set. The level editor adds new pairs for you."),
            opens,
            h("div", { class: "row", style: { marginTop: "8px" } }, h("span", { class: "hint" }, "Opened doors and secret walls become"),
              App.sel_(T.open_as, T.opens.map(o => [o.ch, `'${o.ch}'  ${o.floor} / ${o.ceil || "sky"}`]), (P, v) => { P.themes[ti].open_as = v; }))))));
  };
})();
