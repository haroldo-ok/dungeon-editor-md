/* Genesis Dungeon Editor - core: project state, undo, autosave, live compile,
   header / navigation / status bar, and the Game tab. */
(function () {
  "use strict";
  const LAY = ENGINE.layout;
  const STORE = "mddc-project-v1";
  const App = window.App = {
    LAY, P: null, tab: "levels", undo: [], redo: [], result: null, good: null, template: null,
    sel: { level: 0, cell: [1, 1], facing: 2, theme: 0, slot: "w0", monster: 0, mframe: 0, prop: 0, decor: 0, song: 0, voice: 0, screen: "explore" },
    tabs: {}
  };
  const deep = o => JSON.parse(JSON.stringify(o));
  App.deep = deep;

  // ------------------------------------------------------------------ state
  App.commit = function (fn, opts) {
    opts = opts || {};
    const before = JSON.stringify(App.P);
    fn(App.P);
    const after = JSON.stringify(App.P);
    if (after === before) { if (opts.render !== false) App.render(); return; }
    App.undo.push(before); if (App.undo.length > 150) App.undo.shift();
    App.redo = [];
    App.changed(opts);
  };
  App.changed = function (opts) {
    opts = opts || {};
    try { localStorage.setItem(STORE, JSON.stringify(App.P)); } catch (e) { }
    App.scheduleCompile();
    if (opts.render !== false) App.render();
    updateUndo();
  };
  function updateUndo() {
    const u = document.getElementById("undo"), r = document.getElementById("redo");
    if (u) u.disabled = !App.undo.length; if (r) r.disabled = !App.redo.length;
  }
  App.doUndo = () => { if (!App.undo.length) return; App.redo.push(JSON.stringify(App.P)); App.P = JSON.parse(App.undo.pop()); App.fixSel(); App.changed(); };
  App.doRedo = () => { if (!App.redo.length) return; App.undo.push(JSON.stringify(App.P)); App.P = JSON.parse(App.redo.pop()); App.fixSel(); App.changed(); };
  App.fixSel = () => {
    const S = App.sel, P = App.P, cl = (v, n) => Math.max(0, Math.min(v, n - 1));
    S.level = cl(S.level, P.levels.length); S.theme = cl(S.theme, P.themes.length); S.monster = cl(S.monster, P.monsters.length);
    S.prop = cl(S.prop, P.props.length); S.npc = cl(S.npc || 0, (P.npcs || []).length); S.decor = cl(S.decor, P.decor.length); S.song = cl(S.song, P.songs.length);
  };
  App.load = function (P, label) {
    if (P && P.format === "sms-dungeon-project") { toast("That is an SMS Dungeon project: the Genesis editor uses its own format (64x64 art, 32x32 maps)", "bad"); return; }
    if (!P || P.format !== "md-dungeon-project") { toast("That file is not a Genesis Dungeon project", "bad"); return; }
    if (App.P) { App.undo.push(JSON.stringify(App.P)); App.redo = []; }
    App.P = App.migrate(P); App.fixSel(); App.sel.level = Math.min(App.sel.level, P.levels.length - 1);
    App.changed();
    if (label) toast(label);
  };

  // ------------------------------------------------------------------ compile
  let ctm = null;
  App.scheduleCompile = () => { clearTimeout(ctm); ctm = setTimeout(App.compileNow, 200); };
  App.compileNow = () => {
    clearTimeout(ctm);
    if (!App.engine) return null;
    let r;
    try { r = DCC.compile(deep(App.P), LAY, App.engine); }
    catch (e) { console.error(e); r = { errors: [{ message: "Internal error: " + e.message }] }; }
    App.result = r;
    if (!r.errors.length) App.good = r;
    status();
    App.onCompiled && App.onCompiled();
    return r;
  };
  function status() {
    const f = document.getElementById("status"); if (!f) return;
    const r = App.result; f.textContent = "";
    if (!r) { f.append(h("span", {}, "Loading engine…")); return; }
    const errs = h("div", { id: "errors" }, r.errors.map(e => h("div", { onclick: () => { App.goto(e.where); errs.classList.remove("show"); } }, e.message)));
    if (r.errors.length) {
      f.append(h("span", { class: "st bad", onclick: () => errs.classList.toggle("show") }, `✗ ${r.errors.length} problem${r.errors.length > 1 ? "s" : ""} — click to see`), errs);
      f.append(h("span", { class: "hint" }, App.good ? "preview and play use the last valid version" : ""));
    } else {
      const s = r.stats;
      const meter = (lbl, used, tot, unit) => h("span", { class: "meter", title: `${used}${unit || ""} / ${tot}${unit || ""}` }, lbl, h("i", {}, h("b", { style: { width: Math.min(100, used / tot * 100) + "%" } })));
      f.append(h("span", { class: "st ok" }, "✓ Ready to build"), h("span", {}, `ROM ${(s.romKiB / 1024).toFixed(2)} MiB`),
        meter("ROM", s.romKiB, 4096, " KiB"), meter("script", s.script, 65535, " bytes"),
        h("span", { class: "long" }, `objects ${s.objects}/${LAY.limits.objects} · events ${s.events}/${LAY.limits.events} · messages ${s.messages}/${LAY.limits.messages} · flags ${s.flags}/${LAY.limits.flags}`));
    }
  }
  App.goto = function (w) {
    if (!w) return;
    if (w.tab) App.tab = w.tab;
    if (w.level) { const i = App.P.levels.findIndex(l => l.id === w.level); if (i >= 0) App.sel.level = i; }
    if (w.at) App.sel.cell = [w.at[0], w.at[1]];
    if (w.id) {
      const find = (arr, k) => { const i = arr.findIndex(x => x.id === w.id); if (i >= 0) App.sel[k] = i; };
      if (w.tab === "themes") find(App.P.themes, "theme");
      if (w.tab === "monsters") find(App.P.monsters, "monster");
      if (w.tab === "props") find(App.P.props, "prop");
      if (w.tab === "decor") find(App.P.decor, "decor");
      if (w.tab === "npcs") find(App.P.npcs, "npc");
      if (w.tab === "music") find(App.P.songs, "song");
    }
    if (w.screen) App.sel.screen = w.screen;
    App.render();
  };

  // ------------------------------------------------------------------ palettes
  App.pals = () => (App.P.palettes && App.P.palettes.length) ? App.P.palettes : [{ id: "DEFAULT", colors: LAY.pal, shade: LAY.dark }];
  App.msgW = () => (App.result && App.result.info) ? App.result.info.MSG_W : (App.good && App.good.info ? App.good.info.MSG_W : LAY.msg_w);
  App.palById = id => App.pals().find(p => p.id === id) || App.pals()[0];
  /* which palette this tab previews with: a level's own, a texture set's first level's, the title's, or the chosen one */
  App.tabPal = function () {
    const P = App.P, S = App.sel;
    if (App.tab === "levels" && P.levels[S.level]) return App.palById(P.levels[S.level].palette);
    if (App.tab === "themes" && P.themes[S.theme]) { const L = P.levels.find(l => l.theme === P.themes[S.theme].id); if (L && !S.viewPalSet) return App.palById(L.palette); }
    if (App.tab === "palettes") return App.pals()[Math.min(S.palette || 0, App.pals().length - 1)];
    if (App.tab === "game") return App.palById((P.title || {}).palette);
    if (App.tab === "font" || App.tab === "screens") return App.palById(P.hud_palette);
    return App.palById(S.viewPal) ;
  };
  App.applyPal = function () {
    const p = App.tabPal();
    Pix.setPal(p.colors, p.shade);
    const sel = document.getElementById("viewpal");
    if (sel) {
      sel.textContent = "";
      App.pals().forEach(q => sel.append(h("option", { value: q.id, selected: q.id === p.id || null }, q.id)));
    }
  };

  // ------------------------------------------------------------------ helpers for forms
  App.up = s => String(s).toUpperCase();
  App.field = function (label, input, hint) { return [h("label", {}, label), hint ? h("div", { class: "row" }, input, h("span", { class: "hint" }, hint)) : input]; };
  App.num = function (val, set, min, max, opts) {
    opts = opts || {};
    return h("input", { type: "number", value: val, min, max, step: opts.step || 1, style: opts.w ? { width: opts.w } : null,
      onchange: e => { let v = parseInt(e.target.value, 10); if (isNaN(v)) v = min || 0; v = Math.max(min, Math.min(max, v)); App.commit(P => set(P, v)); } });
  };
  App.text = function (val, set, opts) {
    opts = opts || {};
    const i = h("input", { type: "text", value: val, maxlength: opts.max, placeholder: opts.ph, style: opts.w ? { width: opts.w } : null,
      onchange: e => { const v = opts.raw ? e.target.value : App.up(e.target.value); App.commit(P => set(P, v)); } });
    if (opts.fit) {
      const fit = h("div", { class: "fit" });
      const upd = () => App.fitPreview(fit, App.up(i.value));
      i.addEventListener("input", upd); upd();
      return h("div", {}, i, fit);
    }
    return i;
  };
  App.sel_ = function (val, options, set, opts) {
    opts = opts || {};
    return h("select", { onchange: e => App.commit(P => set(P, opts.num ? Number(e.target.value) : (e.target.value === "\u0000" ? null : e.target.value))) },
      options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h("option", { value: v === null ? "\u0000" : v, selected: v === val ? true : null }, t); }));
  };
  App.check = function (val, set, label) {
    return h("label", { class: "row tight", style: { color: "var(--text)" } }, h("input", { type: "checkbox", checked: val, onchange: e => App.commit(P => set(P, e.target.checked)) }), label);
  };
  /* how a message wraps in the 2-line box (the game's print_line) */
  App.wrap = function (text, w) {
    w = w || App.msgW();
    const lines = []; let s = text;
    while (s.length) {
      const seg = s.split("|", 1)[0]; let cut = seg.length;
      if (cut > w) { cut = w; while (cut && seg[cut] !== " ") cut--; if (!cut) cut = w; }
      lines.push(s.slice(0, cut)); s = s.slice(cut);
      if (s[0] === "|" || s[0] === " ") s = s.slice(1);
    }
    return lines;
  };
  App.fitPreview = function (el, text) {
    const L = App.wrap(text), bad = L.length > 2 || Array.from(text).some(c => !LAY.fontset.includes(c));
    el.textContent = (L.length ? L : [""]).map(l => l.padEnd(App.msgW(), " ")).join("\n") + (bad ? "\n" + (L.length > 2 ? "⚠ too long for the 2-line box" : "⚠ letters A-Z, digits and ! ' + , - . / : > ? only") : "");
    el.classList.toggle("bad", bad);
  };
  App.kindSprite = function (id) {
    const P = App.P, m = P.monsters.find(x => x.id === id);
    if (m) return m.sprite[0];
    const p = P.props.find(x => x.id === id) || (P.npcs || []).find(x => x.id === id) || P.decor.find(x => x.id === id);
    return p ? p.sprite : null;
  };
  App.usage = function (what, id) {
    const P = App.P, out = [];
    for (const L of P.levels) {
      if (what === "theme" && L.theme === id) out.push(L.id);
      if (what === "song" && L.music === id) out.push(L.id);
      if (what === "kind" && ((L.objects || []).some(o => o[0] === id) || (L.decor || []).some(o => o[0] === id))) out.push(L.id);
      if (what === "level" && L.events.some(e => e.do.some(a => a[0] === "STAIRS" && a[1] === id))) out.push(L.id);
      if (what === "sound" && L.events.some(e => e.do.some(a => a[0] === "SOUND" && a[1] === id))) out.push(L.id);
      if (what === "item" && (L.events.some(e => e.do.some(a => a[0] === "ITEM" && a[1] === id)) || (L.shop && L.shop.goods.includes(id)))) out.push(L.id);
    }
    if (what === "song") for (const [r, s] of Object.entries(P.music)) if (s === id) out.push(r.toLowerCase() + " music");
    if (what === "sound") for (const c of P.consumables) if (c.sound === id) out.push(c.id);
    if (what === "item" && P.loot.item === id) out.push("loot");
    if (what === "level" && P.start[0] === id) out.push("start");
    return out;
  };
  App.uniqueId = function (base, taken) {
    base = App.up(base).replace(/[^A-Z0-9_]/g, "") || "NEW";
    if (!taken.includes(base)) return base;
    for (let i = 2; ; i++) if (!taken.includes(base + i)) return base + i;
  };
  App.renameRefs = function (P, what, from, to) {
    for (const L of P.levels) {
      if (what === "theme" && L.theme === from) L.theme = to;
      if (what === "song" && L.music === from) L.music = to;
      if (what === "kind") { for (const o of L.objects || []) if (o[0] === from) o[0] = to; for (const o of L.decor || []) if (o[0] === from) o[0] = to; }
      for (const e of L.events) for (const a of e.do) {
        if (what === "level" && a[0] === "STAIRS" && a[1] === from) a[1] = to;
        if (what === "sound" && a[0] === "SOUND" && a[1] === from) a[1] = to;
        if (what === "item" && a[0] === "ITEM" && a[1] === from) a[1] = to;
      }
      if (what === "item" && L.shop) L.shop.goods = L.shop.goods.map(g => g === from ? to : g);
    }
    if (what === "song") for (const r in P.music) if (P.music[r] === from) P.music[r] = to;
    if (what === "sound") for (const c of P.consumables) if (c.sound === from) c.sound = to;
    if (what === "item" && P.loot.item === from) P.loot.item = to;
    if (what === "level" && P.start[0] === from) P.start[0] = to;
  };
  App.list = function (items, selIdx, onSel, acts, row) {
    return h("div", { class: "list" }, items.map((it, i) => h("div", { class: "it" + (i === selIdx ? " on" : ""), onclick: () => onSel(i) }, row(it, i))),
      acts && acts.length ? h("div", { class: "acts" }, acts) : null);
  };
  /* a 128x96 view image in a palette's colours */
  App.screen3d = function (canvas, idx, colors) { Render3D.toCanvas(canvas, idx, colors || App.tabPal().colors); };
  /* the view from a cell of a compiled level (0 = rest pose) */
  App.view3d = function (g, li, x, y, f, pose) {
    if (!g || !App.poses) return null;
    return Render3D.render(g, LAY, App.poses, x, y, f, pose || 0, li, { objects: Render3D.levelObjects(g, LAY, li) });
  };

  // ------------------------------------------------------------------ header actions
  /* a stored (uncompressed) zip with one file */
  function zip1(name, data) {
    const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcT.push(c >>> 0); }
    let crc = 0xFFFFFFFF; for (let i = 0; i < data.length; i++) crc = crcT[(crc ^ data[i]) & 255] ^ (crc >>> 8); crc = (crc ^ 0xFFFFFFFF) >>> 0;
    const nm = new TextEncoder().encode(name), n = data.length;
    const loc = new Uint8Array(30 + nm.length), cen = new Uint8Array(46 + nm.length), end = new Uint8Array(22);
    const lv = new DataView(loc.buffer), cv = new DataView(cen.buffer), ev = new DataView(end.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 10, true); lv.setUint32(14, crc, true); lv.setUint32(18, n, true); lv.setUint32(22, n, true); lv.setUint16(26, nm.length, true); loc.set(nm, 30);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 10, true); cv.setUint32(16, crc, true); cv.setUint32(20, n, true); cv.setUint32(24, n, true); cv.setUint16(28, nm.length, true); cen.set(nm, 46);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true); ev.setUint32(12, cen.length, true); ev.setUint32(16, loc.length + n, true);
    return new Blob([loc, data, cen, end]);
  }
  App.zip1 = zip1;
  let dlCap;
  async function download(data, name, type) {
    if (window.claude && typeof window.claude.use === "function") {
      if (dlCap === undefined) { try { dlCap = await window.claude.use("downloads"); } catch (e) { dlCap = null; } }
      if (dlCap) {
        let fname = name, body = new Blob([data], { type });
        if (/\.(bin|md|gen)$/.test(name)) { fname = name + ".zip"; body = zip1(name, data); }   // a ROM is not an allowed download type here
        try { await dlCap.save({ filename: fname, data: body }); toast("Saved " + fname); }
        catch (e) { if (e && e.code !== "declined") toast("Could not save: " + (e.message || e.code), "bad"); }
        return;
      }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast("Downloaded " + name);
  }
  App.download = download;
  App.downloadBlob = (blob, name, type) => blob.arrayBuffer().then(b => download(new Uint8Array(b), name, type));
  /* an in-page yes/no dialog (the artifact frame refuses confirm()) */
  App.ask = function (msg) {
    return new Promise(res => {
      const bg = h("div", { id: "player", class: "show" });
      const done = v => { bg.remove(); res(v); };
      bg.append(h("div", { class: "box", style: { maxWidth: "420px" } }, h("p", { style: { marginTop: 0 } }, msg),
        h("div", { class: "row", style: { justifyContent: "flex-end" } }, h("button", { onclick: () => done(false) }, "Cancel"), h("button", { class: "primary", onclick: () => done(true) }, "Delete"))));
      document.body.append(bg);
    });
  };
  App.fileName = () => (App.P.text.logo || ["GAME"]).join("_").toLowerCase().replace(/[^a-z0-9_]+/g, "") || "dungeon";
  App.exportRom = () => {
    const r = App.compileNow();
    if (!r || r.errors.length) { toast("Fix the problems listed at the bottom first", "bad"); document.getElementById("errors") && document.getElementById("errors").classList.add("show"); return; }
    download(r.rom, App.fileName() + ".bin", "application/octet-stream");
  };
  /* a test ROM that starts at a given cell (the level preview's button) */
  App.play = at => {
    if (!App.engine) return;
    const P = deep(App.P);
    if (at) P.start = [at.level, at.x, at.y, at.f];
    let r;
    try { r = DCC.compile(P, LAY, App.engine); } catch (e) { r = { errors: [{ message: e.message }] }; }
    if (r.errors.length) { toast(r.errors[0].message, "bad"); return; }
    const name = App.fileName() + (at ? `_test_${at.level.toLowerCase()}_${at.x}_${at.y}` : "");
    if (App.emulate) App.emulate(r.rom, name, () => App.buildFor(at));
    else { download(r.rom, name + ".bin", "application/octet-stream"); App.romHelp(); }
  };
  /* a fresh ROM from the project (the player's Restart with my edits) */
  App.buildFor = at => {
    const P = deep(App.P);
    if (at) P.start = [at.level, at.x, at.y, at.f];
    let r;
    try { r = DCC.compile(P, LAY, App.engine); } catch (e) { r = { errors: [{ message: e.message }] }; }
    if (r.errors.length) { toast(r.errors[0].message, "bad"); return null; }
    return r.rom;
  };
  App.romHelp = () => {
    if (App.romHelpShown) return;
    App.romHelpShown = true;
    toast("Open the .bin in a Genesis / Mega Drive emulator (Genesis Plus GX, BlastEm, Kega Fusion…) or a flash cart");
  };
  App.saveProject = () => download(JSON.stringify(App.P, null, 1), App.fileName() + ".dungeon.json", "application/json");
  App.openProject = () => {
    const i = h("input", { type: "file", accept: ".json,application/json", onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      try { App.load(JSON.parse(await f.text()), "Opened " + f.name); } catch (er) { toast("Could not read " + f.name, "bad"); }
    } });
    i.click();
  };
  App.blankProject = () => {
    const P = deep(ENGINE.project), th = P.themes[0];
    const map = Array.from({ length: 32 }, (_, y) => Array.from({ length: 32 }, (_, x) => (x === 0 || y === 0 || x === 31 || y === 31) ? th.walls[0].ch : th.open_as).join(""));
    P.levels = [{ id: "LEVEL1", name: "LEVEL 1", theme: th.id, palette: P.palettes[0].id, music: P.levels[0].music, map, events: [], objects: [], decor: [], shop: null }];
    P.start = ["LEVEL1", 1, 1, 2];
    P.title.at = [2, 2];
    P.text.logo = ["MY", "DUNGEON"]; P.text.intro = "WELCOME, ADVENTURER"; P.text.ending = ["YOU WIN!", "THE DUNGEON IS CLEARED", "THANK YOU FOR PLAYING!"];
    return P;
  };
  function newMenu(btn) {
    const m = h("div", { class: "menu" },
      h("button", { onclick: () => { close(); App.load(deep(ENGINE.project), "Loaded the sample game"); } }, "Sample game: The Lost Crown"),
      h("div", { class: "hint" }, "4 levels of 32x32, 7 monsters, 4 people, full quest"),
      h("button", { onclick: () => { close(); App.load(App.blankProject(), "New game: one empty level, with the sample art library"); App.tab = "levels"; App.render(); } }, "Empty game"),
      h("div", { class: "hint" }, "one empty level; keeps textures, monsters, items, sounds and music to build with"));
    const r = btn.getBoundingClientRect();
    Object.assign(m.style, { left: r.left + "px", top: r.bottom + 4 + "px", position: "fixed" });
    document.body.append(m);
    const close = () => { m.remove(); document.removeEventListener("pointerdown", out, true); };
    const out = e => { if (!m.contains(e.target)) close(); };
    setTimeout(() => document.addEventListener("pointerdown", out, true));
  }

  // ------------------------------------------------------------------ layout
  const TABS = [["game", "Game"], ["levels", "Levels"], ["themes", "Texture sets"], ["monsters", "Monsters"], ["npcs", "People"], ["props", "Props"],
    ["decor", "Scenery"], ["items", "Items"], ["sounds", "Sounds"], ["music", "Music"], ["palettes", "Palettes"], ["font", "Font & HUD"], ["screens", "Screens"]];
  App.render = function () {
    const main = document.querySelector("main"), nav = document.querySelector("nav");
    const st = main.scrollTop;
    const P = App.P;
    const counts = { levels: P.levels.length, themes: P.themes.length, monsters: P.monsters.length, npcs: (P.npcs || []).length, palettes: App.pals().length, props: P.props.length, decor: P.decor.length, sounds: P.sounds.length, music: P.songs.length };
    nav.textContent = "";
    for (const [k, t] of TABS) nav.append(h("button", { class: App.tab === k ? "on" : "", onclick: () => { App.tab = k; Snd.stop(); App.render(); main.scrollTop = 0; } }, t, counts[k] !== undefined ? h("span", { class: "cnt" }, counts[k]) : null));
    main.textContent = "";
    App.onCompiled = null;
    App.applyPal();
    const fn = App.tabs[App.tab];
    if (fn) main.append(fn());
    main.scrollTop = st;
    updateUndo();
  };

  function build() {
    const logo = h("canvas", { width: 16, height: 16 });
    const lc = logo.getContext("2d");
    [[0, 0, 16, 16, 10], [2, 3, 12, 10, 2], [4, 5, 8, 6, 0], [6, 7, 4, 2, 6], [2, 13, 12, 1, 5]].forEach(([x, y, w, hh, c]) => { lc.fillStyle = Pix.css(LAY, c); lc.fillRect(x, y, w, hh); });
    const app = h("div", { id: "app" },
      h("header", {},
        h("div", { class: "brand" }, logo, h("span", {}, "Genesis Dungeon Editor", h("small", {}, "  · Sega Genesis / Mega Drive"))),
        h("button", { onclick: e => newMenu(e.currentTarget) }, "New ▾"),
        h("button", { onclick: App.openProject }, "Open…"),
        h("button", { onclick: App.saveProject, title: "Download the project as a .json file (it is also autosaved in this browser)" }, "Save project"),
        h("span", { class: "sep" }),
        h("button", { id: "undo", onclick: App.doUndo, title: "Undo (Ctrl+Z)" }, "↶"),
        h("button", { id: "redo", onclick: App.doRedo, title: "Redo (Ctrl+Y)" }, "↷"),
        h("span", { class: "grow" }),
        h("label", { class: "row tight hint", title: "The palette previews are drawn with. Levels use their own palette; the title its own." }, "Colours",
          h("select", { id: "viewpal", onchange: e => { App.sel.viewPal = e.target.value; App.sel.viewPalSet = true;
            if (App.tab === "levels") App.commit(P => { P.levels[App.sel.level].palette = e.target.value; });
            else if (App.tab === "game") App.commit(P => { P.title.palette = e.target.value; });
            else if (App.tab === "palettes") { App.sel.palette = App.pals().findIndex(p => p.id === e.target.value); App.render(); }
            else App.render(); } })),
        h("button", { id: "playbtn", onclick: () => App.play(), title: "Build the ROM and play it here, in the built-in emulator" }, "▶ Play"),
        h("button", { class: "primary", onclick: () => { App.exportRom(); App.romHelp(); }, title: "Build and download the Genesis ROM (.bin)" }, "Export ROM (.bin)")),
      h("div", { id: "body" }, h("nav"), h("main")),
      h("footer", { id: "status" }));
    document.body.append(app);
    document.addEventListener("keydown", e => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? App.doRedo() : App.doUndo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); App.doRedo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); App.saveProject(); }
    });
  }

  // ------------------------------------------------------------------ Game tab
  App.tabs.game = function () {
    const P = App.P, PL = P.player;
    const pv = h("canvas", { class: "view3d", style: { maxWidth: "320px" } });
    const TI = P.title;
    const at = TI.at || [9, 9];
    const drawLogo = () => {
      const g = App.good; if (!g) return;
      const li = Math.max(0, g.project.levels.findIndex(l => l.id === g.project.start[0]));
      const img = App.view3d(g, li, at[0], at[1], 1, 0);
      if (!img) return;
      const runs = TI.mode === "image" && TI.image ? DCC.imageRuns(TI.image)
        : DCC.logoOverlay((P.text.logo || []).map((t, i, a) => [t, a.length === 2 ? [3, 20][i] : 12]), P.font.glyphs);
      for (let k = 0; k + 3 < runs.length; k += 4) for (let n = 0; n < runs[k + 2]; n++) {
        const x = (runs[k] + n) * 2, y = runs[k + 1] * 2, c = runs[k + 3];
        img[y * 128 + x] = img[y * 128 + x + 1] = img[(y + 1) * 128 + x] = img[(y + 1) * 128 + x + 1] = c;
      }
      App.screen3d(pv, img, App.palById(TI.palette).colors);
    };
    if (TI.mode !== "picture") { App.onCompiled = drawLogo; setTimeout(drawLogo); }
    const lvlOpts = P.levels.map(l => [l.id, `${l.id} — ${l.name}`]);
    const facing = [[0, "north"], [1, "east"], [2, "south"], [3, "west"]];
    const fit = (v, set) => App.text(v, set, { fit: true, w: "100%" });
    const startL = P.levels.find(l => l.id === P.start[0]);
    const titleCellWall = startL && P.themes.find(t => t.id === startL.theme) && (() => { const T = P.themes.find(t => t.id === startL.theme); const ch = (startL.map[at[1]] || "")[at[0]]; return !T.opens.some(o => o.ch === ch); })();
    return h("div", {},
      h("h2", {}, "Game"),
      h("div", { class: "split", style: { gridTemplateColumns: "minmax(320px, 1fr) minmax(300px, 1fr)" } },
        h("div", {},
          App.titleCard(pv, titleCellWall),
          h("div", { class: "card" }, h("h3", {}, "Story texts"),
            h("div", { class: "form" },
              ...App.field("Intro", fit(P.text.intro, (P, v) => { P.text.intro = v; })),
              ...App.field("Ending 1", fit(P.text.ending[0], (P, v) => { P.text.ending[0] = v; })),
              ...App.field("Ending 2", fit(P.text.ending[1], (P, v) => { P.text.ending[1] = v; })),
              ...App.field("Ending 3", fit(P.text.ending[2], (P, v) => { P.text.ending[2] = v; }))),
            h("div", { class: "hint", style: { marginTop: "6px" } }, "Use | to force a line break. The ending plays when an event uses WIN."))),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, "Start"),
            h("div", { class: "form" },
              ...App.field("Level", App.sel_(P.start[0], lvlOpts, (P, v) => { P.start[0] = v; })),
              ...App.field("Cell", h("div", { class: "row tight" }, "x", App.num(P.start[1], (P, v) => { P.start[1] = v; }, 1, 30), "y", App.num(P.start[2], (P, v) => { P.start[2] = v; }, 1, 30))),
              ...App.field("Facing", App.sel_(P.start[3], facing, (P, v) => { P.start[3] = v; }, { num: true }))),
            h("div", { class: "hint", style: { marginTop: "6px" } }, "Tip: in the level editor, select a cell and use “Start here”.")),
          h("div", { class: "card" }, h("h3", {}, "The hero"),
            h("div", { class: "form cols2" },
              ...App.field("HP", App.num(PL.hp, (P, v) => { P.player.hp = v; }, 1, 99)), ...App.field("+ per level", App.num(PL.per_level.hp, (P, v) => { P.player.per_level.hp = v; }, 0, 20)),
              ...App.field("MP", App.num(PL.mp, (P, v) => { P.player.mp = v; }, 1, 99)), ...App.field("+ per level", App.num(PL.per_level.mp, (P, v) => { P.player.per_level.mp = v; }, 0, 20)),
              ...App.field("Attack", App.num(PL.atk, (P, v) => { P.player.atk = v; }, 1, 99)), ...App.field("+ per level", App.num(PL.per_level.atk, (P, v) => { P.player.per_level.atk = v; }, 0, 20)),
              ...App.field("Defence", App.num(PL.df, (P, v) => { P.player.df = v; }, 1, 99)), ...App.field("+ per level", App.num(PL.per_level.df, (P, v) => { P.player.per_level.df = v; }, 0, 20)),
              ...App.field("Keys", App.num(PL.keys, (P, v) => { P.player.keys = v; }, 0, 9))),
            h("h3", {}, "Experience to reach level 2, 3, …"),
            h("input", { type: "text", value: PL.next_xp.join(", "), style: { width: "100%" }, onchange: e => {
              const v = e.target.value.split(/[ ,]+/).filter(Boolean).map(Number).filter(n => !isNaN(n));
              if (v.length) App.commit(P => { P.player.next_xp = v; });
            } }),
            h("div", { class: "hint" }, `max level ${PL.next_xp.length + 1} · up to 40 steps`),
            h("h3", {}, "Spells"),
            h("table", { class: "grid" }, h("tr", {}, h("th", {}, ""), h("th", {}, "MP cost"), h("th", {}, "base"), h("th", {}, "+ per hero level")),
              ["heal", "fire"].map(k => h("tr", {}, h("td", {}, k === "heal" ? "HEAL (restores HP)" : "FIRE (damage, double vs fire-weak)"),
                h("td", {}, App.num(PL[k].mp, (P, v) => { P.player[k].mp = v; }, 0, 99)),
                h("td", {}, App.num(PL[k].base, (P, v) => { P.player[k].base = v; }, 0, 99)),
                h("td", {}, App.num(PL[k].per_level, (P, v) => { P.player[k].per_level = v; }, 0, 99)))))))));
  };

  // ------------------------------------------------------------------ boot
  async function gunzip(b64) {
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const ds = new DecompressionStream("gzip");
    const buf = await new Response(new Blob([bin]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(buf);
  }
  App.boot = async function () {
    build();
    let P = null;
    try { const s = localStorage.getItem(STORE); if (s) P = JSON.parse(s); } catch (e) { }
    try { ENGINE.project = JSON.parse(new TextDecoder().decode(await gunzip(ENGINE.projectGz))); }
    catch (e) { toast("This browser can't unpack the editor (needs DecompressionStream)", "bad"); return; }
    App.P = P && P.format === "md-dungeon-project" ? P : deep(ENGINE.project);
    App.migrate(App.P);
    App.fixSel();
    App.render();
    status();
    try {
      const rom = await gunzip(ENGINE.template);
      App.engine = { rom, end: LAY.engine_end };
      App.poses = rom.subarray(LAY.poses_at, LAY.poses_at + LAY.npose * 0x8000);
    } catch (e) { toast("This browser can't unpack the engine (needs DecompressionStream)", "bad"); return; }
    App.compileNow();
    App.render();
  };
  window.addEventListener("DOMContentLoaded", App.boot);
})();
