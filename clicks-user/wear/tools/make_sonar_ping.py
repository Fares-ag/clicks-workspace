"""Makes the sonar ping the watch plays while it is finding a technician.

A soft submarine-style ping: one pure tone that rings out, with two fading
echoes. Made here, from nothing, so there is no licence to worry about.

    python tools/make_sonar_ping.py app/src/main/res/raw/sonar_ping.wav
"""
import math
import struct
import sys
import wave

RATE = 44100
LENGTH_S = 2.0
TONE_HZ = 1046.5  # C6: clear on a small watch speaker
ECHOES = [(0.0, 1.0), (0.23, 0.30), (0.46, 0.11)]  # (delay in seconds, loudness)


def ping(t):
    """One ping starting at t = 0: a quick rise, then a long ring."""
    if t < 0:
        return 0.0
    rise = min(1.0, t / 0.006)
    ring = math.exp(-t / 0.42)
    # The pitch sags very slightly as it rings, as a real ping does in water.
    phase = 2 * math.pi * (TONE_HZ * t - 6.0 * t * t)
    tone = math.sin(phase) + 0.18 * math.sin(2 * phase) * math.exp(-t / 0.12)
    return rise * ring * tone


def main(path):
    count = int(RATE * LENGTH_S)
    samples = []
    for n in range(count):
        t = n / RATE
        value = sum(gain * ping(t - delay) for delay, gain in ECHOES)
        # Fade the very end to silence so repeats never click.
        tail = min(1.0, (LENGTH_S - t) / 0.15)
        samples.append(value * tail)
    peak = max(abs(s) for s in samples) or 1.0
    with wave.open(path, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes(b"".join(struct.pack("<h", int(s / peak * 0.82 * 32767)) for s in samples))
    print("wrote", path, "%.1f s" % LENGTH_S)


if __name__ == "__main__":
    main(sys.argv[1])
