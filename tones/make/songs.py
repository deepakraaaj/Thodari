#!/usr/bin/env python3
"""Thodari's own tones as two original song hooks, synthesised from scratch (no samples)."""
import sys
from pathlib import Path
import numpy as np, soundfile as sf
from scipy.signal import lfilter
from soft import RATE, Mix, lowpass, highpass, secs, rng, kick, snap, shaker, pad as _pad

A4 = 440.
hz = lambda s: A4 * 2 ** (s / 12)

def slide(x, semis, time=.07, vib=0., rate=5.6, late=.18):
    """Meend: start `semis` off the note and glide in; then vibrato."""
    t = np.arange(x.size) / RATE
    cents = semis * np.exp(-t / time * 1.6) + vib * np.sin(2 * np.pi * rate * t) * np.clip((t - late) / .15, 0, 1)
    pos = np.cumsum(2 ** (cents / 12)) - 1
    return np.interp(pos, np.arange(x.size), x, right=0)

def string(f, d, bright=.5, ring=.996, v=1.):
    """Plucked string (Karplus-Strong): guitar, mandolin or veena depending on brightness."""
    n = secs(d + .15).size
    delay = RATE / f - .5
    N = int(delay); fr = delay - N
    burst = np.zeros(n); b = rng.uniform(-1, 1, N + 1)
    b = lowpass(b, 1500 + 9000 * bright * v)
    b -= np.roll(b, int(N * .18))                 # where the pick hits
    burst[:N + 1] = b
    loop = np.convolve([.5, .5], [1 - fr, fr]) * ring
    a = np.zeros(N + 4); a[0] = 1; a[N:N + 3] -= loop
    x = lfilter([1], a, burst)
    x = x / (np.abs(x).max() + 1e-9)
    body = highpass(x, 120) + .25 * lowpass(x, 420)
    t = np.arange(n) / RATE
    return body * np.clip((d + .13 - t) / .09, 0, 1)

def vox(f, d, vowel='a', v=1., scoop=-2.):
    """Voice-like chop: three slightly different singers on one vowel."""
    F = {'a': ((760, 110, 1), (1180, 120, .7), (2750, 200, .32), (3600, 260, .16)),
         'o': ((470, 90, 1), (860, 110, .55), (2700, 200, .2), (3500, 260, .1)),
         'e': ((520, 90, 1), (1850, 150, .55), (2600, 200, .4), (3600, 260, .18))}[vowel]
    t = secs(d + .1); out = np.zeros(t.size)
    for det, vr, ph in ((-.09, 5.1, 0), (.0, 5.7, 2), (.1, 6.1, 4)):
        c = det + scoop * np.exp(-t / .045) + .22 * np.sin(2 * np.pi * vr * t + ph) * np.clip((t - .16) / .12, 0, 1)
        phase = 2 * np.pi * np.cumsum(f * 2 ** (c / 12)) / RATE + ph
        out += sum(np.sin(n * phase) / n ** 1.1 for n in range(1, int(9000 / f)))
    out += .5 * highpass(rng.normal(size=t.size), 2500) * np.exp(-t / .03) * .6
    fr = np.fft.rfftfreq(t.size, 1 / RATE)
    g = sum(a / (1 + ((fr - c) / (w * 1.3)) ** 2) for c, w, a in F) + .03
    x = np.fft.irfft(np.fft.rfft(out) * g, t.size)
    x /= np.abs(x).max()
    return x * np.minimum(1, t / .018) * np.clip((d + .08 - t) / .08, 0, 1)

def reed(f, d, bend=-2., soft=3600):
    """Nadaswaram, played through a modern mix: gliding, rounded off, never buzzy."""
    t = secs(d + .05)
    c = bend * np.exp(-t / .035) + .3 * np.sin(2 * np.pi * 5.8 * t) * np.clip((t - .14) / .1, 0, 1)
    ph = 2 * np.pi * np.cumsum(f * 2 ** (c / 12)) / RATE
    x = sum(a * np.sin(n * ph) for n, a in enumerate((.8, 1, .75, .5, .32, .2, .12), 1) if n * f < 9000)
    x = lowpass(np.tanh(.8 * x), soft)
    return .55 * x * np.minimum(1, t / .016) * np.clip((d + .04 - t) / .05, 0, 1)

def flute(f, d, bend=-1.):
    """Bansuri-like: breathy, sliding, singing vibrato."""
    t = secs(d + .1)
    c = bend * np.exp(-t / .05) + .28 * np.sin(2 * np.pi * 5.2 * t) * np.clip((t - .2) / .2, 0, 1)
    ph = 2 * np.pi * np.cumsum(f * 2 ** (c / 12)) / RATE
    x = np.sin(ph) + .34 * np.sin(2 * ph) + .13 * np.sin(3 * ph) + .05 * np.sin(4 * ph)
    n = rng.normal(size=t.size); br = lowpass(highpass(n, 1200), 5000)
    x += br * (.05 + .3 * np.exp(-t / .035))
    return .75 * x * np.minimum(1, t / .035) * np.clip((d + .08 - t) / .1, 0, 1)

def sub(f, d, glide=0.):
    """808: long, gliding, with enough harmonics for a phone speaker."""
    t = secs(d)
    ph = 2 * np.pi * np.cumsum(f * 2 ** (glide * np.exp(-t / .05) / 12)) / RATE
    x = np.tanh(2.4 * np.sin(ph) + .5 * np.sin(2 * ph))
    return x * np.minimum(1, t / .004) * np.exp(-t / (.6 * d + .12)) * np.clip((d - t) / .03, 0, 1)

def parai(v=1., high=False):
    """Folk frame drum: a dry crack with a ringing skin."""
    t = secs(.2); k = 1.45 if high else 1.
    x = sum(a * np.sin(2 * np.pi * f * k * t * (1 + .06 * np.exp(-t / .01))) * np.exp(-t / q)
            for f, a, q in ((235, 1, .05), (390, .8, .04), (610, .55, .028), (905, .35, .018)))
    return v * .62 * np.tanh(1.7 * (x * .6 + highpass(rng.normal(size=t.size), 1800) * np.exp(-t / .009) * .5))

def thavil(v=1.):
    t = secs(.26)
    return v * (np.sin(2 * np.pi * np.cumsum(95 + 90 * np.exp(-t / .03)) / RATE) * np.exp(-t / .09) +
                .2 * lowpass(rng.normal(size=t.size), 3000) * np.exp(-t / .008))

def clap():
    t = secs(.22); n = highpass(lowpass(rng.normal(size=t.size), 7000), 900)
    e = sum(np.exp(-np.maximum(0, t - o) / .009) * (t >= o) for o in (0, .011, .023)) * .6 + np.exp(-np.maximum(0, t - .03) / .055) * (t >= .03)
    return n * e * .42

def strings(f, d):
    t = secs(d); x = np.zeros(t.size)
    for det, p in ((-.0035, 0), (.0, 1), (.004, 2.5)):
        for n in range(1, 9):
            if n * f < 6000: x += np.sin(2 * np.pi * n * f * (1 + det) * t + n * p) / n ** 1.35
    return lowpass(x, 2600) / 3 * np.minimum(1, t / .16) * np.clip((d - t) / .25, 0, 1)

# (step, semitones from A4, length in steps)
SONGS = {
 'kuthu': dict(bpm=104, swing=.0,
  chords=((-12, 0, 3, 7), (-16, -4, 0, 3), (-9, -5, 3, 7), (-14, -2, 2, 5)), roots=(-36, -40, -33, -38),
  tune=(((0, 12, 2), (2, 12, 1), (3, 15, 3), (6, 14, 2), (8, 12, 2), (10, 10, 2), (12, 12, 3)),
        ((0, 12, 2), (2, 12, 1), (3, 15, 3), (6, 17, 2), (8, 15, 2), (10, 14, 2), (12, 12, 3)),
        ((0, 19, 3), (3, 17, 3), (6, 15, 2), (8, 17, 2), (10, 15, 2), (12, 14, 2), (14, 12, 2)),
        ((0, 14, 3), (3, 14, 3), (6, 10, 2), (8, 12, 4), (13, 7, 1), (14, 10, 2)))),
 'night': dict(bpm=92, swing=.022,
  chords=((-12, 0, 3, 7), (-16, -5, 0, 3), (-7, -4, 0, 5), (-17, -5, -1, 2)), roots=(-36, -40, -31, -41),
  tune=(((0, 7, 3), (3, 12, 3), (6, 14, 2), (8, 15, 4), (12, 14, 2), (14, 12, 2)),
        ((0, 12, 5), (6, 10, 2), (8, 7, 5), (14, 10, 2)),
        ((0, 12, 3), (3, 17, 3), (6, 15, 2), (8, 14, 3), (11, 12, 1), (12, 14, 4)),
        ((0, 11, 5), (6, 12, 2), (8, 14, 5), (14, 7, 2)))),
}

def bar_of(m, name, bar, at, step, full=1., steps=16, tune=None, pulse=1., low=1.):
    """Lays one bar of the song (or its first `steps`) into the mix. full: 0 = light, 1 = whole band."""
    s = SONGS[name]; ch = s['chords'][bar]; root = s['roots'][bar]; notes = tune or s['tune'][bar]
    T = lambda k: at + k * step + (s['swing'] if k % 2 else 0)
    prev = None
    for k, n, l in notes:
        if k >= steps: continue
        d = l * step; bend = 0 if prev is None else np.clip(prev - n, -3, 3) * .8; prev = n
        acc = 1. if k in (0, 3, 8) else .85
        if name == 'kuthu':
            m.add(T(k), slide(string(hz(n), max(d, .3) + .15, .75, .994), bend * .6, .05), .85 * acc, -.12, .2)
            m.add(T(k), slide(string(hz(n), max(d, .3) + .15, .6, .994), .08, 9), .4 * acc, .55, .25)
            m.add(T(k), reed(hz(n), d * .95, bend or -1.5), (.42 if bar < 2 else .62) * acc, .1, .25)
        else:
            m.add(T(k), flute(hz(n), d * 1.02, bend or -1.5), .46 * acc, 0, .42)
            m.add(T(k), slide(string(hz(n), d + .3, .45, .996), bend * .5, .05), .8 * acc, .25, .35)
    if name == 'kuthu':
        for k, vow, off in ((6, 'e', 0), (14, 'a', 0)) if bar % 2 == 0 else ((6, 'e', 0), (11, 'o', 0), (14, 'a', 0)):
            if k < steps and full: m.add(T(k), vox(hz(ch[2]), .16, vow), .34 * full, .45 * (-1) ** k, .45)
        for k in (0, 3, 6, 8, 11, 14):
            if k < steps:
                for j, n in enumerate(ch[1:]): m.add(T(k) + j * .006, string(hz(n), .22, .5, .985), .2, (-.6, .6, 0)[j], .2)
        for k, l, g in ((0, 3, 0), (3, 3, 0), (6, 2, 0), (8, 3, 0), (11, 3, 0), (14, 2, 5)):
            if k < steps and full: m.add(T(k), sub(hz(root + (12 if k in (6, 14) else 0)), l * step, g), .42 * full * low, 0, 0)
        for k in range(steps):
            if k % 4 == 0: m.add(T(k), kick(), .6 * pulse, 0, 0)
            if k in (3, 6, 11, 14): m.add(T(k), parai(1.), .62 * pulse, .12, .14)
            if k in (2, 5, 7, 10, 13, 15) and full: m.add(T(k), parai(.5, True), .5 * full, -.4, .12)
            if k in (0, 8, 10): m.add(T(k), thavil(.8), .5 * pulse, -.1, .06)
            if k in (4, 12) and full: m.add(T(k), clap(), .55 * full, 0, .25)
            if full: m.add(T(k), shaker(1. if k % 4 == 2 else .5), .55 * full, .35, .05)
        if bar == 3 and full:
            for j, k in enumerate((12, 13, 14, 14.5, 15, 15.5)): m.add(at + k * step, parai(.5 + .1 * j, j % 2 == 1), .6, -.3 + .12 * j, .15)
    else:
        for k in range(0, steps, 2):
            n = (ch[0], ch[2], ch[3], ch[2] + 0, ch[1], ch[3], ch[2], ch[3])[k // 2]
            m.add(T(k), string(hz(n), .8, .5, .9965), .62, -.35, .3)
            if full: m.add(T(k + 1), string(hz(n + 12), .4, .4, .994, .6), .16, .45, .35)
        for j, n in enumerate(ch[1:]): m.add(at, strings(hz(n), steps * step + .2), .15 + .04 * full, (-.7, .7, .1)[j], .45)
        for k, l in ((0, 6), (7, 3), (10, 5)):
            if k < steps and full: m.add(T(k), sub(hz(root + 12), l * step, 3), .42 * full * low, 0, 0)
        for k in range(steps):
            if k in (0, 7, 10): m.add(T(k), kick(), .8 * pulse, 0, 0); m.add(T(k), thavil(.7), .45 * pulse, 0, .05)
            if k in (4, 12): m.add(T(k), clap(), .8 * pulse, 0, .35); m.add(T(k), snap(), .5 * pulse, .1, .3)
            if k % 2 == 0 and full: m.add(T(k), shaker(1. if k % 4 == 2 else .55), .6 * full, .3, .05)
            if k in (3, 9, 15) and full: m.add(T(k), parai(.6, True), .6 * full, -.4, .3)
        if bar in (1, 3) and full:
            m.add(T(8 if bar == 1 else 12), vox(hz(ch[2] + 12 if ch[2] < 0 else ch[2]), 3 * step, 'o'), .26 * full, .3, .6)

def master(m, loud, room, bright=18000, bass=1.):
    """Heavy low end that works everywhere: real sub for earphones and car speakers, plus its
    overtones (150-600 Hz), which are what a phone speaker can play and the ear hears as bass."""
    dry = highpass(m.dry, 38)
    low = lowpass(dry.mean(1), 130, 3)               # bass stays in the middle
    growl = lowpass(highpass(np.tanh(3.5 * low / (np.abs(low).max() + 1e-9)), 150), 600)
    m.dry = dry + bass * (.8 * low + .55 * np.abs(low).max() * growl)[:, None] + .5 * highpass(dry, 4500)
    wet = highpass(m.wet, 150)                       # no echo on the bass, or it turns to mud
    m.wet = wet + .5 * highpass(wet, 4500)
    return m.render(loud, room, bright)

def loop(name, loud, bpm=None, lift=False):
    step = 60 / (bpm or SONGS[name]['bpm']) / 4
    m = Mix(64 * step, loop=True)
    for b in range(4):
        bar_of(m, name, b, b * 16 * step, step, low=.4 if lift else 1.)
        if lift:  # wake-up: a bell an octave up on every beat, so it can't be slept through
            for k, n, l in SONGS[name]['tune'][b]:
                m.add((b * 16 + k) * step, string(hz(n + 12 if n < 15 else n), .35, .95, .992), .5, .3 * (-1) ** k, .2)
            for k in range(0, 16, 4): m.add((b * 16 + k + 2) * step, clap(), .4, 0, .2)
    return master(m, loud, .7, bass=.2 if lift else 1.)  # wake-up: loudness matters more than bass

def friend_coming(name):
    step = 60 / SONGS[name]['bpm'] / 4; m = Mix(2.3)
    bar_of(m, name, 0, .01, step, .0, 8 if name == 'kuthu' else 9, pulse=.8)
    root = SONGS[name]['roots'][0] + 12
    for k, l in ((0, 3), (3, 5)): m.add(.01 + k * step, sub(hz(root), l * step, 5), .2, 0, 0)
    return master(m, -14.5, 1.)

def friend_closer(name):
    step = 60 / SONGS[name]['bpm'] / 4; m = Mix(3.6)
    bar_of(m, name, 0, .01, step, .7); n = SONGS[name]['tune'][0][-1][1]
    bar_of(m, name, 0, .01 + 16 * step, step, 0, 1, ((0, n if name == 'kuthu' else 15, 4),), 1.)
    m.add(.01 + 16 * step, sub(hz(SONGS[name]['roots'][0] + 12), .9, 7), .42, 0, 0)
    return master(m, -13, 1.)

def voice_message(name):
    m = Mix(1.1)
    if name == 'kuthu':
        m.add(.01, parai(.8), .5, 0, .2); m.add(.01, string(hz(12), .4, .8), .8, -.2, .3)
        m.add(.12, slide(string(hz(15), .7, .8), -2, .05), 1, .2, .35); m.add(.12, vox(hz(3), .17, 'e'), .5, 0, .4)
    else:
        m.add(.01, string(hz(12), .5, .5), .6, -.2, .4); m.add(.02, flute(hz(12), .12), .6, 0, .22); m.add(.15, flute(hz(15), .42, -3), .9, .1, .25)
        m.add(.15, string(hz(15), .7, .5), .5, .3, .4)
    return master(m, -15.5, .9)

def met(name):
    """The hook, this time coming home to a bright major chord."""
    step = 60 / SONGS[name]['bpm'] / 4; m = Mix(4.)
    t = ((0, 12, 2), (2, 14, 1), (3, 15, 3), (6, 17, 2)) if name == 'kuthu' else ((0, 7, 2), (2, 12, 2), (4, 14, 2), (6, 17, 2))
    bar_of(m, name, 2, .01, step, .6, 8, t)
    at = .01 + 8 * step
    lead = (lambda: reed(hz(19), 1.0, -2)) if name == 'kuthu' else (lambda: flute(hz(19), 1.3, -2))
    m.add(at, lead(), .6, 0, .5); m.add(at, string(hz(19), 1.6, .7), .8, -.2, .5)
    for j, n in enumerate((-9, -2, 3, 7, 10, 14)): m.add(at + j * .022, string(hz(n), 2., .5, .997), .42, (-.6, .6, -.3, .3, 0, .1)[j], .5)
    for j, n in enumerate((3, 7, 10)): m.add(at, strings(hz(n), 1.8), .14, (-.7, .7, 0)[j], .6); m.add(at, vox(hz(n), .5, 'a'), .16, (.5, -.5, 0)[j], .6)
    m.add(at, kick(), .7, 0, 0); m.add(at, clap(), .5, 0, .4); m.add(at, sub(hz(-33), 1.2, 7), .42, 0, 0)
    return master(m, -14.5, 1.4)

if __name__ == '__main__':
    for name in SONGS:
        out = Path(sys.argv[1]) / name; out.mkdir(parents=True, exist_ok=True)
        for fn in (friend_coming, friend_closer, voice_message, met):
            sf.write(out / f'{fn.__name__}.wav', fn(name), RATE, subtype='PCM_16')
        sf.write(out / 'kelambu.wav', loop(name, -10), RATE, subtype='PCM_16')
        sf.write(out / 'wake_up.wav', loop(name, -6.5, 116 if name == 'kuthu' else 104, True), RATE, subtype='PCM_16')
