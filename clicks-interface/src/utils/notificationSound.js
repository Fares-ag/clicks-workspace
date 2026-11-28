/**
 * Dispatch alert sounds.
 *
 * - One clearly audible clip (public/dispatch-alert.wav: three two-tone
 *   beeps, 1.5 s). The old code asked for /notification.mp3, which never
 *   existed, so every alert fell back to a quiet 0.45 s beep.
 * - Browsers refuse to play sound until the person has clicked or typed on
 *   the page once. Until then the sound is "locked": AdminLayout shows a
 *   small "Click to enable alert sounds" prompt, and the first click or key
 *   press anywhere unlocks it.
 * - An SOS rings again every few seconds until it is dismissed or claimed
 *   (startAlarm / stopAlarm). Every other alert sounds once.
 */

export const ALERT_SOUND_URL = "/dispatch-alert.wav";
/** Gap between two rings of an unanswered SOS (the clip itself is 1.5 s). */
export const ALARM_REPEAT_MS = 4500;

let sharedAudioContext = null;
let alertAudio = null;
let unlocked = false;
let audioPrimed = false;
let gestureListenersInstalled = false;
let alarmTimer = null;
const lockListeners = new Set();

function hasBeenActive() {
  try {
    return Boolean(typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive);
  } catch {
    return false;
  }
}

function getAudioContext() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioContext) {
    try {
      sharedAudioContext = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioContext;
}

function getAlertAudio() {
  if (typeof Audio === "undefined") return null;
  if (!alertAudio) {
    alertAudio = new Audio(ALERT_SOUND_URL);
    alertAudio.preload = "auto";
    alertAudio.volume = 1;
  }
  return alertAudio;
}

function setLocked(locked) {
  const nextUnlocked = !locked;
  if (unlocked === nextUnlocked) return;
  unlocked = nextUnlocked;
  for (const listener of lockListeners) {
    try {
      listener(locked);
    } catch {
      /* a listener's own problem */
    }
  }
}

/** True while the browser will not play sound yet (no click on the page). */
export function isNotificationSoundLocked() {
  return !unlocked;
}

/** Calls `listener(locked)` whenever that changes. Returns the unsubscribe. */
export function subscribeNotificationSoundLock(listener) {
  lockListeners.add(listener);
  return () => lockListeners.delete(listener);
}

/**
 * Unlock audio. Must run inside a click / key press handler: that is the only
 * moment the browser allows it. Plays the clip muted once so later alerts are
 * allowed to play (Safari asks for this per audio element).
 */
export function unlockNotificationSound() {
  const ctx = getAudioContext();
  if (ctx?.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  const audio = getAlertAudio();
  if (!audio) {
    setLocked(false);
    return;
  }
  // Already playing, or already primed by an earlier click: nothing to do.
  if (!audio.paused || (unlocked && audioPrimed)) {
    setLocked(false);
    return;
  }
  // An SOS is ringing: this click is allowed to play it for real.
  if (alarmTimer) {
    playNotificationSound();
    return;
  }
  audio.muted = true;
  const attempt = audio.play();
  if (attempt && typeof attempt.then === "function") {
    attempt
      .then(() => {
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
        audioPrimed = true;
        setLocked(false);
      })
      .catch(() => {
        audio.muted = false;
        // The file may be missing or still loading; a running AudioContext
        // is enough to sound the fallback beeps.
        if (getAudioContext()?.state === "running" || hasBeenActive()) setLocked(false);
      });
  } else {
    audio.muted = false;
    setLocked(false);
  }
}

/**
 * Listen for the first click / tap / key press on the page and unlock audio
 * then. Safe to call more than once.
 */
export function installNotificationSoundUnlock() {
  if (typeof document === "undefined") return;
  // An in-app navigation keeps the page's earlier click: nothing to wait for.
  if (hasBeenActive()) setLocked(false);
  if (gestureListenersInstalled) return;
  gestureListenersInstalled = true;
  const onGesture = () => {
    unlockNotificationSound();
  };
  // Not removed after the first one: a later click also repairs a context the
  // browser suspended (a laptop waking from sleep).
  for (const type of ["pointerdown", "keydown", "touchstart"]) {
    document.addEventListener(type, onGesture, { capture: true, passive: true });
  }
}

/** Web Audio fallback: the same two-tone pattern, generated. */
function playFallbackChime() {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return false;
  const start = ctx.currentTime + 0.01;
  for (let pair = 0; pair < 3; pair += 1) {
    [
      [987.77, 0],
      [739.99, 0.2],
    ].forEach(([freq, offset]) => {
      const at = start + pair * 0.5 + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, at);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.6, at + 0.01);
      gain.gain.setValueAtTime(0.6, at + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.17);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.18);
    });
  }
  return true;
}

/** Play the alert once. Never throws. */
export function playNotificationSound() {
  const ctx = getAudioContext();
  if (ctx?.state === "suspended" && hasBeenActive()) {
    ctx.resume().catch(() => {});
  }
  const audio = getAlertAudio();
  if (!audio) {
    playFallbackChime();
    return;
  }
  try {
    audio.muted = false;
    audio.currentTime = 0;
  } catch {
    /* not loaded yet */
  }
  const attempt = audio.play();
  if (!attempt || typeof attempt.then !== "function") return;
  attempt
    .then(() => {
      audioPrimed = true;
      setLocked(false);
    })
    .catch((err) => {
      if (err?.name === "NotAllowedError") {
        // No click on this page yet: show the "enable sounds" prompt.
        audioPrimed = false;
        setLocked(true);
        return;
      }
      // The file could not be played (missing, blocked): beep instead.
      playFallbackChime();
    });
}

/**
 * Ring now and again every ALARM_REPEAT_MS until stopAlarm(). Used while an
 * SOS popup is on screen. Calling it while it already rings changes nothing.
 * Returns the stop function.
 */
export function startAlarm() {
  if (!alarmTimer) {
    playNotificationSound();
    alarmTimer = setInterval(playNotificationSound, ALARM_REPEAT_MS);
  }
  return stopAlarm;
}

export function stopAlarm() {
  if (alarmTimer) {
    clearInterval(alarmTimer);
    alarmTimer = null;
  }
}
