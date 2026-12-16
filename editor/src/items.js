/* Items (weapons, armour, consumables, loot) and sound effects. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;

  function gearTable(key, label, bonusLabel) {
    const P = App.P, arr = P[key];
    return h("div", { class: "card" }, h("h3", {}, label),
      h("table", { class: "grid" },
        h("tr", {}, h("th", {}, "#"), h("th", {}, "name"), h("th", {}, bonusLabel), h("th", {}, "price"), h("th", {}, "")),
        arr.map((w, i) => h("tr", {},
          h("td", { class: "hint" }, i === 0 ? "start" : i),
          h("td", {}, App.text(w.name, (P, v) => { P[key][i].name = v; }, { max: 12 })),
          h("td", {}, App.num(w.bonus, (P, v) => { P[key][i].bonus = v; }, 0, 255)),
          h("td", {}, App.num(w.price, (P, v) => { P[key][i].price = v; }, 0, 65535, { w: "80px" })),
          h("td", {}, h("div", { class: "row tight" },
            h("button", { class: "small", disabled: i === 0 || null, onclick: () => App.commit(P => { const a = P[key], t = a[i - 1]; a[i - 1] = a[i]; a[i] = t; }) }, "↑"),
            h("button", { class: "small danger", disabled: arr.length <= 1 || null, onclick: () => App.commit(P => {
              P[key].splice(i, 1);
              for (const L of P.levels) if (L.shop) { const k = key === "weapons" ? "weapons" : "armors"; L.shop[k] = Math.min(L.shop[k], P[key].length - 1); }
            }) }, "✕")))))),
      h("div", { class: "row", style: { marginTop: "8px" } },
        h("button", { class: "small", disabled: arr.length >= 8 || null, onclick: () => App.commit(P => { const l = P[key][P[key].length - 1]; P[key].push({ name: "NEW " + (key === "weapons" ? "BLADE" : "ARMOR"), bonus: l.bonus + 2, price: l.price * 2 || 50 }); }) }, "+ Add"),
        h("span", { class: "hint" }, "Shops sell the next one up, as far as their stock allows; buying equips it at once.")));
  }

  App.tabs.items = function () {
    const P = App.P;
    const cons = P.consumables;
    const consCards = cons.map((c, i) => h("div", { class: "card", style: { marginBottom: "10px" } },
      h("div", { class: "form cols2" },
        ...App.field("Name", h("input", { type: "text", value: c.id, maxlength: 12, onchange: e => {
          const v = App.uniqueId(e.target.value, P.consumables.filter(x => x !== c).map(x => x.id));
          App.commit(P => { App.renameRefs(P, "item", c.id, v); P.consumables[i].id = v; });
        } })),
        ...App.field("HUD label", App.text(c.hud, (P, v) => { P.consumables[i].hud = v; }, { max: 3, w: "60px" })),
        ...App.field("Restores HP", App.num(c.hp, (P, v) => { P.consumables[i].hp = v; }, 0, 99), "99 = all"),
        ...App.field("Restores MP", App.num(c.mp, (P, v) => { P.consumables[i].mp = v; }, 0, 99), "99 = all"),
        ...App.field("Price", App.num(c.price, (P, v) => { P.consumables[i].price = v; }, 0, 65535, { w: "80px" })),
        ...App.field("You start with", App.num(c.start, (P, v) => { P.consumables[i].start = v; }, 0, 99)),
        ...App.field("Sound", App.sel_(c.sound, P.sounds.map(s => s.id), (P, v) => { P.consumables[i].sound = v; }))),
      h("div", { class: "form", style: { marginTop: "8px" } }, ...App.field("When used", App.text(c.use, (P, v) => { P.consumables[i].use = v; }, { fit: true }))),
      h("div", { class: "row", style: { marginTop: "8px" } },
        h("button", { class: "small danger", disabled: cons.length <= 1 || null, onclick: () => {
          const u = App.usage("item", c.id); if (u.length) return toast(`${c.id} is used by ${u.join(", ")}`, "bad");
          App.commit(P => { P.consumables.splice(i, 1); });
        } }, "Delete"),
        i === 0 ? h("span", { class: "hint" }, "the first one is drunk with UP on the map screen") : null)));
    return h("div", {},
      h("h2", {}, "Items"),
      h("div", { class: "split", style: { gridTemplateColumns: "minmax(320px,1fr) minmax(320px,1fr)" } },
        h("div", {}, gearTable("weapons", "Weapons", "attack +"), gearTable("armors", "Armour", "defence +")),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, `Consumables (${cons.length}/3)`), consCards,
            h("button", { class: "small", disabled: cons.length >= 3 || null, onclick: () => App.commit(P => {
              P.consumables.push({ id: App.uniqueId("TONIC", P.consumables.map(c => c.id)), hud: "TON", hp: 10, mp: 5, price: 15, start: 0, sound: "MAGIC", use: "YOU DRINK A TONIC." });
            }) }, "+ Add consumable")),
          h("div", { class: "card" }, h("h3", {}, "Battle loot"),
            h("div", { class: "row" }, "After a won battle, 1 in", App.num(P.loot.one_in, (P, v) => { P.loot.one_in = v; }, 1, 255), "chance of finding a",
              App.sel_(P.loot.item, cons.map(c => c.id), (P, v) => { P.loot.item = v; }))))));
  };

  // ------------------------------------------------------------------ sounds
  /* Sound effects are 8-bit samples at 13,300 Hz that the XGM2 driver mixes on
     the YM2612's DAC (PCM channels 2 and 3, with priorities).  Import any
     audio file, or make one with the layered synthesiser. */
  const WHERE = { PICKUP: "chests, keys, potions, buying", DOOR: "doors, stairs", MAGIC: "spells, inn", BUMP: "walking into walls",
    STEP: "every step", HURT: "taking damage", HIT: "hitting a monster", WIN: "level up, victory", MENU: "menu cursor" };
  const PRESETS = {
    "chime": { length: 0.45, peak: 0.8, layers: [{ wave: "sine", f0: 1046, attack: 0.002, decay: 0.09, gain: 1 }, { wave: "sine", f0: 1318, attack: 0.002, decay: 0.09, delay: 0.055, gain: 1 }, { wave: "sine", f0: 1568, attack: 0.002, decay: 0.09, delay: 0.11, gain: 1 }] },
    "thud": { length: 0.25, peak: 0.85, layers: [{ wave: "sine", f0: 95, f1: 38, attack: 0.002, decay: 0.07, gain: 1 }, { wave: "noise", lp: 900, attack: 0.001, decay: 0.03, gain: 1.6 }] },
    "click": { length: 0.05, peak: 0.6, layers: [{ wave: "sine", f0: 1320, attack: 0.001, decay: 0.012, gain: 0.7 }, { wave: "sine", f0: 2640, attack: 0.001, decay: 0.012, gain: 0.3 }] },
    "zap": { length: 0.35, peak: 0.85, layers: [{ wave: "square", f0: 1400, f1: 180, attack: 0.002, decay: 0.12, lp: 3000, gain: 1 }] },
    "sparkle": { length: 0.65, peak: 0.85, layers: [{ wave: "sine", f0: 330, f1: 1320, attack: 0.08, hold: 0.17, decay: 0.18, trem: 18, gain: 1 }, { wave: "sine", f0: 495, f1: 1980, attack: 0.08, hold: 0.17, decay: 0.18, trem: 18, gain: 0.6 }] },
    "whoosh": { length: 0.4, peak: 0.85, layers: [{ wave: "noise", hp: 900, lp: 4500, attack: 0.2, decay: 0.08, gain: 1 }] },
    "growl": { length: 0.6, peak: 0.9, layers: [{ wave: "saw", f0: 90, f1: 60, attack: 0.02, hold: 0.2, decay: 0.15, lp: 900, trem: 22, gain: 1 }, { wave: "noise", lp: 600, attack: 0.02, decay: 0.2, gain: 0.5 }] },
    "fanfare": { length: 0.7, peak: 0.85, layers: [523, 659, 784, 1046].map((f, i) => ({ wave: "square", f0: f, attack: 0.003, decay: 0.12, delay: i * 0.07, lp: 2500, gain: 0.6 })) },
  };
  const LAYER = { wave: "sine", f0: 440, f1: 0, attack: 0.002, hold: 0, decay: 0.1, delay: 0, gain: 1, lp: 0, hp: 0, trem: 0 };
  function wave(cv, pcm) {
    const c = cv.getContext("2d"), W = cv.width, H = cv.height;
    c.fillStyle = "#0c0f14"; c.fillRect(0, 0, W, H);
    c.strokeStyle = "#1f2633"; c.beginPath(); c.moveTo(0, H / 2 + .5); c.lineTo(W, H / 2 + .5); c.stroke();
    c.fillStyle = "#e0a84f";
    const n = pcm.length;
    for (let x = 0; x < W; x++) {
      let lo = 0, hi = 0;
      for (let i = Math.floor(x / W * n); i < Math.floor((x + 1) / W * n); i++) { const v = (pcm[i] << 24) >> 24; lo = Math.min(lo, v); hi = Math.max(hi, v); }
      c.fillRect(x, H / 2 - hi / 128 * H / 2, 1, Math.max(1, (hi - lo) / 128 * H / 2));
    }
  }
  App.tabs.sounds = function () {
    const P = App.P, si = Math.min(App.sel.sound || 0, P.sounds.length - 1), S = P.sounds[si];
    App.sel.sound = si;
    const NFIX = LAY.sfx_engine.length;
    const setPCM = (i, floats) => App.commit(P => { P.sounds[i].pcm = DCC.b64.enc(Snd.toPCM(floats)); });
    const list = App.list(P.sounds, si, i => { App.sel.sound = i; App.render(); }, [
      h("button", { class: "small", disabled: P.sounds.length >= LAY.limits.sfx || null, onclick: () => App.commit(P => {
        const rc = App.deep(PRESETS.zap);
        P.sounds.push({ id: App.uniqueId("ZAP", P.sounds.map(s => s.id)), channel: 2, priority: 8, synth: rc, pcm: DCC.b64.enc(Snd.toPCM(Snd.synth(rc))) });
        App.sel.sound = P.sounds.length - 1;
      }) }, "+ New"),
      h("button", { class: "small danger", disabled: si < NFIX || null, onclick: () => {
        const u = App.usage("sound", S.id); if (u.length) return toast(`${S.id} is used by ${u.join(", ")}`, "bad");
        App.commit(P => { P.sounds.splice(si, 1); App.sel.sound = Math.max(0, si - 1); });
      } }, "Delete")],
      (s, i) => [h("button", { class: "small primary", title: "Play", onclick: e => { e.stopPropagation(); Snd.playSfx(s); } }, "▶"),
        h("div", { class: "nm" }, s.id, h("div", { class: "sub" }, (i < NFIX ? WHERE[s.id] || "" : (App.usage("sound", s.id).join(", ") || "unused")) + ` · ${(DCC.soundPCM(s).length / Snd.PCM_RATE).toFixed(2)} s`))]);
    if (!S) return h("div", {}, h("h2", {}, "Sound effects"), list);
    const pcm = DCC.soundPCM(S);
    const cv = h("canvas", { width: 640, height: 90, style: { width: "100%", height: "90px", borderRadius: "4px" } });
    setTimeout(() => wave(cv, pcm));
    const file = h("input", { type: "file", accept: "audio/*,.wav,.mp3,.ogg", style: "display:none", onchange: async e => {
      const f = e.target.files[0]; if (!f) return; e.target.value = "";
      try {
        let x = await Snd.importAudio(f);
        if (x.length > 65280) { x = x.subarray(0, 65280); toast("Trimmed to 4.9 seconds"); }
        App.commit(P => { const s = P.sounds[si]; s.pcm = DCC.b64.enc(Snd.toPCM(x)); delete s.synth; });
      } catch (er) { toast("Could not read that audio file", "bad"); }
    } });
    const rc = S.synth;
    const upRc = fn => App.commit(P => { const s = P.sounds[si]; fn(s.synth); s.pcm = DCC.b64.enc(Snd.toPCM(Snd.synth(s.synth))); });
    const numIn = (v, set, min, max, step, w) => h("input", { type: "number", value: v, min, max, step: step || 1, style: { width: (w || 64) + "px" }, onchange: e => { let x = parseFloat(e.target.value); if (isNaN(x)) x = min; x = Math.max(min, Math.min(max, x)); upRc(r => set(r, x)); } });
    let synthCard;
    if (rc) {
      synthCard = h("div", { class: "card" }, h("h3", {}, "Synthesiser"),
        h("div", { class: "row" }, h("label", {}, "length (s)"), numIn(rc.length, (r, v) => { r.length = v; }, 0.02, 4.9, 0.01),
          h("label", {}, "loudness"), numIn(rc.peak || 0.85, (r, v) => { r.peak = v; }, 0.1, 0.93, 0.01),
          h("label", {}, "drive"), numIn(rc.drive || 2.2, (r, v) => { r.drive = v; }, 0.5, 6, 0.1),
          h("span", { class: "grow" }), h("button", { class: "small", disabled: rc.layers.length >= 8 || null, onclick: () => upRc(r => { r.layers.push(App.deep(LAYER)); }) }, "+ layer")),
        h("table", { class: "grid", style: { marginTop: "8px" } },
          h("tr", {}, ["wave", "Hz from", "to (glide)", "attack s", "hold s", "decay s", "delay s", "gain", "low-pass", "high-pass", "tremolo Hz", ""].map(t => h("th", {}, t))),
          rc.layers.map((L, li) => h("tr", {},
            h("td", {}, h("select", { onchange: e => upRc(r => { r.layers[li].wave = e.target.value; }) }, ["sine", "square", "saw", "noise"].map(w => h("option", { value: w, selected: L.wave === w || null }, w)))),
            h("td", {}, numIn(L.f0 || 440, (r, v) => { r.layers[li].f0 = v; }, 20, 8000, 1)),
            h("td", {}, numIn(L.f1 || 0, (r, v) => { r.layers[li].f1 = v; }, 0, 8000, 1)),
            h("td", {}, numIn(L.attack || 0, (r, v) => { r.layers[li].attack = v; }, 0, 2, 0.001)),
            h("td", {}, numIn(L.hold || 0, (r, v) => { r.layers[li].hold = v; }, 0, 4, 0.01)),
            h("td", {}, numIn(L.decay || 0.1, (r, v) => { r.layers[li].decay = v; }, 0.001, 4, 0.005)),
            h("td", {}, numIn(L.delay || 0, (r, v) => { r.layers[li].delay = v; }, 0, 4, 0.005)),
            h("td", {}, numIn(L.gain === undefined ? 1 : L.gain, (r, v) => { r.layers[li].gain = v; }, 0, 4, 0.05)),
            h("td", {}, numIn(L.lp || 0, (r, v) => { r.layers[li].lp = v; }, 0, 6600, 10)),
            h("td", {}, numIn(L.hp || 0, (r, v) => { r.layers[li].hp = v; }, 0, 6600, 10)),
            h("td", {}, numIn(L.trem || 0, (r, v) => { r.layers[li].trem = v; }, 0, 60, 0.5)),
            h("td", {}, rc.layers.length > 1 ? h("button", { class: "small danger", onclick: () => upRc(r => { r.layers.splice(li, 1); }) }, "✕") : null)))),
        h("div", { class: "hint", style: { marginTop: "6px" } }, "Each layer is a wave with a pitch glide, an envelope (attack, hold, then an exponential decay), filters and tremolo; the mix is normalised and gently saturated, as the game's own effects were made. 0 = off for glide and filters."));
    } else synthCard = h("div", { class: "card" }, h("h3", {}, "Synthesiser"),
      h("div", { class: "hint", style: { marginBottom: "8px" } }, "This sound is a recorded sample. Start from a preset to design one instead (it replaces the sample):"),
      h("div", { class: "row" }, Object.keys(PRESETS).map(k => h("button", { class: "small", onclick: () => App.commit(P => { const s = P.sounds[si]; s.synth = App.deep(PRESETS[k]); s.pcm = DCC.b64.enc(Snd.toPCM(Snd.synth(s.synth))); }) }, k))));
    return h("div", {},
      h("h2", {}, "Sound effects"),
      h("div", { class: "split" },
        h("div", {}, list, h("div", { class: "hint", style: { marginTop: "6px" } }, `${P.sounds.length}/${LAY.limits.sfx}. The first ${NFIX} are the engine's own; add more for events (SOUND) and items.`)),
        h("div", {},
          h("div", { class: "card" }, h("h3", {}, S.id),
            h("div", { class: "row", style: { marginBottom: "8px" } },
              h("button", { class: "primary", onclick: () => Snd.playSfx(S) }, "▶ Play"),
              si >= NFIX ? [h("label", {}, "Name"), h("input", { type: "text", value: S.id, style: { width: "100px" }, onchange: e => {
                const v = App.uniqueId(e.target.value, P.sounds.filter(x => x !== S).map(x => x.id));
                App.commit(P => { App.renameRefs(P, "sound", S.id, v); P.sounds[si].id = v; });
              } })] : h("span", { class: "hint" }, WHERE[S.id] || ""),
              h("label", {}, "PCM channel"), App.sel_(S.channel, [[2, "2 (most effects)"], [3, "3 (steps, menu)"]], (P, v) => { P.sounds[si].channel = v; }, { num: true }),
              h("label", {}, "priority"), App.num(S.priority, (P, v) => { P.sounds[si].priority = v; }, 0, 15)),
            cv,
            h("div", { class: "row", style: { marginTop: "8px" } },
              h("button", { class: "small", onclick: () => file.click() }, "Import audio…"), file,
              h("button", { class: "small", onclick: () => App.download(Snd.wav(pcm), S.id.toLowerCase() + ".wav", "audio/wav") }, "Export WAV"),
              rc ? h("button", { class: "small", onclick: () => App.commit(P => { delete P.sounds[si].synth; }) }, "Keep as a sample") : null,
              h("span", { class: "hint" }, `${(pcm.length / Snd.PCM_RATE).toFixed(2)} s · ${pcm.length} bytes · 13,300 Hz, 8-bit. On a channel a new effect replaces the playing one only at equal or higher priority; the music keeps playing.`))),
          synthCard)));
  };
})();
