// The pieces every scene is built from. Phones and admin windows only ever
// show real screenshots from pitch/assets; nothing here redraws the apps.
import React from "react";
import { asset } from "./assets.js";

export const LOGO = "brand/sanad_rsa_logo_header.png";

/** A real phone screenshot in a plain dark case. Children sit over the screen. */
export function Phone({ file, x, y, w, className = "", children }) {
  // Photos of the phone carry the Android status bar, which is cut off;
  // the technician app renders (.png) have none.
  const cut = file.endsWith(".jpg") ? " cut" : "";
  return (
    <div className={`phone${cut} ${className}`} style={{ left: x, top: y, "--w": w + "px" }}>
      <div className="scr">
        <img src={asset("screens/" + file)} alt="" draggable="false" />
        {children}
      </div>
    </div>
  );
}

/** The admin captures are 1440 x 900 (stored at twice that). */
export const FULL = { x: 0, y: 0, w: 1440, h: 900 };

/** A browser window. `crop` sets its shape; each <Shot> inside fills it. */
export function Win({ addr, x, y, w, crop = FULL, className = "", children }) {
  return (
    <div className={`win ${className}`} style={{ left: x, top: y, "--w": w + "px" }}>
      <div className="bar">
        <i />
        <i />
        <i />
        <span>{addr}</span>
      </div>
      <div className="shot" style={{ aspectRatio: `${crop.w} / ${crop.h}` }}>
        {children}
      </div>
    </div>
  );
}

/**
 * One admin capture inside a window, showing only `crop`: the part being
 * talked about. Several shots can be stacked and cross-faded.
 */
export function Shot({ file, crop = FULL, whole = false, className = "", children }) {
  // `whole`: the picture file is already cut to the part being shown.
  const img = whole
    ? { width: "100%", left: 0, top: 0 }
    : {
        width: `${(1440 / crop.w) * 100}%`,
        left: `${(-crop.x / crop.w) * 100}%`,
        top: `${(-crop.y / crop.h) * 100}%`,
      };
  return (
    <div className={`layer ${className}`}>
      <img src={asset("dispatch/" + file)} style={img} alt="" draggable="false" />
      {children}
    </div>
  );
}

/** Where a control from boxes.json sits inside a cropped shot, in percent. */
export function boxStyle(b, c = FULL, pad = 4) {
  return {
    left: `${((b.x - pad - c.x) / c.w) * 100}%`,
    top: `${((b.y - pad - c.y) / c.h) * 100}%`,
    width: `${((b.width + pad * 2) / c.w) * 100}%`,
    height: `${((b.height + pad * 2) / c.h) * 100}%`,
  };
}

/** A point on a control (where the pointer lands), in percent of the shot. */
export function boxPoint(b, c = FULL, fx = 0.62, fy = 0.55) {
  return {
    left: `${((b.x + b.width * fx - c.x) / c.w) * 100}%`,
    top: `${((b.y + b.height * fy - c.y) / c.h) * 100}%`,
  };
}

/** Highlight around the control being pressed. */
export function Ring({ className = "", style }) {
  return <div className={`ring ${className}`} style={style} />;
}

/** A finger on a phone screen: the dot, and the ripple when it presses. */
export function Tap({ name, left, top }) {
  const at = { left: left + "%", top: top + "%" };
  return (
    <>
      <div className={`ripple ${name}-ripple`} style={at} />
      <div className={`tap ${name}`} style={at} />
    </>
  );
}

/** The dispatcher's mouse pointer, with its click ripple. */
export function Cursor({ name, left, top }) {
  return (
    <div className={`pointer ${name}`} style={{ left, top }}>
      <div className="ripple click" />
      <svg className="cursor" viewBox="0 0 34 46" aria-hidden="true">
        <path
          d="M3 2v34l9-8 6 15 6-3-6-14h13z"
          fill="#fff"
          stroke="#101828"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/** The left-hand words of a "how it works" beat. */
export function Words({ role, cap, sub, top = 300 }) {
  return (
    <div className="col" style={{ top }}>
      {role && <div className="role w">{role}</div>}
      <div className="cap w" style={role ? undefined : { marginTop: 0 }}>
        {cap}
      </div>
      {sub && <div className="sub w">{sub}</div>}
    </div>
  );
}

/** Customer, Dispatch, Technician: the three people on one job. */
export function Rail({ now }) {
  const names = ["Customer", "Dispatch", "Technician"];
  return (
    <div className="rail">
      {names.map((n, i) => (
        <React.Fragment key={n}>
          {i > 0 && <em />}
          <span className={i === now ? "on" : i < now ? "was" : ""}>{n}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

export function Tag({ x, y, w, children }) {
  return (
    <div className="tag" style={{ left: x, top: y, width: w }}>
      {children}
    </div>
  );
}
