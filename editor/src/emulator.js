/* The built-in emulator: Genesis Plus GX compiled to WebAssembly (gpgx.js),
   run in an overlay over the editor. Keyboard, gamepads and on-screen touch
   buttons; sound through Web Audio; battery saves kept in this browser;
   one quick save-state slot. */
(function () {
  "use strict";
  const h = window.h, toast = window.toast;
  const B = GPGX.PAD;
  /* Genesis buttons on the RetroPad: A = Y, B = B, C = A */
  const BTN = { up: B.up, down: B.down, left: B.left, right: B.right, a: B.y, b: B.b, c: B.a, start: B.start, x: B.l, y: B.x, z: B.r, mode: B.select };
  const KEYS = {
    ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
    KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right",
    KeyZ: "a", KeyX: "b", KeyC: "c", KeyJ: "a", KeyK: "b", KeyL: "c",
    Enter: "start", Space: "start",
  };
  const DIRS = new Set(["up", "down", "left", "right"]);
  let core = null, coreP = null;

  /* the core is embedded gzipped (build.py); unpacked once, on first use */
  async function loadCore() {
    if (core) return core;
    if (!coreP) coreP = (async () => {
      const el = document.getElementById("gpgx-wasm");
      if (!el) throw new Error("this build has no emulator");
      const gz = Uint8Array.from(atob(el.textContent.trim()), c => c.charCodeAt(0));
      const ds = new DecompressionStream("gzip");
      const bytes = await new Response(new Blob([gz]).stream().pipeThrough(ds)).arrayBuffer();
      core = await GPGX.create(bytes);
      return core;
    })();
    try { return await coreP; } catch (e) { coreP = null; throw e; }
  }

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  };
  const b64 = { enc: u => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); },
                dec: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)) };

  let S = null;        // the open session

  /* open the player on a built ROM; `rebuild` makes a fresh ROM from the
     project (Restart with my edits); `name` is for the file and the saves */
  App.emulate = async (rom, name, rebuild) => {
    if (S) close();
    const ui = buildUI(name);
    document.body.append(ui.root);
    S = { ui, rom, name, rebuild, held: new Set(), touch: new Map(), tap: new Map(), paused: false, raf: 0, last: 0, acc: 0, ring: null, ctx: null, state: null, sramSaved: "" };
    startAudio();
    ui.msg.textContent = "Starting the emulator…";
    try { await loadCore(); } catch (e) { ui.msg.textContent = "The emulator could not start: " + e.message; return; }
    if (!S || S.ui !== ui) return;
    boot();
  };

  function boot() {
    const E = core;
    try { E.load(S.rom); } catch (e) { S.ui.msg.textContent = e.message; return; }
    /* battery save of this game, kept in this browser */
    const saved = store.get("dme-sram:" + S.name);
    if (saved) { try { E.setSram(b64.dec(saved)); } catch (e) { } }
    S.sramSaved = saved || "";
    S.ui.msg.textContent = "";
    S.last = performance.now(); S.acc = 0;
    S.ring && S.ring.clear();
    cancelAnimationFrame(S.raf);
    S.raf = requestAnimationFrame(loop);
    S.ui.canvas.focus({ preventScroll: true });
  }

  function saveSram() {
    if (!S || !core) return;
    const d = core.sram(); if (!d) return;
    let n = d.length; while (n > 0 && d[n - 1] === 0xFF) n--;
    const s = b64.enc(d.subarray(0, n));
    if (s !== S.sramSaved && store.set("dme-sram:" + S.name, s)) S.sramSaved = s;
  }

  /* ---- sound: a ring buffer filled by the emulator, drained by Web Audio */
  function startAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let ctx;
    try { ctx = new AC({ latencyHint: "interactive" }); } catch (e) { return; }
    const N = 1 << 15, L = new Float32Array(N), R = new Float32Array(N);
    const ring = { r: 0, w: 0, fill: () => (ring.w - ring.r + N) % N, clear() { ring.r = ring.w = 0; }, pos: 0 };
    const node = ctx.createScriptProcessor(1024, 0, 2), gain = ctx.createGain();
    node.onaudioprocess = ev => {
      const oL = ev.outputBuffer.getChannelData(0), oR = ev.outputBuffer.getChannelData(1);
      const step = (core && core.sampleRate || 44100) / ctx.sampleRate;
      for (let i = 0; i < oL.length; i++) {
        if (ring.fill() < 2) { oL[i] = oR[i] = 0; continue; }
        const k = ring.r, k2 = (k + 1) % N, f = ring.pos;
        oL[i] = L[k] + (L[k2] - L[k]) * f; oR[i] = R[k] + (R[k2] - R[k]) * f;
        ring.pos += step;
        while (ring.pos >= 1) { ring.pos -= 1; ring.r = (ring.r + 1) % N; }
      }
    };
    ring.push = a => {
      for (let i = 0; i < a.length; i += 2) {
        if (ring.fill() >= N - 1) break;
        L[ring.w] = a[i] / 32768; R[ring.w] = a[i + 1] / 32768; ring.w = (ring.w + 1) % N;
      }
    };
    gain.gain.value = S.muted ? 0 : 1;
    node.connect(gain); gain.connect(ctx.destination);
    S.ctx = ctx; S.ring = ring; S.gain = gain; S.node = node;
    ctx.resume && ctx.resume().catch(() => { });
  }

  /* ---- input */
  /* a press shorter than a frame still reaches the game: each press is held
     for at least 3 frames */
  const tapped = b => S && S.tap.set(b, 3);
  function padBits() {
    let m = 0;
    for (const [b, n] of S.tap) { m |= 1 << BTN[b]; if (n <= 1) S.tap.delete(b); else S.tap.set(b, n - 1); }
    for (const b of S.held) m |= 1 << BTN[b];
    for (const b of S.touch.values()) for (const x of b) m |= 1 << BTN[x];
    for (const gp of (navigator.getGamepads ? navigator.getGamepads() : [])) {
      if (!gp) continue;
      const p = i => gp.buttons[i] && gp.buttons[i].pressed, ax = gp.axes || [];
      /* standard mapping: bottom row X/A/B → A B C, Start, d-pad, left stick */
      if (p(2)) m |= 1 << BTN.a; if (p(0)) m |= 1 << BTN.b; if (p(1)) m |= 1 << BTN.c;
      if (p(3)) m |= 1 << BTN.y; if (p(4)) m |= 1 << BTN.x; if (p(5)) m |= 1 << BTN.z;
      if (p(9)) m |= 1 << BTN.start; if (p(8)) m |= 1 << BTN.mode;
      if (p(12) || ax[1] < -0.5) m |= 1 << BTN.up; if (p(13) || ax[1] > 0.5) m |= 1 << BTN.down;
      if (p(14) || ax[0] < -0.5) m |= 1 << BTN.left; if (p(15) || ax[0] > 0.5) m |= 1 << BTN.right;
      break;
    }
    return m;
  }
  function onKey(e) {
    if (!S) return;
    if (e.code === "Escape" && e.type === "keydown") { close(); e.preventDefault(); return; }
    if (e.type === "keydown" && !e.repeat) {
      if (e.code === "KeyP") { togglePause(); e.preventDefault(); return; }
      if (e.code === "F2") { saveState(); e.preventDefault(); return; }
      if (e.code === "F4") { loadState(); e.preventDefault(); return; }
    }
    const b = KEYS[e.code];
    if (!b || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    if (e.type === "keydown") { S.held.add(b); tapped(b); } else S.held.delete(b);
  }

  /* ---- the frame loop: real time, nudged by the sound buffer so it neither
     starves nor piles up */
  function loop(now) {
    if (!S) return;
    S.raf = requestAnimationFrame(loop);
    const E = core;
    if (S.paused || document.hidden || E.crashed) { S.last = now; if (E.crashed) showCrash(); return; }
    S.acc += Math.min(100, now - S.last) / 1000 * (E.fps || 60); S.last = now;
    let n = Math.floor(S.acc); S.acc -= n;
    if (S.ring && S.ctx.state === "running") {
      const fill = S.ring.fill(), per = (E.sampleRate || 44100) / (E.fps || 60);
      if (fill < per * 2) n++; else if (fill > per * 6 && n > 0) n--;
    }
    n = Math.min(n, 4);
    const pad = padBits();
    for (let i = 0; i < n; i++) { E.frame(pad, 0); if (S.ring) S.ring.push(E.audio()); }
    if (n) draw();
    if ((S.frames = (S.frames || 0) + n) % 300 < n) saveSram();
  }
  function draw() {
    const { w, h: hh, px } = core.image();
    if (!w) return;
    const c = S.ui.canvas;
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; S.img = c.getContext("2d").createImageData(w, hh); S.img32 = new Uint32Array(S.img.data.buffer); }
    const o = S.img32;
    for (let i = 0; i < px.length; i++) {
      const v = px[i], r = v >> 11, g = (v >> 5) & 63, b = v & 31;
      o[i] = 0xFF000000 | ((b << 3 | b >> 2) << 16) | ((g << 2 | g >> 4) << 8) | (r << 3 | r >> 2);
    }
    c.getContext("2d").putImageData(S.img, 0, 0);
  }
  function showCrash() {
    if (S.ui.msg.textContent) return;
    S.ui.msg.textContent = core.crashed + ". Reset to try again.";
  }

  function togglePause() {
    S.paused = !S.paused;
    S.ui.pause.textContent = S.paused ? "▶ Resume" : "❚❚ Pause";
    S.ui.root.classList.toggle("paused", S.paused);
    if (S.ctx) S.paused ? S.ctx.suspend() : S.ctx.resume();
    if (S.paused) saveSram();
  }
  function saveState() {
    const st = core && core.saveState();
    if (!st) return toast("Could not save the state", "bad");
    S.state = st; S.ui.load.disabled = false;
    toast("State saved (F4 or Load state to go back to it)");
  }
  function loadState() {
    if (!S.state) return;
    if (core.loadState(S.state)) { S.ring && S.ring.clear(); draw(); toast("State loaded"); }
    else toast("Could not load the state", "bad");
  }
  function close() {
    if (!S) return;
    saveSram();
    cancelAnimationFrame(S.raf);
    if (S.ctx) S.ctx.close().catch(() => { });
    if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    S.ui.root.remove();
    S = null;
  }
  App.closeEmulator = close;
  App.emuInfo = () => S && { frames: S.frames || 0, paused: S.paused, crashed: core && core.crashed, audio: S.ctx && S.ctx.state };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("keyup", onKey, true);
  window.addEventListener("blur", () => S && S.held.clear());
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveSram(); });
  window.addEventListener("pagehide", saveSram);

  /* ---- the overlay */
  function buildUI(name) {
    const canvas = h("canvas", { class: "screen", width: 320, height: 224, tabindex: 0 });
    const msg = h("div", { class: "emu-msg" });
    const btn = (label, title, fn) => h("button", { title, onclick: e => { fn(e); canvas.focus({ preventScroll: true }); } }, label);
    const pause = btn("❚❚ Pause", "Pause / resume (P)", togglePause);
    const load = btn("Load state", "Go back to the saved state (F4)", loadState); load.disabled = true;
    const mute = btn("🔊", "Sound on / off", () => {
      S.muted = !S.muted; mute.textContent = S.muted ? "🔇" : "🔊";
      if (S.gain) S.gain.gain.value = S.muted ? 0 : 1;
    });
    const screenBox = h("div", { class: "emu-screen" }, canvas, msg);
    const bar = h("div", { class: "emu-bar" },
      pause,
      btn("↺ Reset", "Reset the console", () => { S.ui.msg.textContent = ""; core.reset(); if (core.crashed) boot(); }),
      S_rebuild(btn),
      h("span", { class: "sep" }),
      btn("Save state", "Remember this moment (F2)", saveState), load,
      h("span", { class: "sep" }),
      mute,
      btn("⛶", "Full screen", () => { const el = screenBox; (document.fullscreenElement ? document.exitFullscreen() : (el.requestFullscreen ? el.requestFullscreen() : Promise.reject())).catch(() => toast("Full screen isn't allowed here", "bad")); }),
      btn("⤓ ROM", "Download this ROM (.bin)", () => App.download(S.rom, S.name + ".bin", "application/octet-stream")),
      h("span", { class: "grow" }),
      h("button", { class: "primary", title: "Close (Esc)", onclick: close }, "Close"));
    const keys = h("div", { class: "hint emu-keys" },
      "Arrows / WASD: D-pad · Z X C (or J K L): A B C · Enter: Start · P: pause · F2 / F4: save / load state · Esc: close · gamepads work too. ",
      "Battery saves are kept in this browser.");
    const root = h("div", { id: "emu", role: "dialog", "aria-label": "Emulator" },
      h("div", { class: "emu-box" },
        h("div", { class: "emu-title" }, h("b", {}, "Playing "), name + ".bin", h("span", { class: "hint" }, " · Genesis Plus GX")),
        bar, screenBox, touchPad(), keys));
    return { root, canvas, msg, pause, load };
  }
  function S_rebuild(btn) {
    return btn("⟳ Restart with my edits", "Build the ROM again from the project and restart", () => {
      if (!S.rebuild) return;
      const r = S.rebuild();
      if (!r) return;
      saveSram();
      S.rom = r; boot(); toast("Rebuilt and restarted");
    });
  }

  /* on-screen buttons (touch screens): slide a finger over the d-pad */
  function touchPad() {
    const dirs = h("div", { class: "emu-dpad" }, ...["up", "left", "right", "down"].map(d => h("span", { class: "d " + d })));
    const pad = h("div", { class: "emu-pad" },
      dirs,
      h("div", { class: "emu-mid" }, h("button", { "data-b": "start", class: "start" }, "START")),
      h("div", { class: "emu-abc" }, ...["a", "b", "c"].map(b => h("button", { "data-b": b, class: "abc " + b }, b.toUpperCase()))));
    const dpadAt = (e) => {
      const r = dirs.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      const out = [];
      if (Math.hypot(x, y) < 0.12) return out;
      const a = Math.atan2(y, x) * 180 / Math.PI;               // 8 directions
      if (a > -157.5 && a < -22.5) out.push("up");
      if (a > 22.5 && a < 157.5) out.push("down");
      if (a > 112.5 || a < -112.5) out.push("left");
      if (a > -67.5 && a < 67.5) out.push("right");
      return out;
    };
    const set = (e, v) => {
      if (!S) return;
      if (v) { S.touch.set(e.pointerId, v); v.forEach(tapped); } else S.touch.delete(e.pointerId);
      pad.querySelectorAll("[data-b]").forEach(b => b.classList.toggle("on", [...S.touch.values()].some(x => x.includes(b.dataset.b))));
      dirs.querySelectorAll(".d").forEach(d => d.classList.toggle("on", [...S.touch.values()].some(x => x.includes(d.classList[1]))));
    };
    const which = e => {
      if (dirs.contains(e.target)) return dpadAt(e);
      const b = e.target.closest && e.target.closest("[data-b]");
      return b ? [b.dataset.b] : null;
    };
    pad.addEventListener("pointerdown", e => {
      const v = which(e); if (!v) return;
      e.preventDefault(); pad.setPointerCapture(e.pointerId); set(e, v);
      if (S && S.ctx && S.ctx.state !== "running") S.ctx.resume().catch(() => { });
    });
    pad.addEventListener("pointermove", e => {
      if (!S || !S.touch.has(e.pointerId)) return;
      const r = dirs.getBoundingClientRect(), inD = e.clientX >= r.left - 20 && e.clientX <= r.right + 20 && e.clientY >= r.top - 20 && e.clientY <= r.bottom + 20;
      const cur = S.touch.get(e.pointerId);
      if (inD && (!cur.length || cur.some(b => DIRS.has(b)))) set(e, dpadAt(e));
    });
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) pad.addEventListener(t, e => set(e, null));
    pad.addEventListener("contextmenu", e => e.preventDefault());
    return pad;
  }
})();
