/* gpgx.js: Genesis Plus GX (WebAssembly build, see ../../emu) run from JS.
   GPGX.create(wasmBytes) -> { load(romU8), frame(p1, p2), image(), audio(),
   sampleRate, fps, sram(), setSram(u8), saveState(), loadState(u8), reset() }
   The core asks for no files: the WASI imports below are stubs that answer
   "no such file", plus a clock and printf to the console. */
(function (root) {
  "use strict";
  const ENOENT = 44, EBADF = 8, ENOSYS = 52;

  function wasi(getMem) {
    const dv = () => new DataView(getMem().buffer);
    const u8 = () => new Uint8Array(getMem().buffer);
    let line = "";
    return {
      fd_write(fd, iovs, n, nw) {
        const d = dv(); let total = 0;
        for (let i = 0; i < n; i++) {
          const p = d.getUint32(iovs + i * 8, true), l = d.getUint32(iovs + i * 8 + 4, true);
          if (fd === 1 || fd === 2) {
            line += new TextDecoder().decode(u8().subarray(p, p + l));
            let k; while ((k = line.indexOf("\n")) >= 0) { if (root.GPGX_LOG) console.log("[gpgx]", line.slice(0, k)); line = line.slice(k + 1); }
          }
          total += l;
        }
        d.setUint32(nw, total, true); return 0;
      },
      fd_read: () => EBADF, fd_close: () => 0, fd_seek: () => EBADF, fd_tell: () => EBADF,
      fd_sync: () => 0, fd_filestat_get: () => EBADF, fd_filestat_set_size: () => EBADF,
      fd_fdstat_get(fd, p) {
        if (fd > 2) return EBADF;
        const d = dv(); d.setUint8(p, fd === 0 ? 2 : 2); d.setUint16(p + 2, 0, true);
        d.setBigUint64(p + 8, 0n, true); d.setBigUint64(p + 16, 0n, true); return 0;
      },
      fd_fdstat_set_flags: () => ENOSYS, fd_prestat_get: () => EBADF, fd_prestat_dir_name: () => EBADF,
      fd_readdir: () => EBADF, fd_pread: () => EBADF, fd_pwrite: () => EBADF, fd_advise: () => 0, fd_allocate: () => ENOSYS,
      fd_datasync: () => 0, fd_renumber: () => EBADF, fd_filestat_set_times: () => ENOSYS,
      path_open: () => ENOENT, path_filestat_get: () => ENOENT, path_create_directory: () => ENOENT,
      path_unlink_file: () => ENOENT, path_remove_directory: () => ENOENT, path_rename: () => ENOENT,
      path_readlink: () => ENOENT, path_symlink: () => ENOENT, path_link: () => ENOENT, path_filestat_set_times: () => ENOENT,
      environ_sizes_get(c, s) { const d = dv(); d.setUint32(c, 0, true); d.setUint32(s, 0, true); return 0; },
      environ_get: () => 0,
      args_sizes_get(c, s) { const d = dv(); d.setUint32(c, 0, true); d.setUint32(s, 0, true); return 0; },
      args_get: () => 0,
      clock_time_get(id, prec, out) { dv().setBigUint64(out, BigInt(Math.round(performance.now() * 1e6)), true); return 0; },
      clock_res_get(id, out) { dv().setBigUint64(out, 1000n, true); return 0; },
      random_get(p, n) { const a = u8(); for (let i = 0; i < n; i++) a[p + i] = Math.random() * 256 | 0; return 0; },
      poll_oneoff: () => ENOSYS, sched_yield: () => 0,
      proc_exit(c) { throw new Error("gpgx exited " + c); }, proc_raise: () => ENOSYS,
      sock_accept: () => ENOSYS, sock_recv: () => ENOSYS, sock_send: () => ENOSYS, sock_shutdown: () => ENOSYS,
    };
  }

  async function create(bytes) {
    let mem;
    let crashed = null;
    const env = { address_error() { crashed = "the 68000 hit an address error (an odd-address word access): the ROM crashed"; } };
    const { instance } = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: wasi(() => mem), env });
    const X = instance.exports; mem = X.memory;
    X._initialize();
    const M = () => mem.buffer;
    const E = {
      exports: X,
      load(rom) {
        const p = X.gx_rom_alloc(rom.length);
        new Uint8Array(M(), p, rom.length).set(rom);
        E.crashed = null;
        if (!X.gx_start()) throw new Error("the emulator could not start this ROM");
        E.sampleRate = X.gx_sample_rate(); E.fps = X.gx_fps();
      },
      reset() { X.gx_reset(); },
      frame(p1, p2) {
        if (E.crashed) return;
        try { X.gx_frame(p1 >>> 0, (p2 || 0) >>> 0); }
        catch (e) { E.crashed = crashed || "the emulator stopped: " + e.message; }
      },
      crashed: null,
      /* the picture as RGB565 words: {w, h, px} (px is a view: copy it if kept) */
      image() { const w = X.gx_width(), h = X.gx_height(); return { w, h, px: new Uint16Array(M(), X.gx_video(), w * h) }; },
      /* this frame's sound: interleaved stereo int16 (a view) */
      audio() { return new Int16Array(M(), X.gx_audio(), X.gx_audio_frames() * 2); },
      sram() { const n = X.gx_sram_size(); return n ? new Uint8Array(M(), X.gx_sram(), n).slice() : null; },
      setSram(d) { const n = X.gx_sram_size(); if (n && d) new Uint8Array(M(), X.gx_sram(), n).set(d.subarray(0, n)); },
      saveState() {
        const n = X.gx_state_size(), p = X.gx_malloc(n);
        try { if (!X.gx_state_save(p, n)) return null; return new Uint8Array(M(), p, n).slice(); } finally { X.gx_free(p); }
      },
      loadState(d) {
        const p = X.gx_malloc(d.length);
        try { new Uint8Array(M(), p, d.length).set(d); return !!X.gx_state_load(p, d.length); } finally { X.gx_free(p); }
      },
    };
    return E;
  }
  /* libretro joypad bit numbers */
  const PAD = { b: 0, y: 1, select: 2, start: 3, up: 4, down: 5, left: 6, right: 7, a: 8, x: 9, l: 10, r: 11 };
  const api = { create, PAD };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.GPGX = api;
})(typeof window !== "undefined" ? window : globalThis);
