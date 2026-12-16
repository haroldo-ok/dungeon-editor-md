/* Dungeon - a first-person grid dungeon crawler (Sega Genesis port of SMS Dungeon).
   Grid movement with smooth interpolated steps/turns, real-time texture mapped
   walls, floor and ceiling, sky wherever a cell has no ceiling, doors, keys,
   secret walls, an automap and monsters drawn as depth-tested billboards.
   Levels, monsters, items and events are data (tools/content.py -> gen.c):
   this file runs them - events are small scripts (run_event).             */

#include "engine.h"
#include "core.h"
#include "game.h"
#include "music.h"


static const signed char DX[4] = { 0, 1, 0, -1 };
static const signed char DY[4] = { -1, 0, 1, 0 };


#define WAKE_DIST  7
#define IDLE_TICK  100      /* VBlanks between monster moves while you wait  */

/* ---- game state (globals so the test harness can read/poke them) ---------- */
TESTHOOK unsigned char dead, ai_off, map_open, battle_pending, in_battle, ending_pending;
unsigned char anim_len, anim_pos;
unsigned char seq_cx[16], seq_cy[16], seq_f[16], seq_pose[16];
unsigned char back_buf;
unsigned short last_action;
TESTHOOK unsigned short moves, turns, bumps, uses, hits_taken, kills;
unsigned short pad, prev_pad;
unsigned char b1_armed, b1_used;     /* button 1: tap = use, held + L/R = strafe */
TESTHOOK unsigned char game_ready;
unsigned char last_msg;              /* id of the last event message (tests)  */
unsigned char rng;

unsigned char obj_frame[MAX_OBJ];

unsigned char rnd(void)
{
    rng ^= rng << 3; rng ^= rng >> 5; rng ^= rng << 1;
    return rng;
}

/* the HUD, screens and the minimap: hud.c */

/* ---- sound ---------------------------------------------------------------- */
void sfx_update(void) { }               /* (PCM effects need no per-frame work) */

/* ---- world queries -------------------------------------------------------- */
static unsigned char cell(unsigned char x, unsigned char y)
{
    return map_ram[MAP_IDX(x, y)];
}

/* open a wall / door for good: the live map plus the level's opened bits */
void open_cell(unsigned char x, unsigned char y)
{
    unsigned short i = MAP_IDX(x, y);
    map_ram[i] = level_open[level];
    OPENED(level)[i >> 3] |= 1 << (i & 7);
}

/* rebuild a level's live map: ROM map + whatever was opened since */
static void load_level_map(unsigned char l)
{
    const unsigned char *src = level_map[l];
    unsigned short i;
    unsigned char o = level_open[l];
    for (i = 0; i < MAP_CELLS; i++)
        map_ram[i] = (OPENED(l)[i >> 3] & (1 << (i & 7))) ? o : src[i];
    render_set_level(l);                     /* textures, cell kinds, palette   */
    minimap_tiles(level_theme[l]);           /* recoloured per texture set      */
}

static void engage(unsigned char i);

/* index of a live monster on this level at x,y, or 0xFF */
static unsigned char monster_at(unsigned char x, unsigned char y)
{
    unsigned char i;
    for (i = obj_start[level]; i < obj_start[level + 1]; i++)
        if (IS_MONSTER(obj_type[i]) && obj_x[i] == x && obj_y[i] == y)
            return i;
    return 0xFF;
}

/* index of a live object (any type) on this level at x,y, or 0xFF */
unsigned char obj_at(unsigned char x, unsigned char y, unsigned char type)
{
    unsigned char i;
    for (i = obj_start[level]; i < obj_start[level + 1]; i++)
        if (obj_type[i] && obj_x[i] == x && obj_y[i] == y &&
            (!type || obj_type[i] == type))
            return i;
    return 0xFF;
}

void mark_visited(void)
{
    unsigned short i = MAP_IDX(px, py);
    VISITED(level)[i >> 3] |= 1 << (i & 7);
}

static unsigned char is_visited(unsigned char l, unsigned char x, unsigned char y)
{
    unsigned short i = MAP_IDX(x, y);
    return VISITED(l)[i >> 3] & (1 << (i & 7));
}

/* ---- rendering glue ------------------------------------------------------- */

/* the decoration on x,y of this level (its kind), or 0 */
static unsigned char decor_at(unsigned char x, unsigned char y)
{
    unsigned char i;
    unsigned short c = MAP_IDX(x, y);
    for (i = dec_start[level]; i < dec_start[level + 1]; i++)
        if (dec_cell[i] == c) return dec_kind[i];
    return 0;
}

static unsigned char ahead(signed char dx, signed char dy, unsigned char f)
{
    switch (f & 3) {
    case 0:  return dy <= 0;
    case 1:  return dx >= 0;
    case 2:  return dy >= 0;
    default: return dx <= 0;
    }
}

#define VIS_R 12                     /* the view distance (gen.py MAXD)       */
#define VIS_NEAR 6

/* objects (monsters, props) on this level, then the scenery in front of
   the camera - for a turn pose also what lies to the right - up to MAX_VIS.
   One pass: things within VIS_NEAR cells go straight in, farther ones (out
   to VIS_R) wait in a queue and fill whatever room is left, so a crowded
   level never pushes a close monster out for a distant one. */
static void build_visible(unsigned char cx, unsigned char cy)
{
    unsigned char i, t, nq = 0;
    unsigned char qx[MAX_VIS], qy[MAX_VIS], qt[MAX_VIS], qf[MAX_VIS];
    vis_n = 0;
    vis_direct = 0;
#define VIS_ADD(X, Y, T, F, D)                                                   \
    do {                                                                         \
        if ((D) <= VIS_NEAR) {                                                   \
            if (vis_n < MAX_VIS) {                                               \
                vis_x[vis_n] = (X); vis_y[vis_n] = (Y);                          \
                vis_type[vis_n] = (T); vis_frame[vis_n] = (F); vis_n++;          \
            }                                                                    \
        } else if (nq < MAX_VIS) {                                               \
            qx[nq] = (X); qy[nq] = (Y); qt[nq] = (T); qf[nq] = (F); nq++;        \
        }                                                                        \
    } while (0)
    for (i = obj_start[level]; i < obj_start[level + 1]; i++) {
        signed char dx, dy;
        unsigned char d;
        t = obj_type[i];
        if (!t) continue;
        dx = obj_x[i] - cx; if (dx < 0) dx = -dx;
        dy = obj_y[i] - cy; if (dy < 0) dy = -dy;
        d = dx > dy ? dx : dy;
        if (d > VIS_R) continue;
        VIS_ADD(obj_x[i], obj_y[i], kind_cls[t], kind_frame[t] + obj_frame[i], d);   /* scale class + frame: gen.c */
    }
    for (i = dec_start[level]; i < dec_start[level + 1]; i++) {
        unsigned short c = dec_cell[i];
        unsigned char x = c & (MAP_W - 1), y = c >> MAP_SHIFT, d, ax, ay;
        signed char dx = x - cx, dy = y - cy;
        ax = dx < 0 ? -dx : dx;
        ay = dy < 0 ? -dy : dy;
        d = ax > ay ? ax : ay;
        if (d > VIS_R) continue;
        if (!ahead(dx, dy, r_f) && !(r_pose >= 11 && ahead(dx, dy, r_f + 1))) continue;
        t = dec_kind[i];
        VIS_ADD(x, y, kind_cls[t], kind_frame[t], d);
    }
#undef VIS_ADD
    for (i = 0; i < nq && vis_n < MAX_VIS; i++) {
        vis_x[vis_n] = qx[i]; vis_y[vis_n] = qy[i];
        vis_type[vis_n] = qt[i]; vis_frame[vis_n] = qf[i]; vis_n++;
    }
}

void present(unsigned char cx, unsigned char cy, unsigned char f, unsigned char pose)
{
#ifdef PROFILE
    { void prof_wait_begin(void), prof_wait_end(void); prof_wait_begin(); while (flip_pending) ; prof_wait_end(); }
#endif
    while (flip_pending) ;           /* back buffer still on screen?          */
    r_buf = back_buf;
    pend_src = fb_idx;               /* the VInt DMAs this RAM buffer ...     */
    fb_idx ^= 1;                     /* ... while we draw the next one here   */
    fb_cur = view_buf[fb_idx];
    pend_buf = back_buf; pend_cx = cx; pend_cy = cy; pend_f = f; pend_pose = pose;
    flip_pending = 1;
    back_buf ^= 1;
}

void render_and_flip(unsigned char cx, unsigned char cy, unsigned char f, unsigned char pose)
{
    r_cx = cx; r_cy = cy; r_f = f; r_pose = pose;
    build_visible(cx, cy);
    render_frame();                  /* RAM work overlaps the previous flip   */
    present(cx, cy, f, pose);
}

/* ---- automap: drawn straight into the view framebuffer ---------------------- */
static void fb_px1(unsigned char x, unsigned char y, unsigned char c)    /* 128x96 */
{
    FB_COL(x)[4 * y] = c * 0x11;
}

/* the logos are laid out on the SMS's 64x48 grid: one SMS pixel is 2x2 of ours */
static void fb_px(unsigned char x, unsigned char y, unsigned char c)
{
    unsigned char *p = FB_COL(x << 1) + 8 * y;
    c *= 0x11;
    p[0] = p[1] = p[4] = p[5] = c;
}

static unsigned char map_colour(unsigned char m)    /* per texture set, from gen.c */
{
    return theme_mapcol[((unsigned short)level_theme[level] << 5) + (m & 31)];
}

/* The automap fills the view: 4x4 pixels per cell (8x8 on screen), all 32
   columns and the 24 rows around you. */
#define AM_ROWS 24
static unsigned char am_top(void)
{
    signed char t = (signed char)py - AM_ROWS / 2;
    if (t < 0) t = 0;
    if (t > MAP_W - AM_ROWS) t = MAP_W - AM_ROWS;
    return (unsigned char)t;
}

static void am_cell(unsigned char x, unsigned char r, unsigned char c)
{
    unsigned char i;
    unsigned char j;
    for (i = 0; i < 4; i++)
        for (j = 0; j < 4; j++) fb_px1(x * 4 + i, r * 4 + j, c);
}

static void draw_automap(void)
{
    unsigned char x, y, r, top = am_top();
    for (x = 0; x < 64; x++)
        for (y = 0; y < 48; y++) fb_px(x, y, 0);
    for (r = 0; r < AM_ROWS; r++)
        for (x = 0; x < MAP_W; x++) {
            unsigned char known, c;
            y = top + r;
            known = is_visited(level, x, y);
            if (!known) {            /* walls next to a visited cell are known too */
                if ((x > 0 && is_visited(level, x - 1, y)) || (x < MAP_W - 1 && is_visited(level, x + 1, y)) ||
                    (y > 0 && is_visited(level, x, y - 1)) || (y < MAP_W - 1 && is_visited(level, x, y + 1)))
                    known = cell(x, y) >= 16;
            }
            if (!known) continue;
            c = map_colour(cell(x, y));
            am_cell(x, r, c);
        }
    /* player: white block with a red mark on the side it faces */
    r = py - top;
    am_cell(px, r, 3);
    switch (pf) {
    case 0: fb_px1(px * 4 + 1, r * 4, 4); fb_px1(px * 4 + 2, r * 4, 4); break;
    case 1: fb_px1(px * 4 + 3, r * 4 + 1, 4); fb_px1(px * 4 + 3, r * 4 + 2, 4); break;
    case 2: fb_px1(px * 4 + 1, r * 4 + 3, 4); fb_px1(px * 4 + 2, r * 4 + 3, 4); break;
    default: fb_px1(px * 4, r * 4 + 1, 4); fb_px1(px * 4, r * 4 + 2, 4); break;
    }
    present(px, py, pf, 0xFF);
}

static void calm_monsters(void);

void open_automap(void)
{
    map_open = 1;
    message(text_map);
    draw_automap();
}

/* ---- title & ending ----------------------------------------------------------
   Both draw a 3D view, then stamp a logo (runs of x, y, length, colour from
   the data bank, mapped into slot 2 - free between render and upload).     */
#define TITLE_SKIP title_skip  /* test hook: 0x5A17 skips the title (md.c) */
TESTHOOK unsigned char in_title, ending_seen, in_ending;
unsigned char dbg_level = 0xFF;      /* test hook: poke a level number to jump there */

static void stamp(const unsigned char *r)
{
    while (r[0] != 0xFF) {
        unsigned char x = r[0], n = r[2];
        while (n--) fb_px(x++, r[1], r[3]);
        r += 4;
    }
}

static void render_stamped(unsigned char cx, unsigned char cy, unsigned char f, unsigned char pose, const unsigned char *rle)
{
    r_cx = cx; r_cy = cy; r_f = f; r_pose = pose;
    build_visible(cx, cy);
    render_frame();
    stamp(rle);
    present(cx, cy, f, 0xFE);
}

/* logo over a slow 360-degree turn in the keep's courtyard */
static void title_screen(void)
{
    static const unsigned char ROT[6] = { 0, 11, 12, 13, 14, 15 };
    unsigned char f = 1, k = 0;
    if (TITLE_SKIP == 0x5A17) return;
    in_title = 1;
    music_play(MUS_TITLE);
    draw_screen(S_TITLE);
    md_view_palette(TITLE_PAL);
    poll_presses();
    if (TITLE_MODE == 1) {                   /* a full-screen picture            */
        md_title_picture();
        present(0, 0, 0, 0xFE);
        while (!(poll_presses() & (KEY_OK | PORT_A_KEY_2))) { wait_vblank(); sfx_update(); }
    } else {                                 /* a logo over a slow turn          */
        for (;;) {
            render_stamped(TITLE_X, TITLE_Y, f, ROT[k], logo_rle);
            if (++k == 6) { k = 0; f = (f + 1) & 3; }
            if (poll_presses() & (KEY_OK | PORT_A_KEY_2)) break;
        }
    }
    md_view_palette(level_pal[level]);
    in_title = 0;
    SFX_PICKUP();
}

static void new_game(void);

/* title, then CONTINUE / NEW GAME when the cartridge holds a save */
static void start_menu(void)
{
    static const char * const TITLE_MENU[2] = { "CONTINUE", "NEW GAME" };
    new_game();                      /* level 1: the title shows its courtyard */
    title_screen();
    music_play(level_music[level]);
    draw_explore_hud();
    if (save_valid()) {
        while (anim_pos < anim_len) { render_and_flip(seq_cx[anim_pos], seq_cy[anim_pos], seq_f[anim_pos], seq_pose[anim_pos]); anim_pos++; }
        message("A SAVED ADVENTURE WAS|FOUND IN THE CARTRIDGE");
        if (ui_menu((const char **)TITLE_MENU, 2) == 0) { load_game(); return; }
        draw_explore_hud();
    }
    message(text_intro);
}

static void ending_say(const char *s)
{
    unsigned char n = bt_say_frames * 3;
    message(s);
    poll_presses();
    while (n--) {
        wait_vblank();
        sfx_update();
        if (poll_presses() & (KEY_OK | PORT_A_KEY_2)) break;
    }
}

static void ending(void)
{
    ending_pending = 0;
    in_ending = 1;
    music_play(MUS_ENDING);
    ending_say(text_ending[0]);
    ending_say(text_ending[1]);
    draw_screen(S_ENDING);
    if (fld(F_L)) print_num2(fx, fy, plv);
    if (fld(F_F)) print_num(fx, fy, kills, 3);
    if (fld(F_G)) print_num(fx, fy, gold, 4);
    if (fld(F_T)) print_num(fx, fy, moves, 5);
    ending_say(text_ending[2]);
    render_stamped(px, py, (pf + 2) & 3, 0, end_rle);   /* look back into the hall */
    message("PRESS B TO RETURN|TO THE TITLE");
    poll_presses();
    while (!(poll_presses() & KEY_OK)) { wait_vblank(); sfx_update(); }
    ending_seen = 1;
    in_ending = 0;
    start_menu();
}

/* ---- movement sequences -----------------------------------------------------
   Poses: 0 rest, 1..5 forward k/6, 6..10 right k/6, 11..15 turned right k*15deg,
   16..21 the quarter steps of quick mode; all relative to a base cell + facing. */
void push(unsigned char cx, unsigned char cy, unsigned char f, unsigned char pose)
{
    seq_cx[anim_len] = cx; seq_cy[anim_len] = cy; seq_f[anim_len] = f; seq_pose[anim_len] = pose;
    anim_len++;
}

void redraw(void)             /* re-render the resting view            */
{
    anim_len = 0; anim_pos = 0;
    push(px, py, pf, 0);
}

static const unsigned char SEQ[2][3][5] = {
    { { 1, 2, 3, 4, 5 }, { 6, 7, 8, 9, 10 }, { 11, 12, 13, 14, 15 } },   /* smooth */
    { { 16, 3, 17 },     { 18, 8, 19 },      { 20, 13, 21 } },           /* quick  */
};
static const unsigned char SEQ_LEN[2] = { 5, 3 };

/* after the save block was copied back into RAM */
void after_load(void)
{
    unsigned char i;
    load_level_map(level);
    for (i = 0; i < MAX_OBJ; i++) obj_frame[i] = 0;
    dead = 0; map_open = 0; in_battle = 0; battle_pending = 0xFF;
    music_play(level_music[level]);
    draw_explore_hud();
    redraw();
}

void change_level(unsigned char l, unsigned char x, unsigned char y, unsigned char f)
{
    level = l;
    load_level_map(l);
    music_play(level_music[l]);
    px = x; py = y; pf = f;
    mark_visited();
}

/* ---- events -------------------------------------------------------------------
   Each event is a cell + a little script of actions (OP_* in gen.h, written in
   tools/content.py).  On an open cell it runs when you step there; on a wall
   cell (stairs, a lever) when you walk into it or use it.                    */

/* the event on x,y of this level, or 0xFF */
static unsigned char event_at(unsigned char x, unsigned char y)
{
    unsigned char i;
    for (i = ev_start[level]; i < ev_start[level + 1]; i++)
        if (ev_x[i] == x && ev_y[i] == y) return i;
    return 0xFF;
}

static unsigned char ev_spent(unsigned char e)  /* a one-shot event that already ran */
{
    return ev_once[e] && (ev_done[e >> 3] & (1 << (e & 7)));
}

/* runs event e (its script: script.c); returns 0 if there was nothing to do */
static unsigned char run_event(unsigned char e)
{
    if (ev_spent(e)) return 0;
    ev_done[e >> 3] |= 1 << (e & 7);
    run_script(ev_code[e], ev_x[e], ev_y[e]);
    return 1;
}

/* an NPC: run its talk script */
static void talk(unsigned char i)
{
    clear_message();
    run_script(obj_talk[i], obj_x[i], obj_y[i]);
}

/* the event in the wall cell ahead, if it still has something to do */
static unsigned char wall_event(unsigned char x, unsigned char y)
{
    unsigned char e = event_at(x, y);
    return (e != 0xFF && !ev_spent(e)) ? e : 0xFF;
}

/* the player has just arrived on px,py */
static void enter_cell(void)
{
    unsigned char e = event_at(px, py);
    mark_visited();
    clear_message();
    if (e != 0xFF) run_event(e);
}

static void start_move(signed char dx, signed char dy, unsigned char base_first, unsigned char kind)
{
    calm_monsters();
    unsigned char nx = px + dx, ny = py + dy, k, n = SEQ_LEN[quick_mode], m = cell(nx, ny);
    const unsigned char *sq = SEQ[quick_mode][kind];
    anim_len = 0; anim_pos = 0;
    if (m >= 16 && kind == 0 && base_first) {   /* walking into stairs, a lever... */
        k = wall_event(nx, ny);
        if (k != 0xFF) { run_event(k); moves++; return; }
    }
    k = monster_at(nx, ny);
    if (k != 0xFF) {                         /* walking into a monster: fight  */
        engage(k);
        return;
    }
    k = obj_at(nx, ny, 0);
    if (k != 0xFF && (kind_flags[obj_type[k]] & KF_TALK) && kind == 0 && base_first) {
        talk(k);                             /* walk into someone: talk         */
        return;
    }
    if (k != 0xFF && BLOCKS(obj_type[k])) {   /* a merchant or other solid prop */
        bumps++;
        k = kind_bump[obj_type[k]];
        if (k != 0xFF) message_id(k);
        return;
    }
    if (m < 16 && (k = decor_at(nx, ny)) && BLOCKS(k)) {   /* a tree, a column... */
        if (kind_bump[k] != 0xFF) message_id(kind_bump[k]);
        m = 0xFF;                            /* bump into it like a wall       */
    }
    if (m >= 16) {
        bumps++;
        SFX_BUMP();
        if (m == M_DOOR) message("A HEAVY DOOR. PRESS B|TO OPEN IT");
        else if (m == M_LOCKED) message("THIS DOOR IS LOCKED");
        if (kind == 0 && base_first) {       /* forward bump: nudge and back   */
            push(px, py, pf, sq[0]);
            push(px, py, pf, 0);
        }
        return;
    }
    if (base_first) {                        /* forward / strafe right         */
        for (k = 0; k < n; k++) push(px, py, pf, sq[k]);
    } else {                                 /* backward / strafe left         */
        for (k = n; k > 0; k--) push(nx, ny, pf, sq[k - 1]);
    }
    push(nx, ny, pf, 0);
    moves++;
}

/* queue a quarter turn starting from facing f (does not reset the queue) */
static unsigned char push_turn(unsigned char right, unsigned char f)
{
    unsigned char k, n = SEQ_LEN[quick_mode];
    const unsigned char *sq = SEQ[quick_mode][2];
    if (right) {
        for (k = 0; k < n; k++) push(px, py, f, sq[k]);
        f = (f + 1) & 3;
    } else {
        f = (f - 1) & 3;
        for (k = n; k > 0; k--) push(px, py, f, sq[k - 1]);
    }
    push(px, py, f, 0);
    return f;
}

static void start_turn(unsigned char right)
{
    calm_monsters();
    anim_len = 0; anim_pos = 0;
    push_turn(right, pf);
    turns++;
}

/* turn to face monster i (animated), then the battle starts */
static void engage(unsigned char i)
{
    signed char dx = obj_x[i] - px, dy = obj_y[i] - py;
    unsigned char nf = dy < 0 ? 0 : dx > 0 ? 1 : dy > 0 ? 2 : 3, f;
    battle_pending = i;
    anim_len = 0; anim_pos = 0;
    f = pf;
    if (((nf - f) & 3) == 3) f = push_turn(0, f);
    while (f != nf) f = push_turn(1, f);
}

/* ---- monsters -------------------------------------------------------------- */
static unsigned char monster_can_enter(unsigned char x, unsigned char y)
{
    unsigned char k;
    if (cell(x, y) >= 16) return 0;
    if (x == px && y == py) return 0;
    if ((k = decor_at(x, y)) && BLOCKS(k)) return 0;
    return obj_at(x, y, 0) == 0xFF;
}

/* back to the idle pose before the player acts */
static void calm_monsters(void)
{
    unsigned char i;
    for (i = 0; i < MAX_OBJ; i++) obj_frame[i] = 0;
}

/* one monster turn; returns 1 if anything visible changed.  A monster that
   reaches you starts a battle (engage) instead. */
static unsigned char monsters_turn(void)
{
    unsigned char i, changed = 0;
    if (ai_off || dead || battle_pending != 0xFF) return 0;
    for (i = obj_start[level]; i < obj_start[level + 1]; i++) {
        signed char dx, dy;
        unsigned char adx, ady, nx, ny;
        if (!IS_MONSTER(obj_type[i])) continue;
        if (obj_stun[i]) { obj_stun[i]--; continue; }
        dx = px - obj_x[i]; dy = py - obj_y[i];
        adx = dx < 0 ? -dx : dx; ady = dy < 0 ? -dy : dy;
        if (adx + ady > WAKE_DIST) continue;
        if ((kind_flags[obj_type[i]] & KF_BOSS) && adx + ady > 1) continue;   /* bosses wait */
        if (adx + ady == 1) {                /* adjacent: it attacks           */
            message(MON(obj_type[i])->attack);
            engage(i);
            return 0;
        }
        /* step toward the player: larger axis first, then the other */
        nx = obj_x[i]; ny = obj_y[i];
        if (adx >= ady) nx += dx > 0 ? 1 : -1; else ny += dy > 0 ? 1 : -1;
        if (!monster_can_enter(nx, ny)) {
            nx = obj_x[i]; ny = obj_y[i];
            if (adx >= ady) { if (dy) ny += dy > 0 ? 1 : -1; }
            else { if (dx) nx += dx > 0 ? 1 : -1; }
            if ((nx == obj_x[i] && ny == obj_y[i]) || !monster_can_enter(nx, ny)) continue;
        }
        obj_x[i] = nx; obj_y[i] = ny;
        changed = 1;
    }
    return changed;
}

/* ---- the use button -------------------------------------------------------- */
static void use_ahead(void)
{
    unsigned char nx = px + DX[pf], ny = py + DY[pf], m = cell(nx, ny), k;
    uses++;
    calm_monsters();
    k = monster_at(nx, ny);
    if (k != 0xFF) {
        engage(k);
        return;
    } else if ((k = obj_at(nx, ny, 0)) != 0xFF && (kind_flags[obj_type[k]] & KF_TALK)) {
        talk(k);
        return;
    } else if (k != 0xFF && (kind_flags[obj_type[k]] & KF_SHOP)) {
        shop();
        draw_explore_hud();
        poll_presses();
        return;
    } else if ((k = wall_event(nx, ny)) != 0xFF) {   /* stairs, levers: content events */
        run_event(k);
        return;
    } else if (m == M_DOOR) {
        open_cell(nx, ny);
        SFX_DOOR();
        message("THE DOOR CREAKS OPEN");
    } else if (m == M_LOCKED) {
        if (nkeys) {
            nkeys--;
            open_cell(nx, ny);
            SFX_DOOR();
            message("THE KEY TURNS. THE DOOR|SWINGS OPEN");
        } else {
            SFX_BUMP();
            message("LOCKED. YOU NEED A KEY");
        }
    } else if (m == M_SECRET) {
        open_cell(nx, ny);
        SFX_DOOR();
        message("THE WALL SLIDES AWAY!|A SECRET PASSAGE");
    } else {
        message("NOTHING TO USE HERE");
        return;
    }
    redraw();
}

/* ---- game setup ------------------------------------------------------------ */
static void new_game(void)
{
    unsigned short j;
    unsigned char i;
    for (j = 0; j < LVLSTATE_LEN; j++) LVLSTATE[j] = 0;     /* nothing seen or opened */
    for (i = 0; i < MAX_OBJ; i++) {           /* unused slots get kind 0         */
        const unsigned char *o = obj_init + ((unsigned short)i << 2);
        unsigned char used = i < obj_start[NLEVELS];
        obj_type[i] = used ? o[0] : 0;
        obj_x[i] = used ? o[1] : 0;
        obj_y[i] = used ? o[2] : 0;
        obj_n[i] = used ? o[3] : 0;
        obj_frame[i] = 0;
        obj_stun[i] = 0;
    }
    for (i = 0; i < sizeof(ev_done); i++) ev_done[i] = 0;
    for (i = 0; i < 4; i++) quest_flags[i] = 0;
    level = START_L;
    load_level_map(level);
    px = START_X; py = START_Y; pf = START_F;
    new_player();
    dead = 0; won = 0; map_open = 0; battle_pending = 0xFF; in_battle = 0; ending_pending = 0;
    mark_visited();
    music_play(level_music[level]);
    draw_explore_hud();
    message(text_intro);
    redraw();
}

void game_main(void)
{
    flip_pending = 0;
    frame_count = 0; last_flip = 0; last_action = 0;
    frames_rendered = 0;
    md_init();                       /* VDP, palette, HUD tiles, VInt (md.c)  */

    back_buf = 0;
    moves = turns = bumps = uses = hits_taken = kills = 0;
    last_frame_vblanks = 0;
    quick_mode = 0; ai_off = 0; last_msg = 0xFF; battle_pending = 0xFF;
    pad = prev_pad = 0;
    pad_edges = 0; isr_prev = 0;
    b1_armed = b1_used = 0;
    rng = 0x5A;

    draw_static_hud();
    saves_made = loads_made = 0;
    in_title = ending_seen = in_ending = 0;
    start_menu();
    game_ready = 1;

    for (;;) {
        unsigned short pressed, seen;
        pad = pad_status();
        ints_off();
        pressed = pad_edges | (pad & ~prev_pad);
        pad_edges = 0;
        ints_on();
        seen = pad | pressed;            /* held now, or tapped meanwhile      */
        rng += (unsigned char)pad;   /* stir the RNG with player timing      */

        if (dbg_level != 0xFF && anim_pos >= anim_len) {
            change_level(dbg_level, px, py, pf);
            dbg_level = 0xFF;
            draw_inventory();
            redraw();
        }
        if (anim_pos >= anim_len) minimap_update();   /* redraws only when you moved */
        if (anim_pos >= anim_len && ending_pending && !dead) {
            ending();
            prev_pad = pad = pad_status();
            continue;
        }
        if (anim_pos >= anim_len && battle_pending != 0xFF && !dead) {
            unsigned char b = battle_pending;
            battle_pending = 0xFF;
            battle(b);                       /* blocking; draws its own screens */
            if (!dead) { draw_explore_hud(); redraw(); }
            last_action = frame_count;
            prev_pad = pad = pad_status();
            continue;
        }
        if (anim_pos >= anim_len) {
            if (dead) {
                if (pressed & KEY_OK) {
                    if (load_game()) message("YOU AWAKEN WHERE YOU|LAST SAVED...");
                    else new_game();
                }
            } else if (map_open) {
                if (pressed & (PORT_A_KEY_2 | KEY_OK)) {
                    map_open = 0;
                    clear_message();
                    redraw();
                } else if (pressed & (PORT_A_KEY_LEFT | PORT_A_KEY_RIGHT)) {
                    quick_mode ^= 1;
                    message(quick_mode ? "STEP MODE: QUICK" : "STEP MODE: SMOOTH");
                } else if (pressed & PORT_A_KEY_UP) {     /* the first consumable */
                    if (hp == maxhp && items[0]) message("YOU ARE ALREADY HEALTHY");
                    else if (use_item(0)) message(cons_use[0]);
                }
            } else if (pressed & (PORT_A_KEY_2 | KEY_START)) {
                pause_menu();                /* blocking; may open the map      */
                poll_presses();
                prev_pad = pad = pad_status();
                continue;
            } else {
                unsigned char r = (pf + 1) & 3;
                if (pressed & KEY_MODE) {    /* Y: step mode (6-button pads)   */
                    quick_mode ^= 1;
                    message(quick_mode ? "STEP MODE: QUICK" : "STEP MODE: SMOOTH");
                }
                if (pressed & PORT_A_KEY_1) { b1_armed = 1; b1_used = 0; }
                if (pad & PORT_A_KEY_1) {
                    if (seen & PORT_A_KEY_RIGHT) { b1_used = 1; start_move(DX[r], DY[r], 1, 1); }
                    else if (seen & PORT_A_KEY_LEFT) { b1_used = 1; start_move(-DX[r], -DY[r], 0, 1); }
                } else if (b1_armed) {       /* released without a direction  */
                    b1_armed = 0;
                    if (!b1_used) {
                        use_ahead();     /* acting costs a turn               */
                        if (battle_pending == 0xFF) {
                            monsters_turn();
                            if (battle_pending == 0xFF) redraw();
                        }
                    }
                    last_action = frame_count;
                } else if (seen & KEY_SRIGHT)    /* X / Z: strafe (6-button)  */
                    start_move(DX[r], DY[r], 1, 1);
                else if (seen & KEY_SLEFT)
                    start_move(-DX[r], -DY[r], 0, 1);
                else if (seen & PORT_A_KEY_UP)
                    start_move(DX[pf], DY[pf], 1, 0);
                else if (seen & PORT_A_KEY_DOWN)
                    start_move(-DX[pf], -DY[pf], 0, 0);
                else if (seen & PORT_A_KEY_RIGHT)
                    start_turn(1);
                else if (seen & PORT_A_KEY_LEFT)
                    start_turn(0);
                else if ((unsigned short)(frame_count - last_action) > IDLE_TICK) {
                    last_action = frame_count;     /* monsters act while you wait */
                    calm_monsters();
                    if (monsters_turn()) redraw();
                }
            }
        }
        prev_pad = pad;

        if (anim_pos < anim_len) {
            unsigned char k = anim_pos;
            render_and_flip(seq_cx[k], seq_cy[k], seq_f[k], seq_pose[k]);
            anim_pos++;
            if (anim_pos == anim_len) {
                unsigned char moved = seq_cx[k] != px || seq_cy[k] != py, turned = seq_f[k] != pf;
                px = seq_cx[k]; py = seq_cy[k]; pf = seq_f[k];
                if (moved) { SFX_STEP(); enter_cell(); }
                if ((moved || turned) && battle_pending == 0xFF) {
                    if (monsters_turn() && anim_pos >= anim_len) redraw();
                    last_action = frame_count;
                }
            }
        } else {
            wait_vblank();
        }
        sfx_update();
    }
}
