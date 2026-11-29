# Sanad RSA on the watch: the exact design

Every screen, with its picture and its measurements. The pictures in `design/screens-en/` and `design/screens-ar/` are captures of the running Wear OS app, not drawings: build to match them.

- All screens on one page: [English](design/all-screens-en.png), [Arabic](design/all-screens-ar.png)
- The drawings the owner approved: [design/approved-drawings/](design/approved-drawings/)
- Icons, fonts, app icon, map style, sound: [assets/](assets/)
- What each screen does: [SPEC.md](SPEC.md)

## 1. How to read the numbers

Every number on this page is in **units**. The screens are drawn for a round screen **192 units** across, and everything scales in proportion:

```
one unit = (the shorter side of the real screen, in points) / 192
```

- "top 73" means the element's top edge is 73 units below the top of the screen.
- Everything is centred left to right unless a row says otherwise.
- Text sizes are in units too. They scale with the screen and do **not** grow with the system text-size setting.
- The captures are 454 pixels across, so one unit is 2.365 pixels in them.

## 2. Colours

| Name | Value | Used for |
|---|---|---|
| Background | `#000000` | Every screen |
| Sanad red | `#981F1F` | The brand colour; the darkest point of the radar's centre |
| Red, bright | `#EF5A50` | The lit top-left of every red disc; the radar sweep |
| Red, middle | `#C12A27` | The body of every red disc |
| Red, deep | `#7D1616` | The shaded edge of every red disc |
| Accent | `#FF8F85` | Small icons on dark discs, radar lines, the start of the edge ring |
| Dark button | `#33221F` | Secondary buttons and quiet discs |
| On dark button | `#FFDAD5` | Words and icons on a dark button |
| Words | `#FFFFFF` | Titles |
| Words, soft | `#F3E6E3` | Labels ("Hold for help", "On the way") |
| Words, quiet | `#CFC3C0` | Second lines, the brand line |
| Clock | `#EFE6E4` | The time |
| Ring track | `#2A1F1E` | The unfilled part of the edge ring |
| List row | `#1F1A19` | A car in the car list |
| Map pin | `#E5403A` | The pin on the confirm screen |

Gradients:

| Name | Definition |
|---|---|
| **Red disc** | Radial. Centre at 32% of the radius left and 48% of the radius above the disc's centre; radius 1.5 × the disc's radius. Stops: 0 `#EF5A50`, 0.42 `#C12A27`, 1 `#7D1616`. (Status discs use 0.45 for the middle stop.) |
| **Red button** | Linear, top-left to bottom-right: `#C62F2B` to `#8A1B1B`. |
| **Edge button** | Linear, top to bottom: `#CF332E` to `#8A1B1B`. |
| **Edge ring** | Linear, top-left to bottom-right: `#FF8F85` to `#D93A34`. |
| **Screen glow** | Radial, radius 0.64 × screen width, centred left to right. Stops: 0 `#BE2824` at the glow's strength, 0.56 `#981F1F` at 0.4 × the strength, 1 transparent. Each screen gives the centre height and the strength. |

## 3. Type

Poppins for Latin text (`assets/fonts/`), the system face for Arabic. All text is centred, with a line height of 1.28 × its size.

| Role | Size | Weight | Colour |
|---|---|---|---|
| Clock | 9.5 | Medium | Clock |
| Brand line | 9.5 | Medium | Words, quiet |
| Label | 10 | Medium | Words, soft |
| Title | 12 | SemiBold | Words |
| Title, large (arrived, complete, cancelled) | 13.5 | SemiBold | Words |
| Place name | 14 | SemiBold | Words |
| "On the way" with no minutes | 17 | SemiBold | Words |
| Second line | 9.5 | Regular | Words, quiet |
| Minutes | 49 (line height 56) | Bold | Words |
| "min" | 14.5 | Medium | Words, quiet |
| "SOS" on the button | 0.32 × the button's diameter (28.8 at 90) | Bold | Words |
| Pill button | 10 | SemiBold | White on red, On dark button on dark |
| Edge button | 10.5 | SemiBold | Words |
| Map chip | 8.5 | SemiBold | Words |
| Initials | 15.5 | SemiBold | Words |
| Car name / plate | 9.8 SemiBold / 8.5 Regular | | Words / Words, quiet |
| Notice | 12.5 | SemiBold | Words |

Titles and second lines take at most two lines; everything else one line, cut with "…" if it cannot fit. Side margin for text: 22.

## 4. The parts

### 4.1 SOS button

For a button of diameter **D** (radius **R**):

| Layer, back to front | |
|---|---|
| Glow | Radial `#DC322C` at 38% to transparent, radius 1.52 R |
| Outer ring | Solid `#BE2824` at 14%, radius 1.34 R. Hidden while held. |
| Inner ring | Solid `#BE2824` at 30%, radius 1.155 R. Hidden while held. |
| Disc | Red disc gradient, radius R |
| "SOS" | Poppins Bold, 0.32 D, white, centred |

While held:

- The disc shrinks by up to 7% in the first fifth of the hold.
- A ring appears at radius 1.2 R, 0.1 R thick, round ends: a track in white at 16%, and white filling clockwise from 12 o'clock.
- The fill takes **1400 ms**, at a steady speed. Letting go empties it in 180 ms.
- When it completes: one firm haptic tap.

### 4.2 Brand line and clock

- **Clock:** top 6. The time only ("9:41"), in the app's language's digits.
- **Brand line:** the app icon cut to a circle 13 across, a gap of 4, then "Sanad RSA" (Arabic: سند).

### 4.3 Radar

A square 110 across (radius R = 55), turning once every **2600 ms** at a steady speed.

| Layer | |
|---|---|
| Sweep | A sweep gradient of radius 0.86 R: transparent for the first 68% of the turn, rising to `#EF5A50` at 55% at the leading edge |
| Rings | Three circles at 0.25 R, 0.54 R and 0.84 R, 0.014 R thick, Accent at 55%, 36% and 20% |
| Centre | A disc of radius 0.18 R, radial `#EF5A50` to `#981F1F` |
| Mark | Locating: the location icon, 12, white. Finding and sending: a white dot, 6 across. |

One sonar ping plays each turn on the finding screen (SPEC.md, 3.5).

### 4.4 Status disc

- **Red:** diameter 41. Glow `#DC322C` at 32% to transparent out to 1.5 × the radius; a ring `#BE2824` at 22% at 1.24 × the radius; the disc in the red disc gradient. Icon 21, white, or initials.
- **Quiet:** diameter 41, solid Dark button. Icon 21 in Accent.

### 4.5 Round buttons (Call, Open on phone)

- Two circles 36 across, 11 apart, centred.
- **Call:** red button gradient, white icon 17. Always on the leading side (left in English, right in Arabic).
- **Open on phone:** Dark button, icon 17 in On dark button.

### 4.6 Pill button

Height 28, fully rounded ends, 13 of padding at each side, as wide as its words. Optional icon 13 with a gap of 4.5. Red (red button gradient, white words) or dark (Dark button, On dark button words).

### 4.7 Edge button

The wide red button that follows the bottom of the round screen.

- Draw inside a circle inset 4.5 from the screen's edge; that circle cuts the button's bottom corners.
- The button runs from its **top** (given per screen) to the bottom, and is inset 15 from that circle at each side.
- Top corners rounded 20. Edge button gradient.
- Words and icon (13.5, gap 4.5) sit 9 below the button's top.

### 4.8 Edge ring

- A ring inset 3.5 from the screen's edge, 4.5 thick, round ends.
- Track in Ring track; the filled part in the edge ring gradient, clockwise from 12 o'clock.
- A white dot of radius 4.95 at the end of the fill, shown between 1% and 99%.

### 4.9 Map chip

Height 21, fully rounded, `#141416` at 86%, 8 of padding at each side. Icon 10 in Accent, gap 3, words 8.5 SemiBold white.

### 4.10 Message layout

Used by every "in the way" screen, the cancel question and "Pay on your phone". A column from top 21, side margin 22, centred:

1. A quiet disc 41 with an icon 21.
2. A gap of 7, then the title (12 SemiBold, up to two lines).
3. A gap of 2, then the second line (9.5, quiet, up to two lines).
4. A gap of 8, then one pill button (or two, 6 apart).

## 5. The screens

### 01 Home

![Home](design/screens-en/01-home.png)

| Element | Top | Details |
|---|---|---|
| Screen glow | | Centre at 46% of the height, strength 50% |
| Clock | 6 | |
| Brand line | 21 | |
| SOS button | centre at 93 | Diameter 90 |
| "Hold for help" | 155 | Label |

### 02 Holding

![Holding](design/screens-en/02-holding.png)

As Home, with the hold ring filling (4.1) and the label reading "Keep holding".

### 03 Locating

![Locating](design/screens-en/03-locating.png)

| Element | Top | Details |
|---|---|---|
| Radar | 20 | Location icon at its centre |
| "Getting your location" | 132 | Title, one line |
| "From the watch's GPS" | 150 | Second line |

### 04 Confirm place

![Confirm place](design/screens-en/04-confirm.png)

| Element | Top | Details |
|---|---|---|
| Map | 0 | Fills the screen. The confirmed point is at height 69, not the middle. Dark style: `assets/map-dark-style.json`. |
| Fade | 0 | Top to bottom over the map: transparent down to 38% of the height, black at 92% by 66%, solid black from 78% |
| Accuracy circle | 43 | 52 across (centred on height 69). Fill `#EF5A50` at 20%, outline `#EF5A50` at 55% |
| Pin | 42 | Icon 29, Map pin colour; its tip at height 69. A white dot 7 across at top 49.5 fills the pin's eye. |
| "Fix on phone" chip | 9 | Map chip with the phone icon |
| Place name | 101 | 14 SemiBold, one line |
| "Accurate to 5 m" | 120 | Second line |
| "Send help here" | 142 | Edge button with the tick icon |

Until the real map has loaded (or with no map key), a drawn street grid in the same colours stands in. Apple Watch may show a plain dark background instead.

### 05 Which car?

![Which car?](design/screens-en/05-which-car.png)

A scrolling list: 14 above the first item, 20 at each side, 5 between items.

| Element | Details |
|---|---|
| "Which car?" | Title, with 3 more below it |
| A car | Row 40 high, corners rounded 15, List row colour, 10 of padding at each side. A Dark button disc 23 with the car icon 14 in Accent; a gap of 7; then the name (9.8 SemiBold) over the plate (8.5, quiet), aligned to the leading side. |

### 06 Finding a technician

![Finding](design/screens-en/06-finding.png)

| Element | Top | Details |
|---|---|---|
| Radar | 20 | White dot at its centre; one sonar ping per turn |
| "Finding a technician" | 132 | Title, one line |
| "Cancel" | 153 | Dark pill, height 25. Only while the request can be cancelled. |

"Sending your request" is the same screen with the title at top 134, no button and no sound.

### 07 Cancel the request?

![Cancel question](design/screens-en/07-cancel-ask.png)

Message layout. Warning icon; "Cancel the request?"; "We will stop looking for a technician."; two pills: **No** (dark, leading side) and **Yes, cancel** (red).

### 08 Technician assigned

![Assigned](design/screens-en/08-assigned.png)

| Element | Top | Details |
|---|---|---|
| Screen glow | | Centre at 30% of the height, strength 42% |
| Red status disc | centre at 39.5 | The technician's initials (first letters of the first two names, skipping "Al") |
| Name | 73 | Title, one line |
| "Your technician" | 91 | Second line |
| Round buttons | 125 | |

### 09 On the way

![On the way](design/screens-en/09-on-the-way.png)

| Element | Top | Details |
|---|---|---|
| Screen glow | | Centre 30%, strength 42% |
| Edge ring | | Fill = 1 − minutes ÷ the first minutes seen on this drive, kept between 6% and 97% |
| "On the way" | 20 | Label |
| Minutes and "min" | 31 | The number (49 Bold) and "min" (14.5 Medium, quiet) side by side, 4.5 apart, bottoms aligned with "min" lifted 9 |
| "Ahmed is coming to you" | 90 | Second line, one line |
| Round buttons | 119 | |

With no minutes available: no number; "On the way" becomes the title (17 SemiBold) at top 44, and the second line moves to top 72.

### 10 Arrived

![Arrived](design/screens-en/10-arrived.png)

| Element | Top | Details |
|---|---|---|
| Screen glow | | Centre 30%, strength 42% |
| Edge ring | | Full |
| Red status disc | centre at 41.5 | Pin icon |
| "Ahmed has arrived" | 81 | 13.5 SemiBold, one line |
| "At your location" | 101 | Second line |
| Round buttons | 125 | |

### 11 Service in progress

![In progress](design/screens-en/11-in-progress.png)

| Element | Top | Details |
|---|---|---|
| Screen glow | | Centre 30%, strength 42% |
| Red status disc | centre at 39.5 | Wrench icon |
| "Service in progress" | 72 | Title, one line |
| "Ahmed is working on your car" | 89 | Second line, up to two lines |
| Round buttons | 128 | |

### 12 Service complete

![Complete](design/screens-en/12-complete.png)

| Element | Top | Details |
|---|---|---|
| Screen glow | | Centre 32%, strength 42% |
| Red status disc | centre at 44.5 | Tick icon |
| "Service complete" | 79 | 13.5 SemiBold |
| "Thank you for using Sanad." | 98 | Second line |
| "Done" | 122 | Dark pill |

### 13 Request cancelled

![Cancelled](design/screens-en/13-cancelled.png)

As Complete, with: glow strength 20%; a quiet disc with the warning icon; "Request cancelled"; "Hold the button again if you still need help."; "Done" at top 132.

### 14 Pay on your phone

![Pay on phone](design/screens-en/14-pay-on-phone.png)

Message layout. Card icon; "Pay on your phone"; "QAR 100 inspection fee. Then we send your technician."; a red pill "Open on phone" with the phone icon.

### 15 Job paused

![On hold](design/screens-en/15-on-hold.png)

| Element | Top | Details |
|---|---|---|
| Screen glow | | Centre 30%, strength 30% |
| Quiet status disc | centre at 39.5 | Pause icon |
| "Your job is paused" | 72 | Title |
| "We will update you as soon as it resumes." | 89 | Second line, two lines |
| Round buttons | 128 | |

### 16 After "Open on phone"

![Phone not reached](design/screens-en/16-phone-not-reached.png)

Shown for 2.2 seconds, then the screen before it returns.

| Element | Top | Details |
|---|---|---|
| Disc | 42 | 52 across, Dark button. Icon 27 in Accent: the phone when it opened, the warning when it did not. |
| Words | 106 | 12.5 SemiBold: "Opened on your phone" or "Phone not reached" |

### 17 to 21 In the way

All use the message layout (4.10).

| | Picture | Icon | Title | Second line | Button |
|---|---|---|---|---|---|
| 17 | ![](design/screens-en/17-outside-area.png) | Pin | We don't cover this place yet | Call us and we will help. | Red pill "Call Sanad", call icon |
| 18 | ![](design/screens-en/18-location-off.png) | Location | Location is off | Turn it on in the watch's settings. | Dark pill "Try again" |
| 19 | ![](design/screens-en/19-allow-location.png) | Location | Allow location | Sanad needs it to send help to you. | Red pill "Allow" |
| 20 | ![](design/screens-en/20-no-connection.png) | Warning | No connection | The watch and the phone are both offline. | Dark pill "Try again" |
| 21 | ![](design/screens-en/21-sign-in.png) | Phone | Sign in on your phone | Open Sanad on your phone once, then come back. | Dark pill "Try again" |

The remaining ones have no picture of their own; they are the same layout with these contents:

| Icon | Title | Second line | Button |
|---|---|---|---|
| Location | Can't get your location | Move to open sky, or use the phone. | Dark pill "Try again" |
| Warning | Too many requests | Call us if you still need help. | Red pill "Call Sanad" |
| Warning | SOS is not available now | Call us and we will help. | Red pill "Call Sanad" |
| Phone | A request is already open | Open it on your phone. | Red pill "Open on phone" |
| Warning | Could not cancel | A technician may already be on the way. | Dark pill "Done" |
| Warning | Request not sent | Try again, or call us. | Dark pill "Try again" |

### 22 and 23 The glance

| Nothing running | During a request |
|---|---|
| ![Tile, nothing running](design/screens-en/22-tile-idle.png) | ![Tile, during a request](design/screens-en/23-tile-during-a-request.png) |

A glance is drawn by the watch's own system, so it uses the system's face and plain shapes: no glow, no gradient.

Nothing running, a centred column:

1. "Sanad RSA", 12, medium, Words quiet.
2. A gap of 8.
3. A disc 96 across in `#4A1512` holding a disc 78 across in `#C12A27`, with "SOS" (26, bold, white).
4. A gap of 8.
5. "Tap for help", 13, medium, Words soft.

During a request, a centred column: the brand line as above; a gap of 6; on the way with minutes known, the minutes ("12 min", 34, bold) and a gap of 2; then the status in words (15; bold when there are no minutes).

The whole glance is one tap target: it opens the app.

## 6. Arabic

![All screens in Arabic](design/all-screens-ar.png)

- Everything mirrors: Call sits on the right, Open on phone on the left; in a list, the icon is on the right; "No" is on the right of "Yes".
- Digits are Arabic: ٧:٠٣, ١٢ دقيقة, الدقة ٥ م.
- The brand line reads سند. "SOS" on the button stays as it is.
- The minutes read number first, then دقيقة, right to left.
- The edge ring still fills clockwise from 12 o'clock.
- Same sizes and positions as English.

Each Arabic screen is in `design/screens-ar/` under the same file name as its English one.

## 7. Movement, sound, touch

| What | How |
|---|---|
| Hold ring | Fills in 1400 ms, steady. Empties in 180 ms on letting go. |
| Hold complete | One firm haptic tap |
| Radar | One turn per 2600 ms, steady, for as long as the screen shows |
| Sonar ping | `assets/sonar_ping.wav`, once per radar turn, on the finding screen only, at 70% volume. A light tap instead when there is no speaker or the watch is on vibrate. Nothing when silent. |
| Notice after "Open on phone" | Stays 2.2 seconds |
| Screen changes | A plain cut. No slide or fade between screens. |

## 8. Assets

| File | |
|---|---|
| `assets/icons/*.svg` | The ten icons, white, on a 24 × 24 grid: call, phone, check, pin, gps, wrench, car, warn, card, pause |
| `assets/fonts/poppins_*.ttf` | Poppins Regular, Medium, SemiBold, Bold (SIL Open Font License) |
| `assets/app-icon.png` | The app icon; cut to a circle for the brand line |
| `assets/map-dark-style.json` | The dark map style (Google Maps format) |
| `assets/sonar_ping.wav` | The ping: 2.0 s, mono, 44.1 kHz |
| `assets/strings-en.xml`, `assets/strings-ar.xml` | Every line of wording |

The source of truth for all of this is the Wear OS code: `clicks-user/wear/app/src/main/kotlin/com/roya/clicks_user/watch/ui/Parts.kt` (the parts) and `Screens.kt` (the screens), on branch `feat/watch-sos-app`. If a number here and the code ever disagree, the code is what the pictures were taken from.
