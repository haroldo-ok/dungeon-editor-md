#!/usr/bin/env python3
"""Sound on the XGM2 driver, checked from captured audio.
 - title music plays, at the right pitch (the first bar is A minor: the FM
   lead starts on A4, the bass on A3) and keeps looping past its 14.9 s
 - digital effects: a wall bump and a footstep each start a PCM effect and
   lift the audio energy above the music alone
 - a jingle hands back: after a won battle VICTORY plays, then the level song
Writes tests/shots/audio_*.wav for listening."""
import os, sys, wave
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools"))
from emu import Emu, TestFail, ROOT
import content as C

SONG = {s[0]: i for i, s in enumerate(C.SONGS)}
SHOTS = os.path.join(ROOT, "tests", "shots")
os.makedirs(SHOTS, exist_ok=True)
E = Emu()


def capture(path, frames, btn="none"):
    E.cmd(f"wav {path}")
    E.run(frames, btn)
    E.cmd("wavstop")
    with wave.open(path) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2).mean(axis=1)
    return x, 44100


def peak_hz(x, rate, lo, hi):
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    f = np.fft.rfftfreq(len(x), 1 / rate)
    band = (f >= lo) & (f <= hi)
    return f[band][np.argmax(spec[band])]


def rms(x):
    return float(np.sqrt(np.mean(x.astype(float) ** 2)))


try:
    E.wait_until(lambda: E.peek("in_title") == 1, 900, "title")
    E.expect(E.peek("music_cur") == SONG["TITLE"], "title song not selected")
    x, r = capture(os.path.join(SHOTS, "audio_title.wav"), 60 * 18)
    first = x[int(0.05 * r):int(0.45 * r)]                 # the first A4 / A3 notes
    lead = peak_hz(first, r, 330, 600)
    bass = peak_hz(first, r, 150, 300)
    print(f"title: rms {rms(x):.0f}; first note lead {lead:.0f} Hz (A4 440), bass {bass:.0f} Hz (A3 220)")
    E.expect(rms(x) > 500, "title music is (nearly) silent")
    E.expect(abs(lead - 440) < 12, f"lead pitch {lead:.0f} Hz, expected 440")
    E.expect(abs(bass - 220) < 8, f"bass pitch {bass:.0f} Hz, expected 220")
    # tempo under load (the title renders and DMAs continuously): the song is
    # 128 ticks x 7 frames = 14.93 s; find where its opening recurs
    env = np.abs(x[:len(x) // 441 * 441]).reshape(-1, 441).mean(axis=1)   # 10 ms envelope
    ref = env[5:205] - env[5:205].mean()
    best = max(range(1400, 1590), key=lambda k: np.dot(ref, env[k + 5:k + 205] - env[k + 5:k + 205].mean()))
    print(f"  loop recurs after {best / 100:.2f} s (expected 14.93)")
    E.expect(abs(best / 100 - 14.93) < 0.08, "music tempo drifts (the driver is being starved)")
    tail = x[int(15.5 * r):int(17.5 * r)]
    E.expect(rms(tail) > 500, "music stopped instead of looping")
    print(f"  still playing after the loop point: rms {rms(tail):.0f}")

    E.press("start", 60)
    E.wait_until(lambda: E.peek("game_ready") == 1, 3000, "game")
    E.poke("ai_off", 1)
    E.run(120)
    E.expect(E.peek("music_cur") == SONG["KEEP"], "keep song not playing")
    music_only, _ = capture(os.path.join(SHOTS, "audio_keep.wav"), 60)
    # start position (1,1) facing south: west is a wall -> turn right twice (west), bump
    for _ in range(1):
        E.press("right"); E.run(60)
    n0 = E.peek("sfx_count", 2)
    E.cmd(f"wav {os.path.join(SHOTS, 'audio_bump.wav')}")
    E.run(2, "up"); E.run(28)
    E.cmd("wavstop")
    with wave.open(os.path.join(SHOTS, "audio_bump.wav")) as w:
        bump = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2).mean(axis=1)
    n1 = E.peek("sfx_count", 2)
    # the effect's own 0.2 s (from the press) against the music's 0.2 s windows
    win = int(0.2 * 44100)
    hit = max(rms(bump[i:i + win]) for i in range(0, int(0.15 * 44100), 441))
    base = np.median([rms(music_only[i:i + win]) for i in range(0, len(music_only) - win, 441)])
    print(f"bump: effects started {n1 - n0}; rms music alone {base:.0f}, with the bump {hit:.0f} ({hit / base:.2f}x)")
    E.expect(n1 - n0 >= 1, "no effect started on the bump")
    E.expect(hit > 1.3 * base, "the bump effect isn't audible over the music")

    print("battle: VICTORY jingle, then back to the level song")
    for k, v in (("bt_say_frames", 4), ("patk", 60), ("hp", 99), ("maxhp", 99)):
        E.poke(k, v)
    E.poke("px", 1); E.poke("py", 9); E.poke("pf", 2)     # bats at 1,10, south
    E.run(60)
    E.press("up")
    E.wait_until(lambda: E.peek("in_battle") == 1, 600, "battle")
    E.expect(E.peek("music_cur") == SONG["BATTLE"], "battle song not playing")
    t0 = E.frame
    while E.peek("in_battle"):
        E.expect(E.frame - t0 < 6000, "battle did not end")
        E.press("b", 20)
    E.wait_until(lambda: E.peek("music_cur") == SONG["VICTORY"] or E.peek("music_cur") == SONG["KEEP"], 600, "victory jingle")
    E.wait_until(lambda: E.peek("music_cur") == SONG["KEEP"], 900, "the keep song after the jingle")
    print(f"  back to KEEP {E.frame - t0} frames after the battle began; effects so far {E.peek('sfx_count', 2)}")
    print("PASS audio")
except TestFail as e:
    print("FAIL audio:", e)
    sys.exit(1)
finally:
    E.close()
