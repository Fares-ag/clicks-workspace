# Sanad RSA explainer: voice script

Runs 1 minute 58 seconds on its own. The words below are what the presenter
says over it (or what a recorded voice would say); every line is also carried
by what is on screen, so the film works with the sound off.

## Script

**0:00 What goes wrong?**
It is four forty in Doha, and Ahmed has a flat tyre. The old way, that is the
rest of his day: find a tow, get to a garage, lose hours, and guess the price.

**0:09 What is Sanad?**
For Ahmed, it is now one button. This is Sanad RSA: on-demand roadside help
that comes to you, dispatched live on its own platform.

**0:21 How does it work?**
Ahmed taps SOS and confirms the pin. It lands on dispatch, and a person claims
it. The live map shows who is free, and the dispatcher assigns the nearest
technician. The technician's phone lights up, and they accept. Everyone
follows the same job until it is paid.

**0:54 Why does Sanad win?**
Sanad handles the whole repair: pickup, fix and delivery. It is hard to
leave, and harder to copy. Customers come back, because the rescue is only the first job. Technicians
stay, because they earn on every job. Garages and fleets stay, because they
earn a share of every job they send. Under all three sits the
data: thirteen thousand jobs that show where the next breakdown will be.
Sanad earns four ways: on every job, on the parts it fits, on care plans, and
on the jobs its partners send. Qatar alone is a four-hundred-million-dollar
market.

**1:24 Is it real?**
Launched in July 2025. Over two point one million dollars in revenue, a
hundred and twenty thousand a month, five thousand customers, and profitable
within three months.

**1:43 Where next?**
Doha is live. Egypt opens in November, the UAE in December. Sanad Academy
opens in Jordan soon, and North Riyadh is planned. The seed round opens in
February.

(257 words.)

## Presenting

In this folder: `npm install` once, then `npm run dev`, and open the address it
prints. Press F for full screen. The film plays by itself and stops on the map
with the February line.

| Key | What it does |
|---|---|
| Space or Right | Next moment |
| Left | Previous moment (or replay this one, if it is already under way) |
| P | Pause or resume |
| 0 | Restart |
| F | Full screen |

If the computer is set to reduce motion, nothing animates: each moment appears
already settled and the film steps through them at the same pace.

## Changing the length

Each moment in `src/beats.jsx` has two numbers: `dur`, the length its motion
was written at, and `play`, the time it gets on screen. Raising a `play` value
gives that moment more time; the motion slows to match. The film is the sum of
the `play` values, and should stay under 120.

## What is on screen, and where it comes from

- **Ahmed:** the person the film opens on is made up, to tell the story. He
  is the same customer the app screens show ("Ahmed Mohamed", a Toyota Land
  Cruiser, a flat tyre), so the story and the screens agree. The clock times
  in his evening are illustrative.
- **The name:** the business and its platform are both called Sanad RSA. The
  word "Clicks" does not appear in the film's own words.
- **Phones:** photographs and renders of the current Sanad RSA apps, copied
  into `assets/screens/`. Nothing is redrawn. Every screen that shows a map is
  a real phone photo with the live map; the renders are used only where there
  is no map (the technician's "new job" banner and incoming-job sheet).
- **Dispatch screens:** the live admin site, captured with sample data in
  `assets/dispatch/`. The customer is "Ahmed Mohamed", the technician "Khalid
  Hassan"; neither is a real person's record.
- **Heatmap:** the real one, captured from the live admin site on 24 November
  2026 (13,830 jobs since 6 July 2025). Only the legend and the map are kept.
  `scripts/capture-heat-map.mjs` takes it again; it signs in to production and
  only reads, so run it only with the owner's say-so.
- **Numbers:** launch July 2025, $2.1M+ revenue to date, $120,000 average
  revenue a month, 5,000+ customers, 70 to 80 leads a day, as given by the
  owner in November 2026. "Profitable in three months" comes from the pitch
  deck.
- **"Why does Sanad win?":** three sides of the business (customers,
  technicians, partners) with why each chooses Sanad and why each stays, on
  top of the job data. The lines are drafted from the pitch deck and from what
  the apps and portals do; they are the owner's to confirm. The market sizes
  and growth channels are from the deck (`Sanad Long USD.pdf`, pages 5 and 6).
  No competitor is named.
- **Revenue model:** four streams (jobs, parts, care plans, partners),
  drafted from the job types, payment methods and plans in the system and
  from the deck. No shares or amounts are shown, because none were given.
- **Contact line:** info@sanad-rsa.com, sanad-rsa.com, +974 3162 2541.
- **Where to change any of it:** every word and figure lives in
  `src/beats.jsx` (the contact line and the map in `src/MapScene.jsx`).
- **Not on the film, on purpose:** the terms of the round, the valuation and
  the team.

## Before showing it to anyone

- **The customer phone photos still say "By Clicks"** in small letters under
  the logo at the top of the app. They are real screenshots, so the words can
  only go by retaking them once the app carries the new logo.
- **Prices differ between two moments.** The technician's "new job" screens
  are renders showing QAR 320; the on-the-road and payment screens are real
  phone photos from a test job that shows QAR 180, then QAR 235 after the
  technician adjusted it. One fresh test job photographed on both phones from
  start to finish would make every screen agree.
- **"Defensible from every side": confirm three things.** The reasons each
  side stays come from how the system is built (technicians have earnings per
  job, business accounts have a percentage cut per job, customers can hold
  plans). The owner to confirm that technicians are paid per job in practice,
  that partners are paid their cut today, and that care plans are on sale. A
  measured figure for technicians and for partners would strengthen it further.
