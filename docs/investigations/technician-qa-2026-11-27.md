# Technician app: full QA, 27 November 2026

Asked for by the owner after the "no map before Start En Route" correction: "run a full QA on technician to ensure it's flawless and always works".

## Where things stand

- **App:** branch `feat/technician-job-reveal`, version 1.2.5 (18), local commits only. 264 automatic tests pass. All 48 screens draw without layout faults in English and in Arabic.
- **Server:** fixes are in the main folder, **not deployed**. The whole server suite passes (949 tests; one contact-form test fails now and then in a full run and passes on its own, as before this work).
- **On the owner's phone:** the 1.2.5 test build (see the end of this page).
- **Not done by me:** a full job on a real phone with this build, and anything on an iPhone.

## How it was tested

1. **Four independent code reviews**, each reading one area without being told what to expect: the job from alert to completion; alerts, connection, location and start-up; Arabic and the account screens; the server routes the app calls.
2. **A full job on an Android emulator** against a private copy of the server on this PC (nothing touched production): new job alert, accept, Start En Route, driving the GPS to the customer, arrival, start, hold and resume, price change, cash payment, signature, completion in a different place, Activity. Run twice: before the fixes to find faults, after them to confirm.
3. **Fault conditions on the emulator:** a 6-second connection, a server that fails every request, the app closed and reopened mid-job, language changed mid-job.
4. **Automatic tests** for every fix, so none can come back unnoticed.

## What was found and fixed

### The rules you asked for (place hidden until Start En Route, price until arrival)

| Fault | Now |
|---|---|
| A job the technician added themselves was hidden like an office job after the first refresh (place, price, map), and GPS arrival ran on it. | It stays their own; nothing is hidden. |
| On a slow connection the map, address and Navigate showed while Start En Route was still waiting for the server; the price showed while "I've Arrived" was waiting. | Nothing shows until the server has agreed. |
| Repair lines in Activity details (for example an inspection fee) showed their price before arrival. | They follow the price rule. |
| Start En Route opened an outside maps app. | It stays in the app. Navigate is still there for those who want it. |
| Before Start En Route the job screen showed a map of the technician's own position. | No map at all until Start En Route. |

### Arrival by GPS

| Fault | Now |
|---|---|
| With no signal at the customer's place, the app tried again every few seconds without end: the screen flicked between En route and Arrived and a red error kept appearing. | A failed try waits (30 s, then 60 s, and so on), stops after four, shows no error. The button always works. Confirmed on the emulator: no errors while the server was down, arrival marked by itself when it came back. |
| One GPS reading could count twice, so a single reading near the pin could mark arrival. | Readings are counted by the time they were measured. A reading with no speed has to stay 15 seconds. |
| An address such as "Villa 12, 45 St" could be read as a map position. | Only a real pair of coordinates is. |

### The map and the drive

| Fault | Now |
|---|---|
| The map never showed the technician and the customer together; it stayed on the technician. Three camera moves were sent in a row and each cancelled the one before. | One move. The whole drive is in view, clear of the job sheet and the buttons. |
| A technician who accepted and set off within seconds had no pin for 45 seconds: "Could not locate customer", and no GPS arrival. | The job is read in full the moment it arrives. |
| The "centre on me" button sat behind the job sheet. | Both round buttons are above it. |
| The Location card showed numbers (25.2854, 51.531) when the job had an address. | It shows the address. |
| The drive time was worked out once and never again. | It is kept up to date, and redone from the pin once the pin is known. |

### Jobs and lists

| Fault | Now |
|---|---|
| **Seen by the owner during the run:** a job just completed still read "In progress" in Activity. Opening Activity reloaded the list and asked for older jobs at the same moment, and the second request cancelled the first one's answer. | Fixed; confirmed on the emulator. This also explains stale statuses in Activity in general, on the app technicians have today. |
| A held job could not be opened from Activity, and its card said to contact dispatch. | It opens; the card says to open it to resume. |
| Resume could look undone for up to 45 seconds. | Fixed. |
| An answer for one job could be written onto another job the technician had opened meanwhile. | Each answer goes to the job it was asked for. |
| The office's approval or refusal of a hold reached the app up to 45 seconds later. | Within seconds (needs the server part deployed). |
| With the app closed, the alert for a job given to someone else stayed on the phone, still offering Accept. | It is taken down. |

### Arabic

| Fault | Now |
|---|---|
| Changing the language did not rewrite the screens already open, stayed on the Language page, and said it "takes you back to Home". | Every open screen is rewritten at once and the app returns to Settings. The job in hand, the connection and location are untouched. Confirmed mid-job on the emulator. |
| Signing out lost the chosen language. | It is kept. |
| With the app closed, the new-job alert followed the phone's language, not the app's. | It follows the app's. |
| A Job ID typed on an Arabic keyboard was stored in Arabic digits, so the office's search for 4821 would not find it. The same for plate, VIN and year (a year in Arabic digits was dropped without a word). | Stored with Western digits. A Job ID is always shown with its own digits. |
| Nine wording faults: two different words each for Start Job, Complete and payment; counts that read wrong for 2 and for 11 or more; Fawran written as the word "immediately" on receipts; and others. | One wording each. Still not reviewed by an Arabic speaker at Sanad. |
| Add Job: job types in English; phone, year, plate, VIN and price typed in the wrong direction; raw English error text. | Fixed. |

### Forms

| Fault | Now |
|---|---|
| Make and model: choosing "Camry" and then retyping "Corolla" saved Camry. | What the box says is what is saved. |
| Sign-in with an empty phone box said "Please enter 11111111". | "Please enter your mobile number". |
| Sign-up step 3 did not recheck when the name boxes changed; spaces passed as a name. | Fixed. |
| Activity details rounded money (150.50 shown as 151). | Shown as it is. |

### Server (in the main folder, not deployed)

| Fault | Now |
|---|---|
| If the office cancelled or reassigned a job in the instant a technician tapped a step, the technician's step overwrote it: a cancelled job came back as "Arrived". | A step is written only if the job is still as the technician saw it; otherwise the app is told the office has just changed the job. |
| Taking a job off hold was never written to the technician's log. | It is. |
| Junk positions (0,0 and the like) could be stored as where a job was done. | Only a real position is kept. |
| A failure after a job was resumed told the app it had failed, though it had not. | Fixed. |
| A broken job id answered with the database's own error text. | A plain "could not be found". |
| The list of jobs the app reads did not say who created a job, nor the stage a held job returns to. | It does. |
| The new-job event carried the address without the pin. | It carries both. |

## For you to decide

1. **Deploy the server part** when you are ready. Until then, on production: the hold decision still takes up to 45 seconds to reach the app, and the cancel-versus-step fault above is still open.
2. **Two jobs at once.** A technician with a job in hand can still accept or add another. Only Resume refuses while they are busy. The existing rules and tests allow this on purpose. Say if you want it closed.
3. **Completing at QAR 0.** A technician can set the price to 0, take a signature and complete; the job is then marked paid as "waived" with no approval. A price change also does not ask for a new signature. First raised on 22 November; still your call.
4. **The hiding is in the app only.** The server still sends the place and the price to the phone from the moment a job is assigned. Hiding them on the server needs every technician on this build first.
5. **Plates made only of digits are shown in Arabic digits** in the Arabic app. Say if they should stay Western like the Job ID.

## Known and left as it is

- Two new jobs arriving seconds apart: the alert on screen changes to the newer one, and Accept takes that one. The other waits in the list.
- Accepting a second job from Activity while busy moves the screen to the new job.
- A job that disappears through a routine refresh (not through the live cancel or reassign event) closes its screen with no message.
- Contact Us and the "rejected" screen say to call support but show no number.
- The language can only be changed after sign-in; before that the app follows the phone.
- Sign-up: if Android closes the app while the camera is open, the form starts again.
- The home photo has no size limit on upload.
- The big Arabic welcome headline is lighter than the English one (the app's font has no Arabic letters; the phone's is used). Adding an Arabic font to the app would fix it.
- The logo on this branch still says "By Clicks", and the earnings card shows the Clicks mark. The newer logo work lives on another branch.
- Repairs have no upper limit on price or quantity; a fully refunded job still counts as paid.

## Not covered

- A full job on a real phone with this build. The ringing alert with the app closed was last proven on a phone on 23 November; this build changes only its wording and language.
- Sign-up and password reset end to end on a device (covered by automatic tests only).
- iPhone.
- Battery use, and Android versions older than the emulator's (Android 15).

## Where everything is

- App: worktree `.claude/worktrees/technician-markets`, branch `feat/technician-job-reveal`.
- Server changes: main folder, `clicks-api` (uncommitted). New test file `tests/integration/technician-job-solid.integration.test.js`.
- The emulator rig, scripts and screenshots: `docs/investigations/technician-qa-2026-11-27/`. Working notes with file and line for every finding: `qa-findings.md` in that folder.
