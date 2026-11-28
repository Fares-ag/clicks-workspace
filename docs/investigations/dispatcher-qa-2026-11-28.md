# Job Dispatcher QA, 28 November 2026

A full QA of the "Job Dispatcher" role on the admin website: every page a dispatcher can open, every button on it, and what the technician and the customer receive as a result.

## How it was done

- **Code under test.** The main folder's server and website code. This is what production runs: the other session deployed both servers from the main folder at about 17:15 today. Nothing ran against production and nothing was changed in the code.
- **A local copy of the whole system.** Both servers ran on a throwaway database with sample Qatar data:
  - six technicians: online, offline, busy, a pending applicant and a deactivated one;
  - five customers with cars;
  - two dispatchers;
  - ten days of past jobs.
- **Simulated apps.** Technician and customer apps were played by scripts over the real live connections, so I could see every alert they received.
- **Real browsers.** The website ran in Chrome, signed in as dispatcher Yousef Karim, and a second dispatcher, Mariam Saleh, was used for clashes. A production build was used for the Live Map.
- **Code review.** Four reviewers read the code of the dispatcher's areas in parallel: jobs; SOS and bookings; leads, clients and tickets; map, technicians, vehicles and permissions. Their strongest claims were then re-run in the browser.

Evidence is in `dispatcher-qa-2026-11-28/`: screenshots in `shots/`, the rig in `stack.js`, `browser.mjs`, `b.sh` and `prelude.js`, and the server log in `stack.log`.

**What the labels mean:**
- **Seen:** reproduced on the local copy.
- **Code:** found by reading the code, not run.
- **Live:** checked on the live site.

## Summary

| | Seen | Code only |
|---|---|---|
| Blockers | 1 | 0 |
| Major | 21 | 8 |
| Minor | 10 | about 25 |

The core flow works:
- Call → lead → job → technician alert → technician steps shown live → hold request → reassign → complete.
- An SOS reaches every dispatcher with a popup and a sound.
- Two dispatchers clashing on the same job, hold request or lead were refused cleanly every time I tried.

The faults cluster in six areas:
1. Money on "Mark as completed".
2. What the dispatcher is *not* told: completion, escalations, a missing sound file.
3. SOS claims timing out under a working dispatcher.
4. App bookings that cannot become jobs cleanly.
5. Support tickets, which do not work at all.
6. A dispatcher holding admin powers over technicians.

---

## Blocker

### 1. Support Tickets does not work: the list is always empty and a ticket never opens (Seen)

**What happens:**
- With two open tickets on the server, `/support-tickets` says "No records found".
- Opening a ticket directly says "Ticket not found or failed to load".
- There is no reply box.
- Status and notes changes go to an address that does not exist.

No customer complaint can be seen or answered from the website, by any role.

**Cause:**
- The server's ticket answers were rewritten on 7 November (`{tickets,total}` and `{ticket}`, and `PATCH`).
- The website still reads the old shape (`requests`, `request`, `PUT`).

Files: `clicks-interface/src/pages/SupportTickets/SupportTickets.jsx:56-57`, `TicketDetails.jsx:42, 70-93`, `store/supportTicketApi.js:18-24`.

Shots: 26, 27.

---

## Major: seen on the local copy

### 2. "Mark as completed" on an unpaid job puts the bill on the technician's cash balance (Seen)

A dispatcher marked a QAR 150 job completed. The technician had never accepted it and collected nothing. Omar's cash balance went to QAR 150, so finance now shows him holding QAR 150 he never took.

If the job has no price, the same button records it as **paid, method "waived", QAR 0**, and the customer is told the job is completed.

The dialog says "Payment and signature are not required for admin completion". The button is offered from Pending onwards, even before a technician accepts.

**Cause:**
- The admin completion skips the paid-first rule the technician app has.
- The technician credit treats "no payment method" as cash.

Files: `clicks-admin-api/src/controllers/jobController.js:1432`, `clicks-shared/services/technicianCredit.js`.

Shots: 19, 20.

### 3. When a technician completes or takes payment, the dispatcher's screen is not updated (Seen)

The technician finished a job: price, cash, signature, complete. The dispatcher's open job page kept showing "In progress" for over 40 seconds, and was still showing it when I stopped watching. It also kept offering Cancel, Put on hold and Mark as completed.

Accept, en route, arrive, start and resume do update the page live.

**Cause:** the technician API's complete and payment handlers never send the "job status changed" event to the admin site. Only en route, arrive, start, resume and garage do.

File: `clicks-customer-tech-api/src/controllers/jobController.js` (`markCompleted`, `confirmPayment`).

Shot: 17.

### 4. SOS jobs ignore the location the dispatcher types (Seen)

The customer said they had moved, and the dispatcher typed the new place (Lusail) on the SOS job form. The job, its map link and the technician's alert all used the original SOS pin (Duhail). The typed text was kept only as a label.

**Cause:** the server keeps the SOS pin unless the form sends `use_typed_location`, and the website never sends it.

File: `clicks-shared/services/createJobRecord.js:218-233`.

### 5. An SOS claim is taken away after 5 minutes while the dispatcher is still on the form (Seen)

1. Dispatcher 2 clicked "Create job" on an SOS at 16:58:52 and stayed on the job form.
2. At 17:03:54 the server released the claim. In the same sweep it raised the SOS to **level 2 (on-call SMS: "no dispatcher")**, though it had been answered within seconds.
3. Dispatcher 1 pressed "Take next oldest" and was handed the same SOS.
4. Dispatcher 2's "Add Job" then failed with "Another dispatcher holds this SOS".

Two dispatchers were now working the same customer, and dispatcher 2's form was lost.

**Cause:**
- The release clock runs from the first claim and nothing renews it.
- The website ignores the release event (see 6).

Files: `clicks-shared/services/sosEscalation.js:188-221, 304-307`.

Shots: 33-35.

### 6. SOS escalations and claim releases make no sound and no popup (Seen)

An SOS left waiting escalated to level 1 ("still waiting") at 2 minutes and to level 2 (on-call) at 5. A claimed SOS was released back to the queue.

The dispatcher's screen played nothing and showed nothing:
- The inbox list did not change: the released SOS was missing, and "Pending 0" showed beside a pending row.
- The L1/L2 badges appeared only after a manual Refresh.
- The events appear only as silent rows in the bell.

**Cause:** the server sends `sosEscalated`, `sosClaimReleased` and `jobNeedsRedispatch`, but the website does not listen for them.

File: `clicks-interface/src/components/AdminLayout.jsx:152-318`.

Shot: 32, bell list.

### 7. The alert sound file is missing on the live site (Live)

`https://admin.clicks.qa/notification.mp3` returns a web page (HTML, 615 bytes), not a sound. The file is not in the website's `public` folder.

Every SOS or booking alert therefore falls back to a 0.45-second beep.

**Code:** the fallback sound starts muted and stays silent after a page reload until someone clicks the page.

File: `clicks-interface/src/utils/notificationSound.js:44-52`.

### 8. An SOS popup waits behind any other open popup (Seen)

A technician's hold request popup was on screen. An SOS then arrived: the screen kept the hold request, with "+1 more notification waiting in queue". The SOS showed only after the hold request was dismissed.

There is one first-come queue for all alert types.

File: `AdminLayout.jsx:77, 152-160, 484-536`.

Shot: 46.

### 9. "Open lead" on the new-booking popup always fails (Seen)

It opens a blank "Add New Lead" form. Saving gives "A lead already exists for this service request". The page also runs into a render loop ("Maximum update depth exceeded" in `AddNewLead`).

The dispatcher has to go to Service Requests to find the real lead.

**Cause:** the popup's data is built before the lead exists, so it carries no lead id.

Files: `clicks-customer-tech-api/src/controllers/serviceRequestController.js:26-85, 345-355`, `AdminLayout.jsx:356-380`.

Shot: 29.

### 10. App bookings cannot be converted with their own service (Seen)

Converting an "Oil Change" booking fails with the raw database message "Job validation failed: jobType: `Oil Change` is not a valid enum value".

The job type list has no Oil Change, Battery Change, Tyre Change, Full Service, Car Tinting or the car-wash variants. The dispatcher must pick an unrelated type (I used "Mechanical") to send anyone, and technicians cannot be matched by skill.

**Cause:** the app's ten bookable services are not job types.

Files: `clicks-shared/constants/bookableServices.js`, `clicks-shared/models/Job.js:35-39`.

Shot: 30.

### 11. The booking's address and the customer's note never reach the job or the technician (Seen)

The customer wrote "Tower 12, The Pearl" and "Basement B2 slot 45 gate code 1234". After conversion, the job had only the pin and "Oil Change". The technician's alert had neither the address nor the note. Both stay in the lead's internal notes.

Files: `clicks-shared/services/leadFromServiceRequest.js:70-74`, `createJobRecord.js:222-233`.

### 12. A booking the customer cancelled stays an open lead and can still be sent out (Seen)

The customer booked tinting and cancelled in the app. The lead stayed "New". Converting it created a job and alerted Faisal, while the booking itself stays cancelled.

Files: `leadController.js:442-463`, `createJobRecord.js:255-261`.

### 13. Editing a lead rewrites any number outside the six Gulf codes (Seen)

A lead saved as +44 7700 900123 showed "+974 / 44770090" on Edit. After saving a change to the notes only, the number became **+974 4477 0090**: a stranger's number.

This affects foreign customers, and every lead once Egypt opens: +20 is not in the code list.

Files: `clicks-interface/src/utils/phone.js:52-61, 87`, `AddNewLead.jsx:125-135, 192-195`.

### 14. Pasting "+974 5512 3456" into a phone box leaves "974551" (Seen, known since 21 Nov)

**Cause:** the box allows 8 characters and the browser cuts the paste before the code can remove "+974".

File: `clicks-interface/src/components/PhoneInput.jsx:59`.

### 15. A dispatcher can approve technicians, set their password and sign in as them (Seen)

- On a pending applicant's page the dispatcher saw "Approve Application" and approved him with **no documents uploaded**.
- Through the API, the dispatcher set a technician's password, then signed in to the technician app with it.
- No audit record was written.
- "Edit Technician" also offers password and email.

**Cause:** these actions are open to all operations roles.

Files: `clicks-admin-api/src/routes/technicians.js:41-82`, `technicianController.js:520-576`.

Shot: 41.

### 16. Adding a technician writes the password and the dispatcher's sign-in token to the server log, and throws away the photo, documents and expiry dates (Seen)

After "Add New Technician" said "Technician added successfully":
- the server log contained the password in plain text, and the dispatcher's whole `Bearer` token (valid 8 hours);
- the saved technician had **no photo, no documents and no expiry dates**, though the form required all of them.

**Cause:**
- `console.log("Creating technician with data:", req)` logs the whole request.
- The create step never reads the uploaded files.
- The date fields are sent under different names (`workPermitExpiry` / `licenseExpiry` against `workPermitExpiration` / `drivingLicenseExpiration`).

File: `clicks-admin-api/src/controllers/technicianController.js:435-488`.

On production these logs are in Railway: they should be treated as exposed, and the affected technicians' passwords reset.

### 17. A job at the garage cannot be brought back from the website (Seen)

The page shows "Resume job". Clicking it gives "Use garage ready before resuming this job", and the website has no "Garage ready" button. Technicians can send jobs to the garage from their app.

Files: `clicks-shared/services/jobGarage.js:83-87`, `JobDetails.jsx`.

### 18. Through the API, a dispatcher can change a paid job's price and reopen finished jobs (Seen, API only)

As the dispatcher, without the website:
- the price of a paid, completed QAR 180 job was changed to QAR 1;
- the job was set back to "in progress";
- both returned success, and the technician was told.

Revenue figures read the job's price, so they change. The receipt keeps the old amount.

File: `clicks-admin-api/src/controllers/jobController.js:77-99, 516-707`.

### 19. A vehicle can end up with two technicians (Seen)

1. The van was assigned to Khalid from the technician side.
2. It was then moved to Omar from the vehicle side.

Result: the van says Omar, Khalid still has it, and Omar has no van. The Technicians list, the Live Map and the job forms keep showing Khalid with it.

**Cause:** the vehicle page changes only one of the two places where this is stored.

File: `clicks-admin-api/src/controllers/vehicleController.js:119-142, 200-222`.

### 20. The Clients search box does nothing (Seen)

Typing a phone number sends no request and the list stays on the 5 newest clients. A client can only be found by paging. The Active switch and Filter only write to the browser's console.

The Clients page is also not in the sidebar: it is reachable only by its address.

File: `clicks-interface/src/pages/ClientManagement/ClientManagement.jsx:61-62, 78-86, 161-192`.

### 21. The server sends dispatchers money they are not shown (Seen)

The job stats answer includes today's earnings (QAR 350). The technician page shows each technician's cash balance and profit figures. Omar's showed the phantom QAR 150 from item 2, while his "Total Price/Profit" were QR 0 (known since 21 Nov).

The website hides the earnings card, but the data reaches the dispatcher's browser.

Files: `jobController.js:236-239`, `dashboardController.js:310-315`, `technicianController.js:743-789`.

---

## Major: found in the code, not run

22. **Inspection fee (only when it is switched on).** I could not see whether it is on in production.
    - Picking a technician on a job held for the fee skips the fee: the fee stays "due" for good, and the customer is still asked to pay.
    - The SOS job form has no fee notice and no "confirm without payment" option. The version that had them, `AddJobModal.jsx`, is never shown.
    - "Confirm without payment, add to the bill" on a job with no technician never adds the fee line.

    Files: `jobController.js:591-598`, `AddNewJob.jsx:247-285`, `inspectionFee.js:497-501`.
23. **The website signs the dispatcher out on any failed token refresh.** This includes a deploy, a database blip or Wi-Fi. After signing in again they land on the Dashboard, and a half-filled form is lost. A 12-hour shift always goes through a refresh.

    Files: `store/apiSlice.js:94-111`, `ProtectedRoute.jsx`, `Login.jsx`.
24. **Nothing reloads after the live connection drops and comes back.** The SOS and Service Requests pages do not poll, so an SOS raised during a blip or a deploy never pops up, and its row is missing until Refresh.

    Files: `AdminLayout.jsx:138-141`, `SOSInbox.jsx:82-88`.
25. **The website cannot close, schedule or release an SOS: only "Create job".** A duplicate or prank SOS stays pending, escalates, pages on-call, and keeps coming back through "Take next oldest". The server routes exist; the buttons are never wired.

    Files: `AdminLayout.jsx:484-491`, `SOSInbox.jsx:242-258`.
26. **Free inspection:**
    - A lead opened from a waiting offer keeps an empty place and the staff-picked car after the customer confirms.
    - Converting that lead never closes the offer, so the customer can still confirm it and create a second booking.

    Files: `leadFromServiceRequest.js:101-109, 179`, `leadController.js:465-537`.
27. **Office changes reach the technician only over the live connection, with no push.** This covers edit location, hold, resume, rejecting a hold request and admin completion. A technician driving with Maps open hears nothing until they reopen the app.

    File: `clicks-customer-tech-api/src/routes/sosRoutes.js:162-187`.
28. **Edit Technician:**
    - Attaching a new driving-licence picture fails the whole save with "Error updating technician", including the other changes.
    - A new profile photo shows success but is never saved.

    Files: `EditTechnicianModal.jsx:153-158`, `routes/technicians.js:12-18`.
29. **A cancelled booking, or two dispatchers converting the same booking:** two jobs are possible.
    - Same lead converted twice: refused in 4 of 4 tries locally.
    - Two dispatchers assigning the same job: refused in 3 of 3.

    The gap exists in the code but is small; production adds address look-ups that widen it. Files: `leadController.js:451-537`.

---

## Minor: seen

- The job page shows the client's email as "N/A" though the job holds it. It reads only the app account's email.
- The hold-request popup shows the database id (`6b0adae4…`) instead of the job number, and no technician name.
- Searching the job list for the number it shows for jobs with no reference ("#31cb01") finds nothing.
- Expiry dates on Add Technician land a day early: picking the 15th shows 14/11. The reviewer found the same in Edit Technician.
- Cancelling an Offline technician's job switches him to "Online". He is offered in job forms until the server's sweep puts him back, about a minute later.
- The server let a job be assigned to an Offline technician (known since 21 Nov).
- The bell's escalation row says "pending for 5 minutes" for an SOS a dispatcher answered within seconds (item 5).
- Date formats are mixed: the list says 28/11/2026, the job page 11/28/2026. Cancelled jobs show price "QR 0".
- "Total Active Technicians" counts applicants not yet approved.
- On the Dashboard, "View activity log", "Manage" and "Vehicle Configuration" lead to admin-only pages, so the dispatcher is bounced back to the Dashboard.

## Minor: found in the code

**Display and charts:**
- The completion-trend chart counts days in UTC.
- Dashboard and sidebar numbers lag about one poll after a new SOS.
- The jobs table does not refresh while its count cards do.
- Technician photos never show in the list.
- A technician's recent jobs list shows cancelled jobs as "Ongoing".
- A booking's preferred time shows 3 hours early on Edit Lead.
- The SOS popup never shows the customer's unpaid balance.
- A business lead with an empty address can blank the whole page.

**Search and lists:**
- Technician search misses renamed technicians and surnames.
- Lead search does not search the inquiry text.
- Coming back to Leads can show an empty page.
- There is no duplicate warning when the same caller is logged twice.
- The vehicle list is cached 20 s and its on/off switch can undo itself.
- After assigning a vehicle, the Technicians list shows the old one again.
- The client Edit form demands an email.
- A deleted job opens as if it were live.

**Alerts and links:**
- Every claim by another dispatcher plays the new-SOS chime.
- Handled booking popups are not withdrawn.
- Some bell links open the wrong page.

**Messages and wording:**
- A deactivated account sees "Invalid email or password".
- A duplicate plate shows only "Failed to create vehicle".
- Receipt errors lose the server's message.
- The WhatsApp share still says "*Clicks Job Details*".

**Data exposure:**
- Signing out leaves the previous person's cached lists in place.
- The vehicle-insurance list returns every client's phone to a dispatcher, with no row limit.
- `PUT /vehicles/:id` accepts any field, including the country.

## What held up

- A lead converts to a job with the right customer, car, source, time (Qatar), price and lead link. The technician is alerted; the customer is told.
- Accept, en route, arrive, start and resume update the open job page live.
- **Hold request:** a popup with a sound, approve from the job page, and the technician is told. When a second dispatcher tried to reject the same request, the server refused with a clear message.
- **Reassign:** reasons list; both technicians and the customer are told.
- **SOS:**
  - The popup and sound reach both dispatchers.
  - A claim closes the popup on the other screen, and a customer cancel withdraws it.
  - Claiming is atomic.
- Cancelling a paid or completed job is refused for a dispatcher, with a clear reason.
- Two dispatchers assigning the same waiting job: the second is refused (3 of 3).
- **Live Map:** a marker followed a moving technician within seconds; technicians with no live connection are hidden.
- **Admin pages:** they are hidden from the dispatcher's sidebar, and typing their address returns to the Dashboard.

## Not covered

- Production data, and the live website itself. The live site is built from the same main-folder code, but that was not checked page by page.
- The inspection fee with card payment (needs the fee and SkipCash switched on).
- The free-inspection flow from Customer Onboarding.
- Token expiry over a real 8-hour shift.
- Phones and push notifications.
- Arabic.
- Several dispatchers in different countries.

## Suggested order

1. **Today:**
   - Remove the request logging in `createTechnician` (item 16) and reset the passwords of technicians added from the website.
   - Add `notification.mp3` (item 7).
2. **Money and safety:**
   - "Mark as completed" on unpaid jobs (2).
   - Price and status edits on finished jobs (18).
   - Technician approval and passwords for dispatchers (15).
3. **What dispatchers are told:**
   - Completion events (3).
   - Escalation and claim-release alerts (6).
   - SOS first in the popup queue (8).
   - Reload after reconnect (24).
4. **SOS claims:**
   - Renew the claim while the form is open, and do not escalate a claimed SOS as "no dispatcher" (5).
   - Close/schedule buttons (25).
   - Typed location (4).
5. **Bookings:**
   - Service types as job types (10).
   - Address and note to the job (11).
   - Cancelled bookings close their lead (12).
   - "Open lead" (9).
6. **Support Tickets page (1), Clients search (20), phone numbers (13, 14).**
7. **Then the rest.**

---

# Fixes applied, 28 November 2026 (evening)

The owner said "go ahead and apply the fixes … fix all", and asked for a check that the place the dispatcher enters is the place the technician receives. Every item above is fixed in the main folder.

**Status:** nothing is committed, pushed or deployed.
- Every changed file was copied before its first edit: `dispatcher-qa-2026-11-28/backup-before-fixes/` (146 files, `manifest.txt`).
- `restore-before-fixes.sh --go` puts all of them back.
- A git snapshot of the tracked files from before the fixes is `refs/backup/main-folder-before-dispatcher-fixes-2026-11-28`.

## Where the technician goes (the owner's question)

What was wrong, and what changed:

| Fault | Fix |
|---|---|
| A Google link's "@" part is the centre of the sender's map, not the pin; the server took it, up to about 250 m off | The pin (!3d/!4d, or the place in the link's path) wins. A link with only a map centre is accepted but flagged "approximate" |
| Waze `ul?ll=` links, Apple Maps links, Google search/directions/destination links, links inside a WhatsApp message, degrees-minutes-seconds, "lat lng" with a space, and swapped coordinates were refused, or geocoded from a place name ("Dropped Pin") | All read directly. Generic names are never geocoded. Google's cookie page is unwrapped |
| The words dispatch typed (villa, building) were thrown away; the technician saw only "25.26, 51.48" | Kept as `location_label`, plus a new `customer_note` for gate codes and the like. Both are on the job page, in the technician's alert and session, and in the WhatsApp share |
| SOS: a new place typed for a customer who moved was ignored; the old pin was used | The form tells the server when the pin was changed; typed coordinates or a link more than 30 m from the pin count too |
| A booking's address and note never reached the job | Carried through lead → convert → job |
| Editing a job's place left the old words beside the new pin | The words follow the place |

- **Preview before saving:** the job, convert and lead forms now show where the pin will land (`POST /api/jobs/resolve-location`). They give a Google Maps check link, a warning when Google only knows the area, and the words the technician will read.
- **Technician app:** version **1.2.8 (21)** shows the words and the note under Location, after Start En Route only, and never in the lock-screen alert. It is on branch `feat/technician-place-note` (worktree `.claude/worktrees/tech-place-note`, from 1.2.7's b450a4b, uncommitted). 288 of 288 tests pass. It is a follow-up release after 1.2.7, not a replacement for the 1.2.7 bundle waiting to be uploaded.

## Fix per item

Numbers refer to the items above.

**Blocker and money**
- **1. Support Tickets:** list, ticket page, reply box, status, assignment and internal notes all work. Guest replies are emailed when mail is set up; otherwise the dispatcher is told to call.
- **2. "Mark as completed":** an unpaid job becomes "pay later" and the technician's cash is untouched. It is refused with no price, or with no technician.
- **18. Direct API changes:** a paid job's price can't change. Status writes are admin-only and never out of a finished job. A new job can't be created "completed". Payment method is admin-only.
- **21. Money figures:** removed from the dispatcher's answers for job stats, the dashboard and technician stats.

**What the dispatcher is told**
- **3. Technician's own changes:** completion, payment, price, signature and repairs now reach the dispatcher's open page.
- **6. Escalations:** they ring and pop up again. A claim release and a technician hand-back alert too.
- **7. Alert sound:** a real sound file (`public/dispatch-alert.wav`). An SOS rings until handled. A "Click to enable alert sounds" prompt shows while the browser blocks sound.
- **8. Popup queue:** an SOS goes ahead of every other popup. Handled popups withdraw themselves; duplicates merge.
- **24. Missed events:** after a dropped connection everything is re-read and missed SOS pop up. The inboxes poll. An expired sign-in no longer leaves the live connection dead.

**SOS**
- **4. Typed location:** as above.
- **5. Claims:** the job form keeps the claim alive. The release clock runs from the last renewal, and escalation counts only unclaimed time.
- **25. SOS actions:** "Not a job", "Schedule" and "Release" are on the website, and admins can take over a claim.

**Bookings and leads**
- **9. "Open lead":** opens the real lead.
- **10. Job types:** Oil Change, Full Service and Car Tinting are new job types; the other bookings map to existing ones (Battery Change → Battery Replacement, Tyre Change → Tire Change, Car Wash variants → Car Wash, Breakdown Vehicle → No Start).
- **11. Booking address and note:** as above.
- **12. Cancelled bookings:** a cancel marks the lead lost, and converting it is refused.
- **26. Free-inspection offers:** they update their lead and close when converted.
- **29. Converting twice:** a lead can't be converted twice at once.

**Phone numbers**
- **13. Foreign numbers:** kept as typed; +20 and "Other" added.
- **14. Pasting:** a pasted "+974 5512 3456" becomes 55123456.

**Technicians and vehicles**
- **15. Admin-only changes:** approving, passwords, email, documents and adding technicians are admin-only, with audit records. Dispatchers no longer see those buttons.
- **16. Adding a technician:** no request logging; the photo, documents and expiry dates are saved.
  - Production has no file storage, so all website document uploads were failing; pictures are now stored inside the record.
- **28. Edit Technician:** saves; upload errors are readable.
- **19. Vehicles:** both records change together; there is a conflict check and a field whitelist.

**Clients, jobs and sign-in**
- **17. Garage:** a "Car is ready at the garage" button.
- **20. Clients:** search, filter and sidebar entry work. Blocking is admin-only.
- **22. Inspection fee:**
  - assigning can't skip a fee;
  - the job form has the fee notice and "confirm without payment";
  - the fee reaches the bill when a technician is assigned later;
  - dispatchers can't forgive it.
- **23. Sign-in:** no sign-out on a failed refresh except a real refusal. Dispatchers return to their page after signing in. Sign-in messages are correct.
- **27. Office changes:** they now send a push ("Job place changed", "Job on hold", …) as well as the live event.

**Minor items:** all fixed except two, which are limitations rather than faults:
- foreign numbers are searchable by their last 8 digits only;
- website guest tickets get no notice of status changes.

## Re-test on the local copy

All passed on a local copy (production build of the website):
- a pasted phone number;
- a map link resolved to the real pin, with the place name;
- lead → job → the technician receives the words and the note;
- the technician completes and the dispatcher's page updates within 1 second;
- an office "Mark as completed" on an unpaid job: pay later, cash 0;
- an SOS rings the new sound, shows the unpaid balance and closes on the other screen;
- a moved customer's Waze pin is used;
- a booking popup opens the real lead and converts as "Oil Change" with the address and note;
- Support Tickets list, ticket and reply (the customer received it);
- dispatcher technician pages without admin buttons or money;
- Clients search;
- a UK number survives an edit;
- dispatcher API attempts at approving or setting passwords refused.

The re-test found one new fault, fixed: the new sound prompt covered form Save buttons; it now sits in the top bar.

## Tests

- **Server:** whole integration suite 1,122 of 1,122 (99 files, 7 new files), and 188 of 188 shared unit tests.
- **Website:** 50 of 50 unit tests, the build passes, and lint is clean on every changed file.
- **Technician app:** 288 of 288.

## Before deploying

- Deploy the tech API and the admin API **together**: the SOS close/schedule notify changed on both sides. Then both websites: the admin site and the head-office project.
- Run `sync-indexes` for the new Lead index (production has autoIndex off).
- Mail is not set up on production: replies to website tickets will say "call them" until `AZURE_COMMUNICATION_CONNECTION_STRING` and `AZURE_EMAIL_FROM` are set.
- The technician passwords written to the Railway logs by "Add New Technician" should be reset.

## Owner decisions taken (can be changed)

**Who may do what**
- Only admins can block customers, forgive an inspection fee, approve technicians, change their email, password, photo or documents, change a job's status or payment method directly, or change a completed job's price.
- An Offline technician stays Offline when the office ends their job (the 28 Nov technician QA had listed the opposite rule as an open question).

**How things now behave**
- The SOS alarm repeats until the popup is handled.
- An SOS escalates by time unclaimed, so one released after being claimed escalates later than before.
- "Breakdown Vehicle" bookings become "No Start" jobs.

# Deployed, 28 November 2026, 19:11

The owner said to deploy every server and website now, together with the Membership Packages page redesign. Everything went out from the main folder's working tree, which is still uncommitted.

| What | Live now | Roll back to |
|---|---|---|
| Tech API (Railway clicks-tech-api) | c685662f | 06f88a53 |
| Admin API (Railway clicks-admin-api) | b1268ac3 | fd11153d (see the note below) |
| Admin site (admin.clicks.qa) | clicks-interface-d6fcendyg | dpl_34yfEUHesfecygp5MQrgfTj2CzLh (clicks-interface-hpzj58hg1) |
| Head office (super.clicks.qa) | sanad-head-office-hi1m7hn77 | dpl_BffnXoqcuWmXsuz2zK5euxpC9pSV (sanad-head-office-3g92mgsj5) |

**Admin API rollback note** (from session c9): fd11153d is the 17:40 wall deploy, which was built from a separate clean copy. Before rolling back to it, check that it has the 16:58 admin changes:
- the technician is told about hold, complete, garage, edit and delete;
- deactivating a technician sets them Offline.

If it doesn't have them, use 3792d632 instead.

**Also in this deploy:**
- The **Membership Packages page redesign** (2a9e365) is merged into the current editor. The redesign's layout stays, and so do the newer parts: the market's currency, "How often", kind of package and the two descriptions. Creating and editing a package were tested in a browser, and 11 of 11 form tests pass.
- **Production indexes** (additive, nothing dropped):
  - created: ChartNote `day`; HeadOfficeTask `country` and `done`; JobArchive `assignedTechnician+createdAt` and `created_by_technician+createdAt`; Lead `createdAt+_id`;
  - Partner `name` already exists as a unique index, so it was left alone;
  - the two old indexes the script lists as unused were kept.

**Checks on live after the deploy:**
- Both APIs answer health.
- The new routes (`/api/jobs/resolve-location`, `/api/sos/:id/claim/renew`) answer 401 without a sign-in.
- `dispatch-alert.wav` loads as audio.
- The logs are clean.
- Session ee checked the wall: its routes answer 401, `/wall` and `/wall/scope` answer 200, and both sites carry the wall code.
- Session c9 checked the technician side with the QA technician: the small dashboard, the cached home photo and a 13 KB jobs list all survived.

**App bundles for Google Play (built, not uploaded):**
- **Technician 1.2.8+22:** `Downloads\SanadTechnician-1.2.8-22\SanadTechnician-1.2.8-22.aab`.
  - Play refused +21 under its photo and video permissions rule, because the app declared `READ_MEDIA_IMAGES`. The app never asks for that permission: its two gallery picks (profile photo, sign-up documents) use the system photo picker.
  - The manifest now removes `READ_MEDIA_IMAGES` and `READ_MEDIA_VIDEO` (`tools:node="remove"`). Version code 21 was used up by the upload, so this one is +22.
  - The +21 file is renamed `…-REFUSED-do-not-upload.aab`.
  - Any future technician build from another branch (the main folder, feat/technician-job-reveal) still declares the permission and needs the same fix.
  - The notes below on +21 apply to +22 as well.
- Technician 1.2.8+21 (refused by Play): `Downloads\SanadTechnician-1.2.8-21\`.
  - Built from `feat/technician-place-note` (uncommitted, on 1.2.7's b450a4b).
  - Same upload key as the 1.2.7 bundle (SHA-256 DC:C6:80…52:A7).
  - Contains the name "Sanad Technician", the `clicks_job_urgent_v5` alarm channel, the place and note blocks, and the three new job types.
  - The owner never uploaded 1.2.7, so this bundle replaces it on Play.
- **Customer 1.3.0+21:** `Downloads\SanadRSA-1.3.0-21\SanadRSA-1.3.0-21.aab`.
  - Built from `feat/customer-markets` 3c087be, which contains release/customer-next a263e72. Only the version bump is uncommitted.
  - Same upload key and package (`com.roya.clicks_user`) as 1.3.0+20.
  - The +20 bundle in Downloads does not switch countries. Upload +21 instead.

**Countries in the customer app (the owner's rule):**
- The app switches country on its own where the phone is, and only to countries the head office has opened.
- The switch is head office, then Countries, then **Open / Pause**. It sets `Country.active`. Pausing refuses new bookings and SOS there; jobs already under way carry on.
- The server's public config only ever answers and lists open countries.
- On 28 Nov only Qatar was open. Pins in Cairo, Riyadh and Dubai got Qatar's areas back, so the app offers no switch there.
- Opening a country takes effect within about 75 seconds: 15 s of server cache plus 60 s of HTTP cache.
