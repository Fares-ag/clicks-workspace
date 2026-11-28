# Technician app: full QA and production deploy, 28 November 2026

## Where things stand

- **Server: live since 16:58 on 28 Nov.**
  - Tech API `06f88a53`, roll back to `e36e5297`.
  - Admin API `3792d632`, roll back to `15f42166`.
  - Two new job indexes were added to the production database. They only add, nothing was removed.
  - All 983 server tests pass.
- **App: Sanad Technician 1.2.7 (20) is built and on your phone.**
  - The Play bundle is in `Downloads\SanadTechnician-1.2.7-20`.
  - It is not on Play yet: you upload it in Play Console.
  - All 283 app tests pass.
- The server works with the app technicians have today (1.2.3) and with 1.2.7. Each fix reaches technicians once they update.

## How it was tested

1. **Three independent code reviews**, of the app and its server:
   - where a technician or a job can get stuck;
   - what is slow, or gets slower as data grows;
   - alerts, background, online/offline and the account.
2. **Emulator against a local copy of the server.** The technician carried 150 old open jobs, as some real technicians do. The run covered:
   - a full job: alert, accept, en route, arrival by GPS, start, price, cash, signature, complete;
   - fault cases: answers delayed 8 s with a double tap, server down during Accept, office cancel mid-job, a sign-in that no longer matches.
3. **Production, read-only:**
   - each technician's open jobs, counted;
   - response times of every request the app makes, measured;
   - payload sizes measured.
4. **Your phone, on production, with the test technician Sara only:**
   - start-up time;
   - new-job alarm, locked screen;
   - office cancel;
   - office delete;
   - the new photo download.

## What was wrong, and is now fixed

### Things that got stuck or rang for ever

| Problem | Now |
|---|---|
| A job's alarm kept ringing after the job was cancelled or reassigned whenever the technician had any old "assigned" job, which most do on production. | Only a job assigned in the last 6 hours keeps the alarm going. Tested: assign, then cancel, with 150 old jobs. It stops. |
| No push when a job is cancelled, so a phone with the app closed kept ringing. | The server sends one, and the app takes the alert down. |
| Deleting a job in the office never reached the phone, and left the technician "On Job" for good. | The phone is told at once (seen on your phone), and the technician's status is set as a cancel sets it. |
| Hold, complete, garage, garage-ready and office edits (price, place, time) reached the phone only on the 45-second refresh. | Each one reaches it straight away. |
| Every technician was signed out silently once a week, even mid-job: GPS stopped and jobs stopped ringing. | The sign-in renews itself while the app is used. |
| A technician the office deactivated stayed signed in, Online and on the Live Map. | They are set Offline, their phone stops getting jobs, and the app signs them out. |
| A technician auto-set Offline (phone died, app killed) came back Online the next time they opened the app, even days later. It happened to Sara. | Only within an hour of being set Offline. |
| A job given back to the same technician never rang again. | It rings. |
| A refused step (for example "already en route") left the old button up until the next refresh. | The app re-reads the job at once. |
| Tapping Accept on the alert twice, or after the job was cancelled, gave a false "could not accept". | It counts as accepted, or as gone. |
| Signing out while a job rang left the alarm ringing, with nothing to stop it. | It stops. |
| At "Arrived", Start Job could stay greyed out for good in a covered car park, where GPS is weak. | It can be tapped, and the server still checks the 200 m. |
| An Offline technician who was given a job could not come Online. | Fixed. |
| With a card checkout open, Collect Payment would not open, though the way out was inside it. | It opens. |
| A failed Accept in the "waiting" list showed nothing (emulator run). | The message shows. |
| A "Job reassigned" notice played the whole 36-second alarm, through Do Not Disturb. | It plays a normal notification sound. |
| On Android 7 and 8 the new sound played once and then went silent. | It loops on every version and falls back to the phone's alarm tone if it cannot play. The alarm volume is put back afterwards. |

### Slowness and battery

| Problem | Now |
|---|---|
| Every Activity page sent the technician's own photo 20 times (0.3–3 MB each), and read the whole jobs table. | No photos in the list, plus two new indexes. On production the list is now 13 KB. |
| Every Home or Earnings tap downloaded the home photo inside the balance answer (234 KB for the QA technician, up to several MB for others), then decoded it again on every screen change. | The balance answer is 1 KB. The photo is downloaded once per change (175 KB) and decoded once. |
| Each balance refresh also downloaded the profile picture, for nothing. | Removed. |
| Going Offline did not stop high-accuracy GPS while any job was in the list, so the battery drained all night. | Offline, GPS runs only while a job is under way. |
| Two registrations, session reads and position sends on every reconnect. | One. |
| Directions requests could hang about 5 minutes. | 5-second limit. |

### Branding

The branch still had the Flutter default app icon, the "Sanad RSA By Clicks" logo, and the Clicks "C" on the earnings card. All of them are replaced with the approved Sanad Technician artwork. The Arabic logo shows in Arabic.

## For you to decide

1. **Old open jobs on production.** Read-only count on 28 Nov:
   - M.Q.: 169 open (154 over a week old)
   - O.M.: 140 (136)
   - R.A.: 113 (112)
   - M.A.: 96 (90)
   - The other two have 10 each.
   - Of these, 95 are still "assigned" and were never accepted. A technician with one of those cannot switch Offline in the app.
   - Every active technician shows "On Job", and Resume is refused because of them.
   - The office should close or cancel these jobs. I made no changes to production data.
   - Say if you want a list per technician to work through, or a rule that ignores jobs older than, say, 7 days.
2. **Cancelling a job puts the technician Online.** This holds even if they had gone Offline; we saw it with Sara today. It is an existing rule and was left unchanged.
3. **SkipCash outage.** While SkipCash cannot be reached, a job with an open card checkout cannot be paid by any method. A time limit or an office override would fix it.
4. **The 200 m rule at Start Job.** If the pin is wrong, the technician can only request a hold. A "pin looks wrong, call dispatch" line would help.
5. **Two jobs at once**, and **completing at QAR 0**: still open from 27 Nov.

## Known, not changed this time

- **The app opens over the lock screen.** Anyone pressing power sees the app when it was the last thing open. Fixing this needs a careful phone test of the job alert on a locked phone.
- **Battery while Online and idle.** GPS runs at high accuracy every 4 s, with a wake lock, before any job. A lower setting needs a field test so jobs still ring.
- **Heavy technician records.** The technician record carries all their photos (2–10 MB) and is rewritten on every location update. Moving photos out is a larger server change.
- **Smaller items:**
  - With no connection, location goes over the slower route with no back-off.
  - The balance takes 13 database queries.
  - Start-up steps run one after another.
  - The job screen redraws on each GPS tick.
  - The map runs its own extra location requests.
  - The welcome text says "Just a Click Away".

## Where everything is

- App: worktree `.claude/worktrees/technician-markets`, branch `feat/technician-job-reveal` (commits `7f7cfd3`, `0460b8e`, `b450a4b`, after the sound commit `48a52d1`). Unpushed.
- Server: main folder `clicks-api`, uncommitted, as deployed. New tests: `tests/integration/technician-qa-1128.integration.test.js`.
- Emulator rig and pictures: `docs/investigations/technician-qa-2026-11-27/` (rig `tech-stack5.js`, adds `/stale?n=150`; bundle script `build_aab_tech.sh`).
