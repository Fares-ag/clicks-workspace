# Sanad RSA on the watch: specification

This is what the customer's watch app does, screen by screen and rule by rule. The Wear OS app is built to it. The Apple Watch app must behave the same, so that a customer who changes phone finds the same thing on their wrist.

- **Server contract:** [API.md](API.md)
- **Building it for Apple Watch:** [APPLE-WATCH.md](APPLE-WATCH.md)
- **The exact design, screen by screen with measurements:** [DESIGN.md](DESIGN.md)
- **Pictures of every screen:** [design/](design/)
- **Wording in both languages, and the sound:** [assets/](assets/)
- **Reference implementation (Wear OS, Kotlin):** `clicks-user/wear/` on branch `feat/watch-sos-app`

## 1. What it is for

A customer whose car has stopped can ask for help from their wrist in about ten seconds, and then follow the technician to their door without taking the phone out.

The watch does four things:

1. **Asks for help (SOS)**, with the watch's own location.
2. **Follows the request**: technician assigned, on the way with minutes left, arrived, in progress, complete.
3. **Calls** the technician (or Sanad's support line before one is assigned).
4. **Opens the request on the phone** for everything else.

The watch does not do these; they stay on the phone:

- signing in or creating an account;
- adding or editing a car;
- moving the pin by hand;
- paying by card;
- booking a scheduled service, packages, ratings, receipts;
- cancelling once a technician has been assigned (a fee may apply, and the phone explains it).

## 2. The two routes to the server

The customer never chooses a route and never sees which one was used.

1. **Direct.** The watch calls the server itself over HTTPS, with the customer's sign-in. It uses whatever connection the watch has: its own mobile line, Wi-Fi, or the paired phone's connection, which both Wear OS and watchOS share with the watch automatically.
2. **Through the phone app.** If the direct call cannot be made (no connection at all, or the watch was never given a sign-in), the watch hands the request to the phone app, which sends it with the phone's own sign-in and passes the answer back.

Rules:

- Try direct first. Fall back to the phone only when the direct call did not reach the server (a timeout, no network) or the server answered 401 after one renewal attempt. A refusal from the server (for example "outside the service area") is an answer, not a failure: do not retry it through the phone.
- Every create request carries a `client_request_id` made once, when the customer confirms the place. Retries on either route reuse it. The server answers a repeat with the request it already made, so a second route can never make a second SOS.
- The phone side accepts exactly three calls from a watch: read the status, create an SOS, cancel an SOS. Nothing else is relayed.

### The sign-in

Nobody signs in on a watch. The phone app hands its sign-in to the watch whenever it changes (sign in, renewal, sign out, language change):

| Field | Meaning |
|---|---|
| `token` | The customer's token. Empty means signed out: the watch must forget its copy. |
| `base_url` | The server address the phone app uses (so a test build's watch talks to the test server). |
| `language` | `en` or `ar`: the language chosen **in the phone app**, which the watch follows even if the watch itself is set to another language. |

The watch stores the sign-in so it works with the phone left behind. Tokens last 7 days; the watch renews its own when the server answers 401 (see API.md). If renewal is refused, the watch shows "Sign in on your phone".

## 3. The flow

```
Home ──hold──▶ Locating ──▶ Confirm place ──▶ [Which car?] ──▶ Sending ──▶ Finding
                  │              │                                            │
                  ▼              ▼                                            ▼
             No location    Fix on phone                   Assigned ▶ On the way ▶ Arrived ▶ In progress ▶ Complete
```

On opening, the watch reads the status once. If a request is already running (started on the phone, or earlier on the watch), it goes straight to that request's screen. The SOS button is shown only when nothing is running.

### 3.1 Home

| | |
|---|---|
| Shows | The time, the brand line, a large red SOS button, "Hold for help". |
| Hold | The button must be **held for 1.4 seconds**. A white ring fills round it; the line changes to "Keep holding". Letting go early cancels with no effect. A tap does nothing. |
| On completion | One firm haptic tap, then Locating. |

Why a hold: a tap would send requests by accident, and every request pages dispatch.

### 3.2 Locating

| | |
|---|---|
| Shows | A sweeping radar with a location mark, "Getting your location", "From the watch's GPS". |
| Does | Asks the watch for one fresh, high-accuracy reading, waiting at most **12 seconds**; if none comes, takes the last known reading. |
| Permission | If location permission was never given, show the "Allow location" screen first; its button raises the system prompt. |

A reading is **trusted** only when it is sure to within **200 m** and no older than **2 minutes**. This is the phone app's rule. An untrusted reading is never sent: the watch shows "Can't get your location" with "Try again".

### 3.3 Confirm place

| | |
|---|---|
| Shows | A dark map centred on the reading with a red pin and an accuracy circle; the place name ("Al Sadd, Doha"); "Accurate to 8 m"; a wide red button "Send help here"; a small chip "Fix on phone". |
| Place name | From the platform's own geocoder, in the app's language: area, then city. If it cannot be named, show "Your location". |
| Send help here | Goes on to the car question, or straight to sending. |
| Fix on phone | Opens the phone app, where the pin can be moved. The watch itself never moves the pin. |

Nothing is sent before this tap. The phone app has the same step.

### 3.4 Which car? (only sometimes)

- The customer's cars come with the status answer (`vehicles`).
- **Two or more cars:** list them (name, then plate); a tap chooses and sends.
- **One car:** it is used without asking.
- **No car:** the request is sent with `skip_vehicle: true`.

### 3.5 Sending, then Finding

- **Sending** shows the radar and "Sending your request" until the server answers.
- On success the watch shows **Finding a technician** at once, then reads the status.
- **Finding** shows the sweeping radar, "Finding a technician", and a **Cancel** button for as long as the server says `can_cancel`.

**The sonar ping.** While the Finding screen is showing, the watch plays one sonar ping per sweep of the radar: every **2.6 seconds**, the same period as the sweep. Rules:

- Only on the Finding screen. It stops the moment the screen changes or the app leaves the foreground.
- It follows the watch's sound setting. Silent means no sound and no tap.
- A watch with no speaker, or one set to vibrate, gets one light tap on the wrist per sweep instead.
- The sound is `assets/sonar_ping.wav` (2.0 s, mono; made by `clicks-user/wear/tools/make_sonar_ping.py`). Use the same file on every platform.

**Cancel** asks "Cancel the request?" with **No** and **Yes, cancel**. Yes cancels the SOS on the server and shows "Request cancelled". If the server refuses (a technician was assigned a moment earlier), show "Could not cancel" and return to the live request.

### 3.6 Following the request

The watch reads the status every **5 seconds** while a request is running and the app is on screen, and every 30 seconds otherwise. It draws one screen per `state`:

| `state` | Screen |
|---|---|
| `finding` | Radar, "Finding a technician", Cancel (if `can_cancel`), sonar ping. |
| `fee_due` | Card icon, "Pay on your phone", "QAR 100 inspection fee. Then we send your technician.", button **Open on phone**. |
| `assigned` | The technician's initials in a red disc, full name, "Your technician", the two round buttons. |
| `en_route` | "On the way", the minutes left as a very large number with "min", "Ahmed is coming to you", the two round buttons, and a ring round the edge of the screen. With no minutes available: "On the way" as the title, no number. |
| `arrived` | Pin icon, "Ahmed has arrived", "At your location", the ring full, the two round buttons. |
| `in_progress` | Wrench icon, "Service in progress", "Ahmed is working on your car", the two round buttons. |
| `on_hold` | Pause icon, "Your job is paused", "We will update you as soon as it resumes.", the two round buttons. |
| anything else | Treated as `in_progress`. A state the app does not know must never be shown as "nothing running". |

**The two round buttons** are the same everywhere:

- **Call (red):** dials the technician's number when there is one, otherwise Sanad's support number (`support_phone`). If the watch cannot dial, the number is handed to the phone.
- **Open on phone (dark):** brings the phone app forward. The phone app shows the live request, as it does on any resume. The watch then shows "Opened on your phone" for about two seconds, or "Phone not reached".

**The ring on "On the way"** fills as the minutes fall: `1 - minutes / first minutes seen on this drive`, never below 6% and never above 97%. It is full on Arrived.

**Names:** sentences use the technician's first name ("Ahmed is coming to you"). With no technician name, use the versions without a name ("Your technician is coming to you").

### 3.7 Ending

When a running request disappears (`state` becomes `idle`):

- If `last_finished` names a request the watch has not yet announced: show **Service complete** ("Thank you for using Sanad.") for `completed`, or **Request cancelled** for `cancelled`, each with a **Done** button back to Home.
- Otherwise go to Home.

## 4. When something is in the way

Each has one icon, one line saying what happened, one line saying what to do, and one button.

| Situation | Title | Button |
|---|---|---|
| No sign-in on the watch or the phone | Sign in on your phone | Try again |
| Location permission not given | Allow location | Allow |
| Location switched off | Location is off | Try again |
| No trusted reading | Can't get your location | Try again |
| Neither route reached the server | No connection | Try again (sends the **same** request again, same `client_request_id`) |
| Server: outside the service areas | We don't cover this place yet | Call Sanad |
| Server: too many requests | Too many requests | Call Sanad |
| Server: SOS switched off | SOS is not available now | Call Sanad |
| Server: a request is already open | (go to that request; if it cannot be read: "A request is already open") | Open on phone |
| Cancel refused | Could not cancel | Done |
| Anything else | Request not sent | Try again |

The server's refusal codes and which row they map to are listed in API.md.

Swiping back (the system back gesture) leaves any step of asking and returns to Home. It never cancels a request that was sent.

## 5. The glance (tile on Wear OS, widget on Apple Watch)

- **Nothing running:** the brand line, a red SOS disc, "Tap for help". A tap opens the app on Home. It does not send anything: a glance can only be tapped, and a request must be held.
- **A request running:** the status in words; on the way, the minutes left in large digits. A tap opens the app.
- It shows what the app last heard, and is treated as "nothing running" once that is older than 3 minutes.

## 6. Language

- The watch follows the **phone app's** language (`language` in the sign-in), not the watch's system language. Until the phone has said, use the watch's own.
- Arabic is laid out right to left, with Arabic digits (١٢ دقيقة) and the brand written سند.
- All wording is in `assets/strings-en.xml` and `assets/strings-ar.xml`. Use it as written; do not re-translate.
- "SOS" on the button is not translated.

## 7. Look

The exact design is in [DESIGN.md](DESIGN.md): a real capture of every screen with its measurements, colours and type. This table is only a summary.

| | |
|---|---|
| Background | Black, with a soft red glow behind the main element. |
| Sanad red | `#981F1F` (brand). Buttons and discs use a gradient from `#EF5A50` (light, top left) through `#C12A27` to `#7D1616`. |
| Accent | `#FF8F85` for small icons, rings and the radar lines. |
| Secondary button | `#33221F` with `#FFDAD5` content. |
| Secondary text | `#CFC3C0`. |
| Type | Poppins (Regular, Medium, SemiBold, Bold) for Latin text; the system Arabic face for Arabic. |
| Sizes | Drawn for a 192-point round screen and scaled in proportion to the real screen. Text does not grow with the system text-size setting: the round layouts have no room. |
| Map | Dark: land `#1B1F25`, roads `#3A424D`, parks `#1C3A2A`, water `#14304A`, no labels on roads, no points of interest. |

Exact positions and sizes are in [DESIGN.md](DESIGN.md), taken from the reference implementation (`clicks-user/wear/app/src/main/kotlin/com/roya/clicks_user/watch/ui/Screens.kt`, where every `At(n)` is a distance from the top in 192-point units).

## 8. What to test

1. Hold and let go early: nothing happens. Hold to the end: Locating.
2. A request appears in dispatch with the watch's location and `created_via` set.
3. Sending twice with the same `client_request_id` makes one request.
4. With two cars the car question appears; with one or none it does not.
5. Each `state` draws its screen; an unknown `state` draws In progress.
6. On the way shows the server's minutes; a stale technician position (no minutes) shows no number.
7. The sonar ping plays once per sweep on Finding only, and stops when the screen changes.
8. Cancel while finding works; cancel after assignment is not offered.
9. Outside the service areas, no location, and no connection each show their screen and their one button.
10. Signing out on the phone signs the watch out.
11. Switching the phone app to Arabic switches the watch.
12. With the phone switched off and the watch on its own connection, a request still goes through.
13. With the watch offline and the phone online, a request still goes through.
