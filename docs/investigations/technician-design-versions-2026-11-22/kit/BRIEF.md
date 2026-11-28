# Sanad Technician: design drawings, five versions of every screen

The owner of a vehicle-service business in Qatar ("Sanad RSA", logo "Sanad RSA by Clicks") wants to see how
their technician app would look in the finish their customer app already has, before anything is built. They
asked for five versions of every screen. These are drawings in HTML and CSS, rendered to images.

Taste, learned the hard way: the owner likes the app's CURRENT layout, order and wording. Earlier mock-ups that
moved things around or invented content were rejected. So each screen below keeps what the real screen holds,
in the same order, with the same words. The five versions differ in finish (type, colour blocking, shapes,
size), not in what the screen says or does.

## How the kit works

Folder: this folder. Read `base.css`, `skins.css` and `screens-10-core.html` before writing anything.

- A screen is one `<template data-screen="id" data-title="Plain title">` holding one `<div class="screen">`.
- `build.py` drops each template into five phones (390 x 844), one per version: classes `v1` .. `v5`.
- You write each screen ONCE, from the component classes in `base.css`. The version classes in `skins.css`
  restyle those components, which is what makes the five versions.
- Where one version needs a different arrangement, wrap that part in `.only-v3` (shows in v3 only; add
  `flexy` if it must be a flex box) or `.not-v2` (hidden in v2). Use this sparingly: for the heading area of a
  screen, mostly. Look at Home in `screens-10-core.html` for the pattern.
- Icons: `<svg class="i"><use href="#i-name"/></svg>`. Names are in `icons.html`. Do not use emoji. If an icon
  you need is missing, pick the nearest one; do not edit `icons.html`.
- Photos: `<div class="photo"></div>` (the technician portrait used on Home), `.photo.auth` (sign-in backdrop,
  already different per version), `.photo.road`. The map is `<div class="map"></div>`.

The five versions:

1. Customer match: the customer app's finish as it is. White and light grey, thin borders, red accents, Helvetica.
2. Photo-led: closest to today's technician app. Poppins, photo Home and sign-in, dark red bottom bar.
3. Red header: deep red gradient headers and status blocks, white cards on a warm ground.
4. Night: dark surfaces for night shifts, brighter red. Poppins.
5. Large and clear: bigger type and controls, strong contrast, least decoration.

## Rules

- Do NOT edit `base.css`, `skins.css`, `icons.html`, `build.py` or any other group's screens file. If a
  component is missing, put your own rule in a `<style>` block at the top of YOUR screens file, with a class
  name prefixed by your group (for example `.auth-steps`). You may add per-version rules there
  (`.v3 .auth-steps { ... }`). Use the CSS variables (`var(--red)`, `var(--card)`, `var(--line)`, `var(--ink)`,
  `var(--muted)`, `var(--r-card)` ...) so every version, Night included, stays readable. No hard-coded colours
  except white text on red or on a photo.
- Inline `style` only for spacing and layout (padding, gap, flex, margins, sizes), never for colours or fonts.
- Everything must fit inside 390 x 844 with nothing cut off, in ALL five versions. Version 5 is about 15%
  larger, so it overflows first: check it. If a screen is long, show its top part and stop cleanly; never let
  text run under the bottom bar or off the edge.
- Words: use exactly the wording given for each screen. English only. Sample people: customer "Ahmed Mohamed",
  technician "Khalid Hassan". Phone numbers as "+974 5000 0001". Money as "QAR 320" (two decimals only on
  receipts and the payment amount: "320.00 QAR"). Never write "cash only". The app is "Sanad Technician".
- No status bar clock or battery drawings: start each screen with `<div class="safe"></div>` (or put the top
  bar 44 px down on a map, as `.maptop` already does).
- Bottom bar: screens that have it use the `<nav class="nav">` block from Home, with `on` moved to the right tab.

## Checking your work (required)

From this folder:

    python build.py --group <yourgroup> --render            # all your screens
    python build.py --group <yourgroup> --render id1 id2    # only those

`<yourgroup>` is the word in your file name (`screens-20-auth.html` -> `auth`). Each render writes
`out/<id>.png` and `out/<id>-half.png`. LOOK at every half-size image with your image-reading tool and fix what
is wrong: text cut off or overlapping, a version unreadable (Night especially), empty gaps, uneven spacing,
something that looks unfinished. Re-render until all five versions of every screen look finished. Do not
report a screen you have not looked at.

Do not touch anything outside this folder. Do not run other programs, builds or network calls. Chrome is
started by `build.py` only.

## Report back

For each screen: its id, and one line on anything that is still not right or that you could not fit. Then the
classes you added in your `<style>` block. Plain text, short.
