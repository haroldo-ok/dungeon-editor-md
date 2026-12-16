/* People (NPCs): sprite, name, size, talk script, a conversation simulator
   and an overview of the quest flags every script sets and tests. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const blankSprite = () => Array.from({ length: 64 }, () => ".".repeat(64));
  const sim = { npc: null, st: null, gen: null, step: null, box: "", log: [] };

  // ------------------------------------------------------------------ simulator
  function freshState() {
    const P = App.P, items = {};
    P.consumables.forEach(c => { items[c.id] = c.start; });
    return { flags: new Set(), items, keys: P.player.keys, gold: 0, gone: false };
  }
  function test(cond, st) {
    if (!cond) return false;
    if (cond[0] === "NOT") return !test(cond[1], st);
    if (cond[0] === "FLAG") return st.flags.has(cond[1]);
    if (cond[0] === "ITEM") return (st.items[cond[1]] || 0) >= cond[2];
    if (cond[0] === "KEYS") return st.keys >= cond[1];
    if (cond[0] === "GOLD") return st.gold >= cond[1];
    return false;
  }
  function* run(acts, st, log) {
    for (const a of acts || []) {
      const op = a[0];
      if (op === "SAY") yield { say: a[1] };
      else if (op === "MSG") { log("shows: " + a[1].replace(/\|/g, " ")); yield { msg: a[1] }; }
      else if (op === "ASK") { const yes = yield { ask: a[1] }; log(yes ? "you answer YES" : "you answer NO"); yield* run(yes ? a[2] : a[3], st, log); }
      else if (op === "IF") { const ok = test(a[1], st); yield* run(ok ? a[2] : a[3], st, log); }
      else if (op === "SET") { st.flags.add(a[1]); log("flag " + a[1] + " set"); }
      else if (op === "CLEAR") { st.flags.delete(a[1]); log("flag " + a[1] + " cleared"); }
      else if (op === "ITEM") { st.items[a[1]] = Math.min(99, (st.items[a[1]] || 0) + a[2]); log(`you get ${a[2]} ${a[1]}`); }
      else if (op === "TAKEITEM") { st.items[a[1]] = Math.max(0, (st.items[a[1]] || 0) - a[2]); log(`gives away ${a[2]} ${a[1]}`); }
      else if (op === "KEYS") { st.keys = Math.min(99, st.keys + a[1]); log(`you get ${a[1]} key(s)`); }
      else if (op === "GOLD") { st.gold += a[1]; log(`you get ${a[1]} gold`); }
      else if (op === "PAY") { st.gold = Math.max(0, st.gold - a[1]); log(`you pay ${a[1]} gold`); }
      else if (op === "HEAL") log("HP and MP restored");
      else if (op === "SHOP") log("the shop opens");
      else if (op === "TELE") log(`you are teleported to ${a[1]},${a[2]}`);
      else if (op === "STAIRS") log(`you go to ${a[1]} ${a[2]},${a[3]}`);
      else if (op === "OPEN") log(`the wall at ${a[1]},${a[2]} opens`);
      else if (op === "TAKE") { st.gone = true; log("they leave for good"); }
      else if (op === "SOUND") { const s = App.P.sounds.find(s => s.id === a[1]); if (s) Snd.playSfx(s); log("sound " + a[1]); }
      else if (op === "WIN") log("the quest is won: the ending plays");
    }
  }
  function advance(v) {
    const r = sim.gen.next(v);
    if (r.done) { sim.step = null; sim.gen = null; return; }
    sim.step = r.value;
    if (r.value.say || r.value.ask) sim.box = r.value.say || r.value.ask;
    else { sim.box = r.value.msg; advance(); }
  }
  function startTalk(npc) {
    if (sim.st.gone) { sim.log.push("— they are gone (TAKE); reset to meet them again"); return; }
    sim.log.push("— you talk to " + npc.name);
    sim.gen = run(npc.talk, sim.st, t => sim.log.push(t));
    sim.box = "";
    advance();
    if (!sim.step && !sim.box) sim.log.push("(nothing is said)");
  }
  /* the 2-line message box in the game's font */
  function drawBox(cv, text) { App.drawTiles(cv, App.textBoxMap(text || "", App.msgW() + 2, 2), App.hudTilesNow()); }
  function simCard(npc) {
    if (sim.npc !== npc.id || !sim.st) { sim.npc = npc.id; sim.st = freshState(); sim.gen = null; sim.step = null; sim.box = ""; sim.log = []; }
    const P = App.P, st = sim.st;
    const cv = h("canvas", { style: { width: "100%", maxWidth: "464px", height: "auto", imageRendering: "pixelated", borderRadius: "4px", display: "block" } });
    drawBox(cv, sim.box);
    const again = () => App.render();
    let btns;
    if (sim.step && sim.step.ask) btns = [h("button", { class: "primary", onclick: () => { advance(true); again(); } }, "YES"), h("button", { onclick: () => { advance(false); again(); } }, "NO")];
    else if (sim.step && sim.step.say) btns = [h("button", { class: "primary", onclick: () => { advance(); again(); } }, "1  NEXT")];
    else btns = [h("button", { class: "primary", onclick: () => { startTalk(npc); again(); } }, sim.log.length ? "Talk again" : "Talk to " + npc.name)];
    const flags = App.knownFlags();
    const stateEd = h("div", { class: "form", style: { gridTemplateColumns: "max-content 1fr" } },
      h("label", {}, "Quest flags"), flags.length ? h("div", { class: "row" }, flags.map(f => h("label", { class: "row tight", style: { color: "var(--text)" } },
        h("input", { type: "checkbox", checked: st.flags.has(f), onchange: e => { e.target.checked ? st.flags.add(f) : st.flags.delete(f); again(); } }), f))) : h("span", { class: "hint" }, "none yet"),
      h("label", {}, "Carrying"), h("div", { class: "row" }, P.consumables.map(c => h("span", { class: "row tight" }, c.id,
        h("input", { type: "number", min: 0, max: 99, value: st.items[c.id] || 0, onchange: e => { st.items[c.id] = Math.max(0, Math.min(99, +e.target.value || 0)); } })))),
      h("label", {}, "Keys · gold"), h("div", { class: "row tight" },
        h("input", { type: "number", min: 0, max: 99, value: st.keys, onchange: e => { st.keys = Math.max(0, +e.target.value || 0); } }),
        h("input", { type: "number", min: 0, max: 65535, value: st.gold, style: { width: "80px" }, onchange: e => { st.gold = Math.max(0, +e.target.value || 0); } })));
    return h("div", { class: "card" }, h("h3", {}, "Try the conversation"),
      h("div", { class: "hint", style: { marginBottom: "8px" } }, "Plays the script the way the game does. The state below carries over between talks, so you can see every branch; tick flags or change items to jump ahead."),
      cv, h("div", { class: "row", style: { margin: "8px 0" } }, btns, h("span", { class: "grow", style: { flex: 1 } }),
        h("button", { class: "small", onclick: () => { sim.st = freshState(); sim.gen = null; sim.step = null; sim.box = ""; sim.log = []; again(); } }, "Reset")),
      stateEd,
      sim.log.length ? h("div", { class: "fit", style: { display: "block", marginTop: "10px", maxHeight: "160px", overflow: "auto", whiteSpace: "pre-wrap" } }, sim.log.slice(-40).join("\n")) : null);
  }

  // ------------------------------------------------------------------ quest flags
  function flagsCard() {
    const P = App.P, rows = new Map();
    const note = (f, kind, where) => { if (!rows.has(f)) rows.set(f, { set: [], test: [] }); const r = rows.get(f)[kind]; if (!r.some(x => x.label === where.label)) r.push(where); };
    App.walkScripts((a, where) => {
      if (a[0] === "SET" || a[0] === "CLEAR") note(a[1], "set", where);
      if (a[0] === "IF") { let c = a[1]; while (c && c[0] === "NOT") c = c[1]; if (c && c[0] === "FLAG") note(c[1], "test", where); }
    });
    const link = w => h("a", { href: "#", onclick: e => {
      e.preventDefault();
      if (w.npc) { App.sel.npc = P.npcs.findIndex(n => n.id === w.npc); App.tab = "npcs"; }
      else { App.sel.level = P.levels.findIndex(l => l.id === w.level); App.sel.cell = w.at.slice(); App.tab = "levels"; }
      App.render();
    } }, w.label);
    const rename = (from, to) => App.commit(P => App.walkScripts(a => {
      if ((a[0] === "SET" || a[0] === "CLEAR") && a[1] === from) a[1] = to;
      if (a[0] === "IF") { let c = a[1]; while (c && c[0] === "NOT") c = c[1]; if (c && c[0] === "FLAG" && c[1] === from) c[1] = to; }
    }, P));
    return h("div", { class: "card" }, h("h3", {}, `Quest flags (${rows.size}/${LAY.limits.flags})`),
      h("div", { class: "hint", style: { marginBottom: "6px" } }, "Flags are saved with the game. Any script (an NPC's or an event's) can set, clear or test them; rename one here and every script follows."),
      rows.size ? h("table", { class: "grid" }, h("tr", {}, h("th", {}, "flag"), h("th", {}, "set / cleared by"), h("th", {}, "tested by")),
        [...rows].map(([f, r]) => h("tr", {},
          h("td", {}, h("input", { type: "text", value: f, style: { width: "150px" }, onchange: e => { const v = App.up(e.target.value).replace(/[^A-Z0-9_]/g, "_"); if (v && v !== f) rename(f, v); } })),
          h("td", {}, r.set.length ? r.set.map((w, i) => [i ? ", " : "", link(w)]) : h("span", { class: "pill warn" }, "never set")),
          h("td", {}, r.test.length ? r.test.map((w, i) => [i ? ", " : "", link(w)]) : h("span", { class: "hint" }, "—"))))) : h("div", { class: "hint" }, "No flags yet: add a SET action to a script."));
  }

  // ------------------------------------------------------------------ the tab
  App.tabs.npcs = function () {
    const P = App.P;
    P.npcs = P.npcs || [];
    const ni = Math.min(App.sel.npc || 0, P.npcs.length - 1), N = P.npcs[ni];
    App.sel.npc = Math.max(0, ni);
    const allIds = () => [...P.monsters, ...P.props, ...P.npcs, ...P.decor].map(x => x.id);
    const placed = id => { const out = []; P.levels.forEach((L, li) => (L.objects || []).forEach(o => { if (o[0] === id) out.push([L.id, li, o[1], o[2]]); })); return out; };
    const list = App.list(P.npcs, ni, i => { App.sel.npc = i; App.render(); }, [
      h("button", { class: "small", onclick: () => App.commit(P => {
        P.npcs.push({ id: App.uniqueId("STRANGER", allIds()), name: "STRANGER", sprite: P.npcs[0] ? App.deep(P.npcs[0].sprite) : blankSprite(), size: "standing",
          talk: [["IF", ["NOT", ["FLAG", "MET_STRANGER"]], [["SAY", "STRANGER: WELL MET,|TRAVELLER."], ["SET", "MET_STRANGER"]], [["SAY", "STRANGER: SAFE TRAVELS."]]]] });
        App.sel.npc = P.npcs.length - 1;
      }) }, "+ New"),
      h("button", { class: "small", disabled: !N || null, onclick: () => App.commit(P => { const c = App.deep(P.npcs[ni]); c.id = App.uniqueId(c.id, allIds()); P.npcs.splice(ni + 1, 0, c); App.sel.npc = ni + 1; }) }, "Duplicate"),
      h("button", { class: "small danger", disabled: !N || null, onclick: () => {
        const u = App.usage("kind", N.id); if (u.length) return toast(`${N.id} stands in ${u.join(", ")} — remove them there first`, "bad");
        App.ask(`Delete ${N.name}?`).then(ok => ok && App.commit(P => { P.npcs.splice(ni, 1); App.sel.npc = Math.max(0, ni - 1); }));
      } }, "Delete")],
      n => { const k = h("canvas", { width: 32, height: 32, style: { width: "28px", height: "28px" } }); k.getContext("2d").drawImage(App.texCanvas(n.sprite), 0, 0, 32, 32);
        const pl = placed(n.id); return [k, h("div", { class: "nm" }, n.name, h("div", { class: "sub" }, pl.length ? pl.map(p => p[0]).join(", ") : "not placed"))]; });
    if (!N) return h("div", {}, h("h2", {}, "People"), h("div", { class: "split" }, list, h("div", {}, h("div", { class: "card hint" }, "No NPCs yet. Add one, then place it in a level with the ☺ tool."), flagsCard())));
    const up = fn => (P, v) => fn(P.npcs[ni], v);
    const ed = Pix.editor({ LAY, rows: N.sprite, transparent: true, scale: 7, preview: "sprite", name: N.id, onCommit: rows => App.commit(P => { P.npcs[ni].sprite = rows; }) });
    const pl = placed(N.id);
    return h("div", {},
      h("h2", {}, "People"),
      h("div", { class: "split" },
        h("div", {}, list, h("div", { class: "hint", style: { marginTop: "6px" } }, "People stand in the way and talk when you walk into them or press B facing them. Each one placed counts as an object (48 per level).")),
        h("div", {},
          h("div", { class: "split", style: { gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" } },
            h("div", { class: "card" }, h("h3", {}, "Who"),
              h("div", { class: "form" },
                ...App.field("Id", h("input", { type: "text", value: N.id, onchange: e => {
                  const v = App.uniqueId(e.target.value, allIds().filter(x => x !== N.id));
                  App.commit(P => { App.renameRefs(P, "kind", N.id, v); P.npcs[ni].id = v; });
                } }), "used in the editor only"),
                ...App.field("Name", App.text(N.name, up((n, v) => { n.name = v; }), { max: 14 })),
                ...App.field("Size", App.sel_(N.size, P.sizes.map(s => s.id), up((n, v) => { n.size = v; })))),
              h("h3", {}, "Where they stand"),
              pl.length ? h("div", { class: "row" }, pl.map(([id, li, x, y]) => h("button", { class: "small", onclick: () => { App.sel.level = li; App.sel.cell = [x, y]; App.tab = "levels"; App.render(); } }, `${id} ${x},${y} →`)))
                : h("div", { class: "hint" }, "Not placed yet: in Levels, pick the ☺ tool and choose " + N.name + "."),
              h("div", { class: "hint", style: { marginTop: "6px" } }, "OPEN and TELE in the script act on the level they stand on.")),
            simCard(N)),
          h("div", { class: "card" }, h("h3", {}, "What they say and do"),
            h("div", { class: "hint", style: { marginBottom: "8px" } }, "SAY shows a page and waits for B; ASK offers YES / NO; IF branches on quest flags, items, keys or gold. Lines wrap to 2 rows of " + App.msgW() + "; use | to break a line."),
            App.scriptEditor({ get: P => P.npcs[ni].talk, ctx: { cell: pl[0] ? [pl[0][2], pl[0][3]] : [1, 1] } })),
          h("div", { class: "card" }, h("h3", {}, "Sprite"), ed),
          flagsCard())));
  };
})();
