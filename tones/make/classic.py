#!/usr/bin/env python3
"""Thodari's own sounds, generated from scratch (no samples, nothing borrowed, so no licence needed).

One family: the three-note call "tho-da-ri" (Pa, high Sa, Da) in the Mohanam scale.
These are the tones in version 0.1.5. `classic.py <folder>` writes them there as WAV.
"""
import sys
import wave
from pathlib import Path

import numpy as np

RATE = 22050
OUT = Path(sys.argv[1]) / 'classic'
OUT.mkdir(parents=True, exist_ok=True)
SA = 587.33  # D5: high enough for small phone speakers
NOTES = {n: SA * 2 ** (s / 12) for n, s in {
    'S': 0, 'R': 2, 'G': 4, 'P': 7, 'D': 9, 'S2': 12, 'R2': 14, 'G2': 16, 'P2': 19}.items()}
rng = np.random.default_rng(7)


def secs(d):
    return np.arange(int(d * RATE)) / RATE


def bell(note, d=1.2):
    t, f = secs(d), NOTES[note]
    out = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * k)
              for r, a, k in [(1, 1, 4), (2, .55, 6), (2.76, .3, 9), (4.07, .18, 13)] if f * r < RATE / 2)
    return out * np.minimum(1, t / .003) * np.minimum(1, (d - t) / .08)


def reed(note, d):
    """Nadaswaram-like: bright, slides up into the note, a little vibrato."""
    t = secs(d)
    f = NOTES[note] * (1 - .05 * np.exp(-t * 45)) * (1 + .006 * np.sin(2 * np.pi * 6 * t))
    phase = 2 * np.pi * np.cumsum(f) / RATE
    out = sum(np.sin(n * phase) * a for n, a in enumerate([.7, 1, .8, .5, .3, .15], 1) if NOTES[note] * n < RATE / 2)
    return out * np.minimum(1, t / .012) * np.minimum(1, (d - t) / .03) * .5


def drum(low):
    """Thavil-like: a low thump or a sharp tap."""
    t = secs(.22)
    f = 150 + 130 * np.exp(-t * 30) if low else 420 + 200 * np.exp(-t * 60)
    skin = np.sin(2 * np.pi * np.cumsum(f) / RATE) * np.exp(-t * (14 if low else 30))
    return skin + rng.normal(size=t.size) * np.exp(-t * 90) * (.25 if low else .6)


def mix(length, parts, loop=False):
    out = np.zeros(int(length * RATE))
    for at, sound, gain in parts:
        i = int(round(at * RATE)) + np.arange(sound.size)
        keep = slice(None) if loop else i < out.size  # looping: tails ring on into the start
        np.add.at(out, i[keep] % out.size, sound[keep] * gain)
    if not loop:
        out *= np.minimum(1, (out.size - np.arange(out.size)) / (.05 * RATE))
    return out


def save(name, x, drive):
    x = np.tanh(x / np.abs(x).max() * drive)  # more drive = louder
    x = (x / np.abs(x).max() * .95 * 32767).astype('<i2')
    with wave.open(str(OUT / f'{name}.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(x.tobytes())


def bells(notes, step, start=0.0):
    return [(start + i * step, bell(n), 1) for i, n in enumerate(notes)]


CALL, ANSWER = ['P', 'S2', 'D'], ['D', 'R2', 'S2']

save('friend_coming', mix(1.7, bells(CALL, .17)), 1.5)
save('friend_closer', mix(2.4, bells(CALL, .15) + bells(ANSWER, .15, .7)), 1.8)
save('voice_message', mix(.7, [(0, bell('S2', .6), 1), (.09, bell('D', .6), 1)]), 1.3)
save('met', mix(2.4, bells(CALL, .14) + [(.5, bell(n, 1.8), .8) for n in ('S2', 'G2', 'P2')]), 1.5)

# Time to leave: the whole tune over a drum beat
STEP = .19
TUNE = ['P', 'S2', 'D', None, 'D', 'R2', 'S2', None, 'G2', 'R2', 'S2', 'D', 'P', 'D', 'S2', 'S2',
        'P', 'S2', 'D', None, 'D', 'R2', 'S2', None, 'P2', 'G2', 'R2', 'S2', 'R2', 'G2', 'S2', 'S2']
BEAT = 'L.HHL.H.L.HHLHLH'
kelambu = [(i * STEP, reed(n, STEP * (1.9 if TUNE[(i + 1) % 32] is None else .95)), 1) for i, n in enumerate(TUNE) if n]
kelambu += [(i * STEP, drum(BEAT[i % 16] == 'L'), .9) for i in range(32) if BEAT[i % 16] != '.']
save('kelambu', mix(32 * STEP, kelambu, loop=True), 2.5)

# Near your stop: bells that climb, in urgent pairs, to wake a sleeper
CLIMB = CALL + ['S2'] + ANSWER + ['R2'] + ['G2', 'R2', 'G2', 'P2'] + ['P2', 'P2', 'P2', 'P2']
wake = [(i * .3 + j * .11, bell(n, .8), 1) for i, n in enumerate(CLIMB) for j in (0, 1)]
save('wake_up', mix(len(CLIMB) * .3, wake, loop=True), 2.5)
