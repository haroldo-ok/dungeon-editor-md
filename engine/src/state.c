/* Everything a save game needs besides the level state (visited + opened
   bitmaps).  The SMS build relied on the linker keeping these variables
   together in declaration order; GCC with LTO doesn't promise that, so the
   save walks an explicit field list instead.  new_game()/new_player()
   initialise all of it.                                                    */
#include "engine.h"
#include "game.h"

unsigned char level, px, py, pf;     /* level, resting cell, facing (0 N,1 E,2 S,3 W) */
unsigned char hp, maxhp, mp, maxmp, plv, patk, pdef;
unsigned char items[MAX_CONS], nkeys, weapon, armor;
unsigned char quest_flags[4];        /* NPC / quest flags (content: SET, IF FLAG) */
unsigned short xp, gold;
unsigned char won, quick_mode;
unsigned char obj_type[MAX_OBJ], obj_x[MAX_OBJ], obj_y[MAX_OBJ], obj_n[MAX_OBJ], obj_stun[MAX_OBJ];
unsigned char ev_done[(MAX_EV + 8) / 8];

#define F(v) { (unsigned char *)&(v), sizeof(v) }
static const struct { unsigned char *p; unsigned short n; } FIELDS[] = {
    F(level), F(px), F(py), F(pf), F(hp), F(maxhp), F(mp), F(maxmp), F(plv), F(patk), F(pdef),
    F(items), F(nkeys), F(weapon), F(armor), F(quest_flags), F(xp), F(gold), F(won), F(quick_mode),
    F(obj_type), F(obj_x), F(obj_y), F(obj_n), F(obj_stun), F(ev_done),
};
#define NF (sizeof(FIELDS) / sizeof(FIELDS[0]))

unsigned short state_len(void)
{
    unsigned short i, n = 0;
    for (i = 0; i < NF; i++) n += FIELDS[i].n;
    return n;
}

unsigned char *state_byte(unsigned short i)
{
    unsigned short k;
    for (k = 0; k < NF; k++) {
        if (i < FIELDS[k].n) return FIELDS[k].p + i;
        i -= FIELDS[k].n;
    }
    return FIELDS[0].p;
}
