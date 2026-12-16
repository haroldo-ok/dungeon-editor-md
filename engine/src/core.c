/* Everything the vertical interrupt touches: counters, the pad latch and
   the music state, plus the sound effects.  (The view upload/flip is md.c.)

   Sound is SGDK's XGM2 driver on the Z80.  The songs are VGM files rendered
   from the game's note data (tools/mkvgm.py: FM lead, bass and echo, PSG
   drums) and compiled to XGM2 by rescomp; the effects are 13.3 kHz PCM
   samples (tools/mksfx.py) the driver mixes on the YM2612 DAC, on PCM
   channels 2 and 3 with priorities.  The 68000 never writes the sound chips
   itself any more.                                                         */
#include <genesis.h>
#include "engine.h"
#include "core.h"
#include "game.h"
#include "music.h"

volatile unsigned short frame_count; /* VBlank counter                         */
unsigned short last_flip;
unsigned char last_frame_vblanks;    /* VBlanks the previous rendered frame took */
TESTHOOK unsigned short frames_rendered;
TESTHOOK unsigned char shown_cx, shown_cy, shown_f, shown_pose;   /* what is on screen */
volatile unsigned char flip_pending; /* a finished view waits for the VInt     */
volatile unsigned short pad_edges;   /* buttons newly pressed since last poll  */
unsigned short isr_prev;
unsigned char pend_src, pend_buf, pend_cx, pend_cy, pend_f, pend_pose;

TESTHOOK unsigned char music_cur = MUS_NONE;  /* playing song id (tests read this) */
unsigned char music_after = MUS_NONE;         /* song to start when a jingle ends   */
TESTHOOK unsigned char music_notes;           /* songs started (tests)              */
TESTHOOK unsigned short sfx_count;            /* effects started (tests)            */
static u8 jingle_wait;

static void music_frame(void);

void frame_isr(void)
{
    frame_count++;
    music_frame();
    {                                    /* taps during a long render count */
        unsigned short cur = pad_status();
        pad_edges |= cur & ~isr_prev;
        isr_prev = cur;
    }
}

void flip_done(void)
{
    shown_cx = pend_cx; shown_cy = pend_cy; shown_f = pend_f; shown_pose = pend_pose;
    last_frame_vblanks = (unsigned char)(frame_count - last_flip);
    last_flip = frame_count;
    frames_rendered++;
    flip_pending = 0;
}

/* ---- music ------------------------------------------------------------------ */
void music_init(void)                /* once at boot, before interrupts run */
{
    XGM2_loadDriver(TRUE);
    XGM2_setLoopNumber(-1);          /* looping songs loop forever           */
    XGM2_setFMVolume(85);            /* a little headroom for the effects     */
    XGM2_setPSGVolume(75);
}

static void start_song(unsigned char id)
{
    music_cur = id;
    if (id == MUS_NONE || id >= NSONGS) {
        music_cur = MUS_NONE;
        XGM2_stop();
        return;
    }
    XGM2_play(song_tab[id]);
    music_notes++;
}

/* called from frame_isr: when a jingle (a VGM without a loop) has stopped,
   start the song queued after it */
static void music_frame(void)
{
    if (music_after == MUS_NONE) return;
    if (jingle_wait) { jingle_wait--; return; }    /* let the driver start it */
    if ((frame_count & 3) == 0 && !XGM2_isPlaying()) {
        unsigned char nxt = music_after;
        music_after = MUS_NONE;
        start_song(nxt);
    }
}

void music_play(unsigned char id)
{
    if (id == music_cur) return;
    SYS_disableInts();
    music_after = MUS_NONE;
    start_song(id);
    SYS_enableInts();
}

void music_play_then(unsigned char id, unsigned char after)
{
    SYS_disableInts();
    start_song(id);
    music_after = after;
    jingle_wait = 20;
    SYS_enableInts();
}

/* ---- sound effects ---------------------------------------------------------------
   sfx_tab (content): per sound a 13.3 kHz 8-bit sample (256-aligned), its
   length, the PCM channel (footsteps and the menu click take channel 3,
   everything else channel 2, so a step never cuts off a sword blow) and a
   priority: on a channel a new effect replaces the current one only at equal
   or higher priority. */
void sfx_play(unsigned char id)
{
    const unsigned char *e;
    if (id >= NSFX) return;
    e = sfx_tab + ((unsigned short)id << 3);
    if (!(e[4] | e[5])) return;
    XGM2_playPCMEx((const u8 *)(((u32)e[0] << 24) | ((u32)e[1] << 16) | ((u32)e[2] << 8) | e[3]),
                   ((u16)e[4] << 8) | e[5], e[6], e[7], FALSE, FALSE);
    sfx_count++;
}
