/* Sound in the editor: song previews (the song's YM2612 / PSG register
   writes, frame by frame, from DCC.renderSong, played through a small FM and
   SN76489 model), the sound effects' 13,300 Hz 8-bit samples, a layered
   synthesiser to make new effects (the original effects were made the same
   way), WAV import / export. */
(function (root) {
  "use strict";
  const RATE = 44100, FRAME = RATE / 60, PCM_RATE = 13300;
  const FM_CLOCK = 7670453, PSG_CLOCK = 3579545;
  let ctx = null, src = null, t0 = 0, dur = 0, loopLen = 0, loopAt = 0;
  const ac = () => { if (!ctx) ctx = new (root.AudioContext || root.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); return ctx; };

  // ---------------------------------------------------------------- SN76489
  class PSG {
    constructor(rate) {
      this.rate = rate; this.tone = [0, 0, 0]; this.vol = [15, 15, 15, 15]; this.noise = 0; this.latch = 0;
      this.cnt = [1, 1, 1, 1]; this.out = [1, 1, 1, 1]; this.lfsr = 0x8000;
      this.vt = []; let v = 0.3; for (let i = 0; i < 16; i++) { this.vt.push(i === 15 ? 0 : v); v *= 0.7943282; }
    }
    write(b) {
      if (b & 0x80) {
        this.latch = (b >> 4) & 7;
        const c = this.latch >> 1;
        if (this.latch & 1) this.vol[c] = b & 15;
        else if (c === 3) { this.noise = b & 7; this.lfsr = 0x8000; }
        else this.tone[c] = (this.tone[c] & 0x3F0) | (b & 15);
      } else {
        const c = this.latch >> 1;
        if (this.latch & 1) this.vol[c] = b & 15;
        else if (c < 3) this.tone[c] = (this.tone[c] & 15) | ((b & 0x3F) << 4);
      }
    }
    sample() {
      const step = PSG_CLOCK / 16 / this.rate;
      let s = 0;
      for (let c = 0; c < 3; c++) {
        const per = this.tone[c] || 1;
        this.cnt[c] -= step;
        while (this.cnt[c] <= 0) { this.cnt[c] += per; this.out[c] ^= 1; }
        if (this.tone[c] <= 1) this.out[c] = 1;
        s += this.out[c] ? this.vt[this.vol[c]] : -this.vt[this.vol[c]];
      }
      const r = this.noise & 3, per = r === 0 ? 16 : r === 1 ? 32 : r === 2 ? 64 : (this.tone[2] || 1);
      this.cnt[3] -= step;
      while (this.cnt[3] <= 0) {
        this.cnt[3] += per; this.out[3] ^= 1;
        if (this.out[3]) {
          const fb = (this.noise & 4) ? ((this.lfsr & 1) ^ ((this.lfsr >> 3) & 1)) : (this.lfsr & 1);
          this.lfsr = (this.lfsr >> 1) | (fb << 15);
        }
      }
      if (this.lfsr & 1) s += this.vt[this.vol[3]];
      return s;
    }
  }

  // ---------------------------------------------------------------- a small YM2612
  // 3 channels x 4 operators as the songs use them: algorithm, feedback,
  // MUL, TL, AR/D1R/D2R/SL/RR with key scaling, LFO vibrato, key on/off.
  const SIN = new Float32Array(4096); for (let i = 0; i < 4096; i++) SIN[i] = Math.sin(i / 4096 * 2 * Math.PI);
  const FB = [0, 1 / 32, 1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2];      /* x 2pi */
  const MULT = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const EG_STEP = 1 / 1024;                                     /* attenuation 0..1 = 0..96 dB */
  function rateInc(r) {                                          /* attenuation per sample at 44.1 kHz for an EG rate 0..63 */
    if (r <= 0) return 0;
    r = Math.min(63, r);
    const perEgCycle = r >= 48 ? (1 << ((r >> 2) - 12)) * (1 + (r & 3) / 4) : (1 + (r & 3) / 4) / (1 << (11 - (r >> 2)));
    return perEgCycle * EG_STEP * (FM_CLOCK / 144 / 3) / RATE;
  }
  class FMOp { constructor() { this.ph = 0; this.att = 1; this.st = 4; this.out = [0, 0]; } }
  class YM {
    constructor() {
      this.reg = [new Uint8Array(256), new Uint8Array(256)];
      this.ch = [0, 1, 2, 3, 4, 5].map(() => ({ op: [0, 1, 2, 3].map(() => new FMOp()), fb: [0, 0] }));
      this.lfoPh = 0;
    }
    write(port, r, v) {
      this.reg[port][r] = v;
      if (port === 0 && r === 0x28) {
        const c = (v & 3) + ((v & 4) ? 3 : 0);
        if ((v & 3) === 3) return;
        const C = this.ch[c];
        [0x10, 0x20, 0x40, 0x80].forEach((bit, i) => {            /* slot bits: S1 S2 S3 S4 */
          const o = C.op[i];
          if (v & bit) { if (o.st === 3 || o.st === 4) { o.st = 0; o.ph = 0; } }
          else if (o.st !== 4) o.st = 3;
        });
      }
    }
    sample() {
      const lfoOn = this.reg[0][0x22] & 8, lfoHz = [3.98, 5.56, 6.02, 6.37, 6.88, 9.63, 48.1, 72.2][this.reg[0][0x22] & 7];
      this.lfoPh = (this.lfoPh + lfoHz / RATE) % 1;
      const lfo = Math.sin(this.lfoPh * 2 * Math.PI);
      let mix = 0;
      for (let c = 0; c < 6; c++) {
        const port = c < 3 ? 0 : 1, k = c % 3, R = this.reg[port], C = this.ch[c];
        const fnum = ((R[0xA4 + k] & 7) << 8) | R[0xA0 + k], blk = (R[0xA4 + k] >> 3) & 7;
        if (!fnum || (c === 5 && this.reg[0][0x2B] & 0x80)) continue;     /* DAC on: no FM 6 */
        const fms = R[0xB4 + k] & 7, pan = R[0xB4 + k] & 0xC0;
        if (!pan) continue;
        const vib = lfoOn && fms ? Math.pow(2, lfo * [0, 3.4, 6.7, 10, 14, 20, 40, 80][fms] / 1200) : 1;
        const base = fnum * Math.pow(2, blk - 1) * (FM_CLOCK / 144) / (1 << 20) * vib;
        const kc = (blk << 2) | ((fnum >> 9) & 3);
        const alg = R[0xB0 + k] & 7, fb = (R[0xB0 + k] >> 3) & 7;
        const outs = [0, 0, 0, 0];
        const SL = [0, 2, 1, 3];                       /* register slots of S1 S2 S3 S4 */
        for (let i = 0; i < 4; i++) {
          const o = C.op[i], ri = SL[i] * 4 + k;
          const dtmul = R[0x30 + ri], tl = R[0x40 + ri] & 127, rsar = R[0x50 + ri], d1r = R[0x60 + ri] & 31, d2r = R[0x70 + ri] & 31, slrr = R[0x80 + ri];
          const ks = kc >> (3 - (rsar >> 6));
          const rate = x => x ? Math.min(63, 2 * x + ks) : 0;
          // envelope
          if (o.st === 0) {
            const r = rate(rsar & 31);
            if (r >= 62) o.att = 0; else o.att -= (o.att + 0.03) * rateInc(r) * 12;
            if (o.att <= 0) { o.att = 0; o.st = 1; }
          } else if (o.st === 1) {
            const sl = (slrr >> 4) === 15 ? 1 : (slrr >> 4) * 3 / 96;
            o.att += rateInc(rate(d1r)); if (o.att >= sl) { o.att = sl; o.st = 2; }
          } else if (o.st === 2) o.att = Math.min(1, o.att + rateInc(rate(d2r)));
          else if (o.st === 3) { o.att += rateInc(Math.min(63, 4 * (slrr & 15) + 2 + ks)); if (o.att >= 1) { o.att = 1; o.st = 4; } }
          const att = o.att * 96 + tl * 0.75;
          const amp = att >= 96 ? 0 : Math.pow(10, -att / 20);
          // modulation input
          let mod = 0;
          if (i === 0) mod = fb ? (C.fb[0] + C.fb[1]) * 0.5 * FB[fb] : 0;
          else {
            const o1 = outs[0], o2 = outs[1], o3 = outs[2];
            switch (alg) {
              case 0: mod = [0, o1, o2, o3][i]; break;
              case 1: mod = [0, 0, o1 + o2, o3][i]; break;
              case 2: mod = [0, 0, o2, o1 + o3][i]; break;
              case 3: mod = [0, o1, 0, o2 + o3][i]; break;
              case 4: mod = [0, o1, 0, o3][i]; break;
              case 5: mod = [0, o1, o1, o1][i]; break;
              case 6: mod = [0, o1, 0, 0][i]; break;
              default: mod = 0;
            }
            mod *= 2;
          }
          o.ph = (o.ph + base * MULT[dtmul & 15] / RATE) % 1;
          let p = o.ph + mod; p -= Math.floor(p);
          outs[i] = SIN[(p * 4096) | 0] * amp;
          if (i === 0) { C.fb[1] = C.fb[0]; C.fb[0] = outs[0]; }
        }
        const car = [[3], [3], [3], [3], [1, 3], [1, 2, 3], [1, 2, 3], [0, 1, 2, 3]][alg];
        let s = 0; for (const i of car) s += outs[i];
        mix += s * 0.26;
      }
      return mix;
    }
  }

  /* a song as audio: returns { buffer, loopStart, loopEnd } */
  function songBuffer(song, P) {
    const INST = {}; (P.instruments || []).forEach(i => { INST[i.id] = i; });
    const errs = [];
    const R = DCC.songFrames(song, INST, m => errs.push(m));
    if (!R) return null;
    const n = Math.ceil((R.frames.length + 1) * FRAME), out = new Float32Array(n);
    const ym = new YM(), psg = new PSG(RATE);
    /* PCM samples of a VGM song: one channel, as the driver plays them */
    const smp = (song.kind === "vgm" && song.samples || []).map(x => ({ d: DCC.b64.dec(x.d), step: (x.half ? 6650 : 13300) / RATE }));
    let cur = null, cpos = 0;
    const apply = f => {
      for (const [p, r, v] of f.ym) ym.write(p, r, v);
      for (const b of f.psg) psg.write(b);
      for (const id of f.pcm || []) { cur = id ? smp[id - 1] || null : null; cpos = 0; }
    };
    apply(R.init);
    let hp = 0, hpo = 0, pos = 0;
    R.frames.forEach((f, fi) => {
      apply(f);
      const end = Math.round((fi + 1) * FRAME);
      for (; pos < end; pos++) {
        let s = ym.sample() + psg.sample();
        if (cur) { const k = cpos | 0; if (k >= cur.d.length) cur = null; else { s += ((cur.d[k] << 24) >> 24) / 128 * 0.26; cpos += cur.step; } }
        const o = s - hp + 0.995 * hpo; hp = s; hpo = o;
        out[pos] = Math.max(-1, Math.min(1, o));
      }
    });
    const loopStart = R.loop ? Math.round(R.loopFrame * FRAME) / RATE : 0;
    return { data: out.subarray(0, pos), loop: R.loop, loopStart, seconds: pos / RATE };
  }

  function playData(data, rate, loop, onEnd, loopStart) {
    stop();
    const a = ac(), b = a.createBuffer(1, data.length, rate);
    b.copyToChannel(data, 0);
    src = a.createBufferSource(); src.buffer = b; src.loop = !!loop;
    if (loop && loopStart) { src.loopStart = loopStart; src.loopEnd = b.duration; }
    src.connect(a.destination);
    src.onended = () => { if (src && src.buffer === b) { src = null; if (onEnd) onEnd(); } };
    t0 = a.currentTime; dur = b.duration; loopLen = loop ? b.duration : 0; loopAt = loop ? loopStart || 0 : 0;
    src.start();
    return true;
  }
  function playSong(song, onEnd) {
    const r = songBuffer(song, App.P);
    if (!r) return false;
    return playData(r.data, RATE, r.loop, onEnd, r.loopStart);
  }
  function stop() { if (src) { const s = src; src = null; try { s.stop(); } catch (e) { } } }
  function position() {
    if (!src || !ctx) return null;
    const t = ctx.currentTime - t0;
    if (loopLen && t > loopLen) return loopAt + (t - loopLen) % (loopLen - loopAt || loopLen);
    return t > dur && !loopLen ? null : t;
  }

  // ---------------------------------------------------------------- effects
  const pcmOf = s => DCC.soundPCM(s);
  function pcmFloat(pcm) { const f = new Float32Array(pcm.length); for (let i = 0; i < pcm.length; i++) f[i] = ((pcm[i] << 24) >> 24) / 128; return f; }
  function playSfx(s) { const pcm = pcmOf(s); if (pcm.length) playData(pcmFloat(pcm), PCM_RATE, false); }
  function toPCM(x) {                                  /* floats -> 8-bit signed, padded to 256 */
    const n = Math.ceil(x.length / 256) * 256 || 256, o = new Uint8Array(n);
    for (let i = 0; i < x.length; i++) o[i] = Math.max(-128, Math.min(127, Math.round(x[i] * 127))) & 255;
    return o;
  }
  /* the layered synthesiser: { length, peak, drive, layers: [{ wave, f0, f1, attack, hold, decay, delay, gain, lp, hp, trem }] } */
  function synth(rc) {
    const N = Math.max(1, Math.round((rc.length || 0.3) * PCM_RATE)), out = new Float64Array(N);
    let seed = 1234;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };
    for (const L of rc.layers || []) {
      const d0 = Math.round((L.delay || 0) * PCM_RATE);
      let ph = 0, lpA = 0, hpA = 0, hpIn = 0;
      const lpk = L.lp ? 1 - Math.exp(-2 * Math.PI * L.lp / PCM_RATE) : 1;
      const hpk = L.hp ? Math.exp(-2 * Math.PI * L.hp / PCM_RATE) : 0;
      const len = N - d0;
      for (let i = 0; i < len; i++) {
        const t = i / PCM_RATE, u = len > 1 ? i / (len - 1) : 0;
        const f = L.f1 && L.f0 ? L.f0 * Math.pow(L.f1 / L.f0, u) : (L.f0 || 440);
        ph += f / PCM_RATE; ph -= Math.floor(ph);
        let v;
        switch (L.wave) {
          case "square": v = ph < 0.5 ? 1 : -1; break;
          case "saw": v = 2 * ph - 1; break;
          case "noise": v = rnd(); break;
          default: v = Math.sin(2 * Math.PI * ph);
        }
        lpA += (v - lpA) * lpk; v = lpA;
        if (L.hp) { const o = v - hpIn + hpk * hpA; hpIn = v; hpA = o; v = o; }
        const a = L.attack ? Math.min(1, t / L.attack) : 1;
        const e = t < (L.attack || 0) + (L.hold || 0) ? 1 : Math.exp(-(t - (L.attack || 0) - (L.hold || 0)) / Math.max(0.001, L.decay || 0.1));
        const tr = L.trem ? 0.6 + 0.4 * Math.sin(2 * Math.PI * L.trem * t) : 1;
        out[d0 + i] += v * a * e * tr * (L.gain === undefined ? 1 : L.gain);
      }
    }
    // finish (mksfx.finish): fade, normalise, gentle saturation
    let mean = 0; for (const v of out) mean += v; mean /= N;
    const fade = Math.min(N, Math.round(0.01 * PCM_RATE));
    for (let i = 0; i < N; i++) { out[i] -= mean; if (i >= N - fade) out[i] *= (N - i) / fade; }
    let m = 0; for (const v of out) m = Math.max(m, Math.abs(v));
    const drive = rc.drive || 2.2, peak = Math.min(0.99, (rc.peak || 0.85) + 0.06);
    const res = new Float32Array(N);
    if (m) for (let i = 0; i < N; i++) res[i] = Math.tanh(drive * out[i] / m) / Math.tanh(drive) * peak;
    return res;
  }
  /* any audio file -> 13,300 Hz mono floats */
  async function importAudio(file) {
    const buf = await file.arrayBuffer();
    const a = ac(), dec = await a.decodeAudioData(buf);
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(dec.duration * PCM_RATE)), PCM_RATE);
    const s = off.createBufferSource(); s.buffer = dec; s.connect(off.destination); s.start();
    const r = await off.startRendering();
    const x = r.getChannelData(0);
    let m = 0; for (const v of x) m = Math.max(m, Math.abs(v));
    if (m > 0) for (let i = 0; i < x.length; i++) x[i] = x[i] / m * 0.95;
    return x;
  }
  function wav(pcm) {                                   /* 8-bit signed -> 8-bit unsigned WAV */
    const n = pcm.length, b = new Uint8Array(44 + n), v = new DataView(b.buffer);
    const s = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    s(0, "RIFF"); v.setUint32(4, 36 + n, true); s(8, "WAVE"); s(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, PCM_RATE, true); v.setUint32(28, PCM_RATE, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, "data"); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) b[44 + i] = (pcm[i] + 128) & 255;
    return b;
  }

  root.Snd = { playSong, playSfx, stop, position, songBuffer, synth, toPCM, importAudio, wav, pcmFloat, PCM_RATE, playData };
})(typeof globalThis !== "undefined" ? globalThis : this);
