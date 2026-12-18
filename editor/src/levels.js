/* Level editor: 32x32 map painter (walls, doors, floors, ceilings / open sky
   per cell), objects, scenery, events, shop, and a live first-person preview. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const N = 32, M = N - 1;              /* map size, last row/column */
  let CELL = 20;
  const OPEN_POOL = ".,:;=-_~'`^\"+*%&$!?<>/()[]{}0123456789abcdefghijklmnopqrstuvwxyz";
  const WALL_POOL = "#MWHKTPOCABEFGIJNQRUVYZ";
  const FACE = ["N", "E", "S", "W"];
  const ui = App.lvl = { tool: "paint", brush: null, view: "floor", objKind: null, objN: 1, decorKind: null, pick: null, painting: false };
  const texCache = new Map();
  function texCanvas(rows, opts) {
    const k = Pix.palKey() + (opts && opts.dark ? "d" : "") + (opts && opts.flash ? "f" : "") + rows.join("");
    let c = texCache.get(k);
    if (!c) { c = Pix.thumb(LAY, rows, 1, Object.assign({ checker: false }, opts || {})); if (texCache.size > 600) texCache.clear(); texCache.set(k, c); }
    return c;
  }
  App.texCanvas = texCanvas;

  const theme = L => App.P.themes.find(t => t.id === L.theme);
  /* what a map character is in a texture set */
  function cellInfo(T, ch) {
    if (!T) return { kind: "?" };
    const wi = T.walls.findIndex(w => w.ch === ch);
    if (wi >= 0) return { kind: "wall", i: wi, tex: T.walls[wi].tex, solid: true };
    if (ch === "D") return { kind: "door", tex: T.door, solid: true };
    if (ch === "L") return { kind: "locked", tex: T.locked, solid: true };
    if (ch === "S") return { kind: "stairs", tex: T.stairs, solid: true };
    if (ch === "X") return { kind: "secret", tex: T.walls[0].tex, solid: true };
    if (T.extra && ch === T.extra.ch) return { kind: "extra", tex: T.extra.tex, solid: true };
    const o = T.opens.find(o => o.ch === ch);
    if (o) {
      const f = T.flats.find(f => f.name === o.floor), c = o.ceil && T.flats.find(f => f.name === o.ceil);
      return { kind: "open", open: o, floor: f && f.tex, ceil: c ? c.tex : null };
    }
    return { kind: "?" };
  }
  App.cellInfo = cellInfo;
  function brushes(T) {
    const B = [];
    T.walls.forEach((w, i) => B.push({ ch: w.ch, label: `wall ${w.ch}`, tex: w.tex }));
    B.push({ ch: "D", label: "door", tex: T.door }, { ch: "L", label: "locked", tex: T.locked }, { ch: "S", label: "stairs", tex: T.stairs },
      { ch: "X", label: "secret", tex: T.walls[0].tex, secret: true });
    if (T.extra) B.push({ ch: T.extra.ch, label: `extra ${T.extra.ch}`, tex: T.extra.tex });
    for (const o of T.opens) {
      const f = T.flats.find(f => f.name === o.floor), c = o.ceil && T.flats.find(f => f.name === o.ceil);
      B.push({ ch: o.ch, label: `${o.floor}/${o.ceil || "sky"}`, tex: f && f.tex, ceil: c ? c.tex : null, open: true });
    }
    return B;
  }
  /* the map character for a floor/ceiling pair, adding it to the texture set if needed */
  function openChar(P, T, floor, ceil) {
    const o = T.opens.find(o => o.floor === floor && o.ceil === ceil);
    if (o) return o.ch;
    const floors = new Set(T.opens.map(o => o.floor)), ceils = new Set(T.opens.map(o => o.ceil).filter(Boolean));
    floors.add(floor); if (ceil) ceils.add(ceil);
    if (floors.size > 4 || ceils.size > 3) { toast(`Texture set ${T.id} can use at most 4 different floors and 3 different ceilings`, "bad"); return null; }
    const used = new Set([...T.walls.map(w => w.ch), ...T.opens.map(o => o.ch), "D", "L", "S", "X", T.extra ? T.extra.ch : ""]);
    const ch = Array.from(OPEN_POOL).find(c => !used.has(c));
    T.opens.push({ ch, floor, ceil });
    return ch;
  }
  App.openChar = openChar;
  App.WALL_POOL = WALL_POOL; App.OPEN_POOL = OPEN_POOL;

  function setCell(L, x, y, ch) {
    const r = L.map[y];
    L.map[y] = r.slice(0, x) + ch + r.slice(x + 1);
  }
  const eventAt = (L, x, y) => L.events.find(e => e.at[0] === x && e.at[1] === y);
  const objAt = (L, x, y) => (L.objects || []).find(o => o[1] === x && o[2] === y);
  const decorAt = (L, x, y) => (L.decor || []).find(o => o[1] === x && o[2] === y);

  // ------------------------------------------------------------------ map canvas
  function drawMap(cv, L, li) {
    const P = App.P, T = theme(L), ctx = cv.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const ch = L.map[y][x], I = cellInfo(T, ch), X = x * CELL, Y = y * CELL;
      if (I.kind === "open") {
        const t = ui.view === "ceiling" ? I.ceil : I.floor;
        if (t) ctx.drawImage(texCanvas(t), X, Y, CELL, CELL);
        else { const g = ctx.createLinearGradient(X, Y, X, Y + CELL); g.addColorStop(0, "#5fa8e8"); g.addColorStop(1, "#bfe3ff"); ctx.fillStyle = g; ctx.fillRect(X, Y, CELL, CELL); }
        if (ui.view === "floor" && !I.ceil) { ctx.fillStyle = "#7cc4ffcc"; ctx.beginPath(); ctx.moveTo(X + CELL - 7, Y); ctx.lineTo(X + CELL, Y); ctx.lineTo(X + CELL, Y + 7); ctx.fill(); }
        if (ui.view === "floor") { ctx.fillStyle = "rgba(0,0,0,0.12)"; ctx.fillRect(X, Y, CELL, CELL); }
      } else if (I.tex) {
        ctx.drawImage(texCanvas(I.tex, { dark: true }), X, Y, CELL, CELL);
        ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(X, Y, CELL, CELL);
        if (I.kind !== "wall") {
          ctx.fillStyle = { door: "#e0a84f", locked: "#f3e3b0", stairs: "#6fa8dc", secret: "#d47ce0", extra: "#7fbf6a" }[I.kind];
          ctx.font = "bold 11px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText({ door: "D", locked: "L", stairs: "S", secret: "X", extra: ch }[I.kind], X + CELL / 2, Y + CELL / 2 + 1);
        }
      } else { ctx.fillStyle = "#f0f"; ctx.fillRect(X, Y, CELL, CELL); }
    }
    ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 1; i < N; i++) { ctx.moveTo(i * CELL + .5, 0); ctx.lineTo(i * CELL + .5, N * CELL); ctx.moveTo(0, i * CELL + .5); ctx.lineTo(N * CELL, i * CELL + .5); }
    ctx.stroke();
    for (const [k, x, y] of L.decor || []) {
      const s = App.kindSprite(k); if (!s) continue;
      ctx.globalAlpha = 0.9; ctx.drawImage(texCanvas(s), x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2); ctx.globalAlpha = 1;
    }
    for (const [k, x, y, n] of L.objects || []) {
      const s = App.kindSprite(k); if (!s) continue;
      ctx.drawImage(texCanvas(s), x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
      if ((P.npcs || []).some(n => n.id === k)) {
        ctx.fillStyle = "#7fbf6a"; ctx.beginPath(); ctx.arc(x * CELL + CELL - 4, y * CELL + CELL - 4, 4, 0, 7); ctx.fill();
      }
      if (P.monsters.some(m => m.id === k)) {
        ctx.fillStyle = P.monsters.find(m => m.id === k).boss ? "#e0675a" : "#c0603a";
        ctx.fillRect(x * CELL + CELL - 9, y * CELL + CELL - 9, 9, 9);
        ctx.fillStyle = "#fff"; ctx.font = "bold 8px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(n, x * CELL + CELL - 4.5, y * CELL + CELL - 4);
      }
    }
    for (const e of L.events) {
      const [x, y] = e.at, ops = e.do.map(a => a[0]);
      const icon = ops.includes("STAIRS") ? "⇅" : ops.includes("WIN") ? "★" : ops.includes("TELE") ? "✦" : ops.includes("OPEN") ? "⚙" : ops.includes("HEAL") ? "+" : ops.includes("ITEM") || ops.includes("GOLD") || ops.includes("KEYS") ? "$" : "!";
      ctx.fillStyle = "#ffd54a"; ctx.beginPath(); ctx.arc(x * CELL + 5.5, y * CELL + 5.5, 5.5, 0, 7); ctx.fill();
      ctx.fillStyle = "#1a1207"; ctx.font = "bold 8px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(icon, x * CELL + 5.5, y * CELL + 6);
    }
    // where you arrive: start + stairs from other levels
    const arrows = [];
    if (P.start[0] === L.id) arrows.push([P.start[1], P.start[2], P.start[3], "#7fbf6a"]);
    for (const L2 of P.levels) for (const e of L2.events) for (const a of e.do) if (a[0] === "STAIRS" && a[1] === L.id) arrows.push([a[2], a[3], a[4], "#6fa8dc"]);
    for (const [x, y, f, col] of arrows) drawArrow(ctx, x, y, f, col);
    // the selected event's targets
    const [sx, sy] = App.sel.cell, se = eventAt(L, sx, sy);
    if (se) for (const a of se.do) if (a[0] === "TELE" || a[0] === "OPEN") {
      ctx.strokeStyle = a[0] === "TELE" ? "#ffd54a" : "#d47ce0"; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(sx * CELL + CELL / 2, sy * CELL + CELL / 2); ctx.lineTo(a[1] * CELL + CELL / 2, a[2] * CELL + CELL / 2); ctx.stroke();
      ctx.setLineDash([]); ctx.strokeRect(a[1] * CELL + 3, a[2] * CELL + 3, CELL - 6, CELL - 6);
    }
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.strokeRect(sx * CELL + 1, sy * CELL + 1, CELL - 2, CELL - 2);
    drawArrow(ctx, sx, sy, App.sel.facing, "rgba(255,255,255,0.9)", true);
    if (ui.hover) { ctx.strokeStyle = "rgba(224,168,79,.9)"; ctx.lineWidth = 1; ctx.strokeRect(ui.hover[0] * CELL + .5, ui.hover[1] * CELL + .5, CELL - 1, CELL - 1); }
    if (ui.rect) {
      const [a, b] = ui.rect;
      ctx.strokeStyle = "#e0a84f"; ctx.lineWidth = 2;
      ctx.strokeRect(Math.min(a[0], b[0]) * CELL + 1, Math.min(a[1], b[1]) * CELL + 1, (Math.abs(a[0] - b[0]) + 1) * CELL - 2, (Math.abs(a[1] - b[1]) + 1) * CELL - 2);
    }
  }
  function drawArrow(ctx, x, y, f, col, small) {
    const cx = x * CELL + CELL / 2, cy = y * CELL + CELL / 2, r = small ? 4 : 6;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(f * Math.PI / 2);
    ctx.fillStyle = col; ctx.strokeStyle = "#000"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -r - (small ? 4 : 2)); ctx.lineTo(r, r * 0.4); ctx.lineTo(-r, r * 0.4); ctx.closePath();
    if (!small) ctx.stroke(); ctx.fill(); ctx.restore();
  }

  // ------------------------------------------------------------------ painting
  function applyBrush(P, L, x, y, ch) {
    if (x < 0 || y < 0 || x > M || y > M) return;
    if ((x === 0 || y === 0 || x === M || y === M)) {
      const I = cellInfo(theme(L), ch);
      if (!I.solid || "DLX".includes(ch)) return;          // the border stays solid
    }
    setCell(L, x, y, ch);
  }
  function brushChar(P, L) {
    const T = P.themes.find(t => t.id === L.theme);
    if (!ui.brush || !brushes(T).some(b => b.ch === ui.brush)) ui.brush = T.walls[0].ch;
    return ui.brush;
  }
  function onMap(cv, L, li) {
    const P = App.P;
    const at = e => { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * N), Math.floor((e.clientY - r.top) / r.height * N)]; };
    let lastPaint = null, startCell = null;
    cv.oncontextmenu = e => e.preventDefault();
    cv.onpointerdown = e => {
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (er) { }
      const [x, y] = at(e);
      if (x < 0 || y < 0 || x > M || y > M) return;
      if (ui.pick) { finishPick(x, y); return; }
      if (e.button === 2 || ui.tool === "select") { select(x, y); return; }
      const tool = ui.tool;
      if (tool === "paint" || tool === "rect") {
        const ch = brushChar(P, L);
        ui.painting = true; startCell = [x, y]; lastPaint = [x, y];
        ui.before = JSON.stringify(App.P);
        if (tool === "paint") { applyBrush(App.P, App.P.levels[li], x, y, ch); drawMap(cv, App.P.levels[li], li); }
        else { ui.rect = [[x, y], [x, y]]; drawMap(cv, L, li); }
        return;
      }
      if (tool === "fill") {
        const ch = brushChar(P, L);
        App.commit(P => {
          const L = P.levels[li], from = L.map[y][x]; if (from === ch) return;
          const st = [[x, y]], seen = new Set();
          while (st.length) {
            const [px, py] = st.pop(), k = px + "," + py;
            if (px < 0 || py < 0 || px > M || py > M || seen.has(k) || L.map[py][px] !== from) continue;
            seen.add(k); applyBrush(P, L, px, py, ch);
            st.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
          }
        });
        return;
      }
      if (tool === "pickc") { ui.brush = L.map[y][x]; ui.tool = "paint"; select(x, y); return; }
      if ((tool === "object" || tool === "decor") && cellInfo(theme(L), L.map[y][x]).kind !== "open") {
        toast("Objects, people and scenery stand on open cells", "bad"); select(x, y); return;
      }
      if (tool === "object") {
        const kind = ui.objKind || (P.monsters[0] && P.monsters[0].id);
        App.sel.cell = [x, y];
        App.commit(P => {
          const L = P.levels[li]; L.objects = L.objects || [];
          const ex = objAt(L, x, y);
          if (ex) { ex[0] = kind; ex[3] = P.monsters.some(m => m.id === kind) ? ui.objN : 1; }
          else L.objects.push([kind, x, y, P.monsters.some(m => m.id === kind) ? ui.objN : 1]);
          L.decor = (L.decor || []).filter(d => !(d[1] === x && d[2] === y));
        });
        return;
      }
      if (tool === "decor") {
        const kind = ui.decorKind || (P.decor[0] && P.decor[0].id);
        App.sel.cell = [x, y];
        App.commit(P => {
          const L = P.levels[li]; L.decor = L.decor || [];
          const ex = decorAt(L, x, y);
          if (ex) ex[0] = kind; else L.decor.push([kind, x, y]);
          L.objects = (L.objects || []).filter(d => !(d[1] === x && d[2] === y));
        });
        return;
      }
      if (tool === "event") {
        App.sel.cell = [x, y];
        if (!eventAt(L, x, y)) App.commit(P => { P.levels[li].events.push({ at: [x, y], once: true, do: [["MSG", "SOMETHING HAPPENS HERE"]] }); });
        else App.render();
        return;
      }
      if (tool === "erase") {
        App.sel.cell = [x, y];
        App.commit(P => {
          const L = P.levels[li];
          L.objects = (L.objects || []).filter(o => !(o[1] === x && o[2] === y));
          L.decor = (L.decor || []).filter(o => !(o[1] === x && o[2] === y));
          L.events = L.events.filter(o => !(o.at[0] === x && o.at[1] === y));
        });
        return;
      }
      if (tool === "start") {
        App.sel.cell = [x, y];
        App.commit(P => { P.start = [P.levels[li].id, x, y, App.sel.facing]; });
      }
    };
    cv.onpointermove = e => {
      const [x, y] = at(e);
      const hv = (x >= 0 && y >= 0 && x < N && y < N) ? [x, y] : null;
      if (!ui.painting) { if (String(hv) !== String(ui.hover)) { ui.hover = hv; drawMap(cv, App.P.levels[li], li); updHover(hv, L); } return; }
      if (!hv) return;
      if (ui.tool === "paint") {
        const ch = brushChar(P, L), L2 = App.P.levels[li];
        let [x0, y0] = lastPaint; const dx = Math.abs(x - x0), dy = -Math.abs(y - y0), sx = x0 < x ? 1 : -1, sy = y0 < y ? 1 : -1; let er = dx + dy;
        for (;;) { applyBrush(App.P, L2, x0, y0, ch); if (x0 === x && y0 === y) break; const e2 = 2 * er; if (e2 >= dy) { er += dy; x0 += sx; } if (e2 <= dx) { er += dx; y0 += sy; } }
        lastPaint = [x, y]; drawMap(cv, L2, li);
      } else if (ui.tool === "rect") { ui.rect = [startCell, hv]; drawMap(cv, App.P.levels[li], li); }
    };
    cv.onpointerup = e => {
      if (!ui.painting) return;
      ui.painting = false;
      if (ui.tool === "rect" && ui.rect) {
        const [a, b] = ui.rect, ch = brushChar(P, L); ui.rect = null;
        for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) applyBrush(App.P, App.P.levels[li], x, y, ch);
      }
      const before = ui.before; ui.before = null;
      if (JSON.stringify(App.P) !== before) { App.undo.push(before); App.redo = []; App.changed(); }
      else App.render();
    };
    cv.onpointerleave = () => { if (!ui.painting && ui.hover) { ui.hover = null; drawMap(cv, App.P.levels[li], li); updHover(null, L); } };
  }
  function updHover(hv, L) {
    const el = document.getElementById("hoverinfo"); if (!el) return;
    if (!hv) { el.textContent = " "; return; }
    const [x, y] = hv, I = cellInfo(theme(L), L.map[y][x]);
    const bits = [`${x},${y}`, I.kind === "open" ? `${I.open.floor} floor, ${I.open.ceil ? I.open.ceil + " ceiling" : "open sky"}` : I.kind];
    const o = objAt(L, x, y), d = decorAt(L, x, y), e = eventAt(L, x, y);
    if (o) { const n = (App.P.npcs || []).find(n => n.id === o[0]); bits.push(n ? n.name : o[0] + (App.P.monsters.some(m => m.id === o[0]) ? " ×" + o[3] : "")); }
    if (d) bits.push(d[0]); if (e) bits.push("event: " + e.do.map(a => a[0]).join(", "));
    el.textContent = bits.join(" · ");
  }
  function select(x, y) { App.sel.cell = [x, y]; App.render(); }

  /* pick a map cell for an action's x,y: what = { get(P) -> action list, ai, ix, targetLevel } */
  function startPick(what) {
    ui.pick = Object.assign({ level: App.sel.level, cell: App.sel.cell.slice() }, what);
    if (what.targetLevel !== undefined) App.sel.level = what.targetLevel;
    App.render();
  }
  function finishPick(x, y) {
    const pk = ui.pick; ui.pick = null;
    App.commit(P => { const a = pk.get(P)[pk.ai]; if (a) { a[pk.ix] = x; a[pk.ix + 1] = y; } }, { render: false });
    App.sel.level = pk.level; App.sel.cell = pk.cell;
    App.render();
  }

  // ------------------------------------------------------------------ inspector
  function inspector(L, li) {
    const P = App.P, T = theme(L), [x, y] = App.sel.cell, ch = L.map[y][x], I = cellInfo(T, ch);
    const border = x === 0 || y === 0 || x === M || y === M;
    const typeOpts = [...T.walls.map((w, i) => [w.ch, `Wall ${i + 1} (${w.ch})`]), ["D", "Door"], ["L", "Locked door (needs a key)"], ["S", "Stairs"], ["X", "Secret wall (looks like wall 1)"],
      ...(T.extra ? [[T.extra.ch, `Extra wall (${T.extra.ch})`]] : []), ["__open", "Open space"]];
    const cur = I.kind === "open" ? "__open" : ch;
    const flats = T.flats.map(f => f.name);
    const cellCard = h("div", { class: "card" }, h("h3", {}, `Cell ${x},${y}`),
      h("div", { class: "form" },
        h("label", {}, "Type"),
        h("select", { onchange: e => {
          const v = e.target.value;
          App.commit(P => {
            const L2 = P.levels[li], T2 = P.themes.find(t => t.id === L2.theme);
            if (v === "__open") { if (border) return toast("The border must stay solid wall", "bad"); const c = T2.opens.find(o => o.ch === T2.open_as) || T2.opens[0]; setCell(L2, x, y, c.ch); }
            else { if (border && "DLX".includes(v)) return toast("The border must be plain wall or stairs", "bad"); setCell(L2, x, y, v); }
          });
        } }, typeOpts.map(([v, t]) => h("option", { value: v, selected: v === cur || null }, t))),
        ...(I.kind === "open" ? [
          h("label", {}, "Floor"), h("select", { onchange: e => App.commit(P => { const L2 = P.levels[li], T2 = P.themes.find(t => t.id === L2.theme); const c = openChar(P, T2, e.target.value, I.open.ceil); if (c) setCell(L2, x, y, c); }) },
            flats.map(f => h("option", { value: f, selected: f === I.open.floor || null }, f))),
          h("label", {}, "Ceiling"), h("select", { onchange: e => App.commit(P => { const L2 = P.levels[li], T2 = P.themes.find(t => t.id === L2.theme); const c = openChar(P, T2, I.open.floor, e.target.value || null); if (c) setCell(L2, x, y, c); }) },
            [h("option", { value: "", selected: !I.open.ceil || null }, "— open sky —"), ...flats.map(f => h("option", { value: f, selected: f === I.open.ceil || null }, f))])] : []),
        ...(I.kind === "wall" || I.kind === "extra" ? [h("label", {}, "Texture"), h("div", {}, texThumb(I.tex))] : [])),
      I.kind === "stairs" && !eventAt(L, x, y) ? h("div", { class: "hint", style: { color: "var(--bad)", marginTop: "6px" } }, "Stairs need an event with STAIRS — add one below.") : null,
      I.kind === "secret" ? h("div", { class: "hint", style: { marginTop: "6px" } }, "Press B facing it to open it; hint at it with a message nearby.") : null);

    const o = objAt(L, x, y), d = decorAt(L, x, y), ev = eventAt(L, x, y);
    const kinds = [["", "— none —"], ...P.monsters.map(m => [m.id, "monster: " + m.name]), ...(P.npcs || []).map(n => [n.id, "person: " + n.name]), ...P.props.map(p => [p.id, "prop: " + p.id])];
    const objCard = h("div", { class: "card" }, h("h3", {}, "Object & scenery"),
      I.kind !== "open" ? h("div", { class: "hint" }, "Objects and scenery stand on open cells.") :
        h("div", { class: "form" },
          h("label", {}, "Object"),
          h("div", { class: "row tight" },
            h("select", { onchange: e => App.commit(P => {
              const L2 = P.levels[li]; L2.objects = (L2.objects || []).filter(q => !(q[1] === x && q[2] === y));
              if (e.target.value) { L2.objects.push([e.target.value, x, y, 1]); L2.decor = (L2.decor || []).filter(q => !(q[1] === x && q[2] === y)); }
            }) }, kinds.map(([v, t]) => h("option", { value: v, selected: (o ? o[0] : "") === v || null }, t))),
            o && P.monsters.some(m => m.id === o[0]) ? h("span", { class: "row tight" }, "group", App.sel_(o[3], [1, 2, 3], (P, v) => { objAt(P.levels[li], x, y)[3] = v; }, { num: true })) : null),
          h("label", {}, "Scenery"),
          h("select", { onchange: e => App.commit(P => {
            const L2 = P.levels[li]; L2.decor = (L2.decor || []).filter(q => !(q[1] === x && q[2] === y));
            if (e.target.value) { L2.decor.push([e.target.value, x, y]); L2.objects = (L2.objects || []).filter(q => !(q[1] === x && q[2] === y)); }
          }) }, [["", "— none —"], ...P.decor.map(p => [p.id, p.id + (p.blocks ? " (solid)" : "")])].map(([v, t]) => h("option", { value: v, selected: (d ? d[0] : "") === v || null }, t)))),
      o && P.props.find(p => p.id === o[0] && p.shop) && !L.shop ? h("div", { class: "hint", style: { color: "var(--bad)" } }, "A merchant needs a shop: set one up in Level properties.") : null,
      o && (P.npcs || []).some(n => n.id === o[0]) ? h("div", { class: "row", style: { marginTop: "8px" } },
        h("span", { class: "hint" }, "Walk into them or press B facing them to talk."),
        h("button", { class: "small primary", onclick: () => { App.sel.npc = P.npcs.findIndex(n => n.id === o[0]); App.tab = "npcs"; App.render(); } }, "Edit what they say →")) : null);

    return h("div", {}, cellCard, objCard, eventCard(L, li, x, y, ev, I));
  }
  function texThumb(t) { const c = texCanvas(t); const k = h("canvas", { width: c.width, height: c.height, style: { width: "64px", height: "64px", imageRendering: "pixelated", borderRadius: "3px" } }); k.getContext("2d").drawImage(c, 0, 0); return k; }

  function eventCard(L, li, x, y, ev, I) {
    const P = App.P;
    const card = h("div", { class: "card" }, h("h3", {}, "Event"));
    const edge = x === 0 || x === M;
    if (!ev) {
      if (edge) { card.append(h("div", { class: "hint" }, "Events can't sit in the left or right border column.")); return card; }
      const T = theme(L);
      const add = (label, mk) => h("button", { class: "small", onclick: () => App.commit(P => {
        const L2 = P.levels[li]; const e = mk(P, L2); if (e) L2.events.push(Object.assign({ at: [x, y] }, e));
      }) }, label);
      card.append(h("div", { class: "hint", style: { marginBottom: "6px" } }, I.solid ? "On a wall cell (stairs, a lever) an event runs when you walk into it or press B facing it." : "On an open cell an event runs when you step there."),
        h("div", { class: "row tight" },
          add("Message", () => ({ once: true, do: [["MSG", "SOMETHING HAPPENS HERE"]] })),
          I.kind === "open" ? add("Chest", (P, L2) => { if (!objAt(L2, x, y) && P.props.some(p => p.id === "CHEST")) { L2.objects = L2.objects || []; L2.objects.push(["CHEST", x, y, 1]); } return { once: true, do: [["ITEM", P.consumables[0].id, 1], ["GOLD", 20], ...(objAt(L2, x, y) ? [["TAKE"]] : []), ["MSG", "A CHEST! A " + P.consumables[0].id + "|AND 20 GOLD"], ["SOUND", "PICKUP"]] }; }) : null,
          I.kind === "open" ? add("Key", (P, L2) => { if (!objAt(L2, x, y) && P.props.some(p => p.id === "KEY")) { L2.objects = L2.objects || []; L2.objects.push(["KEY", x, y, 1]); } return { once: true, do: [["KEYS", 1], ...(objAt(L2, x, y) ? [["TAKE"]] : []), ["MSG", "YOU FOUND A KEY!"], ["SOUND", "PICKUP"]] }; }) : null,
          add("Stairs to…", (P, L2) => {
            const other = P.levels.find(l => l.id !== L2.id) || L2;
            setCell(L2, x, y, "S");                       // stairs are a wall cell, border included
            return { once: false, do: [["STAIRS", other.id, P.start[0] === other.id ? P.start[1] : 1, P.start[0] === other.id ? P.start[2] : 1, 2], ["MSG", "YOU TAKE THE STAIRS"], ["SOUND", "DOOR"]] };
          }),
          I.kind === "open" ? add("Healing spring", () => ({ once: false, do: [["HEAL"], ["MSG", "YOU FEEL REFRESHED"], ["SOUND", "PICKUP"]] })) : null,
          I.kind === "open" ? add("Teleporter", () => ({ once: false, do: [["TELE", 1, 1, 2], ["MSG", "A SHIMMERING LIGHT CARRIES|YOU AWAY!"], ["SOUND", "DOOR"]] })) : null,
          add("Lever", (P, L2) => { const T2 = P.themes.find(t => t.id === L2.theme); if (I.kind !== "open" && T2.extra) setCell(L2, x, y, T2.extra.ch); return { once: true, do: [["OPEN", x, y], ["MSG", "SOMETHING RUMBLES NEARBY"], ["SOUND", "DOOR"]] }; }),
          add("Win the game", (P, L2) => ({ once: true, do: [...(objAt(L2, x, y) ? [["TAKE"]] : []), ["MSG", "VICTORY!"], ["SOUND", "PICKUP"], ["WIN"]] }))));
      return card;
    }
    const ei = L.events.indexOf(ev);
    const upd = fn => App.commit(P => fn(P.levels[li].events[ei]));
    card.append(h("div", { class: "row", style: { marginBottom: "8px" } },
      h("label", { class: "row tight", style: { color: "var(--text)" } }, h("input", { type: "checkbox", checked: ev.once, onchange: e => upd(E => { E.once = e.target.checked; }) }), "runs only once"),
      h("span", { class: "grow" }), h("button", { class: "small danger", onclick: () => App.commit(P => { P.levels[li].events.splice(ei, 1); }) }, "Delete event")));
    card.append(App.scriptEditor({ get: P => P.levels[li].events[ei].do, ctx: { cell: [x, y], pick: startPick } }));
    return card;
  }
  // ------------------------------------------------------------------ preview
  /* the engine's own view, with the step / turn animation (the camera poses):
     arrow keys or the buttons walk the selected cell around */
  function preview(L, li) {
    const cv = h("canvas", { class: "view3d", tabindex: 0, title: "Click, then walk with the arrow keys" });
    const note = h("div", { class: "hint" });
    let busy = false;
    const gi = () => App.good ? App.good.project.levels.findIndex(l => l.id === L.id) : -1;
    const frame = (cx, cy, f, pose) => {
      const g = App.good, i = gi();
      if (!g || i < 0 || !App.poses) return;
      const img = Render3D.render(g, LAY, App.poses, cx, cy, f, pose, i, { objects: Render3D.levelObjects(g, LAY, i) });
      Render3D.toCanvas(cv, img, App.palById(g.project.levels[i].palette).colors);
    };
    const draw = () => {
      const g = App.good; if (!g || !App.poses) { note.textContent = "compiling…"; return; }
      const i = gi();
      if (i < 0) { note.textContent = "fix the problems below to preview this level"; return; }
      const [x, y] = App.sel.cell;
      const T = g.info.THEME[g.project.levels[i].theme];
      const ch = g.project.levels[i].map[y][x];
      note.textContent = T && T.walls.has(ch) ? "standing inside a wall: select an open cell" : (App.result && App.result.errors.length ? "showing the last valid version" : "");
      frame(x, y, App.sel.facing, 0);
    };
    App.onCompiled = draw;
    setTimeout(draw);
    const play = (seq, done) => {
      busy = true;
      let k = 0;
      const tick = () => {
        if (k < seq.length) { frame(...seq[k++]); setTimeout(tick, 55); }
        else { busy = false; done(); }
      };
      tick();
    };
    const open = (x, y) => { const I = cellInfo(theme(L), L.map[y][x]); return I.kind === "open"; };
    const move = fwd => {
      if (busy) return;
      const [x, y] = App.sel.cell, f = App.sel.facing, d = [[0, -1], [1, 0], [0, 1], [-1, 0]][f];
      const nx = x + d[0] * fwd, ny = y + d[1] * fwd;
      if (nx < 0 || ny < 0 || nx > M || ny > M || !open(nx, ny)) {
        if (fwd > 0) play([[x, y, f, 1], [x, y, f, 0]], () => {});
        return;
      }
      const seq = fwd > 0 ? [1, 2, 3, 4, 5].map(p => [x, y, f, p]) : [5, 4, 3, 2, 1].map(p => [nx, ny, f, p]);
      play(seq, () => { App.sel.cell = [nx, ny]; App.render(); });
    };
    const turn = k => {
      if (busy) return;
      const [x, y] = App.sel.cell, f = App.sel.facing;
      const seq = k > 0 ? [11, 12, 13, 14, 15].map(p => [x, y, f, p]) : [15, 14, 13, 12, 11].map(p => [x, y, (f + 3) & 3, p]);
      play(seq, () => { App.sel.facing = (f + k + 4) & 3; App.render(); });
    };
    cv.onkeydown = e => {
      const k = { ArrowUp: () => move(1), ArrowDown: () => move(-1), ArrowLeft: () => turn(-1), ArrowRight: () => turn(1) }[e.key];
      if (k) { e.preventDefault(); k(); }
    };
    if (App.lvl.focusView) setTimeout(() => cv.focus({ preventScroll: true }));
    cv.onfocus = () => { App.lvl.focusView = true; };
    cv.onblur = () => { setTimeout(() => { if (document.activeElement && document.activeElement.tagName !== "BODY") App.lvl.focusView = false; }); };
    return h("div", { class: "card" }, h("h3", {}, "View from the selected cell"), cv, note,
      h("div", { class: "row tight", style: { marginTop: "8px" } },
        h("button", { onclick: () => turn(-1), title: "Turn left (←)" }, "⟲"), h("button", { onclick: () => move(1), title: "Step forward (↑)" }, "▲"),
        h("button", { onclick: () => move(-1), title: "Step back (↓)" }, "▼"), h("button", { onclick: () => turn(1), title: "Turn right (→)" }, "⟳"),
        h("span", { class: "hint" }, "facing " + ["north", "east", "south", "west"][App.sel.facing]), h("span", { style: { flex: 1 } }),
        h("button", { onclick: () => App.commit(P => { P.start = [L.id, App.sel.cell[0], App.sel.cell[1], App.sel.facing]; }), title: "Begin the game here" }, "Start here"),
        h("button", { class: "primary", onclick: () => App.play({ level: L.id, x: App.sel.cell[0], y: App.sel.cell[1], f: App.sel.facing }), title: "Play it in the built-in emulator, starting on this cell" }, "▶ Play from here")));
  }

  // ------------------------------------------------------------------ level list + properties
  function newLevel(P) {
    const T = P.themes[0], id = App.uniqueId("LEVEL" + (P.levels.length + 1), P.levels.map(l => l.id));
    const map = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (x === 0 || y === 0 || x === M || y === M) ? T.walls[0].ch : T.open_as).join(""));
    return { id, name: id.replace(/(\d+)$/, " $1").slice(0, 12), theme: T.id, palette: App.pals()[0].id, music: P.levels[0] ? P.levels[0].music : P.songs[0].id, map, events: [], objects: [], decor: [], shop: null };
  }
  function props(L, li) {
    const P = App.P;
    const shop = L.shop;
    return h("div", { class: "card", style: { marginTop: "12px" } }, h("h3", {}, "Level properties"),
      h("div", { class: "form stack" },
        ...App.field("Id", h("input", { type: "text", value: L.id, maxlength: 16, onchange: e => {
          const v = App.uniqueId(e.target.value, P.levels.filter((_, i) => i !== li).map(l => l.id));
          App.commit(P => { App.renameRefs(P, "level", L.id, v); P.levels[li].id = v; });
        } })),
        ...App.field("Name", App.text(L.name, (P, v) => { P.levels[li].name = v; }, { max: 12 }), "shown on screen"),
        ...App.field("Texture set", App.sel_(L.theme, P.themes.map(t => t.id), (P, v) => {
          const L2 = P.levels[li], T2 = P.themes.find(t => t.id === v);
          // keep the map meaningful: unknown characters become the new set's first wall / open type
          L2.theme = v;
          const ok = new Set([...T2.walls.map(w => w.ch), ...T2.opens.map(o => o.ch), "D", "L", "S", "X", ...(T2.extra ? [T2.extra.ch] : [])]);
          const T1 = P.themes.find(t => t.id === L.theme);
          L2.map = L2.map.map(r => Array.from(r, c => ok.has(c) ? c : (cellInfo(T1, c).kind === "open" ? T2.open_as : T2.walls[0].ch)).join(""));
        })),
        ...App.field("Palette", App.sel_(L.palette || App.pals()[0].id, App.pals().map(p => p.id), (P, v) => { P.levels[li].palette = v; })),
        ...App.field("Music", h("div", { class: "row tight" }, App.sel_(L.music, P.songs.map(s => s.id), (P, v) => { P.levels[li].music = v; }),
          h("button", { class: "small", onclick: () => { const s = P.songs.find(s => s.id === L.music); if (s) Snd.playSong(s); } }, "▶"), h("button", { class: "small", onclick: () => Snd.stop() }, "■"))),
        h("label", {}, "Merchant"),
        h("div", {}, App.check(!!shop, (P, v) => { P.levels[li].shop = v ? { weapons: Math.min(2, P.weapons.length - 1), armors: Math.min(2, P.armors.length - 1), goods: [P.consumables[0].id], inn: 10 } : null; }, "this level has a shop"),
          shop ? h("div", { class: "form stack", style: { marginTop: "6px" } },
            ...App.field("Weapons up to", App.sel_(shop.weapons, P.weapons.map((w, i) => [i, w.name]), (P, v) => { P.levels[li].shop.weapons = v; }, { num: true })),
            ...App.field("Armour up to", App.sel_(shop.armors, P.armors.map((w, i) => [i, w.name]), (P, v) => { P.levels[li].shop.armors = v; }, { num: true })),
            h("label", {}, "Sells"), h("div", { class: "row" }, P.consumables.map(c => App.check(shop.goods.includes(c.id), (P, v) => {
              const g = P.levels[li].shop.goods; if (v && !g.includes(c.id)) g.push(c.id); if (!v) g.splice(g.indexOf(c.id), 1);
              P.levels[li].shop.goods = P.consumables.map(c => c.id).filter(x => g.includes(x));
            }, c.id))),
            ...App.field("Inn price", App.num(shop.inn, (P, v) => { P.levels[li].shop.inn = v; }, 0, 9999), "gold per night")) : null)));
  }

  App.tabs.levels = function () {
    const P = App.P, li = Math.min(App.sel.level, P.levels.length - 1), L = P.levels[li];
    App.sel.level = li;
    const T = theme(L);
    if (!T) return h("div", {}, "This level uses an unknown texture set.");
    const list = App.list(P.levels, li, i => { App.sel.level = i; ui.pick = null; App.render(); }, [
      h("button", { class: "small", disabled: P.levels.length >= LAY.limits.levels || null, onclick: () => App.commit(P => { P.levels.push(newLevel(P)); App.sel.level = P.levels.length - 1; }) }, "+ New"),
      h("button", { class: "small", disabled: P.levels.length >= LAY.limits.levels || null, onclick: () => App.commit(P => {
        const c = App.deep(P.levels[li]); c.id = App.uniqueId(c.id, P.levels.map(l => l.id)); P.levels.splice(li + 1, 0, c); App.sel.level = li + 1;
      }) }, "Duplicate"),
      h("button", { class: "small", disabled: li === 0 || null, onclick: () => App.commit(P => { const t = P.levels[li - 1]; P.levels[li - 1] = P.levels[li]; P.levels[li] = t; App.sel.level = li - 1; }) }, "↑"),
      h("button", { class: "small", disabled: li === P.levels.length - 1 || null, onclick: () => App.commit(P => { const t = P.levels[li + 1]; P.levels[li + 1] = P.levels[li]; P.levels[li] = t; App.sel.level = li + 1; }) }, "↓"),
      h("button", { class: "small danger", disabled: P.levels.length <= 1 || null, onclick: () => {
        const u = App.usage("level", L.id);
        App.ask(`Delete level ${L.id}?` + (u.length ? ` It is referenced by: ${u.join(", ")} (those stairs will need a new target).` : "")).then(ok => ok &&
          App.commit(P => { P.levels.splice(li, 1); App.sel.level = Math.max(0, li - 1); if (P.start[0] === L.id) P.start = [P.levels[0].id, 1, 1, 2]; }));
      } }, "Delete")],
      (l, i) => { const k = h("canvas", { width: N, height: N, style: { width: "32px", height: "32px", borderRadius: "3px" } }); miniMap(k, l); return [k, h("div", { class: "nm" }, l.name, h("div", { class: "sub" }, `${l.id} · ${l.theme}`))]; });

    const cv = h("canvas", { class: "map" + (ui.pick ? " picking" : ""), width: N * CELL, height: N * CELL, style: { width: N * CELL + "px" } });
    drawMap(cv, L, li);
    onMap(cv, L, li);
    const TOOLS = [["select", "⌖", "Select / inspect (or right-click)"], ["paint", "✎", "Paint cells"], ["rect", "▭", "Fill a rectangle"], ["fill", "◧", "Flood fill"], ["pickc", "⊙", "Pick a cell type from the map"],
      ["object", "☺", "Place monsters and props"], ["decor", "♣", "Place scenery"], ["event", "!", "Add / edit events"], ["erase", "⌫", "Remove object, scenery and event"], ["start", "⚑", "Set the start position"]];
    const tb = h("div", { class: "toolbar" }, TOOLS.map(([t, ic, tip]) => h("button", { class: "tbtn" + (ui.tool === t ? " on" : ""), title: tip, onclick: () => { ui.tool = t; App.render(); } }, ic)),
      h("span", { class: "sep" }),
      h("button", { class: "tbtn" + (ui.view === "floor" ? " on" : ""), title: "Show floors", onclick: () => { ui.view = "floor"; App.render(); } }, "Floors"),
      h("button", { class: "tbtn" + (ui.view === "ceiling" ? " on" : ""), title: "Show ceilings (sky = no ceiling)", onclick: () => { ui.view = "ceiling"; App.render(); } }, "Ceilings"));
    let pal;
    if (["paint", "rect", "fill", "pickc", "select"].includes(ui.tool)) {
      const bc = brushChar(P, L);
      const flats = T.flats.map(f => f.name);
      let nf = flats[0], nc = "";
      pal = h("div", {},
        h("div", { class: "brushes" }, brushes(T).map(b => {
          const k = h("canvas", { width: 32, height: 32 }), x = k.getContext("2d");
          x.imageSmoothingEnabled = false;
          if (b.open) {
            if (b.tex) x.drawImage(texCanvas(b.tex), 0, 16, 32, 16);
            if (b.ceil) x.drawImage(texCanvas(b.ceil), 0, 0, 32, 16); else { x.fillStyle = "#6fb6f2"; x.fillRect(0, 0, 32, 16); }
          } else if (b.tex) { x.drawImage(texCanvas(b.tex), 0, 0, 32, 32); if (b.secret) { x.fillStyle = "#d47ce0"; x.font = "bold 14px system-ui"; x.fillText("X", 11, 21); } }
          return h("div", { class: "brush" + (b.ch === bc ? " on" : ""), title: `${b.label}  (map character '${b.ch}')`, onclick: () => { ui.brush = b.ch; if (ui.tool === "select" || ui.tool === "pickc") ui.tool = "paint"; App.render(); } }, k, b.label);
        })),
        h("div", { class: "row tight", style: { marginTop: "6px" } }, h("span", { class: "hint" }, "New open space: floor"),
          h("select", { onchange: e => { nf = e.target.value; } }, flats.map(f => h("option", { value: f }, f))), h("span", { class: "hint" }, "ceiling"),
          h("select", { onchange: e => { nc = e.target.value; } }, [h("option", { value: "" }, "open sky"), ...flats.map(f => h("option", { value: f }, f))]),
          h("button", { class: "small", onclick: () => { let ch = null; App.commit(P => { ch = openChar(P, P.themes.find(t => t.id === L.theme), nf, nc || null); }, { render: false }); if (ch) { ui.brush = ch; ui.tool = "paint"; } App.render(); } }, "Use")));
    } else if (ui.tool === "object") {
      const kinds = [...P.monsters.map(m => [m.id, m.sprite[0], m.name]), ...(P.npcs || []).map(n => [n.id, n.sprite, n.name]), ...P.props.map(p => [p.id, p.sprite, p.id])];
      if (!ui.objKind || !kinds.some(k => k[0] === ui.objKind)) ui.objKind = kinds[0] && kinds[0][0];
      pal = h("div", {}, h("div", { class: "brushes" }, kinds.map(([id, s, nm]) => { const k = h("canvas", { width: 32, height: 32 }); k.getContext("2d").drawImage(texCanvas(s), 0, 0, 32, 32); return h("div", { class: "brush" + (ui.objKind === id ? " on" : ""), title: nm, onclick: () => { ui.objKind = id; App.render(); } }, k, nm.slice(0, 9)); })),
        P.monsters.some(m => m.id === ui.objKind) ? h("div", { class: "row tight", style: { marginTop: "6px" } }, h("span", { class: "hint" }, "group size"), [1, 2, 3].map(n => h("button", { class: "small" + (ui.objN === n ? " primary" : ""), onclick: () => { ui.objN = n; App.render(); } }, n))) : null,
        h("div", { class: "hint", style: { marginTop: "4px" } }, `${(L.objects || []).length}/${LAY.limits.objects_per_level} objects on this level`));
    } else if (ui.tool === "decor") {
      if (!ui.decorKind || !P.decor.some(k => k.id === ui.decorKind)) ui.decorKind = P.decor[0] && P.decor[0].id;
      pal = h("div", { class: "brushes" }, P.decor.map(d => { const k = h("canvas", { width: 32, height: 32 }); k.getContext("2d").drawImage(texCanvas(d.sprite), 0, 0, 32, 32); return h("div", { class: "brush" + (ui.decorKind === d.id ? " on" : ""), title: d.id + (d.blocks ? " (solid)" : ""), onclick: () => { ui.decorKind = d.id; App.render(); } }, k, d.id.slice(0, 9)); }));
    } else pal = h("div", { class: "hint" }, { event: "Click a cell to add an event, or to select its event.", erase: "Click a cell to remove its object, scenery and event.", start: "Click where the game begins (facing: as in the preview)." }[ui.tool]);

    const pickBar = ui.pick ? h("div", { class: "card", style: { borderColor: "var(--accent)" } }, h("b", {}, "Pick a cell on the map"), " for the event action",
      h("button", { class: "small", style: { marginLeft: "8px" }, onclick: () => { App.sel.level = ui.pick.level; ui.pick = null; App.render(); } }, "Cancel")) : null;

    return h("div", {},
      h("div", { class: "lvl" },
        h("div", {}, list, props(L, li)),
        h("div", { class: "mapwrap" }, pickBar, tb, cv,
          h("div", { id: "hoverinfo", class: "hint mono" }, " "),
          h("div", { class: "legend" }, h("span", {}, h("b", { style: { background: "#7fbf6a" } }), "start"), h("span", {}, h("b", { style: { background: "#6fa8dc" } }), "arrive by stairs"),
            h("span", {}, h("b", { style: { background: "#ffd54a" } }), "event"), h("span", {}, h("b", { style: { background: "#7cc4ff" } }), "open sky"), h("span", {}, h("b", { style: { background: "#c0603a" } }), "monster group"), h("span", {}, h("b", { style: { background: "#7fbf6a" } }), "person")),
          pal),
        h("div", {}, preview(L, li), inspector(L, li))));
  };
  function miniMap(k, L) {
    const T = theme(L), x = k.getContext("2d");
    for (let y = 0; y < N; y++) for (let xx = 0; xx < N; xx++) {
      const I = cellInfo(T, L.map[y][xx]);
      x.fillStyle = I.kind === "open" ? (I.ceil ? "#8a7d5c" : "#7cc4ff") : I.kind === "stairs" ? "#6fa8dc" : I.kind === "door" || I.kind === "locked" ? "#c0603a" : "#2b313d";
      x.fillRect(xx, y, 1, 1);
    }
  }
  App.miniMap = miniMap;
})();
