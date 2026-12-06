/**
 * The sound of the wall screen: slow, wide space music for a room of stars,
 * made by the page itself as it plays. There is no recording and no file, so it
 * never loops on a seam and belongs to nobody else.
 *
 * It is in the manner people know from films about space (a church organ in a
 * very large hall, a clock ticking, a piano figure going round and round, the
 * organ building up and then stopping dead), but every note is our own: D minor,
 * eight chords of our choosing, our own figures and our own slow tune; no
 * film's melody, chords or recording.
 *  - a clock ticking on every beat, all the way through;
 *  - a piano-like figure swinging over the chord, alone in the quiet parts;
 *  - a pedal note deep under everything, and the chord held on soft flute pipes;
 *  - a rolling figure on brighter pipes, up and down the chord in quavers;
 *  - and, at the top of each wave, the full organ and a slow tune high above.
 * The music rises in waves of about three minutes (ARC): the clock and the piano,
 * then the organ coming in under them and growing to the full organ with the
 * tune, then the organ cut off at once, the hall ringing, and the piano alone
 * again. Single high bells come out now and then, like stars.
 *
 * A browser only lets a page make sound after the person has clicked or typed
 * somewhere on it. Until then the music waits, and `onChange` says so.
 */
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

const BEAT = 60 / 66;
const EIGHTH = BEAT / 2;
const CHORD_SECONDS = BEAT * 8; // two bars of four
// Each chord: the pedal note, the held chord, the five notes the figure rolls over, and two notes of the tune.
const CHORDS = [
  { bass: 38, pad: [57, 62, 65, 69], roll: [62, 65, 69, 72, 76], tune: [81, 77] }, // Dm9
  { bass: 34, pad: [53, 58, 62, 65], roll: [58, 62, 65, 69, 72], tune: [77, 74] }, // B♭maj9
  { bass: 36, pad: [53, 57, 60, 64], roll: [60, 64, 65, 69, 72], tune: [76, 72] }, // Fmaj7 over C
  { bass: 40, pad: [55, 60, 62, 67], roll: [60, 62, 67, 72, 74], tune: [74, 79] }, // Csus2 over E
  { bass: 31, pad: [55, 58, 62, 65], roll: [62, 65, 67, 70, 74], tune: [74, 77] }, // Gm9
  { bass: 39, pad: [55, 58, 62, 67], roll: [63, 67, 69, 70, 74], tune: [79, 81] }, // E♭maj7♯11
  { bass: 41, pad: [53, 58, 62, 65], roll: [60, 65, 67, 70, 72], tune: [77, 72] }, // F sus
  { bass: 33, pad: [52, 57, 62, 67], roll: [57, 62, 64, 67, 69], tune: [76, 74] }, // A7sus4
];
// The figure: up the chord and back, eight quavers to the bar.
const ROLL = [0, 1, 2, 3, 4, 3, 2, 1];
// One wave of the music, in chords: three times round the eight.
const ARC = CHORDS.length * 3;

// The piano's swinging figure over the five notes of each chord: low, high, middle, high, like a pendulum,
// widening in the second bar. Sixteen quavers to a chord.
const SWING = [0, 3, 1, 3, 0, 3, 1, 3, 0, 4, 2, 4, 0, 4, 2, 3];

/**
 * How full the organ is at a chord of the wave, 0 to 1: up slowly, held at the
 * top, then cut off at once (the organ stops dead and the hall rings), and back
 * to the piano and the clock alone before the next rise.
 */
function fullness(step) {
  const k = step % ARC;
  if (k < 16) return (k / 16) ** 1.3;
  if (k < 21) return 1;
  return 0;
}

/** True on the chord where the organ has just been cut off. */
const cutAt = (step) => step % ARC === 21;

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** The echo of a very large hall, made from fading noise. */
function roomOf(ctx, seconds, random) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) data[i] = (random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
}

function windOf(ctx, random) {
  const length = ctx.sampleRate * 4;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = random() * 2 - 1;
  return buffer;
}

/** An organ stop: how strong each overtone of the pipe is. */
function stopOf(ctx, overtones) {
  const real = new Float32Array(overtones.length + 1);
  const imag = new Float32Array(overtones.length + 1);
  overtones.forEach((v, i) => {
    imag[i + 1] = v;
  });
  return ctx.createPeriodicWave(real, imag);
}

/**
 * Builds the instrument on a given audio context and returns `schedule(until)`,
 * which writes the music up to that moment, and `bell()`.
 */
export function scoreOn(ctx, { volume = 0.95 } = {}) {
  const random = seeded(2026);
  const master = ctx.createGain();
  master.gain.value = 0;
  const squash = ctx.createDynamicsCompressor();
  // Holds the loud moments down so the whole can be turned up without distorting.
  squash.threshold.value = -16;
  squash.knee.value = 10;
  squash.ratio.value = 4;
  squash.attack.value = 0.05;
  squash.release.value = 0.6;
  const mix = ctx.createGain();
  mix.connect(squash);
  squash.connect(master);
  // A ceiling after the final volume: the loudest moments are held a few decibels
  // under the top, so nothing clips on any speaker.
  // (A compressor cannot do this: the browser's own adds make-up gain and turns everything up.)
  // Untouched up to -7 dB; above that it rounds off smoothly toward -4 dB.
  const ceiling = ctx.createWaveShaper();
  {
    const knee = 0.45;
    const top = 0.63;
    const curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i += 1) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      const a = Math.abs(x);
      curve[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
    }
    ceiling.curve = curve;
    ceiling.oversample = "4x";
  }
  master.connect(ceiling);
  ceiling.connect(ctx.destination);

  const room = ctx.createConvolver();
  room.buffer = roomOf(ctx, 9, random);
  const far = ctx.createGain();
  far.gain.value = 0.85;
  room.connect(far);
  far.connect(mix);
  const near = ctx.createGain();
  near.gain.value = 0.42;
  near.connect(mix);
  const bus = ctx.createGain();
  bus.connect(near);
  bus.connect(room);

  // The pipes are kept warm, and open and close very slowly.
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2600;
  tone.Q.value = 0.4;
  tone.connect(bus);
  const drift = ctx.createOscillator();
  drift.frequency.value = 0.021;
  const driftBy = ctx.createGain();
  driftBy.gain.value = 700;
  drift.connect(driftBy);
  driftBy.connect(tone.frequency);
  drift.start();

  // The deep pedal goes round the filter, so it stays deep however dark the rest gets.
  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 420;
  low.connect(bus);

  // A wind, far off.
  const wind = ctx.createBufferSource();
  wind.buffer = windOf(ctx, random);
  wind.loop = true;
  const windBand = ctx.createBiquadFilter();
  windBand.type = "bandpass";
  windBand.frequency.value = 480;
  windBand.Q.value = 0.5;
  const windLevel = ctx.createGain();
  windLevel.gain.value = 0.025;
  const gust = ctx.createOscillator();
  gust.frequency.value = 0.04;
  const gustBy = ctx.createGain();
  gustBy.gain.value = 0.018;
  gust.connect(gustBy);
  gustBy.connect(windLevel.gain);
  wind.connect(windBand);
  windBand.connect(windLevel);
  windLevel.connect(bus);
  wind.start();
  gust.start();

  // The organ's stops. The middle overtones are what laptop speakers carry, so they have weight.
  const flute = stopOf(ctx, [1, 0.32, 0.12, 0.05, 0.02]);
  const principal = stopOf(ctx, [1, 0.62, 0.42, 0.3, 0.2, 0.13, 0.08, 0.05]);
  const full = stopOf(ctx, [1, 0.8, 0.66, 0.56, 0.46, 0.36, 0.28, 0.21, 0.15, 0.1, 0.07]);
  const pedal = stopOf(ctx, [1, 0.5, 0.25, 0.12]);

  /** One pipe sounding from `at` for `hold` seconds, with an organ's quick speech and a soft release. */
  const pipe = (wave, midi, at, hold, level, into, { attack = 0.08, release = 0.5, detune = 0, wobble = 0 } = {}) => {
    const end = at + hold + release;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + attack);
    envelope.gain.setValueAtTime(level, at + hold);
    envelope.gain.linearRampToValueAtTime(0, end);
    envelope.connect(into);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.value = hz(midi);
    osc.detune.value = detune;
    if (wobble) {
      // The slow tune sings a little.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 4.6;
      const by = ctx.createGain();
      by.gain.value = wobble;
      lfo.connect(by);
      by.connect(osc.detune);
      lfo.start(at);
      lfo.stop(end + 0.1);
    }
    osc.connect(envelope);
    osc.start(at);
    osc.stop(end + 0.1);
  };

  const bellAt = (midi, at, level, side) => {
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + 0.03);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + 6);
    const place = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (place) {
      place.pan.value = side;
      envelope.connect(place);
      place.connect(bus);
    } else envelope.connect(bus);
    for (const [times, share] of [
      [1, 1],
      [2.01, 0.28],
      [3.02, 0.08],
    ]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = hz(midi) * times;
      const part = ctx.createGain();
      part.gain.value = share;
      osc.connect(part);
      part.connect(envelope);
      osc.start(at);
      osc.stop(at + 6.2);
    }
  };

  // A piano-like string, struck and left to ring.
  const string = stopOf(ctx, [1, 0.42, 0.2, 0.12, 0.06, 0.035, 0.02]);
  const strike = (midi, at, level, side = 0) => {
    const end = at + 3.2;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + 0.006);
    envelope.gain.exponentialRampToValueAtTime(level * 0.35, at + 0.5);
    envelope.gain.exponentialRampToValueAtTime(0.0001, end);
    // The bright part of a struck string fades faster than its body.
    const shine = ctx.createBiquadFilter();
    shine.type = "lowpass";
    shine.frequency.setValueAtTime(5200, at);
    shine.frequency.exponentialRampToValueAtTime(1400, at + 1.2);
    const place = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    shine.connect(envelope);
    if (place) {
      place.pan.value = side;
      envelope.connect(place);
      place.connect(bus);
    } else envelope.connect(bus);
    for (const detune of [-3, 3]) {
      const osc = ctx.createOscillator();
      osc.setPeriodicWave(string);
      osc.frequency.value = hz(midi);
      osc.detune.value = detune;
      osc.connect(shine);
      osc.start(at);
      osc.stop(end + 0.05);
    }
  };

  // A clock ticking in the hall: a short dry click, high and soft.
  const clickBuffer = (() => {
    const length = Math.floor(ctx.sampleRate * 0.06);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.006));
    return buffer;
  })();
  const clickTone = ctx.createBiquadFilter();
  clickTone.type = "bandpass";
  clickTone.frequency.value = 2900;
  clickTone.Q.value = 1.6;
  const clickDry = ctx.createGain();
  clickDry.gain.value = 1;
  clickTone.connect(clickDry);
  clickDry.connect(mix);
  const clickWet = ctx.createGain();
  clickWet.gain.value = 0.25;
  clickTone.connect(clickWet);
  clickWet.connect(room);
  const tick = (at, level) => {
    const source = ctx.createBufferSource();
    source.buffer = clickBuffer;
    const envelope = ctx.createGain();
    envelope.gain.value = level;
    source.connect(envelope);
    envelope.connect(clickTone);
    source.start(at);
  };

  let chordAt = ctx.currentTime + 0.2;
  // Begin early in a wave: the clock and the piano first, the organ coming in under them.
  let step = 2;
  let first = true;
  let starAt = ctx.currentTime + 9;
  const schedule = (until) => {
    while (chordAt < until) {
      const c = CHORDS[step % CHORDS.length];
      const e = fullness(step);
      const k = step % ARC;
      const hold = CHORD_SECONDS;
      // The clock never stops, even when the organ does.
      for (let b = 0; b < 8; b += 1) tick(chordAt + b * BEAT, (b % 4 === 0 ? 0.5 : 0.36) * (0.7 + 0.5 * e));
      // The piano's swinging figure: alone in the quiet, under the organ as it rises, resting on the cut.
      if (!cutAt(step)) {
        const level = 0.14 * (1 - 0.6 * e);
        SWING.forEach((n, q) => {
          const lean = q % 4 === 0 ? 1.2 : 0.9;
          strike(c.roll[n], chordAt + q * EIGHTH, level * lean, n >= 3 ? 0.25 : -0.2);
        });
        // A low note under it on the first beat of each bar.
        strike(c.bass + 24, chordAt, level * 1.1, -0.3);
        strike(c.bass + 24, chordAt + BEAT * 4, level * 0.9, -0.3);
      }
      // After the cut, the hall rings and the piano plays alone until the next rise.
      if (k >= 21) {
        step += 1;
        first = false;
        chordAt += CHORD_SECONDS;
        continue;
      }
      // On the last full chord before the cut every pipe stops at once.
      const rel = (seconds) => (k === 20 ? 0.08 : seconds);
      // The pedal, deep under everything.
      pipe(pedal, c.bass, chordAt, hold, 0.11 + 0.06 * e, low, { attack: first ? 1 : 0.5, release: rel(1.4) });
      pipe(pedal, c.bass + 12, chordAt, hold, 0.035 + 0.04 * e, low, { attack: first ? 1 : 0.5, release: rel(1.4) });
      // The chord held on soft flutes, two pipes a hair apart so it breathes.
      for (const midi of c.pad) {
        for (const detune of [-4, 4]) pipe(flute, midi, chordAt, hold, 0.055 + 0.02 * e, tone, { attack: first ? 1.2 : 0.4, release: rel(1.6), detune });
      }
      // Fuller pipes come in as the wave rises.
      if (e > 0.35) {
        for (const midi of c.pad) pipe(full, midi, chordAt, hold, 0.075 * (e - 0.35), tone, { attack: 0.6, release: rel(1.6) });
      }
      // The rolling figure: from a third of the way up the wave, quaver by quaver.
      if (e > 0.12) {
        const level = 0.045 + 0.1 * Math.min(1, (e - 0.12) / 0.5);
        for (let q = 0; q < 16; q += 1) {
          const midi = c.roll[ROLL[q % ROLL.length]];
          // The first of each bar leans a little, so the figure is felt in fours.
          const lean = q % 8 === 0 ? 1.25 : q % 2 === 0 ? 1.05 : 0.92;
          pipe(principal, midi, chordAt + q * EIGHTH, EIGHTH * 0.92, level * lean, tone, { attack: 0.02, release: 0.22 });
          // At the very top the full organ doubles the figure an octave down.
          if (e >= 1) pipe(full, midi - 12, chordAt + q * EIGHTH, EIGHTH * 0.92, 0.05 * lean, tone, { attack: 0.02, release: k === 20 ? 0.08 : 0.22 });
        }
      }
      // The slow tune, high above, only near the top of the wave.
      if (e > 0.72) {
        const level = 0.11 * Math.min(1, (e - 0.72) / 0.2);
        c.tune.forEach((midi, i) => {
          pipe(principal, midi, chordAt + i * BEAT * 4, BEAT * 4 - 0.1, level, tone, { attack: 0.7, release: rel(1.2), wobble: 7 });
          pipe(flute, midi - 12, chordAt + i * BEAT * 4, BEAT * 4 - 0.1, level * 0.5, tone, { attack: 0.7, release: rel(1.2) });
        });
      }
      step += 1;
      first = false;
      chordAt += CHORD_SECONDS;
    }
    // Now and then a single high bell, from the chord that is sounding.
    while (starAt < until) {
      const at = Math.max(0, Math.floor((starAt - 0.2) / CHORD_SECONDS));
      const c = CHORDS[at % CHORDS.length];
      const midi = c.roll[Math.floor(random() * c.roll.length)] + (random() < 0.5 ? 24 : 12);
      bellAt(midi, starAt, 0.07 + random() * 0.06, random() * 1.6 - 0.8);
      starAt += 5 + random() * 7;
    }
  };

  return {
    master,
    schedule,
    volume,
    /** Two bright notes, for a new job. */
    bell() {
      const at = ctx.currentTime + 0.05;
      bellAt(86, at, 0.2, -0.2);
      bellAt(93, at + 0.28, 0.16, 0.25);
    },
    /** A rising run of bells for a milestone: no louder than the job bell, only longer. */
    swell() {
      const at = ctx.currentTime + 0.05;
      [74, 77, 81, 86, 89, 93, 98].forEach((midi, i) => bellAt(midi, at + i * 0.32, 0.17 - i * 0.01, i % 2 ? 0.35 : -0.35));
    },
    /**
     * How long a customer has been waiting with no technician, 0 to 1. The
     * music darkens and lowers as the wait grows: the pipes lose their brightness.
     * It only ever takes sound away, so it cannot make the wall louder.
     */
    tension(amount) {
      const t = Math.min(1, Math.max(0, amount || 0));
      tone.frequency.setTargetAtTime(2600 - 1500 * t, ctx.currentTime, 3);
      driftBy.gain.setTargetAtTime(700 - 450 * t, ctx.currentTime, 3);
    },
  };
}

/** The live instrument for the wall. Returns null where the browser has no sound. */
export function createWallSound({ onChange } = {}) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  const score = scoreOn(ctx);
  let timer = null;
  let closed = false;

  const tell = () => onChange?.(ctx.state === "running");
  ctx.onstatechange = () => {
    if (closed) return;
    if (ctx.state === "running" && !timer) {
      score.master.gain.cancelScheduledValues(ctx.currentTime);
      score.master.gain.setValueAtTime(0, ctx.currentTime);
      score.master.gain.linearRampToValueAtTime(score.volume, ctx.currentTime + 1.2);
      score.schedule(ctx.currentTime + 4);
      // Two notes straight away, so it is plain the sound has come on.
      score.bell();
      timer = setInterval(() => score.schedule(ctx.currentTime + 4), 700);
    }
    tell();
  };

  return {
    /** Asks the browser to let the music start. It starts only once a click or key has been given. */
    start() {
      if (closed) return;
      if (ctx.state === "running") ctx.onstatechange();
      else
        ctx
          .resume()
          .then(() => ctx.onstatechange && ctx.onstatechange())
          .catch(() => {});
    },
    bell() {
      if (!closed && ctx.state === "running") score.bell();
    },
    swell() {
      if (!closed && ctx.state === "running") score.swell();
    },
    tension(amount) {
      if (!closed) score.tension(amount);
    },
    close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      try {
        score.master.gain.cancelScheduledValues(ctx.currentTime);
        score.master.gain.setValueAtTime(score.master.gain.value, ctx.currentTime);
        score.master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8);
      } catch (e) {
        /* the context is already gone */
      }
      setTimeout(() => ctx.close().catch(() => {}), 900);
    },
  };
}
