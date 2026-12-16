/* The first-person view, exactly as the engine draws it: a port of
   engine/src/render.c (the C reference of the 68000 kernels) walking the
   same data - the engine's camera-pose ray tables and the compiled content
   (cell kinds, texture blobs, sprites, scale tables).  Full detail: 128x96
   palette indices. */
(function (root) {
  "use strict";
  const W = 128, H = 96, HALF = 48, SKY_H = 48, TEX_W = 64, TEX_NONE = 0xFFFF, MAX_VIS = 16, VIS_R = 12, VIS_NEAR = 6;

  /* r: a compile result (r.blob, r.base, r.info), poses: the engine's pose banks (Uint8Array) */
  function render(r, LAY, poses, cx, cy, f, pose, li, opts) {
    opts = opts || {};
    const out = new Uint8Array(W * H);
    if (!r || !poses) return out;
    const B = r.blob, base = r.base, PT = LAY.pointers;
    const rd32 = o => ((B[o] << 24) | (B[o + 1] << 16) | (B[o + 2] << 8) | B[o + 3]) >>> 0;
    const ptr = n => rd32(PT[n]) - base;
    const lvlTheme = B[ptr("level_theme") + li];
    const xk = B.subarray(ptr("theme_kinds") + lvlTheme * 128, ptr("theme_kinds") + lvlTheme * 128 + 128);
    const tex = rd32(ptr("level_tex") + 4 * li) - base;
    const texSky = tex + LAY.tex.sky_off, texFlat = tex + LAY.tex.flat_off, texWall = tex + LAY.tex.wall_off;
    const map = opts.map || B.subarray(rd32(ptr("level_map") + 4 * li) - base, rd32(ptr("level_map") + 4 * li) - base + 1024);
    const S2 = pose * 0x8000;                         // this pose's 32 KiB
    const P = poses;
    const le16 = o => P[o] | (P[o + 1] << 8);
    const HDR = S2 + LAY.pose_hdr, COLTAB = HDR + 16;
    // ---- setup_cells
    const n = P[HDR], CW = new Uint8Array(256), FP = new Uint8Array(256), CP = new Uint8Array(256);
    const baseIdx = ((cy & 31) << 5) | (cx & 31);
    for (let i = 0; i < n; i++) {
      const d = (P[S2 + 0x500 + f * 512 + 2 * i] << 8) | P[S2 + 0x500 + f * 512 + 2 * i + 1];
      const m = map[(baseIdx + d) & 1023], c = xk[0x60 + m];
      CW[i] = xk[m];
      FP[i] = (xk[0x20 + m] + f) & 255;
      CP[i] = c ? (c + f) & 255 : 0;
      if (CW[i] && !(CW[i] & 0x80)) FP[i] = CP[i] = 0xFF;
    }
    CW[255] = 0x80;
    // ---- ray walk
    const colW = new Uint8Array(W), colQ = new Uint8Array(W), colTex = new Uint16Array(W), colAcc = new Uint16Array(W), colStep = new Uint16Array(W);
    for (let x = 0; x < W; x++) {
      let rp = S2 + (le16(COLTAB + 4 * x) - 0x8000), q, wt;
      for (;;) {
        const ci = P[rp];
        if (ci === 0xFF) { q = P[rp + 1]; wt = 0; break; }
        wt = CW[ci];
        if (wt) { q = P[rp + 1]; if (wt & 0x80) wt = 0; break; }
        rp += 3;
      }
      colW[x] = P[S2 + q]; colQ[x] = q;
      if (wt) {
        const tcs = P[rp + 2], tc = tcs & (TEX_W - 1), shade = ((tcs >> 7) ^ f) & 1;
        colTex[x] = ((wt - 1) * 2 + shade) * TEX_W + tc;
        colAcc[x] = P[S2 + 0x100 + q] | (P[S2 + 0x200 + q] << 8);
        colStep[x] = P[S2 + 0x300 + q] | (P[S2 + 0x400 + q] << 8);
      } else colTex[x] = TEX_NONE;
    }
    // ---- floors and ceilings
    for (let x = 0; x < W; x++) {
      let rows = HALF - colW[x], fl = H - 1, ce = 0;
      let fp = S2 + (le16(COLTAB + 4 * x + 2) - 0x8000);
      let sky = texSky + (((P[HDR + 1] + x) & 127) * SKY_H);
      let lf = FP[P[fp]], lc = CP[P[fp]], blocked = 0;
      while (rows > 0) {
        const ci = P[fp], cnt = P[fp + 1];
        if (!blocked && FP[ci] === 0xFF) blocked = 1;
        if (!blocked) { lf = FP[ci]; lc = CP[ci]; }
        const ft = texFlat + (lf << 10), offs = fp + 2, k = Math.min(cnt, rows);
        for (let j = 0; j < k; j++) {
          const o = (P[offs + 2 * j] << 8) | P[offs + 2 * j + 1];
          out[fl * W + x] = B[ft + o] & 15;
          out[ce * W + x] = (lc ? B[texFlat + ((lc - 1) << 10) + o] : B[sky + j]) & 15;
          fl--; ce++;
        }
        sky += k; fp += 2 + 2 * cnt; rows -= k;
      }
    }
    // ---- walls (fog: black)
    for (let x = 0; x < W; x++) {
      const w = colW[x];
      if (!w) continue;
      let y = HALF - w, cnt = 2 * w;
      if (colTex[x] !== TEX_NONE) {
        const t = texWall + colTex[x] * TEX_W;
        let acc = colAcc[x];
        const st = colStep[x];
        while (cnt--) { out[y * W + x] = B[t + (acc >> 8)] & 15; y++; acc = (acc + st) & 0xFFFF; }
      } else while (cnt--) { out[y * W + x] = 0; y++; }
    }
    // ---- billboards
    const vis = opts.vis || visible(r, LAY, li, cx, cy, f, pose, opts);
    const items = [];
    for (const v of vis) {
      let xc, q;
      if (v.direct) { xc = v.x; q = v.q; }
      else {
        const dx = v.x - cx, dy = v.y - cy;
        const [da, db] = [[dx, -dy], [dy, dx], [-dx, dy], [-dy, -dx]][f];
        const bb = LAY.bb;
        if (da < bb.da0 || da > bb.da1 || db < bb.db0 || db > bb.db1) continue;
        const e = S2 + bb.off + ((db - bb.db0) * (bb.da1 - bb.da0 + 1) + (da - bb.da0)) * 3;
        if (!P[e + 2]) continue;
        xc = (P[e] | (P[e + 1] << 8)) << 16 >> 16; q = P[e + 2];
      }
      items.push({ xc, q, v });
    }
    items.sort((a, b) => a.q - b.q);                  // (stable, as the engine's insertion sort)
    const scale = ptr("scale_tab"), spr = ptr("spr_base");
    for (const { xc, q, v } of items) {
      const tb = scale + v.cls * 0x400, dq = v.direct ? 255 : q;
      const top = (B[tb + q] << 24) >> 24, hgt = B[tb + 0x100 + q], step = B[tb + 0x200 + q] | (B[tb + 0x300 + q] << 8);
      const x0 = xc - (hgt >> 1);
      let x1 = x0 + hgt;
      const ys = top < 0 ? 0 : top, ye = Math.min(H, top + hgt);
      if (ys >= ye) continue;
      const sbase = spr + (v.frame << 12), v0 = ((ys - top) * step) & 0xFFFF;
      let xs = x0 < 0 ? 0 : x0;
      if (x1 > W) x1 = W;
      let u = ((xs - x0) * step) & 0xFFFF;
      for (; xs < x1; xs++, u = (u + step) & 0xFFFF) {
        if (colQ[xs] >= dq) continue;
        const t = sbase + ((u >> 8) << 6);
        let acc = v0;
        for (let y = ys; y < ye; y++) {
          const c = B[t + (acc >> 8)];
          if (c !== 0x01) out[y * W + xs] = c & 15;
          acc = (acc + step) & 0xFFFF;
        }
      }
    }
    return out;
  }

  /* build_visible (game.c): objects on the level, then scenery ahead */
  function visible(r, LAY, li, cx, cy, f, pose, opts) {
    const B = r.blob, base = r.base, PT = LAY.pointers;
    const rd32 = o => ((B[o] << 24) | (B[o + 1] << 16) | (B[o + 2] << 8) | B[o + 3]) >>> 0;
    const ptr = n => rd32(PT[n]) - base;
    const cls = ptr("kind_cls"), frm = ptr("kind_frame");
    const near = [], far = [];
    const add = (x, y, t, fr, d) => { const it = { x, y, cls: B[cls + t], frame: B[frm + t] + fr }; if (d <= VIS_NEAR) { if (near.length < MAX_VIS) near.push(it); } else if (far.length < MAX_VIS) far.push(it); };
    const objs = opts.objects || [];                  // [{kind, x, y, frame}] (kind ids from the compile)
    for (const o of objs) {
      const d = Math.max(Math.abs(o.x - cx), Math.abs(o.y - cy));
      if (d > VIS_R) continue;
      add(o.x, o.y, o.kind, o.frame || 0, d);
    }
    const ahead = (dx, dy, ff) => [dy <= 0, dx >= 0, dy >= 0, dx <= 0][ff & 3];
    const ds = ptr("dec_start"), dk = ptr("dec_kind"), dc = ptr("dec_cell");
    for (let i = B[ds + li]; i < B[ds + li + 1]; i++) {
      const c = (B[dc + 2 * i] << 8) | B[dc + 2 * i + 1], x = c & 31, y = c >> 5;
      const dx = x - cx, dy = y - cy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d > VIS_R) continue;
      if (!ahead(dx, dy, f) && !(pose >= 11 && pose <= 15 && ahead(dx, dy, f + 1))) continue;
      add(x, y, B[dk + i], 0, d);
    }
    for (const it of far) { if (near.length >= MAX_VIS) break; near.push(it); }
    return near;
  }

  /* the objects of level li as the game starts it (obj_init) */
  function levelObjects(r, LAY, li) {
    const B = r.blob, base = r.base, PT = LAY.pointers;
    const rd32 = o => ((B[o] << 24) | (B[o + 1] << 16) | (B[o + 2] << 8) | B[o + 3]) >>> 0;
    const ptr = n => rd32(PT[n]) - base;
    const os = ptr("obj_start"), oi = ptr("obj_init"), out = [];
    for (let i = B[os + li]; i < B[os + li + 1]; i++) out.push({ kind: B[oi + 4 * i], x: B[oi + 4 * i + 1], y: B[oi + 4 * i + 2] });
    return out;
  }

  /* palette-index image -> canvas (pixels 2x1 like the console: 256x192 when s = 2) */
  function toCanvas(canvas, img, colors, opts) {
    opts = opts || {};
    const sx = opts.sx || 2, sy = opts.sy || 2;
    canvas.width = W * sx; canvas.height = H * sy;
    const ctx = canvas.getContext("2d"), id = ctx.createImageData(W * sx, H * sy), LV = root.Pix ? Pix.LV : [0, 36, 73, 109, 146, 182, 219, 255];
    const rgb = colors.map(c => [LV[c[0]], LV[c[1]], LV[c[2]]]);
    for (let y = 0; y < H * sy; y++) for (let x = 0; x < W * sx; x++) {
      const c = rgb[img[((y / sy) | 0) * W + ((x / sx) | 0)]], o = (y * W * sx + x) * 4;
      id.data[o] = c[0]; id.data[o + 1] = c[1]; id.data[o + 2] = c[2]; id.data[o + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
  }

  root.Render3D = { render, visible, levelObjects, toCanvas, W, H };
})(typeof globalThis !== "undefined" ? globalThis : this);
