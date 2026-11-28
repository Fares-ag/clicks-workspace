# Technician app: full QA before the next version

22 November 2026. Run on the fixed build (1.2.4 (17), branch `fix/technician-price-payment`). After this report you asked for all of it to be fixed; the result is in "Fix status" just below. The findings further down are as they were found. Nothing was deployed, nothing was pushed, and no production data was changed.

## Fix status

App fixes are on the unpushed branch `fix/technician-price-payment` (working copy `.claude/worktrees/tech-fixes`, latest commit `a24c4cf`). No technician has them until a new app version is released. Server rules for job stages, payment and technician status are unchanged.

- **Fixed:** all 45 faults, plus 5 smaller ones from the earlier price report. The last five were done in a second pass, described in "Second pass" below.
- **Server code was changed in the second pass**, in the main folder, which is what gets deployed. Those changes are not live. They go live with the next server deploy from the main folder, whoever runs it.
- **Tests:** app 181 pass (11 before any of this work); server 592 pass, 12 of them new.

### Second pass: the five that were left

| Fault | What was done | Where | Checked by |
|---|---|---|---|
| Earnings days cut at 03:00 Qatar time | Days, weeks and months on the Earnings screen now turn over at midnight in Qatar | Server | Server tests |
| "Total Earnings" counted unpaid and refunded jobs and left out repair lines | One rule for every earnings figure: completed jobs that are paid (or partly refunded), at the job price plus repair lines, less anything refunded. A job counts on the day it was paid | Server | Server tests |
| Notifications list and bell always empty | The server records a line when a job is assigned, cancelled, or given to another technician, and the three list requests are real. The app shows the time on each line and clears the bell dot once the list is opened | Server and app | Server tests, app test |
| Alarm volume boost when the app is closed | The boost is now a small Android plugin that also runs when a push raises the alert | App | Plugin compiles; not run on a phone |
| Sign-out after an expired session left the push registration | The phone drops its push address on every sign-out, forced ones included, so a signed-out phone receives no job alerts | App | Code only; needs a phone |
| No clear message when the server refuses a photo | Sign-up answers "too large" (413) or "file type not accepted" (400) with a reason | Server | Server tests |

Things to know before the server changes go live:

- **Technicians will see lower figures.** Home "Balance" and Earnings "Total Earnings" show the same number. Today it counts every completed job at its job price, paid or not. After the deploy it counts paid jobs only. Technicians with many completed, unpaid jobs will see the number drop.
- **Weekly online hours still turn over at 03:00 on Sunday.** They are stored per week on the old boundary; changing that means converting stored data, so it was left.
- **Past notifications are not filled in.** The list starts from the deploy.
- A new database index for the list is built by `scripts/sync-indexes.js`, not automatically.
- Server files changed: `clicks-shared/utils/qatarCalendar.js` (new), `clicks-shared/models/Notification.js`, and in `clicks-customer-tech-api/src`: `controllers/technicianController.js`, `controllers/notificationController.js`, `routes/notificationRoutes.js`, `routes/technicianRoutes.js`, `middleware/upload.js`, `services/notificationRecordService.js`, `services/sosSocketService.js`. Tests: `tests/integration/technician-dashboard-earnings` and `technician-notifications`.
- The app with the new plugin has not been built into an installable file: the disk had under 3 GB free. Only the plugin itself was compiled.

How each fix was checked:

| Label | Meaning |
|---|---|
| Run | Seen working on the emulator on the final build |
| Test | Covered by an automated test |
| Code | Changed and compiled, not exercised: needs a real phone or a push |

### Blockers

| # | Fault | Status | Checked |
|---|---|---|---|
| 1 | Store bundle built without the push key | Fixed | Run |
| 2 | Background alert broke without Do Not Disturb access | Fixed: the alert no longer asks for that access; the setup sheet does | Code (the push path needs a real phone) |
| 3 | Sign-up failed with a photo over 5 MB | Fixed: photos are shrunk when picked, and one still over 2 MB is refused with a clear message | Test |
| 4 | A card-paid job could be recorded as cash | Fixed: the app reads the server's answer and says "already paid by card, do not collect it again" | Test |

### Alerts

| # | Fault | Status | Checked |
|---|---|---|---|
| 5 | Background job over the live connection: sound only | Fixed: the alert is posted too ([screenshot](technician-app-qa-2026-11-22/after-fixes/background-alert-with-accept.png)) | Run |
| 6 | Accepting one job silenced another waiting job | Fixed | Run |
| 7 | The alert's Accept Job button did nothing | Fixed: accepted a job from the alert | Run |
| 8 | A background alarm could not be stopped from the app | Fixed | Code |
| 9 | New job while a job screen is open: alarm with nothing on screen | Fixed: "New job waiting" strip ([screenshot](technician-app-qa-2026-11-22/after-fixes/job-screen-new-job-waiting.png)) | Run, Test |
| 10 | Returning to the app accepted a job nobody tapped | Fixed | Code |
| 11 | A slow refresh could silence a new job | Fixed | Code |

### Jobs on screen

| # | Fault | Status | Checked |
|---|---|---|---|
| 12 | Office cancels the job on screen | Fixed: the screen closes with "This job was cancelled." ([screenshot](technician-app-qa-2026-11-22/after-fixes/office-cancelled-notice.png)) | Run, Test |
| 13 | Office reassigns the job on screen | Fixed: same, "The office gave this job to another technician." | Test |
| 14 | No way back to a job from Home | Fixed: "Job in progress, Continue" ([screenshot](technician-app-qa-2026-11-22/after-fixes/home-continue-job.png)) | Run, Test |
| 15 | Job the office completed unpaid | Fixed: Collect Payment is offered and closes the job ([before payment](technician-app-qa-2026-11-22/after-fixes/office-closed-job-collect-payment.png), [after](technician-app-qa-2026-11-22/after-fixes/payment-recorded-job-closed.png)) | Run |
| 16 | Empty job screen after "Job completed" | Fixed: back to Home | Run |
| 17 | Accepting a second job moved the active job | Fixed | Code |
| 18 | Home and Activity lagging 45 seconds | Fixed: Offline was available straight after completing | Run, Test |
| 19 | Two jobs waiting, one banner | Fixed: "+1 more job waiting, View all" | Run |

### Staying online

| # | Fault | Status | Checked |
|---|---|---|---|
| 20 | Back on Home dropped the connection | Fixed: the app goes to the background and stays connected | Run |
| 21 | Location that failed was never restarted | Fixed | Code |
| 22 | Precise location off, or poor GPS, with no message | Fixed as a warning on Home; which fixes are accurate enough to send is unchanged | Code |
| 23 | Setup sheet repeating | Fixed: "Not now" holds for a day; returning from Settings no longer reopens it | Run (the day's hold), Code (the rest) |
| 24 | Reconnecting stopped after a long outage | Fixed | Code |

### Account

| # | Fault | Status | Checked |
|---|---|---|---|
| 25 | Wrong password cleared the form | Fixed ([screenshot](technician-app-qa-2026-11-22/after-fixes/wrong-password-form-kept.png)) | Run, Test |
| 26 | Pending and Rejected applicants locked in | Fixed: Sign out, full reason, what happens next ([screenshot](technician-app-qa-2026-11-22/after-fixes/rejected-with-sign-out.png)) | Run, Test |
| 27 | Back button threw away a sign-up or reset | Fixed | Test |
| 28 | "Send Again" did nothing | Fixed: real countdown and resend | Test |

### The rest

| Fault | Status | Checked |
|---|---|---|
| Arabic phones: mirrored layout under English text; Language setting did nothing | Fixed by running the app in English, left to right, on any phone. This is not a translation | Test |
| Activity: older jobs missing, failed load shown as "no jobs" | Fixed | Code |
| Earnings showed old figures until pulled down | Fixed | Code |
| Email, name and phone boxes changed what was typed | Fixed | Test |
| App still called "Clicks Technician" | Fixed: Sanad Technician | Run |
| "Got Location successfully" message | Removed | Test |
| Edit sheets lost the typing on a failed save | Fixed | Code |
| Start Job with no spinner; old error shown after success | Fixed | Code |
| Add job made a duplicate when the reply was lost | Fixed | Code |
| Technical or wrong failure messages | Fixed | Test |
| Pasted phone numbers cut; codes in Arabic digits refused | Fixed | Test |
| Push token sent once with no retry | Fixed | Code |
| Full-screen alert permission never requested | Fixed: checked in the setup sheet on Android 14 and later | Code |
| Signing out on a weak connection could hang | Fixed: time limits added. A forced sign-out after an expired session still leaves the push registration on the server | Code |

From the earlier price report, also fixed: Add job time three hours ahead; Add job price read as 0; job screen top bar in the middle of the map; action button and price box out of view; Complete Job looking active when it was not ([screenshot](technician-app-qa-2026-11-22/after-fixes/arrived-price-and-start-in-view.png)).

### Not fixed (as it stood after the first pass; all five are now done, see "Second pass" above)

| Fault | Why |
|---|---|
| Earnings days cut at 03:00 Qatar time | Server code. The live server's code is uncommitted in the main folder, so a change there needs your word and a deploy |
| "Total Earnings" counts unpaid and refunded jobs and leaves out repair lines | Server code, and what the figure should mean is your decision |
| Notifications list and bell always empty | The server stores no notifications for technicians, so there is nothing to list. This needs building, or the bell removing |
| Alarm volume boost in the background | Needs native Android code that runs outside the app's screen; not attempted |
| A clear message when the server refuses an upload | Server code. The app-side fix makes it unlikely to be reached |

### What still needs a real phone

- Fixes 2 and 8 run only when a push arrives, and the local test server cannot send one.
- The alarm sound itself, the lock screen, Do Not Disturb, battery use.
- A Play-installed copy on an older and a small phone.

## Verdict (before the fixes)

The app is not ready to be called stable. The normal path works: sign in, accept, drive, arrive, price, pay, sign, complete. The faults are around that path: missed or broken job alerts, jobs that vanish or swap on screen with no message, no way back to a job from Home, and a sign-up that fails with ordinary photos.

- 4 faults I rate as blockers (one already fixed on the branch).
- 29 major faults (24 in the tables below, 5 in less-used parts).
- 12 minor faults.

## How each fault was checked

| Label | Meaning |
|---|---|
| Run | Reproduced on the emulator against a local test server |
| Records | Seen in production records (read-only) |
| Code | Read in the app and the server code by a reviewer, lines traced; not run |
| Phone | Needs a real phone to confirm |

Three reviewers read the app's 20,000 lines in parallel, each against the server code. I then ran the checks I could on the emulator.

## Blockers

| # | Fault | What the technician gets | Checked |
|---|---|---|---|
| 1 | The Play Store bundle was built without the push key | The phone registers for no push alerts: with the app closed, no job alert arrives | Run (build without the key: no push token; with it: token registered), Records. Fixed on the branch |
| 2 | The background alert breaks when "Do Not Disturb access" was not granted | Only a single short notification sound. No repeating alarm, no full-screen alert, no Accept button, silent under Do Not Disturb. Tapping it opens Android settings instead of the job | Code, Phone |
| 3 | Sign-up fails when any document photo is over 5 MB | After a long upload: "Registration failed". Nothing says a photo is too large, and retrying repeats it. Modern phone cameras produce 3 to 12 MB | Code |
| 4 | A job the customer already paid by card can be recorded by the technician as cash | For up to 45 seconds the app still shows Collect Payment; choosing Cash shows "paid by cash" and the technician may take cash for a paid job | Code |

Fault 2 matters more once fault 1 is fixed: push alerts will start working for Play-installed phones for the first time, and this is the path they take.

## Major faults

### Job alerts

| # | Fault | What the technician gets | Checked |
|---|---|---|---|
| 5 | App in the background, new job arrives over the live connection | The alarm rings but nothing appears on screen or in the notification list | Run |
| 6 | Accepting one job silences the alarm for another job still waiting | The second job sits unaccepted with no sound | Run |
| 7 | The "Accept Job" button on the alert is not wired up | Tapping it does nothing | Run (the app has no receiver registered for it) |
| 8 | An alarm started in the background cannot be stopped from the app | The tone keeps looping after Accept until the app is force-closed | Code, Phone |
| 9 | A new job arriving while a job screen is open | The alarm rings with nothing on screen; Accept is on Home, underneath | Code |
| 10 | Returning to the app can accept the waiting job without a tap | The banner vanishes, the job is Accepted, the customer is told, and no job screen opens | Code, Phone |
| 11 | A slow refresh can silence a new job's alarm and block later alerts for it | The alarm rings for a moment and stops; the job appears silently later. Rare | Code |

### Jobs on screen

| # | Fault | What the technician gets | Checked |
|---|---|---|---|
| 12 | The office cancels the job on screen | No message. The screen silently shows another job, with a different customer and price ([screenshot](technician-app-qa-2026-11-22/03-office-cancelled-job-screen-swapped.png)) | Run |
| 13 | The office reassigns the job on screen | No message. An empty "Active Job" screen with "Customer location missing" ([screenshot](technician-app-qa-2026-11-22/04-office-reassigned-empty-screen.png)) | Run |
| 14 | Home has no way back to a job in progress | After pressing back or reopening the app, Home says "Online, waiting for jobs". The job is only reachable through Activity, then view details ([screenshot](technician-app-qa-2026-11-22/05-home-during-a-job.png)) | Run |
| 15 | A job the office completes while unpaid | "Job Completed" with no payment button; "Continue to payment" leads to the same dead screen; Offline is refused. Production holds up to 82 such jobs per technician | Code, Records |
| 16 | After "Job completed", the screen underneath is an empty job screen | It looks as if the completion failed, then fills with the next job within 45 seconds | Code |
| 17 | Accepting a second job from Home while busy switches the active job | The first customer's live map stops receiving the technician's position | Code |
| 18 | Home and Activity lag up to 45 seconds behind an action | After the last job, Offline is refused with "Finish your active job"; a job just accepted still shows as waiting | Code |
| 19 | Two jobs waiting | Home shows one banner, the newest; nothing says there are two | Run |

### Staying online and sharing location

| # | Fault | What the technician gets | Checked |
|---|---|---|---|
| 20 | The phone's Back button on Home closes the app's live connection | The technician thinks the app is in the background. The server logged the connection lost 45 seconds later; by the server code a technician with no job is then switched Offline | Run, Code |
| 21 | Location that fails at start is never restarted | Pin frozen on the Live Map, no warning, until Offline then Online or a restart | Code |
| 22 | "Precise location" off, or only poor GPS fixes | Looks Online, nothing is sent, Start Job stays disabled, no message | Code, Phone |
| 23 | The setup sheet repeats | It reappears on every app start after "Not now" ([screenshot](technician-app-qa-2026-11-22/06-setup-sheet-every-start.png)); the location step can loop into Settings; with notifications refused twice the technician cannot go Online | Run (reappears), Code (loops) |
| 24 | After a long signal loss the app stops trying to reconnect | Still Offline when signal returns, until the app is opened | Code |

### Account

| # | Fault | What the technician gets | Checked |
|---|---|---|---|
| 25 | A wrong password clears the sign-in form | Phone and password both blank ([screenshot](technician-app-qa-2026-11-22/07-wrong-password-form-cleared.png)) | Run |
| 26 | Pending and Rejected applicants are locked on the status screen | No sign-out, no re-apply, no contact; a long rejection reason is cut off ([pending](technician-app-qa-2026-11-22/01-pending-no-way-out.png), [rejected](technician-app-qa-2026-11-22/02-rejected-reason-cut-off.png)) | Run |
| 27 | The phone's Back button throws away a sign-up or password reset in progress | Back to sign-in; number, name, password and photos are gone | Code |
| 28 | "Send Again" for the code does nothing, and the countdown is fixed text | "55 seconds remaining" forever | Code |

Also major, in less-used parts (all Code): Arabic phones get a mirrored layout with English text and the Language setting changes nothing; older jobs can look missing in Activity and a failed load looks like "no jobs"; Earnings shows old figures until pulled down and cuts days at 03:00 Qatar time; "Total Earnings" counts unpaid and refunded jobs and leaves out repair lines; email, name and phone fields silently change what was typed.

## Minor faults

- Notifications list and bell are always empty: the server returns a fixed empty list (Code).
- The app is still called "Clicks Technician" by Android, in the permission dialogs and the location notification (Run).
- "Got Location successfully" appears as a message on the sign-in screen (Run).
- Client and vehicle edit sheets close and lose the typing when a save fails (Code).
- Start Job shows no spinner while waiting for GPS, and can show an old error after it succeeds (Code).
- Add job creates a duplicate when the reply is lost, and the technician cannot remove it (Code).
- Signing out on a weak connection can leave job alerts pointed at that phone (Code).
- Wrong or technical messages on failure, for example "Cannot reach API. Check API_BASE_URL / network." (Code).
- Pasted phone numbers are cut; codes typed in Arabic digits are refused (Code).
- Alarm volume boost does nothing in the background (Code).
- The push token is sent once per app start with no retry (Code).
- Full-screen alert permission is never requested on Android 14 and later (Run: not granted on the emulator).

## What held up

- Three fast taps on a 6-second-slow server recorded one action, not three.
- With the server failing, the action is undone and "Service unavailable" is shown ([screenshot](technician-app-qa-2026-11-22/08-server-down-message.png)).
- Closing the app mid-job and reopening it keeps the job at the right stage.
- App and server agree on the path, method and field names of every call checked.

## Speed

| Measure | Result | Note |
|---|---|---|
| Cold start to first screen | 1.6 to 1.8 s | Test build on the emulator; a release build is faster |
| Server calls while idle | 5 in two minutes | 3 location, 2 refresh; light |
| Memory | Not judged | Only a test build was measured |
| Battery | Not measured | Needs a real phone |

Reviewers' observations, not measured:

- GPS runs at high accuracy every 4 seconds for the whole shift, idle included, with the phone kept awake.
- Every reconnect does its work twice (register, refresh, position), and the 12-second heartbeat sends the same point twice.
- The whole job screen, map included, redraws on every refresh and every location tick.
- Each Home refresh downloads the profile for a field the server does not send; with a photo stored in the database this is megabytes.
- Opening Earnings or Activity fires the same request twice.

## Not covered

- A real phone (the plan's last stage): alarm sound, lock screen, Do Not Disturb, battery, a Play-installed copy.
- Push delivery itself: the local test server cannot send pushes for the technician app.
- Sign-up and password reset were read, not run. Add job, hold request, receipts and profile edits were not run.
- Small screens, large text, Arabic phone language, older Android versions, GPS off.
- iPhone.

## Suggested order of fixes

1. **Alerts** (faults 2, 5 to 11, and the minor alert items). This is the app's main job, and fault 2 goes live with the push fix.
2. **Jobs on screen** (12 to 19): tell the technician when a job is cancelled or reassigned, add "Continue job" to Home, handle the completed-but-unpaid job, read the real payment method (fault 4).
3. **Staying online** (20 to 24).
4. **Account** (3, 25 to 28).
5. **The rest**: Earnings figures, Activity paging, language, notifications list, wording.

The first two groups are what I would not release without.
