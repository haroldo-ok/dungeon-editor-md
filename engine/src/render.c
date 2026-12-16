/* Real-time renderer: walls, floor, ceiling and sky into a chunky RAM buffer,
   straight into Genesis tile format for the VInt to DMA.

   Per-pose ray tables (generated offline, one 16 KiB bank per camera pose)
   list, for every screen column, the cells the ray crosses with the wall
   distance and texture column at each crossing, and for every floor row the
   cell + texel it samples.  At run time we look the cells up in the live map,
   stop each ray at the first solid cell and texture-map wall, floor, ceiling
   or sky from it.  The C code here is the reference for the 68000 kernels in
   src/kernels.s (build with -DC_KERNELS to use it).  Pose data is addressed
   through the S2 bank pointer; textures (walls 64x64, floors and ceilings
   32x32, sky 128x24, one doubled byte per texel) through 32-bit pointers
   into the level's texture blob.  */
#include "engine.h"
#include "core.h"

#ifdef PROFILE                       /* time per stage in scanlines (tests read prof_t) */
unsigned long prof_t[8];
static unsigned long prof_last;
static unsigned long prof_now(void)
{
    unsigned short f, v;
    do { f = frame_count; v = *(volatile unsigned char *)0xC00008; } while (f != frame_count);
    /* frame_count ticks at line 224 (VInt); count lines from there */
    return (unsigned long)f * 262 + (v >= 224 ? v - 224 : v + 38);
}
#define PROF(k) do { unsigned long t_ = prof_now(); prof_t[k] += t_ - prof_last; prof_last = t_; } while (0)
#define PROF0() (prof_last = prof_now())
void prof_wait_begin(void) { PROF0(); }
void prof_wait_end(void) { PROF(7); }
#else
#define PROF(k)
#define PROF0()
#endif

const unsigned char *S2;
const unsigned char *content_base;
unsigned char r_cx, r_cy, r_f, r_pose, r_buf, flip_buf;
unsigned char view_buf[2][VIEW_BYTES] __attribute__((aligned(4)));
unsigned char *fb_cur = view_buf[0];
unsigned char fb_idx;
unsigned char cell_fc[512] __attribute__((aligned(2))), cell_w[256];
unsigned char map_ram_[MAP_CELLS];
struct ColV colv;
unsigned char lvlstate[LVLSTATE_LEN];
static unsigned char xk[128];        /* cell kinds: W at +0, F at +0x20, C at +0x60 */

#ifndef NO_PAIRS
#define NO_PAIRS 0
#endif
#ifndef NO_HALF
#define NO_HALF 0
#endif
static unsigned char col_pair[VIEW_W];
/* Half detail: frames in the middle of a step or turn are drawn as 64
   column pairs (every other ray, two bytes a row); the frame you stop on is
   full 128-column detail. */
static unsigned char half;  /* even x: x and x+1 show the same texels */
const unsigned char *tex_sky, *tex_flat, *tex_wall;   /* the current level's texture set */
unsigned char vis_n;
unsigned char vis_x[MAX_VIS], vis_y[MAX_VIS], vis_frame[MAX_VIS], vis_type[MAX_VIS];

#define QW   (S2 + 0x8000)
#define QV0L (S2 + 0x8100)
#define QV0H (S2 + 0x8200)
#define QSL  (S2 + 0x8300)
#define QSH  (S2 + 0x8400)
#define HDR  (S2 + POSE_HDR)
#define COLTAB (HDR + 16)

#ifndef C_KERNELS                   /* unrolled 68000 loops: src/kernels.s */
void k_wallq(unsigned char *p, const unsigned char *tex, unsigned short q);     /* compiled scalers */
void k_clear(unsigned char *buf);
void k_floor_col(unsigned char *fl, unsigned char *ce, const unsigned char *fp, unsigned short rows,
                 const unsigned char *flats, const unsigned char *sky, const unsigned char *cfc);
void k_floor_col2(unsigned char *fl, unsigned char *ce, const unsigned char *fp, unsigned short rows,
                  const unsigned char *flats, const unsigned char *sky, const unsigned char *cfc);
void k_raywalk(const unsigned char *coltab, const unsigned char *s2, const unsigned char *cellw,
                         struct ColV *cv, unsigned short f, unsigned short xstep);
#endif

static void setup_cells(void)
{
    unsigned char n = HDR[0], i;
    unsigned short base = MAP_IDX(r_cx, r_cy);
    /* cell deltas for this facing (big-endian words); the map wraps, but
       its border is solid so no ray ever gets that far */
    const unsigned short *d = (const unsigned short *)(S2 + 0x8500 + ((unsigned short)r_f << 9));
    for (i = 0; i < n; i++) {
        unsigned char m = map_ram[(base + d[i]) & (MAP_CELLS - 1)], c = xk[0x60 + m];
        CELL_W[i] = xk[m];
        CELL_FP(i) = xk[0x20 + m] + r_f;         /* the flat rotated for this facing */
        CELL_CP(i) = c ? c + r_f : 0;
        if (CELL_W[i] && !(CELL_W[i] & 0x80))    /* solid: floor/ceiling rows that  */
            CELL_FP(i) = CELL_CP(i) = 0xFF;      /* reach it keep the last open cell */
    }
    CELL_W[255] = 0x80;
}

static void ray_walk(void)
{
    unsigned char x;
    const unsigned char *ct = COLTAB;
#ifndef C_KERNELS
    k_raywalk(ct, S2, CELL_W, &colv, r_f, half ? 2 : 1);
    x = 0;
    if (0)
#endif
    for (x = 0; x < VIEW_W; x += 1 + half, ct += 4 + 4 * half) {
        const unsigned char *rp = S2 + LE16(ct);
        unsigned char ci, q, wt;
        for (;;) {
            ci = rp[0];
            if (ci == 0xFF) { q = rp[1]; wt = 0; break; }
            wt = CELL_W[ci];
            if (wt) { q = rp[1]; if (wt & 0x80) wt = 0; break; }
            rp += 3;
        }
        col_W[x] = QW[q];
        col_q[x] = q;
        if (wt) {
            unsigned char tcs = rp[2], tc = tcs & (TEX_W - 1);
            unsigned char shade = ((tcs >> 7) ^ r_f) & 1;
            col_tex[x] = ((unsigned short)(((wt - 1) << 1) + shade) * TEX_W) + tc;
            col_acc[x] = QV0L[q] | (QV0H[q] << 8);
            col_step[x] = QSL[q] | (QSH[q] << 8);
        } else {
            col_tex[x] = TEX_NONE;
        }
    }
    /* Two neighbouring columns that hit the same wall face at the same texel
       column and depth get identical pixels (near, magnified walls mostly):
       draw them as one, writing both nibbles of each byte. */
    if (half) {
        for (x = 0; x < VIEW_W; x += 2) {
            col_pair[x] = col_tex[x] != TEX_NONE;
            col_q[x + 1] = col_q[x];         /* for sprite clipping */
        }
        return;
    }
    for (x = 0; x < VIEW_W; x += 2)
        col_pair[x] = NO_PAIRS ? 0 : col_tex[x] != TEX_NONE && col_tex[x + 1] == col_tex[x] &&
                      col_q[x] == col_q[x + 1] && col_acc[x] == col_acc[x + 1];
}

static void floor_column(unsigned char x)
{
    unsigned char pair = half;
    unsigned char rows = VIEW_HALF - col_W[x];
    unsigned char *fl = FB_COL(x) + 4 * (VIEW_H - 1);
    unsigned char *ce = FB_COL(x);
    const unsigned char *fp = S2 + LE16(COLTAB + 4 * x + 2);
    const unsigned char *sky = tex_sky + (unsigned short)(((unsigned char)(HDR[1] + x)) & 127) * SKY_H;
#ifndef C_KERNELS
    if (pair) k_floor_col2(fl, ce, fp, rows, tex_flat, sky, cell_fc);
    else k_floor_col(fl, ce, fp, rows, tex_flat, sky, cell_fc);
#else
    unsigned char lf = CELL_FP(fp[0]), lc = CELL_CP(fp[0]), blocked = 0;
    while (rows) {
        unsigned char ci = fp[0], cnt = fp[1], k, j;
        const unsigned char *ft;
        if (!blocked && CELL_FP(ci) == 0xFF) blocked = 1;
        if (!blocked) { lf = CELL_FP(ci); lc = CELL_CP(ci); }
        ft = tex_flat + ((unsigned short)lf << 10);
        const unsigned char *offs = fp + 2;
        k = cnt < rows ? cnt : rows;
        for (j = 0; j < k; j++) {
            unsigned short o = (offs[2 * j] << 8) | offs[2 * j + 1];
            unsigned char f = ft[o], c = lc ? tex_flat[((unsigned short)(lc - 1) << 10) + o] : sky[j];
            fl[0] = f; ce[0] = c;
            if (pair) { fl[1] = f; ce[1] = c; }
            fl -= 4; ce += 4;
        }
        sky += k;
        fp += 2 + 2 * cnt;
        rows -= k;
    }
#endif
}

/* walls (and fog) cover the rows the floor and ceiling leave: with them the
   whole column is written, so the buffer needs no clearing */
static void wall_column(unsigned char x)
{
    unsigned char w = col_W[x], n, pair;
    unsigned char *p;
    if (!w || ((x & 1) && col_pair[x - 1])) return;   /* drawn with its pair */
    p = FB_COL(x) + 4 * (VIEW_HALF - w);
    n = 2 * w;
    pair = !(x & 1) && col_pair[x];
    if (col_tex[x] != TEX_NONE) {
        const unsigned char *tex = tex_wall + ((unsigned long)col_tex[x] * TEX_W);
#ifndef C_KERNELS
        k_wallq(p, tex, col_q[x]);
        if (pair) k_wallq(p + 1, tex, col_q[x]);      /* x + 1 too */
#else
        unsigned short acc = col_acc[x], st = col_step[x];
        while (n--) { p[0] = tex[acc >> 8]; if (pair) p[1] = p[0]; p += 4; acc += st; }
#endif
    } else {                         /* fog: black beyond the view distance */
        unsigned char both = half;   /* (a fog column is never a merged pair) */
        while (n--) { p[0] = 0; if (both) p[1] = 0; p += 4; }
    }
}

/* Billboards.  Every object stands at a cell centre, and the camera has only
   NPOSE poses relative to its cell, so each pose bank holds a table giving the
   screen column and depth (q) of an object in each nearby canonical cell.  At
   run time we rotate the object's cell offset into the canonical frame, look
   it up, and scale the sprite column by column, skipping columns where the
   wall is nearer (col_q).  Far objects are drawn first.                      */
static unsigned char ord[MAX_VIS], o_q[MAX_VIS];
static short o_xc[MAX_VIS];
unsigned char vis_direct;            /* 1: vis_x = screen column, vis_y = q, no depth test (battle) */

static void draw_objects(void)
{
    unsigned char i, j, n = 0, q;
    short xc;
    for (i = 0; i < vis_n; i++) {
        if (vis_direct) {
            xc = vis_x[i]; q = vis_y[i];
        } else {
            signed char dx = vis_x[i] - r_cx, dy = vis_y[i] - r_cy, da, db;
            const unsigned char *e;
            switch (r_f) {
            case 0: da = dx;  db = -dy; break;
            case 1: da = dy;  db = dx;  break;
            case 2: da = -dx; db = dy;  break;
            default: da = -dy; db = -dx; break;
            }
            if (da < BB_DA0 || da > BB_DA1 || db < BB_DB0 || db > BB_DB1) continue;
            e = S2 + BB_TABLE + ((db - BB_DB0) * BB_NA + (da - BB_DA0)) * 3;
            if (!e[2]) continue;
            xc = (short)le16(e); q = e[2];
        }
        /* insertion sort by q, far (small q) first */
        j = n;
        while (j && o_q[j - 1] > q) { ord[j] = ord[j - 1]; o_q[j] = o_q[j - 1]; o_xc[j] = o_xc[j - 1]; j--; }
        ord[j] = i; o_q[j] = q; o_xc[j] = xc;
        n++;
    }
    for (j = 0; j < n; j++) {
        unsigned char k = ord[j], frame = vis_frame[k], dq;
        const unsigned char *tb = scale_tab + (unsigned short)vis_type[k] * 0x400;
        signed char top;
        unsigned char hgt;
        unsigned short step, ustep;
        short x0, x1, xs, ys, ye;
        unsigned short u, v0;
        const unsigned char *sbase;
        q = o_q[j];
        dq = vis_direct ? 255 : q;   /* battle line-up is always in front */
        top = (signed char)tb[q];
        hgt = tb[0x100 + q];
        step = tb[0x200 + q] | (tb[0x300 + q] << 8);
        ustep = step;                    /* square pixels: hgt columns wide */
        x0 = o_xc[j] - (hgt >> 1); x1 = x0 + hgt;
        ys = top < 0 ? 0 : top;
        ye = top + hgt; if (ye > VIEW_H) ye = VIEW_H;
        if (ys >= ye) continue;
        /* frames of 64x64 bytes (4 KiB), one after another */
        sbase = spr_base + ((unsigned long)frame << 12);
        v0 = (unsigned short)(ys - top) * step;
        xs = x0 < 0 ? 0 : x0;
        if (x1 > VIEW_W) x1 = VIEW_W;
        u = (unsigned short)(xs - x0) * ustep;
        for (; xs < x1; xs++, u += ustep) {
            unsigned char x = (unsigned char)xs, uc = u >> 8, nn;
            unsigned short acc;
            unsigned char *p;
            const unsigned char *tex;
            if (col_q[x & ~half] >= dq) continue;   /* (half detail: odd columns have no rays) */
            tex = sbase + ((unsigned short)uc << 6);
            acc = v0;
            p = FB_COL(x) + 4 * ys;
            nn = ye - ys;
            while (nn--) {
                unsigned char t = tex[acc >> 8];
                if (t != SPR_CLEAR) *p = t;
                p += 4;
                acc += step;
            }
        }
    }
}

unsigned char prof_stage;            /* which stage is running (for profiling) */

void render_frame(void)
{
    unsigned char x;
    MAP_SLOT2(POSE_BANK0 + 2 * r_pose);  /* this pose's ray tables (32 KiB)  */
    half = r_pose != 0 && !NO_HALF;   /* (the C reference too: kernel_equiv) */
    PROF0();
    prof_stage = 1;
    setup_cells();
    PROF(1);
    prof_stage = 2;
    ray_walk();
    PROF(2);
    prof_stage = 3;
    for (x = 0; x < VIEW_W; x += 1 + half) floor_column(x);
    PROF(3);
    prof_stage = 4;
    for (x = 0; x < VIEW_W; x += 1 + half) wall_column(x);
    PROF(4);
    prof_stage = 6;
    if (vis_n) draw_objects();
    PROF(6);
    prof_stage = 0;
}


/* select level l's texture set: its blob (shaded for the level's palette),
   cell kinds and palette */
void render_set_level(unsigned char l)
{
    unsigned char i;
    const unsigned char *k = theme_kinds + ((unsigned short)level_theme[l] << 7);
    const unsigned char *base = level_tex[l];
    for (i = 0; i < 128; i++) xk[i] = k[i];
    tex_sky = base + SKY_OFF;
    tex_flat = base + FLAT_OFF;
    tex_wall = base + WALL_OFF;
    md_view_palette(level_pal[l]);
}
