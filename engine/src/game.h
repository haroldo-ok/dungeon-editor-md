#ifndef GAME_H
#define GAME_H
/* shared between game.c (exploration, ROM bank 1) and battle.c (bank 0) */

/* player */
extern unsigned char level, px, py, pf;
extern unsigned char hp, maxhp, mp, maxmp, plv, patk, pdef;
extern unsigned char items[MAX_CONS], nkeys, weapon, armor;
extern unsigned short xp, gold;
extern unsigned char won, quick_mode;
extern unsigned char dead, ai_off, in_battle;
extern unsigned char ev_done[(MAX_EV + 8) / 8];
extern unsigned short kills, hits_taken;
extern unsigned char back_buf;

/* objects */
extern unsigned char obj_type[MAX_OBJ], obj_x[MAX_OBJ], obj_y[MAX_OBJ], obj_n[MAX_OBJ], obj_stun[MAX_OBJ];
extern unsigned char obj_frame[MAX_OBJ];
#define IS_MONSTER(t) ((unsigned char)((t) - 1) < NMON)      /* kinds 1..NMON */
#define BLOCKS(t)     (kind_flags[t] & KF_BLOCKS)

/* HUD / text */
void put_tile(unsigned char x, unsigned char y, unsigned short t);
unsigned char glyph(char c);
const char *print(unsigned char x, unsigned char y, const char *s);
void print_num2(unsigned char x, unsigned char y, unsigned char v);
void clear_row(unsigned char y);
void message(const char *s);
void message_id(unsigned char k);    /* content message k (text bank)         */
void clear_message(void);
void draw_status(void);
void draw_explore_hud(void);
/* hud.c: screens from tools/screens.txt */
extern unsigned char cur_screen, fx, fy, fw, msg_shown, mm_dirty;
unsigned char fld(unsigned char f);  /* field f on this screen? sets fx, fy, fw */
void draw_screen(unsigned char s);
void draw_static_hud(void);
void draw_items(void);
void clear_menu(void);
void panel_row(unsigned char y);     /* an opaque bar (message / menu over the view) */
void clear_ui(void);
void minimap_update(void);
void minimap_tiles(unsigned char t);
void print_num(unsigned char x, unsigned char y, unsigned short v, unsigned char digits);

/* sound */
void sfx_play(unsigned char id);     /* a digital (PCM) effect on the XGM2 driver (core.c): sfx_tab */
void sfx_update(void);
#define SFX_BUMP()   sfx_play(SND_BUMP)
#define SFX_STEP()   sfx_play(SND_STEP)
#define SFX_MENU()   sfx_play(SND_MENU)
#define SFX_HURT()   sfx_play(SND_HURT)
#define SFX_HIT()    sfx_play(SND_HIT)
#define SFX_DOOR()   sfx_play(SND_DOOR)
#define SFX_PICKUP() sfx_play(SND_PICKUP)
#define SFX_MAGIC()  sfx_play(SND_MAGIC)
#define SFX_WIN()    sfx_play(SND_WIN)

unsigned char rnd(void);
void render_and_flip(unsigned char cx, unsigned char cy, unsigned char f, unsigned char pose);
void present(unsigned char cx, unsigned char cy, unsigned char f, unsigned char pose);
void redraw(void);

/* battle.c */
void battle(unsigned char obj);      /* blocking; returns when it is over      */
void new_player(void);
unsigned char ui_menu(const char **items, unsigned char n);   /* 0xFF = back */
void say(const char *s);             /* message + short pause                   */
unsigned short poll_presses(void);
extern volatile unsigned char bt_say_frames;

/* menus.c */
unsigned char eff_atk(void);
unsigned char eff_def(void);
unsigned char use_item_menu(void);   /* any consumable; 1 if one was used      */
unsigned char use_item(unsigned char i);   /* drink one; 0 if you have none      */
void shop(void);
void pause_menu(void);
unsigned char save_game(void);
unsigned char load_game(void);       /* 1 = a valid save was restored           */
unsigned char save_valid(void);
extern unsigned char saves_made, loads_made;

/* game.c */
void open_cell(unsigned char x, unsigned char y);
unsigned char obj_at(unsigned char x, unsigned char y, unsigned char type);
void mark_visited(void);
void change_level(unsigned char l, unsigned char x, unsigned char y, unsigned char f);
extern unsigned char last_msg, ending_pending;
/* script.c: events and NPC talk */
void run_script(unsigned short code, unsigned char ex, unsigned char ey);
extern unsigned char quest_flags[4];
void draw_inventory(void);
void open_automap(void);
void after_load(void);
#endif
