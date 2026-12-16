/* Music: songs for the XGM2 driver.  Each song has two voices of note text
   ("C#4:2 r:4 ...", ticks per note, edited as text or on a piano roll), played
   by FM instruments: a lead (with a softer echo on a third FM channel) and a
   bass, plus a PSG drum pattern.  The editor compiles them to XGM2. */
(function () {
  "use strict";
  const App = window.App, LAY = App.LAY;
  const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const ROLE_DOC = { TITLE: "title screen", BATTLE: "battles", BOSS: "boss battles", VICTORY: "victory jingle", GAMEOVER: "defeat", ENDING: "the ending" };
  const ui = { len: 2, playing: null, raf: 0 };
  const midiName = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);
  function parse(text) {
    const ev = [];
    for (const tok of DCC.voiceTokens(text)) {
      const [n, t] = tok.split(":"), ticks = parseInt(t, 10) || 1;
      ev.push({ midi: n === "r" ? null : DCC.parseNote(n), ticks });
    }
    return ev;
  }
  function serialize(ev) {
    const merged = [];
    for (const e of ev) {
      if (e.ticks <= 0) continue;
      const last = merged[merged.length - 1];
      if (e.midi === null && last && last.midi === null && last.ticks + e.ticks <= 255) last.ticks += e.ticks;
      else merged.push(Object.assign({}, e));
    }
    let out = [], t = 0;
    for (const e of merged) {
      if (t && t % 16 === 0) out.push("|");
      out.push((e.midi === null ? "r" : midiName(e.midi)) + ":" + e.ticks);
      t += e.ticks;
    }
    return out.join(" ");
  }
  const total = ev => ev.reduce((s, e) => s + e.ticks, 0);

  function roll(song, si) {
    const voices = [parse(song.melody), parse(song.bass)], V = App.sel.voice || 0;
    const all = voices.flat().filter(e => e.midi !== null).map(e => e.midi);
    const lo = Math.max(45, Math.min(...all, 60) - 3), hi = Math.min(107, Math.max(...all, 72) + 3);
    const TW = 8, RH = 7, len = Math.max(total(voices[0]), total(voices[1])) + 32, LW = 34;
    const cv = h("canvas", { class: "roll", width: LW + len * TW, height: (hi - lo + 1) * RH });
    const ctx = cv.getContext("2d");
    function draw(playTick) {
      ctx.fillStyle = "#0c0f14"; ctx.fillRect(0, 0, cv.width, cv.height);
      for (let m = lo; m <= hi; m++) {
        const y = (hi - m) * RH;
        if ([1, 3, 6, 8, 10].includes(m % 12)) { ctx.fillStyle = "#11151c"; ctx.fillRect(LW, y, cv.width, RH); }
        if (m % 12 === 0) { ctx.fillStyle = "#98a0b0"; ctx.font = "9px system-ui"; ctx.fillText(midiName(m), 2, y + RH); ctx.fillStyle = "#1f2633"; ctx.fillRect(LW, y + RH - 1, cv.width, 1); }
      }
      for (let t = 0; t < len; t++) { ctx.fillStyle = t % 16 === 0 ? "#3a4457" : t % 4 === 0 ? "#222a37" : "#161b24"; ctx.fillRect(LW + t * TW, 0, 1, cv.height); }
      [1 - V, V].forEach(v => {
        let t = 0;
        for (const e of voices[v]) {
          if (e.midi !== null && e.midi >= lo && e.midi <= hi) {
            ctx.fillStyle = v === 0 ? (v === V ? "#e0a84f" : "#e0a84f55") : (v === V ? "#6fa8dc" : "#6fa8dc55");
            ctx.fillRect(LW + t * TW + 1, (hi - e.midi) * RH + 1, e.ticks * TW - 2, RH - 1);
          }
          t += e.ticks;
        }
        if (v === V) { ctx.fillStyle = "#e6e1d3"; ctx.fillRect(LW + t * TW, 0, 2, cv.height); }
      });
      if (playTick != null) { ctx.fillStyle = "#e0675a"; ctx.fillRect(LW + playTick * TW, 0, 2, cv.height); }
    }
    draw();
    cv.onpointerdown = e => {
      const r = cv.getBoundingClientRect();
      const t = Math.floor(((e.clientX - r.left) * cv.width / r.width - LW) / TW), m = hi - Math.floor((e.clientY - r.top) * cv.height / r.height / RH);
      if (t < 0 || m < lo || m > hi) return;
      const ev = voices[V].map(x => Object.assign({}, x));
      let start = 0, k = 0;
      while (k < ev.length && start + ev[k].ticks <= t) { start += ev[k].ticks; k++; }
      if (k === ev.length) { if (t > start) ev.push({ midi: null, ticks: t - start }); ev.push({ midi: m, ticks: ui.len }); }
      else if (ev[k].midi !== null) { if (e.shiftKey) ev[k].midi = m; else ev[k].midi = null; }
      else {
        const rest = ev[k], before = t - start, n = Math.min(ui.len, rest.ticks - before), after = rest.ticks - before - n;
        ev.splice(k, 1, ...[before ? { midi: null, ticks: before } : null, { midi: m, ticks: n }, after ? { midi: null, ticks: after } : null].filter(Boolean));
      }
      const txt = serialize(ev);
      App.commit(P => { P.songs[si][V === 0 ? "melody" : "bass"] = txt; });
    };
    cv.draw = draw;
    return cv;
  }

  App.tabs.music = function () {
    const P = App.P, si = Math.min(App.sel.song, P.songs.length - 1), S = P.songs[si];
    App.sel.song = si;
    cancelAnimationFrame(ui.raf);
    const roles = Object.entries(P.music);
    const list = App.list(P.songs, si, i => { App.sel.song = i; Snd.stop(); App.render(); }, [
      h("button", { class: "small", disabled: P.songs.length >= LAY.limits.songs || null, onclick: () => App.commit(P => { P.songs.push({ id: App.uniqueId("SONG", P.songs.map(s => s.id)), tempo: 8, loop: true, melody: "C4:4 E4:4 G4:4 C5:4", bass: "C3:8 G3:8", drums: "k...h...s...h...", lead: P.instruments[0].id, bass_inst: (P.instruments[1] || P.instruments[0]).id, echo: true }); App.sel.song = P.songs.length - 1; }) }, "+ New"),
      h("button", { class: "small", disabled: P.songs.length >= LAY.limits.songs || null, onclick: () => App.commit(P => { const c = App.deep(P.songs[si]); c.id = App.uniqueId(c.id, P.songs.map(s => s.id)); P.songs.splice(si + 1, 0, c); App.sel.song = si + 1; }) }, "Duplicate"),
      h("button", { class: "small danger", disabled: P.songs.length <= 1 || null, onclick: () => {
        const u = App.usage("song", S.id); if (u.length) return toast(`${S.id} is used by ${u.join(", ")}`, "bad");
        App.commit(P => { P.songs.splice(si, 1); App.sel.song = Math.max(0, si - 1); });
      } }, "Delete"),
      h("button", { class: "small", title: "A .vgm or .vgz file of Genesis music (YM2612 + PSG)", onclick: () => vgmFile(null) }, "Import VGM…")],
      s => [h("div", { class: "nm" }, s.id, h("div", { class: "sub" }, (s.kind === "vgm" ? "VGM · " : "") + (App.usage("song", s.id).join(", ") || "unused")))]);
    const rolesCard = h("div", { class: "card", style: { marginTop: "12px" } }, h("h3", {}, "Songs the game plays"),
      h("div", { class: "form" }, roles.map(([r, s]) => App.field(ROLE_DOC[r] || r, App.sel_(s, P.songs.map(x => x.id), (P, v) => { P.music[r] = v; })))),
      h("div", { class: "hint", style: { marginTop: "6px" } }, "Each level picks its own song in Levels."));
    if (S.kind === "vgm") return h("div", {}, h("h2", {}, "Music"), h("div", { class: "split" }, h("div", {}, list, rolesCard), h("div", {}, vgmCard(S, si))));
    const voices = [parse(S.melody), parse(S.bass)], tm = total(voices[0]), tb = total(voices[1]);
    const secs = (Math.max(tm, tb) * S.tempo / 60).toFixed(1);
    const rl = roll(S, si);
    const play = () => {
      const r = Snd.playSong(S, () => { cancelAnimationFrame(ui.raf); rl.draw(); });
      if (!r) return toast("Fix the notes first", "bad");
      const tick = () => { const p = Snd.position(); if (p === null) return rl.draw(); rl.draw(Math.floor(p * 60 / S.tempo)); ui.raf = requestAnimationFrame(tick); };
      cancelAnimationFrame(ui.raf); ui.raf = requestAnimationFrame(tick);
    };
    const voiceEd = (v, key, label) => {
      const st = h("div", { class: "hint" });
      const chk = txt => { const errs = []; DCC.compileVoice(txt, S.loop, label, m => errs.push(m)); st.textContent = errs[0] || `${total(parse(txt))} ticks`; st.style.color = errs.length ? "var(--bad)" : ""; };
      const ta = h("textarea", { rows: 3, value: S[key], oninput: e => chk(e.target.value), onchange: e => App.commit(P => { P.songs[si][key] = e.target.value.trim(); }) });
      chk(S[key]);
      const tr = d => App.commit(P => { P.songs[si][key] = serialize(parse(P.songs[si][key]).map(e => ({ midi: e.midi === null ? null : Math.max(45, Math.min(107, e.midi + d)), ticks: e.ticks }))); });
      return h("div", { class: "voice" },
        h("div", { class: "row" }, h("button", { class: "small" + ((App.sel.voice || 0) === v ? " primary" : ""), onclick: () => { App.sel.voice = v; App.render(); } }, (App.sel.voice || 0) === v ? "editing on the roll" : "edit on the roll"),
          h("b", { style: { color: v ? "var(--info)" : "var(--accent)" } }, label), h("span", { class: "grow" }),
          h("span", { class: "hint" }, "transpose"), [-12, -1, 1, 12].map(d => h("button", { class: "small", onclick: () => tr(d) }, (d > 0 ? "+" : "") + d))),
        ta, st);
    };
    return h("div", {},
      h("h2", {}, "Music"),
      h("div", { class: "split" },
        h("div", {}, list,
          h("div", { class: "card", style: { marginTop: "12px" } }, h("h3", {}, "Songs the game plays"),
            h("div", { class: "form" }, roles.map(([r, s]) => App.field(ROLE_DOC[r] || r, App.sel_(s, P.songs.map(x => x.id), (P, v) => { P.music[r] = v; })))),
            h("div", { class: "hint", style: { marginTop: "6px" } }, "Each level picks its own song in Levels."))),
        h("div", {},
          h("div", { class: "card" },
            h("div", { class: "row" },
              h("button", { class: "primary", onclick: play }, "▶ Play"), h("button", { onclick: () => { Snd.stop(); cancelAnimationFrame(ui.raf); rl.draw(); } }, "■ Stop"),
              h("span", { class: "sep" }),
              h("label", {}, "Name"), h("input", { type: "text", value: S.id, style: { width: "110px" }, onchange: e => {
                const v = App.uniqueId(e.target.value, P.songs.filter((_, i) => i !== si).map(s => s.id));
                App.commit(P => { App.renameRefs(P, "song", S.id, v); P.songs[si].id = v; });
              } }),
              h("label", {}, "Frames per tick"), App.num(S.tempo, (P, v) => { P.songs[si].tempo = v; }, 1, 255),
              App.check(S.loop, (P, v) => { P.songs[si].loop = v; }, "loops"),
              h("span", { class: "hint" }, `${secs} s · melody ${tm} / bass ${tb} ticks`),
              S.loop && tm !== tb ? h("button", { class: "small", onclick: () => App.commit(P => {
                const s = P.songs[si], d = tm - tb;
                if (d > 0) s.bass += ` r:${d}`; else s.melody += ` r:${-d}`;
              }) }, "Pad the shorter voice") : null),
            h("div", { class: "row", style: { margin: "10px 0 6px" } }, h("span", { class: "hint" }, "Click the roll to add a note of"),
              [1, 2, 3, 4, 6, 8, 12, 16].map(n => h("button", { class: "small" + (ui.len === n ? " primary" : ""), onclick: () => { ui.len = n; App.render(); } }, n)),
              h("span", { class: "hint" }, "ticks · click a note to remove it · shift+click a note to move it to that pitch")),
            h("div", { class: "rollwrap" }, rl),
            voiceEd(0, "melody", "Melody (FM lead)"), voiceEd(1, "bass", "Bass (FM)"),
            h("div", { class: "hint", style: { marginTop: "8px" } }, "Notes are NAME+octave:ticks, e.g. C4:2, F#3:4, Bb4:8; r:4 is a rest; | is only for reading. Range A2 to B7. A tick lasts “frames per tick” sixtieths of a second.")),
          h("div", { class: "card" }, h("h3", {}, "Arrangement"),
            h("div", { class: "form" },
              ...App.field("Lead instrument", App.sel_(S.lead, P.instruments.map(i => i.id), (P, v) => { P.songs[si].lead = v; })),
              ...App.field("Bass instrument", App.sel_(S.bass_inst, P.instruments.map(i => i.id), (P, v) => { P.songs[si].bass_inst = v; })),
              ...App.field("Echo", App.check(S.echo !== false, (P, v) => { P.songs[si].echo = v; }, "a softer copy of the lead, 10 frames late, on the right (FM channel 3)")),
              ...App.field("Drums", h("div", {}, h("input", { type: "text", value: S.drums || "", maxlength: 32, class: "mono", style: { width: "260px" }, onchange: e => App.commit(P => { P.songs[si].drums = e.target.value.toLowerCase().replace(/[^ksh.]/g, "."); }) }),
                h("div", { class: "hint" }, "one step per tick, repeating: k kick, s snare, h hat, . rest (PSG); empty = no drums"))))),
          instrumentsCard())));
  };
  /* ---- VGM songs: imported register logs, played as they are */
  async function readVGM(file) {
    let u8 = new Uint8Array(await file.arrayBuffer());
    if (u8[0] === 0x1F && u8[1] === 0x8B) {                     // .vgz
      const ds = new DecompressionStream("gzip");
      u8 = new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer());
    }
    return DCC.parseVGM(u8);
  }
  /* import into a new song, or into song index `into` */
  function vgmFile(into) {
    const inp = h("input", { type: "file", accept: ".vgm,.vgz,audio/x-vgm", onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      let v;
      try { v = await readVGM(f); } catch (er) { return toast(`Could not read ${f.name}: ${er.message}`, "bad"); }
      if (!v.info.ym && !v.info.psg) return toast("That VGM has no YM2612 or PSG music (it is for another chip)", "bad");
      if (v.frames.length > 60 * 600) return toast("That VGM is longer than 10 minutes", "bad");
      const P = App.P;
      if (into === null && P.songs.length >= LAY.limits.songs) return toast(`At most ${LAY.limits.songs} songs: delete one, or select a VGM song and use Replace`, "bad");
      const base = (v.info.gd3 || f.name.replace(/\.(vgm|vgz)$/i, "")).toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 12) || "VGM";
      App.commit(P => {
        const song = { kind: "vgm", data: DCC.packFrames(v.frames), loopFrame: v.loopFrame, loop: v.loopFrame >= 0, source: f.name, title: v.info.gd3 || "", samples: v.samples };
        if (into === null) { song.id = App.uniqueId(base, P.songs.map(s => s.id)); P.songs.push(song); App.sel.song = P.songs.length - 1; }
        else { const old = P.songs[into]; P.songs[into] = Object.assign({ id: old.id }, song); }
      });
      const notes = [];
      if (v.info.dac) notes.push(`${v.info.dac} PCM sample${v.info.dac > 1 ? "s" : ""} (${(v.info.pcmBytes / 1024).toFixed(1)} KiB)`);
      if (v.info.lost) notes.push(`${v.info.lost} more samples were left out (at most 123 per song)`);
      if (v.info.other) notes.push("it writes to other chips, which were left out");
      toast(`Imported ${f.name}: ${v.seconds.toFixed(1)} s` + (v.loopFrame >= 0 ? `, loops from ${(v.loopFrame / 60).toFixed(1)} s` : ", no loop") + (notes.length ? "; " + notes.join("; ") : ""));
    } });
    inp.click();
  }
  function vgmCard(S, si) {
    const P = App.P;
    const frames = DCC.unpackFrames(S.data || ""), secs = frames.length / 60;
    let size = 0; try { size = DCC.songXGC(S, {}, () => {}).length; } catch (e) { }
    const used = new Set(); let psg = false;
    let pcm = false;
    for (const f of frames) { for (const [p, r] of f.ym) if (r >= 0xA0 && r < 0xA8 && (r & 3) !== 3) used.add((r & 3) + 3 * p); if (f.psg.length) psg = true; if (f.pcm.length) pcm = true; }
    const smp = S.samples || [], smpBytes = smp.reduce((a, x) => a + Math.ceil(DCC.b64.dec(x.d).length / 256) * 256, 0);
    const bar = h("div", { style: { height: "8px", background: "#1f2633", borderRadius: "4px", position: "relative", margin: "10px 0" } },
      S.loopFrame >= 0 ? h("div", { title: "loop section", style: { position: "absolute", left: (S.loopFrame / frames.length * 100) + "%", right: 0, top: 0, bottom: 0, background: S.loop ? "var(--accent)" : "#3a4457", borderRadius: "4px" } }) : null);
    const cur = h("div", { style: { position: "absolute", top: "-3px", width: "2px", height: "14px", background: "#e0675a", display: "none" } });
    bar.append(cur);
    const tick = () => { const p = Snd.position(); if (p === null) { cur.style.display = "none"; return; } cur.style.display = ""; cur.style.left = Math.min(100, p / secs * 100) + "%"; ui.raf = requestAnimationFrame(tick); };
    const play = () => { if (!Snd.playSong(S, () => { cur.style.display = "none"; })) return toast("This song can't be played", "bad"); cancelAnimationFrame(ui.raf); ui.raf = requestAnimationFrame(tick); };
    return h("div", { class: "card" },
      h("div", { class: "row" },
        h("button", { class: "primary", onclick: play }, "▶ Play"), h("button", { onclick: () => { Snd.stop(); cancelAnimationFrame(ui.raf); cur.style.display = "none"; } }, "■ Stop"),
        h("span", { class: "sep" }),
        h("label", {}, "Name"), h("input", { type: "text", value: S.id, style: { width: "120px" }, onchange: e => {
          const v = App.uniqueId(e.target.value, P.songs.filter((_, i) => i !== si).map(s => s.id));
          App.commit(P => { App.renameRefs(P, "song", S.id, v); P.songs[si].id = v; });
        } }),
        S.loopFrame >= 0 ? App.check(S.loop, (P, v) => { P.songs[si].loop = v; }, S.loopFrame ? `loops from ${(S.loopFrame / 60).toFixed(1)} s` : "loops from the start") : h("span", { class: "hint" }, "plays once (the VGM has no loop point)"),
        h("span", { class: "grow" }),
        h("button", { class: "small", onclick: () => vgmFile(si) }, "Replace with another VGM…")),
      bar,
      h("table", { class: "grid" },
        h("tr", {}, h("td", { class: "hint" }, "from"), h("td", {}, S.source || "a VGM file", S.title ? ` · ${S.title}` : "")),
        h("tr", {}, h("td", { class: "hint" }, "length"), h("td", {}, `${secs.toFixed(1)} s (${frames.length} frames at 60 Hz)`)),
        h("tr", {}, h("td", { class: "hint" }, "uses"), h("td", {}, `FM channels ${[...used].sort().map(c => c + 1).join(", ") || "none"}${psg ? " · PSG" : ""}${pcm ? " · PCM" : ""}`)),
        smp.length ? h("tr", {}, h("td", { class: "hint" }, "samples"), h("td", {}, `${smp.length} PCM sample${smp.length > 1 ? "s" : ""}, ${(smpBytes / 1024).toFixed(1)} KiB (${[[smp.filter(x => !x.half).length, "13.3"], [smp.filter(x => x.half).length, "6.65"]].filter(([n]) => n).map(([n, k]) => (n === smp.length ? "" : n + " ") + "at " + k + " kHz").join(", ")})`)) : null,
        h("tr", {}, h("td", { class: "hint" }, "in the ROM"), h("td", {}, `${(size / 1024).toFixed(1)} KiB of XGM2 data${smp.length ? ", samples included" : ""}`))),
      h("div", { class: "hint", style: { marginTop: "8px" } }, "An imported VGM is played as recorded: its YM2612 and PSG writes, frame by frame at 60 Hz, and its DAC samples (drums, voices), converted to XGM2 like SGDK's xgm2tool does. The XGM2 driver mixes 3 PCM channels: the music's samples play on the first, the sound effects on the other two, so both are heard. Notes and instruments can't be edited here; edit the music in a tracker (DefleMask, Furnace…) and import it again."));
  }

  /* FM instruments: algorithm, feedback and 4 operators (YM2612 registers) */
  const ALG_DOC = ["1→2→3→4 (one carrier, rich)", "(1+2)→3→4", "1+(2→3)→4", "(1→2)+3→4", "1→2 + 3→4 (two carriers)", "1→(2,3,4)", "1→2 + 3 + 4", "1+2+3+4 (organ)"];
  function instrumentsCard() {
    const P = App.P, ii = Math.min(App.sel.inst || 0, P.instruments.length - 1), I = P.instruments[ii];
    App.sel.inst = ii;
    const up = fn => App.commit(P => fn(P.instruments[ii]));
    const fieldNum = (v, set, min, max) => h("input", { type: "number", value: v, min, max, style: { width: "56px" }, onchange: e => { let x = parseInt(e.target.value, 10); if (isNaN(x)) x = min; up(I => set(I, Math.max(min, Math.min(max, x)))); } });
    const OPN = ["S1", "S3", "S2", "S4"];
    const rows = [
      ["multiple", o => o.dtmul & 15, (o, v) => { o.dtmul = (o.dtmul & 0x70) | v; }, 0, 15],
      ["detune", o => (o.dtmul >> 4) & 7, (o, v) => { o.dtmul = (o.dtmul & 15) | (v << 4); }, 0, 7],
      ["total level", o => o.tl, (o, v) => { o.tl = v; }, 0, 127],
      ["attack rate", o => o.rsar & 31, (o, v) => { o.rsar = (o.rsar & 0xC0) | v; }, 0, 31],
      ["key scaling", o => o.rsar >> 6, (o, v) => { o.rsar = (o.rsar & 31) | (v << 6); }, 0, 3],
      ["decay 1 rate", o => o.amd1r & 31, (o, v) => { o.amd1r = (o.amd1r & 0x80) | v; }, 0, 31],
      ["sustain level", o => o.d1lrr >> 4, (o, v) => { o.d1lrr = (o.d1lrr & 15) | (v << 4); }, 0, 15],
      ["decay 2 rate", o => o.d2r & 31, (o, v) => { o.d2r = v; }, 0, 31],
      ["release rate", o => o.d1lrr & 15, (o, v) => { o.d1lrr = (o.d1lrr & 0xF0) | v; }, 0, 15]];
    const carriers = [[3], [3], [3], [3], [1, 3], [1, 2, 3], [1, 2, 3], [0, 1, 2, 3]][I.alg].map(i => [0, 2, 1, 3][i]);   /* S-order -> register order */
    const test = () => Snd.playSong({ id: "TEST", tempo: 6, loop: false, melody: "C4:4 E4:4 G4:4 C5:12", bass: "C3:24", drums: "", lead: I.id, bass_inst: I.id, echo: false });
    return h("div", { class: "card" }, h("h3", {}, "FM instruments"),
      h("div", { class: "row", style: { marginBottom: "8px" } },
        P.instruments.map((x, i) => h("button", { class: "small" + (i === ii ? " primary" : ""), onclick: () => { App.sel.inst = i; App.render(); } }, x.id)),
        h("button", { class: "small", disabled: P.instruments.length >= 16 || null, onclick: () => App.commit(P => { const c = App.deep(I); c.id = App.uniqueId(I.id, P.instruments.map(x => x.id)); P.instruments.push(c); App.sel.inst = P.instruments.length - 1; }) }, "Duplicate"),
        h("button", { class: "small danger", disabled: P.instruments.length <= 1 || P.songs.some(s => s.lead === I.id || s.bass_inst === I.id) || null, title: "Only unused instruments can be deleted", onclick: () => App.commit(P => { P.instruments.splice(ii, 1); App.sel.inst = 0; }) }, "Delete"),
        h("span", { class: "grow" }), h("button", { class: "small primary", onclick: test }, "▶ Try it")),
      h("div", { class: "row", style: { marginBottom: "8px" } },
        h("label", {}, "Name"), h("input", { type: "text", value: I.id, style: { width: "90px" }, onchange: e => {
          const v = App.uniqueId(e.target.value, P.instruments.filter(x => x !== I).map(x => x.id));
          App.commit(P => { for (const s of P.songs) { if (s.lead === I.id) s.lead = v; if (s.bass_inst === I.id) s.bass_inst = v; } P.instruments[ii].id = v; });
        } }),
        h("label", {}, "algorithm"), h("select", { onchange: e => up(I => { I.alg = Number(e.target.value); }) }, ALG_DOC.map((d, k) => h("option", { value: k, selected: k === I.alg || null }, `${k}: ${d}`))),
        h("label", {}, "feedback (op 1)"), fieldNum(I.fb, (I, v) => { I.fb = v; }, 0, 7)),
      h("table", { class: "grid" },
        h("tr", {}, h("th", {}, ""), I.ops.map((o, k) => h("th", {}, `op ${OPN[k]}`, carriers.includes(k) ? h("span", { class: "hint" }, " carrier") : ""))),
        rows.map(([lbl, get, set, min, max]) => h("tr", {}, h("td", { class: "hint" }, lbl), I.ops.map((o, k) => h("td", {}, fieldNum(get(o), (I, v) => set(I.ops[k], v), min, max)))))),
      h("div", { class: "hint", style: { marginTop: "6px" } }, "The YM2612's own settings. Carriers make the sound (their total level is the loudness); the others modulate them (more level = brighter). Lower total level = louder. The editor's preview is an approximation of the chip; export a ROM to hear the real thing."));
  }
})();
