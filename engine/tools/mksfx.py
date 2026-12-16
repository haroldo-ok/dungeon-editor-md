#!/usr/bin/env python3
"""Synthesise the digital sound effects (XGM2 PCM) as WAV files.

Written at 13,300 Hz mono, the XGM2 driver's own PCM rate, so rescomp
doesn't resample them (res/audio.res: WAV ... XGM2 13300).  Everything is
procedural (NumPy): filtered noise, decaying partials, pitch sweeps.  A
fixed random seed keeps the files byte-identical from build to build.

usage: mksfx.py outdir
"""
import os, sys, wave
import numpy as np

RATE = 13300
OUT = sys.argv[1] if len(sys.argv) > 1 else "res/sfx"
rng = np.random.default_rng(1234)


def t(sec):
    return np.arange(int(sec * RATE)) / RATE


def env(n, attack=0.002, decay=0.1, sustain=0.0, hold=0.0):
    """attack -> exponential decay (time constant `decay`), over n samples"""
    x = np.arange(n) / RATE
    a = np.clip(x / max(attack, 1e-4), 0, 1)
    d = np.where(x < attack + hold, 1.0, np.exp(-(x - attack - hold) / decay))
    return a * (sustain + (1 - sustain) * d)


def lowpass(x, fc):
    a = np.exp(-2 * np.pi * fc / RATE)
    y = np.empty_like(x)
    acc = 0.0
    for i, s in enumerate(x):
        acc = (1 - a) * s + a * acc
        y[i] = acc
    return y


def highpass(x, fc):
    return x - lowpass(x, fc)


def bandpass(x, lo, hi):
    return lowpass(highpass(x, lo), hi)


def noise(sec):
    return rng.uniform(-1, 1, int(sec * RATE))


def sweep(f0, f1, sec, shape=np.sin):
    tt = t(sec)
    f = f0 * (f1 / f0) ** (tt / sec)                    # exponential glide
    ph = 2 * np.pi * np.cumsum(f) / RATE
    return shape(ph)


def square(ph):
    return np.sign(np.sin(ph))


def mix(*parts):
    n = max(len(p) for p in parts)
    out = np.zeros(n)
    for p in parts:
        out[:len(p)] += p
    return out


def delay(x, sec):
    return np.concatenate([np.zeros(int(sec * RATE)), x])


def finish(x, peak=0.92, fade=0.01, drive=2.2):
    """normalise, then a gentle tanh saturation: more loudness for the same
    8-bit peak, so the effects carry over the FM music"""
    x = x - np.mean(x)
    f = int(fade * RATE)
    if f:
        x[-f:] *= np.linspace(1, 0, f)
    m = np.max(np.abs(x))
    if not m:
        return x
    x = np.tanh(drive * x / m) / np.tanh(drive)
    return x * min(0.99, peak + 0.06)


# ---- the effects -------------------------------------------------------------------
def step():          # a boot on stone: soft low thud + a little grit
    n = len(t(0.13))
    thud = sweep(120, 55, 0.13) * env(n, 0.002, 0.035)
    grit = bandpass(noise(0.13), 300, 2500) * env(n, 0.001, 0.015) * 0.5
    return finish(mix(thud, grit), 0.55)


def bump():          # walking into a wall: heavy dull thump
    n = len(t(0.25))
    body = sweep(95, 38, 0.25) * env(n, 0.002, 0.07)
    knock = lowpass(noise(0.25), 900) * env(n, 0.001, 0.03) * 1.6
    return finish(mix(body, knock), 0.85)


def menu():          # cursor: short soft click-blip
    n = len(t(0.05))
    tone = np.sin(2 * np.pi * 1320 * t(0.05)) * 0.7 + np.sin(2 * np.pi * 2640 * t(0.05)) * 0.3
    return finish(tone * env(n, 0.001, 0.012), 0.6, 0.004)


def hit():           # sword strike: whoosh, impact, metal ring
    whoosh = bandpass(noise(0.09), 900, 4500) * np.linspace(0.2, 1, len(t(0.09))) ** 2
    n = len(t(0.45))
    impact = lowpass(noise(0.45), 2500) * env(n, 0.001, 0.025) * 1.4
    thump = sweep(160, 70, 0.45) * env(n, 0.001, 0.05)
    ring = (np.sin(2 * np.pi * 1870 * t(0.45)) + 0.6 * np.sin(2 * np.pi * 3110 * t(0.45))
            + 0.3 * np.sin(2 * np.pi * 4730 * t(0.45))) * env(n, 0.001, 0.12) * 0.35
    return finish(mix(whoosh, delay(mix(impact, thump, ring), 0.07)), 0.95)


def hurt():          # the hero is hit: crunchy low blow
    n = len(t(0.32))
    blow = np.tanh(3 * sweep(140, 55, 0.32, square)) * env(n, 0.002, 0.08)
    crunch = bandpass(noise(0.32), 200, 1800) * env(n, 0.001, 0.05) * 1.2
    return finish(mix(blow * 0.8, crunch), 0.9)


def door():          # a heavy door: creak, then the thud of it swinging home
    tt = t(0.42)
    f = 150 + 60 * np.sin(2 * np.pi * 2.3 * tt) + 25 * rng.standard_normal(len(tt)).cumsum() / 60
    ph = 2 * np.pi * np.cumsum(np.clip(f, 90, 320)) / RATE
    saw = (ph / np.pi) % 2 - 1
    creak = bandpass(saw, 250, 2200) * (0.3 + 0.7 * np.abs(np.sin(2 * np.pi * 9 * tt)))
    creak *= np.minimum(1, tt / 0.04) * np.minimum(1, (0.42 - tt) / 0.06)
    n = len(t(0.3))
    thud = sweep(90, 40, 0.3) * env(n, 0.002, 0.07) * 1.6 + lowpass(noise(0.3), 700) * env(n, 0.001, 0.04)
    return finish(mix(creak * 0.7, delay(thud, 0.38)), 0.9)


def pickup():        # coins / item: a bright rising three-note chime
    parts = []
    for i, f in enumerate((1046.5, 1318.5, 1568.0)):     # C6 E6 G6
        n = len(t(0.35))
        tone = (np.sin(2 * np.pi * f * t(0.35)) + 0.35 * np.sin(2 * np.pi * 2 * f * t(0.35))
                + 0.15 * np.sin(2 * np.pi * 3.01 * f * t(0.35)))
        parts.append(delay(tone * env(n, 0.002, 0.09), i * 0.055))
    return finish(mix(*parts), 0.8)


def magic():         # a spell: shimmering rising sweep with sparkle
    sec = 0.65
    tt = t(sec)
    n = len(tt)
    a = sweep(330, 1320, sec) + 0.6 * sweep(495, 1980, sec) + 0.4 * sweep(660, 2640, sec)
    trem = 0.6 + 0.4 * np.sin(2 * np.pi * 18 * tt)
    shape = np.minimum(1, tt / 0.08) * np.exp(-np.maximum(0, tt - 0.25) / 0.18)
    sparkle = highpass(noise(sec), 3000) * (rng.random(n) < 0.03) * 3
    return finish((a * trem + sparkle) * shape, 0.85)


def win():           # victory sparkle: bright major arpeggio up an octave
    parts = []
    for i, f in enumerate((523.3, 659.3, 784.0, 1046.5)):
        n = len(t(0.4))
        tone = np.sin(2 * np.pi * f * t(0.4)) + 0.3 * np.sin(2 * np.pi * 2 * f * t(0.4))
        parts.append(delay(tone * env(n, 0.003, 0.12), i * 0.07))
    return finish(mix(*parts), 0.85)


SFX = [("step", step), ("bump", bump), ("menu", menu), ("hit", hit), ("hurt", hurt),
       ("door", door), ("pickup", pickup), ("magic", magic), ("win", win)]


def main():
    os.makedirs(OUT, exist_ok=True)
    tot = 0
    for name, fn in SFX:
        x = fn()
        pcm = (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
        with wave.open(os.path.join(OUT, name + ".wav"), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
            w.writeframes(pcm)
        tot += len(x)
        print(f"  {name:7s} {len(x) / RATE:.2f} s")
    print(f"{len(SFX)} effects, {tot / RATE:.1f} s, ~{tot // 1024} KiB as 8-bit PCM")


if __name__ == "__main__":
    main()
