#!/usr/bin/env python3
"""Rebuilds the whole tone library: tones/library/<set>/<tone>.ogg. Run from anywhere."""
import subprocess
import sys
import tempfile
from pathlib import Path

import soundfile as sf

here = Path(__file__).parent
with tempfile.TemporaryDirectory() as tmp:
    jobs = [subprocess.Popen([sys.executable, here / f'{n}.py', tmp]) for n in ('classic', 'soft', 'songs', 'game')]
    if any([j.wait() for j in jobs]):
        sys.exit('a tone script failed')
    for wav in sorted(Path(tmp).glob('*/*.wav')):
        out = here.parent / 'library' / wav.parent.name / f'{wav.stem}.ogg'
        out.parent.mkdir(parents=True, exist_ok=True)
        x, rate = sf.read(wav, always_2d=True)
        for _ in range(4):
            with sf.SoundFile(out, 'w', rate, x.shape[1], 'VORBIS', format='OGG', compression_level=.35) as f:
                for i in range(0, len(x), 4096):  # libsndfile can crash on one long Vorbis write
                    f.write(x[i:i + 4096])
            peak = abs(sf.read(out)[0]).max()  # compression can overshoot full volume, which crackles
            if peak <= .99:
                break
            x = x * .97 / peak
