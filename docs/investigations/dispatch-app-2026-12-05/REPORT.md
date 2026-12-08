# Sanad Admin phone app: every admin page (5 Dec 2026)

## Where it stands

- Every page of the admin website is in the app, in the admin's light look
  with Sanad red. Page-by-page list: `clicks-admin/PARITY.md`.
- Code: branch `feat/admin-dispatch-app`, worktree
  `.claude/worktrees/dispatch-app`. Not committed, not pushed, not deployed.
- Release APK: `Downloads/Sanad-Admin-2.0.0-release.apk` (67 MB, version
  2.0.0, build 2). It is signed with the company release key and points at
  the production server. It has not been opened against production.
- Checks: `flutter analyze` clean; 146 automated tests pass (after the
  design below).

## The app look: design version 1 (5 Dec, evening)

The owner picked version 1 ("Tab bar") of the four drawn on the canvas
https://claude.ai/artifact/J5vLjiLT9HKUbtrgAcM54i. It is now built in the
app. Wording, page structure and every feature are kept; only the look and
the way around the app changed.

- **Tab bar at the bottom:** Home, SOS, Jobs, Map, More, with live counts on
  SOS and More. A Mobile Support Specialist gets Onboarding, Tickets, More.
  The bar stays still while a details page slides over, and is hidden on
  forms so a tab tap cannot throw away typed input. Tablets keep the side
  menu.
- **Headers:** a large page name with the role above it on tab pages; a red
  "‹ Jobs" back button on details pages (the tab's short name, or "Back"
  for a long page name).
- **More:** the signed-in person, then every other page in the website's
  groups, then Logout. A dispatcher sees only their own pages.
- **Android Back:** a page opened from More goes back to More; a tab page
  goes to the role's first page; Back there leaves the app.
- **Look:** light grey page, white rounded groups, red only for main actions,
  the chosen tab and chosen chips. Second buttons are grey.
- **Screens built to the drawing:** Home, SOS Inbox, Jobs, Job details, Live
  Map (floating search and chips over the map, technicians in a sheet), More.
  The shared list parts (search, chips, cards, info rows, form back button)
  carry the same look to the other pages.
- **"Add New Lead":** the floating red button is now a red "+" in the Jobs
  and Leads header, so it no longer covers the top card.
- **Alerts:** the in-app SOS alert sits above the tab bar.
- Screenshots: `shots/v1/` (Home, SOS, Jobs, Job details, Map, More,
  Clients, Technicians, a form, the dispatcher's tabs and More).
- Release APK with this look: `Downloads/Sanad-Admin-2.0.0-design-v1-release.apk`
  (same key, version and server as the APK above). Not installed on the
  owner's phone.
- Not built from the drawing: the bell on Home (the app has no alert list),
  and a "locate me" button on the map (today's page has none). The map was
  blank on the emulator because the Maps key does not work there, as before.

## How it was tested

On an Android emulator against a local test server with a throwaway
database. The test data was deleted when the server stopped. Nothing touched
production, and the owner's phone was not used.

Walked through as Super Admin and as Job Dispatcher:

- SOS alert → SOS Inbox → Take next oldest → Create Job → technician assigned.
- Jobs: snapshot cards, filters, search, job details, Mark paid / waive.
- Leads, Service Requests (decline), Live Map (map, vans, technician sheet).
- Technician and vehicle details.
- Android Back on forms, menu pages and with the menu open.
- Dispatcher: the menu matches the website's, and admin-only parts are
  hidden (Approve, document changes, Cash Balance).

## Fixed in the last round

- Back on an untouched form crashed to a red error screen. Fixed. A form
  now asks "Leave this form?" only after something was typed.
- Declining a booking and approving or refusing a hold now clear the alert on
  other admins' screens too.
- Website links with a search part (`/sos?status=`, `/service-requests?highlight=`,
  `/live-map?tech=`) open the right page.
- Live Map vans were tiny; they are now the website's size.
- Sheets, date pickers and menus were pink-tinted; they are white now.
- Date fields showed a doubled label; status badges sat in the middle of the
  header row; the Mark paid choice overflowed. All fixed.

## Before staff use the APK

1. **Alerts when the app is closed.** Not in this APK. In Firebase, add an
   Android app with package `com.roya.clicks_admin` to the project the server
   sends alerts from, download `google-services.json`, put it in
   `clicks-admin/android/app/`, and build again. While the app is open, SOS and
   booking alerts already arrive.
2. **Maps key.** If the Google Maps key is limited to certain apps, add
   `com.roya.clicks_admin` with this release fingerprint (SHA-1):
   `FB:DA:3F:2B:93:60:C0:B7:89:69:40:B0:34:D0:49:46:0F:E6:3F:55`.
   Firebase offers an optional SHA-1 box when you add the app; this is the one.
   Otherwise Live Map and Heat Map may show a blank map.
3. **One check on production.** Sign in with one admin account, open Jobs,
   SOS and Live Map, and log out.

## Not tested

- Money actions that need SkipCash or real transfers: card refunds,
  Money Request transfers, cash settling. The local server has no SkipCash.
- Two admins at once: that a decline or hold decision clears the alert on the
  other admin's phone.
- A real phone. Only the emulator was used.

## Small things still open

- The alert icon in the status bar is the old Clicks "C" shape. A Sanad
  shape needs a white-on-clear drawing of the logo.
- The "Select make" hint on New Job is larger and darker than other hints.
- Create Job from SOS leaves Issue empty (the website does the same).

## Different from the website on purpose

- A dispatcher's first page is the SOS Inbox; the website opens Dashboard.
- Jobs has a small "New job" button; the website only makes jobs from an SOS.
- A duplicate lead shows a dialog instead of the website's banner.
- Live Map shows van icons, not technician photos.
- Not in the app: Calls (a sample page on the website), the country switch,
  and job import from a spreadsheet.

## Limits that come from the server

- Admin passwords and two-step resets are done on the head office portal.
- Settling a technician's cash from their page answers "settle in the finance
  portal", as on the website.
- Admin photo upload needs file storage, which production lacks.
- PDF scans saved in the database cannot be shown on the phone.
- Group settings are refused outside the default market.
- Data Analysis amounts are always in QAR.
- Onboarding, technicians and vehicles have no live updates; the onboarding
  list refreshes on a timer.

## Files

- Screenshots: `shots/` beside this report (001 to 248).
- Test server: `stack.js`; phone helpers: `adb.sh`.
