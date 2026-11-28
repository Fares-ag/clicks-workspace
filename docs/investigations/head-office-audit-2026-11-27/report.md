# Head office audit, 27 November 2026

An audit of every figure on the head-office site (super.clicks.qa), run against the live system on 27 November 2026. It only read data; nothing was changed by the audit itself.

## Result

The figures are sound. Of 230 calculation checks, 228 agreed. The two that did not were real faults in how head office counted, both small, both now fixed in code and waiting to go live. A third fault was found by reading the code while investigating: two pages measured "time to arrive" differently. On the screens, 42 of 42 figures matched the data behind them, with no page errors.

## How it was checked

Three kinds of check on the live data, plus the screens:

| Check | What it asks | Result |
|---|---|---|
| Does it add up | Inside one page: totals equal the sum of their parts, dollars equal the amount divided by the rate, shares add up to 100 | 169 of 171 |
| Do pages agree | Two pages that show the same thing show the same number | 53 of 53 |
| Does Qatar's own admin agree | Head office against the country admin's own counts, which are separate code | 6 of 6 |
| Do the screens match | The number on the screen against the data the server gave | 42 of 42 |

Period checked: 29 October to 27 November 2026 (30 days), and November 2026 for the money.

### By page

| Page | Checks that agree | That do not |
|---|---|---|
| Overview | 30 | 1 |
| Operations | 39 | 1 |
| Customers | 21 | 0 |
| Financials | 75 | 0 |
| Live map | 18 | 0 |
| Technician league | 7 | 0 |
| Shift cover | 6 | 0 |
| Prices | 16 | 0 |
| Alerts | 3 | 0 |
| People | 2 | 0 |
| Activity | 1 | 0 |
| Marketing | 4 | 0 |
| Qatar against its own admin | 6 | 0 |

### Against Qatar's own admin

These six were compared with counts the country admin produces by itself:

- Jobs under way = the admin's assigned + accepted + on the way + arrived + in progress + on hold.
- Jobs made today = the admin's "created today".
- Technicians online = the admin dashboard's online plus on a job.
- Technicians on a job = the admin dashboard's.
- SOS waiting = the admin dashboard's pending.
- Finished and unpaid jobs (218) are within the admin's "unpaid" (812). The two are not the same count: the admin counts every job not paid, in any state; head office counts finished jobs with a price that are not paid.

## What was wrong, and the fix

### 1. Daily revenue did not add up to the total beside it

On the Overview, the "Revenue per day" chart added up to QAR 334,515 while the total beside it read QAR 331,335: a difference of QAR 3,180.

Cause: the chart counted a job's money on the day the job was finished; the total counted it on the day the job was made. A job made on the last day before the period and finished inside it was in one and not the other.

Fix: both now count a job on the day it was made, which is the rule the rest of the Overview and Operations pages already use.

### 2. "Where jobs are lost" showed more jobs paid than completed

On Operations the steps read 966 made, 966 assigned, 705 arrived, 657 completed, 658 paid. One job was paid but not completed (paid and then cancelled), so the last step was larger than the one before it.

Fix: "Paid" now means completed and paid.

### 3. "Time to arrive" and "time to assign" were counted two ways

Found while investigating, not by a failed check, because each page agreed with itself.

- Overview, Operations, the technician league and the speed maps counted every job, including bookings assigned days ahead. That is why Qatar showed 208 minutes to arrive.
- Shift cover and Zones left bookings out, and measured arrival from the moment the job was made, not from when the technician was assigned.

Fix: one rule on every page.

- Time to assign: from the job being made to a technician being assigned.
- Time to arrive: from the technician being assigned to arriving.
- A time is counted only when the second moment comes after the first. A job made with its technician already chosen had no wait and is not counted in time to assign.
- Anything over six hours is a booking for later, not a wait, and is left out.

After this goes live, Qatar's time to arrive on the Overview will drop from about 208 minutes to a realistic figure, and it will be the same number on every page.

## Things that are right but worth knowing

These are not faults. They are how the numbers are defined, and each is now written on the "How it is counted" page.

- **Overview and Operations count a job in the period it was made in. Financials uses the finance portal's own sum for the calendar month.** The two revenue figures can differ slightly at the edges of a month.
- **Jobs far outnumber customers.** "Customers" are people who signed up in the app (13 in Qatar). Most jobs are made by dispatch for callers who never signed up.
- **About 546 jobs are marked as under way**, 532 of them untouched for over a day and 467 for over 30 days. They are counted correctly; they are old jobs nobody closed. They inflate "jobs under way" on the map. The new "Close them" button on Operations is for these.
- **Egypt has no dollar rate**, so it has no dollar figures and is left out of dollar totals. It has no money yet, so nothing is missing from the totals today.
- **Shift cover times only jobs that had a wait.** 163 of about 966 jobs in the period waited for a technician; the rest were made with the technician already chosen. Time to arrive covers 642 jobs.
- **Whether a sign-in code reached a phone is not recorded.** System health uses repeat requests as a stand-in.

## What the audit did not cover

- **The pages added on 27 November** (zones, hiring and skills, dispatchers, odd patterns, complaints and refunds, business accounts, customers going quiet, system health, tasks, the country page). They are built and pass their own tests on known data and in a browser against sample data, but they are not live yet, so they could not be checked against the real figures. The audit script already has checks for the money parts of them and should be run again after they go live.
- **Egypt and the Emirates.** Both are empty, so their checks pass trivially.
- **A direct read of the database.** The comparison was with Qatar's own admin, not with the database itself.
- **Arabic, and phone-sized screens.** Only the desktop screens were compared figure by figure.

## After the deploy: run again on the live site

The fixes and the new pages went live on 27 November at 19:28 (admin server, customer and technician server, both websites). The audit was run again on the live data straight after.

| Check | Result |
|---|---|
| The original calculation audit | 230 of 230 (it was 228 of 230; both faults are gone) |
| The original screen audit | 42 of 42, no page errors |
| Calculations on the pages added on 27 November (`audit-new.mjs`) | 134 of 134 |
| Screens of the pages added on 27 November (`audit-ui-new.mjs`) | 26 of 26, no page errors |

What the new-page checks cover: zones (jobs, completed, revenue, cancelled share and time to arrive all equal the Overview's, since Qatar is one zone), hiring and skills (jobs per technician, "nobody" flags), dispatchers (each person's SOS adds up to the country's), odd prices and too-fast jobs (each row obeys its own rule), complaints and refunds, business accounts (owed and revenue add up), customers going quiet (60 days, two jobs or more, biggest spender first), system health (shares add up), tasks, and Qatar's own country page against the Overview.

Qatar's time to arrive now reads 60.8 minutes on every page (it was 208 before the fix), and time to assign 14.3 minutes.

Still true after the rerun: Egypt and the Emirates are empty, so their checks pass trivially; complaints, refunds and business-account money are all zero in Qatar for the period, so those sums are checked on zeros; the comparison is with Qatar's own admin, not with the database.

One thing seen in the live data and not a fault of head office: "Worth a second look" lists 194 jobs priced far from the usual price, the newest a QAR 10 "Flat Tire" job for a customer named "Test" made at 19:24 on 27 November.

## Files

- `audit.mjs`: the calculation audit. Run with `HO_EMAIL` and `HO_PASS` set; it signs in and only reads.
- `audit-ui.mjs`: the screen audit. It opens the live site, blocks every change request, and compares screen with data.
- `audit-before.json`, `audit-ui-before.json`: every check and its two numbers, as run on 27 November before the fixes went live.
- `audit-new.mjs`, `audit-ui-new.mjs`: the same two audits for the pages added on 27 November.
- `audit-after.json`, `audit-ui-after.json`, `audit-new-after.json`, `audit-ui-new-after.json`: every check as run on the live site after the deploy.

The three fixes are also held by tests in `clicks-api/tests/integration/super-watch.integration.test.js`, under "What the audit of 27 Nov 2026 found, kept right".
