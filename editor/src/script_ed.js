/* The script editor shared by level events and NPC talk: a list of actions,
   where IF and ASK hold nested lists (then / else, yes / no).  `get(P)`
   returns the list being edited inside the project, so every change is a
   normal undoable commit. */
(function () {
  "use strict";
  const App = window.App;
  const FACE = ["N", "E", "S", "W"];
  const DOC = {
    SAY: "a page of dialogue (waits for B)", ASK: "a YES / NO question, with actions for each answer",
    IF: "check a quest flag, an item, keys or gold", SET: "set a quest flag", CLEAR: "clear a quest flag",
    MSG: "show a message (no wait)", ITEM: "give items", TAKEITEM: "take items", KEYS: "give keys", GOLD: "give gold", PAY: "take gold",
    HEAL: "restore HP and MP", SHOP: "trade with this level's shop", TELE: "teleport on this level", STAIRS: "go to another level",
    TAKE: "remove the object here (an NPC leaves for good)", OPEN: "open a wall on this level", SOUND: "play a sound", WIN: "the quest is won: the ending follows"
  };
  const ICON = { SAY: "💬", ASK: "?", IF: "⑂", SET: "⚑", CLEAR: "⚐", MSG: "✉", ITEM: "$", TAKEITEM: "−", KEYS: "⚷", GOLD: "$", PAY: "−$", HEAL: "+", SHOP: "⚖",
    TELE: "✦", STAIRS: "⇅", TAKE: "✋", OPEN: "⚙", SOUND: "♪", WIN: "★" };
  const GROUPS = [["Dialogue", ["SAY", "ASK", "IF", "SET", "CLEAR"]], ["Give / take", ["ITEM", "TAKEITEM", "KEYS", "GOLD", "PAY", "HEAL", "SHOP"]],
    ["World", ["MSG", "TELE", "STAIRS", "TAKE", "OPEN", "SOUND", "WIN"]]];
  App.ACT_DOC = DOC;

  function defaultAction(op, ctx) {
    const P = App.P, [x, y] = ctx.cell || [1, 1], c0 = P.consumables[0].id;
    return { SAY: ["SAY", "HELLO, TRAVELLER."], ASK: ["ASK", "WILL YOU HELP ME?", [["SAY", "THANK YOU!"]], [["SAY", "PITY."]]],
      IF: ["IF", ["FLAG", App.knownFlags()[0] || "MET"], [["SAY", "GOOD TO SEE YOU AGAIN."]], []],
      SET: ["SET", App.knownFlags()[0] || "MET"], CLEAR: ["CLEAR", App.knownFlags()[0] || "MET"],
      MSG: ["MSG", "HELLO"], ITEM: ["ITEM", c0, 1], TAKEITEM: ["TAKEITEM", c0, 1], KEYS: ["KEYS", 1], GOLD: ["GOLD", 10], PAY: ["PAY", 10],
      HEAL: ["HEAL"], SHOP: ["SHOP"], TELE: ["TELE", x, y, 0], STAIRS: ["STAIRS", P.levels[0].id, 1, 1, 2], TAKE: ["TAKE"], OPEN: ["OPEN", x, y],
      SOUND: ["SOUND", "PICKUP"], WIN: ["WIN"] }[op];
  }

  /* every quest flag name used anywhere, in first-use order */
  App.knownFlags = function () {
    const out = [];
    App.walkScripts((a) => {
      if ((a[0] === "SET" || a[0] === "CLEAR") && !out.includes(a[1])) out.push(a[1]);
      if (a[0] === "IF") { let c = a[1]; while (c && c[0] === "NOT") c = c[1]; if (c && c[0] === "FLAG" && !out.includes(c[1])) out.push(c[1]); }
    });
    return out;
  };
  /* visit every action of every script: fn(action, where) */
  App.walkScripts = function (fn, P) {
    P = P || App.P;
    const walk = (list, where) => (list || []).forEach(a => {
      if (!Array.isArray(a)) return;
      fn(a, where);
      if (a[0] === "IF") { walk(a[2], where); walk(a[3], where); }
      if (a[0] === "ASK") { walk(a[2], where); walk(a[3], where); }
    });
    for (const n of P.npcs || []) walk(n.talk, { npc: n.id, label: "NPC " + n.id });
    for (const L of P.levels) for (const e of L.events) walk(e.do, { level: L.id, at: e.at, label: `${L.id} event ${e.at[0]},${e.at[1]}` });
  };

  function flagInput(val, set) {
    const id = "flags-dl";
    let dl = document.getElementById(id);
    if (!dl) { dl = h("datalist", { id }); document.body.append(dl); }
    dl.textContent = ""; App.knownFlags().forEach(f => dl.append(h("option", { value: f })));
    return h("input", { type: "text", list: id, value: val || "", style: { width: "150px" }, title: "a quest flag: any UPPERCASE word; saved with the game",
      onchange: e => { const v = App.up(e.target.value).replace(/[^A-Z0-9_]/g, "_").replace(/^[^A-Z]+/, ""); if (v) set(v); } });
  }

  function condEditor(cond, setCond) {
    let not = false, c = cond || ["FLAG", "MET"];
    while (c[0] === "NOT") { not = !not; c = c[1]; }
    const P = App.P;
    const out = (nc, n2) => setCond((n2 === undefined ? not : n2) ? ["NOT", nc] : nc);
    const typeSel = h("select", { onchange: e => {
      const t = e.target.value;
      out(t === "FLAG" ? ["FLAG", App.knownFlags()[0] || "MET"] : t === "ITEM" ? ["ITEM", P.consumables[0].id, 1] : t === "KEYS" ? ["KEYS", 1] : ["GOLD", 10]);
    } }, [["FLAG", "flag is set"], ["ITEM", "has at least … of item"], ["KEYS", "has at least … keys"], ["GOLD", "has at least … gold"]].map(([v, t]) => h("option", { value: v, selected: v === c[0] || null }, t)));
    let params;
    if (c[0] === "FLAG") params = flagInput(c[1], v => out(["FLAG", v]));
    else if (c[0] === "ITEM") params = [h("input", { type: "number", min: 0, max: 99, value: c[2], style: { width: "52px" }, onchange: e => out(["ITEM", c[1], Math.max(0, Math.min(99, parseInt(e.target.value, 10) || 0))]) }),
      h("select", { onchange: e => out(["ITEM", e.target.value, c[2]]) }, P.consumables.map(k => h("option", { value: k.id, selected: k.id === c[1] || null }, k.id)))];
    else params = h("input", { type: "number", min: 0, max: c[0] === "GOLD" ? 65535 : 99, value: c[1], style: { width: "70px" }, onchange: e => out([c[0], Math.max(0, parseInt(e.target.value, 10) || 0)]) });
    return h("div", { class: "row tight" },
      h("select", { title: "IF or IF NOT", onchange: e => out(c, e.target.value === "1") }, h("option", { value: "0", selected: !not || null }, "if"), h("option", { value: "1", selected: not || null }, "if NOT")),
      typeSel, params);
  }

  /* opts: { get(P) -> list, ctx: { cell, level index for pick, npc }, depth } */
  App.scriptEditor = function (opts) {
    const P = App.P, list = opts.get(P) || [], ctx = opts.ctx || {}, depth = opts.depth || 0;
    const upd = fn => App.commit(P => fn(opts.get(P)));
    const wrap = h("div", { class: "script" + (depth ? " nested" : "") });
    list.forEach((a, ai) => wrap.append(row(a, ai)));
    const add = h("select", { class: "addact", onchange: e => { const op = e.target.value; if (op) upd(L => { L.push(defaultAction(op, ctx)); }); } },
      h("option", { value: "" }, depth ? "+ add…" : "+ add an action…"),
      GROUPS.map(([g, ops]) => h("optgroup", { label: g }, ops.map(op => h("option", { value: op }, `${op} — ${DOC[op]}`)))));
    wrap.append(h("div", { class: "row tight addrow" }, add));
    return wrap;

    function row(a, ai) {
      const op = a[0];
      const set = (i, v) => upd(L => { L[ai][i] = v; });
      const numIn = (i, min, max, w) => h("input", { type: "number", value: a[i], min, max, style: { width: w || "56px" }, onchange: e => set(i, Math.max(min, Math.min(max, parseInt(e.target.value, 10) || min))) });
      const faceSel = i => h("select", { onchange: e => set(i, Number(e.target.value)) }, FACE.map((f, k) => h("option", { value: k, selected: a[i] === k || null }, "facing " + f)));
      const pickBtn = (ix, targetLevel) => ctx.pick ? h("button", { class: "small", title: "Click a cell on the map", onclick: () => ctx.pick({ get: opts.get, ai, ix, targetLevel }) }, "⌖ pick") : null;
      const textIn = i => {
        const fit = h("div", { class: "fit" });
        const inp = h("input", { type: "text", value: a[i], style: { width: "100%" }, oninput: e => App.fitPreview(fit, App.up(e.target.value)), onchange: e => set(i, App.up(e.target.value)) });
        App.fitPreview(fit, a[i] || "");
        return h("div", { style: { flex: "1 1 260px", minWidth: "200px" } }, inp, fit);
      };
      const itemSel = i => h("select", { onchange: e => set(i, e.target.value) }, P.consumables.map(c => h("option", { value: c.id, selected: c.id === a[i] || null }, c.id)));
      let ctl, kids = null;
      if (op === "MSG" || op === "SAY") ctl = textIn(1);
      else if (op === "ITEM" || op === "TAKEITEM") ctl = [itemSel(1), "×", numIn(2, 1, 99)];
      else if (op === "KEYS") ctl = ["×", numIn(1, 1, 99)];
      else if (op === "GOLD" || op === "PAY") ctl = [numIn(1, 1, 65535, "80px"), "gold"];
      else if (op === "TELE") ctl = ["to", numIn(1, 1, 30), ",", numIn(2, 1, 30), faceSel(3), pickBtn(1)];
      else if (op === "OPEN") ctl = ["wall at", numIn(1, 0, 31), ",", numIn(2, 0, 31), pickBtn(1)];
      else if (op === "STAIRS") {
        const ti = P.levels.findIndex(l => l.id === a[1]);
        ctl = [h("select", { onchange: e => set(1, e.target.value) }, P.levels.map(l => h("option", { value: l.id, selected: l.id === a[1] || null }, l.id))),
          "at", numIn(2, 1, 30), ",", numIn(3, 1, 30), faceSel(4), ti >= 0 ? pickBtn(2, ti) : null];
      } else if (op === "SOUND") ctl = [h("select", { onchange: e => set(1, e.target.value) }, P.sounds.map(s => h("option", { value: s.id, selected: s.id === a[1] || null }, s.id))),
        h("button", { class: "small", onclick: () => { const s = P.sounds.find(s => s.id === a[1]); if (s) Snd.playSfx(s); } }, "▶")];
      else if (op === "SET" || op === "CLEAR") ctl = flagInput(a[1], v => set(1, v));
      else if (op === "IF") {
        ctl = condEditor(a[1], c => set(1, c));
        kids = [branchBox("then", 2, ai), branchBox("else", 3, ai)];
      } else if (op === "ASK") {
        ctl = textIn(1);
        kids = [branchBox("if YES", 2, ai), branchBox("if NO", 3, ai)];
      } else ctl = h("span", { class: "hint" }, DOC[op] || "unknown action");
      return h("div", { class: "action" + (kids ? " block" : "") },
        h("div", { class: "op", title: DOC[op] }, ICON[op] || "·"),
        h("div", {}, h("div", { class: "ctl" }, h("b", { class: "opname" }, op), ctl), kids),
        h("div", { class: "row tight" },
          h("button", { class: "small", title: "Move up", disabled: ai === 0 || null, onclick: () => upd(L => { const t = L[ai - 1]; L[ai - 1] = L[ai]; L[ai] = t; }) }, "↑"),
          h("button", { class: "small", title: "Duplicate", onclick: () => upd(L => { L.splice(ai + 1, 0, App.deep(L[ai])); }) }, "⧉"),
          h("button", { class: "small danger", title: "Delete", onclick: () => upd(L => { L.splice(ai, 1); }) }, "✕")));
    }
    function branchBox(label, idx, ai) {
      return h("div", { class: "branch" }, h("div", { class: "blabel" }, label),
        App.scriptEditor({ get: P => { const it = opts.get(P)[ai]; if (!it[idx]) it[idx] = []; return it[idx]; }, ctx, depth: depth + 1 }));
    }
  };
})();
