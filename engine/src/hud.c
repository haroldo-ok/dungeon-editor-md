/* SMS Dungeon - the HUD (ROM bank 0): text, the screen layouts compiled from
   tools/screens.txt, live fields and the minimap.

   Every screen is a draw list (scr_ops) plus a table of where its fields sit
   (scr_fld).  Code never names a screen position: it asks fld(F_HP) and
   prints there, so moving things only means editing screens.txt.           */

#include "engine.h"
#include "core.h"
#include "game.h"


unsigned char cur_screen;            /* S_* last drawn                          */
unsigned char fx, fy, fw;            /* the field found by fld()                */
unsigned char msg_shown;

/* ---- tiles and text ---------------------------------------------------------- */
void put_tile(unsigned char x, unsigned char y, unsigned short t)
{
    nt_put(x, y, t);              /* RAM shadow; the VInt flushes it */
}

unsigned char glyph(char c)
{
    return glyph_tab[(c - 32) & 127];
}

/* prints until NUL or '|'; returns pointer to the stop character */
const char *print(unsigned char x, unsigned char y, const char *s)
{
    while (*s && *s != '|') put_tile(x++, y, T_FONT + glyph(*s++));
    return s;
}

void print_num2(unsigned char x, unsigned char y, unsigned char v)
{
    put_tile(x, y, T_FONT + glyph('0' + v / 10));
    put_tile(x + 1, y, T_FONT + glyph('0' + v % 10));
}

void print_num(unsigned char x, unsigned char y, unsigned short v, unsigned char digits)
{
    x += digits;
    while (digits--) {
        put_tile(--x, y, T_FONT + glyph('0' + v % 10));
        v /= 10;
    }
}

/* paced run of one tile from x,y (one address set) */
static void fill_run(unsigned char x, unsigned char y, unsigned char n, unsigned short t)
{
    nt_fill(x, y, n, t);
}

/* blank: see-through over the view (its rows), the background below it */
static unsigned short blank_tile(unsigned char y)
{
    return y < VIEW_TROWS ? T_HOLE : T_BG;
}

void clear_row(unsigned char y)
{
    fill_run(0, y, 32, blank_tile(y));
}

/* an opaque bar across the screen (a message or menu shown over the view) */
void panel_row(unsigned char y)
{
    fill_run(0, y, 32, T_BG);
}

/* ---- fields --------------------------------------------------------------------- */
/* look up field f on the current screen; 0 if this screen does not show it */
unsigned char fld(unsigned char f)
{
    const unsigned char *p = scr_fld + (cur_screen * NFIELDS + f) * 3;
    fx = p[0]; fy = p[1]; fw = p[2];
    return fx != 0xFF;
}

void clear_menu(void)                /* the menu row and its hint            */
{
    if (fld(F_U)) clear_row(fy);
    if (fld(F_W)) clear_row(fy);
}

void clear_ui(void)                  /* message box + menu rows              */
{
    msg_shown = 1;
    clear_message();
    clear_menu();
}

/* ---- messages ------------------------------------------------------------------- */
/* print one message line: stops at '|', NUL, or wraps at the last space that
   fits the box; returns where the next line starts */
static const char *print_line(unsigned char x, unsigned char y, unsigned char w, const char *s)
{
    unsigned char len = 0, cut, i;
    while (s[len] && s[len] != '|') len++;
    cut = len;
    if (len > w) {
        cut = w;
        while (cut && s[cut] != ' ') cut--;
        if (!cut) cut = w;
    }
    for (i = 0; i < cut; i++) put_tile(x + i, y, T_FONT + glyph(s[i]));
    s += cut;
    if (*s == '|' || *s == ' ') s++;
    return s;
}

/* two-line message in the box 's'; '|' forces the break, long lines wrap */
void message(const char *s)
{
    unsigned char x, y, w;
    fld(F_S);
    x = fx; y = fy; w = fw;
    panel_row(y); panel_row(y + 1);
    s = print_line(x, y, w, s);
    if (*s) print_line(x, y + 1, w, s);
    msg_shown = 1;
}

/* message k of the content (msg_tab) */
void message_id(unsigned char k)
{
    message(msg_tab[k]);
}

void clear_message(void)
{
    if (msg_shown) {
        fld(F_S);
        clear_row(fy); clear_row(fy + 1);
        msg_shown = 0;
    }
}

/* ---- screens ---------------------------------------------------------------------- */
static void frame(unsigned char x0, unsigned char y0, unsigned char x1, unsigned char y1)
{
    unsigned char i;
    put_tile(x0, y0, T_FRAME + 0);
    put_tile(x1, y0, T_FRAME + 2);
    put_tile(x0, y1, T_FRAME + 5);
    put_tile(x1, y1, T_FRAME + 7);
    for (i = x0 + 1; i < x1; i++) {
        put_tile(i, y0, T_FRAME + 1);
        put_tile(i, y1, T_FRAME + 6);
    }
    for (i = y0 + 1; i < y1; i++) {
        put_tile(x0, i, T_FRAME + 3);
        put_tile(x1, i, T_FRAME + 4);
    }
}

extern unsigned char mm_dirty;
extern unsigned char map_open;     /* game.c: the automap is up */

/* draw screen s from its draw list.  Other screens are drawn over the explore
   screen (rows the same as explore's are left alone), so coming from any
   other screen the explore screen is put back first. */
void draw_screen(unsigned char s)
{
    const unsigned char *p;
    unsigned char x, y, n;
    if (s != S_EXPLORE && cur_screen != S_EXPLORE) draw_screen(S_EXPLORE);
    if (msg_shown) clear_message();  /* (bars over the view span the whole width) */
    clear_menu();
    cur_screen = s;
    p = scr_ops + scr_op_start[s];
    for (;;) {
        switch (*p++) {
        case 1: clear_row(*p++); break;
        case 2: fill_run(p[0], p[1], p[2], blank_tile(p[1])); p += 3; break;
        case 5: fill_run(p[0], p[1], p[2], T_BG); p += 3; break;     /* a panel */
        case 3: frame(p[0], p[1], p[2], p[3]); p += 4; break;
        case 4:
            x = p[0]; y = p[1]; n = p[2]; p += 3;
            while (n--) { put_tile(x++, y, *p == ' ' ? T_BG : T_FONT + glyph(*p)); p++; }
            break;
        default:
            msg_shown = 0;
            mm_dirty = 1;
            if (fld(F_N)) {                  /* the level name, on any screen  */
                fill_run(fx, fy, fw, T_BG);
                print(fx, fy, level_name[level]);
            }
            return;
        }
    }
}

/* ---- live fields ---------------------------------------------------------------- */
static void slash_pair(unsigned char a, unsigned char b)    /* "24/24" at fx,fy */
{
    print_num2(fx, fy, a);
    put_tile(fx + 2, fy, T_FONT + glyph('/'));
    print_num2(fx + 3, fy, b);
}

void draw_status(void)               /* HP / MP / level                        */
{
    if (fld(F_H)) slash_pair(hp, maxhp);
    if (fld(F_P)) slash_pair(mp, maxmp);
    if (fld(F_L)) print_num2(fx, fy, plv);
}

void draw_items(void)                /* POT01 ETH00 ELX00                       */
{
    unsigned char i;
    if (!fld(F_I)) return;
    for (i = 0; i < NCONS; i++) {
        print(fx + i * 6, fy, cons_hud[i]);
        print_num2(fx + i * 6 + 3, fy, items[i]);
    }
}

void draw_inventory(void)            /* keys, potions, gold, level name        */
{
    if (fld(F_K)) print_num(fx, fy, nkeys, 1);
    draw_items();
    if (fld(F_G)) print_num(fx, fy, gold, 4);
    if (fld(F_N)) {
        fill_run(fx, fy, fw, T_BG);
        print(fx, fy, level_name[level]);
    }
}

void draw_explore_hud(void)
{
    draw_screen(S_EXPLORE);
    draw_status();
    draw_inventory();
}

/* whole screen to background, then the explore screen (at power on) */
void draw_static_hud(void)
{
    unsigned char y;
    for (y = 0; y < SCR_ROWS; y++) clear_row(y);
    cur_screen = S_EXPLORE;
    draw_explore_hud();
}

/* ---- minimap -----------------------------------------------------------------------
   MM_W x MM_H cells around you, north up, one tile per cell.  Like the automap
   it shows cells you have visited and the walls next to them.  The 9 tiles
   are recoloured for each texture set (minimap_tiles, on level change).     */
unsigned char mm_dirty, mm_x, mm_y, mm_f;

static unsigned char seen(unsigned char x, unsigned char y)
{
    unsigned short i = MAP_IDX(x, y);
    return VISITED(level)[i >> 3] & (1 << (i & 7));
}

static unsigned short mm_cell(signed char x, signed char y)
{
    unsigned char m;
    if ((unsigned char)x > MAP_W - 1 || (unsigned char)y > MAP_W - 1) return T_BG;
    m = map_ram[MAP_IDX(x, y)];
    if (m < 16) return seen(x, y) ? MM_TILE(1) : T_BG;
    if (!((x > 0 && seen(x - 1, y)) || (x < MAP_W - 1 && seen(x + 1, y)) ||
          (y > 0 && seen(x, y - 1)) || (y < MAP_W - 1 && seen(x, y + 1)))) return T_BG;
    if (m == M_DOOR) return MM_TILE(2);
    if (m == M_LOCKED) return MM_TILE(3);
    if (m == M_STAIRS) return MM_TILE(4);
    return MM_TILE(0);
}

void minimap_update(void)
{
    unsigned char r, c;
    unsigned short t[MAX_MM];
    if (!MM_W || !scr_mm[cur_screen]) return;
    if (map_open) {                  /* the automap fills the view: no minimap over it */
        if (mm_dirty != 2) {
            for (r = 0; r < MM_H; r++) nt_fill(MM_X, MM_Y + r, MM_W, T_HOLE);
            mm_dirty = 2;
        }
        return;
    }
    if (!mm_dirty && px == mm_x && py == mm_y && pf == mm_f) return;
    mm_dirty = 0; mm_x = px; mm_y = py; mm_f = pf;
    for (r = 0; r < MM_H; r++) {
        signed char wy = (signed char)py - MM_H / 2 + r;
        for (c = 0; c < MM_W; c++) {
            signed char wx = (signed char)px - MM_W / 2 + c;
            t[c] = (wx == (signed char)px && wy == (signed char)py) ? MM_TILE(5 + pf) : mm_cell(wx, wy);
        }
        for (c = 0; c < MM_W; c++) nt_put(MM_X + c, MM_Y + r, t[c]);
    }
}

/* upload texture set t's minimap tiles */
void minimap_tiles(unsigned char t)
{
    md_upload_sms_tiles(theme_mmt + (unsigned short)t * 288, MM_TILE(0), 9);
    mm_dirty = 1;
}
