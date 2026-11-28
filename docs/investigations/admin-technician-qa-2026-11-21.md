# Admin and technician QA, 21 November 2026

Three problems were reported: an online technician missing from the job form, a customer number that changes, and "Can't install" when a technician updates from the Play Store. This report gives the cause of each as far as it could be proven, then lists the other problems found.

Nothing was fixed, committed or deployed. What was touched on production is listed at the end.

## 1. An online technician is missing from the "Assigned Technician" list

Cause found and measured. Two separate things remove a technician from that list.

### 1a. The list is a copy up to ten minutes old

**Fixed and deployed on 21 November at 16:10 Doha time** (admin server, Railway deployment `a8809c38`; rollback point `148e1294`). Both lists now read status from the database. The same timing test after the deploy: the QA technician showed Online in both lists within 4 seconds and was gone within 3 seconds of going Offline. The rest of this section describes the fault as it was.

The job form does not read who is online from the database. It reads a copy the admin server keeps in memory for ten minutes (`clicks-api/clicks-shared/utils/adminLookups.js:13`, used by `getAssignmentRoster` in `clicks-api/clicks-admin-api/src/controllers/technicianController.js:176`). Technicians go online and offline through the other server, so the copy is never told.

Measured on production with the QA technician only (15:29 to 15:48 Doha time):

| Step | Database and Live Map | Website job form list | Admin phone app list |
|---|---|---|---|
| QA technician goes Online | Online at once | still Offline for 535 seconds (about 9 minutes) | still Offline for 503 seconds |
| QA technician goes Offline | Offline at once | still offered for 612 seconds (about 10 minutes) | still offered for 580 seconds |

The Refresh button beside the field reads the same copy, so pressing it changes nothing.

Why this happens many times a day: technicians do not use the Online switch. In the last 14 days the activity log shows it used 14 times, by a single technician account, and that count includes this test. What happens instead is that the app loses its connection in the background, the server switches the technician Offline after one to two minutes, and switches them back Online when the app reconnects. The server logged 1,067 such connection drops in 14 days, about 76 a day across the fleet. After each one that lasted long enough, the technician is Online again in the database and on the Live Map but stays out of the job form for up to ten minutes.

The reverse is also true: a technician who has gone offline stays in the list for up to ten minutes, and the server does not check the choice (`clicks-api/clicks-shared/services/createJobRecord.js:101`), so a job can be assigned to someone who is offline.

The Live Map had this same fault and was fixed on 13 November by reading the database directly. The job form list was not part of that fix.

### 1b. The list hides technicians who lack the skill for the chosen job type

Once a job type is picked, only technicians whose profile lists that skill are shown (`clicks-interface/src/pages/JobManagement/AddNewJob.jsx:109`, `clicks-admin/lib/features/jobs/new_job_screen.dart:191`). The profiles are uneven. Of the 9 approved technicians on production today:

- Only 3 have Towing and only 2 have Car Wash.
- One technician who was on a job during the check has just three old-style skills, which match only Flat Tire, Mechanical and Gear Box. For the other 13 job types that technician never appears.

On the admin phone app the list shows every online technician first, then shrinks when the job type is chosen and clears the technician already picked.

### What would fix it

- Read status for this list straight from the database, as the Live Map now does. Small server change.
- Have the server refuse, or warn about, a technician who is offline or deactivated.
- Show technicians without the skill greyed out with a note, or bring the skill lists up to date in each profile.

## 2. A customer number that changes after it is entered

Not pinned to one cause. The records rule out the server, and four ways the number can change on screen were found. Which one you are seeing depends on the screen.

### What the records show (last 90 days, read-only)

- 1,974 jobs. 1,927 came from a lead, 19 were typed by hand by an admin, 23 were made in the technician app.
- Every job made from a lead carries exactly the lead's number (1,927 of 1,927). Nothing on the server rewrites a number.
- 3,757 leads. 3,691 hold a normal Qatar mobile number. 43 hold placeholders such as one digit repeated. 3 hold a number that cannot be real, one of them starting with 974.
- Dispatchers corrected a lead's number 4 times between 17 and 19 November, three of them within ten minutes of adding the lead. The edit log does not go back further.
- Technicians saved "edit job details" 322 times and every one changed only the price, so technicians are not changing numbers.

So the number goes wrong on the form, before or during saving, and mostly on leads.

### Ways it changes

| # | Where | What happens | Status |
|---|---|---|---|
| a | Website, every phone box | The box accepts 8 characters. A pasted number that includes the country code is cut to its first 8 characters. `0097455123456` is saved as `+97400974551` and `97455123456` as `+97497455123` with no warning. Other formats (`+974 5512 3456`) leave a short number and an error. Without the limit the same code reads every format correctly. | Reproduced with the website's own code (`clicks-interface/src/components/PhoneInput.jsx:58`). Rare in the records. |
| b | Website and admin phone app, lead and job lists | The server keeps list pages for 20 to 30 seconds and can hand out a page up to two minutes old. Saving does not clear them. After a number is corrected, going back to the list can show the old number for a while. | Checked in code (`leadController.js:134`, `jobController.js:280`). Not seen live. |
| c | Admin phone app, Edit Lead and forms opened from a request | The phone box does not show the saved number. It stays empty while the app holds the old number. | Checked in code (`clicks-admin/lib/core/forms/form_fields.dart:45`). |
| d | Website, Edit Lead | The form is refilled from the saved lead whenever the lead is reloaded, which discards what is being typed. Every save also sends the number from the form, so a form opened before someone else's correction puts the old number back. | Checked in code (`AddNewLead.jsx:121`). No case found in the edit log. |

A fifth possibility is the browser offering a previously typed number as a suggestion. It was not tested.

A related fault in the technician app: the price box on an active job is reset to the saved price whenever the screen redraws, which happens every few seconds, so digits typed there can be lost or mixed (`clicks-technician/lib/features/home/ui/view/active_job_screen.dart:357`).

### What would fix it

- Remove the 8-character limit so the website reads the whole pasted number.
- Clear the cached lists when a lead or job is saved.
- Give the admin phone app's phone box a proper text controller.
- To pin down what you are seeing: note which screen it was (website or phone app, lead or job) and whether the number was typed or pasted.

## 3. "Can't install Sanad Technician" when updating from the Play Store

Most likely cause, not confirmed: the copy on that phone was installed from a file, not from the Play Store.

What was checked:

- Every technician install file on this PC is signed with the upload key (certificate SHA-256 starting `DC:C6:80:57`). That includes version 1.2.2 (15) and three different builds all numbered 1.2.3 (16), dated 16 August, 2 October and 25 October.
- The Play Store signs its copies with Google's own key unless the account was set up to reuse the upload key. Android refuses to replace an app with a copy signed by a different key, and the Play Store reports that as "Can't install".
- Nothing in the app itself blocks an update. Versions 15 and 16 need the same Android version and declare nothing that clashes with the customer, admin, business or partner apps.

What could not be checked from here: what is installed on the phone, and which key the Play Store uses. No phone was connected and there is no Play Console access on this PC.

How to confirm, any one of these:

1. On the phone: Settings, Apps, the technician app, scroll to the bottom. "App installed from Google Play Store" means this is not the cause. Anything else (Files, WhatsApp, Chrome, Package installer) confirms it.
2. In Play Console: Test and release, App integrity, App signing. If the "App signing key certificate" SHA-256 is not the one starting `DC:C6:80:57`, file-installed copies cannot be updated by the Play Store.
3. Connect the phone by USB and the exact refusal can be read while pressing Update.

Fix on an affected phone: uninstall the app, install it from the Play Store, sign in again. From then on hand out the Play link only, never the file.

If the phone turns out to have a Play Store copy, the next suspects are low storage and the Play Store's own cache.

## Other problems found

"Checked" means the code was read here or the behaviour was measured. "Reviewer" means a code reviewer reported it and it has not been checked a second time.

### Admin phone app

| Problem | Effect | Status |
|---|---|---|
| The app's source cannot be built. 15 files are empty, including Edit Job, the heat map and the date helper, and were already empty when first saved to the project on 7 November. No earlier copy exists in the history. The last install file is version 1.0.0 (1) from 15 October. | No fix to this app can be shipped until those files are rebuilt. The installed app may behave differently from the code read here. | Checked |
| Signed out every 8 hours, and on any refused action. The renewal step never runs because the app wipes its sign-in first (`dio_helper.dart:38`). | A half-filled form is lost. | Checked |
| "Mark lead lost" always fails and shows nothing. The app sends `reason`, the server wants `lost_reason`. | Leads cannot be closed as lost. | Checked |
| Jobs filters "Assigned" and "En route" always show nothing. The app sends values the server does not use. | Wrong empty lists. | Checked |
| Call client, Call technician and Open maps probably do nothing on Android 11 and later. The app does not declare that it opens phone or web links. | Dead buttons. | Manifest checked, buttons not run |
| Live updates stop after the first change of screen. New SOS rows, pop-ups and counts freeze until pull to refresh. | Missed SOS on the phone app. | Reviewer |
| A job made from an SOS does not carry the vehicle over, yet make and model are required. | Extra typing, wrong vehicle. | Reviewer |
| A lead made from a service request loses location, booked time and service type. | Wrong lead data. | Reviewer |
| The date picker opens three hours early on a prefilled time, and Done saves that. | Wrong booking time. | Reviewer |
| A lost connection during assign, hold, complete or cancel gives no message. | The dispatcher cannot tell whether it worked. | Reviewer |
| A filter chosen while a list is loading is dropped; a failed "Load more" skips 20 rows. | Wrong rows shown. | Reviewer |

### Technician app

| Problem | Effect | Status |
|---|---|---|
| Price box resets while typing (see section 2). | Wrong price saved. Technicians changed a price 322 times in 90 days. | Checked |
| Saving client or vehicle details with nothing changed clears the customer's signature. | The job cannot be completed until the customer signs again. | Checked |
| "Add job" sends the time without a time zone and the server reads it three hours ahead. | Jobs added after 21:00 land on the next day. | Checked in code |
| "Add job" turns a price it cannot read (for example `1,200`) into 0. | Zero-price job. | Checked |
| Signed out every 7 days with no renewal, possibly mid-job. | Technician drops Offline. | Token life checked, sign-out behaviour reviewer |
| When the server switches a technician Offline there is no sound or message. A closed or sleeping app leaves them believing they are Online. | Missed jobs. | Reviewer |
| After reconnecting, the app can show Offline and stop sending location while the server shows Online. | Frozen pin, alarms ring while the switch says Offline. | Reviewer, depends on timing |
| Sliding to Online during a job can replace "On Job" with "Online". | Dispatch sees a busy technician as free. | Reviewer |
| A cancellation reaches the app only while it is connected, with no push. | Technician keeps driving to a cancelled job. | Reviewer |
| A new job discovered by the app's own check, not by the live message or push, does not ring. | Silent assignment. | Reviewer, depends on timing |
| Cash can be recorded after the customer already paid by card, inside a 45-second window. | Double collection shown. | Reviewer |

### Admin website and server

| Problem | Effect | Status |
|---|---|---|
| A job's details cannot be corrected after creation. The Edit Job form exists but nothing opens it. | A wrong number, name, price or date stays wrong. | Checked |
| A technician who dropped out of the list after Refresh is still submitted. The field shows "Select Technician" but the job is created assigned to them. | Job assigned to someone not chosen. | Checked |
| A new job or lead can be missing from its list for up to about two minutes (see 2b). | Dispatcher may create it twice. | Checked |
| Technician documents never display. The four document fields are excluded from what the server returns. | Applications cannot be reviewed. | Checked |
| Add Technician drops both expiry dates. The form and the server use different field names. | Missing expiry dates. | Checked |
| Technician page "Total Price" and "Total Profit" always show 0. | Wrong figures. | Checked |
| Add Technician also drops every uploaded file. | Missing documents. | Reviewer |
| A job made from an SOS ignores a location the dispatcher typed and keeps the original pin. | Technician sent to the old spot when the customer has moved. | Reviewer. The server does this on purpose unless told otherwise, and the form never tells it. |
| Cancel, hold, complete or reassign switches an Offline technician to Online for a minute or two. | Offline technician offered for jobs. | Reviewer |
| Searching by the job number shown in the list finds nothing; name search matches only the start of the name. | Jobs hard to find. | Reviewer |
| Edit Technician: licence uploads fail, a new photo is dropped, an expiry date is saved one day early. | Wrong technician data. | Reviewer |
| Two dispatchers converting the same lead at once create two jobs. | Duplicate job. | Reviewer |
| After a vehicle is assigned, the technician list shows the old vehicle for up to ten minutes. | Wrong vehicle shown. | Reviewer |

## What was run

| Check | Result |
|---|---|
| Server test suite, main folder | 573 of 573 pass, 70 suites |
| Technician app code check | No errors, 11 notices |
| Technician app tests | 11 pass. One test file is empty and fails to load (`test/job_payload_test.dart`). |
| Admin phone app code check | 16 errors, all from the empty files |
| Admin phone app tests | 7 pass, 3 test files fail to load |
| Live technician lists against the database | 5 rounds over 3 minutes, then the timing test in section 1 |
| Production records | Counts and masked shapes only (jobs, leads, edit log, technician activity) |
| Three code reviews | Admin website, admin phone app, technician app |

One more empty file was found on the server side: `clicks-api/clicks-shared/utils/customerPhone.test.js`.

## Not done

- Nothing was run on a phone.
- The website was not driven in a browser, and its own build and lint were not run.
- No QA job was created and taken through its full life on production.
- The Play Console could not be opened.

## What was touched on production

- The QA technician account was switched Online five times and Offline once between 15:29 and 15:38 Doha time, and ended Offline as it started. The server switched it Offline by itself four times in between, because no app was connected.
- The QA admin account signed in to read lists.
- The database was read for counts. Nothing was written.
