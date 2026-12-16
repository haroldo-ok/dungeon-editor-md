#ifndef CORE_H
#define CORE_H
/* state shared with the vertical interrupt (core.c, md.c) */
extern volatile unsigned short frame_count;
extern unsigned short last_flip;
extern unsigned char last_frame_vblanks;
extern unsigned short frames_rendered;
extern unsigned char shown_cx, shown_cy, shown_f, shown_pose;
extern volatile unsigned char flip_pending;
extern volatile unsigned short pad_edges;
extern unsigned short isr_prev;
extern unsigned char pend_src, pend_buf, pend_cx, pend_cy, pend_f, pend_pose;
void frame_isr(void);
void flip_done(void);
void music_init(void);
void md_init(void);
void music_play(unsigned char id);                       /* no-op if already playing */
void music_play_then(unsigned char id, unsigned char after); /* jingle, then `after`    */
extern unsigned char music_cur, music_notes;
#endif
