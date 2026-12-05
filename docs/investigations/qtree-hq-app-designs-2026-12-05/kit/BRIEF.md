# QTree HQ: app-style design versions (5 Dec 2026)

QTree HQ is the head office phone app of Sanad RSA, a roadside-assistance and car-service
business: the owner and Super Admins watch every country (Qatar is open; UAE and Egypt
are being prepared). It is a Flutter app on Android first, and it works.

The owner's words: **"it looks like a website on an app. Make it look like an app,
design-wise."** Look at `now/*.png`: every block is a white box with a grey border on a
grey page, filters are outlined pills, small grey help text everywhere, CAPS section
labels: the look of a web dashboard squeezed onto a phone.

We are drawing four versions of seven screens, shown next to today's screen, so the
owner can pick one. Nothing is built from these until they choose.

## What the owner has said before (hard rules)
- **Sanad red `#981F1F`** is the brand colour (dark `#5E1212`). Status colours: good
  `#12805C`, warning `#DC6803`, bad `#B42318`, info `#1F5FAD`. Ink `#1D2433`, body
  `#344054`, dim `#5B6472`.
- **Light look only.** They rejected a dark screen ("none of this is our design").
- **Not too much red and pink.** They rejected washes of red/pink tints. Red is for the
  brand moments and the things that matter; surfaces stay white and neutral grey.
- **Not small and cramped.** They rejected a dense layout. Body text 15-17 px, labels
  never under 12 px, touch targets at least 44 px, room to breathe.
- **Same information.** Keep every number, name and action that today's screen shows,
  with the same wording for titles, labels and figures. You may shorten or drop helper
  sentences that only explain (that is part of what makes it feel like a web page), and
  you may move things: a figure can live in a carousel, a sheet, a tile or a list row.
- It must be buildable in Flutter: no effects Flutter cannot do (blur, gradients,
  shadows, clipping, blend modes are all fine).

## What makes it feel like an app (aim for these)
- No bordered boxes on a grey page. Use grouping, elevation, edge-to-edge sections,
  colour blocks, or a header the content slides under.
- Real app controls: a segmented control instead of separate pill buttons, a tab bar
  that looks native, a number keypad drawn in the app, bottom sheets with a grab
  handle, swipeable carousels (show the next card peeking in), a floating action button
  where a main action exists, list rows with leading icons and chevrons.
- A confident header: large title, or a coloured header, with round icon buttons
  (not square outlined web buttons).
- Bigger, bolder numbers; fewer words around them; icons that carry meaning.
- Every screen should look like it scrolls: content may run under the tab bar.

## The phone
`base.css` gives `.phone` (412 x 892, the owner's Galaxy A16), `.status` (36 px status
bar; `.status.light` on dark/red), `.gesture` (gesture bar; `.gesture.light`), `.ms`
icons (Material Symbols Rounded by name: `<span class="ms">notifications</span>`,
`.ms.fill` for filled), `.tnum` (tabular numbers). Fonts loaded: Inter, Manrope,
Poppins, Roboto Flex. Pictures in `assets/`: `map-doha.jpg` (a Google map of central
Doha, 900x1091; the blurry patch at about 46% across, 48% down is where an SOS marker
should sit), `marker-van-free.png` and `marker-van-busy.png` (the technician markers
the app draws now: white circle, green or blue ring, van inside; show them 34-40 px),
`van.png` (the van picture; it has wide empty margins), `sanad-rsa.png` (logo).
The app icon is a red rounded square with white "HQ" (draw it in CSS).

Each version is one file `vN.html`: a `<style>` block where every rule starts with
`.vN ` (so versions never clash), then one template per screen:
`<template data-screen="overview" data-version="vN"> ... </template>`.
Inside a template, position things against the phone (it is `position: relative`,
412 x 892, `overflow: hidden`). Start with the status bar, end with the gesture bar.
Screen ids: `pin`, `overview`, `alerts`, `map`, `money`, `more`, `country`.

Render your screens one by one: `python build.py --version vN` (or name screens after
it), then look at `out/vN-<screen>.png` with the Read tool. Fix anything clipped,
overlapping, misaligned or unreadable, then look again. Do not edit any other file.

## The seven screens: content (keep it)

Bottom tabs on the five tab screens: **Overview, Alerts (badge 2), Map, Money, More**.

### pin: Choose a PIN (shown once after sign-in; the unlock screen looks the same)
App icon "HQ". Title "Choose a PIN for this phone". Text "QTree HQ locks after 5 minutes
away. The PIN, or your fingerprint, opens it again." Six PIN places, two already typed.
"Sign out" link. Today it uses the phone's keyboard; an app draws its own keypad
(1-9, 0, delete; a fingerprint key is welcome). No tab bar.

### overview (tab 1)
- "Good evening, Tarek", title "Overview", search and notifications (unread dot).
- Period: Today / 7 days / **30 days** (chosen) / 90 days.
- Revenue, all countries **$61,235**, -2%, "Completed jobs in the last 30 days", a small
  bar chart of 30 days rising gently, last bar highlighted.
- Jobs **812** +8%. Completed **640** +5%. Cancelled **11%** (91 jobs). New customers
  **210** (15,890 in all).
- Needs attention **2**: "1 urgent · 1 to look at, in Qatar" (opens Alerts).
- Countries: **Qatar**, Open: revenue QAR 221,000 ($60,714), jobs 800 (+8%), to arrive
  24 min (assign 4 min). **UAE**, Not open yet. **Egypt**, Not open yet.

### alerts (tab 2)
- "Checked every minute · 12:14", title "Alerts".
- Filter by kind: All 3 / Urgent 1 / Look 1 / Info 1. Filter by country: Every country /
  Qatar / Egypt.
- Urgent: "Qatar: An SOS has waited 16 minutes" / "Nobody has taken it."
- Look at this: "Qatar: 12 jobs unpaid" / "QAR 4,200 in all."
- For information: "Egypt: No dollar rate" / "Set it on the website."
- A row "Yesterday's summary" (opens the morning summary).

### map (tab 3)
- Title "Live map", "Qatar · updated 12:14, every 15 s", country switch (QA, red dot).
- Layer switches: Vans 16, SOS 1, Jobs 8, Zones, and a "Heat map" button.
- Counts: **10** free, **6** on a job, **1** silent 5 min+, **1** no GPS.
- The map fills the screen (use `assets/map-doha.jpg`, cover). On it: a red zone outline
  around central Doha, 4-6 technician markers (mostly green "free", two blue "on a job",
  one faded "silent"), one SOS marker (red, pulsing ring) on the blurry patch, 2-3 job
  markers (amber).
- Tapping a technician opens a sheet: you may show one open, peeking: "Ali K · free ·
  live now" with Call and "Open in Qatar admin". Optional.

### money (tab 4)
- "This month so far", title "Money", share button (board pack).
- Month switch: < December 2026 > (next is disabled).
- Revenue, all countries **$60,714**, +5%, "Heading for $61,000 by the end of the month",
  bars Jul Aug Sep Oct Nov **Dec** (Dec smaller, still running, highlighted).
- Note: "Left out of the dollar total: EG. Set their dollar rate on the website."
- Profit **$22,714** after $8,000 running costs. Margin **51%** gross profit $30,714.
  Cash with technicians **$2,100** (in cash boxes $5,400). Unpaid jobs **$900**
  (finished, not paid yet; a warning colour).
- Budget: Revenue $60,714 of $70,000, 87% reached, heading for 89%. Jobs 640 of 800,
  80% reached, heading for 88%.
- Countries: Qatar $60,714, 100% of the total.

### more (tab 5)
- "Tarek S", title "More", search.
- Open tasks **1**, 1 late: "Chase Qatar's unpaid jobs".
- The business: Operations (Flow, hours, quality), Customers (Sign-ups, packages,
  leads), Countries (Open, today, checklists), Morning summary (Yesterday everywhere).
- Head office: Tasks (Shared with the website), Announcements (To country staff),
  People (Access, on and off), Activity (Sensitive actions).
- Systems: Health (Mail, pushes, payments), Wall remote (Point the wall screen),
  Settings (PIN, alerts, sign out).

### country: Qatar today (opened from Overview; back arrow, no tab bar or with it)
- "Today · updated 12:14", title "Qatar" (red dot = open).
- Money taken today **QAR 7,020**, -28%, "Yesterday QAR 9,800".
- Jobs made today **800** (9 under way now). Completed today **20** (yesterday 31).
  SOS waiting **1** (oldest since 12:10; this one is urgent, show it so).
  Technicians online **16** (10 free · 6 on a job).
- Today's timings: Time to assign **4 min** (job made to technician assigned); Time to
  arrive **24 min** (assigned to arrived). 760 assigned · 700 arrived · rating 4.7.
- Alerts in Qatar: the SOS (urgent), 12 jobs unpaid (look), No dollar rate (info).
- Actions: Live map, Heat map, Open Qatar admin.

## The four versions (each its own whole look; all light, all Sanad red)
1. **Clean lists** (`v1`, Inter). Apple-like calm: large bold title, grouped inset lists
   (white rounded groups on light grey, hairline separators inside, no borders around),
   a grey segmented control with a white sliding thumb, frosted floating tab bar, the
   revenue as a big black number with a thin red line chart, red only as the accent.
2. **Red header** (`v2`, Poppins, the technician app's font). Banking-app style: a tall
   Sanad red header (greeting, round icon buttons, the big number in white, period
   switch in a translucent white track), the content as a white sheet with large rounded
   top corners sliding up over the header; tiles with round tinted icons; countries as a
   horizontal carousel of cards; a bottom bar with a raised round Map button in the middle.
3. **Widgets** (`v3`, Manrope). Like phone home-screen widgets / a health app summary:
   a grid of large rounded tiles of mixed sizes (wide and square), each with a coloured
   icon, a big number, and a small chart, ring gauge or progress; countries as round
   "story" avatars with status rings across the top; a floating white pill tab bar
   with a shadow. Colourful but calm: each metric has its own soft colour; red stays
   the brand.
4. **Android native** (`v4`, Roboto Flex). Material 3 done properly: large top app bar,
   surfaces in warm neutral greys (not pink), filled tonal cards without borders,
   Material 3 filter chips (selected = tonal fill with a check), the navigation bar with
   a pill behind the chosen icon, list items with icons in tonal circles, an extended
   floating action button where a main action exists (e.g. "New task" on More,
   "Ask for help"/"Call" style actions elsewhere), and a bottom sheet with a grab handle
   on the map.
