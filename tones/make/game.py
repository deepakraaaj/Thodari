#!/usr/bin/env python3
"""Thodari's own arcade set: every distance reached is a checkpoint, meeting is the win.

Original tunes in the general style of arcade games, synthesised from scratch (no samples, no
melodies taken from any game).
"""
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

from soft import RATE, Mix, highpass, kick, lowpass, rng, secs
from songs import clap, hz, strings, sub
from songs import master as heavy


def master(m, loud, room):
    """Arcade bass is tight and clean: hardly any of the extra weight the song sets get."""
    return heavy(m, loud, room, bass=.15)


def chip(f, d, duty=.25, v=1., bend=0., vib=.0):
    """Arcade pulse wave, but band-limited so it stays smooth on a phone."""
    t = secs(d + .04)
    c = bend * np.exp(-t / .025) + vib * np.sin(2 * np.pi * 6 * t) * np.clip((t - .12) / .1, 0, 1)
    ph = 2 * np.pi * np.cumsum(f * 2 ** (c / 12)) / RATE
    x = sum(np.sin(np.pi * n * duty) / n * np.cos(n * ph) for n in range(1, 24) if n * f < 9500)
    return x * v * np.minimum(1, t / .003) * (.55 + .45 * np.exp(-t / .07)) * np.clip((d + .03 - t) / .04, 0, 1)


def tri(f, d):
    t = secs(d)
    x = sum((-1) ** k * np.sin(2 * np.pi * (2 * k + 1) * f * t) / (2 * k + 1) ** 2 for k in range(8))
    return np.tanh(1.8 * x) * np.minimum(1, t / .003) * np.clip((d - t) / .02, 0, 1)


def sparkle(f, d=.5):
    t = secs(d)
    return (np.sin(2 * np.pi * f * t) + .4 * np.sin(2 * np.pi * 3 * f * t)) * np.exp(-t / .13) * np.minimum(1, t / .002)


def noise(d, cut=5000):
    t = secs(d * 5)
    return highpass(rng.normal(size=t.size), cut) * np.exp(-t / d) * .35


def riser(d):
    t = secs(d)
    f = 300 * (1 + 5 * (t / d) ** 2)
    return np.sin(2 * np.pi * np.cumsum(f) / RATE) * (t / d) ** 1.5 * np.clip((d - t) / .01, 0, 1)


def run(m, notes, at, step, gain=.8, duty=.25):
    for k, n in enumerate(notes):
        m.add(at + k * step, chip(hz(n), step * 1.1, duty), gain, (-.35, .35)[k % 2], .25)
        m.add(at + (k + 2) * step, chip(hz(n), step, .5), gain * .16, (.8, -.8)[k % 2], .4)  # echo


def finish(m, note, at, d, stack=(), gain=.85):
    m.add(at, chip(hz(note), d, .25, 1., -1., .18), gain, -.15, .4)
    m.add(at, chip(hz(note) * 1.004, d, .5, 1., -1., .18), gain * .5, .3, .4)
    for k, n in enumerate(stack):
        m.add(at, chip(hz(n), d * .9, .5), gain * .3, (-.7, .7, 0)[k % 3], .45)
        m.add(at, strings(hz(n), d + .4), .16, (.7, -.7, 0)[k % 3], .5)
    for k in range(6):
        m.add(at + .05 + k * .055, sparkle(hz(note + (12, 7, 19, 12, 24, 19)[k])), .17, .8 * (-1) ** k, .6)


def friend_coming():
    """Checkpoint."""
    m = Mix(1.7)
    run(m, (3, 10, 8, 15), .01, .068)
    finish(m, 17, .29, .5, (5, 10))
    m.add(.29, kick(), .7, 0, 0)
    m.add(.29, sub(hz(-31), .5), .3, 0, 0)
    m.add(.29, noise(.05), .6, .2, .3)
    return master(m, -14.5, .9)


def friend_closer():
    """Level up: the same climb, three floors in a row."""
    m = Mix(2.4)
    for k, up in enumerate((0, 2, 5)):
        run(m, (3 + up, 10 + up, 8 + up, 15 + up), .01 + k * .3, .066, .7 + .08 * k)
        m.add(.01 + k * .3, kick(), .7, 0, 0)
        m.add(.01 + k * .3 + .15, noise(.03), .6, .3, .15)
    m.add(.45, riser(.46), .22, 0, .3)
    finish(m, 22, .92, .75, (10, 14, 17))
    m.add(.92, kick(), .9, 0, 0)
    for k, n in enumerate((-33, -31, -28)):
        m.add(.01 + k * .3, sub(hz(n), .2), .22, 0, 0)
    m.add(.92, sub(hz(-26), .6), .32, 0, 0)
    m.add(.92, clap(), .6, 0, .4)
    return master(m, -13, 1.)


def voice_message():
    """Pick-up."""
    m = Mix(.9)
    for k, (n, d) in enumerate(((15, .05), (22, .05), (20, .2))):
        m.add(.01 + k * .062, chip(hz(n), d, .5, 1., 0, .1), .8, (-.25, .25, 0)[k], .3)
    m.add(.14, sparkle(hz(32)), .25, .4, .5)
    return master(m, -15.5, .7)


def met():
    """You win: a short fanfare that lands on a big bright chord."""
    m = Mix(4.)
    u = 60 / 132 / 4
    for s, n, l, low in ((0, 10, 2, 3), (2, 15, 1, 3), (3, 14, 3, 3), (6, 17, 2, 8), (8, 20, 1, 8), (9, 19, 3, 8), (12, 17, 2, 10), (14, 22, 2, 10)):
        m.add(.01 + s * u, chip(hz(n), l * u * .92, .25), .8, -.15, .3)
        m.add(.01 + s * u, chip(hz(n - 5 if low == 8 else n - 7), l * u * .92, .5), .32, .4, .3)
        m.add(.01 + s * u, tri(hz(low - 24), l * u), .4, 0, 0)
    for s in range(12, 16):
        m.add(.01 + s * u, noise(.025, 2500), .4 + .15 * (s - 12), .1, .2)
    for s in (0, 3, 6, 9, 12):
        m.add(.01 + s * u, kick(), .7, 0, 0)
    at = .01 + 16 * u
    finish(m, 27, at, 1.1, (15, 19, 22), .7)
    m.add(at, tri(hz(-21), 1.2), .5, 0, 0)
    m.add(at, sub(hz(-33), .9), .3, 0, 0)
    m.add(at, kick(), 1., 0, 0)
    m.add(at, clap(), .7, 0, .5)
    for k in range(10):
        m.add(at + .4 + k * .05, chip(hz((15, 19, 22, 27, 31)[k % 5] + 12 * (k // 5)), .05, .5), .2, .8 * (-1) ** k, .6)
    return master(m, -14, 1.3)


CHORDS = ((0, 3, 7), (-4, 0, 3), (-2, 2, 5), (-5, -1, 2))
LEAD = (((0, 12, 3), (3, 12, 3), (6, 15, 2), (8, 19, 3), (11, 17, 3), (14, 15, 2)),
        ((0, 17, 3), (3, 15, 3), (6, 12, 2), (8, 15, 3), (11, 14, 3), (14, 12, 2)),
        ((0, 14, 3), (3, 14, 3), (6, 17, 2), (8, 22, 3), (11, 21, 3), (14, 19, 2)),
        ((0, 20, 2), (2, 19, 2), (4, 16, 2), (6, 14, 2), (8, 16, 4), (12, 11, 2), (14, 14, 2)))


def stage(bpm, loud, alert):
    """The final lap: fast arpeggios, running bass and a tune that keeps pushing."""
    step = 60 / bpm / 4
    m = Mix(64 * step, loop=True)
    for bar in range(4):
        b, ch = bar * 16, CHORDS[bar]
        for s, n, l in LEAD[bar]:
            m.add((b + s) * step, chip(hz(n), l * step * .92, .25, 1., -.8, .15), .8, -.1, .22)
            m.add((b + s) * step, chip(hz(n) * 1.005, l * step * .92, .5, 1., -.8, .15), .38, .3, .25)
            m.add((b + s + 3) * step, chip(hz(n), l * step * .8, .5), .12, .8 * (-1) ** s, .4)
        for s in range(16):
            at = (b + s) * step
            m.add(at, chip(hz(ch[s % 3] + 12 * (s // 3 % 2)), step * .8, .125), .3, .6 * (-1) ** s, .15)
            if s % 2 == 0:
                m.add(at, tri(hz(ch[0] - 24 + 12 * (s // 2 % 2)), step * 1.7), .42, 0, 0)
            if s % 4 == 0:
                m.add(at, kick(), .8, 0, 0)
            if s % 8 == 4:
                m.add(at, clap(), .6, 0, .2)
            m.add(at, noise(.03 if s % 4 == 2 else .012, 6500), .6, .3, .05)
        for s in (0, 8):  # weight under the running bass, same note, twice a bar
            m.add((b + s) * step, sub(hz(ch[0] - 24), 2 * step), .2, 0, 0)
        if bar == 3:
            for s in range(12, 16):
                m.add((b + s) * step, noise(.03, 1800), .35 + .12 * (s - 12), 0, .15)
        if alert:  # wake-up: a two-note warning over the top
            for s in range(0, 16, 4):
                m.add((b + s) * step, chip(hz(24), step * 1.4, .5), .42, -.4, .15)
                m.add((b + s + 2) * step, chip(hz(19), step * 1.4, .5), .42, .4, .15)
        for k, n in enumerate(ch):
            m.add(b * step, strings(hz(n + 12), 16 * step + .15), .1, (-.7, .7, 0)[k], .4)
    return master(m, loud, .6)


TONES = {'friend_coming': friend_coming, 'friend_closer': friend_closer, 'voice_message': voice_message, 'met': met,
         'kelambu': lambda: stage(144, -9.7, False), 'wake_up': lambda: stage(156, -6.2, True)}

if __name__ == '__main__':
    out = Path(sys.argv[1]) / 'game'
    out.mkdir(parents=True, exist_ok=True)
    for name, tone in TONES.items():
        sf.write(out / f'{name}.wav', tone(), RATE, subtype='PCM_16')
