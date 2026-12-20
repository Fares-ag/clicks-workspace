// Line icons, drawn at 24 x 24, in the colour of the text around them.
import React from "react";

const base = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
const I = ({ size = 24, children, ...rest }) => (
  <svg {...base} width={size} height={size} {...rest}>
    {children}
  </svg>
);

export const Logo = ({ size = 36 }) => (
  <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
    <rect width="34" height="34" rx="9" fill="#D0102A" />
    <path d="M17 7l8.7 5v10L17 27l-8.7-5V12z" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round" />
    <circle cx="17" cy="17" r="3.6" fill="none" stroke="#fff" strokeWidth="2.4" />
  </svg>
);

export const Search = (p) => (
  <I {...p} strokeWidth={2.2}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </I>
);
export const Car = (p) => (
  <I {...p}>
    <path d="M4 16l1.6-5.2A2 2 0 0 1 7.5 9.4h9a2 2 0 0 1 1.9 1.4L20 16" />
    <path d="M3 16h18v3H3z" />
    <path d="M7 19v1.5M17 19v1.5" />
  </I>
);
export const User = (p) => (
  <I {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1-4.5 4.2-7 8-7s7 2.5 8 7" />
  </I>
);
export const Bag = (p) => (
  <I {...p}>
    <path d="M5 8h14l-1.2 12H6.2z" />
    <path d="M9 8V6a3 3 0 0 1 6 0v2" />
  </I>
);
export const Check = (p) => (
  <I {...p} strokeWidth={3}>
    <path d="M5 12l4.5 4.5L19 7" />
  </I>
);
export const Truck = (p) => (
  <I {...p}>
    <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z" />
    <circle cx="7" cy="18" r="1.8" />
    <circle cx="17" cy="18" r="1.8" />
  </I>
);
export const Wrench = (p) => (
  <I {...p}>
    <path d="M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2-2z" />
  </I>
);
export const Shield = (p) => (
  <I {...p}>
    <path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z" />
  </I>
);
export const Pin = (p) => (
  <I {...p}>
    <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </I>
);
export const Clock = (p) => (
  <I {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </I>
);
export const Phone = (p) => (
  <I {...p}>
    <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />
  </I>
);
export const Cash = (p) => (
  <I {...p}>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <circle cx="12" cy="12" r="2.6" />
    <path d="M6 9.5v5M18 9.5v5" />
  </I>
);
export const Close = (p) => (
  <I {...p} strokeWidth={2.2}>
    <path d="M6 6l12 12M18 6L6 18" />
  </I>
);
export const Filter = (p) => (
  <I {...p}>
    <path d="M4 6h16M7 12h10M10 18h4" />
  </I>
);
export const Chevron = ({ dir = "end", ...p }) => (
  <I {...p} strokeWidth={2.2} className={`sp-chev sp-chev--${dir}`}>
    <path d="M9 6l6 6-6 6" />
  </I>
);
export const Warn = (p) => (
  <I {...p}>
    <path d="M12 4l9 16H3z" />
    <path d="M12 10v4M12 17v.5" />
  </I>
);
export const Tag = (p) => (
  <I {...p}>
    <path d="M3 12V4h8l10 10-8 8z" />
    <circle cx="7.5" cy="8.5" r="1.5" />
  </I>
);
