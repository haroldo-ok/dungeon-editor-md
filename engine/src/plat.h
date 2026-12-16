/* Genesis platform shim: what the game code used to get from SMSlib and the
   Z80 memory map.  Game files include only this (and engine.h), never
   genesis.h, so SGDK names can't collide with the game's.                   */
#ifndef PLAT_H
#define PLAT_H

/* pad bits, SMS-compatible low byte + Genesis extras */
#define PORT_A_KEY_UP     0x0001
#define PORT_A_KEY_DOWN   0x0002
#define PORT_A_KEY_LEFT   0x0004
#define PORT_A_KEY_RIGHT  0x0008
#define PORT_A_KEY_1      0x0010   /* B (also A when not strafing)          */
#define PORT_A_KEY_2      0x0020   /* C                                     */
#define KEY_STRAFE        0x0040   /* A held: L/R strafe                    */
#define KEY_START         0x0080   /* Start: pause / confirm                */
#define KEY_SLEFT         0x0100   /* X (6-button): strafe left             */
#define KEY_SRIGHT        0x0200   /* Z (6-button): strafe right            */
#define KEY_MODE          0x0400   /* Y (6-button): step mode               */
#define KEY_OK            (PORT_A_KEY_1 | KEY_START)

unsigned short pad_status(void);     /* held buttons (latched in VInt)        */
void wait_vblank(void);
void ints_off(void);
void ints_on(void);

/* VDP glue (md.c).  The game never touches the VDP itself: name-table writes
   go to a RAM shadow that the VInt flushes, tile uploads are done with
   interrupts off between frames.                                           */
void nt_put(unsigned char x, unsigned char y, unsigned short t);
void nt_fill(unsigned char x, unsigned char y, unsigned char n, unsigned short t);
void md_upload_sms_tiles(const unsigned char *planar, unsigned short first, unsigned short count);
void md_arrow(short x, short y);     /* battle target pointer (16x16)         */
void md_arrow_off(void);
void md_view_palette(unsigned char p);  /* the 3D view's palette (content pal_tab) */
void md_hud_palette(void);              /* the HUD's palette (HUD_PAL) */
void md_title_picture(void);            /* full-screen title picture (TITLE_MODE 2) */


/* battery RAM (SGDK SRAM_*) */
void sram_on(void);
void sram_off(void);
unsigned char sram_rd(unsigned short i);
void sram_wr(unsigned short i, unsigned char v);

/* test hooks (tests poke these through the symbol map) */
extern volatile unsigned short title_skip;
/* keep a variable (and its stores) for tests that read RAM by symbol */
#define TESTHOOK __attribute__((used, externally_visible))
#endif
