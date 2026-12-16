/* Monsters, props and scenery: stats, texts, size class and 64x64 sprites. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const SIZE_DOC = { standing: "standing (man-sized)", small: "small (on the floor)", flying: "flying (at eye level)", low: "low (wide, on the floor)", huge: "huge (fills the corridor)" };
  const emptySprite = () => Array.from({ length: 64 }, () => ".".repeat(64));

  function spriteThumb(rows, size) {
    const k = h("canvas", { width: 32, height: 32, style: { width: (size || 28) + "px", height: (size || 28) + "px" } });
    k.getContext("2d").drawImage(App.texCanvas(rows), 0, 0, 32, 32);
    return k;
  }
  function listActs(arrName, idx, selKey, make, maxN) {
    const P = App.P, arr = P[arrName], it = arr[idx];
    const allIds = () => [...P.monsters, ...P.props, ...(P.npcs || []), ...P.decor].map(x => x.id);
    return [
      h("button", { class: "small", disabled: (maxN && arr.length >= maxN) || null, onclick: () => App.commit(P => { const n = make(P); n.id = App.uniqueId(n.id, allIds()); P[arrName].push(n); App.sel[selKey] = P[arrName].length - 1; }) }, "+ New"),
      h("button", { class: "small", disabled: !it || (maxN && arr.length >= maxN) || null, onclick: () => App.commit(P => { const c = App.deep(P[arrName][idx]); c.id = App.uniqueId(c.id, allIds()); P[arrName].splice(idx + 1, 0, c); App.sel[selKey] = idx + 1; }) }, "Duplicate"),
      h("button", { class: "small danger", disabled: !it || null, onclick: () => {
        const u = App.usage("kind", it.id); if (u.length) return toast(`${it.id} is placed in ${u.join(", ")} — remove it there first`, "bad");
        App.ask(`Delete ${it.id}?`).then(ok => ok && App.commit(P => { P[arrName].splice(idx, 1); App.sel[selKey] = Math.max(0, idx - 1); }));
      } }, "Delete")];
  }
  function idField(arrName, idx) {
    const P = App.P, it = P[arrName][idx];
    return App.field("Id", h("input", { type: "text", value: it.id, onchange: e => {
      const others = [...P.monsters, ...P.props, ...(P.npcs || []), ...P.decor].filter(x => x !== it).map(x => x.id);
      const v = App.uniqueId(e.target.value, others);
      App.commit(P => { App.renameRefs(P, "kind", it.id, v); P[arrName][idx].id = v; });
    } }), "used in the editor only");
  }
  const sizeSel = (val, set) => App.sel_(val, App.P.sizes.map(s => s.id).map(s => [s, SIZE_DOC[s] || s]), set);

  App.tabs.monsters = function () {
    const P = App.P, mi = Math.min(App.sel.monster, P.monsters.length - 1), M = P.monsters[mi];
    App.sel.monster = Math.max(0, mi);
    const list = App.list(P.monsters, mi, i => { App.sel.monster = i; App.render(); },
      listActs("monsters", mi, "monster", P => ({ id: "MONSTER", name: "MONSTER", plural: "MONSTERS", group: "A PACK OF", sprite: [emptySprite(), emptySprite()], size: "standing", hp: 10, atk: 5, df: 1, xp: 5, gold: 3, run: 50, fire_weak: false, boss: false, attack: "A MONSTER ATTACKS!", death: " FALLS!", spell: null }), LAY.limits.monsters),
      m => [spriteThumb(m.sprite[0]), h("div", { class: "nm" }, m.name, h("div", { class: "sub" }, `HP ${m.hp} · ATK ${m.atk}${m.boss ? " · boss" : ""}`))]);
    if (!M) return h("div", {}, h("h2", {}, "Monsters"), list);
    const up = fn => (P, v) => fn(P.monsters[mi], v);
    const fr = App.sel.mframe || 0;
    const ed = Pix.editor({ LAY, rows: M.sprite[fr], transparent: true, scale: 7, preview: "sprite", name: M.id + (fr ? "_attack" : "_idle"),
      onCommit: rows => App.commit(P => { P.monsters[mi].sprite[fr] = rows; }) });
    const fl = h("canvas", { width: 64, height: 64, style: { width: "64px", height: "64px", imageRendering: "pixelated", background: "#4a5466", borderRadius: "4px" } });
    Pix.paint(fl.getContext("2d"), LAY, M.sprite[0], 1, 0, 0, { flash: true });
    const sp = M.spell;
    const battle = [`${M.group} 3 ${M.plural}!`, `A ${M.name} APPEARS!`, `THE ${M.name} HITS YOU|FOR 12 DAMAGE`, `YOU HIT THE ${M.name} FOR 15!`, `THE ${M.name}${M.death}`, ...(sp ? [`THE ${M.name} ${sp.text} 12 DAMAGE!`] : [])];
    return h("div", {},
      h("h2", {}, "Monsters"),
      h("div", { class: "split" },
        h("div", {}, list, h("div", { class: "hint", style: { marginTop: "6px" } }, `${P.monsters.length}/${LAY.limits.monsters} · place them with the ☺ tool in Levels`)),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, "Sprite"),
            h("div", { class: "row", style: { marginBottom: "8px" } },
              ["Idle", "Attack"].map((t, i) => h("button", { class: "small" + (fr === i ? " primary" : ""), onclick: () => { App.sel.mframe = i; App.render(); } }, t)),
              h("button", { class: "small", title: "Copy the idle frame into the attack frame", onclick: () => App.commit(P => { P.monsters[mi].sprite[1] = App.deep(P.monsters[mi].sprite[0]); }) }, "Idle → Attack"),
              h("span", { class: "hint" }, "hit flash (made for you):"), fl),
            ed),
          h("div", { class: "card" }, h("h3", {}, "Stats"),
            h("div", { class: "form cols2" },
              ...idField("monsters", mi), ...App.field("Size", sizeSel(M.size, up((m, v) => { m.size = v; }))),
              ...App.field("HP", App.num(M.hp, up((m, v) => { m.hp = v; }), 1, 255)), ...App.field("Attack", App.num(M.atk, up((m, v) => { m.atk = v; }), 0, 255)),
              ...App.field("Defence", App.num(M.df, up((m, v) => { m.df = v; }), 0, 255)), ...App.field("XP each", App.num(M.xp, up((m, v) => { m.xp = v; }), 0, 255)),
              ...App.field("Gold each", App.num(M.gold, up((m, v) => { m.gold = v; }), 0, 255)), ...App.field("Flee chance %", App.num(M.run, up((m, v) => { m.run = v; }), 0, 100), "0 = can't run"),
              h("label", {}, "Traits"), h("div", { class: "row" }, App.check(M.fire_weak, up((m, v) => { m.fire_weak = v; }), "weak to fire"),
                App.check(M.boss, up((m, v) => { m.boss = v; }), "boss (waits, boss music, no escape)")))),
          h("div", { class: "card" }, h("h3", {}, "Names and texts"),
            h("div", { class: "form" },
              ...App.field("Name", App.text(M.name, up((m, v) => { m.name = v; }), { max: 14 })),
              ...App.field("Plural", App.text(M.plural, up((m, v) => { m.plural = v; }))),
              ...App.field("Group", App.text(M.group, up((m, v) => { m.group = v; })), "“A PACK OF” 3 SKELETONS!"),
              ...App.field("Attack text", App.text(M.attack, up((m, v) => { m.attack = v; }), { fit: true }), "when it reaches you"),
              ...App.field("Death text", App.text(M.death, up((m, v) => { m.death = v; }), { raw: false }), "after “THE NAME”, e.g. “ CRUMBLES!”")),
            h("div", { class: "fit", style: { marginTop: "8px" } }, battle.map(t => App.wrap(t).join("\n")).join("\n\n"))),
          h("div", { class: "card" }, h("h3", {}, "Special attack"),
            App.check(!!sp, up((m, v) => { m.spell = v ? { every: 3, dmg: 8, rnd: 4, armor: "half", text: "BREATHES FIRE|FOR" } : null; }), "uses a special attack"),
            sp ? h("div", { class: "form cols2", style: { marginTop: "8px" } },
              ...App.field("Every N rounds", App.num(sp.every, up((m, v) => { m.spell.every = v; }), 1, 255)),
              ...App.field("Armour", App.sel_(sp.armor, [["full", "blocks fully"], ["half", "blocks half"], ["none", "ignored"]], up((m, v) => { m.spell.armor = v; }))),
              ...App.field("Damage", App.num(sp.dmg, up((m, v) => { m.spell.dmg = v; }), 0, 255)),
              ...App.field("+ random up to", App.num(sp.rnd, up((m, v) => { m.spell.rnd = v; }), 1, 255)),
              ...App.field("Text", App.text(sp.text, up((m, v) => { m.spell.text = v; })), "THE NAME … 12 DAMAGE!")) : null))));
  };

  function propLike(arrName, selKey, title, isDecor) {
    const P = App.P, arr = P[arrName], pi = Math.min(App.sel[selKey], arr.length - 1), O = arr[pi];
    App.sel[selKey] = Math.max(0, pi);
    const list = App.list(arr, pi, i => { App.sel[selKey] = i; App.render(); },
      listActs(arrName, pi, selKey, () => (isDecor ? { id: "THING", sprite: emptySprite(), size: "standing", blocks: true, bump: null } : { id: "THING", sprite: emptySprite(), size: "small", blocks: false, shop: false, bump: null })),
      o => [spriteThumb(o.sprite), h("div", { class: "nm" }, o.id, h("div", { class: "sub" }, [o.blocks ? "solid" : "walk-through", o.shop ? "shop" : ""].filter(Boolean).join(" · ")))]);
    if (!O) return h("div", {}, h("h2", {}, title), list);
    const up = fn => (P, v) => fn(P[arrName][pi], v);
    const ed = Pix.editor({ LAY, rows: O.sprite, transparent: true, scale: 7, preview: "sprite", name: O.id, onCommit: rows => App.commit(P => { P[arrName][pi].sprite = rows; }) });
    return h("div", {},
      h("h2", {}, title),
      h("div", { class: "split" },
        h("div", {}, list, h("div", { class: "hint", style: { marginTop: "6px" } }, isDecor
          ? "Scenery is fixed in ROM and costs no RAM: trees, columns, statues… Place it with the ♣ tool."
          : "Props are objects events can TAKE: keys, chests, the merchant, a crown… Place them with the ☺ tool.")),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, "Sprite"), ed),
          h("div", { class: "card" }, h("h3", {}, "Properties"),
            h("div", { class: "form" },
              ...idField(arrName, pi),
              ...App.field("Size", sizeSel(O.size, up((o, v) => { o.size = v; }))),
              h("label", {}, "Behaviour"), h("div", { class: "row" }, App.check(O.blocks, up((o, v) => { o.blocks = v; }), "solid (blocks you and monsters)"),
                !isDecor ? App.check(O.shop, up((o, v) => { o.shop = v; if (v) o.blocks = true; }), "merchant (press B to trade)") : null),
              ...App.field("Bump message", h("div", {}, App.check(!!O.bump, up((o, v) => { o.bump = v ? "A STRANGE THING" : null; }), "show a message when you walk into it"),
                O.bump ? App.text(O.bump, up((o, v) => { o.bump = v; }), { fit: true }) : null)))))));
  }
  App.tabs.props = () => propLike("props", "prop", "Props", false);
  App.tabs.decor = () => propLike("decor", "decor", "Scenery", true);
})();
