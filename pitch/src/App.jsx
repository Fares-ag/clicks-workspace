// The player. It lays the beats end to end on one timeline, scales the
// 1920 x 1080 stage to the window, and listens for the presenter's keys:
//
//   Space / Right  next moment        P  pause or resume
//   Left           previous moment    0  restart        F  full screen
//
// With "reduce motion" switched on in the operating system nothing animates:
// each moment is shown already settled, and the film steps from one to the next.
import React, { useLayoutEffect, useRef } from "react";
import gsap from "gsap";
import { BEATS, SCENE_NAMES } from "./beats.jsx";
import { asset } from "./assets.js";
import { LOGO } from "./parts.jsx";

const FADE_IN = 0.45;
const FADE_OUT = 0.4;

export default function App() {
  const viewport = useRef(null);
  const stage = useRef(null);
  const chrome = useRef(null);
  const beatEls = useRef([]);

  useLayoutEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const marks = []; // every stop the arrow keys can land on
    const scenes = SCENE_NAMES.map(() => ({ start: 0, dur: 0 }));
    let master;
    let alive = true;
    let userPaused = false;
    let stillIndex = 0;
    let stillTimer = null;

    const ctx = gsap.context(() => {
      master = gsap.timeline({ paused: true });
      let at = 0;
      BEATS.forEach((beat, i) => {
        const el = beatEls.current[i];
        const tl = gsap.timeline();
        tl.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: FADE_IN, ease: "power2.out" }, 0);
        beat.build(tl, gsap.utils.selector(el), el);
        if (i < BEATS.length - 1) {
          tl.to(el, { autoAlpha: 0, duration: FADE_OUT, ease: "power2.in" }, beat.dur - FADE_OUT);
        } else {
          tl.to({}, { duration: 0.01 }, beat.dur - 0.01); // the last picture stays
        }
        if (tl.duration() > beat.dur + 0.001) {
          console.warn(`Beat "${beat.id}" moves for ${tl.duration().toFixed(1)}s but holds ${beat.dur}s`);
        }
        // A beat written at `dur` seconds may be given less time on screen
        // (`play`); it then runs proportionally faster, stops included.
        const slot = beat.play ?? beat.dur;
        tl.timeScale(beat.dur / slot);
        master.add(tl, at);
        for (const m of beat.marks || [{ id: beat.id, at: 0 }]) {
          marks.push({ id: m.id, time: at + (m.at * slot) / beat.dur, scene: beat.scene });
        }
        const s = scenes[beat.scene - 1];
        if (s.dur === 0) s.start = at;
        s.dur += slot;
        at += slot;
      });
    }, stage);

    // ---- wordmark, question and six-part progress --------------------------
    const bars = chrome.current.querySelectorAll(".prog i");
    const num = chrome.current.querySelector(".qn");
    const name = chrome.current.querySelector(".name");
    let shown = 0;
    const paint = () => {
      const t = master.time();
      let scene = 1;
      scenes.forEach((s, i) => {
        if (t >= s.start - 0.001) scene = i + 1;
        const p = Math.min(1, Math.max(0, (t - s.start) / s.dur));
        bars[i].style.setProperty("--p", (p * 100).toFixed(2) + "%");
      });
      if (scene !== shown) {
        shown = scene;
        num.textContent = `${scene} / ${scenes.length}`;
        name.textContent = SCENE_NAMES[scene - 1];
        chrome.current.dataset.scene = scene;
      }
    };
    master.eventCallback("onUpdate", paint);
    paint();

    // ---- moving about -------------------------------------------------------
    const clamp = (i) => Math.min(marks.length - 1, Math.max(0, i));
    const currentIndex = () => {
      const t = master.time();
      let k = 0;
      marks.forEach((m, i) => {
        if (t >= m.time - 0.001) k = i;
      });
      return k;
    };
    // Reduced motion: the settled picture of a stop, just before it gives way.
    const settled = (i) => (i + 1 < marks.length ? marks[i + 1].time - FADE_OUT - 0.05 : master.duration());
    const showStill = (i) => {
      stillIndex = clamp(i);
      master.pause();
      master.seek(settled(stillIndex), false);
      stillTimer?.kill();
      if (!userPaused && stillIndex < marks.length - 1) {
        const hold = marks[stillIndex + 1].time - marks[stillIndex].time;
        stillTimer = gsap.delayedCall(hold, () => showStill(stillIndex + 1));
      }
    };
    const go = (i) => {
      const k = clamp(i);
      if (still) return showStill(k);
      master.seek(marks[k].time + 0.001, false);
      if (!userPaused) master.play();
    };
    const next = () => {
      const i = still ? stillIndex : currentIndex();
      if (i < marks.length - 1) go(i + 1);
    };
    const prev = () => {
      if (still) return go(stillIndex - 1);
      const i = currentIndex();
      // Early in a moment, go to the one before; later on, replay this one.
      go(master.time() - marks[i].time > 1.5 ? i : i - 1);
    };
    const setPaused = (paused) => {
      userPaused = paused;
      viewport.current.classList.toggle("paused", paused);
      if (still) {
        if (paused) stillTimer?.kill();
        else showStill(stillIndex);
      } else if (paused) master.pause();
      else master.play();
    };
    const restart = () => {
      setPaused(false);
      go(0);
    };

    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " " || e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "p" || e.key === "P") setPaused(!userPaused);
      else if (e.key === "0") restart();
      else if (e.key === "f" || e.key === "F") {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen?.();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);

    // ---- the stage fills the window, whatever its shape --------------------
    const fit = () => {
      const scale = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
      stage.current.style.transform = `translate(-50%, -50%) scale(${scale})`;
    };
    fit();
    window.addEventListener("resize", fit);

    // Start once the typeface is in, so no line re-wraps mid-entrance.
    const start = () => {
      if (!alive) return;
      if (still) showStill(0);
      else master.play();
    };
    (document.fonts?.ready ?? Promise.resolve()).then(start);

    // A handle for checking the film from the browser console.
    window.__film = { master, marks, go, next, prev, setPaused, still };

    return () => {
      alive = false;
      stillTimer?.kill();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", fit);
      ctx.revert();
    };
  }, []);

  return (
    <div className="viewport" ref={viewport}>
      <div className="stage" ref={stage}>
        {BEATS.map((beat, i) => (
          <section
            key={beat.id}
            className={`frame beat ${beat.cls}`}
            ref={(el) => {
              beatEls.current[i] = el;
            }}
          >
            {beat.render()}
          </section>
        ))}
        <div className="chrome" ref={chrome} data-scene="1">
          <div className="mark">
            <img src={asset(LOGO)} alt="Sanad RSA" />
          </div>
          <div className="q">
            <b className="qn">1 / {SCENE_NAMES.length}</b>
            <span className="name">{SCENE_NAMES[0]}</span>
          </div>
          <div className="prog">
            {SCENE_NAMES.map((n) => (
              <i key={n} />
            ))}
          </div>
          <div className="pausedpill">Paused</div>
        </div>
      </div>
    </div>
  );
}
