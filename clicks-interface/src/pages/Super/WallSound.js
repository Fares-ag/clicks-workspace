/**
 * The sound of the wall screen: slow, wide music for a room of stars, made by
 * the page itself as it plays. There is no recording and no file, so it never
 * loops on a seam and belongs to nobody else: an organ-like pad moving through
 * eight slow chords, a deep note under it, a wind far off, and single high
 * bells like stars coming out, all in a very large room.
 *
 * A browser only lets a page make sound after the person has clicked or typed
 * somewhere on it. Until then the music waits, and `onChange` says so.
 */
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Eight slow chords, lowest note first. The lowest is also the deep note.
const CHORDS = [
  [45, 52, 57, 60, 64, 71],
  [41, 53, 57, 60, 64],
  [36, 55, 60, 64, 67],
  [43, 55, 60, 62, 67],
  [45, 57, 60, 64, 69],
  [40, 55, 59, 62, 67],
  [41, 57, 60, 64, 67],
  [43, 55, 59, 62, 64],
];
const CHORD_SECONDS = 13;
const SWELL = 5;
const FADE = 7;
// How an organ pipe is built up: the note, its octave, and the notes above.
// The upper ones are what small speakers carry, so they are given real weight.
const PIPES = [
  [1, 1, -4],
  [1, 1, 4],
  [2, 0.55, 0],
  [3, 0.3, 0],
  [4, 0.16, 0],
  [5, 0.07, 0],
];

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** The echo of a very large room, made from fading noise. */
function roomOf(ctx, seconds, random) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) data[i] = (random() * 2 - 1) * (1 - i / length) ** 2.6;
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

/**
 * Builds the instrument on a given audio context and returns `schedule(until)`,
 * which writes the music up to that moment, and `bell()`.
 */
export function scoreOn(ctx, { volume = 0.72 } = {}) {
  const random = seeded(2026);
  const master = ctx.createGain();
  master.gain.value = 0;
  const squash = ctx.createDynamicsCompressor();
  // Holds the loud moments down so the whole can be turned up without distorting.
  squash.threshold.value = -14;
  squash.knee.value = 10;
  squash.ratio.value = 5;
  squash.attack.value = 0.03;
  squash.release.value = 0.5;
  // Everything is mixed, held level, and only then set to its final loudness.
  const mix = ctx.createGain();
  mix.connect(squash);
  squash.connect(master);
  master.connect(ctx.destination);

  const room = ctx.createConvolver();
  room.buffer = roomOf(ctx, 7, random);
  const far = ctx.createGain();
  far.gain.value = 0.9;
  room.connect(far);
  far.connect(mix);
  const near = ctx.createGain();
  near.gain.value = 0.45;
  near.connect(mix);
  const bus = ctx.createGain();
  bus.connect(near);
  bus.connect(room);

  // The pad is kept soft and dark, and opens and closes very slowly.
  const tone = ctx.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 2300;
  tone.Q.value = 0.4;
  tone.connect(bus);
  const drift = ctx.createOscillator();
  drift.frequency.value = 0.027;
  const driftBy = ctx.createGain();
  driftBy.gain.value = 800;
  drift.connect(driftBy);
  driftBy.connect(tone.frequency);
  drift.start();

  // A wind, far off.
  const wind = ctx.createBufferSource();
  wind.buffer = windOf(ctx, random);
  wind.loop = true;
  const windBand = ctx.createBiquadFilter();
  windBand.type = "bandpass";
  windBand.frequency.value = 520;
  windBand.Q.value = 0.5;
  const windLevel = ctx.createGain();
  windLevel.gain.value = 0.03;
  const gust = ctx.createOscillator();
  gust.frequency.value = 0.05;
  const gustBy = ctx.createGain();
  gustBy.gain.value = 0.02;
  gust.connect(gustBy);
  gustBy.connect(windLevel.gain);
  wind.connect(windBand);
  windBand.connect(windLevel);
  windLevel.connect(bus);
  wind.start();
  gust.start();

  const pipe = (midi, at, level, into, swell = SWELL) => {
    const end = at + CHORD_SECONDS + FADE;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + swell);
    envelope.gain.setValueAtTime(level, at + CHORD_SECONDS);
    envelope.gain.linearRampToValueAtTime(0, end);
    envelope.connect(into);
    for (const [times, share, detune] of PIPES) {
      const osc = ctx.createOscillator();
      osc.frequency.value = hz(midi) * times;
      osc.detune.value = detune;
      const part = ctx.createGain();
      part.gain.value = share;
      osc.connect(part);
      part.connect(envelope);
      osc.start(at);
      osc.stop(end + 0.2);
    }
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

  let chordAt = ctx.currentTime + 0.2;
  let chord = 0;
  let starAt = ctx.currentTime + 3;
  const schedule = (until) => {
    while (chordAt < until) {
      const notes = CHORDS[chord % CHORDS.length];
      // The very first chord comes up quickly, so the music is heard at once.
      const swell = chord === 0 ? 1.6 : SWELL;
      notes.forEach((midi, i) => pipe(midi, chordAt, i === 0 ? 0.2 : 0.17, tone, swell));
      // The same notes an octave up, lightly: the part every speaker can carry.
      notes.slice(2).forEach((midi) => pipe(midi + 12, chordAt, 0.06, tone, swell));
      // The deep note, an octave under, almost felt more than heard.
      pipe(notes[0] - 12, chordAt, 0.09, near, swell);
      chord += 1;
      chordAt += CHORD_SECONDS;
    }
    while (starAt < until) {
      const notes = CHORDS[Math.max(0, Math.floor((starAt - 0.2) / CHORD_SECONDS)) % CHORDS.length];
      const midi = notes[1 + Math.floor(random() * (notes.length - 1))] + (random() < 0.5 ? 24 : 12);
      bellAt(midi, starAt, 0.12 + random() * 0.1, random() * 1.6 - 0.8);
      starAt += 2.2 + random() * 4.2;
    }
  };

  return {
    master,
    schedule,
    volume,
    /** Two bright notes, for a new job. */
    bell() {
      const at = ctx.currentTime + 0.05;
      bellAt(88, at, 0.3, -0.2);
      bellAt(95, at + 0.28, 0.24, 0.25);
    },
    /** A rising run of bells for a milestone: no louder than the job bell, only longer. */
    swell() {
      const at = ctx.currentTime + 0.05;
      [76, 81, 83, 88, 93, 95, 100].forEach((midi, i) => bellAt(midi, at + i * 0.32, 0.22 - i * 0.012, i % 2 ? 0.35 : -0.35));
    },
    /**
     * How long a customer has been waiting with no technician, 0 to 1. The
     * music darkens and lowers as the wait grows: the pad loses its brightness.
     * It only ever takes sound away, so it cannot make the wall louder.
     */
    tension(amount) {
      const t = Math.min(1, Math.max(0, amount || 0));
      tone.frequency.setTargetAtTime(2300 - 1300 * t, ctx.currentTime, 3);
      driftBy.gain.setTargetAtTime(800 - 500 * t, ctx.currentTime, 3);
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
