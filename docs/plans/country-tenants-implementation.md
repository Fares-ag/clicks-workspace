# Country tenants: implementation spec

Written for the agent that will implement this. Read the whole file before editing. Implement in the phase order below. Do not skip ahead to Egypt going live.

Owner decisions already made (do not re-litigate):

- Three brands, one codebase: **Sanad RSA** (Qatar, live), **Sanad Egypt** (New Cairo first), **Sanad Abu Dhabi** (UAE launch city). Later: Sanad Academy in Amman, then North Riyadh. Not in this work.
- One customer app, one technician app, **one admin codebase**. No `clicks-user-eg`, no second API, no second Mongo, no forked `clicks-super-web`.
- **Two admin hosts, same `clicks-interface` build:** `admin.clicks.qa` is country ops (GM, dispatcher). `super.clicks.qa` is group HQ (you). See “Super HQ” below. A GM never sees Super nav. Super Admin **enters** a country from Super (audited) and lands on admin already scoped.
- A hired Country GM uses `admin.clicks.qa`, pinned to one country. No country switcher on that host.
- Launch is a **city polygon inside a country**, never a whole-country rectangle. Egypt is not “all of EG”. Abu Dhabi is not “all of AE”.
- **Customer app follows Talabat.** One store listing. Country is **where the pin is**, not a second install and not a second login. GPS (or a saved pin) picks Sanad RSA / Sanad Egypt / Sanad Abu Dhabi. Language (EN/AR) is a separate switch. See “Customer app: Talabat model” below.
- **Technician, dispatcher, Country GM do not follow GPS.** They are hired into one country and stay there.
- Businesses and partners do not span countries in v1.
- No blended “group revenue” in USD/QAR. Super **does** compare countries: counts, minutes, rates on one table; money only as **parallel columns** in each local currency.
- Arabic is a language, not a country. Never infer Egypt from Arabic.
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

A `Country` document is the market. Every **job / SOS / booking** carries `countryCode` from the pin. Staff and technicians carry `countryCode` from hire. The customer account is **one person, one login**, like Talabat — not one account per country. Qatar is the first country row, filled with today’s numbers, so behavior does not change.

```
Customer app (Talabat-style)
  GPS or saved pin ──► match city polygon ──► current market (QA | EG | AE)
        │
        ▼
  Book / SOS uses that market’s brand, currency, hours, PSP, coverage

Technician / Country GM
  JWT countryCode (hired) ──► req.country ──► only that market’s jobs
```

Locale (`en` / `ar`, RTL) stays separate. Never pick the market from `Accept-Language`.

---

## Frozen product rules (encode these in tests)

1. City polygon, not country bbox. Seed QA with the existing Qatar rectangle (`24.4–26.4`, `50.6–51.75`). Do not seed “all of Egypt” or “all of UAE” as bookable.
2. **Customer country = pin.** SOS and booking resolve `countryCode` from lat/lng against active city polygons. The app does not send `X-Country`. A spoofed header on a customer token is ignored.
3. Technician, dispatcher, and Country GM cannot leave their hired country. Only Super Admin may pass `X-Country`, and only on the admin API, and it must be audited. Technician tokens do not honor `X-Country`.
4. **One customer phone globally** (Talabat). Keep `Customer.phone_number` unique. Do not split one person into QA and EG customer rows. Do not drop that unique index.
5. Plates stay globally unique in Phase 1. A later `(countryCode, plate)` index is only for fleet/vehicle catalogs, not for forcing a second customer account. Do not drop plate indexes in Phase 1.
6. A job stores `countryCode`, `currency`, and `legalName` at create time.
7. Missing `countryCode` on a new write is a bug. Reads of old rows treat missing as `QA` until backfill.
8. No `if (code === "QA")` in controllers. Qatar-specific values live on the QA document.
9. SkipCash stays the QA card adapter. Egypt and Abu Dhabi are cash-only until a later payment-port phase. Do not send Egypt checkouts to SkipCash.
10. Package auto-renew (`IsRecurring`, `membership_auto_renew`) stays Qatar-only. Do not start recurring charges for EG or AE.
11. A Qatar membership never pays for an Egypt job. Cover is decided from the **job’s** `countryCode`, not from “the customer is Qatar.”
12. Super Admin on `super.clicks.qa` may list all countries. Super Admin on `admin.clicks.qa` is inside **one** country (chosen at enter). Country GM hitting `super.clicks.qa` is bounced to `admin.clicks.qa`.
13. Coverage the customer app uses is the **published** zone polygon, not a draft and not a country bbox. Only Super publishes.

---

## Super HQ (`super.clicks.qa`)

Same React app as `clicks-interface`. Host header (or `VITE_SHELL=super`) picks the shell. Same admin API, same login. Do not create a new repo.

| Host | Who | What it is |
|---|---|---|
| `admin.clicks.qa` | Dispatcher, Country GM | Today’s ops: jobs, SOS, techs, customers, garage, local prices. Pinned country. Brand name in the shell (“Sanad Egypt”). |
| `super.clicks.qa` | Super Admin only | Group control plane. Not a second dispatch. |

CNAME `super.sanad.qa` later if the brand needs it; implementation uses host allowlist, not hardcoded copy in every file.

**Auth**

- Super Admin may log in on both hosts.
- On Super: no job inbox, no live multi-country technician map.
- “Open Egypt ops” sets an audited session country and redirects to `admin.clicks.qa`.
- Country GM / Dispatcher on Super: HTTP 302 to `admin.clicks.qa` with a one-line reason.
- Non–Super Admin must not receive group comparison APIs (403).

### Super home (year-one product)

One **comparison table**, one row per brand (Sanad RSA, Sanad Egypt, Sanad Abu Dhabi):

| Column | Unit | Notes |
|---|---|---|
| Status | live / launching / paused | from `Country.active` |
| Techs online / roster | people | scale sits in the header so Egypt’s 2 techs are obvious |
| Jobs today | count | |
| Jobs per online tech | ratio | default sort for “who is overloaded” |
| Median time-to-assign | minutes | SOS and booked, labelled |
| Cancel % | rate | per 100 jobs |
| SOS waiting | count | now |
| Pins outside zone (7d) | count | demand you refused — where to draw next |
| Revenue today | **local currency only** | QAR / EGP / AED in that cell. Never sum the column. |
| Membership attach % | rate | hide or “n/a” if that country’s membership flag is off |

Click a **row** → enter that country’s admin. Click a **metric name** → 30-day sparkline **per country**, still not summed.

API: `GET /api/super/comparison?from=&to=` returns `{ countries: [{ code, brandName, currency, ...metrics }] }`. Each metric is `{ value, unit, currency: "QAR"|null }`. The UI must not add `value` across rows when `currency` is set.

**Do not** return a `totals.revenue` field. **Do not** convert EGP to QAR.

### Super: countries and flags

- List / create (inactive) / patch Country (brand, legal name, timezone, calling code, currency, support phone, `paymentAdapter`, flags).
- `paymentAdapter: "skipcash"` allowed only for `QA` until a later PSP phase.
- Pause: `active: false` — new customer bookings `COUNTRY_INACTIVE`; in-flight jobs finish. Confirm dialog. GM cannot pause.
- Flags per country: SOS, public signup, membership, job card pay, saved cards, auto-renew. Egypt can launch with membership off.

### Super: zones (draw / draft / publish)

This replaces “edit a rectangle in App Settings” as the source of truth for `countryFromPoint`.

- Map of one country at a time (not all techs on a world map).
- Draw polygons (Google Maps Drawing, existing maps key). Save GeoJSON on the Country: `zones: [{ id, name, draft: GeoJSON, published: GeoJSON|null, updatedAt, publishedAt, publishedBy }]`.
- **Draft** is what Super is editing. **Published** is what the customer app and `countryFromPoint` use.
- Publish is explicit. Undo = republish previous version. Keep last N versions (e.g. 20) on the country or a `CountryZoneVersion` collection.
- A GM may **request** a change (optional later). v1: only Super draws and publishes.
- Seed QA published zone = today’s Qatar rectangle as a polygon, so behavior does not change.
- Staging EG/AE: draw New Cairo / Abu Dhabi boxes as published only inside tests/staging seed, `active: false`.

`countryFromPoint(lat, lng)` uses **published** polygons of **active** countries only. Point in two zones is a config bug: prefer the smallest polygon and `alertOps`.

### Super: staff

- Create Country GM with `countryCode` required.
- List GMs and dispatcher counts per country.
- Super must not hire a technician into two countries.
- Emergency: deactivate all staff for a country (active=false on admins/techs with that code) — confirm + audit. Do not build this in the first Super PR if time is tight; list it as Super PR-2.

### Super: legal / brand fields (on the Country document)

Receipt legal name, support phone, policy URLs. Editing them is Super. Do not put WhatsApp numbers or store listings in v1 beyond empty optional URL fields.

### Super: not in v1 (do not build, do mention in the PR)

- Live map of every technician in every country.
- One SOS inbox for the group.
- FX “group revenue USD.”
- Call-center routing table (Abu Dhabi answers Egypt + UAE) — after Abu Dhabi is staffed.
- Academy pipeline (Amman → country assignment) — after Jordan exists.
- Finance ledger — keep `finance` per country; Super only links “open Egypt finance” when that host exists.
- GM in-app polygon editor.

### Super implementation slices

**S-0 (with Phase 2 APIs):** `GET/POST/PATCH /api/countries` Super-only. No UI required yet.

**S-1:** Host routing in `clicks-interface`: if hostname starts with `super.` (or env `VITE_ADMIN_SHELL=super`), render Super layout. Country GM 403/redirect. Super home = comparison table + enter-country. Comparison API. QA-only data is enough while EG is inactive (one row).

**S-2:** Zone draw / draft / publish. Wire `countryFromPoint` to published GeoJSON (fallback to today’s service-area rectangles if a country has no published zone, so QA does not break).

**S-3:** Pause, flags UI, GM create, audit list for zone publish / pause / enter-country.

Local/staging: `super.localhost` or a query `?shell=super` for Vite, documented in the PR. Do not add production DNS or Vercel domains in this work unless the human asks.

---

## Customer app: Talabat model (owner decision)

The customer app (`clicks-user`) works the way Talabat does. Implement this; do not re-open the “account is locked to one country” idea.

**Same as Talabat**

- One Play / App Store listing. No `clicks-user-eg`.
- First open: use GPS. If the pin sits in an **active** city polygon, preselect that market and confirm (“You look like you’re in Cairo — use Sanad Egypt?”). If GPS is off, unclear, or outside every polygon, show the list of **active** markets (brand names, not ISO codes).
- After that, **current market = current pin** (GPS on Home / SOS, or the pin they dropped for a scheduled booking). Changing the pin to Abu Dhabi switches the app to Sanad Abu Dhabi: map center, currency, support number, payment methods, membership tab on/off, brand name.
- If they land in a new country, confirm once (“Switch to Sanad Egypt?”). Do not silently rewrite an in-progress Qatar job.
- Language EN/AR is a separate control. Switching to Arabic does not switch country.
- One login. Same phone, same customer row, in Doha and in Cairo. Activity for the **current** market (like Talabat orders). An **open** job from another market still opens (they must be able to finish a live rescue). Past jobs in another market appear when they switch the pin back, or later from a “other countries” list — v1 can be “current market + any in-progress job.”
- Public config: `GET /api/config/public?lat=&lng=` returns that market’s `market` object. Without coords, return the last market the app stored, else the only active market (QA in production until others are on).
- Features that “vary per country, but only by a little”: cash vs SkipCash, membership, SOS flag, currency symbol, phone mask on register. Same screens.

**Not like Talabat (roadside-specific)**

- Coverage is a **city box**, not “deliver anywhere in Egypt.” A pin in Alexandria while only New Cairo is on → `OUTSIDE_COVERAGE`, same as a pin in the sea.
- Membership, prices, legal entity, and the technician who shows up are the **job’s** country. A customer with a Qatar package standing in New Cairo pays Egypt rules (cash, Egypt prices, Egypt techs). The Qatar package stays on the account for when the pin is in Qatar.
- Register phone mask follows **current market** (`+20` in Egypt, `+974` in Qatar). The stored number is still one E.164. Do not create a second customer because the prefix changed.
- Technician app is not Talabat. No country picker. See 3.3.

**Server rules that make this safe**

- Resolve country on **create SOS / create service request / create job** from lat/lng: `countryFromPoint(lat, lng)` → active area’s `country` → `getCountry(code)`. If none: `OUTSIDE_COVERAGE`. If country `active: false`: `COUNTRY_INACTIVE`.
- Do not trust a customer-supplied `country_code` for those creates. The pin is the source of truth (same as Talabat not letting you order Kuwait restaurants to a Cairo address).
- `req.country` for a **customer** on those routes is the resolved job country. For “list my jobs” with no pin, filter `customer_id` and optionally `countryCode` of the current market query param `?country=EG` from the app (the app already knows the pin). Never take `X-Country` from the customer.
- Snapshot `countryCode`, `currency`, `legalName` on the job at create. Pay and receipt use the snapshot.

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
  /** Operating zones. Customer GPS uses published GeoJSON only. */
  zones: [{
    id: String,
    name: String,                    // "New Cairo", "Doha metro"
    draft: Object,                   // GeoJSON Polygon | MultiPolygon
    published: Object | null,
    publishedAt: Date | null,
    publishedBy: ObjectId | null
  }],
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
- `countryFromPoint(lat, lng)` — published zone of an active country, else today’s service-area rectangle fallback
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

- `Customer` — `countryCode` is **last / home market**, not a lock. Existing rows backfill `QA`. New signups set it from the pin/GPS at register. They may book in another active market later; that does not rewrite this field unless you also store `lastMarketCode` on each session. Prefer `lastMarketCode` on the customer if you add a field, and keep `countryCode` as the backfill-compatible alias.
- `Technician`, `Admin` (field only; role work is Phase 2) — hired country, locked.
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

- **Technician:** `req.country = await getCountry(user.countryCode || "QA")`. Ignore `X-Country`.
- **Customer:** do not freeze `req.country` from the JWT. For SOS/booking, set `req.country` from the pin (`countryFromPoint`). For list endpoints, accept `?country=` only if it is an active code; default to the customer’s `lastMarketCode` / `countryCode` / `QA`. Ignore `X-Country`.
- **Admin:** if `role === "Super Admin"` and `X-Country` is set, use that code if the country exists, and write an audit row (`admin_country_switch`, from, to). Otherwise `req.country` is the admin’s country, default QA.
- Put `countryCode` on technician and admin JWTs. Customer JWT does not need a market claim; the pin does that work. Old tokens without a claim still resolve staff as QA.

Add role `Country GM` to the Admin enum. A Country GM has `countryCode` required. They cannot send `X-Country`. They can do what a local Admin can do inside that country (jobs, SOS, techs, customers, hours and prices once those screens exist). They cannot create countries, change currency, change `paymentAdapter`, or set `active`.

Do not build Super UI in this phase. JSON only (S-0):

- `GET /api/countries` — Super Admin sees all; anyone else sees their own.
- `POST /api/countries` — Super Admin, creates inactive only.
- `PATCH /api/countries/:code` — Super Admin. `code` is immutable. Refuses `paymentAdapter: "skipcash"` unless `code === "QA"`.
- `GET /api/super/comparison` — Super Admin only; 403 otherwise. Shape as in “Super home”. No `totals.revenue`.

### 2.2 Query helper

`withCountry(filter, req)` returns `{ ...filter, ...countryMatch(req.country.code) }`.

Use it on list endpoints for jobs, SOS, service requests, customers, technicians, leads, memberships, dashboard counts, heatmap. This is the bulk of the phase. Search for `.find(` in admin and tech controllers that return those collections.

A missing filter on a list is a bug. Add one integration test that creates a job with `countryCode: "EG"` directly in Mongo and proves:

- QA admin job list does not return it.
- A customer whose current market query is QA does not see it in Activity; the same customer with `?country=EG` (or an EG pin) does, if they own it.
- Super Admin with `X-Country: EG` can read it.
- Super Admin without the header does not see it in the default QA list.

### 2.3 Sockets and Redis

Prefix new rooms and new cache keys with the country code: `country:QA:job:<id>`, `clicks:QA:admin:payload:…`.

When touching an existing room name, keep the old name as an alias for QA for one release if mobile clients are already subscribed to the unprefixed room. Do not rename rooms in a way that silently drops live Qatar SOS. If unsure, leave room names alone and only add the country filter on the payload query. Note that choice in the PR.

### 2.4 Indexes (design only in the PR; migration is a separate human step)

Document, do not execute on production:

| Today | Target | Risk |
|---|---|---|
| `Customer.phone_number` unique | **keep global unique** (one Talabat-style account) | Do not migrate this to `(countryCode, phone)`. |
| `Vehicle.plateNumber` unique | unique `(countryCode, plateNumber)` | Same plate in two countries. |
| `VehicleInsurance.plateNumber` unique | same | |
| `SubscriptionPlan.code` unique | unique `(countryCode, code)` | Egypt may sell a plan also named `plus`. |
| `Job` reference unique, if global | unique `(countryCode, job_reference)` | Check `Job.js` before changing. |

Write `clicks-api/scripts/migrate-country-unique-indexes.js` as dry-run. It must refuse to run when any of those collections still has a document without `countryCode`. The human runs `--apply` later.

### 2.5 Tests

- Country GM token for EG gets 403 on a QA job.
- Customer token with `X-Country: EG` does not change market; only the pin / `?country=` does.
- Same customer can own a QA job and an EG job. QA admin sees only the QA job.
- Inactive country: `POST` booking with an EG pin returns 403 `COUNTRY_INACTIVE`.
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

### 3.2 Customer app (`clicks-user`) — Talabat behaviour

One binary. Do not add flavors. Follow the “Customer app: Talabat model” section; this is the screen list.

- Splash loads `GET /api/config/public?lat=&lng=` when the OS has a location; otherwise without coords.
- **First launch:** GPS in an active polygon → confirm that brand. Else a list of active brands. Persist `current_market`. If only QA is active, skip UI (production today).
- **Home / SOS / book:** camera and pin default to GPS. On pin change, if the polygon’s country ≠ `current_market`, confirm switch, then reload config (currency, flags, support phone, map). Copy: “outside our service area”, never “outside Qatar.”
- **Manual switch:** a country control (settings or the Home location chip), listing active markets by brand name, like Talabat’s country/address switch. Sets the map to that `mapCenter`. Does not call `X-Country`.
- **In-progress job** from another market: still reachable from Activity / notification. Do not cancel it by switching.
- Phone field on register: mask from **current** market. Stop hardcoding `+974`.
- Money: `market.currency` on pay buttons.
- Membership and SkipCash: only if **current** market flags say so. EG must not open SkipCash.
- `easy_localization` stays independent of market.

### 3.3 Technician app

No picker. Country comes from login. Map default center from `GET /api/config/public` market or from the technician profile. Currency label from the market. Do not finish Arabic in this phase.

### 3.4 Country ops web (`admin.clicks.qa`, `clicks-interface`)

- Country GM and dispatchers: no switcher. Shell shows their brand (“Sanad Egypt”).
- Super Admin reaching this host only after “enter country” from Super, or (during S-1 before Super ships) a one-time country picker then pin the session. Do not leave a permanent all-countries sidebar on this host.
- Do not draw zones here. Do not pause the country here. Do not show the comparison table here.

### 3.5 Super web (`super.clicks.qa`, same `clicks-interface`)

Implement S-1 then S-2 as in “Super HQ”. Until DNS exists, `VITE_ADMIN_SHELL=super` or hostname `super.*` selects the shell.

Must-have in the Super PRs:

- Comparison table (counts, minutes, rates, local-currency revenue cells).
- Enter country → `admin.clicks.qa`.
- Draw / draft / publish zone; `countryFromPoint` reads published.
- Pause market and per-country flags.
- Country GM create.
- GM hitting Super is redirected.

Must-not: world live map, group SOS inbox, summing revenue.

### 3.6 Staging proof (required)

Integration test, in-memory Mongo, fake SkipCash not used:

1. Activate EG in the test only.
2. Create **one** customer (Qatar phone is fine).
3. Book a service with a New Cairo pin. Job is `countryCode: "EG"`, `currency: "EGP"`, no SkipCash session, legal name Sanad Egypt.
4. The same customer books with a Doha pin. That job is `QA` / `QAR`.
5. QA admin job list includes only the Doha job.
6. A pin in Alexandria (outside the New Cairo box) is `OUTSIDE_COVERAGE`.
7. Complete the Egypt job as cash. Receipt legal name is `Sanad Egypt`.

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
- Production DNS for `super.clicks.qa` / Vercel domain (human; document the env).
- Store listings, WhatsApp numbers.
- FX dashboard or any `totals.revenue` across countries.
- Dual-country technicians.
- Membership that pays in another country (a Qatar package must not cover a Cairo job).
- Call-center routing and Academy assignment (after those sites exist).
- Live multi-country technician map.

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
- `clicks-api/clicks-admin-api/src/routes/super.js` — comparison + zone publish (Super only)
- Super shell routes/pages inside `clicks-interface` (host or `VITE_ADMIN_SHELL`)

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
- Flutter customer: public config with `lat/lng`, GPS + confirm, location chip to switch market, register phone mask from current market, Activity = current market + in-progress elsewhere
- `clicks-interface` shell split: ops vs Super; comparison table; zone drawing; enter-country
- `countryFromPoint` in `clicks-api/clicks-shared/utils/serviceAreas.js` (published GeoJSON, rectangle fallback)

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
2. **Auth `req.country`, `withCountry` on list endpoints, Country GM role, country + `GET /api/super/comparison` routes, leak tests.**
3. **Index migration script only (dry-run). No app behavior change.**
4. **Inactive EG and AE seeds, city boxes, Talabat-style customer GPS/pin market, `admin.clicks.qa` pinned shell, same-customer QA+EG cash booking test.**
5. **Super shell S-1:** host routing, comparison table, enter-country, GM bounce. QA-only row is enough.
6. **Super shell S-2 + S-3:** draw/draft/publish zones, `countryFromPoint` uses published GeoJSON, pause + flags + GM create + audit.

PRs 4–6 must not flip production flags. Seeds for EG/AE are `active: false` and the staging script is the only thing that activates them, and only outside production. Do not add production Vercel domains unless the human asks.

---

## Done means

- Phase 1: public config shows Sanad RSA / QA / QAR, new jobs are stamped QA, Qatar day bounds unchanged, New Cairo is outside coverage, existing payment tests pass.
- Phase 2: an EG row inserted in a test is invisible to QA lists; `X-Country` works for Super Admin only; Country GM cannot leave their country.
- Phase 3: the **same** customer can complete a cash job in New Cairo (EGP, Sanad Egypt, no SkipCash) and a Qatar job (QAR). A Dubai pin is outside Abu Dhabi. Production config still returns one market until someone sets `active: true`. GPS/pin switch is how the customer app changes country; language does not.
- Super: Country GM cannot load comparison. Super Admin sees one row per country with local `currency` on revenue cells and **no** summed revenue. Publishing a New Cairo polygon makes a pin inside it resolve `EG` and a pin in Alexandria `OUTSIDE_COVERAGE`. Pause EG → booking returns `COUNTRY_INACTIVE`. Enter-country is audited. QA coverage still matches today’s rectangle until a new polygon is published.

If a step would change what Qatar customers can do today (coverage, prices, SkipCash, membership, phone login): stop. That is a bug in the change, not a product decision.
