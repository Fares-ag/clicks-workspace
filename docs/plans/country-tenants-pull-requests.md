# Country tenants: pull request notes

One section per pull request in `country-tenants-implementation.md`. Each is a
local branch stacked on the one before it. Nothing here is pushed, deployed or
run against production.

Base of the stack: `54c1005`, a snapshot of the main folder's uncommitted
`clicks-api`, `clicks-interface` and `docs/plans` taken on 25 Nov 2026, so the
branches sit on the code that is live. That commit is not part of this work
and must not be pushed as it stands (it carries every uncommitted change in
those folders).

---

## PR 1: Qatar becomes a market row (`feat/country-tenants-p1`)

What it does

- `Country` model and `clicks-shared/services/countryRegistry.js`. Both
  servers make the Qatar row on first boot (`$setOnInsert`), then leave it.
- `countryCode` on customers, technicians, admins, jobs, SOS requests,
  bookings, leads, packages, plans, businesses, partners, payment attempts
  and receipts. A job also copies `currency` and `legalName` when it is made.
- A customer's SOS or booking takes its market from the pin
  (`countryFromPoint` in `clicks-shared/utils/serviceAreas.js`).
- `businessClock.js`: day, week and month boundaries in any IANA zone. The
  Qatar helpers are wrappers and give the same instants as before (checked
  against the old arithmetic across four years).
- `normalizePhoneForCountry`.
- `GET /api/config/public` gains `market` and `markets` (open markets only),
  and accepts `?lat=&lng=&country=`.
- The receipt prints the legal name copied onto the job.
- `scripts/backfill-country-qa.js`, report only unless `--apply`. Not run.

Decisions that are not in the plan as written

- **`flagsFromServer` on the Country row.** Qatar's switches (SOS, sign-up,
  packages, card payment, saved cards, auto-renew) stay the server's
  environment switches, read live. The plan says to copy them onto the row at
  seed time; a copy alone would freeze them, and a switch that was off on the
  day of the seed (auto-renew is off today) could never be turned on from
  Railway again. The row still records what they were. Other markets use
  their stored flags, and never get card switches while their adapter is
  `cash_only`.
- **An area whose country has no market row is served by Qatar.** App
  Settings lets an admin switch on the Saudi or Bahrain preset today; those
  bookings keep working and are stamped QA. Once a market row exists for that
  code, the area belongs to that market.
- **`qaOrLegacyFilter()` is `{ countryCode: { $in: ["QA", null] } }`.** In
  MongoDB that matches "QA", null and "field absent", the same rows as the
  `$or` in the plan, but it can be merged into a filter that already has an
  `$or` without overwriting it.
- **Indexes.** Production runs with `autoIndex` off
  (`clicks-shared/mongoose.js`), so the new `countryCode` indexes are not
  built at boot. They need the usual sync-indexes step.

Not changed

- Coverage error text still says "outside Clicks coverage" (the apps show
  their own wording).
- `qatarBusinessHours`, package month arithmetic and receipt date formatting
  still use Qatar's fixed offset. They work on single rows; moving them to
  the row's own market belongs with opening a second market.

Tests: `tests/integration/country-tenant.integration.test.js` (Phase 1
section), `clicks-shared/utils/businessClock.test.js`. Whole suite green.

---

## PR 2: isolation (`feat/country-tenants-p2`)

What it does

- Sign-in decides the market. Admins: their own, read from the database on
  every request; a Super Admin may send `X-Country`, which is audited
  (`admin_country_switch`). Technicians: the market on their token. Business
  portal: the business's market. Finance portal: the default market's books.
  Customers: no market from the token or any header; the pin decides for an
  SOS or a booking, and lists take `?country=` (open markets only), else the
  last market the customer used.
- Inside a market every query on a market-owned collection is narrowed to
  it. Role `Country GM`. `GET/POST/PATCH /api/countries`,
  `GET /api/super/comparison` (Super Admin only, no totals, money in each
  market's own currency).
- A package only covers a job in its own market. The SOS inspection fee only
  exists where the job's market takes cards.
- Admin dashboards turn over at midnight in the market's own time zone.

How the isolation is built (a deliberate difference from the plan)

The plan says to add `withCountry(filter, req)` to each list. There are about
700 queries on these collections across the two servers, many of them inside
shared services, aggregations and caches that never see `req`. A filter
missed in one of them would be a silent leak. So the rule is enforced once,
underneath them:

- `clicks-shared/utils/countryContext.js` carries the request's market
  through every `await` (AsyncLocalStorage).
- `clicks-shared/models/plugins/countryScope.js` narrows every find, count,
  distinct, update, delete and aggregation on the eleven market-owned models
  to that market.
- `withCountry` and `customersOfMarket` exist and are used where a model is
  not auto-narrowed.

What is narrowed by hand instead, and why

- **Customers.** One account in every market, so the model is not narrowed.
  The admin customer list shows people who signed up in the market or last
  used it. Search and by-id reads see every customer (staff must be able to
  find a visitor by phone).
- **Admins.** Not auto-narrowed, so a Super Admin stays readable to their own
  session while looking at another market. The staff list and the by-id
  routes are narrowed in the controller and by the route guard.
- **Rows named in the address.** `router.param("id", guardCountry(Model))`
  on the main admin routers answers 403 `COUNTRY_FORBIDDEN` for another
  market's row. Without the guard such a request answers 404, which is still
  no leak.
- **File uploads.** multer can return outside the request's context, so the
  upload middlewares are wrapped (`keepCountryScope`).
- **Caches.** `cachedCount`, `getCachedPayload`, the technician roster, the
  live-map and assignment memos, the finance summary and the materialised
  dashboard stats each keep one copy per market. Qatar keeps its old keys.

Sockets and Redis (plan section 2.3)

Room names known to clients are unchanged; a client never names a room. The
server puts each admin socket in `market:<CODE>` (and `live-map:<CODE>` when
it joins the live map). While only one market exists, events go to the whole
admin namespace exactly as today. With two or more, each event goes to the
market of the row it names. If that lookup fails the event is dropped rather
than sent to everyone. Cache keys of a non-default market are prefixed
`country:<CODE>:`.

Tightened on purpose

- Only a Super Admin can give the `Super Admin` or `Country GM` role, or put
  staff in another market. Before this an `Admin` could promote anyone,
  including themselves, which would have let a Country GM leave their market.
- App Settings (service areas, phone countries, support and on-call numbers,
  booking rules) are shared by every market. They can be changed by a Super
  Admin, and by the default market's admins as before, not by another
  market's staff.

Known gaps (not in the plan's list of collections, so not narrowed)

Refunds, admin notifications, support tickets, contact messages, technician
earnings and settlements, technician activity log, fleet vehicles and
insurance, customer vehicles, onboarding records, free-inspection offers,
account-deletion requests, the admin audit log, finance users, vendors and
purchases. A Country GM can read these across markets through their admin
screens. They need `countryCode` and the same plugin before a second market
goes live. Content (FAQs, policies, vehicle catalogues, sources) is global.

Indexes (plan section 2.4): see PR 3.

---

## PR 3: per-market unique indexes, script only (`feat/country-tenants-p3`)

`scripts/migrate-country-unique-indexes.js`. Report only unless `--apply`;
a person runs `--apply`, on a backup first.

| Today | Target | Note |
|---|---|---|
| `customers.phone_number` unique | unchanged | One account everywhere. Never split by country. |
| `vehicles.plateNumber` unique | `(countryCode, plateNumber)` | The model has no `countryCode` yet, so the script refuses for it until it does. |
| `vehicleinsurances.plateNumber` unique | `(countryCode, plateNumber)` | Same. |
| `subscriptionplans.code` unique | `(countryCode, code)` | Works after the backfill. |
| `jobs.job_reference` | nothing | It is a plain index today, not unique. |
| `jobs.legacy_id` unique (partial) | unchanged | The old Qatar system's ids; an import guard. |

It refuses to change anything while any target collection has a row without
`countryCode`. With `--apply` the new index is built before the old one is
dropped. The models still declare the old rule; whoever applies it must
replace `unique: true` on those fields in the same release.

---

## PR 4: staging markets and city zones, server (`feat/country-tenants-p4`)

- `seedStagingMarkets()` and `scripts/seed-staging-countries.js`: Egypt (New
  Cairo) and Abu Dhabi, made closed, cash only, no packages, one published
  city zone each. Refuses to run with `NODE_ENV=production`.
- Coverage reads a market's **published** zones. A market with none
  published keeps the App Settings rectangles.
- **Qatar is not given a seeded zone**, although the plan suggests one. The
  moment Qatar had a published zone, App Settings would stop deciding
  Qatar's coverage (its per-area SOS and service switches, and any preset an
  admin has switched on). Qatar moves to a drawn zone when head office
  publishes one, on purpose, not at a deploy.
- Public config answers for the market the pin is in.
- SOS and packages follow the market's own switches; a cash-only market is
  never sent to the card gateway (`CARD_NOT_AVAILABLE`).
- A job cannot be made in one market from another market's booking.
- Receipts print the job's own currency and legal name. The Qatar address
  and registered company are printed only on Qatar's receipts.

Two existing booking rules apply across markets and were left as they are:
a repeat of the same request is answered with the first one, and a customer
with a job under way cannot book another "now" job, wherever it is.

Staging proof (plan 3.6): one customer books in New Cairo (EGP, Sanad Egypt,
no card session), the job is done for cash and receipted, then the same
customer books in Doha (QAR). Step 7 runs before step 4 because of the rule
above.

---

## PRs 5 and 6: head office and the pinned country admin (`feat/country-tenants-p5`)

One branch for the Super shell (S-1, S-2, S-3) and the country admin's
pinned shell, because they share the same new files.

Server

- `POST /api/super/enter-country` (written down every time),
  `GET /api/super/series` (30 days of jobs, cancel rate or revenue, country
  by country, money in its own currency), `GET /api/super/audit`,
  `GET /api/super/staff`.
- Zones: `GET /api/super/countries/:code/zones`, `PUT .../zones/:zoneId`
  (save a draft), `POST .../publish`, `.../restore` (publish an earlier
  version again), `.../unpublish`. The last twenty published versions of a
  zone are kept in `CountryZoneVersion`.
- A pin refused for being outside every zone is recorded in `CoverageMiss`
  (place, kind, nearest market within 300 km; nothing about who asked) and
  counted in the comparison.

Website (`clicks-interface`, one build)

- `src/utils/shell.js` picks the shell: a host starting with `super.`,
  `VITE_ADMIN_SHELL=super`, or on a developer's machine `?shell=super` or
  `http://super.localhost:5173`. `VITE_OPS_ORIGIN` / `VITE_SUPER_ORIGIN`
  override where each shell links to the other.
- Head office: Countries compared (sortable; a row opens that country's
  admin; "30 days" opens one small chart per country), Countries (open or
  pause with a confirmation, switches, names and support number, add a
  Country GM, add a country), Zones (click the map to add corners, save a
  draft, publish, earlier versions), Activity.
- A Country GM or dispatcher who opens head office is sent to their own
  admin. (A static site cannot answer 302; the page redirects, and the API
  refuses them with 403 regardless.)
- Country admin: `MarketGate` puts a Super Admin inside exactly one country
  (entered from head office with `?enter=EG`, or picked once per tab) and
  sends it as `X-Country`. Everyone else goes straight through. The top bar
  names the country. Changing country reloads the page.
- Amounts and "today" wording follow the country: "QR"/"QAR" and "Qatar
  time" came from fixed text in about 30 files. Qatar's screens read exactly
  as before.

Not changed in the website

- Membership plan rules (`planForm.js`) and the SOS fee text say QAR; both
  features are Qatar's only.
- The map on the Zones page needs the Google Maps key, as the other map
  pages do. It was not looked at with a real key in this work.

No production DNS, Vercel domain or environment variable was added.

---

## Follow-up: the rest of the data, and currency in answers (`feat/country-tenants-p6`)

On top of `feat/country-tenants-p5`. Not one of the six pull requests in the
plan: it closes what they left open.

The rest of the data is split by country

- Refunds, notifications, support and contact tickets, fleet vehicles,
  insurance records, onboarding records, the admin audit log and the
  technician activity log carry `countryCode` and are narrowed like jobs.
- Each row is filed under the country of what it is about: a refund under
  what it refunds; a staff notification under its job, SOS, booking, lead or
  ticket; a technician's notification under the technician's country; a
  ticket under the job it names, else the country the customer is in (a
  message from the website goes to the default country); a fleet vehicle,
  insurance record or onboarding record under the country of the admin who
  adds it; an audit entry under the country the admin was working in; a
  technician activity entry under the technician's country.
- Live events to staff: the country of an event is looked up from what it
  is about (`clicks-shared/services/eventMarket.js`), not taken from the
  sender.
- `scripts/backfill-country-qa.js` covers the nine new collections (22 in
  all). Not run on a real database.

Free-inspection offers, technician earnings and settlements, the finance
tables and account deletion requests were left as they were on this branch;
they are split on the next one.

Amounts name the country's own currency

- Staff totals (dashboard, business dashboard, job statistics) answer with
  the currency of the country in force. The technician page's ready-written
  amounts read "QR 150" in Qatar, as before, and the currency code elsewhere;
  the website's technician page no longer assumes "QR".
- What a job costs is answered in the job's own currency, whoever asks:
  `pricing.currency`, the cancellation notice, the customer's history (which
  did not load the job's currency and said QAR for an Egypt job) and
  `GET /api/jobs/:id/total`.

Tests: `country-tenant.integration.test.js` holds 47 tests (the last two
groups are "The rest of the data stays in its country" and "Amounts name the
country's own currency").

---

## Follow-up: the last tables, and what the phone run found (`feat/country-tenants-p7`)

On top of `feat/country-tenants-p6`.

The last tables are split by country

- Finance. A finance user belongs to a country (users from before countries
  keep Qatar's). The finance portal keeps that country's books: suppliers,
  purchases, the cash box, its audit trail and settlements are narrowed to
  it, and a new row is given that country. A country's admins see and create
  only their own finance users; one email is one finance account
  everywhere. The sign-in answer and `/me` carry the country (name,
  currency). The finance website itself (`clicks-finance-web`) is not part
  of this work and still writes QAR.
- Technician earnings and earning entries are filed under the technician's
  own country when the row is first made, whoever causes it. Only reads are
  narrowed: every write finds the technician's one row by id, so a write can
  never start a second row.
- A free inspection belongs to the country of the staff who offered it.
  Another country's staff do not see it and are told it is taken
  (`INSPECTION_OTHER_COUNTRY`); the customer sees their own from anywhere and
  confirms it at a place in the country that offered it.
- An account deletion request is filed under the website's country.
- `countryScope` takes two options: `stamp` (a new row saved inside a country
  is given it) and `readsOnly`.
- `scripts/backfill-country-qa.js` covers the ten new collections (32 in
  all).

Currency

- Packages and memberships answer with `currency` beside `priceQar`.
- The inspection fee's answer is unchanged (an existing test pins its
  fields); the app takes the fee's currency from its job.

Found on a phone (Galaxy A16, 26 Nov 2026, local server with Qatar, Egypt and
Abu Dhabi open) and fixed

- `GET /api/launch-flags` answered with Qatar's switches whatever country
  the app was in. With `?country=` it answers with that open country's;
  without it, or for a country that is not open, the answer is the server's
  own, exactly as before.
- A technician could record Card, Wallet or Fawran on a job in a country
  that takes cash only. Refused there (`PAYMENT_METHOD_NOT_AVAILABLE`).

What ran on the phone, start to finish: the first-launch country question;
the country list at launch and in Settings; a booking with a New Cairo pin
made by a customer with a Qatar number; that job taken by an Egypt
technician, started, paid in cash and completed; the receipt (Sanad Egypt,
EGP); the technician's earnings in EGP; Egypt's own support number; an SOS
pressed in Doha while the app was set to Egypt (sent to Qatar, no question
asked); a Qatar job with Qatar's payment choices unchanged; Activity showing
one country at a time.

The Zones page was looked at with a real Google Maps key (the customer
app's key, on a local server): the map loads in full, the New Cairo zone is
drawn and can be edited, no errors. Picture:
`Downloads\SanadRSA-country-tenants-preview\09-head-office-zone-on-real-map.png`.

The two database scripts have a trial: `scripts/trial-country-scripts-on-copy.js`
copies only ids, country codes and the unique values into a throw-away
database in memory, closes the real connection, and runs both scripts on the
copy. It was rehearsed against a local stand-in. It has not been run against
the real database (this session was not allowed to read it).

Server suite at the tip: 837 of 837 in 85 files.

---

## Follow-up: one brand, and each country's own admin and finance (`feat/country-tenants-p8`)

On top of `feat/country-tenants-p7`. From the owner on 26 Nov 2026: the brand
is Sanad RSA in every country (logo and name); Egypt and Abu Dhabi have their
own finance; each country's admin runs that country's operations; Super Admin
is for all.

One brand

- The staging seeds for Egypt and the Emirates are `brandName` and
  `legalName` "Sanad RSA". The plan document still says "Sanad Egypt"; this
  replaces it.
- A country is named by its own name everywhere a brand used to tell
  countries apart: head office's table, cards, zone lists, the country chip
  and the "Which country?" list on the website; the country list and the
  questions in the customer app ("Are you in Egypt?", "Switch to Egypt?").
  Head-office answers carry `name` beside `brandName`.
- Receipts: Qatar's address and registered company are printed on Qatar's
  receipts only, decided by the receipt's country. It used to be decided by
  the name, which is now the same everywhere. Another country's receipt reads
  "Sanad RSA | Egypt" and "Issued by Sanad RSA, Egypt."
- Adding a country asks for its name in English and Arabic; the brand and
  the name on receipts start as Sanad RSA.

Each country's own admin and finance

- Nothing new in the rules: an Admin belongs to a country, sees and changes
  that country only, builds that country's team, and cannot reach head
  office. Four tests now say so in those words, for Egypt and the Emirates
  ("Each country runs itself; head office is for all").
- Head office's Countries page lists each country's Country GM, admins and
  finance people, and adds any of the three. `GET /api/super/staff` answers
  `admins` and `finance_users`; `POST /api/finance-users` takes
  `countryCode` from a Super Admin (anyone else: their own country only).
- The finance website (`clicks-finance-web`) takes its currency, clock and
  "today" from the signed-in user's country, and shows the country in the
  top bar outside Qatar. Qatar's screens are unchanged. Its base is commit
  `c84f96c`, a snapshot of the main folder's finance website as it stood
  uncommitted on 26 Nov 2026, so the change that follows shows only what it
  changes.
- Head office's Activity page names countries and zones, and says which
  setting changed.

Pictures of every head-office screen, each country's own admin and each
country's finance portal: `Downloads\SanadRSA-country-tenants-preview\head-office`
(open `index.html`). Sample data, local server.

Server suite at the tip: 840 of 841 in the full run (the one failure was
`contact-us-admin`, which is known to flake under load and passed on its own
straight after); the country file: 56 of 56.

---

## Follow-up: head office analytics, in dollars too (`feat/country-tenants-p9`)

On top of `feat/country-tenants-p8`. From the owner on 26 Nov 2026: head
office needs maps (live positions, heat maps), more analysis and the
financials; each country shown in its own currency and in US dollars, and
anything added up across countries in US dollars.

This replaces two lines of the plan: "no revenue total across countries, no
currency conversion" and "no live map of every technician in every country".
The older comparison table (`GET /api/super/comparison`, now the Today page)
still has no total row; totals live in the new answers.

Dollars

- `Country.usdRate`: units of the country's currency for one US dollar, set
  by head office on the country's card. Currencies pegged to the dollar
  (QAR 3.64, AED 3.6725, SAR, BHD, OMR, JOD) have a built-in rate, so Qatar
  needs nothing set. A floating currency (EGP) has no dollars until its rate
  is set: its dollar figures are null, it is left out of the totals, and the
  total says it is incomplete and names the country. Nothing is guessed.
- One rate is in force at a time and is applied to every period shown. It is
  a reporting rate for comparing countries, not an accounting conversion; a
  change of rate restates earlier months.
- `Country.targets`: monthly revenue (own currency) and jobs.
- `clicks-shared/services/currencyUsd.js`: `usdRateOf`, `toUsd`, `money`
  (`{ amount, currency, usd }`), `sumUsd` (`{ usd, complete }`).

Answers (Super Admin only), `clicks-admin-api/src/services/superInsights.js`
and `superFinance.js`

- `GET /api/super/insights/overview?from&to&countries`: per country and for
  the group, with the same number of days before for the changes, and a
  point per day.
- `.../operations`: daily series of nine measures, where jobs are lost
  (made, assigned, arrived, completed, paid), busy hours (weekday by hour),
  services, cancellations (who and why), ratings, complaints and refunds,
  technicians (top and bottom, online time spent on jobs), and jobs week by
  week since each country's first job.
- `.../customers`: new, active, came back, sign-up to first job, packages,
  leads and their sources, and customers with jobs in more than one country.
- `.../map/live`: technicians online or on a job with a position, waiting
  SOS and jobs under way, per country. Read fresh on each call and
  remembered for 10 seconds; no sockets.
- `.../map/heat?layer=demand|lost|response|arrival`: jobs on a grid, with
  the published zones, the pins refused outside them and the technicians
  free right now.
- `.../financials?month` and `.../financials/trend`: profit and loss per
  country and for the group, per job, per technician and per online hour,
  cash with technicians and in the cash box, finished jobs not paid by age,
  how customers paid, audit progress, targets with a forecast. Revenue, cost
  and gross profit come from the same sums as each country's finance portal
  (`moneyForJobs`), by the country's own calendar month.
- `.../alerts`: worked out from live data each time (SOS waiting, nobody
  online, cancellations, unpaid over 30 days, cash not settled, no dollar
  rate, no GM, no finance user, zone drafts, pins outside the zones).
- `.../board-pack.xlsx?month`: six sheets, the group in dollars.
- `.../digest` and `scripts/send-head-office-digest.js`: yesterday in a few
  lines. Nothing runs the script by itself; it needs
  `HEAD_OFFICE_DIGEST_TO` and the mail settings to send.
- Every answer walks the countries one at a time inside that country's
  scope, and reads days, hours and months by the country's own clock.
  Durations with an impossible order (assigned before made) are left out.

Website (`clicks-interface/src/pages/Super`)

- New pages: Overview (now the first page), Map, Operations, Customers,
  Financials, Alerts and a wall screen; the comparison table is "Today".
  The menu has its own row.
- Map: live, demand, lost jobs, time to assign, time to arrive, coverage,
  supply and demand; one map (one colour scale) or side by side (each
  country against its own busiest place, which the page says). Zoomed out,
  each country is one bubble.
- A country keeps one colour on every chart. The eight colours were checked
  together for colour-blind readers; every chart names its lines, has the
  numbers on hover, and has a "Show the numbers" table.
- Any country row opens that country's own admin on the matching page.
- The country card has the dollar rate and the monthly targets.

Tests: `tests/integration/super-insights.integration.test.js`, 14 tests.
Pictures: `Downloads\SanadRSA-country-tenants-preview\head-office`.

Not done: the digest is not scheduled; rates have no history; the live map
refreshes every 15 seconds rather than moving continuously; a group budget
(as opposed to per-country targets) does not exist; the pages were looked at
in a desktop browser and at phone width, with sample data only.

---

## The apps (separate branches, on top of each app's own release line)

Customer app: `feat/customer-markets`, on top of `release/customer-next`.

- Reads `market` and `markets` from the public config; asks with the pin
  when it has one, else with the country this phone was last in.
- With one country open nothing changes and nothing new is shown.
- With more than one: the first launch asks which country (offering the one
  the phone is already known to be in, without raising the location
  question); a booking whose pin is in another open country asks once
  whether to switch; an SOS never waits, the app follows the pin afterwards;
  Settings has a Country row.
- Amounts and "Qatar time" are rewritten for the country in the app's
  `tr()`. In Qatar every sentence is as written.
- Activity and the packages list ask for the country the app is in. Sign-up
  sends the country and offers its calling code first.

- Follow-up (`184398a`): the first launch asks the country question; maps
  open on the country's centre; the free-inspection sheet asks about
  switching too. The new screens are drawn by the visual harness in English
  and Arabic (`market_picker`, `market_first_question`,
  `market_switch_question`, `market_settings`, `market_packages_egypt`).
- Follow-up (`a20d490`): a job's amount is written in the job's own currency
  (`pricing.currency`), not the currency of the country the app is showing.
  A Cairo job no longer reads "QAR" after the pin moves back to Doha.

- Follow-up (`568c163`): a package's price and the inspection fee are
  written in their own currency (the package's, the job's).
- Follow-up (`1aef7be`), from the phone run: the app asks for the switches
  of the country it is in; the built-in sample packages show in Qatar only
  and Packages is hidden where a country sells none; packages are asked for
  again after a country change; a country that takes cash only is told to
  pay in cash (no card machine, no Fawran).

- Follow-up (`64f3f52`): one brand. The country list, the Settings row and
  the questions name the country, not a brand of its own.

The logo and the brand are "Sanad RSA" in every country (owner, 26 Nov 2026).
Run on a phone on 26 Nov 2026 (see the p7 section); the one-brand wording
was drawn by the harness afterwards, not run on the phone.

Known and left: a job under way in one country, looked at while the app is
set to another, takes its card or cash wording from the country the app is
set to. The amount and its currency are the job's own.

Technician app: `feat/technician-markets`, on top of
`feat/technician-design-v2`. No picker. The sign-in answer carries the
technician's market; the app uses its currency beside amounts and its centre
for the map. Follow-up (`1a9fc67`), from the phone run: in a country that
takes cash only, Collect Payment lists Cash alone. Run on a phone on
26 Nov 2026. An Egypt technician signs in by typing the number with its
country code (201055550001); the phone box has no country picker.

---

## Later (not built, on purpose)

- A real payment provider for Egypt and the UAE. SkipCash stays Qatar's.
- SMS sender registration per country.
- VAT and e-invoicing.
- A vehicle catalogue per country.
- A Ramadan and holiday calendar.
- Turning Egypt or Abu Dhabi on in production.
- Production DNS for `super.clicks.qa`.
- Store listings and WhatsApp numbers.
- Any revenue total across countries, or currency conversion.
- Technicians working in two countries.
- A package that pays in another country.
- Call-centre routing and Academy assignment.
- A live map of every technician in every country.
