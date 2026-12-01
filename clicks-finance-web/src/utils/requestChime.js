import { useEffect, useState } from "react";

/**
 * The short sound the portal plays when a technician sends a new money
 * request. Made with Web Audio, so there is no sound file to load. Each
 * browser keeps its own on/off choice. A browser that blocks sound until the
 * page is clicked simply stays silent; nothing breaks.
 */

const KEY = "finance-money-request-sound";
const CHANGE_EVENT = "finance-money-request-sound-change";

export function isSoundOn() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private window or blocked storage: the choice lasts for this page only */
  }
  try {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: Boolean(on) }));
  } catch {
    /* ignore */
  }
}

/** The on/off choice, kept in step between the menu and the page. */
export function useSoundOn() {
  const [on, setOn] = useState(isSoundOn);
  useEffect(() => {
    const onChange = (event) => setOn(Boolean(event.detail));
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => window.removeEventListener(CHANGE_EVENT, onChange);
  }, []);
  return [on, setSoundOn];
}

let context = null;

function audioContext() {
  if (context) return context;
  const Ctor = typeof window !== "undefined" ? window.AudioContext || window.webkitAudioContext : null;
  if (!Ctor) return null;
  try {
    context = new Ctor();
  } catch {
    context = null;
  }
  return context;
}

/**
 * Browsers only let a page make sound after the person has clicked or typed on
 * it. Starting the sound engine on the first click means a request that
 * arrives later can be heard.
 */
export function primeSoundOnFirstGesture() {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    const ctx = audioContext();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  return unlock;
}

/** Two soft bell notes, a fifth apart, about one second in all. */
export function playChime() {
  try {
    const ctx = audioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const start = ctx.currentTime + 0.03;
    const master = ctx.createGain();
    master.gain.value = 0.16;
    master.connect(ctx.destination);
    [
      [659.25, 0],
      [987.77, 0.17],
    ].forEach(([freq, offset]) => {
      const at = start + offset;
      const envelope = ctx.createGain();
      envelope.gain.setValueAtTime(0.0001, at);
      envelope.gain.exponentialRampToValueAtTime(1, at + 0.015);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
      envelope.connect(master);

      const tone = ctx.createOscillator();
      tone.type = "sine";
      tone.frequency.value = freq;
      tone.connect(envelope);

      // A quiet octave above gives the note a bell-like edge.
      const shimmer = ctx.createOscillator();
      shimmer.type = "sine";
      shimmer.frequency.value = freq * 2;
      const shimmerLevel = ctx.createGain();
      shimmerLevel.gain.value = 0.12;
      shimmer.connect(shimmerLevel);
      shimmerLevel.connect(envelope);

      tone.start(at);
      shimmer.start(at);
      tone.stop(at + 1);
      shimmer.stop(at + 1);
    });
  } catch {
    /* sound blocked or unsupported: stay silent */
  }
}
