# Phone test of unreleased work: 22 Nov 2026

Tested on the owner's Galaxy A16 (Android 16) over USB, 21:20–22:20 Qatar time. All of it ran against local test servers on this PC: an in-memory database, SkipCash's sandbox and the real Firebase keys. Nothing touched production.

The phone was backed up first (`Downloads\SanadRSA-phone-backup-2026-11-22`) and put back afterwards:
- All five apps are reinstalled at their original versions.
- Wi-Fi is off again.
- The screen-stay-awake setting is off again.
- The customer and technician apps need signing in again.

The screenshots and the scripts used are in `phone-test-2026-11-22/`.

## Results by item

| Item | Result |
|---|---|
| Technician app (version 2 + all fixes, branch feat/technician-design-v2) | Works on the phone. Findings T1–T5 below. |
| Packages | A package was bought with a sandbox card and is active, and its allowance shows. Findings P1–P3. |
| SOS inspection fee (QAR 100) | The server holds the job, the fee is paid in the app, and the technician is assigned and accepts. Finding F1 (blocker) and F2. |
| Saved cards | Not testable: SkipCash has not switched on card saving for the account, so no card was saved. |
| Google Pay | The button appears inside the app's payment page on a real Android phone, and Google's sheet opens in test mode. Not completed: continuing would create a Google Payments account on the owner's Google account. |
| Apple Pay (both branches) | Not testable here (needs an iPhone). |
| Free inspection + Mobile Support Specialist | Worked through every step: offer, "ask for another time", re-offer, confirm, lead (type Inspection, QAR 0), job, technician alert. Findings I1–I4. |
| Service booking upgrade | Covered only through the free-inspection booking (place pin, building field, booking confirmation). A normal service booking and a time change were not run. |
| Inspection job type in the version 2 technician app | Shows correctly ("Free Inspection", QAR 0). |
| Live rescue on one screen + motion (feat/customer-arabic-rtl) | Assigned, en route (car moving on the route, ETA) and arrived all show on one screen. Starting the job opens the separate "Job is in Progress" screen. How smooth the motion feels needs the owner's eyes. Finding M1. |
| Membership Packages redesign (admin website) | Tested in a browser by a helper. It drops into the live site with no conflicts, and save, edit, create and take off sale all work. Before/after images: `Downloads\SanadRSA-membership-redesign-test`. |
| Socket scaling (phases 1–3) | Tests pass: 97/97 presence tests in each of three modes, and the full suite passes except one unrelated test. It merges onto the live code with 3 small hand fixes, plus 1 follow-up fix needed before shared mode. Not run with real Redis (Docker not running). The phase 4 load test was never built. |
| Leftover finance-audit files | Nothing to do: production already has every change, plus later ones. |
| Business and partner phone apps | Not run. Their only change is the logo. |
| Admin phone app | Cannot be built (15 empty source files). |

## Findings

**Technician app**
- T1. When a job arrives with the app closed, two alarm sounds play at once, and the same job shows twice in the notification panel (the push plus the app's own alert). Both stop when the job is accepted.
- T2. A second job arriving while another job is still unanswered does not wake a locked phone; only the sound plays. When nothing else is waiting, the full-screen alert works.
- T3. On "You have Arrived", the Start Job button sits partly under the phone's gesture bar.
- T4. Home's balance takes about 15 seconds to update after a job is completed.
- T5. The bell's notification list shows only the title ("New job") and time, not the job line that the server sends.

**Packages and payments**
- P1. A package priced QAR 150 for three months is shown as "QAR 150 / month".
- P2. The red tag on an active package shows the internal code ("WASH-WEEKLY").
- P3. In the in-app payment page, the app's own header and footer stay on screen when the keyboard opens. SkipCash's card form is squeezed into a thin strip.
- P4. Paying with "Open this page in your browser" works, but afterwards the customer lands on clicks.qa "This page does not exist". The return address `/app/skipcash-return` has no page on the landing site.
- F1 (blocker). After dispatch turns an SOS into a fee-held job, the customer's countdown and "in call" screens never move on. They don't ask the server for updates and don't listen for "fee due". Only reopening the app shows "Confirm your request / Pay QAR 100", and the 10 minutes to pay run down meanwhile (2+ minutes lost in the test).
- F2. If the chosen technician is Offline when the fee is paid, the job stays unassigned and dispatch gets a bell alert. This is by design. The admin "reassign" route then refuses ("no assigned technician"); assigning through Edit Job works.

**Free inspection**
- I1. During the free inspection the customer sees "Price not set yet … you can pay once it shows here". A price of 0 is treated as unset.
- I2. Right after allowing location, the booking sheet says "We couldn't find where you are". It doesn't try again; "My location" in the map picker works.
- I3. The re-offered time card drops the car name. "Change time" is the button label for what is only a request.
- I4. "Booking confirmed" is shown above a "Pending" tag.
- Refusals (for example "outside the area Sanad covers") flash at the top behind the dimmed background, which is easy to miss.

**Live rescue**
- M1. The banner reads "Sit tight, we're enroute" ("en route").
- Both builds lack an explicit "take the call" step from the dispatcher. With it skipped, the countdown screen also did not react to a direct assignment until the app was reopened. That matches F1.

## Not touched
Nothing was committed, pushed or deployed. Production data was not touched. The worktrees are unchanged; tech-fixes still holds the other session's uncommitted logo work.

## Fixes, 23 Nov 2026

The owner asked for every finding above to be fixed. All are fixed and committed on their own branches (nothing pushed, nothing deployed), and re-run on the same phone against local test servers. Screens are in `phone-test-2026-11-22/fixes-2026-11-23/`. The phone was put back afterwards as before.

| Finding | Fix | Where | Phone check |
|---|---|---|---|
| F1 (blocker) | The app listens for the fee events and re-fetches the session; the countdown and "in call" screens re-check every 15 s, forward only. | feat/sos-inspection-fee 5fc9223 | "Pay QAR 100" appeared within seconds of dispatch, 9:54 left, no restart. The 15 s re-check on its own was not isolated. |
| P1, P2 | Price line uses the real length ("QAR 150 for 3 months"); the tag shows the kind of package. | 2cc7fae | Seen on the phone. |
| P3 | Summary card and footer hide while the keyboard is up; the page view is keyed so it is not rebuilt. | 8e29aaf, e3fa3e8 | Seen. The first version closed the keyboard at once; found on the phone and corrected. |
| P4 | New page `/app/skipcash-return` on the landing site, English and Arabic. | clicks-landing feat/site-motion 1efea3a | Built; not deployed, so not seen live. |
| F2 | No change. The admin website already hides Reassign for a job with no technician and shows "Assign technician". The finding came from calling the server directly. | | |
| T1, T2 | One alarm for the whole app (in the app's own plugin), ringing in every case; the alert is posted on a quiet channel while it rings; the push's plain copy is removed; a new job re-posts the alert. | feat/technician-design-v2 e4e7387, 28c7853 | App on screen, behind, swiped away and locked, second and third job, accept, office cancel: one sound throughout. The first version went silent after a few seconds with the app swiped away and the phone locked; found on the phone and reworked. |
| T3, T4, T5 | Sheet moves to each stage's height above the bottom bar; balance refreshes on return to Home; bell rows show the message. | e4e7387 | Seen (balance correct within 2 s). |
| I1 to I4, refusals | Free wording for a QAR 0 Inspection; location waits for the permission answer then tries twice; request wording; car kept on re-offer (server); "Technician not assigned yet"; refusal note inside the sheet. | feat/free-inspection 24a7363 | I1 to I4 seen. The refusal note and the live-event path for I1 were not run. |
| M1 | "en route". | all three customer branches and the main folder's en.json | |

Tests: customer app on the fee branch 218, on the free-inspection branch 201, technician app 197, free-inspection server suite 25.

Still open:
- With a job waiting and the app in front, the screen came back on by itself when switched off, so "second job on a dark screen" could not be reproduced as such.
- Accepting from the alert's own button was not re-run.
- If Android kills the app's process while the alarm rings (possible only when the location service is not running), the quiet alert stays without sound.
