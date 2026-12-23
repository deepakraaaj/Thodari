#!/usr/bin/env python3
"""Thodari's own sounds, synthesised from scratch (no samples, nothing borrowed, so no licence needed).

The hook "tho-da-ri" is 5-1-2 in D: three quick rising notes that stop one step short of home, so
the ear wants more. Every sound uses it, and only "You've met" lands on the 3rd and resolves.
"""
import sys
from pathlib import Path
import numpy as np
import soundfile as sf

RATE = 44100
D5 = 587.33
rng = np.random.default_rng(11)
hz = lambda semi: D5 * 2 ** (semi / 12)
secs = lambda d: np.arange(int(d * RATE)) / RATE


def lowpass(x, cut, order=2):
    """Gentle zero-phase filter in the frequency domain."""
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * (1 / (1 + (f / cut) ** (2 * order)))[:, None] ** .5 if x.ndim == 2
                        else np.fft.rfft(x) / (1 + (f / cut) ** (2 * order)) ** .5, len(x), axis=0)


def highpass(x, cut):
    return x - lowpass(x, cut)


def env(t, d, attack, decay, release=.06):
    return (1 - np.exp(-t / attack)) * np.exp(-t / decay) * np.clip((d - t) / release, 0, 1)


# ---- instruments: each returns mono; `v` (0..1) is how hard it's hit
def glass(f, d, v=1.):
    """Soft electric piano: FM that starts bright and melts into a pure tone."""
    t = secs(d)
    body = np.sin(2 * np.pi * f * t + 1.5 * v * np.exp(-t / .12) * np.sin(2 * np.pi * f * t))
    tine = .22 * v * np.sin(2 * np.pi * 4 * f * t) * np.exp(-t / .05)
    return (body + tine + .18 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / .3)) * env(t, d, .003, .42)


def wood(f, d, v=1.):
    """Marimba / kalimba: round body, a short knock, warm octave."""
    t = secs(d)
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / .34) + .3 * np.sin(2 * np.pi * 2 * f * t) * np.exp(-t / .16)
    x += .35 * v * np.sin(2 * np.pi * 3.93 * f * t) * np.exp(-t / .035)
    x += .5 * v * lowpass(rng.normal(size=t.size), 2500) * np.exp(-t / .006)
    return x * env(t, d, .0015, 2.)


def pulse(f, d, v=1.):
    """Modern synth pluck: detuned pair whose brightness closes quickly."""
    t = secs(d)
    x = np.zeros(t.size)
    for det in (-.0025, .0025):
        for n in range(1, 13):
            if n * f < 14000:
                x += np.sin(2 * np.pi * n * f * (1 + det) * t + n) / n * np.exp(-(n - 1) * (.18 + t * 5) / (.5 + .5 * v))
    return .55 * x * env(t, d, .004, .3)


def pad(f, d):
    t = secs(d)
    x = sum(np.sin(2 * np.pi * f * (1 + k) * t + p) for k, p in ((-.002, 0), (.0017, 2), (0, 4)))
    return x / 3 * np.minimum(1, t / .12) * np.clip((d - t) / (.45 * d), 0, 1)


def bass(f, d):
    t = secs(d)
    return np.tanh(1.6 * (np.sin(2 * np.pi * f * t) + .45 * np.sin(4 * np.pi * f * t))) * env(t, d, .006, .28)


def kick():
    t = secs(.28)
    return np.sin(2 * np.pi * np.cumsum(52 + 110 * np.exp(-t / .025)) / RATE) * env(t, .28, .001, .11)


def snap():
    t = secs(.2)
    n = highpass(lowpass(rng.normal(size=t.size), 5200), 1100)
    return n * (np.exp(-t / .045) + .7 * np.exp(-np.maximum(0, t - .012) / .02) * (t > .012)) * .5


def shaker(v=1.):
    t = secs(.09)
    return highpass(rng.normal(size=t.size), 6500) * np.minimum(1, t / .012) * np.exp(-t / .022) * .3 * v


# ---- mixing
class Mix:
    def __init__(self, length, loop=False):
        self.n, self.loop = int(length * RATE), loop
        self.dry, self.wet = np.zeros((self.n, 2)), np.zeros((self.n, 2))

    def add(self, at, x, gain=1., pan=0., send=.25):
        i = int(round(at * RATE)) + np.arange(x.size)
        keep = slice(None) if self.loop else i < self.n  # looping: tails ring on into the start
        lr = np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * gain
        s = x[keep, None] * lr
        np.add.at(self.dry, i[keep] % self.n, s)
        np.add.at(self.wet, i[keep] % self.n, s * send)

    def render(self, loud, room=1.1, bright=9000):
        t = secs(room * 1.6)
        ir = rng.normal(size=(t.size, 2)) * np.exp(-t * 6.9 / room)[:, None] * np.minimum(1, t / .02)[:, None]
        ir = lowpass(highpass(ir, 300), 5200)
        ir /= np.sqrt((ir ** 2).sum(0))
        size = self.n if self.loop else self.n + t.size
        if self.loop and t.size > self.n:
            ir = ir[:self.n]
        tail = np.fft.irfft(np.fft.rfft(self.wet, size, axis=0) * np.fft.rfft(ir, size, axis=0), size, axis=0)[:self.n]
        x = lowpass(self.dry + tail, bright, 1)
        x -= x.mean(0)
        # Level by how loud ears hear it, then a soft limiter only for the peaks
        f = np.fft.rfftfreq(self.n, 1 / RATE)
        a = 1.2589 * 12194 ** 2 * f ** 4 / ((f ** 2 + 20.6 ** 2) * np.sqrt((f ** 2 + 107.7 ** 2) * (f ** 2 + 737.9 ** 2)) * (f ** 2 + 12194 ** 2))
        for _ in range(4):
            now = 10 * np.log10(2 * ((np.abs(np.fft.rfft(x.mean(1))) * a) ** 2).sum() / self.n ** 2)
            x = x * 10 ** ((loud - now) / 20)
            m = np.abs(x)
            x = np.where(m > .7, np.sign(x) * (.7 + .27 * np.tanh((m - .7) / .27)), x)
        if not self.loop:
            x *= np.clip((self.n - np.arange(self.n)) / (.25 * RATE), 0, 1)[:, None] ** 1.5
        return x


HOOK = (7, 12, 14)          # tho da ri
GAPS = (0, .105, .245)      # quick, quick, held


def hook(m, play, at, notes=HOOK, gain=1., send=.4, hold=1.3):
    for k, (n, g) in enumerate(zip(notes, GAPS)):
        m.add(at + g, play(hz(n), hold if k == 2 else .7, (.7, .8, 1.)[k]), gain * (.75, .85, 1.)[k], (-.3, .3, 0)[k], send)


def chord(m, notes, at, d, gain):
    for k, n in enumerate(notes):
        m.add(at, pad(hz(n), d), gain, (-.8, .8, -.4, .4, 0)[k % 5], .5)


def friend_coming(play):
    m = Mix(1.9)
    hook(m, play, .01)
    chord(m, (-5, 2, 7), .2, 1.4, .10)
    return m.render(-17)


def friend_closer(play):
    m = Mix(2.4)
    hook(m, play, .01, hold=.8)
    hook(m, play, .56, (12, 14, 19))
    chord(m, (-5, 2, 7), .2, .8, .09)
    chord(m, (-3, 4, 9), .75, 1.4, .11)
    return m.render(-15.5)


def voice_message(play):
    m = Mix(.95)
    m.add(.01, play(hz(14), .35, .7), .8, -.2, .35)
    m.add(.10, play(hz(19), .7, .9), 1, .2, .45)
    return m.render(-18, room=.7)


def met(play):
    m = Mix(3.)
    hook(m, play, .01, hold=.6)
    m.add(.43, play(hz(16), 1.9, 1.), 1.1, 0, .5)                    # home at last
    for k, n in enumerate((19, 24, 28)):
        m.add(.56 + k * .085, play(hz(n), 1.2, .5), .38, (-.6, .6, 0)[k], .7)
    chord(m, (-12, -5, 2, 4, 11), .42, 2.3, .13)
    return m.render(-17, room=1.6)


# Four bars that never settle on the home chord, so the loop pulls you round again
CHORDS = ((-7, -3, 0, 4, 9), (-5, 2, 4, 7, 11), (-3, 0, 4, 7, 14), (-5, 2, 4, 7, 11))
ROOTS = (-31, -29, -27, -29)
LEAD = ({0: 7, 2: 12, 3: 14, 6: 14, 8: 12, 10: 7, 12: 9, 14: 12},
        {0: 7, 2: 12, 3: 14, 6: 16, 8: 14, 10: 12, 13: 14},
        {0: 7, 2: 12, 3: 14, 6: 19, 8: 16, 10: 14, 12: 12, 14: 14},
        {0: 16, 3: 14, 6: 12, 8: 14, 10: 12, 12: 9, 14: 7})


def kelambu(play, drums):
    """Time to leave: a groove you'd tap your foot to."""
    step = 60 / 116 / 4
    m = Mix(64 * step, loop=True)
    for bar in range(4):
        b = bar * 16
        for s, n in LEAD[bar].items():
            swing = .012 if s % 2 else 0
            m.add((b + s) * step + swing, play(hz(n), .6, 1. if s in (0, 3, 6) else .75), 1. if s in (0, 3, 6) else .8, .18 * (-1) ** s, .28)
            if s in (3, 6):  # answering echo, an octave up and far away
                m.add((b + s + 3) * step, play(hz(n + 12), .4, .4), .16, .75 * (-1) ** bar, .6)
        for s in (0, 3, 6, 10):
            for k, n in enumerate(CHORDS[bar][:4]):
                m.add((b + s) * step, pulse(hz(n), .32, .35), .17, (-.7, .7, -.35, .35)[k], .3)
        chord(m, CHORDS[bar], b * step, 17 * step, .05)
        for s in (0, 3, 6, 8, 11, 14):
            m.add((b + s) * step, bass(hz(ROOTS[bar] + (12 if s in (6, 14) else 0)), .3), .3, 0, 0)
        for s in range(16):
            if s % 4 == 0:
                m.add((b + s) * step, kick(), .55 * drums, 0, 0)
            if s % 8 == 4:
                m.add((b + s) * step, snap(), .7 * drums, .1, .3)
            m.add((b + s) * step + (.012 if s % 2 else 0), shaker(1. if s % 4 == 2 else .45), .7 * drums, -.35, .1)
    return m.render(-9.3, room=.8, bright=11000)


def wake_up(play, drums):
    """Near your stop: a bright rolling pattern with a steady two-note call on top."""
    step = 60 / 104 / 4
    m = Mix(64 * step, loop=True)
    for bar in range(4):
        b = bar * 16
        up = [n + 12 for n in CHORDS[bar]]
        for s in range(16):
            n = up[(0, 2, 3, 4, 3, 2, 4, 3)[s % 8]]
            m.add((b + s) * step, play(hz(n), .45, .9 if s % 4 == 0 else .55), .62 if s % 4 == 0 else .42, .5 * np.sin(s * .8), .3)
        for s, n in ((0, 14), (2, 19), (4, 14), (6, 19), (8, 14), (10, 19), (12, 16 if bar % 2 else 14), (14, 19)):
            m.add((b + s) * step, play(hz(n), .4, 1.), 1., 0, .22)
        chord(m, CHORDS[bar], b * step, 17 * step, .06)
        for s in (0, 6, 8, 14):
            m.add((b + s) * step, bass(hz(ROOTS[bar]), .32), .16, 0, 0)
        for s in (0, 4, 8, 12):
            m.add((b + s) * step, kick(), .3 * drums, 0, 0)
            m.add((b + s + 2) * step, shaker(), .7 * drums, .3, .1)
    return m.render(-7, room=.8, bright=11000)


STYLES = {'glass': (glass, .8), 'wood': (wood, .9), 'pulse': (pulse, 1.15)}

if __name__ == '__main__':
    for name, (play, drums) in STYLES.items():
        out = Path(sys.argv[1]) / name
        out.mkdir(parents=True, exist_ok=True)
        for tone in (friend_coming, friend_closer, voice_message, met):
            sf.write(out / f'{tone.__name__}.wav', tone(play), RATE, subtype='PCM_16')
        for tone in (kelambu, wake_up):
            sf.write(out / f'{tone.__name__}.wav', tone(play, drums), RATE, subtype='PCM_16')
