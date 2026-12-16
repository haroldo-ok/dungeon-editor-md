/* Out-of-battle menus: equipment, items, the merchant (shop + inn), the
   status screen, the pause menu and the battery save.  Bank 0.

   Battery save: the cartridge's battery RAM (odd bytes from 0x200001, via
   SGDK's SRAM_*).  The saved block is the level state (visited + opened
   bitmaps, so a map is rebuilt from ROM) followed by the state block
   (state.c's field list) - no pointers, only ids and counters, so
   saves survive rebuilds that keep state.c's layout.                        */

#include "engine.h"
#include "core.h"
#include "game.h"

/* ---- equipment & items (tables in gen.c, from tools/content.py) ----------- */
unsigned char saves_made, loads_made;

unsigned char eff_atk(void) { return patk + weapon_atk[weapon < NWEAPONS ? weapon : 0]; }
unsigned char eff_def(void) { return pdef + armor_def[armor < NARMORS ? armor : 0]; }

static char mbuf[48];
static unsigned char mp_;
static void mb_str(const char *s) { while (*s && mp_ < 47) mbuf[mp_++] = *s++; mbuf[mp_] = 0; }
static void mb_num(unsigned short v)
{
    char t[6];
    unsigned char n = 0;
    do { t[n++] = '0' + v % 10; v /= 10; } while (v);
    while (n && mp_ < 47) mbuf[mp_++] = t[--n];
    mbuf[mp_] = 0;
}
static void mb_start(const char *s) { mp_ = 0; mbuf[0] = 0; mb_str(s); }

static const char *menu[5];          /* menus built from the item tables         */


/* drink / use consumable i; 0 if you have none */
unsigned char use_item(unsigned char i)
{
    if (!items[i]) {
        mb_start("YOU HAVE NO "); mb_str(cons_name[i]); mb_str("S");
        message(mbuf);
        return 0;
    }
    items[i]--;
    hp = hp + cons_hp[i] > maxhp ? maxhp : hp + cons_hp[i];
    mp = mp + cons_mp[i] > maxmp ? maxmp : mp + cons_mp[i];
    sfx_play(cons_sfx[i]);
    draw_status();
    draw_inventory();
    return 1;
}

/* used from the pause menu and in battle; 1 if something was used */
unsigned char use_item_menu(void)
{
    unsigned char i;
    mb_start("");
    for (i = 0; i < NCONS; i++) {
        mb_str(cons_name[i]); mb_str(" "); mb_num(items[i]);
        if (i + 1 < NCONS) mb_str("  ");
        menu[i] = cons_name[i];
    }
    menu[NCONS] = "BACK";
    message(mbuf);
    i = ui_menu(menu, NCONS + 1);
    if (i >= NCONS) return 0;
    if (!use_item(i)) { say(mbuf); return 0; }
    say(cons_use[i]);
    return 1;
}

/* ---- the merchant: stock depends on the level (shop_* tables) --------------- */
static const char * const SHOP_MENU[4] = { "WEAPON", "ARMOR", "ITEMS", "INN" };
static const char * const BUY_MENU[2] = { "BUY", "NO" };

static unsigned char pay(unsigned short cost)
{
    if (gold < cost) { say("YOU CAN'T AFFORD THAT"); return 0; }
    gold -= cost;
    SFX_PICKUP();
    draw_inventory();
    return 1;
}

/* offer the next tier of weapon or armour, if this merchant stocks it */
static void offer(unsigned char is_armor)
{
    unsigned char cur = is_armor ? armor : weapon, nxt = cur + 1;
    const char *name;
    unsigned short cost;
    if (nxt > (is_armor ? shop_amax[level] : shop_wmax[level])) {
        say(is_armor ? "YOU WEAR THE BEST ARMOR|I HAVE" : "YOU CARRY THE FINEST|BLADE I HAVE");
        return;
    }
    cost = is_armor ? armor_cost[nxt] : weapon_cost[nxt];
    name = is_armor ? armor_name[nxt] : weapon_name[nxt];
    mb_start(name);
    mb_str(" +");
    mb_num(is_armor ? armor_def[nxt] : weapon_atk[nxt]);
    mb_str(is_armor ? " DEF|FOR " : " ATK|FOR ");
    mb_num(cost);
    mb_str(" GOLD. BUY IT?");
    message(mbuf);
    if (ui_menu((const char **)BUY_MENU, 2) != 0) return;
    if (!pay(cost)) return;
    if (is_armor) armor = nxt; else weapon = nxt;
    mb_start("YOU EQUIP THE ");
    mb_str(name);
    say(mbuf);
}

static void goods(void)
{
    unsigned char i, n, sel, which[MAX_CONS];
    for (;;) {
        mb_start("");
        for (i = n = 0; i < NCONS; i++) {
            if (!(shop_goods[level] & (1 << i))) continue;
            if (n) mb_str("  ");
            mb_str(cons_name[i]); mb_str(" "); mb_num(cons_cost[i]); mb_str("G");
            menu[n] = cons_name[i];
            which[n++] = i;
        }
        menu[n] = "BACK";
        message(mbuf);
        sel = ui_menu(menu, n + 1);
        if (sel >= n) return;
        i = which[sel];
        if (pay(cons_cost[i])) {
            if (items[i] < 99) items[i]++;
            draw_inventory();
            mb_start("ONE "); mb_str(cons_name[i]); mb_str(". ANYTHING ELSE?");
            say(mbuf);
        }
    }
}

void shop(void)
{
    clear_ui();
    say("WELCOME, TRAVELLER!|WHAT WILL IT BE?");
    for (;;) {
        mb_start("YOUR GOLD: "); mb_num(gold);
        message(mbuf);
        switch (ui_menu((const char **)SHOP_MENU, 4)) {
        case 0: offer(0); break;
        case 1: offer(1); break;
        case 2: goods(); break;
        case 3:
            mb_start("A WARM BED FOR "); mb_num(shop_inn[level]); mb_str(" GOLD.|STAY THE NIGHT?");
            message(mbuf);
            if (ui_menu((const char **)BUY_MENU, 2) == 0 && pay(shop_inn[level])) {
                hp = maxhp; mp = maxmp;
                draw_status();
                SFX_MAGIC();
                say("YOU SLEEP SOUNDLY AND|WAKE FULLY RESTORED");
            }
            break;
        default:
            say("SAFE TRAVELS!");
            return;
        }
    }
}

/* ---- status screen ------------------------------------------------------------ */
static void status_screen(void)
{
    draw_screen(S_STATUS);
    draw_status();
    draw_items();
    if (fld(F_X)) print_num(fx, fy, xp, 4);
    if (fld(F_Q) && plv < MAX_LEVEL) print_num(fx, fy, next_xp[plv - 1], 4);
    if (fld(F_A)) print_num2(fx, fy, eff_atk());
    if (fld(F_D)) print_num2(fx, fy, eff_def());
    if (fld(F_R)) print(fx, fy, weapon_name[weapon < NWEAPONS ? weapon : 0]);
    if (fld(F_O)) print(fx, fy, armor_name[armor < NARMORS ? armor : 0]);
    poll_presses();
    while (!(poll_presses() & (KEY_OK | PORT_A_KEY_2))) { wait_vblank(); sfx_update(); }
}

/* ---- pause menu (button 2) ------------------------------------------------------ */
static const char * const PAUSE_MENU[4] = { "MAP", "ITEM", "STATUS", "SAVE" };

void pause_menu(void)
{
    clear_ui();
    message("PAUSED");
    switch (ui_menu((const char **)PAUSE_MENU, 4)) {
    case 0:
        draw_explore_hud();
        open_automap();
        return;
    case 1:
        use_item_menu();
        break;
    case 2:
        status_screen();
        break;
    case 3:
        if (save_game()) say("YOUR PROGRESS IS SAVED");
        else say("THE SAVE FAILED!");
        break;
    }
    draw_explore_hud();
}

/* ---- battery save --------------------------------------------------------------- */
unsigned short state_len(void);
unsigned char *state_byte(unsigned short i);
#define MAPS       LVLSTATE                  /* visited + opened bitmaps       */
#define MAPS_LEN   LVLSTATE_LEN
#define SRAM_ON()  sram_on()
#define SRAM_OFF() sram_off()
static char MAGIC[4] = { 'E', 0, 0, 0 };   /* 'E' + the content's save id (SAVE_ID0..2) */

/* the save = level state + the state block, treated as one byte stream */
static unsigned short save_len(void) { return MAPS_LEN + state_len(); }
static unsigned char *save_byte(unsigned short i)
{
    return i < MAPS_LEN ? MAPS + i : state_byte(i - MAPS_LEN);
}

static unsigned short checksum(unsigned short n)
{
    unsigned short s = 0x1234, i;
    for (i = 0; i < n; i++) s = (s << 1 | s >> 15) ^ *save_byte(i);
    return s;
}

/* header: magic[4], length[2], data, checksum[2] */
static void set_magic(void)          /* saves belong to one game (content) */
{
    MAGIC[1] = SAVE_ID0; MAGIC[2] = SAVE_ID1; MAGIC[3] = SAVE_ID2;
}

unsigned char save_valid(void)
{
    unsigned short n, i, c, s = 0x1234;
    unsigned char ok = 1;
    set_magic();
    SRAM_ON();
    for (i = 0; i < 4; i++) if (sram_rd(i) != (unsigned char)MAGIC[i]) ok = 0;
    n = sram_rd(4) | (sram_rd(5) << 8);
    if (n != save_len()) ok = 0;
    if (ok) {
        for (i = 0; i < n; i++) s = (s << 1 | s >> 15) ^ sram_rd(6 + i);
        c = sram_rd(6 + n) | (sram_rd(7 + n) << 8);
        if (c != s) ok = 0;
    }
    SRAM_OFF();
    return ok;
}

unsigned char save_game(void)
{
    unsigned short n, i, c;
    unsigned char ok;
    n = save_len();
    c = checksum(n);
    set_magic();
    SRAM_ON();
    for (i = 0; i < 4; i++) sram_wr(i, MAGIC[i]);
    sram_wr(4, n & 255); sram_wr(5, n >> 8);
    for (i = 0; i < n; i++) sram_wr(6 + i, *save_byte(i));
    sram_wr(6 + n, c & 255); sram_wr(7 + n, c >> 8);
    SRAM_OFF();
    ok = save_valid();                       /* read back and verify           */
    if (ok) { saves_made++; SFX_PICKUP(); }
    return ok;
}

unsigned char load_game(void)
{
    unsigned short n = save_len(), i;
    if (!save_valid()) return 0;
    SRAM_ON();
    for (i = 0; i < n; i++) *save_byte(i) = sram_rd(6 + i);
    SRAM_OFF();
    loads_made++;
    after_load();
    return 1;
}
