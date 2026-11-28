# Technician app: can every technician change the price and complete a job?

22 November 2026. The findings below were made with nothing changed. The fixes you approved afterwards are described under "Fixes made"; they are on a branch, not in any technician's app yet, and nothing was deployed.

## Answer

Completing works. Changing the price does not work reliably, and the records back the feeling that not every technician manages it.

- **Completing:** of 769 jobs that reached Arrived in the last 45 days, 709 were completed in the app (92%). The rest were cancelled (27), closed by the office (18) or are still open (15).
- **Changing the price:** four technicians save a price on 41–63% of their jobs. Two almost never do, and they finish jobs at QAR 0.
- **Why:** the price box in the app wipes what is being typed whenever the phone's GPS reports a small move. I reproduced this on the emulator. How often it happens depends on the phone and the spot, which fits a problem that hits some technicians and not others.
- **Not proven:** that this is the reason for the two technicians. The app does not report a failed price change, so the records cannot show it. A two-minute test on one of their phones would settle it (steps at the end).

## What the records show

Production, read-only, 8 October to 22 November. Technicians are shown by initials.

| Technician | Reached Arrived | Saved a price on | Completed in the app | Completed at QAR 0 | App copy |
|---|---|---|---|---|---|
| M.Q. | 212 | 86 (41%) | 189 | 5 | current |
| R.A. (long-standing) | 150 | 92 (61%) | 143 | 0 | current |
| **O.M.** | 139 | **4 (3%)** | 133 | **24** | older |
| **R.A. (since 2 Nov)** | 120 | **12 (10%)** | 110 | **8** | current |
| M.A. | 115 | 49 (43%) | 104 | 1 | older |
| K.A. | 27 | 17 (63%) | 25 | 1 | current |

- **Jobs start at QAR 0 often.** Among jobs no technician has reached yet, 0 is the most common price (7 jobs; the next is 100 with 4), so the technician is expected to fill it in.
- **39 jobs were completed at QAR 0** in the app in this period, with cash, Fawran or card recorded against them. 38 of them never had a price save.
- **Repeat saves.** On 43 of the 260 jobs with a price save, the technician saved more than once. Of the 55 repeat saves, 42 came within two minutes of the one before. That is what a first save with the wrong figure looks like.
- **Unlikely amounts.** After a technician's price save, some jobs ended at figures that look like two numbers run together. These are worth checking against what the customer paid:
  - Flat Tire, QAR 10,400 (R.A., 17 Nov)
  - Electrical, QAR 7,850 (O.M., 31 Oct)
  - Flat Tire, QAR 3,900 (M.Q., 10 Oct)
  - Flat Tire, QAR 3,500 (R.A., 7 Nov)
- **"Older" app copy.** O.M. and M.A. run a copy built before 3 October. The price box behaves the same in it, but it redraws on every GPS move with no limit, so the wipe can happen more often. M.A. still saves prices on it, so the old copy alone does not explain O.M.
- **Nothing on the server singles anyone out.** The same rules apply to every technician, and no job in the last 90 days has a record fault that would make a save fail.

## What I reproduced

On the Android emulator with the current app code and a local test server (no production involved).

### 1. The price box wipes what is typed

The box refills itself with the saved price every time the screen redraws. The screen redraws when the GPS reports a move of about 3 metres, on the 45-second refresh, and when the connection drops and returns.

| Test (type a new three-digit price, press save) | Saved as typed |
|---|---|
| GPS still, 8 tries | 8 of 8 |
| GPS shifting about 6 m every 4 s, quick typing, 10 tries | 4 of 10 |
| GPS shifting about 6 m every 4 s, normal typing, 10 tries | 2 of 10 |

The failures were of two kinds:

- **Not changed.** The box went back to the old price, the save sent the old price, and the app still showed a green "Price updated".
- **Wrong figure saved.** Old and new digits ran together: 4,012 for 402, 40,305 for 405, 50,203 for 503.

Screenshots: [typed 2](technician-price-qa-2026-11-22/1-typed-2.png), [wiped back to 150](technician-price-qa-2026-11-22/2-wiped-back-to-150.png), ["Price updated" with nothing changed](technician-price-qa-2026-11-22/3-price-updated-but-unchanged.png).

### 2. A typed price is dropped if Save is not tapped

I typed 250, did not tap Save, and tapped Start Job. The job started and the box went back to the old price with no message. Collect Payment then shows the old amount.

### 3. The old price stays in the box

Tapping the box does not clear or select the old figure. Typing without deleting it first joins the two numbers.

### 4. A job at QAR 0 can be paid and completed

The server accepts "Collect Payment, Fawran" on a price of 0 and completes the job. There is no warning in the app.

### 5. The rest of the path works

Sign in, accept, en route, arrived, price, start, collect cash, signature, Job ID, complete: all passed on the emulator, and the server ended with the right price, payment and Job ID.

## Other faults found on the way

Confirmed by running them unless marked "code".

| Where | Fault |
|---|---|
| Sign-in | The form applies new-password rules to an existing password. A working account with the password `password123` was refused before anything reached the server ([screenshot](technician-price-qa-2026-11-22/6-sign-in-refused.png)). The server has no such rule, so the office can set a password the app will not accept. Two approved technicians have no activity at all in 45 days; whether this is why is not known. |
| Collect Payment | One tap on Cash, Card, Wallet or Fawran records the payment. There is no confirmation, and the price is locked afterwards. |
| Collect Payment | The list is taller than the sheet. On a normal-size phone the last choice is cut off by 32 pixels ([screenshot](technician-price-qa-2026-11-22/4-payment-list-cut-off.png)); on a small phone more is hidden. |
| Arrived | The price box sits half off the bottom of the screen and Start Job is below it ([screenshot](technician-price-qa-2026-11-22/5-arrived-price-box-off-screen.png)). At En route, "I've Arrived" is hidden until the sheet is dragged up. |
| Complete Job | The button looks active before the signature is taken but does nothing when tapped. |
| Map screen | The back button, status and bell sit in the middle of the map instead of the top. |
| Price box | Arabic digits and a comma decimal are refused with "Enter a valid price". Not seen in the records: every Job ID was typed in Western digits. |
| Client details | Saving the client sheet without changing anything clears the customer's signature. Clearing the phone number returns a raw technical message. |
| Server | A refused price change is not recorded anywhere, so nobody can see who is failing. |
| Jobs made in the app (code) | The refresh the app receives leaves out who created the job, so a technician's own job loses its "GPS not required" rule after the first refresh. Only 6 such jobs in 90 days. |
| Vehicle sheet (code) | The refresh leaves out the VIN, so saving the vehicle sheet blanks it. |

## Old open jobs

This is not a price fault, but it affects every refresh of the app.

| Technician | Open jobs on record | Of which untouched for a week or more | Completed but unpaid |
|---|---|---|---|
| M.Q. | 156 | 145 | 40 |
| O.M. | 136 | 134 | 43 |
| R.A. (long-standing) | 113 | 113 | 82 |
| M.A. | 90 | 90 | 38 |

- Most are "accepted" or "assigned" jobs from one to three months ago.
- The app receives only the newest 25 on each refresh. For R.A., 23 of those 25 are completed-but-unpaid jobs.
- While a technician has an old job at Accepted or later, the server puts them back to "On Job" after every completed job, and it refuses Offline while any of these jobs is open.
- Six jobs took payment in the app and were never completed (five for M.Q. between 2 and 9 November). No refused attempt is recorded, so the technician left at the last step.

I did not change any of these. A clean-up needs your review of the list first.

## What was run

- **Production:** five read-only counts. No job was created or changed.
- **Local server:** 45 checks of the price and completion rules; 38 behaved as expected and 7 are the faults listed above.
- **Emulator:** one full job from sign-in to completion on the current code, and 28 automated price changes.

Not done:

- A real phone, and the older app copy that O.M. and M.A. run (read in code only).
- Card payment through SkipCash, an Arabic keyboard on a device, iPhone.
- A job created inside the app.

Scripts, logs and screenshots are in [technician-price-qa-2026-11-22/](technician-price-qa-2026-11-22/).

## Fixes made

Approved on 22 November. They are on the unpushed branch `fix/technician-price-payment` (working copy `.claude/worktrees/tech-fixes`), as app version 1.2.4 (17). No technician has them until a new app version is released. Server rules for price, payment and job stages are unchanged.

| Fix | Result on the emulator |
|---|---|
| Price box keeps what is typed | 15 of 15 price changes saved with the GPS shifting every 4 seconds (2 of 10 before) |
| Tapping the box selects the old price | Typing replaces it; the test above typed without deleting first |
| The message names the amount | "Price updated to QAR 200", or "Price is already QAR 150" when nothing changed |
| A refused save gives the server's reason | Covered by tests |
| A typed price is not dropped | Typed 250, tapped Start Job: the price was saved, then the job started ([screenshot](technician-price-qa-2026-11-22/7-fixed-unsaved-price-saved-on-start.png)) |
| Payment needs a confirmation | Amount and method shown before anything is recorded ([screenshot](technician-price-qa-2026-11-22/10-fixed-confirm-payment.png)), with a warning at QAR 0 ([screenshot](technician-price-qa-2026-11-22/9-fixed-confirm-at-zero.png)) |
| Payment list fits and scrolls | All six choices visible ([screenshot](technician-price-qa-2026-11-22/8-fixed-payment-list-fits.png)) |
| Sign-in accepts an existing password | Signed in with `password123`, which was refused before |
| Arabic digits are read; a comma cannot be typed | Covered by tests |

Tests: 29 new ones, 40 passing in total. With the old price-box behaviour put back, 4 of them fail. One old test file (`test/job_payload_test.dart`) is empty and has never loaded; I left it.

Not done, because it was not in what you approved:

- The server still does not record a refused price change.
- The server still accepts a completed job at QAR 0 (the app now warns).
- The price box is still half off-screen at Arrived until the sheet is dragged up.

## Crash reporting

- A project for the technician app now exists in your Sentry account (`clicks-technician`), with IP addresses not stored, as on the other two projects.
- Its key is saved in the app's local build settings, which are not in git.
- Both production build scripts on the branch now refuse to build without the key.
- Checked on the emulator: two real errors (location permission taken away) arrived within seconds, labelled 1.2.4+17, with no phone number, name, sign-in token or IP address in them.

Reports start only when technicians run a build made with these scripts.

## Push alerts: a build fault found on the way

- The script that makes the Play Store bundle never passed the push key; the script that makes the install file did. By the script's own note, a build without the key registers no push token, so the phone gets no alert when the app is closed.
- The records fit: every long-standing technician has a push token, and R.A. (since 2 November) has none, with 863 job actions in the period.
- The bundle script on the branch now passes the key.
- To confirm: check on R.A.'s phone whether the app was installed from Google Play.

## Two-minute test on O.M.'s phone

1. Open a job at Arrived and tap the price box.
2. Type a new price slowly, one digit every two seconds, and watch the box.
3. If the digits vanish or the old price comes back, that is this fault.
4. Also check in the phone's App info whether the app was installed from Google Play; the older copy may be the one that cannot update.

---

# Plan: QA of the whole technician app before the next version

Goal: a ranked list of everything that can fail, be slow, or confuse a technician, and a tested fix for each one that goes into the next version.

## How it will be tested

- **Emulator and local test server** (built today): every screen can be driven and repeated, with the server's state checked after each step.
- **Production records, read-only:** what really happens in the field.
- **One hour on a real phone** with you or a technician, for what an emulator cannot show.

## Stage 0: make failures visible

Today the technician app sends no crash or error reports, and the server does not record refused actions. Without both, "no errors" cannot be checked in the field.

- Crash reporting in the technician app: set up on 22 November; it starts reporting with the next build.
- Record refused actions on the server: not done yet.

## Stage 1: every screen, normal use

| Area | What is checked |
|---|---|
| Welcome, sign-in, sign-up, forgot password | Every field, every error message, the waiting and rejected states |
| Home | Online switch, balance, photo, Add job, pending-job banner |
| New job alert | App open, in the background, closed; Do Not Disturb; battery saver |
| Active job | Each stage, navigation, calling the customer, hold request |
| Price, payment, signature, complete | Repeat of today's tests after the fixes |
| Several jobs at once | Two or three jobs, reassignment, cancellation by the office mid-job |
| Activity, details, receipt | Lists, paging, every status |
| Earnings, notifications, settings, profile, vehicle, delete account | Every screen and every save |

## Stage 2: bad conditions

- No network, slow network and server down, at every step.
- App closed mid-step and reopened; phone restarted.
- Connection drops (production sees about 76 a day).
- GPS off, permission refused, weak signal.
- Sign-in expiry after 7 days.
- Small screen, large text, Arabic phone language and keyboard.
- Old and new Android versions.

## Stage 3: speed

- Time from opening the app to a usable Home.
- Time from each tap to its result on a slowed connection.
- Smoothness of the map screen.
- Memory, battery and mobile data over two hours online.
- Server answer times for the calls the app makes most.

## Stage 4: code review

The 20,000 lines of the app, with most attention on the 2,000-line file that holds job state, the alarm code and the location code. Looking for errors that are swallowed without a message, and for two actions racing each other.

## Stage 5: real phone, one hour

A Play-installed copy with real GPS, a real keyboard and the real alarm sound, following a written checklist.

## What you get

- Every fault ranked blocker, major or minor, each with how it was reproduced.
- A fix list for the next version, with an automated test for every fix.
- A release checklist, including the Play update path. The "Can't install" error from 21 November has to be solved first, or technicians cannot receive the new version.

## Rules I will keep

- Production: read-only counts, plus one marked QA job only if you approve it.
- No code changes during the QA itself; fixes go on a separate branch afterwards.
- No changes to job stages, payment rules or technician status unless you ask for them.

## Decisions taken (22 November)

1. Fix the price box, the dropped price, the payment confirmation, the sign-in rule and the payment list: yes, done on the branch.
2. Crash reporting in the technician app: yes, set up.
3. List of old open jobs for review: no.
4. Full QA: after the fixes. It has not started.
