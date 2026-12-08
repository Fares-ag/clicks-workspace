# Sanad Admin app ↔ admin website

Which admin website (`clicks-interface`) pages the phone app has, and where
they differ. Checked 5 Dec 2026 against a local test server on an Android
emulator; nothing here has been run against production.

The app opens every page at the website's own path (`/jobs/<id>`,
`/technician-logs?technician=<id>`, `/live-map?tech=<id>` …), shows the same
menu for each role, and blocks the same pages per role.

## Pages

| Menu | Page | In the app | Notes |
|------|------|-----------|-------|
| — | Dashboard | Yes | Counts, on-hold jobs, revenue and charts (admins only). |
| Dispatch | SOS Inbox | Yes | Live list, "Take next oldest", Create Job from SOS, `?status=` link. |
| Dispatch | Service Requests | Yes | Live list, turn into a lead, decline (the customer is told), `?highlight=` link. |
| Dispatch | Job Management | Yes | Today's snapshot cards, filter sheet, search, details, edit, price, complete, cancel, hold approve/refuse, mark paid / waive, refunds, pricing and parts. |
| Dispatch | New job | Yes | From an SOS, as on the website. |
| Dispatch | Leads | Yes | List, filters, details, add, edit, turn into a job. |
| Dispatch | Live Map | Yes | Google map, vans, technician sheet, `?tech=` link. |
| Customers | Clients | Yes | List, details, edit, cars, jobs, memberships. |
| Customers | Customer Onboarding | Yes | List, details, add, free inspection. |
| Customers | Support Tickets | Yes | List, details, replies, status. |
| Team | Technician Management | Yes | List, details, add/edit, approve, documents, cash balance, settlements. |
| Team | Vehicle Management | Yes | List, details, add/edit, assign technician; makes and models pages. |
| Team | Technician Logs | Yes | Filters, one technician's log, CSV export. |
| Partners | Business Management | Yes | List, details, add, business users. |
| Partners | Partner Management | Yes | List, details. |
| Finance | Finance | Yes | Read-only overview, as on the website. |
| Finance | Money Requests | Yes | Tabs, filters, approve / refuse / mark sent, transfer method. |
| Finance | Refunds | Yes | List, details, approve / reject. |
| Finance | Payment Ledger | Yes | List and filters. |
| Finance | Finance Users | Yes | List, add, edit. |
| Finance | Membership Packages | Yes | List, add, edit. |
| Finance | Customer Memberships | Yes | List, details, grant. |
| Reports | Heat Map | Yes | Thermal map, date/time/status/type filters, jobs nearby. |
| Reports | Data Analysis | Yes | Charts, CSV export. |
| Reports | Performance | Yes | Table, CSV export. |
| Setup | Admin Management | Yes | List, details, add, edit. |
| Setup | App Settings | Yes | Same sections as the website. |
| Setup | Source Configurator | Yes | List, add, edit. |
| Setup | Failed Events | Yes | List and replay. |

## Not in the app

| Website item | Why |
|------|-----|
| Calls | The website page is a sample page with no real data. |
| Country switch | The app works in the signed-in admin's own country only. |
| Job import (spreadsheet) | Left out: a desk task, not a phone task. |
| Head office pages (`/wall`, `/countries`, `/people` …) | These belong to the head office portal, not the admin website. |

## Different on purpose

| What | Website | App |
|------|---------|-----|
| Dispatcher's first page | Dashboard | SOS Inbox (the dispatcher's main task) |
| New job | Only from an SOS | Also a small "New job" button on Jobs |
| Duplicate lead warning | Banner on the form | A dialog |
| Live Map technician pins | Avatar photos | Van icons only |

## Limits that come from the server

- Passwords and two-step resets for admins are done on the head office portal.
- Cash settling from a technician's page answers "settle in the finance
  portal" (409), as on the website.
- Admin photo upload needs file storage (Azure Blob), which production lacks.
- PDF scans stored in the database cannot be shown on the phone.
- Group settings are refused outside the default market.
- Data Analysis amounts are always in QAR.
- Onboarding, technicians and vehicles have no live updates; the onboarding
  list refreshes on a timer.

## Tests

`flutter analyze --no-pub` is clean and `flutter test --no-pub` passes
(130 tests, 5 Dec 2026).
