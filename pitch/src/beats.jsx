// The film, beat by beat. Each beat says what is on screen and how it moves.
// `dur` is the length its motion was written at; `play` is the time it gets on
// screen. When `play` is shorter the whole beat simply runs faster, so the film
// can be tightened or relaxed here without touching any animation. Scene 6 (the map) lives in MapScene.jsx.
//
// Screens: only the current Sanad RSA apps, photographed (pitch/assets).
// Numbers: only the ones the owner confirmed. Change them here, nowhere else.
import React from "react";
import { asset } from "./assets.js";
import B from "./boxes.json";
import { Phone, Win, Shot, Ring, Tap, Cursor, Words, Rail, Tag, boxStyle, boxPoint, LOGO } from "./parts.jsx";
import { rise, pop, show, hide, ripple, clickAt, countUp, thousands } from "./motion.js";
import { mapBeat } from "./MapScene.jsx";

const Check = () => (
  <svg className="ic ok" viewBox="0 0 24 24" aria-label="yes">
    <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ring = (l, t, w, h) => ({ left: l + "%", top: t + "%", width: w + "%", height: h + "%" });

// Ahmed's evening the old way: when, what he has to do, what it costs him.
// The four steps are the four problems named in Sanad's deck.
const OLD_WAYS = [
  ["4:45 PM", "Find a tow", "An hour before a truck even arrives."],
  ["6:10 PM", "Get to a garage", "Queue, then explain it all again."],
  ["7:30 PM", "Lose hours", "Still waiting, on a small fault."],
  ["Next day", "Guess the price", "The bill is whatever it turns out to be."],
];

// Parts of the admin captures the camera pushes in on.
const SOS_TOP = { x: 0, y: 0, w: 1440, h: 400 };
const MAP_AREA = { x: 292, y: 96, w: 1148, h: 804 };
const MAP_ONLY = { x: 292, y: 191, w: 1148, h: 709 };
const JOB_LIST = { x: 300, y: 134, w: 1140, h: 766 };
const JOB_ASSIGN = { x: 300, y: 104, w: 1140, h: 766 };
// The heat map pictures are stored already cut to this part of the page
// (legend and map), so only its shape is used here.
const HEAT = { x: 306, y: 250, w: 808, h: 636 };

// "Why does Sanad win?": who chooses Sanad, why they stay, and one fact each.
// Drafted from the deck and from what the apps and portals do; the owner to
// confirm or sharpen each line.
const SIDES = [
  // "Why they stay" is what each side would lose by leaving: the whole-car
  // relationship, the income, the share of every job.
  [
    "Customers",
    "One tap brings help to the car, with the technician and the price in view.",
    "The rescue is the first job, not the last: servicing, battery, tyres and care plans keep the whole car with Sanad.",
    "13,830 jobs from 5,000+ customers",
  ],
  [
    "Technicians",
    "Trained by Sanad Academy, then handed a full day of jobs on their phone.",
    "They earn on every job, see it week by week, and move up as Sanad opens new markets.",
    "Paid on every completed job",
  ],
  [
    "Partners",
    "Garages, fleets and service providers hand over a breakdown and watch it handled.",
    "They earn a share of every job they send, with no fleet, technicians or call centre to run.",
    "A share of every job they send",
  ],
];

const MARKET = [
  ["$750B", "Global automotive service and aftermarket"],
  ["$48–52B", "GCC automotive service market"],
  ["$410–470M", "Qatar: roadside, fleet and mobility"],
  ["$7–10M", "Sanad's 24-month target"],
];

// How Sanad earns. Drafted from the job types, payment methods and plans in
// the system and from the deck; the owner to confirm each stream.
const REVENUE = [
  ["Pay per job", "Jobs", "Every rescue and repair is priced on the job: towing, battery, tyres, mechanical and electrical work."],
  ["Margin on parts", "Parts", "Batteries, tyres and spare parts fitted on site, including Sanad's own battery line."],
  ["Recurring", "Care plans", "Monthly and yearly plans for washes, servicing and inspections."],
  ["Business to business", "Partners", "Garages, fleets and service providers send jobs. Sanad does the work and shares the revenue."],
];

const MILESTONES = [
  ["July 2025", "Launch in Doha", "Sanad RSA goes live in Qatar.", ""],
  ["Three months in", "Profitable", "From launch to profit in one quarter.", ""],
  ["Today", "5,000+ customers", "$120,000 a month. Apps live on the App Store and Google Play.", "now"],
  ["November 2026", "Egypt", "New Cairo", "next"],
  ["December 2026", "UAE", "Abu Dhabi", "next"],
  ["February", "Seed round opens", "", "next"],
];

export const BEATS = [
  // ---- 1. What goes wrong? (a person, and the problem) ---------------------
  {
    id: "story",
    scene: 1,
    dur: 11,
    play: 9.5,
    cls: "bg-ink s2 story",
    render: () => (
      <>
        <div className="persona">
          <i>A</i>
          <div>
            <b>Ahmed</b>
            <span>Doha · Toyota Land Cruiser</span>
          </div>
        </div>
        <div className="clock">
          <b>4:40 PM</b>
          <span>his evening</span>
        </div>
        <h2>4:40 pm. Ahmed has a flat tyre.</h2>
        <div className="then">The old way, this is the rest of his day.</div>
        {OLD_WAYS.map(([when, what, cost], i) => (
          <div className="old" key={what} style={{ left: 120 + i * 426 }}>
            <b>{when}</b>
            <strong>{what}</strong>
            <span>{cost}</span>
          </div>
        ))}
      </>
    ),
    build: (tl, q) => {
      const cards = q(".old");
      const clock = q(".clock b")[0];
      // Minutes since midnight: 4:40 pm to 7:30 pm, then the next day.
      const time = { m: 16 * 60 + 40 };
      const show = () => {
        const mm = Math.round(time.m);
        clock.textContent = `${Math.floor(mm / 60) - 12}:${String(mm % 60).padStart(2, "0")} PM`;
      };
      tl.from(q(".persona"), { autoAlpha: 0, x: -24, duration: 0.7, ease: "power3.out" }, 0.3);
      rise(tl, q("h2"), 0.6, { duration: 0.9 });
      rise(tl, q(".clock"), 0.9, { y: 12 });
      rise(tl, q(".then"), 2.2, { y: 14 });
      [16 * 60 + 45, 18 * 60 + 10, 19 * 60 + 30].forEach((to, i) => {
        const at = 3.0 + i * 1.5;
        tl.to(time, { m: to, duration: 1.0, ease: "power1.inOut", onUpdate: show }, at);
        rise(tl, cards[i], at + 0.5, { y: 60, duration: 0.7 });
      });
      // Overnight: the clock gives way to "Next day".
      tl.to(clock, { autoAlpha: 0, duration: 0.25 }, 7.5);
      tl.set(clock, { textContent: "Next day" }, 7.75);
      tl.to(clock, { autoAlpha: 1, duration: 0.3 }, 7.75);
      rise(tl, cards[3], 8.0, { y: 60, duration: 0.7 });
    },
  },

  // ---- 2. What is Sanad? ---------------------------------------------------
  {
    id: "why-one",
    scene: 2,
    dur: 7,
    play: 4.5,
    cls: "bg-red-ink s2 s2b",
    render: () => (
      <>
        {OLD_WAYS.map(([, a], i) => (
          <React.Fragment key={a}>
            <div className="old" style={{ left: 310 + i * 330 }}>
              <b>0{i + 1}</b>
              <strong>
                <span className="st">
                  {a}
                  <i />
                </span>
              </strong>
            </div>
            <div
              className="fall"
              style={{
                left: 460 + i * 330,
                top: 322,
                height: i === 1 || i === 2 ? 66 : 150,
                transform: `rotate(${[-52, -22, 22, 52][i]}deg)`,
              }}
            />
          </React.Fragment>
        ))}
        <div className="soshalo" />
        <div className="sos">
          <img src={asset("screens/i01_home.jpg")} alt="" />
        </div>
        <h2>For Ahmed, it is now one button.</h2>
        <div className="sub">
          Help comes to you. No need to move the car, no garage visits, no negotiating the price.
        </div>
      </>
    ),
    build: (tl, q) => {
      tl.from(q(".old"), { y: -24, autoAlpha: 0, duration: 0.5, stagger: 0.08, ease: "power2.out" }, 0.2);
      tl.from(q(".st i"), { scaleX: 0, duration: 0.35, stagger: 0.14, ease: "power2.out" }, 1.0);
      tl.from(q(".fall"), { scaleY: 0, autoAlpha: 0, duration: 0.45, stagger: 0.07, transformOrigin: "top center" }, 1.8);
      tl.from(q(".sos"), { scale: 0.3, autoAlpha: 0, duration: 0.9, ease: "back.out(1.6)" }, 2.2);
      tl.to(q(".soshalo"), { autoAlpha: 0.8, duration: 0.05 }, 3.0).to(
        q(".soshalo"),
        { scale: 1.45, autoAlpha: 0, duration: 1.5, ease: "power1.out", repeat: 1 },
        3.05,
      );
      rise(tl, q("h2"), 3.0);
      rise(tl, q(".sub"), 3.4);
    },
  },
  {
    id: "what",
    scene: 2,
    dur: 12,
    play: 7,
    cls: "bg-deep s1",
    render: () => (
      <>
        <img className="logo" src={asset(LOGO)} alt="Sanad RSA" />
        <h1>
          <span className="ln">
            <span>On-demand help</span>
          </span>
          <span className="ln">
            <span>that comes to you.</span>
          </span>
        </h1>
        <p className="uvp">
          <b>Sanad RSA</b> is on-demand roadside help that comes to you, dispatched live on its
          own platform.
        </p>
        <Phone file="i01_home.jpg" x={1240} y={96} w={396} className="ph">
          <div className="sospulse" />
        </Phone>
      </>
    ),
    build: (tl, q) => {
      tl.from(q(".logo"), { autoAlpha: 0, y: 18, duration: 0.9, ease: "power2.out" }, 0.3);
      tl.from(q(".ln > span"), { yPercent: 110, duration: 0.9, ease: "power3.out", stagger: 0.14 }, 0.9);
      tl.from(q(".ph"), { y: 150, autoAlpha: 0, rotation: 3, duration: 1.2, ease: "power3.out" }, 1.2);
      rise(tl, q(".uvp"), 2.6, { y: 20 });
      tl.to(q(".sospulse"), { autoAlpha: 0.9, duration: 0.05 }, 3.4).to(
        q(".sospulse"),
        { scale: 1.5, autoAlpha: 0, duration: 1.6, ease: "power1.out", repeat: 4 },
        3.45,
      );
      tl.to(q(".ph"), { y: -12, duration: 8, ease: "sine.inOut" }, 3.2);
    },
  },

  // ---- 3. How does it work? ------------------------------------------------
  {
    id: "how-send",
    scene: 3,
    dur: 7,
    play: 5,
    cls: "bg-deep",
    render: () => (
      <>
        <Words
          role="Customer"
          cap="Ahmed taps SOS and confirms the pin."
          sub="The car stays where it is. The request carries the exact location and the vehicle."
        />
        <Phone file="i01_home.jpg" x={640} y={150} w={340} className="ph1">
          <Tap name="t1" left={66} top={77} />
        </Phone>
        <div className="arrow" style={{ left: 1036, top: 540, width: 84 }} />
        <Phone file="f06_sos2.jpg" x={1176} y={110} w={392} className="ph2">
          <Ring className="r2" style={ring(4.1, 91.6, 91.8, 5.8)} />
          <Tap name="t2" left={80} top={94.5} />
        </Phone>
        <Rail now={0} />
      </>
    ),
    build: (tl, q) => {
      rise(tl, q(".col .w"), 0.3);
      tl.from(q(".rail"), { autoAlpha: 0, duration: 0.6 }, 0.5);
      rise(tl, q(".ph1"), 0.6, { y: 90, duration: 0.9 });
      pop(tl, q(".t1"), 1.7);
      ripple(tl, q(".t1-ripple"), 2.3);
      tl.from(q(".arrow"), { scaleX: 0, autoAlpha: 0, transformOrigin: "left center", duration: 0.4 }, 2.7);
      tl.to(q(".ph1"), { opacity: 0.75, duration: 0.5 }, 2.9);
      tl.from(q(".ph2"), { x: 100, autoAlpha: 0, duration: 0.9, ease: "power3.out" }, 2.9);
      pop(tl, q(".r2"), 3.9, { scale: 0.97 });
      pop(tl, q(".t2"), 4.5);
      ripple(tl, q(".t2-ripple"), 5.0);
    },
  },
  {
    id: "how-claim",
    scene: 3,
    dur: 10,
    play: 6.5,
    cls: "bg-ink",
    render: () => (
      <>
        <Words
          role="Dispatch"
          cap="It lands on dispatch. A person claims it."
          sub="The waiting clock starts the moment the SOS is sent, on both screens."
        />
        <Win addr="Sanad RSA dispatch · SOS Inbox" x={590} y={150} w={1250} crop={SOS_TOP} className="win1">
          <Shot file="sos-inbox.png" crop={SOS_TOP} className="a">
            <Ring className="soft rrow" style={boxStyle(B["sos.pendingRow"], SOS_TOP, 2)} />
            <Ring className="rtno" style={boxStyle(B["sos.takeNextOldest"], SOS_TOP)} />
          </Shot>
          <Shot file="sos-inbox-claimed.png" crop={SOS_TOP} className="b hid">
            <Ring className="rcj" style={boxStyle(B["sosClaimed.createJob"], SOS_TOP)} />
          </Shot>
          <Shot file="add-job-from-sos.png" crop={SOS_TOP} className="c hid" />
          <Cursor name="cur" left="74%" top="96%" />
        </Win>
        <Phone file="c32.jpg" x={1548} y={474} w={246} className="ph" />
        <Tag x={1330} y={740} w={190}>
          <span style={{ display: "block", textAlign: "right" }}>Customer</span>
        </Tag>
        <Rail now={1} />
      </>
    ),
    build: (tl, q) => {
      const cur = q(".cur")[0];
      rise(tl, q(".col .w"), 0.3);
      tl.from(q(".rail"), { autoAlpha: 0, duration: 0.6 }, 0.5);
      tl.from(q(".win1"), { y: 44, scale: 0.97, autoAlpha: 0, duration: 0.9, ease: "power3.out" }, 0.5);
      pop(tl, q(".rrow"), 1.4, { scale: 0.99 });
      tl.from(q(".ph"), { x: 90, autoAlpha: 0, duration: 0.8, ease: "power3.out" }, 1.8);
      rise(tl, q(".tag"), 2.2);
      hide(tl, q(".rrow"), 2.7);
      pop(tl, q(".rtno"), 3.0, { scale: 0.92 });
      const claimed = clickAt(tl, cur, boxPoint(B["sos.takeNextOldest"], SOS_TOP), 2.9, 0.9);
      // The row turns "In call": the second real capture.
      show(tl, q(".b"), claimed + 0.35);
      pop(tl, q(".rcj"), 5.1, { scale: 0.92 });
      const created = clickAt(tl, cur, boxPoint(B["sosClaimed.createJob"], SOS_TOP), 5.0, 0.9);
      // "Create job" opens the Add New Job form, filled from the SOS.
      show(tl, q(".c"), created + 0.4);
      hide(tl, cur, created + 0.5);
    },
  },
  {
    id: "how-assign",
    scene: 3,
    dur: 10,
    play: 6.5,
    cls: "bg-ink",
    render: () => (
      <>
        <Words
          role="Dispatch"
          cap="The live map shows who is free. Dispatch assigns."
          sub="A dispatcher picks the nearest free technician. Nothing is matched silently."
        />
        <Win addr="Sanad RSA dispatch · Live Map" x={580} y={108} w={800} crop={MAP_AREA} className="wm">
          <Shot file="live-map.png" crop={MAP_AREA}>
            <Ring className="soft rk" style={boxStyle(B["map.listKhalid"], MAP_AREA, 0)} />
            <div className="vanpulse" style={boxStyle(B["map.vanKhalidHassan"], MAP_AREA, -22)} />
          </Shot>
        </Win>
        <Win addr="Sanad RSA dispatch · Job Details" x={1010} y={404} w={830} crop={JOB_ASSIGN} className="wj">
          <Shot file="job-details-assign.png" crop={JOB_LIST} className="a">
            <Ring className="soft rka" style={boxStyle(B["jobAssign.khalid"], JOB_LIST, 0)} />
          </Shot>
          <Shot file="job-details.png" crop={JOB_ASSIGN} className="b hid">
            <Ring className="soft rp" style={boxStyle(B["job.picker"], JOB_ASSIGN, 1)} />
            <Ring className="ra" style={boxStyle(B["job.assignTechnician"], JOB_ASSIGN)} />
          </Shot>
          <Cursor name="cur" left="64%" top="96%" />
        </Win>
        <Rail now={1} />
      </>
    ),
    build: (tl, q) => {
      const cur = q(".cur")[0];
      rise(tl, q(".col .w"), 0.3);
      tl.from(q(".rail"), { autoAlpha: 0, duration: 0.6 }, 0.5);
      tl.from(q(".wm"), { y: 44, scale: 0.97, autoAlpha: 0, duration: 0.9, ease: "power3.out" }, 0.5);
      pop(tl, q(".rk"), 1.5, { scale: 0.99 });
      tl.to(q(".vanpulse"), { autoAlpha: 1, duration: 0.05 }, 2.0).to(
        q(".vanpulse"),
        { scale: 2.2, autoAlpha: 0, duration: 1.0, ease: "power1.out", repeat: 1 },
        2.05,
      );
      tl.from(q(".wj"), { x: 150, autoAlpha: 0, duration: 0.9, ease: "power3.out" }, 3.3);
      pop(tl, q(".rka"), 4.2, { scale: 0.99 });
      const picked = clickAt(tl, cur, boxPoint(B["jobAssign.khalid"], JOB_LIST, 0.22, 0.5), 4.1, 0.8);
      // The list closes with Khalid Hassan chosen: the second real capture.
      tl.set(q(".b"), { yPercent: 5 }, 0);
      tl.to(q(".a"), { autoAlpha: 0, yPercent: -5, duration: 0.5, ease: "power2.inOut" }, picked + 0.4);
      tl.to(q(".b"), { autoAlpha: 1, yPercent: 0, duration: 0.5, ease: "power2.inOut" }, picked + 0.4);
      pop(tl, q(".rp"), picked + 0.9, { scale: 0.99 });
      pop(tl, q(".ra"), 6.9, { scale: 0.92 });
      clickAt(tl, cur, boxPoint(B["job.assignTechnician"], JOB_ASSIGN), 6.7, 0.9);
    },
  },
  {
    id: "how-receive",
    scene: 3,
    dur: 10,
    play: 6.5,
    cls: "bg-deep",
    render: () => (
      <>
        <Words
          role="Technician"
          cap="The technician's phone lights up. They accept."
          sub="Customer, phone, pin, issue, vehicle and price, before they say yes."
        />
        <div className="glow" style={{ left: 560, top: 60 }} />
        <Phone file="home-new-job.png" x={660} y={120} w={372} className="ph1">
          <Ring className="r1" style={ring(7.8, 21.5, 84.2, 5.9)} />
          <Tap name="t1" left={76} top={24.4} />
          <div className="dark" />
        </Phone>
        <div className="arrow" style={{ left: 1088, top: 540, width: 84 }} />
        <Phone file="incoming-job.png" x={1228} y={120} w={372} className="ph2">
          <Ring className="r2" style={ring(13, 68.5, 73.5, 5.9)} />
          <Tap name="t2" left={74} top={71.5} />
        </Phone>
        <Rail now={2} />
      </>
    ),
    build: (tl, q) => {
      rise(tl, q(".col .w"), 0.3);
      tl.from(q(".rail"), { autoAlpha: 0, duration: 0.6 }, 0.5);
      rise(tl, q(".ph1"), 0.5, { y: 80, duration: 0.9 });
      // The screen wakes with the new job, and the phone buzzes.
      tl.to(q(".dark"), { autoAlpha: 0, duration: 0.25 }, 1.7);
      show(tl, q(".glow"), 1.7, { duration: 0.35 });
      tl.to(q(".ph1"), { x: 5, duration: 0.05, repeat: 9, yoyo: true, ease: "none" }, 1.75);
      pop(tl, q(".r1"), 2.5, { scale: 0.97 });
      pop(tl, q(".t1"), 3.2);
      ripple(tl, q(".t1-ripple"), 3.7);
      tl.from(q(".arrow"), { scaleX: 0, autoAlpha: 0, transformOrigin: "left center", duration: 0.4 }, 4.0);
      tl.from(q(".ph2"), { x: 100, autoAlpha: 0, duration: 0.9, ease: "power3.out" }, 4.2);
      pop(tl, q(".r2"), 5.7, { scale: 0.97 });
      pop(tl, q(".t2"), 6.4);
      ripple(tl, q(".t2-ripple"), 7.0);
    },
  },
  {
    id: "how-road",
    scene: 3,
    dur: 7,
    play: 4.5,
    cls: "bg-ink",
    render: () => (
      <>
        <Words
          cap="One job on three screens, with the same clock."
          sub="The technician is on the way, dispatch watches the van, and Ahmed follows it on his own map."
          top={280}
        />
        {/* Real photos of both phones during one job, with their live maps. */}
        <Phone file="t21_enroute_map.jpg" x={600} y={210} w={286} className="it">
          <Ring className="soft r" style={ring(16.1, 1.6, 23.3, 5)} />
        </Phone>
        <Tag x={600} y={880} w={308}>
          Technician
        </Tag>
        <Win addr="Sanad RSA dispatch · Live Map" x={950} y={300} w={560} crop={MAP_ONLY} className="it">
          <Shot file="live-map-zoomed.png" crop={MAP_ONLY} />
        </Win>
        <Tag x={950} y={880} w={560}>
          Dispatch
        </Tag>
        <Phone file="m06_customer_enroute.jpg" x={1560} y={210} w={286} className="it">
          <Ring className="soft r" style={ring(77.4, 60.4, 18.5, 3.8)} />
        </Phone>
        <Tag x={1560} y={880} w={308}>
          Customer
        </Tag>
        <div className="link" />
      </>
    ),
    build: (tl, q) => {
      rise(tl, q(".col .w"), 0.3);
      rise(tl, q(".it"), 0.6, { y: 70, stagger: 0.28, duration: 0.9 });
      rise(tl, q(".tag"), 1.5, { stagger: 0.2 });
      tl.from(q(".link"), { scaleX: 0, transformOrigin: "left center", duration: 1.0, ease: "power2.inOut" }, 2.2);
      // Both phones say the same thing at the same moment: en route.
      pop(tl, q(".r"), 3.0, { scale: 0.9, stagger: 0.25 });
    },
  },
  {
    id: "how-paid",
    scene: 3,
    dur: 5,
    play: 3.5,
    cls: "bg-deep",
    render: () => (
      <>
        <Words
          cap="Paid, signed off and recorded."
          sub="The price is on the screen before anyone pays. Cash, card, wallet or Fawran."
          top={330}
        />
        <Phone file="t27_collect_map.jpg" x={700} y={96} w={356} className="it" />
        <Tag x={700} y={906} w={378}>
          Technician
        </Tag>
        <Phone file="f08_after_dispatch_2s.jpg" x={1210} y={96} w={356} className="it">
          <Ring className="r" style={ring(6, 74.2, 87.5, 7.1)} />
        </Phone>
        <Tag x={1210} y={906} w={378}>
          Customer
        </Tag>
      </>
    ),
    build: (tl, q) => {
      rise(tl, q(".col .w"), 0.2);
      rise(tl, q(".it"), 0.4, { y: 70, stagger: 0.25, duration: 0.9 });
      rise(tl, q(".tag"), 1.0, { stagger: 0.2 });
      pop(tl, q(".r"), 1.7, { scale: 0.97 });
    },
  },

  // ---- 4. Why does Sanad win? ----------------------------------------------
  // The business case, in the words and figures of Sanad's own deck.
  {
    id: "win-usp",
    scene: 4,
    dur: 8,
    play: 6,
    cls: "bg-deep usp",
    render: () => (
      <>
        <div className="eyebrow">What sets Sanad apart</div>
        <h2>Sanad handles the whole repair: pickup, fix and delivery.</h2>
        <div className="nos">
          {/* What the customer gets, said positively, in the words of the deck's solution page. */}
          {["Help comes to you", "Your time stays yours", "Transparent at every step"].map((t) => (
            <div className="no" key={t}>
              <Check />
              {t}
            </div>
          ))}
        </div>
      </>
    ),
    build: (tl, q) => {
      rise(tl, q(".eyebrow"), 0.3, { y: 12 });
      rise(tl, q("h2"), 0.5, { duration: 0.9 });
      pop(tl, q(".no"), 2.3, { stagger: 0.4, scale: 0.85 });
    },
  },
  {
    id: "win-sides",
    scene: 4,
    dur: 12,
    play: 10.5,
    cls: "bg-ink sides",
    render: () => (
      <>
        <h2>Hard to leave. Harder to copy.</h2>
        {SIDES.map(([who, choose, stay, proof], i) => (
          <div className="side" key={who} style={{ left: 120 + i * 570 }}>
            <b>{who}</b>
            <em>Why they choose Sanad</em>
            <p>{choose}</p>
            <em>Why they stay</em>
            <p>{stay}</p>
            <span>
              <Check />
              {proof}
            </span>
          </div>
        ))}
        <div className="base">
          <b>The data under all three</b>
          <p>
            Every job adds a place, a time, a fault and a price to the live heatmap. It shows where
            the next breakdown will be, and nobody else has it.
          </p>
        </div>
      </>
    ),
    build: (tl, q) => {
      rise(tl, q("h2"), 0.3);
      q(".side").forEach((side, i) => {
        const at = 1.0 + i * 1.5;
        rise(tl, side, at, { y: 60, duration: 0.8 });
        rise(tl, side.querySelectorAll("em, p"), at + 0.35, { y: 12, stagger: 0.12, duration: 0.5 });
        pop(tl, side.querySelector("span"), at + 1.0, { scale: 0.9 });
      });
      tl.from(q(".base"), { scaleX: 0, transformOrigin: "left center", duration: 0.9, ease: "power3.out" }, 6.0);
      tl.from(q(".base > *"), { autoAlpha: 0, y: 10, duration: 0.5, stagger: 0.15 }, 6.6);
    },
  },
  {
    id: "win-revenue",
    scene: 4,
    dur: 9,
    play: 7.5,
    cls: "bg-red-ink rev",
    render: () => (
      <>
        <h2>Four ways Sanad earns.</h2>
        {REVENUE.map(([kind, title, line], i) => (
          <div className="stream" key={title} style={{ left: 120 + i * 428 }}>
            <b>0{i + 1}</b>
            <strong>{title}</strong>
            <span>{line}</span>
            <em>{kind}</em>
          </div>
        ))}
        <div className="paid">
          <b>Paid on the spot</b>
          <span>Cash, card, wallet or payment link, recorded against every job.</span>
        </div>
      </>
    ),
    build: (tl, q) => {
      rise(tl, q("h2"), 0.3);
      rise(tl, q(".stream"), 1.0, { y: 70, stagger: 0.5, duration: 0.8 });
      pop(tl, q(".stream em"), 1.6, { stagger: 0.5, scale: 0.85 });
      rise(tl, q(".paid"), 4.4, { y: 20 });
    },
  },
  {
    id: "win-market",
    scene: 4,
    dur: 9,
    play: 5.5,
    cls: "bg-ink mkt",
    render: () => (
      <>
        <h2>A large market, and a clear first slice.</h2>
        <div className="bars">
          {MARKET.map(([size, what], i) => (
            <div className={`mbar b${i}`} key={size}>
              <strong>{size}</strong>
              <span>{what}</span>
            </div>
          ))}
        </div>
      </>
    ),
    build: (tl, q) => {
      rise(tl, q("h2"), 0.3);
      tl.from(q(".mbar"), { scaleX: 0, transformOrigin: "left center", duration: 0.8, ease: "power3.out", stagger: 0.45 }, 0.9);
      tl.from(q(".mbar > *"), { autoAlpha: 0, duration: 0.4, stagger: 0.225 }, 1.4);
    },
  },

  // ---- 5. Is it real? ------------------------------------------------------
  {
    id: "real-numbers",
    scene: 5,
    dur: 10,
    play: 7,
    cls: "bg-deep s5",
    render: () => (
      <>
        <div className="live">LIVE IN QATAR</div>
        <h2>Launched July 2025.</h2>
        <div className="num" style={{ left: 120, top: 400 }}>
          <strong className="n1">$2.1M+</strong>
          <span>revenue to date</span>
        </div>
        <div className="num" style={{ left: 1000, top: 400 }}>
          <strong className="n2">$120,000</strong>
          <span>average revenue a month</span>
        </div>
        <div className="num" style={{ left: 120, top: 700 }}>
          <strong className="n3">5,000+</strong>
          <span>customers</span>
        </div>
        <div className="num" style={{ left: 1000, top: 700 }}>
          <strong className="n4">70–80</strong>
          <span>leads a day</span>
        </div>
      </>
    ),
    build: (tl, q) => {
      rise(tl, q(".live"), 0.3, { y: 12 });
      rise(tl, q("h2"), 0.45);
      rise(tl, q(".num"), 1.1, { stagger: 0.4, y: 40 });
      countUp(tl, q(".n1")[0], 2.1, (v) => "$" + v.toFixed(1) + "M+", 1.1);
      countUp(tl, q(".n2")[0], 120000, (v) => "$" + thousands(v), 1.5);
      countUp(tl, q(".n3")[0], 5000, (v) => thousands(v) + "+", 1.9);
      countUp(tl, q(".n4")[0], 1, (v) => Math.round(70 * v) + "–" + Math.round(80 * v), 2.3);
    },
  },
  {
    id: "real-heatmap",
    scene: 5,
    dur: 10,
    play: 6,
    cls: "bg-ink",
    render: () => (
      <>
        <div className="col" style={{ top: 250 }}>
          <div className="big w">13,000+</div>
          <div className="cap w" style={{ marginTop: 14 }}>
            roadside incidents on a live heatmap.
          </div>
          <div className="sub w">
            It shows where breakdowns cluster across Qatar, so vans are placed before the call comes.
          </div>
        </div>
        <Win addr="Sanad RSA · Heat Map" x={770} y={100} w={1040} crop={HEAT} className="wh">
          <Shot file="heat-map.png" whole className="a" />
          <Shot file="heat-map-zoomed.png" whole className="b hid" />
        </Win>
      </>
    ),
    build: (tl, q) => {
      rise(tl, q(".col .w"), 0.3, { stagger: 0.18 });
      countUp(tl, q(".big")[0], 13000, (v) => thousands(v) + "+", 0.3, 1.8);
      tl.from(q(".wh"), { y: 50, scale: 0.97, autoAlpha: 0, duration: 1.0, ease: "power3.out" }, 0.7);
      // A slow push in, then the closer view of central Doha.
      tl.to(q(".a img"), { scale: 1.08, duration: 4.6, ease: "none", transformOrigin: "62% 52%" }, 1.2);
      show(tl, q(".b"), 5.0, { duration: 0.9 });
      tl.to(q(".b img"), { scale: 1.06, duration: 4.8, ease: "none", transformOrigin: "50% 50%" }, 5.0);
    },
  },
  {
    id: "real-milestones",
    scene: 5,
    dur: 10,
    play: 6.5,
    cls: "bg-red-ink s5c",
    render: () => (
      <>
        <h2>Milestones</h2>
        <div className="line done" />
        <div className="line next" />
        {MILESTONES.map(([when, what, more, kind], i) => (
          <div className={`stone ${kind}`} key={when} style={{ left: 120 + i * 290 }}>
            <i />
            <em>{when}</em>
            <b>{what}</b>
            <span>{more}</span>
          </div>
        ))}
      </>
    ),
    build: (tl, q) => {
      const stones = q(".stone");
      rise(tl, q("h2"), 0.3);
      tl.from(q(".line.done"), { scaleX: 0, transformOrigin: "left center", duration: 1.8, ease: "power1.inOut" }, 0.9);
      tl.from(q(".line.next"), { scaleX: 0, transformOrigin: "left center", duration: 2.2, ease: "power1.inOut" }, 4.2);
      [0.9, 1.8, 2.7, 4.9, 5.7, 6.4].forEach((at, i) => {
        const s = stones[i];
        pop(tl, s.querySelector("i"), at);
        rise(tl, [s.querySelector("em"), s.querySelector("b"), s.querySelector("span")], at + 0.1, { y: 16, stagger: 0.08 });
      });
    },
  },

  // ---- 6. Where next? ------------------------------------------------------
  mapBeat,
];

/** The six questions, shown top right; one progress segment each. */
export const SCENE_NAMES = [
  "What goes wrong?",
  "What is Sanad?",
  "How does it work?",
  "Why does Sanad win?",
  "Is it real?",
  "Where next?",
];

