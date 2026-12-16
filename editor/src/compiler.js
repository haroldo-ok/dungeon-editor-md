/* Genesis Dungeon content compiler (browser + node).
   Project JSON in, ROM bytes out.  A port of the original game's
   tools/gen.py (content checks, texture/sprite/scale tables, screens, HUD
   tiles, maps, scripts), tools/mkvgm.py (songs) and rescomp's XGM2 output:
   everything goes into one *content blob*, appended to the engine ROM, which
   finds it through the ROM header (layout: engine/tools/mkengine.py). */
(function (root) {
  "use strict";
  const HEX = "0123456789abcdef";
  const TRANSP = 255;
  // palette slots the generated art (logos, minimap, arrow) uses (tools/art.py)
  const CO = { BLACK: 0, DGRAY: 1, GRAY: 2, WHITE: 3, DRED: 4, BROWN: 5, TAN: 6, DGREEN: 7, GREEN: 8, LGREEN: 9,
    NAVY: 10, BLUE: 11, SKY: 12, PSKY: 13, KHAKI: 14, CREAM: 15 };
  const OPS = ["END", "MSG", "ITEM", "KEYS", "GOLD", "HEAL", "TELE", "STAIRS", "TAKE", "OPEN", "SOUND", "WIN", "SAY",
    "ASK", "JMP", "IFFLAG", "IFITEM", "IFGOLD", "SET", "CLEAR", "PAY", "TAKEITEM", "SHOP"].reduce((o, k, i) => (o[k] = i, o), {});
  const SONG_ROLES = ["TITLE", "BATTLE", "BOSS", "VICTORY", "GAMEOVER", "ENDING"];
  const MC = { wall: 16, door: 20, locked: 21, stairs: 22, secret: 23, extra: 24 };
  const KF = { monster: 1, blocks: 2, boss: 4, shop: 8, talk: 16, fire_weak: 16 };
  const ARMOR_DIV = { full: 1, half: 2, none: 0 };
  const FRAME_CH = "#@";
  const FIELD_SCREENS = { n: "*", h: "explore battle status", p: "explore battle status", l: "explore battle status ending",
    k: "explore status", i: "explore status", g: "explore status ending", s: "*", u: "*", w: "*", e: "battle",
    x: "status", q: "status", a: "status", d: "status", r: "status", o: "status", f: "ending", t: "ending" };

  function CompileError(msg, where) { this.message = msg; this.where = where || null; }
  function unpix(rows, transp) {
    return rows.map(r => Array.from(r, c => c === "." ? (transp === undefined ? TRANSP : transp) : HEX.indexOf(c)));
  }
  function pyRound(x) {           // Python's round(): halves to even
    const f = Math.floor(x), d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
  }
  const mdColor = ([r, g, b]) => (b << 9) | (g << 5) | (r << 1);

  // ==================================================================== compile
  function compile(P, LAY, engine, opts) {
    opts = opts || {};
    const errors = [];
    const err = (msg, where) => { errors.push(new CompileError(msg, where)); };
    const need = (c, msg, where) => { if (!c) err(msg, where); return !!c; };
    const LIM = LAY.limits, MAPW = LAY.map_w, TX = LAY.tex;
    const FONTCHARS = LAY.fontchars, FONTSET = new Set(FONTCHARS + "|");
    const SCREEN_NAMES = LAY.screens, FIELDS = LAY.fields;
    const ids = a => a.map(x => x.id);

    // ---------------------------------------------------------------- screens
    const SCR_W = 32, SCR_H = 28, VIEW_TW = 32, VIEW_TH = 24;
    const SCR = {}, SCR_INFO = {};
    let MSG_W = 28, MM = [0, 0, 0, 0];
    (function screens() {
      const W = { tab: "screens" };
      const secs = {}; let cur = null;
      const lines = String(P.screens || "").split("\n");
      for (let i = 0; i < lines.length; i++) {
        const ln = lines[i], no = i + 1;
        if (ln.startsWith(";")) continue;
        const m = /^\[(\w+)\]\s*$/.exec(ln);
        if (m) {
          cur = m[1];
          if (!SCREEN_NAMES.includes(cur)) throw new CompileError(`screens line ${no}: unknown screen [${cur}]`, W);
          if (secs[cur]) throw new CompileError(`screens line ${no}: [${cur}] twice`, W);
          secs[cur] = []; continue;
        }
        if (cur === null) continue;
        const r = ln.replace(/\s+$/, "");
        if (r.length > SCR_W) throw new CompileError(`screen [${cur}] line ${no}: wider than ${SCR_W} tiles`, { tab: "screens", screen: cur });
        secs[cur].push(r);
      }
      for (const nm of SCREEN_NAMES) {
        if (!secs[nm]) throw new CompileError(`screens: [${nm}] is missing`, W);
        const rows = secs[nm];
        while (rows.length && !rows[rows.length - 1]) rows.pop();
        if (rows.length > SCR_H) throw new CompileError(`screen [${nm}]: more than ${SCR_H} rows`, { tab: "screens", screen: nm });
        while (rows.length < SCR_H) rows.push("");
        SCR[nm] = rows.map(r => r.padEnd(SCR_W, " "));
      }
    })();
    const cellsOf = (g, ch) => { const o = []; for (let y = 0; y < SCR_H; y++) for (let x = 0; x < SCR_W; x++) if (g[y][x] === ch) o.push([x, y]); return o; };
    function rectOf(cells, what, w) {
      const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      need(cells.length === (x1 - x0 + 1) * (y1 - y0 + 1), `${what} must be one filled rectangle`, w);
      return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
    }
    function framesOf(g, ch, where, w) {
      const left = new Set(cellsOf(g, ch).map(c => c.join(","))), out = [];
      while (left.size) {
        const first = left.values().next().value; left.delete(first);
        const st = [first], comp = new Set(st);
        while (st.length) {
          const [x, y] = st.pop().split(",").map(Number);
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            const k = nx + "," + ny;
            if (left.has(k)) { left.delete(k); comp.add(k); st.push(k); }
          }
        }
        const pts = [...comp].map(k => k.split(",").map(Number));
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        let border = 0;
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (x === x0 || x === x1 || y === y0 || y === y1) { border++; if (!comp.has(x + "," + y)) border = -1e9; }
        need(border === comp.size && x1 > x0 && y1 > y0, `${where}: the '${ch}' frame at ${x0},${y0} is not the outline of a rectangle`, w);
        out.push([ch, x0, y0, x1, y1]);
      }
      return out.sort((a, b) => a[2] - b[2] || a[1] - b[1]);
    }
    for (const nm of SCREEN_NAMES) {
      const g = SCR[nm], where = `screen [${nm}]`, info = { fields: {}, frames: [], view: null, mm: null };
      for (let y = 0; y < SCR_H; y++) for (let x = 0; x < SCR_W; x++) {
        const ch = g[y][x];
        if (!(ch === " " || FRAME_CH.includes(ch) || "vm".includes(ch) || FIELDS.includes(ch) || (FONTSET.has(ch) && ch !== "|")))
          err(`${where} row ${y} col ${x}: '${ch}' is not text, a frame or a known field`, { tab: "screens", screen: nm, row: y });
      }
      const vc = cellsOf(g, "v");
      if (vc.length) {
        const x0 = Math.min(...vc.map(c => c[0])), y0 = Math.min(...vc.map(c => c[1]));
        info.view = [x0, y0, Math.max(...vc.map(c => c[0])) - x0 + 1, Math.max(...vc.map(c => c[1])) - y0 + 1];
        need(info.view.join() === [0, 0, VIEW_TW, VIEW_TH].join(), `${where}: the view 'v' must fill the top ${VIEW_TW}x${VIEW_TH} tiles`, { tab: "screens", screen: nm });
      }
      const mc = cellsOf(g, "m");
      if (mc.length) info.mm = rectOf(mc, `${where}: the minimap 'm'`, { tab: "screens", screen: nm });
      for (const f of FIELDS) {
        const cs = cellsOf(g, f);
        if (!cs.length) continue;
        const w = { tab: "screens", screen: nm, row: cs[0][1] };
        need(FIELD_SCREENS[f] === "*" || FIELD_SCREENS[f].split(" ").includes(nm), `${where}: field '${f}' is not shown on this screen (only: ${FIELD_SCREENS[f]})`, w);
        const [x0, y0, fw, fh] = rectOf(cs, `${where}: field '${f}'`, w);
        need(fh === (f === "s" ? 2 : 1), `${where}: field '${f}' must be ` + (f === "s" ? "2 rows" : "one row"), w);
        info.fields[f] = [x0, y0, fw];
        if ("suw".includes(f)) for (let yy = y0; yy < y0 + fh; yy++)
          need(Array.from(g[yy]).every(c => c === f || c === " " || c === "v"), `${where}: row ${yy} holds the '${f}' field and something else`, w);
      }
      for (const ch of FRAME_CH) info.frames.push(...framesOf(g, ch, where, { tab: "screens", screen: nm }));
      SCR_INFO[nm] = info;
    }
    const EXP = SCR_INFO.explore;
    need(EXP && EXP.view, "screen [explore]: needs the view 'v'", { tab: "screens", screen: "explore" });
    for (const nm of SCREEN_NAMES) {
      const I = SCR_INFO[nm];
      need(I.view === null || (EXP.view && I.view.join() === EXP.view.join()), `screen [${nm}]: the view must sit where it does in [explore]`, { tab: "screens", screen: nm });
      need(I.mm === null || (EXP.mm && I.mm.join() === EXP.mm.join()), `screen [${nm}]: the minimap must sit where it does in [explore]`, { tab: "screens", screen: nm });
      for (const f of "suw") for (const src of ["explore", "battle"])
        if (!(f in I.fields) && SCR_INFO[src] && f in SCR_INFO[src].fields) { I.fields[f] = SCR_INFO[src].fields[f]; break; }
      for (const f of "suw") need(f in I.fields, `screens: no '${f}' field anywhere ([explore] or [battle])`, { tab: "screens" });
    }
    if (errors.length) return { errors };
    MM = EXP.mm || [0, 0, 0, 0];
    need(MM[2] <= 16 && MM[3] <= 16, "screens: the minimap is at most 16x16", { tab: "screens", screen: "explore" });
    MSG_W = Math.min(...SCREEN_NAMES.map(nm => SCR_INFO[nm].fields.s[2]));
    need(MSG_W >= 22, "screens: the message box 's' must be at least 22 wide", { tab: "screens" });
    function screenOps(nm) {
      const g = SCR[nm], e = SCR.explore, info = SCR_INFO[nm], ops = [];
      const keep = row => Array.from(row).some(c => (FRAME_CH + "vm").includes(c));
      const efr = new Set(SCR_INFO.explore.frames.map(f => f.join(",")));
      const blank = c => c === " " || c === "v";
      const inside = new Set();
      for (const [, x0, y0, x1, y1] of info.frames) for (let x = x0 + 1; x < x1; x++) for (let y = y0 + 1; y < y1; y++) inside.add(x + "," + y);
      const isT = c => FONTSET.has(c) && c !== " " && c !== "|";
      const textRuns = (y, row) => {
        let x = 0;
        while (x < SCR_W) {
          if (isT(row[x])) {
            let x1 = x;
            while (x1 < SCR_W && (isT(row[x1]) || (row[x1] === " " && x1 + 1 < SCR_W && isT(row[x1 + 1])))) x1++;
            ops.push(4, x, y, x1 - x);
            for (let k = x; k < x1; k++) ops.push(row.charCodeAt(k));
            x = x1;
          } else x++;
        }
      };
      const runs = (y, test, op) => {
        let x = 0;
        while (x < SCR_W) {
          if (test(x)) { let x1 = x; while (x1 < SCR_W && test(x1)) x1++; ops.push(op, x, y, x1 - x); x = x1; } else x++;
        }
      };
      for (let y = 0; y < SCR_H; y++) {
        const row = g[y];
        if (nm === "explore" && y < VIEW_TH) { ops.push(1, y); textRuns(y, row); continue; }
        if (nm !== "explore" && row === e[y]) continue;
        if (!keep(row)) { ops.push(1, y); textRuns(y, row); continue; }
        if (nm !== "explore") runs(y, x => blank(row[x]) && !blank(e[y][x]) && !inside.has(x + "," + y), 2);
        runs(y, x => inside.has(x + "," + y) && !isT(row[x]), 5);
        textRuns(y, Array.from(row, c => FONTSET.has(c) ? c : " ").join(""));
      }
      for (const fr of info.frames) if (nm === "explore" || !efr.has(fr.join(","))) ops.push(3, fr[1], fr[2], fr[3], fr[4]);
      ops.push(0);
      return ops;
    }

    // ---------------------------------------------------------------- text checks
    function msgFits(text, w, lines) {
      let n = 0, s = text;
      while (s.length) {
        const seg = s.split("|", 1)[0];
        let cut = seg.length;
        if (cut > w) { cut = w; while (cut && seg[cut] !== " ") cut--; if (!cut) cut = w; }
        n++;
        s = s.slice(cut);
        if (s[0] === "|" || s[0] === " ") s = s.slice(1);
      }
      return n <= lines;
    }
    function checkText(text, where, w) {
      if (typeof text !== "string") { err(`${where}: missing text`, w); return false; }
      const bad = [...new Set(Array.from(text).filter(c => !FONTSET.has(c)))].sort();
      if (!need(!bad.length, `${where}: characters missing from the font: '${bad.join("")}' in "${text}"`, w)) return false;
      return need(msgFits(text, MSG_W, 2), `${where}: does not fit in 2 message lines of ${MSG_W}: "${text}"`, w);
    }
    const fontOnly = s => typeof s === "string" && Array.from(s).every(c => FONTSET.has(c) && c !== "|");

    // ---------------------------------------------------------------- sizes / kinds / sprites
    const SIZES = P.sizes || [];
    const SIZE_NAMES = ids(SIZES);
    need(SIZES.length >= 1 && SIZES.length <= LIM.sizes, `1 to ${LIM.sizes} sprite sizes`, { tab: "monsters" });
    for (const s of SIZES) need(s.height > 0 && s.height <= 2 && s.lift >= -1 && s.lift <= 1, `size ${s.id}: height 0-2, lift -1..1`, { tab: "monsters" });
    const MON = P.monsters, PROPS = P.props, DECOR = P.decor, NPCS = P.npcs || [];
    const KINDS = [...ids(MON), ...ids(PROPS), ...ids(NPCS), ...ids(DECOR)];
    need(new Set(KINDS).size === KINDS.length, "monsters, props, people and scenery need different ids", { tab: "monsters" });
    const NMON = MON.length, OBJKIND = {}, kindDef = {};
    KINDS.forEach((k, i) => { OBJKIND[k] = i + 1; });
    MON.forEach(m => { kindDef[m.id] = { t: "mon", d: m }; });
    PROPS.forEach(m => { kindDef[m.id] = { t: "prop", d: m }; });
    NPCS.forEach(m => { kindDef[m.id] = { t: "npc", d: m }; });
    DECOR.forEach(m => { kindDef[m.id] = { t: "decor", d: m }; });
    const SW = TX.sprite, SPRITES = [], KIND_FRAME = {}, KIND_CLS = {};
    const blankSpr = () => Array.from({ length: SW }, () => new Array(SW).fill(TRANSP));
    const hurt = s => s.map(r => r.map(v => v === TRANSP ? TRANSP : CO.WHITE));
    const sprOk = (rows, where) => need(Array.isArray(rows) && rows.length === SW && rows.every(r => typeof r === "string" && r.length === SW && /^[0-9a-f.]+$/.test(r)), `${where.id}: sprite must be ${SW}x${SW}`, where);
    for (const k of KINDS) {
      const { t, d } = kindDef[k];
      const where = { tab: t === "mon" ? "monsters" : t === "prop" ? "props" : t === "npc" ? "npcs" : "decor", id: k };
      need(/^[A-Z][A-Z0-9_]*$/.test(k), `${k}: ids are UPPERCASE words`, where);
      need(SIZE_NAMES.includes(d.size), `${k}: unknown size ${d.size}`, where);
      KIND_CLS[k] = Math.max(0, SIZE_NAMES.indexOf(d.size));
      KIND_FRAME[k] = SPRITES.length;
      if (t === "mon") {
        const ok = Array.isArray(d.sprite) && sprOk(d.sprite[0], where) & sprOk(d.sprite[1], where);
        const idle = ok ? unpix(d.sprite[0]) : blankSpr(), att = ok ? unpix(d.sprite[1]) : blankSpr();
        SPRITES.push(idle, att, hurt(idle));
      } else SPRITES.push(sprOk(d.sprite, where) ? unpix(d.sprite) : blankSpr());
    }

    // ---------------------------------------------------------------- items + sounds
    const CONS = ids(P.consumables);
    need(CONS.length >= 1 && CONS.length <= LIM.consumables, `1 to ${LIM.consumables} consumables (HUD and item menu space)`, { tab: "items" });
    need(CONS.includes(P.loot.item) && P.loot.one_in >= 1 && P.loot.one_in <= 255, "loot: pick an item and a 1-in-N chance (1-255)", { tab: "items" });
    need(P.weapons.length >= 1 && P.weapons.length <= LIM.weapons && P.armors.length >= 1 && P.armors.length <= LIM.armors, `1 to ${LIM.weapons} weapons and armours`, { tab: "items" });
    for (const w of [...P.weapons, ...P.armors]) {
      need(w.name.length >= 1 && w.name.length <= 12 && fontOnly(w.name), `item name "${w.name}": 1-12 font characters`, { tab: "items" });
      need(w.bonus >= 0 && w.bonus <= 255 && w.price >= 0 && w.price <= 65535, `item ${w.name}: bonus 0-255, price 0-65535`, { tab: "items" });
    }
    const SOUND_IDS = ids(P.sounds);
    const SOUNDS = {}; SOUND_IDS.forEach((k, i) => { SOUNDS[k] = i; });
    need(LAY.sfx_engine.every((s, i) => SOUND_IDS[i] === s), `sounds must start with ${LAY.sfx_engine.join(" ")}`, { tab: "sounds" });
    need(SOUND_IDS.length <= LIM.sfx, `at most ${LIM.sfx} sounds`, { tab: "sounds" });
    need(new Set(SOUND_IDS).size === SOUND_IDS.length, "sound names must be unique", { tab: "sounds" });
    const SFX_PCM = P.sounds.map(s => {
      const where = { tab: "sounds", id: s.id };
      need(s.channel === 2 || s.channel === 3, `sound ${s.id}: PCM channel 2 or 3`, where);
      need(s.priority >= 0 && s.priority <= 15, `sound ${s.id}: priority 0-15`, where);
      const pcm = soundPCM(s);
      need(pcm.length > 0, `sound ${s.id}: no sample`, where);
      need(pcm.length <= 65280, `sound ${s.id}: at most 4.9 seconds`, where);
      return pcm;
    });
    for (const c of P.consumables) {
      const where = { tab: "items", id: c.id };
      need(c.id.length >= 1 && c.id.length <= 12 && fontOnly(c.id), `consumable ${c.id}: name 1-12 font characters`, where);
      need(typeof c.hud === "string" && c.hud.length === 3 && fontOnly(c.hud), `${c.id}: HUD label must be 3 characters`, where);
      checkText(c.use, `consumable ${c.id}`, where);
      need(SOUND_IDS.includes(c.sound), `${c.id}: unknown sound ${c.sound}`, where);
      need([c.hp, c.mp, c.start].every(v => v >= 0 && v <= 99) && c.price >= 0 && c.price <= 65535, `${c.id}: hp/mp/start 0-99, price 0-65535`, where);
    }

    // ---------------------------------------------------------------- palettes
    const PALS = P.palettes || [];
    const PAL_IDS = ids(PALS);
    need(PALS.length >= 1 && PALS.length <= LIM.palettes && new Set(PAL_IDS).size === PAL_IDS.length, `1 to ${LIM.palettes} palettes with unique names`, { tab: "palettes" });
    for (const p of PALS) {
      need(Array.isArray(p.colors) && p.colors.length === 16 && p.colors.every(c => c.length === 3 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 7)),
        `palette ${p.id}: 16 colours, 0-7 per channel`, { tab: "palettes", id: p.id });
      need(Array.isArray(p.shade) && p.shade.length === 16 && p.shade.every(v => Number.isInteger(v) && v >= 0 && v <= 15), `palette ${p.id}: shading is 16 palette slots`, { tab: "palettes", id: p.id });
    }
    const palOf = id => Math.max(0, PAL_IDS.indexOf(id));

    // ---------------------------------------------------------------- themes
    const TW = TX.wall, TF = TX.flat, SKYW = TX.skyw, SKYH = TX.skyh;
    const THEME_NAMES = ids(P.themes);
    need(THEME_NAMES.length >= 1 && THEME_NAMES.length <= LIM.themes, `1 to ${LIM.themes} texture sets`, { tab: "themes" });
    need(new Set(THEME_NAMES).size === THEME_NAMES.length, "texture set ids must be unique", { tab: "themes" });
    const THEME = {};
    const texOk = (rows, w, h, where, what) => need(Array.isArray(rows) && rows.length === h && rows.every(r => typeof r === "string" && r.length === w && /^[0-9a-f]+$/.test(r)),
      `${what} must be ${w}x${h} opaque pixels`, where);
    const common = tex => {
      const cnt = new Array(256).fill(0);
      for (const r of tex) for (const v of r) cnt[v]++;
      let best = -1, bv = 0;
      for (let v = 0; v < 256; v++) if (cnt[v] > best) { best = cnt[v]; bv = v; }
      return bv;
    };
    for (const T of P.themes) {
      const tn = T.id, where = { tab: "themes", id: tn };
      const walls = T.walls || [];
      if (!need(walls.length >= 1 && walls.length <= 4, `texture set ${tn}: 1 to 4 plain walls`, where)) continue;
      let ok = true;
      for (const w of walls) ok = texOk(w.tex, TW, TW, where, `texture set ${tn}: wall '${w.ch}'`) && ok;
      for (const [nm, t] of [["door", T.door], ["locked", T.locked], ["stairs", T.stairs]]) ok = texOk(t, TW, TW, where, `texture set ${tn}: ${nm}`) && ok;
      if (T.extra) ok = texOk(T.extra.tex, TW, TW, where, `texture set ${tn}: extra wall`) && ok;
      const flats = T.flats.map(f => f.name);
      need(flats.length >= 1 && flats.length <= 5, `texture set ${tn}: 1 to 5 floor/ceiling textures`, where);
      need(new Set(flats).size === flats.length, `texture set ${tn}: floor/ceiling names must be unique`, where);
      for (const f of T.flats) ok = texOk(f.tex, TF, TF, where, `texture set ${tn}: floor/ceiling '${f.name}'`) && ok;
      ok = texOk(T.sky, SKYW, SKYH, where, `texture set ${tn}: sky`) && ok;
      const floors = [], ceils = [null], legend = {};
      for (const o of T.opens) {
        if (!need(flats.includes(o.floor) && (o.ceil === null || flats.includes(o.ceil)), `texture set ${tn}: open '${o.ch}' names an unknown floor/ceiling`, where)) { ok = false; continue; }
        if (!floors.includes(o.floor)) floors.push(o.floor);
        if (!ceils.includes(o.ceil)) ceils.push(o.ceil);
        legend[o.ch] = floors.indexOf(o.floor) | (ceils.indexOf(o.ceil) << 2);
      }
      need(T.opens.length >= 1, `texture set ${tn}: needs at least one open cell type`, where);
      need(floors.length <= 4 && ceils.length <= 4, `texture set ${tn}: at most 4 floors and 3 ceilings in use`, where);
      walls.forEach((w, i) => { legend[w.ch] = MC.wall + i; });
      Object.assign(legend, { D: MC.door, L: MC.locked, S: MC.stairs, X: MC.secret });
      if (T.extra) legend[T.extra.ch] = MC.extra;
      const chars = [...walls.map(w => w.ch), ...T.opens.map(o => o.ch), ...(T.extra ? [T.extra.ch] : [])];
      need(new Set(chars).size === chars.length && !chars.some(c => "DLSX".includes(c)) && chars.every(c => typeof c === "string" && c.length === 1 && c !== " "),
        `texture set ${tn}: map characters clash: ${chars.join(" ")}`, where);
      need(T.opens.some(o => o.ch === T.open_as), `texture set ${tn}: 'opened doors become' must be an open cell type`, where);
      if (!ok || !T.opens.length || !T.opens.some(o => o.ch === T.open_as)) continue;
      const page = name => flats.indexOf(name) * 4;
      const xw = new Array(32).fill(0), xf = new Array(32).fill(0), xc = new Array(32).fill(0);
      const oa = T.opens.find(o => o.ch === T.open_as), o_f = oa.floor, o_c = oa.ceil;
      for (let m = 0; m < 32; m++) {
        if (m < 16) {
          const fi = m & 3, ci = m >> 2;
          xf[m] = fi < floors.length ? page(floors[fi]) : page(floors[0]);
          xc[m] = (ci > 0 && ci < ceils.length) ? page(ceils[ci]) + 1 : 0;
        } else {
          const special = { [MC.door]: 5, [MC.locked]: 6, [MC.stairs]: 7, [MC.secret]: 1, [MC.extra]: 8 };
          const w = m in special ? special[m] : m - MC.wall + 1;
          xw[m] = (m >= MC.door || m - MC.wall < walls.length) ? w : 1;
          xf[m] = page(o_f);
          xc[m] = o_c ? page(o_c) + 1 : 0;
        }
      }
      const flatTex = {}; T.flats.forEach(f => { flatTex[f.name] = unpix(f.tex); });
      const mapcol = new Array(32).fill(1);
      for (let m = 0; m < 16; m++) {
        const fi = m & 3;
        mapcol[m] = fi < floors.length ? common(flatTex[floors[fi]]) : 1;
        if (mapcol[m] === 0 || mapcol[m] === 1) mapcol[m] = 2;
      }
      mapcol[MC.door] = 5; mapcol[MC.locked] = 15; mapcol[MC.stairs] = 12;
      const wtex = walls.map(w => unpix(w.tex));
      const wall_a = [...wtex]; while (wall_a.length < 4) wall_a.push(wtex[0]);
      const door = unpix(T.door);
      const wall_b = [door, unpix(T.locked), unpix(T.stairs), T.extra ? unpix(T.extra.tex) : door];
      const wallset = new Set([...walls.map(w => w.ch), "D", "L", "S", "X", ...(T.extra ? [T.extra.ch] : [])]);
      THEME[tn] = { legend, kinds: [...xw, ...xf, ...new Array(32).fill(0), ...xc], open: legend[T.open_as], mapcol,
        wall_a, wall_b, flats: flats.map(n => flatTex[n]), sky: unpix(T.sky), walls: wallset };
    }

    // ---------------------------------------------------------------- levels
    const LEVELS = P.levels;
    const LEVEL_IDS = ids(LEVELS);
    need(LEVELS.length >= 1 && LEVELS.length <= LIM.levels, `1 to ${LIM.levels} levels`, { tab: "levels" });
    need(new Set(LEVEL_IDS).size === LEVEL_IDS.length, "level ids must be unique", { tab: "levels" });
    const SONG_NAMES = ids(P.songs);
    need(SONG_NAMES.length >= 1 && SONG_NAMES.length <= LIM.songs && new Set(SONG_NAMES).size === SONG_NAMES.length, `1 to ${LIM.songs} songs with unique names`, { tab: "music" });
    for (const r of SONG_ROLES) need(SONG_NAMES.includes(P.music[r]), `pick a song for ${r}`, { tab: "music" });
    const MESSAGES = [];
    const msgId = (text, where, w) => {
      checkText(text, where, w);
      if (!MESSAGES.includes(text)) MESSAGES.push(text);
      return MESSAGES.indexOf(text);
    };
    const FLAG_IDS = new Map(), FLAGS_SET = new Set(), FLAGS_TESTED = new Map();
    const flagId = (name, ew, w) => {
      if (!need(typeof name === "string" && /^[A-Z][A-Z0-9_]*$/.test(name), `${ew}: flag names are UPPERCASE words, not '${name}'`, w)) return 0;
      if (!FLAG_IDS.has(name)) FLAG_IDS.set(name, FLAG_IDS.size);
      need(FLAG_IDS.size <= LIM.flags, `at most ${LIM.flags} quest flags`, w);
      return FLAG_IDS.get(name) & 31;
    };
    const ARRIVALS = LEVELS.map(() => []);
    function compileActs(acts, ctx, base, top) {
      const { ew, w, m, isOpen } = ctx, code = [];
      const here = () => base + code.length, addr = v => [v & 255, (v >> 8) & 255];
      const branch = (head, yes, no) => {
        code.push(...head, 0, 0);
        const patch = code.length - 2;
        code.push(...compileActs(yes || [], ctx, here(), false));
        if (no && no.length) {
          code.push(OPS.JMP, 0, 0);
          const patch2 = code.length - 2;
          code.splice(patch, 2, ...addr(here()));
          code.push(...compileActs(no, ctx, here(), false));
          code.splice(patch2, 2, ...addr(here()));
        } else code.splice(patch, 2, ...addr(here()));
      };
      if (!Array.isArray(acts)) { err(`${ew}: actions must be a list`, w); return top ? [0] : []; }
      for (const a of acts) {
        const op = a && a[0];
        if (op === "IF") {
          let cond = a[1], yes = a[2] || [], no = a[3] || [];
          while (Array.isArray(cond) && cond[0] === "NOT") { cond = cond[1]; const t = yes; yes = no; no = t; }
          let head;
          if (!Array.isArray(cond)) { err(`${ew}: IF needs a condition`, w); continue; }
          if (cond[0] === "FLAG") { const f = flagId(cond[1], ew, w); if (!FLAGS_TESTED.has(cond[1])) FLAGS_TESTED.set(cond[1], w); head = [OPS.IFFLAG, f]; }
          else if (cond[0] === "ITEM" || cond[0] === "KEYS") {
            if (cond[0] === "ITEM") need(CONS.includes(cond[1]), `${ew}: IF on unknown item '${cond[1]}'`, w);
            const n = cond[cond.length - 1];
            need(Number.isInteger(n) && n >= 0 && n <= 255, `${ew}: IF ${cond[0]}: count 0-255`, w);
            head = [OPS.IFITEM, cond[0] === "KEYS" ? 0xFE : Math.max(0, CONS.indexOf(cond[1])), n & 255];
          } else if (cond[0] === "GOLD") { need(cond[1] >= 0 && cond[1] < 65536, `${ew}: IF GOLD: 0-65535`, w); head = [OPS.IFGOLD, ...addr(cond[1] | 0)]; }
          else { err(`${ew}: unknown condition '${cond[0]}' (FLAG, ITEM, KEYS, GOLD, NOT)`, w); continue; }
          branch(head, yes, no);
          continue;
        }
        if (op === "ASK") { branch([OPS.ASK, msgId(a[1], ew, w)], a[2] || [], a[3] || []); continue; }
        if (!need(op in OPS && !["END", "JMP", "IFFLAG", "IFITEM", "IFGOLD"].includes(op), `${ew}: unknown action ${op}`, w)) continue;
        code.push(OPS[op]);
        if (op === "MSG" || op === "SAY") code.push(msgId(a[1], ew, w));
        else if (op === "ITEM" || op === "TAKEITEM") { need(CONS.includes(a[1]), `${ew}: unknown item ${a[1]}`, w); need(a[2] >= 1 && a[2] <= 99, `${ew}: item count 1-99`, w); code.push(Math.max(0, CONS.indexOf(a[1])), a[2] & 255); }
        else if (op === "KEYS") { need(a[1] >= 1 && a[1] <= 99, `${ew}: keys 1-99`, w); code.push(a[1] & 255); }
        else if (op === "GOLD" || op === "PAY") { need(a[1] > 0 && a[1] < 65536, `${ew}: gold 1-65535`, w); code.push(a[1] & 255, (a[1] >> 8) & 255); }
        else if (op === "SET" || op === "CLEAR") { code.push(flagId(a[1], ew, w)); FLAGS_SET.add(a[1]); }
        else if (op === "TELE") {
          need(isOpen(a[1], a[2]), `${ew}: teleport target ${a[1]},${a[2]} is a wall`, w);
          code.push(a[1] & 255, a[2] & 255, a[3] & 3); ARRIVALS[ctx.li].push([a[1], a[2]]);
        } else if (op === "STAIRS") {
          const tl = LEVEL_IDS.indexOf(a[1]);
          if (need(tl >= 0, `${ew}: stairs to unknown level ${a[1]}`, w)) {
            const TL = LEVELS[tl], TT = THEME[TL.theme];
            if (TT && TL.map[a[3]] && TL.map[a[3]][a[2]] !== undefined) {
              const ch = TL.map[a[3]][a[2]];
              need(!(TT.walls.has(ch) && !"DLX".includes(ch)), `${ew}: stairs arrive in a wall (${a[1]} ${a[2]},${a[3]})`, w);
            } else err(`${ew}: stairs arrive off the map`, w);
          }
          code.push(Math.max(0, tl), a[2] & 255, a[3] & 255, a[4] & 3);
        } else if (op === "TAKE") need(ctx.objs.some(o => o[1] === ctx.x && o[2] === ctx.y), `${ew}: TAKE but no object here`, w);
        else if (op === "OPEN") {
          need(!isOpen(a[1], a[2]) && m[a[2]] && m[a[2]][a[1]] !== "S", `${ew}: OPEN target ${a[1]},${a[2]} must be a wall`, w);
          code.push(a[1] & 255, a[2] & 255); ctx.opened.add(a[1] + "," + a[2]);
        } else if (op === "SOUND") { need(a[1] in SOUNDS, `${ew}: unknown sound ${a[1]}`, w); code.push(SOUNDS[a[1]] || 0); }
      }
      if (top) code.push(OPS.END);
      return code;
    }
    const START_L = LEVEL_IDS.indexOf(P.start[0]);
    need(START_L >= 0, "start: pick a level", { tab: "game" });
    const START = [Math.max(0, START_L), P.start[1], P.start[2], P.start[3] & 3];
    const EV_ROWS = [], EV_SCRIPT = [], EV_START = [0], LEVEL_BYTES = [], OBJ_TALK = [], DECOR_ROWS = [];
    if (START_L >= 0) ARRIVALS[START_L].push([P.start[1], P.start[2]]);
    LEVELS.forEach(L => {
      for (const e of L.events) for (const a of e.do) if (a[0] === "STAIRS") {
        const ti = LEVEL_IDS.indexOf(a[1]);
        if (need(ti >= 0, `${L.id}: stairs to unknown level ${a[1]}`, { tab: "levels", level: L.id, at: e.at })) ARRIVALS[ti].push([a[2], a[3]]);
      }
    });
    const NCELLS = MAPW * MAPW;
    LEVELS.forEach((L, li) => {
      const where = `level ${L.id}`, W = at => ({ tab: "levels", level: L.id, at });
      const TH = THEME[L.theme];
      const skip = () => { LEVEL_BYTES.push(new Array(NCELLS).fill(16)); EV_START.push(EV_ROWS.length); DECOR_ROWS.push([]); for (const _ of (L.objects || [])) OBJ_TALK.push(0xFFFF); };
      need(/^[A-Z][A-Z0-9_]*$/.test(L.id), `${where}: ids are UPPERCASE words`, W());
      if (!TH) { if (!THEME_NAMES.includes(L.theme)) err(`${where}: unknown texture set ${L.theme}`, W()); skip(); return; }
      need(SONG_NAMES.includes(L.music), `${where}: unknown song ${L.music}`, W());
      need(PAL_IDS.includes(L.palette), `${where}: unknown palette ${L.palette}`, W());
      need(L.name.length >= 1 && L.name.length <= 12 && fontOnly(L.name), `${where}: name 1-12 font characters`, W());
      const m = L.map;
      if (!need(Array.isArray(m) && m.length === MAPW && m.every(r => r.length === MAPW), `${where}: map must be ${MAPW}x${MAPW}`, W())) { skip(); return; }
      let mapOk = true;
      for (let y = 0; y < MAPW; y++) for (let x = 0; x < MAPW; x++)
        if (!(m[y][x] in TH.legend)) { mapOk = false; err(`${where}: map char '${m[y][x]}' at ${x},${y} is not in texture set ${L.theme}`, W([x, y])); }
      for (let i = 0; i < MAPW; i++) for (const [x, y] of [[i, 0], [i, MAPW - 1], [0, i], [MAPW - 1, i]]) {
        const ch = m[y][x];
        if (!(TH.walls.has(ch) && !"DLX".includes(ch))) { if (mapOk) err(`${where}: the border must be solid wall (${x},${y})`, W([x, y])); mapOk = false; }
      }
      const isOpen = (x, y) => x >= 0 && y >= 0 && x < MAPW && y < MAPW && !TH.walls.has(m[y][x]);
      LEVEL_BYTES.push(mapOk ? Array.from({ length: NCELLS }, (_, i) => TH.legend[m[(i / MAPW) | 0][i % MAPW]]) : new Array(NCELLS).fill(16));
      const objs = L.objects || [];
      need(objs.length <= LIM.objects_per_level, `${where}: at most ${LIM.objects_per_level} objects`, W());
      for (const [k, x, y, n] of objs) {
        need(k in OBJKIND, `${where}: unknown object kind ${k}`, W([x, y]));
        need(isOpen(x, y), `${where}: object ${k} at ${x},${y} is inside a wall`, W([x, y]));
        if (kindDef[k] && kindDef[k].t === "mon") need(n >= 1 && n <= 3, `${where}: ${k} at ${x},${y}: group size 1-3`, W([x, y]));
        else if (!Number.isInteger(n) || n < 0 || n > 255) err(`${where}: ${k} at ${x},${y}: count 0-255`, W([x, y]));
        else if (kindDef[k] && kindDef[k].t === "decor") err(`${where}: ${k} is scenery: place it as scenery`, W([x, y]));
        need(objs.filter(o => o[1] === x && o[2] === y).length === 1, `${where}: two objects at ${x},${y}`, W([x, y]));
      }
      const decor = L.decor || [];
      const solid = new Set();
      for (const [k, x, y] of decor) {
        const dk = DECOR.find(d => d.id === k);
        if (!need(!!dk, `${where}: unknown scenery ${k}`, W([x, y]))) continue;
        need(isOpen(x, y), `${where}: scenery ${k} at ${x},${y} is inside a wall`, W([x, y]));
        need(!objs.some(o => o[1] === x && o[2] === y), `${where}: scenery ${k} at ${x},${y} shares a cell with an object`, W([x, y]));
        need(decor.filter(d => d[1] === x && d[2] === y).length === 1, `${where}: two scenery pieces at ${x},${y}`, W([x, y]));
        if (dk.blocks) {
          solid.add(x + "," + y);
          need(!L.events.some(e => e.at[0] === x && e.at[1] === y), `${where}: event at ${x},${y} under a solid ${k}`, W([x, y]));
        }
      }
      for (const [k, ox, oy] of objs) {
        const kd = kindDef[k];
        if (kd && (kd.t === "npc" || (kd.t === "prop" && kd.d.blocks))) solid.add(ox + "," + oy);
      }
      const opened = new Set();
      for (const e of L.events) {
        const [x, y] = e.at, ew = `${where} event at ${x},${y}`, w = W([x, y]);
        need(x > 0 && x < MAPW - 1 && y >= 0 && y < MAPW, `${ew}: off the map`, w);
        need(L.events.filter(e2 => e2.at[0] === x && e2.at[1] === y).length === 1, `${ew}: two events on one cell`, w);
        need(e.do.length >= 1, `${ew}: no actions`, w);
        const code = compileActs(e.do, { ew, w, li, m, isOpen, objs, opened, x, y }, EV_SCRIPT.length, true);
        if (m[y] && m[y][x] === "S") need(e.do.some(a => a[0] === "STAIRS"), `${ew}: an event on stairs must use STAIRS`, w);
        EV_ROWS.push([x, y, e.once ? 1 : 0, EV_SCRIPT.length]);
        EV_SCRIPT.push(...code);
      }
      EV_START.push(EV_ROWS.length);
      for (const [k, ox, oy] of objs) {
        const kd = kindDef[k];
        if (kd && kd.t === "npc") {
          OBJ_TALK.push(EV_SCRIPT.length);
          EV_SCRIPT.push(...compileActs(kd.d.talk, { ew: `${where} ${k} at ${ox},${oy}`, w: { tab: "npcs", id: k, level: L.id, at: [ox, oy] }, li, m, isOpen, objs, opened, x: ox, y: oy }, EV_SCRIPT.length, true));
        } else OBJ_TALK.push(0xFFFF);
      }
      for (let y = 0; y < MAPW; y++) for (let x = 0; x < MAPW; x++)
        if (m[y][x] === "S") need(L.events.some(e => e.at[0] === x && e.at[1] === y), `${where}: stairs at ${x},${y} lead nowhere`, W([x, y]));
      const passable = (x, y) => x >= 0 && y >= 0 && x < MAPW && y < MAPW && (isOpen(x, y) || "DLX".includes(m[y][x]) || opened.has(x + "," + y)) && !solid.has(x + "," + y);
      const starts = ARRIVALS[li];
      if (need(starts.length > 0, `${where}: nothing leads here (add stairs from another level)`, W())) {
        for (const a of starts) need(!solid.has(a[0] + "," + a[1]), `${where}: you arrive at ${a} inside a solid decoration`, W(a));
        const seen = new Set(starts.map(a => a[0] + "," + a[1])), st = starts.map(a => [a[0], a[1]]);
        while (st.length) {
          const [x, y] = st.pop();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy, k = nx + "," + ny;
            if (passable(nx, ny) && !seen.has(k)) { seen.add(k); st.push([nx, ny]); }
          }
        }
        const lost = [];
        for (let y = 0; y < MAPW; y++) for (let x = 0; x < MAPW; x++) if (passable(x, y) && !seen.has(x + "," + y)) lost.push([x, y]);
        if (lost.length) err(`${where}: unreachable cells ${lost.slice(0, 8).map(c => c.join(",")).join(" ")}${lost.length > 8 ? " ..." : ""}` + (solid.size ? " (solid scenery, people and blocking props count as walls)" : ""), W(lost[0]));
      }
      DECOR_ROWS.push(decor.filter(d => d[0] in OBJKIND).map(([k, x, y]) => [OBJKIND[k], y * MAPW + x]));
      if (L.shop) {
        const sh = L.shop;
        need(sh.weapons < P.weapons.length && sh.armors < P.armors.length && sh.weapons >= 0 && sh.armors >= 0, `${where}: shop stock past the item lists`, W());
        need(sh.goods.every(g => CONS.includes(g)), `${where}: shop sells an unknown item`, W());
        need(sh.inn >= 0 && sh.inn <= 9999, `${where}: inn price 0-9999`, W());
      }
      if (objs.some(([k]) => kindDef[k] && kindDef[k].t === "prop" && kindDef[k].d.shop)) need(!!L.shop, `${where}: a merchant but no shop`, W());
    });
    for (const [f, w] of FLAGS_TESTED) if (!FLAGS_SET.has(f)) err(`quest flag ${f} is tested but nothing ever SETs it`, w);
    for (const n of NPCS) {
      need(typeof n.name === "string" && n.name.length >= 1 && n.name.length <= 14 && fontOnly(n.name), `person ${n.id}: name 1-14 font characters`, { tab: "npcs", id: n.id });
      need(Array.isArray(n.talk) && n.talk.length > 0, `person ${n.id}: needs a talk script`, { tab: "npcs", id: n.id });
    }
    const NEV = EV_ROWS.length;
    need(NEV <= LIM.events, `at most ${LIM.events} events in the whole game (${NEV})`, { tab: "levels" });
    need(EV_SCRIPT.length <= LIM.script, "event and talk scripts are too long (64 KiB)", { tab: "levels" });
    const NOBJ = LEVELS.reduce((s, L) => s + (L.objects || []).length, 0);
    need(NOBJ <= LIM.objects, `at most ${LIM.objects} objects in the whole game (${NOBJ}); scenery doesn't count`, { tab: "levels" });
    for (const md of MON) {
      const w = `monster ${md.id}`, where = { tab: "monsters", id: md.id };
      need(md.name.length >= 1 && md.name.length <= 14, `${w}: name 1-14 characters (battle panel)`, where);
      for (const t of [`${md.group} 3 ${md.plural}!`, `A ${md.name} APPEARS!`, `THE ${md.name} HITS YOU|FOR 99 DAMAGE`,
        `YOU HIT THE ${md.name} FOR 999!`, `FIRE BURNS THE ${md.name} FOR 999!`, `THE ${md.name} MISSES`, `THE ${md.name}${md.death}`, md.attack]) checkText(t, w, where);
      if (md.spell) {
        const sp = md.spell;
        need(sp.armor in ARMOR_DIV && sp.every >= 1 && sp.rnd >= 1 && sp.every <= 255 && sp.dmg >= 0 && sp.dmg <= 255 && sp.rnd <= 255, `${w}: special attack (every >= 1, random >= 1)`, where);
        checkText(`THE ${md.name} ${sp.text} 99 DAMAGE!`, w, where);
      }
      need(md.run >= 0 && md.run <= 100, `${w}: flee chance is a percentage`, where);
      for (const st of ["hp", "atk", "df", "xp", "gold"]) need(md[st] >= (st === "hp" ? 1 : 0) && md[st] <= 255, `${w}: ${st} must be ${st === "hp" ? 1 : 0}-255`, where);
    }
    for (const p of [...PROPS, ...DECOR]) if (p.bump) msgId(p.bump, `${PROPS.includes(p) ? "prop" : "scenery"} ${p.id}`, { tab: PROPS.includes(p) ? "props" : "decor", id: p.id });
    const NDECOR = DECOR_ROWS.reduce((s, r) => s + r.length, 0);
    need(NDECOR <= LIM.decor, `at most ${LIM.decor} scenery pieces`, { tab: "levels" });
    need(KINDS.length <= LIM.kinds, `at most ${LIM.kinds} kinds (monsters + props + people + scenery)`, { tab: "monsters" });
    need(NMON <= LIM.monsters, `at most ${LIM.monsters} monsters`, { tab: "monsters" });
    need(SPRITES.length <= 255, "at most 255 sprite frames (3 per monster, 1 per prop/person/scenery)", { tab: "monsters" });

    // fields vs content
    const PL = P.player;
    const MENUS = [["MAP", "ITEM", "STATUS", "SAVE"], ["WEAPON", "ARMOR", "ITEMS", "INN"], ["BUY", "NO"],
      ["FIGHT", "MAGIC", "ITEM", "RUN"], [`HEAL ${PL.heal.mp}MP`, `FIRE ${PL.fire.mp}MP`, "BACK"],
      [...CONS, "BACK"], ["CONTINUE", "NEW GAME"], ...LEVELS.filter(L => L.shop).map(L => [...L.shop.goods, "BACK"])];
    const FIELD_MIN = { h: 5, p: 5, l: 2, k: 1, g: 4, x: 4, q: 4, a: 2, d: 2, f: 3, t: 5, s: 22, w: 24,
      i: 6 * CONS.length - 1, n: Math.max(...LEVELS.map(L => L.name.length)),
      e: Math.max(0, ...MON.map(m => m.name.length)) + 3, r: Math.max(...P.weapons.map(w => w.name.length)),
      o: Math.max(...P.armors.map(w => w.name.length)), u: Math.max(...MENUS.map(m => m.reduce((s, i) => s + 2 + String(i).length, 0))) };
    const FIELD_EXACT = new Set("hplkgxqadfti");
    for (const nm of SCREEN_NAMES) for (const [f, v] of Object.entries(SCR_INFO[nm].fields)) {
      const w = v[2];
      if (FIELD_EXACT.has(f) ? w !== FIELD_MIN[f] : w < FIELD_MIN[f]) {
        const what = { n: "a level name", e: "a monster name", r: "a weapon name", o: "an armour name", u: "a menu (item / shop names)", i: "the number of consumables" }[f];
        err((what ? `${what} is too long for the screen: ` : "") + `field '${f}' on [${nm}] is ${w} wide, it needs ${FIELD_EXACT.has(f) ? "exactly " : "at least "}${FIELD_MIN[f]}`,
          { tab: what ? ({ n: "levels", e: "monsters", r: "items", o: "items", u: "items", i: "items" }[f]) : "screens", screen: nm });
      }
    }
    checkText(P.text.intro, "intro text", { tab: "game" });
    const MAP_HELP = `MAP  L/R STEP MODE|UP DRINK ${CONS[0]}  C EXIT`;
    checkText(MAP_HELP, "automap help (first consumable's name)", { tab: "items" });
    need(P.text.ending.length === 3, "3 ending texts", { tab: "game" });
    P.text.ending.forEach((t, i) => checkText(t, `ending text ${i + 1}`, { tab: "game" }));

    // ---------------------------------------------------------------- look: font, HUD, title
    const FD = P.font || {};
    const GLYPHS = FD.glyphs || {};
    const wantG = Array.from(FONTCHARS).filter(c => c !== " ").sort().join(""), gotG = Object.keys(GLYPHS).sort().join("");
    need(wantG === gotG, "font: one glyph for each character", { tab: "font" });
    for (const [ch, rows] of Object.entries(GLYPHS))
      need(Array.isArray(rows) && rows.length === 7 && rows.every(r => r.length === 7 && /^[01]+$/.test(r)), `font glyph '${ch}': 7 rows of 7 bits`, { tab: "font", id: ch });
    const FONT_FG = FD.fg === undefined ? CO.CREAM : FD.fg, FONT_SH = FD.shadow === undefined ? CO.BLACK : FD.shadow;
    need(FONT_FG >= 0 && FONT_FG <= 15 && (FONT_SH === null || (FONT_SH >= 0 && FONT_SH <= 15)), "font colours are palette slots 0-15", { tab: "font" });
    const tileOk = (rows, what) => need(Array.isArray(rows) && rows.length === 8 && rows.every(r => r.length === 8 && /^[0-9a-f]+$/.test(r)), `${what}: 8 rows of 8 palette digits`, { tab: "font" });
    const HD = P.hud || {};
    const HUD_BG = HD.bg && tileOk(HD.bg, "HUD background tile") ? unpix(HD.bg) : Array.from({ length: 8 }, () => new Array(8).fill(CO.NAVY));
    let FRAME = null;
    if (need(Array.isArray(HD.frame) && HD.frame.length === 8, "HUD frame: 8 tiles", { tab: "font" }) && HD.frame.every(t => tileOk(t, "HUD frame tile"))) FRAME = HD.frame.map(t => unpix(t));
    const ARROW = HD.arrow && tileOk(HD.arrow, "battle arrow") ? unpix(HD.arrow)
      : ["01111110", "12222221", "01222210", "00122100", "00011000", "00000000", "00000000", "00000000"].map(r => Array.from(r, c => [0, CO.DRED, CO.WHITE][+c]));
    need(PAL_IDS.includes(P.hud_palette), "HUD: pick a palette", { tab: "palettes" });
    const TI = P.title || { mode: "logo" };
    need(["logo", "image", "picture"].includes(TI.mode), "title: logo, image or picture", { tab: "game" });
    need(PAL_IDS.includes(TI.palette), "title: unknown palette", { tab: "game" });
    const TAT = TI.at || [9, 9];
    if (START_L >= 0) {
      const L = LEVELS[START_L], TH = THEME[L.theme];
      if (TH && L.map[P.start[2]]) need(!TH.walls.has(L.map[P.start[2]][P.start[1]]), "start: you begin inside a wall", { tab: "game" });
      if (TH && TI.mode !== "picture") need(L.map[TAT[1]] && L.map[TAT[1]][TAT[0]] !== undefined && !TH.walls.has(L.map[TAT[1]][TAT[0]]), "title: the turning view stands in a wall of the start level", { tab: "game" });
    }
    if (TI.mode === "image") need(Array.isArray(TI.image) && TI.image.length === 48 && TI.image.every(r => r.length === 64 && /^[0-9a-f.]+$/.test(r)), "title image: 64x48 pixels", { tab: "game" });
    if (TI.mode === "picture") need(Array.isArray(TI.picture) && TI.picture.length === 96 && TI.picture.every(r => r.length === 128 && /^[0-9a-f]+$/.test(r)), "title picture: 128x96 pixels", { tab: "game" });
    const logo = P.text.logo || ["GENESIS", "DUNGEON"];
    need(logo.length >= 1 && logo.length <= 2 && logo.every(t => t.length >= 1 && t.length <= 10 && Array.from(t).every(c => c === " " || c in GLYPHS)),
      "title logo: 1 or 2 lines of at most 10 letters/digits", { tab: "game" });
    const theEnd = P.text.the_end || "THE END";
    need(theEnd.length >= 1 && theEnd.length <= 10 && Array.from(theEnd).every(c => c === " " || c in GLYPHS), "THE END text: at most 10 letters", { tab: "game" });
    for (const k of ["hp", "mp", "atk", "df"]) need(PL[k] >= 1 && PL[k] <= 99, `player ${k}: 1-99`, { tab: "game" });
    need(PL.keys >= 0 && PL.keys <= 9, "player keys 0-9", { tab: "game" });
    need(PL.next_xp.length >= 1 && PL.next_xp.length <= 40, "1 to 40 level-up steps", { tab: "game" });
    need(PL.next_xp.every((v, i) => v >= 1 && v <= 9999 && (i === 0 || v > PL.next_xp[i - 1])), "XP steps must rise, 1-9999", { tab: "game" });
    for (const k of ["mp", "base", "per_level"]) need(PL.heal[k] >= 0 && PL.heal[k] <= 99 && PL.fire[k] >= 0 && PL.fire[k] <= 99, "spells: 0-99", { tab: "game" });
    for (const k of ["hp", "mp", "atk", "df"]) need(PL.per_level[k] >= 0 && PL.per_level[k] <= 99, "level-up gains: 0-99", { tab: "game" });

    // music
    const INST = {}; (P.instruments || []).forEach(i => { INST[i.id] = i; });
    for (const i of P.instruments || []) need(i.alg >= 0 && i.alg <= 7 && i.fb >= 0 && i.fb <= 7 && Array.isArray(i.ops) && i.ops.length === 4, `instrument ${i.id}: algorithm 0-7, feedback 0-7, 4 operators`, { tab: "music" });
    const SONG_BLOBS = [];
    for (const s of P.songs) {
      const r = songXGC(s, INST, (m, w) => err(m, Object.assign({ tab: "music", id: s.id }, w || {})));
      SONG_BLOBS.push(r);
    }
    if (errors.length) return { errors };

    // ================================================================ the blob
    const base = engine ? engine.end : 0x100000;
    const blob = new Blob_(base);
    const H = new Uint8Array(LAY.header_size);
    H.set([68, 67, 77, 68, 0, 1], 0);
    blob.take(LAY.header_size, 2);
    const SC = LAY.scalars, PT = LAY.pointers;
    const scal = (n, v) => { H[SC[n]] = v & 255; };
    const ptr = (n, a) => { const o = PT[n]; H[o] = (a >>> 24) & 255; H[o + 1] = (a >>> 16) & 255; H[o + 2] = (a >>> 8) & 255; H[o + 3] = a & 255; };
    const u8s = (n, arr) => ptr(n, blob.bytes(arr));
    const u16s = (n, arr) => ptr(n, blob.words(arr));
    const strPool = new Map();
    const S = s => { if (!strPool.has(s)) strPool.set(s, blob.str(s)); return strPool.get(s); };
    const ptrs = (n, arr) => ptr(n, blob.longs(arr));

    const vals = { NLEVELS: LEVELS.length, NKINDS: KINDS.length, NMON, NCONS: CONS.length, NWEAPONS: P.weapons.length,
      NARMORS: P.armors.length, NTHEMES: THEME_NAMES.length, NSFX: P.sounds.length, START_L: START[0], START_X: START[1],
      START_Y: START[2], START_F: START[3], PL_HP: PL.hp, PL_MP: PL.mp, PL_ATK: PL.atk, PL_DEF: PL.df, PL_KEYS: PL.keys,
      LV_HP: PL.per_level.hp, LV_MP: PL.per_level.mp, LV_ATK: PL.per_level.atk, LV_DEF: PL.per_level.df,
      MAX_LEVEL: PL.next_xp.length + 1, HEAL_MP: PL.heal.mp, HEAL_BASE: PL.heal.base, HEAL_LV: PL.heal.per_level,
      FIRE_MP: PL.fire.mp, FIRE_BASE: PL.fire.base, FIRE_LV: PL.fire.per_level, LOOT_ITEM: CONS.indexOf(P.loot.item),
      LOOT_ONE_IN: P.loot.one_in, TITLE_MODE: TI.mode === "picture" ? 1 : 0, TITLE_PAL: palOf(TI.palette),
      TITLE_L: START[0], TITLE_X: TAT[0], TITLE_Y: TAT[1], HUD_PAL: palOf(P.hud_palette), MSG_W,
      MM_X: MM[0], MM_Y: MM[1], MM_W: MM[2], MM_H: MM[3], NSONGS: P.songs.length, NPALS: PALS.length };
    for (const r of SONG_ROLES) vals["MUS_" + r] = SONG_NAMES.indexOf(P.music[r]);
    for (const [k, v] of Object.entries(vals)) scal(k, v);

    // monsters (MonDef, 38 bytes: 6 pointers, 13 bytes, 1 pad)
    const mon = new Uint8Array(Math.max(1, MON.length) * LAY.mondef_size);
    MON.forEach((md, i) => {
      const sp = md.spell || { every: 0, dmg: 0, rnd: 0, armor: "full", text: "" };
      const fl = KF.monster | KF.blocks | (md.boss ? KF.boss : 0) | (md.fire_weak ? KF.fire_weak : 0);
      let o = i * LAY.mondef_size;
      for (const t of [md.name, md.plural, md.group, md.attack, md.death, sp.text]) { const a = S(t); mon.set([a >>> 24, (a >> 16) & 255, (a >> 8) & 255, a & 255], o); o += 4; }
      for (const v of [md.hp, md.atk, md.df, md.xp, md.gold, KIND_FRAME[md.id], KIND_CLS[md.id], fl, md.run, sp.every, sp.dmg, sp.rnd, ARMOR_DIV[sp.armor]]) mon[o++] = v & 255;
    });
    u8s("mon_tab", mon);
    const fl = [0], cl = [0], fr = [0], bu = [0xFF];
    for (const k of KINDS) {
      const { t, d } = kindDef[k];
      if (t === "mon") { fl.push(KF.monster | KF.blocks | (d.boss ? KF.boss : 0)); bu.push(0xFF); }
      else if (t === "npc") { fl.push(KF.blocks | KF.talk); bu.push(0xFF); }
      else { fl.push((d.blocks ? KF.blocks : 0) | (d.shop ? KF.shop : 0)); bu.push(d.bump ? MESSAGES.indexOf(d.bump) : 0xFF); }
      cl.push(KIND_CLS[k]); fr.push(KIND_FRAME[k]);
    }
    u8s("kind_flags", fl); u8s("kind_cls", cl); u8s("kind_frame", fr); u8s("kind_bump", bu);
    u8s("ev_start", EV_START);
    u8s("ev_x", EV_ROWS.map(r => r[0])); u8s("ev_y", EV_ROWS.map(r => r[1])); u8s("ev_once", EV_ROWS.map(r => r[2]));
    u16s("ev_code", EV_ROWS.map(r => r[3])); u8s("ev_script", EV_SCRIPT.length ? EV_SCRIPT : [0]);
    ptrs("level_name", LEVELS.map(L => S(L.name)));
    u8s("level_music", LEVELS.map(L => SONG_NAMES.indexOf(L.music)));
    u8s("level_theme", LEVELS.map(L => THEME_NAMES.indexOf(L.theme)));
    u8s("level_open", LEVELS.map(L => THEME[L.theme].open));
    u8s("level_pal", LEVELS.map(L => palOf(L.palette)));
    ptrs("level_map", LEVEL_BYTES.map(lb => blob.bytes(lb)));
    u8s("theme_kinds", THEME_NAMES.flatMap(tn => THEME[tn].kinds));
    u8s("theme_mapcol", THEME_NAMES.flatMap(tn => THEME[tn].mapcol));
    u8s("theme_mmt", THEME_NAMES.flatMap(tn => minimapTiles(THEME[tn])));
    const oi = [], os_ = [0];
    for (const L of LEVELS) { for (const [k, x, y, n] of (L.objects || [])) oi.push(OBJKIND[k], x, y, n); os_.push(oi.length / 4); }
    u8s("obj_init", oi.length ? oi : [0, 0, 0, 0]); u8s("obj_start", os_); u16s("obj_talk", OBJ_TALK.length ? OBJ_TALK : [0xFFFF]);
    const ds = [0]; for (const r of DECOR_ROWS) ds.push(ds[ds.length - 1] + r.length);
    u8s("dec_start", ds); u8s("dec_kind", NDECOR ? DECOR_ROWS.flat().map(r => r[0]) : [0]);
    u16s("dec_cell", NDECOR ? DECOR_ROWS.flat().map(r => r[1]) : [0]);
    ptrs("weapon_name", P.weapons.map(w => S(w.name))); ptrs("armor_name", P.armors.map(w => S(w.name)));
    u8s("weapon_atk", P.weapons.map(w => w.bonus)); u8s("armor_def", P.armors.map(w => w.bonus));
    u16s("weapon_cost", P.weapons.map(w => w.price)); u16s("armor_cost", P.armors.map(w => w.price));
    const CV = P.consumables;
    ptrs("cons_name", CONS.map(S)); ptrs("cons_hud", CV.map(c => S(c.hud))); ptrs("cons_use", CV.map(c => S(c.use)));
    u8s("cons_hp", CV.map(c => c.hp)); u8s("cons_mp", CV.map(c => c.mp)); u8s("cons_sfx", CV.map(c => SOUNDS[c.sound]));
    u8s("cons_start", CV.map(c => c.start)); u16s("cons_cost", CV.map(c => c.price));
    const sh = LEVELS.map(L => L.shop || { weapons: 0, armors: 0, goods: [], inn: 0 });
    u8s("shop_wmax", sh.map(x => x.weapons)); u8s("shop_amax", sh.map(x => x.armors));
    u8s("shop_goods", sh.map(x => x.goods.reduce((s, g) => s | (1 << CONS.indexOf(g)), 0))); u16s("shop_inn", sh.map(x => x.inn));
    u16s("next_xp", [...PL.next_xp, 0]);
    ptr("text_intro", S(P.text.intro)); ptr("text_map", S(MAP_HELP));
    ptrs("text_ending", P.text.ending.map(S));
    ptr("heal_label", S(`HEAL ${PL.heal.mp}MP`)); ptr("fire_label", S(`FIRE ${PL.fire.mp}MP`));
    if (!need(MESSAGES.length <= LIM.messages, `at most ${LIM.messages} different messages (${MESSAGES.length})`, { tab: "levels" })) return { errors };
    ptrs("msg_tab", MESSAGES.length ? MESSAGES.map(S) : [S("")]);
    // title + ending art
    let LOGO;
    if (TI.mode === "image") LOGO = imageRuns(TI.image);
    else LOGO = logoOverlay(logo.map((t, i) => [t, logo.length === 2 ? [3, 20][i] : 12]), GLYPHS);
    u8s("logo_rle", LOGO);
    u8s("end_rle", logoOverlay([[theEnd, 16]], GLYPHS));
    if (TI.mode === "picture") u8s("title_pic", TI.picture.flatMap(r => Array.from(r, c => HEX.indexOf(c))));
    else ptr("title_pic", 0);
    const HUDT = hudTiles(HUD_BG, GLYPHS, FONT_FG, FONT_SH, FRAME, ARROW);
    u8s("hud_tiles", HUDT.flatMap(planarTile));
    const gt = new Array(96).fill(0);
    Array.from(FONTCHARS).forEach((ch, i) => { gt[ch.charCodeAt(0) - 32] = i; });
    u8s("glyph_tab", gt);
    const opsAll = [], starts = [];
    for (const nm of SCREEN_NAMES) { starts.push(opsAll.length); opsAll.push(...screenOps(nm)); }
    u8s("scr_ops", opsAll); u16s("scr_op_start", starts);
    const fld = [];
    for (const nm of SCREEN_NAMES) for (const c of FIELDS) fld.push(...(SCR_INFO[nm].fields[c] || [0xFF, 0xFF, 0]));
    u8s("scr_fld", fld);
    u8s("scr_mm", SCREEN_NAMES.map(nm => SCR_INFO[nm].mm ? 1 : 0));
    u16s("pal_tab", PALS.flatMap(p => p.colors.map(mdColor)));
    u8s("pal_shade", PALS.flatMap(p => p.shade));
    u8s("scale_tab", scaleTables(SIZES, LAY));
    // sprites: 4 KiB each, column-major, doubled texels, 0x01 = clear
    const spr = new Uint8Array(SPRITES.length * SW * SW);
    SPRITES.forEach((s, fi) => {
      const o = fi * SW * SW;
      for (let c = 0; c < SW; c++) for (let r = 0; r < SW; r++) { const v = s[r][c]; spr[o + c * SW + r] = v === TRANSP ? 0x01 : v * 0x11; }
    });
    ptr("spr_base", blob.bytes(spr, 256));
    // songs and sounds (256-aligned for the XGM2 driver)
    ptrs("song_tab", SONG_BLOBS.map(b => blob.bytes(b, 256)));
    const sfx = [];
    SFX_PCM.forEach((pcm, i) => {
      const s = P.sounds[i], a = blob.bytes(pcm, 256);
      sfx.push(a >>> 24, (a >> 16) & 255, (a >> 8) & 255, a & 255, pcm.length >> 8, pcm.length & 255, s.channel === 3 ? 2 : 1, s.priority);
    });
    u8s("sfx_tab", sfx);
    // texture blobs: one per (texture set, palette shading) a level uses
    const combos = new Map(), levelTex = [];
    for (const L of LEVELS) {
      const key = L.theme + "\u0000" + L.palette;
      if (!combos.has(key)) {
        const p = PALS[palOf(L.palette)];
        combos.set(key, blob.bytes(themeBlob(THEME[L.theme], p.shade, LAY), 256));
      }
      levelTex.push(combos.get(key));
    }
    ptrs("level_tex", levelTex);

    // ---------------------------------------------------------------- the ROM
    const body = blob.finish();
    body.set(H, 0);
    let h = 0x811C9DC5;
    for (let i = 0; i < body.length; i += 7) { h ^= body[i]; h = Math.imul(h, 16777619) >>> 0; }
    body[SC.SAVE_ID0] = (h >>> 16) & 255; body[SC.SAVE_ID1] = (h >>> 8) & 255; body[SC.SAVE_ID2] = h & 255;
    let rom = null;
    if (engine) {
      let size = base + body.length;
      size = Math.ceil(size / 0x20000) * 0x20000;
      if (!need(size <= 0x400000, `ROM too big: ${(size / 1048576).toFixed(1)} MiB (4 MiB at most): fewer texture sets x palettes, sprites or sounds`, { tab: "themes" })) return { errors };
      rom = new Uint8Array(size);
      rom.set(engine.rom.subarray(0, base), 0);
      rom.set(body, base);
      finishRom(rom, LAY, base, P.title_text || "GENESIS DUNGEON");
    }
    return {
      errors, rom, blob: body, base, project: P, stats: {
        levels: LEVELS.length, themes: THEME_NAMES.length, monsters: NMON, kinds: KINDS.length, events: NEV, objects: NOBJ,
        messages: MESSAGES.length, sprites: SPRITES.length, decor: NDECOR, flags: FLAG_IDS.size, npcs: NPCS.length,
        romKiB: rom ? rom.length / 1024 : 0, contentKiB: Math.ceil(body.length / 1024), texBlobs: combos.size,
        script: EV_SCRIPT.length, songs: SONG_BLOBS.reduce((s, b) => s + b.length, 0)
      },
      info: { THEME, KIND_FRAME, KIND_CLS, OBJKIND, LEVEL_BYTES, MESSAGES, SPRITES, FLAGS: [...FLAG_IDS.keys()], HUDT, GLYPHS,
        SCR_INFO, MM, MSG_W, LEVEL_TEX: levelTex.map(a => a - base), SCREEN_OPS: Object.fromEntries(SCREEN_NAMES.map(nm => [nm, screenOps(nm)])) }
    };
  }

  /* an append-only byte buffer at a known ROM address */
  function Blob_(base) {
    let buf = new Uint8Array(1 << 20), n = 0;
    const grow = k => { if (n + k > buf.length) { let m = buf.length; while (m < n + k) m *= 2; const b = new Uint8Array(m); b.set(buf.subarray(0, n)); buf = b; } };
    this.take = (k, align) => {
      align = align || 2;
      while ((base + n) % align) { grow(1); buf[n++] = 0; }
      grow(k); const a = base + n; n += k; return a;
    };
    this.bytes = (arr, align) => { const a = this.take(arr.length, align || 2); buf.set(arr, a - base); return a; };
    this.words = arr => { const a = this.take(arr.length * 2, 2); arr.forEach((v, i) => { buf[a - base + 2 * i] = (v >> 8) & 255; buf[a - base + 2 * i + 1] = v & 255; }); return a; };
    this.longs = arr => { const a = this.take(arr.length * 4, 2); arr.forEach((v, i) => { const o = a - base + 4 * i; buf[o] = v >>> 24; buf[o + 1] = (v >> 16) & 255; buf[o + 2] = (v >> 8) & 255; buf[o + 3] = v & 255; }); return a; };
    this.str = s => this.bytes([...Array.from(s, c => c.charCodeAt(0) & 255), 0], 1);
    this.finish = () => { while (n & 1) buf[n++] = 0; return buf.slice(0, n); };
  }

  /* ROM header: content pointer, title, ROM end, checksum */
  function finishRom(rom, LAY, base, title) {
    const p = LAY.content_ptr_addr;
    rom[p] = base >>> 24; rom[p + 1] = (base >> 16) & 255; rom[p + 2] = (base >> 8) & 255; rom[p + 3] = base & 255;
    const t = String(title).toUpperCase().replace(/[^ -~]/g, " ").slice(0, 48).padEnd(48, " ");
    for (let i = 0; i < 48; i++) { rom[0x120 + i] = t.charCodeAt(i); rom[0x150 + i] = t.charCodeAt(i); }
    const end = rom.length - 1;
    rom[0x1A4] = end >>> 24; rom[0x1A5] = (end >> 16) & 255; rom[0x1A6] = (end >> 8) & 255; rom[0x1A7] = end & 255;
    let sum = 0;
    for (let i = 0x200; i + 1 < rom.length; i += 2) sum = (sum + ((rom[i] << 8) | rom[i + 1])) & 0xFFFF;
    rom[0x18E] = sum >> 8; rom[0x18F] = sum & 255;
  }

  // ==================================================================== art builders
  function themeBlob(T, DARK, LAY) {
    const X = LAY.tex, TW = X.wall, TF = X.flat, b = new Uint8Array(X.bytes);
    for (let col = 0; col < X.skyw; col++) for (let row = 0; row < X.skyh; row++) b[X.sky_off + col * X.skyh + row] = T.sky[row][col] * 0x11;
    T.flats.forEach((tex, ti) => {
      for (let f = 0; f < 4; f++) {
        const o = X.flat_off + (ti * 4 + f) * TF * TF;
        for (let iu = 0; iu < TF; iu++) for (let iv = 0; iv < TF; iv++) {
          const lu = (iu + 0.5) / TF - 0.5, lv = (iv + 0.5) / TF - 0.5;
          const [wx, wy] = worldFromCanon(lu, lv, f);
          const tx = Math.min(TF - 1, Math.max(0, Math.trunc((wx + 0.5) * TF)));
          const ty = Math.min(TF - 1, Math.max(0, Math.trunc((wy + 0.5) * TF)));
          b[o + iu * TF + iv] = tex[ty][tx] * 0x11;
        }
      }
    });
    [...T.wall_a, ...T.wall_b].forEach((tex, t) => {
      for (let s = 0; s < 2; s++) for (let c = 0; c < TW; c++) {
        const o = X.wall_off + ((t * 2 + s) * TW + c) * TW;
        for (let r = 0; r < TW; r++) { const col = tex[r][c]; b[o + r] = (s ? DARK[col] : col) * 0x11; }
      }
    });
    return b;
  }
  function worldFromCanon(lu, lv, f) {
    let x = lu, y = -lv;
    for (let i = 0; i < f; i++) { const t = x; x = -y; y = t; }
    return [x, y];
  }
  /* per size class: top row, height, texel step (lo, hi) per q (gen.py spr_tables) */
  function scaleTables(SIZES, LAY) {
    const V = LAY.view, SW = LAY.tex.sprite, out = [];
    for (const s of SIZES) {
      const top = [], hgt = [], st = [];
      for (let q = 0; q < 256; q++) {
        const hh = Math.max(q, 1) / V.qr, size = s.height * 2 * hh;
        const hi = Math.max(2, pyRound(size));
        const bottom = V.half + hh - s.lift * 2 * hh;
        const t = Math.floor(bottom - hi + 0.5);
        top.push(Math.max(-128, Math.min(127, t)) & 255);
        hgt.push(Math.min(255, hi));
        st.push(Math.floor((SW * 256) / Math.min(255, hi)));
      }
      out.push(...top, ...hgt, ...st.map(v => v & 255), ...st.map(v => (v >> 8) & 255));
    }
    return out;
  }
  function logoOverlay(lines, glyphs) {
    const W = 64, H = 48;
    const fill = Array.from({ length: H }, () => new Array(W).fill(null));
    for (const [text, top] of lines) {
      const width = text.length * 6 - 1, x0 = Math.floor((W - width) / 2);
      Array.from(text).forEach((ch, ci) => {
        if (ch === " " || !glyphs[ch]) return;
        glyphs[ch].forEach((row, gy) => {
          for (let gx = 0; gx < row.length; gx++) {
            if (row[gx] !== "1") continue;
            for (let dy = 0; dy < 2; dy++) {
              const y = top + gy * 2 + dy, x = x0 + ci * 6 + gx, t = (gy * 2 + dy) / 13.0;
              if (y >= 0 && y < H && x >= 0 && x < W) fill[y][x] = t < 0.3 ? CO.CREAM : t < 0.65 ? CO.TAN : CO.BROWN;
            }
          }
        });
      });
    }
    const out = Array.from({ length: H }, () => new Array(W).fill(null));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fill[y][x] !== null)
      for (const d of [1, 2]) if (x + d < W && y + d < H) out[y + d][x + d] = CO.DRED;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fill[y][x] !== null)
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
        if (x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H && fill[y + dy][x + dx] === null) out[y + dy][x + dx] = CO.BLACK;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (fill[y][x] !== null) out[y][x] = fill[y][x];
    return gridRuns(out);
  }
  function gridRuns(out) {
    const runs = [];
    for (let y = 0; y < out.length; y++) {
      let x = 0;
      while (x < out[y].length) {
        const c = out[y][x];
        if (c === null) { x++; continue; }
        let n = 1; while (x + n < out[y].length && out[y][x + n] === c) n++;
        runs.push(x, y, n, c); x += n;
      }
    }
    runs.push(0xFF);
    return runs;
  }
  function imageRuns(rows) { return gridRuns(rows.map(r => Array.from(r, c => c === "." ? null : HEX.indexOf(c)))); }
  /* HUD tiles: background, the font over it, 8 frame pieces, the target arrow */
  function hudTiles(bg, glyphs, fg, shadow, frame, arrow) {
    const out = [bg.map(r => r.slice())];
    for (const ch of " !'+,-./0123456789:>?ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
      const g = bg.map(r => r.slice()), ink = bg.map(r => r.map(() => false));
      if (ch !== " " && glyphs[ch]) glyphs[ch].forEach((row, y) => Array.from(row).forEach((bit, x) => {
        if (bit !== "1" || x + 1 >= 8) return;
        g[y][x + 1] = fg; ink[y][x + 1] = true;
        if (shadow !== null && y + 1 < 8 && x + 2 < 8 && !ink[y + 1][x + 2]) g[y + 1][x + 2] = shadow;
      }));
      out.push(g);
    }
    for (const t of frame || []) out.push(t.map(r => r.slice()));
    out.push(arrow.map(r => r.map(v => v === TRANSP ? 0 : v)));
    return out;
  }
  function planarTile(px) {
    const out = [];
    for (let y = 0; y < 8; y++) for (let p = 0; p < 4; p++) {
      let v = 0;
      for (let x = 0; x < 8; x++) if ((px[y][x] >> p) & 1) v |= 0x80 >> x;
      out.push(v);
    }
    return out;
  }
  function minimapTiles(T) {
    const C = CO;
    const common = (tex, avoid) => {
      const cnt = new Map();
      for (const r of tex) for (const v of r) cnt.set(v, (cnt.get(v) || 0) + 1);
      const order = [...cnt.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(e => e[0]);
      const f = order.find(o => !avoid.includes(o));
      return f === undefined ? order[0] : f;
    };
    const wc = common(T.wall_a[0], [C.NAVY, C.BLACK]);
    let fc = T.mapcol[T.open];
    if (fc === C.NAVY || fc === wc) fc = wc !== C.GRAY ? C.GRAY : C.KHAKI;
    const base = c => { const g = Array.from({ length: 8 }, () => new Array(8).fill(c)); for (let i = 0; i < 8; i++) { g[7][i] = C.BLACK; g[i][7] = C.BLACK; } return g; };
    const wall = base(wc);
    const top = [C.DGRAY, C.NAVY, C.BLACK, C.DRED, C.BROWN, C.DGREEN].includes(wc) ? C.WHITE : wc;
    wall[0] = [top, top, top, top, top, top, top, C.BLACK];
    const floor = base(fc), door = base(fc);
    for (let y = 1; y < 7; y++) {
      for (let x = 2; x < 6; x++) door[y][x] = (2 < x && x < 5) || y > 1 ? C.BROWN : C.TAN;
      door[y][1] = door[y][6] = C.DRED;
    }
    const locked = door.map(r => r.slice());
    locked[3][3] = locked[3][4] = locked[4][3] = C.CREAM;
    const stairs = base(fc);
    for (let k = 0; k < 4; k++) for (let x = 1 + k; x < 7; x++) { stairs[1 + k * 2][x] = C.WHITE; stairs[2 + k * 2 < 7 ? 2 + k * 2 : 6][x] = C.DGRAY; }
    const up = ["...##...", "..#WW#..", ".#WWWW#.", "#WWWWWW#", "##.WW.##", "...WW...", "...##...", "........"];
    const arrows = [];
    for (let f = 0; f < 4; f++) {
      const g = base(fc);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const [sx, sy] = [[x, y], [y, 7 - x], [7 - x, 7 - y], [7 - y, x]][f];
        const ch = up[sy][sx];
        if (ch === "#") g[y][x] = C.DRED; else if (ch === "W") g[y][x] = C.WHITE;
      }
      arrows.push(g);
    }
    return [wall, floor, door, locked, stairs, ...arrows].flatMap(planarTile);
  }

  // ==================================================================== sounds
  const b64 = {
    dec(s) {
      if (typeof atob === "function") { const t = atob(s), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; }
      return new Uint8Array(Buffer.from(s, "base64"));
    },
    enc(u8) {
      if (typeof btoa === "function") { let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); }
      return Buffer.from(u8).toString("base64");
    }
  };
  /* a sound's 8-bit signed PCM at 13,300 Hz, padded to 256 bytes */
  function soundPCM(s) {
    let d = s.pcm ? b64.dec(s.pcm) : new Uint8Array(0);
    if (d.length % 256) { const p = new Uint8Array(d.length + (256 - d.length % 256)); p.set(d); d = p; }
    return d;
  }

  // ==================================================================== music
  // A song: tempo (frames per tick), two note voices ("NOTE:TICKS ..."), a
  // 16-step drum pattern, the lead and bass FM instruments, an echo of the
  // lead.  Rendered frame by frame as tools/mkvgm.py did, then encoded the
  // way rescomp/xgm2tool does: FM and PSG command streams, packed (XGC).
  const NOTE_NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const LOW_MIDI = 45;
  function parseNote(note) {
    if (note.length < 2 || !(note[0] in NOTE_NAMES)) return null;
    let n = NOTE_NAMES[note[0]], i = 1;
    while (i < note.length && (note[i] === "#" || note[i] === "b")) { n += note[i] === "#" ? 1 : -1; i++; }
    const oct = note.slice(i);
    if (!/^-?\d+$/.test(oct)) return null;
    return 12 * (parseInt(oct, 10) + 1) + n;
  }
  function voiceTokens(text) { return String(text || "").replace(/\|/g, " ").split(/\s+/).filter(Boolean); }
  function compileVoice(text, loop, where, err) {
    const out = [];
    for (const tok of voiceTokens(text)) {
      const parts = tok.split(":");
      if (parts.length !== 2) { err(`${where}: bad note '${tok}' (use NOTE:TICKS, e.g. C#4:2 or r:4)`); return null; }
      const [note, ticks] = parts;
      if (!/^\d+$/.test(ticks) || +ticks < 1 || +ticks > 255) { err(`${where}: '${tok}': ticks 1-255`); return null; }
      if (note === "r") out.push(0x40, +ticks);
      else {
        const m = parseNote(note);
        if (m === null) { err(`${where}: bad note '${tok}'`); return null; }
        const idx = m - LOW_MIDI + 1;
        if (idx < 1 || idx > 63) { err(`${where}: note out of range (A2 to B7): ${tok}`); return null; }
        out.push(idx, +ticks);
      }
    }
    out.push(loop ? 0xFF : 0xFE);
    return out;
  }
  function voiceTicks(text) { return voiceTokens(text).filter(t => t.includes(":")).reduce((s, t) => s + (parseInt(t.split(":")[1], 10) || 0), 0); }
  const FNUM = [644, 682, 723, 766, 811, 859, 910, 965, 1022, 1083, 1147, 1215];
  const ECHO_DELAY = 10, KICK = [0x0FE, 0x150, 0x1C0, 0x260, 0x300];

  /* the song as frames of register writes: [{ym: [[port, reg, val]...], psg: [byte...]}], loop frame index */
  function renderSong(s, INST, err) {
    const w = `song ${s.id}`;
    if (!(s.tempo >= 1 && s.tempo <= 255)) { err(`${w}: tempo 1-255 frames per tick`); return null; }
    const tm = voiceTicks(s.melody), tb = voiceTicks(s.bass);
    if (s.loop && tm !== tb) { err(`${w}: a looping song needs both voices the same length (${tm} vs ${tb} ticks)`); return null; }
    const pat = String(s.drums || "");
    if (pat && !/^[kshKSH.]{1,32}$/.test(pat)) { err(`${w}: drums are a pattern of k (kick) s (snare) h (hat) and . (rest), up to 32 steps`); return null; }
    const lead = INST[s.lead], bass = INST[s.bass_inst];
    if (!lead || !bass) { err(`${w}: pick the lead and bass instruments`); return null; }
    const data = [s.melody, s.bass].map(v => compileVoice(v, s.loop, w, err));
    if (!data[0] || !data[1]) return null;
    const frames = [];
    let cur = { ym: [], psg: [] };
    const ym = (reg, val, port) => cur.ym.push([port || 0, reg & 255, val & 255]);
    const psg = v => cur.psg.push(v & 255);
    const patch = (ch, p, soft, pan, fms) => {
      ym(0x28, ch);
      const SLOT = [0, 4, 8, 12];
      p.ops.forEach((o, i) => {
        const r = ch + SLOT[i];
        const tl = o.tl + ((i >= 2 || p.alg < 4) ? soft : 0);
        const regs = [o.dtmul, Math.min(127, tl), o.rsar, o.amd1r, o.d2r, o.d1lrr];
        [0x30, 0x40, 0x50, 0x60, 0x70, 0x80].forEach((reg, k) => ym(reg + r, regs[k]));
        ym(0x90 + r, 0);
      });
      ym(0xB0 + ch, (p.fb << 3) | p.alg);
      ym(0xB4 + ch, pan | fms);
    };
    const key = (ch, note) => {
      const m = note + 44, blk = Math.max(0, Math.min(7, Math.floor(m / 12) - 1)), f = FNUM[m % 12];
      ym(0x28, ch); ym(0xA4 + ch, (blk << 3) | (f >> 8)); ym(0xA0 + ch, f & 255); ym(0x28, 0xF0 | ch);
    };
    ym(0x22, 0x08 | 2); ym(0x27, 0); ym(0x2B, 0);
    const echo = s.echo !== false;
    patch(0, lead, 0, 0xC0, 1); patch(1, bass, 0, 0xC0, 0);
    if (echo) patch(2, lead, 14, 0x40, 1);
    let nAtt = 15, nStep = 0, k = -1;
    psg(0x9F); psg(0xBF); psg(0xDF); psg(0xFF);
    const hit = kind => {
      if (kind === "h") { psg(0xE4); nAtt = 6; nStep = 3; }
      else if (kind === "s") { psg(0xE5); nAtt = 2; nStep = 1; }
      else if (kind === "k") k = 0;
      if (kind === "h" || kind === "s") psg(0xF0 | nAtt);
    };
    const drumFrame = () => {
      if (nAtt < 15) { nAtt = Math.min(15, nAtt + nStep); psg(0xF0 | nAtt); }
      if (k >= 0) {
        if (k < KICK.length) { const p = KICK[k]; psg(0xC0 | (p & 15)); psg((p >> 4) & 0x3F); psg(0xD0 | Math.min(15, 1 + 2 * k)); k++; }
        else { psg(0xDF); k = -1; }
      }
    };
    const init = cur;
    cur = { ym: [], psg: [] };
    const voices = [0, 1].map(ch => ({ ch, d: data[ch], p: 0, wait: 1, done: false }));
    let echoNote = 0, echoWait = 0, tick = 1, tickNo = 0, wrapped = false, nfr = 0;
    for (;;) {
      if (echoWait) { echoWait--; if (!echoWait && echo) { if (echoNote) key(2, echoNote); else ym(0x28, 2); } }
      drumFrame();
      tick--;
      if (tick === 0) {
        tick = s.tempo;
        for (const vo of voices) {
          if (vo.done) continue;
          vo.wait--;
          if (vo.wait) continue;
          const b = vo.d[vo.p++];
          if (b === 0xFF) { wrapped = true; break; }
          if (b === 0xFE) { vo.done = true; ym(0x28, vo.ch); if (vo.ch === 0) { echoNote = 0; echoWait = ECHO_DELAY; } continue; }
          let note;
          if (b === 0x40) { ym(0x28, vo.ch); note = 0; } else { key(vo.ch, b); note = b; }
          if (vo.ch === 0) { echoNote = note; echoWait = ECHO_DELAY; }
          vo.wait = vo.d[vo.p++];
        }
        if (wrapped) break;
        if (pat) { const st = pat[tickNo % pat.length].toLowerCase(); if (st !== ".") hit(st); }
        tickNo++;
      }
      frames.push(cur); cur = { ym: [], psg: [] };
      nfr++;
      if (!s.loop && voices.every(v => v.done)) {
        for (let i = 0; i < 50; i++) {
          if (echoWait) { echoWait--; if (!echoWait && echo) ym(0x28, 2); }
          drumFrame();
          frames.push(cur); cur = { ym: [], psg: [] };
        }
        for (let ch = 0; ch < 3; ch++) ym(0x28, ch);
        psg(0x9F); psg(0xBF); psg(0xDF); psg(0xFF);
        frames.push(cur); cur = { ym: [], psg: [] };
        break;
      }
      if (nfr > 60 * 600) { err(`${w}: longer than 10 minutes`); return null; }
    }
    return { init, frames, loop: !!s.loop };
  }

  /* xgm2tool's conversion of one frame's YM writes: instrument loads, then
     frequencies with key off/on folded in, then the rest */
  function fmFrame(writes, st) {
    const out = [];
    // group per channel in order; a key write flushes what came before for that channel
    const chOf = (port, reg) => (reg >= 0x30 ? (reg & 3) + 3 * port : -1);
    const pend = new Map(), freq = new Map(), keys = [], misc = [];
    const flush = () => {
      for (const [ch, ws] of pend) {
        const port = ch >= 3 ? 1 : 0, c = ch % 3;
        if (ws.length >= 8 && ws.every(([r]) => (r >= 0x30 && r < 0xA0) || r === 0xB0 + c || r === 0xB4 + c)) {
          // a whole patch: load instrument (31 bytes)
          for (const [r, v] of ws) st.reg[port][r] = v;
          const d = [0x20 | (port << 2) | c];
          for (let r = 0; r < 7; r++) for (let s = 0; s < 4; s++) d.push(st.reg[port][0x30 + (r << 4) + (s << 2) + c] || 0);
          d.push(st.reg[port][0xB0 + c] || 0, st.reg[port][0xB4 + c] || 0);
          out.push(d);
        } else {
          for (let i = 0; i < ws.length; i += 8) {
            const part = ws.slice(i, i + 8);
            out.push([0xE0 | (port << 3) | (part.length - 1), ...part.flat()]);
            for (const [r, v] of part) st.reg[port][r] = v;
          }
        }
      }
      pend.clear();
      for (const [ch, f] of freq) {
        const port = ch >= 3 ? 1 : 0, c = ch % 3;
        out.push([0x30 | (port << 2) | c, ((f.v >> 8) & 0x3F) | (f.off ? 0x40 : 0) | (f.on ? 0x80 : 0), f.v & 255]);
      }
      freq.clear();
      for (const k of keys) out.push(k);
      keys.length = 0;
    };
    if (!st.hi) st.hi = [0, 0, 0, 0, 0, 0];
    for (const [port, reg, val] of writes) {
      if (port === 0 && reg === 0x28) {
        if ((val & 3) === 3) continue;                              // no such channel
        const ch = (val & 3) + ((val & 4) ? 3 : 0), on = (val & 0xF0) === 0xF0, off = (val & 0xF0) === 0;
        const f = freq.get(ch);
        if (f && on && !f.on) { f.on = true; continue; }          // freq set + key on after
        if (!freq.has(ch) && off && !pend.has(ch)) {               // key off before the next freq set?
          keys.push([0x40 | ((val & 4) ? 4 : 0) | (val & 3)]);
          continue;
        }
        if (on || off) keys.push([0x40 | (on ? 8 : 0) | ((val & 4) ? 4 : 0) | (val & 3)]);
        else keys.push([0xF8, val]);
        continue;
      }
      if (reg >= 0xA0 && reg < 0xA8 && (reg & 3) !== 3) {
        const ch = (reg & 3) + 3 * port;
        if (reg & 4) { st.hi[ch] = (val & 0x3F) << 8; continue; }
        const latch = st.hi[ch];
        // key off just before this frequency: fold it in
        let off = false;
        const last = keys[keys.length - 1];
        if (last && last.length === 1 && (last[0] & 0xF8) === 0x40 && ((last[0] & 3) + ((last[0] & 4) ? 3 : 0)) === ch) { keys.pop(); off = true; }
        freq.set(ch, { v: latch | val, off, on: false });
        continue;
      }
      if (port === 0 && reg < 0x30) {
        if (reg === 0x22) misc.push([0xF9, val]);
        else if (reg === 0x27) { if (st.r27 !== (val & 0x40)) misc.push([(val & 0x40) ? 0xFA : 0xFB]); st.r27 = val & 0x40; }
        else if (reg === 0x2B) { if (st.r2b !== (val & 0x80)) misc.push([(val & 0x80) ? 0xFC : 0xFD]); st.r2b = val & 0x80; }
        continue;
      }
      const ch = chOf(port, reg);
      if (ch < 0 || (reg & 3) === 3 && reg < 0xA8) continue;
      if (freq.has(ch) || keys.length) flush();
      if (!pend.has(ch)) pend.set(ch, []);
      pend.get(ch).push([reg, val]);
    }
    flush();
    return [...out, ...misc];
  }
  function psgFrame(writes, st) {
    /* the chip's latch and tones carry over between frames (a VGM may write
       a tone's two bytes in different frames) */
    st = st || {};
    if (!st.tone) { st.tone = [0, 0, 0]; st.latch = 0; }
    const out = [];
    writes.forEach((v, i) => {
      const next = writes[i + 1];
      if (v & 0x80) {
        const ch = (v >> 5) & 3, isVol = (v >> 4) & 1;
        st.latch = (v >> 4) & 7;
        if (isVol) { out.push([0x80 | (ch << 4) | (v & 15)]); return; }
        if (ch === 3) { out.push([0x10, v]); return; }               // noise control: direct write
        st.tone[ch] = (st.tone[ch] & 0x3F0) | (v & 15);
        if (next !== undefined && !(next & 0x80)) return;          // the high bits follow
        out.push([0x20 | (ch << 2) | (st.tone[ch] >> 8), st.tone[ch] & 255]);
      } else {
        const ch = st.latch >> 1;
        if (st.latch & 1) { out.push([0x80 | (ch << 4) | (v & 15)]); return; }
        if (ch === 3) { out.push([0x10, 0xE0 | (v & 7)]); return; }
        st.tone[ch] = (st.tone[ch] & 15) | ((v & 0x3F) << 4);
        out.push([0x20 | (ch << 2) | (st.tone[ch] >> 8), st.tone[ch] & 255]);
      }
    });
    return out;
  }
  function waits(n, fm) {
    const out = [];
    const SHORT = fm ? 15 : 14, LONG = fm ? 271 : 270;
    while (n > 0) {
      if (n > SHORT) { const k = Math.min(n, LONG); out.push(fm ? [0x0F, k - 16] : [0x0E, k - 15]); n -= k; }
      else { out.push([n - 1]); n = 0; }
    }
    return out;
  }
  function packXGC(data, frameOffsets, baseAlign) {
    // literal-only packing with xgm2tool's frame and 256-byte page rules (XGCPacker.pack)
    const FRAME_MIN = 32, FRAME_MAX = 256, LIT_MAX = 7;
    const out = [];
    if (!data.length) return out;
    const fo = frameOffsets.length ? frameOffsets : [data.length];
    const addBlock = lit => {
      let literal = lit;
      const start = out.length, size = literal.length + 1, end = start + size - 1;
      if (((start + baseAlign) & 0xFF00) !== ((end + baseAlign) & 0xFF00)) {
        const remain = 0x100 - ((start + baseAlign) & 0xFF);
        if (remain > 1) { const len = remain - 1; out.push((len << 5) | 1, ...literal.slice(0, len)); literal = literal.slice(len); }
        else out.push(1);
      }
      if (literal.length) out.push(literal.length << 5, ...literal);
    };
    const maxFrameOffsetFor = (startInd, curOffset) => {
      let ind = startInd;
      const maxOff = curOffset + FRAME_MAX;
      while (ind < fo.length && fo[ind] < maxOff) ind++;
      return fo[Math.max(--ind, startInd)];
    };
    let literal = [];
    let nextFrame = fo[0], maxNext = Math.max(maxFrameOffsetFor(0, 0), nextFrame), ind = 0, lastStart = 0, frameInd = 1;
    while (ind < data.length) {
      const frameSize = ind - lastStart;
      while (nextFrame < ind && frameInd < fo.length) nextFrame = fo[frameInd++];
      if (frameSize >= FRAME_MAX) throw new Error("XGC: frame too large");
      if (ind === nextFrame && (frameSize >= FRAME_MIN || ind === maxNext)) {
        if (literal.length) { addBlock(literal); literal = []; }
        out.push(0);
        lastStart = ind;
        maxNext = maxFrameOffsetFor(frameInd, ind);
        while (nextFrame <= ind && frameInd < fo.length) nextFrame = fo[frameInd++];
      }
      if (literal.length >= LIT_MAX) { addBlock(literal); literal = []; }
      literal.push(data[ind++]);
    }
    if (literal.length) addBlock(literal);
    out.push(0);
    return out;
  }
  /* a song as frames of register writes, whatever its kind: { init, frames, loop, loopFrame } */
  function songFrames(s, INST, err) {
    if (s.kind === "vgm") {
      const frames = unpackFrames(s.data || "");
      if (!frames.length) { err(`song ${s.id}: no music data`); return null; }
      const lf = s.loopFrame >= 0 && s.loopFrame < frames.length ? s.loopFrame : -1;
      return { init: { ym: [], psg: [] }, frames, loop: !!s.loop && lf >= 0, loopFrame: lf };
    }
    const R = renderSong(s, INST, err);
    if (R) R.loopFrame = 0;
    return R;
  }
  function songXGC(s, INST, err) {
    const R = songFrames(s, INST, err);
    if (!R) return new Uint8Array(0);
    const st = { reg: [[], []] }, pst = {};
    /* one stream per chip, a command list per frame.  A looping song jumps
       back to its loop frame: the stream is packed in two parts there, so
       the packed loop address starts a block (and the part before it ends
       with a frame's wait, as the driver needs) */
    const LF = R.loop ? R.loopFrame : -1;
    const build = (frames, fm) => {
      const parts = [{ out: [], offs: [] }, { out: [], offs: [] }];
      let P = parts[0];
      if (LF === 0) P = parts[1];
      for (let j = 0; j < frames.length; j++) {
        if (j === LF && LF > 0) P = parts[1];
        let size = 0;
        for (const c of frames[j]) {
          if (fm && size + c.length > 240) { P.out.push(0xF0); P.offs.push(P.out.length); size = 0; }   // frame splitter
          P.out.push(...c); size += c.length;
        }
        let n = 1;
        while (j + n < frames.length - 1 && frames[j + n].length === 0 && j + n !== LF) n++;
        for (const wc of waits(n, fm)) { P.out.push(...wc); P.offs.push(P.out.length); }
        j += n - 1;
      }
      const pre = packXGC(parts[0].out, parts[0].offs, 0);
      const loop = LF >= 0 ? pre.length : 0xFFFFFF;
      const tail = parts[1];
      const last = LF >= 0 ? tail : parts[0];
      last.out.push(fm ? 0xFF : 0x0F, loop & 255, (loop >> 8) & 255, (loop >> 16) & 255);
      last.offs.push(last.out.length);
      if (LF < 0) return packXGC(parts[0].out, parts[0].offs, 0);
      return pre.concat(packXGC(tail.out, tail.offs, pre.length));
    };
    /* PCM samples (VGM songs): the sample data block and its id table; the
       music plays them on PCM channel 0 (the effects use channels 1 and 2) */
    const smp = (s.kind === "vgm" && s.samples) || [];
    const sdat = [], sid = [];
    let slen = 0;
    for (const x of smp) { const d = b64.dec(x.d), n = Math.ceil(d.length / 256) * 256 || 256; sid.push(slen); sdat.push([d, slen]); slen += n; }
    const pcmCmds = f => (f.pcm || []).filter(id => id <= smp.length).map(id => id ? [0x10 | (smp[id - 1].half ? 4 : 0), id] : [0x10, 0]);
    const fmF = R.frames.map((f, i) => pcmCmds(f).concat(fmFrame(i ? f.ym : [...R.init.ym, ...f.ym], st)));
    const psF = R.frames.map((f, i) => psgFrame(i ? f.psg : [...R.init.psg, ...f.psg], pst));
    const pad = a => { const n = Math.ceil(a.length / 256) * 256 || 256; const o = new Uint8Array(n); o.set(a); return o; };
    const F = pad(build(fmF, true)), Q = pad(build(psF, false));
    const out = new Uint8Array(0x100 + slen + F.length + Q.length);
    out.fill(0xFF, 8, 0x100);
    out.set([0x10, 0x08, (slen >> 8) & 255, slen >> 16, (F.length >> 8) & 255, F.length >> 16, (Q.length >> 8) & 255, Q.length >> 16], 0);
    if (smp.length) {
      sid.push(slen);                                  // the dummy last entry gives the last length
      sid.forEach((a, i) => { out[8 + 2 * i] = (a >> 8) & 255; out[9 + 2 * i] = a >> 16; });
      for (const [d, a] of sdat) out.set(d, 0x100 + a);
    }
    out.set(F, 0x100 + slen); out.set(Q, 0x100 + slen + F.length);
    return out;
  }

  /* ---- VGM import: the YM2612 and SN76489 writes of a .vgm, in 60 Hz frames,
     and its DAC (PCM) samples, which the XGM2 driver mixes with the effects. */
  function parseVGM(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), le = o => v.getUint32(o, true);
    if (u8.length < 0x40 || String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== "Vgm ") throw new Error("not a VGM file");
    const ver = le(0x08);
    let p = ver >= 0x150 && le(0x34) ? 0x34 + le(0x34) : 0x40;
    const loopOfs = le(0x1C) ? 0x1C + le(0x1C) : 0, total = le(0x18);
    const ymClock = ver >= 0x110 ? le(0x2C) : le(0x10), snClock = le(0x0C);
    const info = { version: ver.toString(16), ym: !!(ymClock & 0x3FFFFFFF), psg: !!(snClock & 0x3FFFFFFF), dac: 0, other: 0, gd3: "", lost: 0 };
    const FR = 735, frames = [];
    let t = 0, loopSample = -1;
    const at = (tt = t) => { const f = Math.floor(tt / FR); while (frames.length <= f) frames.push({ ym: [], psg: [], pcm: [] }); return frames[f]; };
    /* PCM: YM2612 data blocks (type 0) make one bank.  A sample is a run of
       DAC writes (0x8n from the bank after a 0xE0 seek, or direct 0x2A
       writes) with gaps under 400 samples, or a DAC stream start (0x93/0x95) */
    const bank = [], blocks = [], events = [], streams = {};
    let ptr = 0, run = null;
    const endRun = () => {
      if (!run) return;
      const r = run; run = null;
      if (r.vals.length < 16 || r.tLast <= r.t0) return;
      const rate = Math.max(1000, Math.min(44100, (r.vals.length - 1) * 44100 / (r.tLast - r.t0)));
      /* a bank sample is known by its start address (as xgm2tool does): the
         longest play gives its length, a shorter one is stopped early */
      if (r.src === "b") events.push({ t: r.t0, key: "b" + r.addr, addr: r.addr, len: r.vals.length, rate, tEnd: r.tLast });
      else events.push({ t: r.t0, key: "d" + r.vals.join(","), rate, vals: r.vals });
    };
    const dacWrite = (v, src) => {
      if (run && (t - run.tLast > 400 || run.src !== src)) endRun();
      if (!run) run = { src, addr: ptr - (src === "b" ? 1 : 0), vals: [], t0: t, tLast: t };
      run.vals.push(v); run.tLast = t;
    };
    for (;;) {
      if (p === loopOfs) loopSample = t;
      if (p >= u8.length) break;
      const c = u8[p];
      if (c === 0x66) break;
      if (c === 0x52 && u8[p + 1] === 0x2A) { dacWrite(u8[p + 2], "d"); p += 3; continue; }
      if (c === 0x52 || c === 0x53) { at().ym.push([c - 0x52, u8[p + 1], u8[p + 2]]); p += 3; continue; }
      if (c === 0x50) { at().psg.push(u8[p + 1]); p += 2; continue; }
      if (c === 0x61) { t += u8[p + 1] | (u8[p + 2] << 8); p += 3; continue; }
      if (c === 0x62) { t += 735; p++; continue; }
      if (c === 0x63) { t += 882; p++; continue; }
      if ((c & 0xF0) === 0x70) { t += (c & 15) + 1; p++; continue; }
      if ((c & 0xF0) === 0x80) { ptr++; dacWrite(bank[ptr - 1] ?? 0x80, "b"); t += c & 15; p++; continue; }
      if (c === 0x67) {
        const type = u8[p + 2], len = le(p + 3) & 0x7FFFFFFF;
        if (type === 0) { blocks.push([bank.length, len]); for (let i = 0; i < len; i++) bank.push(u8[p + 7 + i]); }
        p += 7 + len; continue;
      }
      if (c === 0x68) { p += 12; continue; }
      if (c === 0xE0) {
        const a = le(p + 1);
        if (run && run.src === "b" && Math.abs(run.addr + run.vals.length - a) > 64) endRun();
        ptr = a; p += 5; continue;
      }
      if (c >= 0x90 && c <= 0x95) {
        const S = streams[u8[p + 1]] || (streams[u8[p + 1]] = { ym: false, step: 1, freq: 0 });
        if (c === 0x90) S.ym = u8[p + 2] === 0x02 && u8[p + 4] === 0x2A;
        else if (c === 0x91) S.step = u8[p + 3] || 1;
        else if (c === 0x92) S.freq = le(p + 2);
        else if (c === 0x94) { if (S.ym) { endRun(); events.push({ t, stop: true }); } }
        else if (S.ym) {
          let off, len;
          if (c === 0x93) {
            off = le(p + 2); const mode = u8[p + 6] & 15, l = le(p + 7);
            if (off === 0xFFFFFFFF) off = S.pos || 0;
            len = mode === 1 ? l : mode === 2 ? Math.round(l * S.freq / 1000) : bank.length - off;
          } else {
            const b = blocks[u8[p + 2] | (u8[p + 3] << 8)];
            if (b) [off, len] = b;
          }
          if (len > 0 && S.freq > 0) {
            const vals = [];
            for (let i = 0; i < len && off + i * S.step < bank.length; i++) vals.push(bank[off + i * S.step]);
            S.pos = off + len * S.step;
            endRun();
            if (vals.length >= 16) events.push({ t, key: `s${off}:${vals.length}:${S.step}`, rate: Math.min(44100, S.freq), vals });
          }
        } else info.other++;
        p += [5, 5, 6, 11, 2, 5][c - 0x90]; continue;
      }
      if (c === 0x4F) { p += 2; continue; }
      if (c >= 0x30 && c <= 0x3F) { p += 2; info.other++; continue; }
      if (c >= 0x40 && c <= 0x5F) { p += 3; info.other++; continue; }
      if (c >= 0xA0 && c <= 0xBF) { p += 3; info.other++; continue; }
      if (c >= 0xC0 && c <= 0xDF) { p += 4; info.other++; continue; }
      if (c >= 0xE1) { p += 5; info.other++; continue; }
      throw new Error(`unknown VGM command 0x${c.toString(16)} at 0x${p.toString(16)}`);
    }
    endRun();
    t = Math.max(t, total);
    at();
    while (frames.length < Math.ceil(t / FR)) frames.push({ ym: [], psg: [], pcm: [] });
    /* the samples, resampled for the XGM2 driver (13.3 kHz, or 6.65 kHz
       "half speed" for low-rate ones), 8-bit signed; at most 123 */
    const samples = [], ids = new Map(), longest = new Map();
    for (const e of events) if (e.addr !== undefined) {
      const L = longest.get(e.key);
      if (!L || e.len > L.len) longest.set(e.key, e);
    }
    for (const e of events) if (e.addr !== undefined) {
      const L = longest.get(e.key);
      e.rate = L.rate; e.vals = bank.slice(e.addr, e.addr + L.len);
      if (e.len + 64 < L.len) events.push({ t: e.tEnd, stop: true });
    }
    events.sort((a, b) => a.t - b.t || (a.stop ? -1 : 0) - (b.stop ? -1 : 0));
    for (const e of events) {
      const f = at(e.t);
      if (e.stop) { f.pcm.push(0); continue; }
      /* the same data at about the same rate (logs jitter by a few %) is one
         sample; played at a clearly different pitch, it is another */
      const vars = ids.get(e.key) || [], hit = vars.find(x => Math.abs(e.rate / x.rate - 1) < 0.06);
      let id = hit && hit.id;
      if (id === undefined) {
        if (samples.length >= 123) { info.lost++; continue; }
        const half = e.rate <= 8000, out = half ? 6650 : 13300;
        const n = Math.max(1, Math.round(e.vals.length * out / e.rate)), d = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          const x = i * e.rate / out, k = Math.floor(x), fr = x - k;
          const a = e.vals[Math.min(k, e.vals.length - 1)], b = e.vals[Math.min(k + 1, e.vals.length - 1)];
          d[i] = (Math.round(a + (b - a) * fr) - 128) & 255;
        }
        samples.push({ d: b64.enc(d), half });
        id = samples.length; vars.push({ rate: e.rate, id }); ids.set(e.key, vars);
      }
      f.pcm.push(id);
    }
    info.dac = samples.length;
    info.pcmBytes = samples.reduce((a, x) => a + Math.ceil(b64.dec(x.d).length / 256) * 256, 0);
    // GD3 tags: the title, if any
    const gd3 = le(0x14) ? 0x14 + le(0x14) : 0;
    if (gd3 && gd3 + 12 < u8.length && String.fromCharCode(u8[gd3], u8[gd3 + 1], u8[gd3 + 2], u8[gd3 + 3]) === "Gd3 ") {
      let q = gd3 + 12, s = "";
      while (q + 1 < u8.length) { const ch = u8[q] | (u8[q + 1] << 8); q += 2; if (!ch) break; s += String.fromCharCode(ch); }
      info.gd3 = s;
    }
    return { frames, samples, loopFrame: loopSample >= 0 ? Math.min(frames.length - 1, Math.round(loopSample / FR)) : -1, info, seconds: frames.length / 60 };
  }
  /* frames <-> a compact byte stream (52 r v / 53 r v / 50 v writes, 00 = end
     of frame, 01 n = n more empty frames), base64 in the project */
  function packFrames(frames) {
    const o = [];
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      for (const [p, r, v] of f.ym) o.push(0x52 + p, r, v);
      for (const b of f.psg) o.push(0x50, b);
      for (const id of f.pcm || []) o.push(0x54, id);
      o.push(0);
      let n = 0;
      const empty = g => !g.ym.length && !g.psg.length && !(g.pcm && g.pcm.length);
      while (n < 255 && i + 1 < frames.length && empty(frames[i + 1])) { n++; i++; }
      if (n) o.push(1, n);
    }
    return b64.enc(Uint8Array.from(o));
  }
  function unpackFrames(s) {
    const d = b64.dec(s), frames = [];
    const E = () => ({ ym: [], psg: [], pcm: [] });
    let cur = E();
    for (let p = 0; p < d.length;) {
      const c = d[p];
      if (c === 0x52 || c === 0x53) { cur.ym.push([c - 0x52, d[p + 1], d[p + 2]]); p += 3; }
      else if (c === 0x50) { cur.psg.push(d[p + 1]); p += 2; }
      else if (c === 0x54) { cur.pcm.push(d[p + 1]); p += 2; }
      else if (c === 0) { frames.push(cur); cur = E(); p++; }
      else if (c === 1) { for (let k = 0; k < d[p + 1]; k++) frames.push(E()); p += 2; }
      else break;
    }
    return frames;
  }

  const api = { compile, CompileError, parseNote, voiceTokens, compileVoice, voiceTicks, logoOverlay, unpix, planarTile, hudTiles,
    imageRuns, renderSong, songFrames, songXGC, parseVGM, packFrames, unpackFrames, soundPCM, b64, CO, OPS, SONG_ROLES, mdColor, themeBlob, scaleTables, minimapTiles, finishRom };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.DCC = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
