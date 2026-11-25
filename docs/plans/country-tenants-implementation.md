# Country tenants: implementation spec

Written for the agent that will implement this. Read the whole file before editing. Implement in the phase order below. Do not skip ahead to Egypt going live.

Owner decisions already made (do not re-litigate):

- Three brands, one codebase: **Sanad RSA** (Qatar, live), **Sanad Egypt** (New Cairo first), **Sanad Abu Dhabi** (UAE launch city). Later: Sanad Academy in Amman, then North Riyadh. Not in this work.
- One customer app, one technician app, one admin web. No `clicks-user-eg`, no second API, no second Mongo, no new portal.
- A hired Country GM uses today’s admin, pinned to one country. Super Admin gets a country switcher in that same admin.
- Launch is a **city polygon inside a country**, never a whole-country rectangle. Egypt is not “all of EG”. Abu Dhabi is not “all of AE”.
- Travelers do not hop markets. A Qatar account in Cairo stays Qatar and is told the service is not available for that account there. A second market means a second customer record.
- One technician belongs to one country. Businesses and partners do not span countries in v1.
- No cross-country revenue chart and no FX rollup.
- Arabic is a language, not a country. GPS after login does not change country.
- Copy currency and legal name onto the job when it is created. Old receipts must not change when config changes.
- Qatar production behavior must be unchanged at the end of Phase 1 and Phase 2.

Do not deploy. Do not run anything against production Mongo. Do not print or change SkipCash, SMS, or Railway secrets. Do not add `railway.toml`.

---

## What already exists (use it, do not rebuild it)

Coverage and “which dial codes may sign up” are **not** the tenant layer. They are global ops settings.

| Already built | Where | What it does | What it does not do |
|---|---|---|---|
| Service areas | `clicks-api/clicks-shared/services/opsSettings.js` (`service_areas`), `clicks-api/clicks-shared/utils/serviceAreas.js`, presets in `clicks-api/clicks-shared/utils/countries.js` | Rectangles. Default is Qatar. Admin can add presets. Booking/SOS call `assertInServiceArea`. Public config sends `coverage` and `service_areas`. | Does not bind a job, a tech, or an admin to a market. UAE preset is the whole country. Egypt has no preset. |
| Phone policy | same ops settings, `phone_countries`; catalog `DIAL_CODES` includes `+974`, `+20`, `+971` | Which prefixes may register and get OTP. | Signing up with `+20` does not make an Egypt customer. `phone.js` still treats an 8-digit number as `+974`. |
| Launch flags | `clicks-api/clicks-customer-tech-api/src/utils/featureFlags.js`, `GET /api/config/public` | One global set: SOS, signup, membership, SkipCash. `region` is `LAUNCH_REGION` or `"QA"` and is informational. | Flags are not per country. |
| Qatar clock | `clicks-api/clicks-shared/utils/qatarCalendar.js`, `clicks-api/clicks-admin-api/src/utils/qatarDay.js`, `qatarBusinessHours.js` | Fixed UTC+3. | Egypt DST will be wrong if this is copied. |
| Money | `currency: "QAR"` in job/payment controllers; `priceQar` on plans and subscriptions | Qatar only. | |
| Payments | SkipCash in `clicks-api/clicks-shared/utils/skipcash.js` and `skipcashClient.js` | Production card pay and package auto-renew for Qatar. | Do not wrap or move this in Phase 1. |
| Admin roles | `clicks-api/clicks-shared/models/Admin.js` | `Super Admin`, `Admin`, `Job Dispatcher`, `Coordinator`, `Call Center Agent`, `Mobile Support Specialist`. No country field. | |
| Public config | `clicks-api/clicks-customer-tech-api/src/routes/configRoutes.js` | Flags, coverage, phone countries, support phone. | No currency, timezone, brand, or market list. |

`assertInQatar` in `qatarCoverage.js` is the old check. Live booking uses `assertInServiceArea`. Do not delete `qatarCoverage.js` until every caller is on the country-aware path and its tests still pass.

---

## Target

A `Country` document is the market. Every operational row carries `countryCode`. Auth puts that country on the request. Lists filter by it. Qatar is the first row, filled with today’s numbers, so behavior does not change.

```
Customer / tech / admin
        │
        ▼
JWT countryCode  ──►  req.country (full config)
        │
        ├── coverage: service areas where area.country === req.country.code
        ├── clock: IANA zone on the country (Asia/Qatar, Africa/Cairo, Asia/Dubai)
        ├── phone: calling code + national length from the country
        ├── money: currency snapshotted onto the job
        └── flags: per-country copy of today’s launch flags (QA matches production)
```

Locale (`en` / `ar`, RTL) stays separate. Never pick the market from `Accept-Language`.

---

## Frozen product rules (encode these in tests)

1. City polygon, not country bbox. Seed QA with the existing Qatar rectangle (`24.4–26.4`, `50.6–51.75`). Do not seed “all of Egypt” or “all of UAE” as bookable.
2. Logged-in customer, technician, dispatcher, and Country GM cannot set another country. Only Super Admin may pass `X-Country`, and only on the admin API, and it must be audited.
3. Customer and technician tokens do not honor `X-Country`.
4. Same E.164 may exist in two countries as two people, after the index change in Phase 2. Until that migration is explicitly run, do not drop the global unique index on `Customer.phone_number`.
5. Plates: same rule. `Vehicle.plateNumber` and `VehicleInsurance.plateNumber` are globally unique today. Do not drop those indexes in Phase 1.
6. A job stores `countryCode`, `currency`, and `legalName` at create time.
7. Missing `countryCode` on a new write is a bug. Reads of old rows treat missing as `QA` until backfill.
8. No `if (code === "QA")` in controllers. Qatar-specific values live on the QA document.
9. SkipCash stays the QA card adapter. Egypt and Abu Dhabi are cash-only until a later payment-port phase. Do not send Egypt checkouts to SkipCash.
10. Package auto-renew (`IsRecurring`, `membership_auto_renew`) stays Qatar-only. Do not start recurring charges for EG or AE.

---

## Country document

New model: `clicks-api/clicks-shared/models/Country.js`. Register it in `clicks-api/clicks-shared/models/index.js`.

```js
{
  code: "QA" | "EG" | "AE",          // ISO, unique, uppercase, immutable after create
  active: Boolean,                   // false = apps refuse new bookings; in-flight jobs finish
  brandName: String,                 // "Sanad RSA" | "Sanad Egypt" | "Sanad Abu Dhabi"
  legalName: String,                 // printed on receipts
  names: { en: String, ar: String },
  timezone: String,                  // IANA only. QA Asia/Qatar, EG Africa/Cairo, AE Asia/Dubai
  callingCode: String,               // "+974" | "+20" | "+971"
  nationalLength: { min: Number, max: Number }, // QA 8–8, EG 10–10, AE 9–9
  currency: String,                  // "QAR" | "EGP" | "AED"
  mapCenter: { lat: Number, lng: Number },
  supportPhone: String,
  paymentAdapter: "skipcash" | "cash_only",
  flags: {
    publicSos: Boolean,
    publicSignup: Boolean,
    customerMembership: Boolean,
    jobCardPay: Boolean,             // QA follows SKIPCASH_JOB_PAYMENTS
    membershipCard: Boolean,
    membershipAutoRenew: Boolean,
    savedCards: Boolean
  }
}
```

Cache in process for 15 seconds, same idea as ops settings. Invalidate on admin write.

Seed function: `clicks-api/clicks-shared/services/countryRegistry.js`

- `getCountry(code)`
- `requireCountry(req)` throws 400 `COUNTRY_REQUIRED` if missing
- `listActiveCountries()`
- `seedQatarCountry()` — idempotent upsert of QA from the constants above. `active: true`. Flags copied from the current production meaning (membership on, SkipCash on, saved cards on, auto-renew on, job card pay on). Read those from existing `getLaunchFlags()` / `getSkipcashConfig()` at seed time so the document matches the server, not a guessed boolean.
- `seedStagingMarkets()` — EG and AE with `active: false`, `paymentAdapter: "cash_only"`, all pay/membership flags false, **no coverage of their own yet**. Do not call this from production boot. A script `clicks-api/scripts/seed-staging-countries.js` calls it when `NODE_ENV !== "production"`.

Do not invent tax, VAT, or e-invoice fields. Leave a comment that Phase 4 owns them.

---

## Phase 1 — Qatar becomes a row (no second country live)

Goal: every new job/customer/tech/SOS/membership is stamped `QA`. Helpers can take a country. Public config grows. The app still behaves as today. No admin UI yet. No EG/AE documents in production.

### 1.1 Model and seed

- Add `Country` and `seedQatarCountry()`.
- Call the seed from both API bootstraps (`clicks-customer-tech-api/src/index.js` and `clicks-admin-api` startup), after Mongo connects, same style as other idempotent seeds. If the collection already has QA, do not overwrite flags an admin has edited. First insert only, then leave it. (Use `findOneAndUpdate` with `upsert` and `$setOnInsert`.)

### 1.2 Stamp `countryCode` on writes

Add `countryCode: { type: String, default: "QA", index: true }` to these models. Default `QA` is only so old code paths do not crash. New creates must set it explicitly from `req.country.code`.

- `Customer`, `Technician`, `Admin` (field only; role work is Phase 2)
- `Job`, `SOSRequest`, `ServiceRequest`, `Lead`
- `CustomerSubscription`, `SubscriptionPlan`
- `Business`, `Partner`
- `PaymentAttempt` (copy from the job or subscription)
- `Receipt`

Do not add it to `SavedCard`, `OTPVerification`, `OpsSetting`, `OpsLease`, vehicle make/model catalogs, or finance vendor tables in this phase.

On create of a job, also set:

```js
currency: country.currency          // "QAR" for QA
legalName: country.legalName
```

Keep existing `price` as a number. Do not rename `priceQar` in this phase. Add `currency` next to it on the subscription when a membership is bought, default `"QAR"`.

### 1.3 Read path treats missing as QA

Helper `countryCodeOf(doc)` returns `doc.countryCode || "QA"`. Use it anywhere a filter would otherwise hide old rows. A backfill script comes in 1.5; until it runs, queries that filter `countryCode: "QA"` must also match documents where the field is absent:

```js
{ $or: [{ countryCode: "QA" }, { countryCode: { $exists: false } }, { countryCode: null }] }
```

Put that in one function `qaOrLegacyFilter()` in `countryRegistry.js`. Do not paste the `$or` in controllers.

### 1.4 Clock port

New file `clicks-api/clicks-shared/utils/businessClock.js`:

- `startOfBusinessDay(timezone, date)`
- `endOfBusinessDay(timezone, date)`
- Use IANA via `Intl` or a tiny explicit offset table. Qatar is `Asia/Qatar` (no DST, UTC+3). Do not import `QATAR_OFFSET_MS` into new code.
- `qatarCalendar.startOfQatarDay` becomes a wrapper: `startOfBusinessDay("Asia/Qatar", date)`. Existing tests of Qatar day bounds must still pass.

Do not rewrite every admin date filter in this phase. Wrapping the Qatar functions is enough. Phase 2 switches admin filters to `req.country.timezone`.

### 1.5 Coverage stays in service areas, but is country-scoped

- Each service area already has `country`. When asserting coverage for a request, pass the country code.
- `assertInServiceArea(lat, lng, kind, countryCode)` filters areas to that country, then uses the existing rectangle check.
- Callers that have a request pass `req.country.code`. Callers that do not yet (background jobs) pass `"QA"`.
- Do not add Egypt or UAE presets in Phase 1.
- `qatarCoverage.js` stays. Add a comment pointing at `assertInServiceArea`.

### 1.6 Phone

`normalizePhoneE164(raw, defaultCountryCode)` already takes a calling code but callers omit it, so it defaults to `974`, and `isDefaultCountryNumber` assumes 8 local digits.

- Add `normalizePhoneForCountry(raw, country)` that uses `country.callingCode` and `country.nationalLength`.
- 8-digit shortcut applies only when `nationalLength.min === nationalLength.max === 8` (Qatar). Egypt local numbers are 10 digits. Never run the Qatar “last 8” fallback on a number that starts with `+20` or `+971`.
- Phase 1 call sites that create customers from the app keep using the QA country. Do not change OTP allow-lists.

### 1.7 Public config

Extend `buildPublicConfig()` with a `market` object for QA only:

```json
{
  "market": {
    "code": "QA",
    "brand_name": "Sanad RSA",
    "currency": "QAR",
    "calling_code": "+974",
    "national_length": { "min": 8, "max": 8 },
    "timezone": "Asia/Qatar",
    "map_center": { "lat": 25.2854, "lng": 51.531 },
    "payment_adapter": "skipcash"
  },
  "markets": [ /* same one object while only QA is active */ ]
}
```

Do not remove existing `flags`, `coverage`, or `phone_countries`. Old apps ignore `market`.

`GET /api/config/public` stays unauthenticated and returns only **active** markets. Inactive EG/AE must not appear.

### 1.8 Backfill script (do not run it on production yourself)

`clicks-api/scripts/backfill-country-qa.js`

- Dry-run by default. `--apply` writes.
- Sets `countryCode: "QA"` where the field is missing, on the collections listed in 1.2.
- Prints counts. Does not drop indexes. Does not touch payment provider ids.
- The human runs it later, against a backup. The agent only writes and unit-tests the script against the in-memory Mongo used by integration tests.

### 1.9 Tests (Phase 1 is not done without these)

- QA seed is idempotent: second call does not change flags.
- New job has `countryCode: "QA"`, `currency: "QAR"`.
- `startOfBusinessDay("Asia/Qatar", …)` matches current `startOfQatarDay` for a date at 22:30 UTC (that is 01:30 next calendar day in Qatar).
- A New Cairo coordinate is outside QA service areas (`OUTSIDE_COVERAGE`).
- An 8-digit number still becomes `+974…` when the country is QA.
- A 10-digit number is not prefixed with `974` when the country is EG (unit test the helper only; no EG customer created through the API).
- Public config includes `market.code === "QA"` and `markets.length === 1`.
- Existing membership, SkipCash, and service-area integration tests still pass. Do not weaken them.

### Phase 1 stop

If any existing integration test needs a production secret, a live SkipCash call, or a schema change that drops a unique index: stop and report. Do not “fix” it by loosening the assertion.

---

## Phase 2 — Isolation

Goal: a request has one country, and queries cannot leak.

### 2.1 Auth

Both auth middlewares:

- `clicks-api/clicks-customer-tech-api/src/middleware/auth.js`
- `clicks-api/clicks-admin-api/src/middleware/auth.js`

After the user is loaded:

- Customer and technician: `req.country = await getCountry(user.countryCode || "QA")`. Ignore `X-Country`.
- Admin: if `role === "Super Admin"` and `X-Country` is set, use that code if the country exists, and write an audit row (`admin_country_switch`, from, to). Otherwise `req.country` is the admin’s country, default QA.
- Put `countryCode` on newly issued JWTs. Old tokens without the claim still resolve as QA.

Add role `Country GM` to the Admin enum. A Country GM has `countryCode` required. They cannot send `X-Country`. They can do what a local Admin can do inside that country (jobs, SOS, techs, customers, hours and prices once those screens exist). They cannot create countries, change currency, change `paymentAdapter`, or set `active`.

Do not build the full Markets UI in this phase. A JSON admin route is enough:

- `GET /api/countries` — Super Admin sees all; anyone else sees their own.
- `POST /api/countries` — Super Admin, creates inactive only.
- `PATCH /api/countries/:code` — Super Admin. `code` is immutable. Refuses `paymentAdapter: "skipcash"` unless `code === "QA"`.

### 2.2 Query helper

`withCountry(filter, req)` returns `{ ...filter, ...countryMatch(req.country.code) }`.

Use it on list endpoints for jobs, SOS, service requests, customers, technicians, leads, memberships, dashboard counts, heatmap. This is the bulk of the phase. Search for `.find(` in admin and tech controllers that return those collections.

A missing filter on a list is a bug. Add one integration test that creates a job with `countryCode: "EG"` directly in Mongo and proves:

- QA admin job list does not return it.
- QA customer cannot read it.
- Super Admin with `X-Country: EG` can read it.
- Super Admin without the header does not see it in the default QA list.

### 2.3 Sockets and Redis

Prefix new rooms and new cache keys with the country code: `country:QA:job:<id>`, `clicks:QA:admin:payload:…`.

When touching an existing room name, keep the old name as an alias for QA for one release if mobile clients are already subscribed to the unprefixed room. Do not rename rooms in a way that silently drops live Qatar SOS. If unsure, leave room names alone and only add the country filter on the payload query. Note that choice in the PR.

### 2.4 Indexes (design only in the PR; migration is a separate human step)

Document, do not execute on production:

| Today | Target | Risk |
|---|---|---|
| `Customer.phone_number` unique | unique `(countryCode, phone_number)` | Two people, one number, two countries. Must run only after backfill, or QA duplicates collide. |
| `Vehicle.plateNumber` unique | unique `(countryCode, plateNumber)` | Same plate in two countries. |
| `VehicleInsurance.plateNumber` unique | same | |
| `SubscriptionPlan.code` unique | unique `(countryCode, code)` | Egypt may sell a plan also named `plus`. |
| `Job` reference unique, if global | unique `(countryCode, job_reference)` | Check `Job.js` before changing. |

Write `clicks-api/scripts/migrate-country-unique-indexes.js` as dry-run. It must refuse to run when any of those collections still has a document without `countryCode`. The human runs `--apply` later.

### 2.5 Tests

- Country GM token for EG gets 403 on a QA job.
- Customer token with `X-Country: EG` still sees only QA.
- Inactive country: `POST` booking returns 403 `COUNTRY_INACTIVE`.
- Phase 1 tests still pass.

---

## Phase 3 — Staging markets and the apps

Goal: a developer can run a cash booking in a fake New Cairo market on a local/staging server. Production QA is untouched. Do not set EG or AE `active: true` in any production seed.

### 3.1 Staging rows

`seedStagingMarkets()`:

**EG — Sanad Egypt**

- `active: false` until a test flips it
- timezone `Africa/Cairo`
- calling code `+20`, national length 10
- currency `EGP`
- map center New Cairo approx `30.03, 31.47`
- payment adapter `cash_only`
- one service area id `eg-new-cairo`, rectangle tight around New Cairo / Cairo / 6th of October, not the national bbox. Suggested starting box (editable): lat `29.9–30.15`, lng `31.2–31.7`. Confirm it contains a known New Cairo pin and excludes Alexandria.
- flags all false except `publicSignup` and `publicSos` when the test turns the country active

**AE — Sanad Abu Dhabi**

- timezone `Asia/Dubai` (UTC+4, no DST)
- calling code `+971`, national length 9
- currency `AED`
- map center Abu Dhabi approx `24.45, 54.38`
- payment adapter `cash_only`
- area id `ae-abu-dhabi`, city box, not the UAE preset in `SERVICE_AREA_PRESETS`. Suggested: lat `24.2–24.6`, lng `54.2–54.7`. Must exclude Dubai (`25.2, 55.27`).
- same flag rules

Add these areas through the Country seed into the service-area list only when that country is active, or tag them `country: "EG"` and let the country filter hide them while inactive. A QA booking must still reject both city pins.

### 3.2 Customer app (`clicks-user`)

One binary. Do not add flavors.

- Splash already loads public config. Parse `markets`.
- First launch, logged out: if `markets.length > 1`, show a picker (name en/ar from the payload). Persist the choice. Send it only as the signup/login body field `country_code`, not as `X-Country`.
- If `markets.length === 1`, skip the picker. That is production until EG is active.
- Logged-in country comes from the profile / token, not from the picker. If GPS is outside that country’s areas, the existing outside-coverage error is enough. Copy must say “outside our service area”, not “outside Qatar”.
- Phone field: length and prefix from the selected market. Stop hardcoding `+974` in register.
- Money labels: use `market.currency`. Do not replace every “QAR” string in this phase if the market is QA; do stop hardcoding it on the pay button when `currency` is present.
- Membership and SkipCash UI stay hidden unless that market’s flags say so. EG cash booking must not open SkipCash.

### 3.3 Technician app

No picker. Country comes from login. Map default center from `GET /api/config/public` market or from the technician profile. Currency label from the market. Do not finish Arabic in this phase.

### 3.4 Admin web (`clicks-interface`)

- Super Admin: a country switcher in the shell. It sets `X-Country` on admin API calls and stores the choice in the session. Show the brand name, not just the code.
- Country GM: no switcher. Shell shows their brand (“Sanad Egypt”) so they can see which market they are in.
- Do not build polygon drawing, tax, or PSP secret screens.
- A Markets page can be a read-only list of countries (code, brand, active, currency, city count). Edit of `active` is a Super Admin confirm dialog. Default new countries to inactive.

### 3.5 Staging proof (required)

Integration test, in-memory Mongo, fake SkipCash not used:

1. Activate EG in the test only.
2. Create an EG customer with a `+20` number.
3. Book a service inside the New Cairo box. Job is `countryCode: "EG"`, `currency: "EGP"`, no SkipCash session.
4. A pin in Doha is `OUTSIDE_COVERAGE` for that customer.
5. QA job list does not include the EG job.
6. Complete the job as cash. Receipt legal name is `Sanad Egypt`.

Repeat the coverage assertion for Abu Dhabi vs Dubai. A full AE job test is optional if EG passes and AE coverage unit tests pass.

---

## Phase 4 — not this implementation

Do not build these. Leave a short “later” section in the PR description so they are not mistaken for gaps:

- Real PSP for Egypt and the UAE (payment port: `createSession`, `webhook`, `refund`). SkipCash remains QA.
- SMS sender registration per country.
- VAT / e-invoice.
- Vehicle catalog per country (Hatla2ee data is Qatar).
- Ramadan / holiday calendar UI.
- Turning EG or AE on in production.
- Store listings, domains, WhatsApp numbers.
- FX dashboard.
- Dual-country technicians.
- Membership that travels across countries.

---

## Files to add

- `clicks-api/clicks-shared/models/Country.js`
- `clicks-api/clicks-shared/services/countryRegistry.js`
- `clicks-api/clicks-shared/utils/businessClock.js`
- `clicks-api/clicks-shared/utils/businessClock.test.js`
- `clicks-api/scripts/backfill-country-qa.js`
- `clicks-api/scripts/seed-staging-countries.js`
- `clicks-api/scripts/migrate-country-unique-indexes.js` (dry-run, Phase 2)
- `clicks-api/tests/integration/country-tenant.integration.test.js`
- Admin routes `clicks-api/clicks-admin-api/src/routes/countries.js` plus controller (Phase 2)

## Files to extend (do not fork)

- `clicks-api/clicks-shared/models/index.js`
- `clicks-api/clicks-shared/utils/serviceAreas.js`
- `clicks-api/clicks-shared/utils/phone.js`
- `clicks-api/clicks-shared/utils/qatarCalendar.js` (wrapper only)
- `clicks-api/clicks-customer-tech-api/src/routes/configRoutes.js`
- `clicks-api/clicks-customer-tech-api/src/middleware/auth.js`
- `clicks-api/clicks-admin-api/src/middleware/auth.js`
- `clicks-api/clicks-shared/models/Admin.js` (enum + `countryCode`)
- Job create path (`createJobRecord.js` and the service-request → job path)
- Customer register path
- Receipt PDF brand line (`clicks-api/clicks-shared/services/receiptPdf.js`) — use `job.legalName` when present, else today’s Sanad RSA / Qatar string
- Flutter: public config model, register phone, first-run picker only when `markets.length > 1`
- Admin shell: switcher for Super Admin only

## Do not touch

- SkipCash production env, webhook URL, recurring payload, saved cards
- `railway.toml`, Railway, Vercel
- Deploy scripts and `docs/investigations/deploy-*`
- Unique indexes on production via a startup hook
- Renaming `priceQar` (too many call sites; add `currency` beside it)

---

## Order of pull requests

Ship as four PRs so review stays possible. Each PR must leave Qatar tests green.

1. **Country model, QA seed, stamp on create, public `market`, business clock wrapper, backfill script, Phase 1 tests.**
2. **Auth `req.country`, `withCountry` on list endpoints, Country GM role, country routes, leak tests.**
3. **Index migration script only (dry-run). No app behavior change.**
4. **Inactive EG and AE seeds, city boxes, customer picker when multiple markets, admin switcher, cash EG booking test.**

PR 4 must not flip production flags. Seeds for EG/AE are `active: false` and the staging script is the only thing that activates them, and only outside production.

---

## Done means

- Phase 1: public config shows Sanad RSA / QA / QAR, new jobs are stamped QA, Qatar day bounds unchanged, New Cairo is outside coverage, existing payment tests pass.
- Phase 2: an EG row inserted in a test is invisible to QA lists; `X-Country` works for Super Admin only; Country GM cannot leave their country.
- Phase 3: one cash job in New Cairo completes on staging with currency EGP and legal name Sanad Egypt, and never calls SkipCash. A Dubai pin is outside Abu Dhabi. Production config still returns one market until someone sets `active: true`.

If a step would change what Qatar customers can do today (coverage, prices, SkipCash, membership, phone login): stop. That is a bug in the change, not a product decision.
