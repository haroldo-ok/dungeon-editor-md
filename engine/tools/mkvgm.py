#!/usr/bin/env python3
"""Render the game's songs (tools/content.py SONGS) to VGM files for the
XGM2 driver (rescomp compiles them: res/audio.res).

The arrangement is the Genesis one: on the YM2612, an FM lead (gentle LFO
vibrato) and an FM bass, a third FM channel echoing the lead 10 frames late,
softer and to the right; on the PSG, a drum part (noise hats and snare, a
pitch-dropping kick on tone 3) from a 16-step pattern per song.  The note
streams and timing are exactly the SMS ones (tools/music.py): a song is
`tempo` frames per tick, 16 ticks to a bar.  Looping songs get a VGM loop
point; jingles (VICTORY, GAMEOVER) end, and the game starts the next song
when the driver stops.

usage: mkvgm.py outdir     (writes <name>.vgm per song)
"""
import os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
from music import compile_voice

C = importlib.import_module(os.environ.get("SMS_CONTENT", "content"))
OUT = sys.argv[1] if len(sys.argv) > 1 else "res/music"
FRAME = 735                     # samples per 1/60 s at 44.1 kHz
FNUM = [644, 682, 723, 766, 811, 859, 910, 965, 1022, 1083, 1147, 1215]
SLOT = (0, 4, 8, 12)            # register offsets of operators S1 S3 S2 S4

# patches: algorithm/feedback, then per operator (S1 S3 S2 S4):
# DT/MUL, TL, RS/AR, AM/D1R, D2R, D1L/RR
LEAD = ((5 << 3) | 4, [(0x01, 0x1E, 0x1F, 0x07, 0x00, 0x17), (0x03, 0x2A, 0x1F, 0x09, 0x00, 0x27),
                       (0x01, 0x12, 0x1F, 0x05, 0x02, 0x37), (0x31, 0x16, 0x1F, 0x05, 0x02, 0x37)])
BASS = ((6 << 3) | 0, [(0x01, 0x22, 0x1F, 0x0A, 0x04, 0x46), (0x00, 0x2C, 0x1F, 0x0C, 0x04, 0x46),
                       (0x01, 0x20, 0x1F, 0x0A, 0x04, 0x46), (0x01, 0x0E, 0x1F, 0x06, 0x02, 0x27)])
ECHO_DELAY = 10
# 16-step drum patterns (one step per tick): k kick, s snare, h hat, . rest
DRUMS = {
    "TITLE":     "k...h...s...h...",
    "KEEP":      "k.......s.......",
    "MINES":     "h.h.s.h.h.h.s.hh",
    "CATACOMBS": "k.......k.......",
    "BATTLE":    "k.h.s.h.k.hks.h.",
    "BOSS":      "k.hkshhhk.hkshhs",
    "ENDING":    "k...h...s...h...",
}


class Vgm:
    def __init__(self):
        self.d = bytearray()
        self.samples = 0
        self.loop_ofs = None
        self.loop_samples = 0

    def ym(self, reg, val, port=0):
        self.d += bytes([0x52 + port, reg & 0xFF, val & 0xFF])

    def psg(self, v):
        self.d += bytes([0x50, v & 0xFF])

    def frame(self):
        self.d.append(0x62)
        self.samples += FRAME

    def mark_loop(self):
        self.loop_ofs = len(self.d)
        self.loop_start = self.samples

    def bytes(self):
        body = self.d + b"\x66"
        h = bytearray(0x100)
        h[0:4] = b"Vgm "
        struct.pack_into("<I", h, 0x04, 0x100 + len(body) - 4)
        struct.pack_into("<I", h, 0x08, 0x171)
        struct.pack_into("<I", h, 0x0C, 3579545)           # SN76489
        struct.pack_into("<I", h, 0x18, self.samples)
        if self.loop_ofs is not None:
            struct.pack_into("<I", h, 0x1C, 0x100 + self.loop_ofs - 0x1C)
            struct.pack_into("<I", h, 0x20, self.samples - self.loop_start)
        struct.pack_into("<I", h, 0x24, 60)
        struct.pack_into("<H", h, 0x28, 0x0009)            # SN feedback
        h[0x2A] = 16                                       # SN shift register width
        struct.pack_into("<I", h, 0x2C, 7670453)           # YM2612
        struct.pack_into("<I", h, 0x34, 0x100 - 0x34)      # data offset
        return bytes(h) + bytes(body)


def patch(v, ch, p, soft=0, pan=0xC0, fms=0):
    fbalg, ops = p
    v.ym(0x28, ch)
    for i, o in enumerate(ops):
        r = ch + SLOT[i]
        tl = o[1] + (soft if (i >= 2 or (fbalg & 7) < 4) else 0)
        for k, reg in enumerate((0x30, 0x40, 0x50, 0x60, 0x70, 0x80)):
            v.ym(reg + r, min(127, tl) if reg == 0x40 else o[k])
        v.ym(0x90 + r, 0)
    v.ym(0xB0 + ch, fbalg)
    v.ym(0xB4 + ch, pan | fms)


def key(v, ch, note):
    m = note + 44                                          # music.py: index = midi - 44
    blk = max(0, min(7, m // 12 - 1))
    f = FNUM[m % 12]
    v.ym(0x28, ch)
    v.ym(0xA4 + ch, (blk << 3) | (f >> 8))
    v.ym(0xA0 + ch, f & 0xFF)
    v.ym(0x28, 0xF0 | ch)


class Drums:
    """PSG: noise for hats and snare, tone 3 for the kick (pitch drop)."""
    KICK = [0x0FE, 0x150, 0x1C0, 0x260, 0x300]           # tone periods, frame by frame

    def __init__(self, v):
        self.v, self.n_att, self.n_step, self.k = v, 15, 0, -1
        v.psg(0x9F); v.psg(0xBF); v.psg(0xDF); v.psg(0xFF)

    def hit(self, kind):
        v = self.v
        if kind == "h":
            v.psg(0xE4); self.n_att, self.n_step = 6, 3        # white, high rate, short
        elif kind == "s":
            v.psg(0xE5); self.n_att, self.n_step = 2, 1        # white, mid rate, longer
        elif kind == "k":
            self.k = 0
        if kind in "hs":
            v.psg(0xF0 | self.n_att)

    def frame(self):
        v = self.v
        if self.n_att < 15:
            self.n_att = min(15, self.n_att + self.n_step)
            v.psg(0xF0 | self.n_att)
        if self.k >= 0:
            if self.k < len(self.KICK):
                p = self.KICK[self.k]
                v.psg(0xC0 | (p & 15)); v.psg((p >> 4) & 0x3F)
                v.psg(0xD0 | min(15, 1 + 2 * self.k))
                self.k += 1
            else:
                v.psg(0xDF); self.k = -1


def render(name, tempo, loop, mel, bass):
    v = Vgm()
    v.ym(0x22, 0x08 | 2)                                   # LFO on, ~5.6 Hz
    v.ym(0x27, 0); v.ym(0x2B, 0)
    patch(v, 0, LEAD, fms=1)                               # gentle vibrato
    patch(v, 1, BASS)
    patch(v, 2, LEAD, soft=14, pan=0x40, fms=1)            # the echo, right speaker
    drums = Drums(v)
    pat = DRUMS.get(name)
    voices = []
    for ch, text in ((0, mel), (1, bass)):
        voices.append(dict(ch=ch, data=compile_voice(text, loop), p=0, wait=1, done=False))
    echo_note, echo_wait = 0, 0
    tick, tick_no, frames, wrapped = 1, 0, 0, False
    if loop:
        v.mark_loop()
    while True:
        mark = len(v.d)                                    # a loop wrap drops this frame
        if echo_wait:
            echo_wait -= 1
            if not echo_wait:
                if echo_note:
                    key(v, 2, echo_note)
                else:
                    v.ym(0x28, 2)
        drums.frame()
        tick -= 1
        if tick == 0:
            tick = tempo
            for vo in voices:
                if vo["done"]:
                    continue
                vo["wait"] -= 1
                if vo["wait"]:
                    continue
                d = vo["data"]
                b = d[vo["p"]]; vo["p"] += 1
                if b == 0xFF:                              # loop: the song is done
                    wrapped = True
                    break
                if b == 0xFE:
                    vo["done"] = True
                    v.ym(0x28, vo["ch"])
                    if vo["ch"] == 0:
                        echo_note, echo_wait = 0, ECHO_DELAY
                    continue
                if b == 0x40:
                    v.ym(0x28, vo["ch"])
                    note = 0
                else:
                    key(v, vo["ch"], b)
                    note = b
                if vo["ch"] == 0:
                    echo_note, echo_wait = note, ECHO_DELAY
                vo["wait"] = d[vo["p"]]; vo["p"] += 1
            if wrapped:
                del v.d[mark:]
                break
            if pat:
                s = pat[tick_no % 16]
                if s != ".":
                    drums.hit(s)
            tick_no += 1
        v.frame()
        frames += 1
        if not loop and all(vo["done"] for vo in voices):
            for _ in range(50):                            # let the release and echo ring out
                if echo_wait:
                    echo_wait -= 1
                    if not echo_wait:
                        v.ym(0x28, 2)
                drums.frame()
                v.frame()
            for ch in range(3):
                v.ym(0x28, ch)
            v.psg(0x9F); v.psg(0xBF); v.psg(0xDF); v.psg(0xFF)
            break
        assert frames < 60 * 300, name
    return v.bytes(), frames


def main():
    os.makedirs(OUT, exist_ok=True)
    tot = 0
    for name, tempo, loop, mel, bass in C.SONGS:
        data, frames = render(name, tempo, loop, mel, bass)
        open(os.path.join(OUT, name.lower() + ".vgm"), "wb").write(data)
        tot += len(data)
        print(f"  {name:10s} {frames / 60:5.1f} s {'loop' if loop else 'once'} {len(data)} bytes")
    print(f"{len(C.SONGS)} VGMs, {tot // 1024} KiB")


if __name__ == "__main__":
    main()
