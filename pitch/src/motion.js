// Small motion helpers shared by the scenes. Everything is a tween on a
// timeline (no one-way callbacks), so the film can be stepped back as well
// as forward and still show the right picture.
import gsap from "gsap";

/** Things arrive from slightly below. */
export function rise(tl, targets, at, opts = {}) {
  return tl.from(
    targets,
    { y: 34, autoAlpha: 0, duration: 0.7, ease: "power3.out", stagger: 0.09, ...opts },
    at,
  );
}

/** A highlight or a dot pops in. */
export function pop(tl, targets, at, opts = {}) {
  return tl.from(
    targets,
    { scale: 0.6, autoAlpha: 0, duration: 0.45, ease: "back.out(2)", ...opts },
    at,
  );
}

/** Something that starts hidden (class "hid") appears. */
export function show(tl, targets, at, opts = {}) {
  return tl.to(targets, { autoAlpha: 1, duration: 0.5, ease: "power2.out", ...opts }, at);
}

export function hide(tl, targets, at, opts = {}) {
  return tl.to(targets, { autoAlpha: 0, duration: 0.4, ease: "power2.in", ...opts }, at);
}

/** One ripple, as a press lands. The ripple element starts hidden in CSS. */
export function ripple(tl, target, at) {
  return tl
    .to(target, { autoAlpha: 0.9, duration: 0.05 }, at)
    .to(target, { scale: 2.6, autoAlpha: 0, duration: 0.7, ease: "power2.out" }, at + 0.05)
    .set(target, { scale: 1 }, at + 0.8);
}

/** The mouse pointer travels to a point (percent strings) and clicks. */
export function clickAt(tl, pointer, to, at, travel = 0.9) {
  tl.to(pointer, { ...to, duration: travel, ease: "power2.inOut" }, at);
  const press = at + travel + 0.1;
  tl.to(pointer.querySelector(".cursor"), { scale: 0.86, duration: 0.09, yoyo: true, repeat: 1 }, press);
  ripple(tl, pointer.querySelector(".click"), press);
  return press;
}

/** A number counts up to its value. `format` turns the running value into text. */
export function countUp(tl, el, to, format, at, duration = 1.5) {
  const state = { v: 0 };
  return tl.to(
    state,
    {
      v: to,
      duration,
      ease: "power2.out",
      onUpdate: () => {
        el.textContent = format(state.v);
      },
    },
    at,
  );
}

export const thousands = (n) => Math.round(n).toLocaleString("en-US");

export { gsap };
