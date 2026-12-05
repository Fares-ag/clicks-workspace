# QTree HQ: head office API shapes

The exact JSON the Flutter "QTree HQ" app reads from the Sanad RSA admin server
(`clicks-admin-api`). Everything here was read from the code in this worktree:

- routes `src/routes/super.js`, `src/routes/auth.js`, `src/routes/dashboard.js`
- controllers `superController.js`, `superInsightsController.js`, `superWatchController.js`,
  `superExtrasController.js`, `superPeopleController.js`, `authController.js`, `dashboardController.js`
- services `superInsights.js`, `superFinance.js`, `superControl.js`, `superExtras.js`,
  `superPeople.js`, `superActions.js`, `superWatch.js`, `clicks-shared/services/countryZones.js`,
  `clicks-shared/services/currencyUsd.js`
- the website that already reads them: `clicks-interface/src/store/apiSlice.js`,
  `superInsightsApi.js`, `countryApi.js`, `pages/Super/*.jsx`

Examples are JSONC (JSON with `//` comments). Types: `int`, `num` (may be fractional),
`str`, `bool`, `date` (ISO-8601 string in UTC, e.g. `"2026-12-05T09:14:02.511Z"`),
`day` (`"YYYY-MM-DD"`), `month` (`"YYYY-MM"`), `id` (24-hex Mongo id string).
`?` after a type means it can be `null`. Mongo `Date` fields always arrive as ISO strings.

---

## 0. Conventions that apply everywhere

### 0.1 Base URL, headers

- Every path below is under `/api` (e.g. `POST {BASE}/api/auth/login`). The website's
  `VITE_API_BASE_URL` already ends in `/api`.
- Auth: `Authorization: Bearer <accessToken>` on every call except login and refresh.
- `X-Country: <CODE>` (two letters, e.g. `QA`, `EG`): only a Super Admin's header is read;
  from anyone else it is ignored. All `/super/*` answers walk every country by themselves, so
  the app should **not** send `X-Country` to `/super/*`. It is needed only for
  `GET /dashboard/summary` (one country's own dashboard). An unknown code is refused with
  `400 { "message": "No such country", "code": "COUNTRY_NOT_FOUND" }`. Each new country entered
  this way is written to the audit log (at most once per admin per country per 15 minutes).
- Bodies are JSON (`Content-Type: application/json`).

### 0.2 Who may call

All `/super/*` routes and `/auth/two-step*` need role `"Super Admin"` (head office). Login does
**not** check the role: a dispatcher or Country GM gets tokens too, and is then refused on every
`/super/*` call with `403 Forbidden for this role`. The app must check `user.role === "Super Admin"`
right after login and refuse anyone else itself.

### 0.3 Error answers (all JSON `{ "message": str, "code"?: str, ... }`)

| Status | Body `message` (and `code`) | Where it comes from | What the app should do |
|---|---|---|---|
| 401 | `No token provided` | no `Authorization` header | go to sign-in |
| **403** | `Invalid token` | access token **expired** or bad signature (`jwt.verify` failed) | refresh once, retry; this is the normal "8 hours are up" case, and it is a 403, not a 401 |
| 401 | `Session expired` | the admin row is gone, or its `authTokenVersion` was raised (account switched off by head office signs out everywhere) | refresh once; refresh will also answer 401, then sign out |
| 403 | `Account is deactivated. Please contact an administrator.` | account switched off | sign out |
| 403 | `Forbidden for this role` | not a Super Admin, or account inactive (`requireRoles`) | if a refresh does not fix it, show "head office only" and sign out |
| 403 | with a `code` (`COUNTRY_FORBIDDEN`, ...) | a rule refusal on a live session | show the message, do NOT refresh (the website skips refresh when a 403 has a `code`) |
| 400 | `No such country`, `COUNTRY_NOT_FOUND` | bad `X-Country` | show |
| 400 / 404 / 409 | service's own sentence | validation on writes (see each endpoint) | show the `message` as is; it is written for people |
| 429 | `Too many login attempts from this IP. Please try again after 15 minutes.` | `authLimiter`: 10 requests per IP per 15 min, **shared** by `/auth/login`, `/auth/two-step/start`, `/confirm`, `/off` (also forgot/reset password) | show, back off |
| 500 | `Failed to load ...` / `... was not ...` | anything that threw | show, allow retry |
| 503 | `Auth temporarily unavailable` / `Auth is not configured` | database blip during auth | keep the session, retry later |

The website's rule (`apiSlice.js` `baseQueryWithReauth`), worth copying: on **401 or 403 without a
`code`**, call `/auth/refresh-token` once (one refresh at a time, other requests wait), then retry
the request once. Sign out only if the refresh itself answers 401/403. 5xx, 408, 429 and network
failures keep the session (the website retries the refresh after 1, 2, 5, 10 s).

Express's own 404 for an unknown path is HTML, not JSON.

### 0.4 Shared shapes

**Money** (`money()` in `currencyUsd.js`). Every amount for one country comes as:

```jsonc
{ "amount": 1520.5,      // num, in the country's OWN currency (QAR, EGP...), rounded to 2 places
  "currency": "QAR",     // str?, ISO code of that currency
  "usd": 417.72 }        // num?, the same in US dollars; null when the country has no dollar rate
```

Dollar rate = units of the country's currency per 1 USD. Pegged currencies have one built in
(USD 1, QAR 3.64, AED 3.6725, SAR 3.75, BHD 0.376, OMR 0.3845, JOD 0.709). A floating currency
(EGP) has `usd: null` until head office sets a rate. Never add `amount`s of two countries; group
totals are given separately, in dollars only, as fields ending in `_usd`. Monthly figures
(financials, trend, costs) use the rate that was in force in that month.

**Country head** (`head()` in `superInsights.js`), spread into most per-country rows:

```jsonc
{ "code": "QA",                 // str, ISO-2
  "name": "Qatar",              // str, country.names.en (falls back to code)
  "currency": "QAR",            // str
  "timezone": "Asia/Qatar",     // str, IANA
  "active": true }              // bool, the country is open to customers
```

**Period** (`parsePeriod`): answers that take a range echo it back:

```jsonc
{ "from": "2026-11-06", "to": "2026-12-05", "days": 30 }   // day, day, int (inclusive count)
```

Each country reads those calendar days by its own clock (its `timezone`).

**Rates.** Every `*_rate`, `share`, `conversion`, `margin`, `utilisation`, `attach_rate`,
`*_reached`, `completion_rate` is a **percent 0 to 100** with one decimal (e.g. `12.5` means
12.5 %), or `null` when the denominator is 0. `changes.*` are percent change against the period
before (one decimal, `null` when the earlier figure was 0), except `changes.cancel_rate` in the
overview, which is a difference in **percentage points**.

**Timings.** `minutes_*` fields are minutes with one decimal. "Time to assign" = job made to
technician assigned; "time to arrive" = assigned to arrived. A timing is counted only when both
ends exist, the second is after the first, and it is at most 6 hours (longer = booking for later).
Ratings are 1 to 5 stars, two decimals. The few `seconds` / `hours` fields say so in their name.

### 0.5 Query parameters used by most `/super/insights/*` reads

| Param | Format | Default | Notes |
|---|---|---|---|
| `from`, `to` | `YYYY-MM-DD` | last 30 days up to today | swapped if reversed; at most 366 days (older `from` is pulled in). "Today" is the server's **UTC** date. |
| `countries` | `QA,EG` | every country | comma list; anything not two letters is ignored; codes that do not exist simply give no row |
| `month` | `YYYY-MM` | current UTC month | financials, trend, board pack |

The website's period picker (`superKit.jsx` `PERIODS` / `usePeriod`) sends only `from`/`to`,
computed on the device from UTC dates (`toISOString().slice(0,10)`):

| key | label | from | to |
|---|---|---|---|
| `today` | Today | today | today |
| `7` | 7 days | today - 6 | today |
| `30` (default) | 30 days | today - 29 | today |
| `90` | 90 days | today - 89 | today |
| `month` | This month | `YYYY-MM-01` | today |
| `custom` | two date inputs | chosen | chosen |

There is no `period=` parameter on the server. Caveat: between 00:00 and 03:00 Qatar time the UTC
date is still yesterday, so "today" from a phone in Doha should be computed in UTC the same way, or
sent as the local date on purpose.

### 0.6 Caching

Every `GET /super/insights/*` answer that goes through `answer()` is remembered per exact query for
a short time, so polling faster than this gains nothing: overview 20 s, operations 30 s, customers
30 s, map/live 10 s, map/heat 30 s, financials 30 s, trend 60 s, alerts 15 s, digest 60 s,
cash-chase 30 s, launch 15 s, league 30 s, sensitive 15 s, shift-cover 60 s. Any head-office write
(tasks, notes, costs, account on/off, budget...) clears it. The website polls alerts every 60 s,
live map every 15 s, health every 60 s.

---

## 1. Auth

### 1.1 `POST /auth/login`

Rate limited (see 0.3). One endpoint, up to three steps; resend **everything** from earlier steps
each time.

Request:

```jsonc
{ "email": "ops@qtree.qa",      // str, matched case-insensitively, max 254
  "password": "...",            // str, max 200
  "code": "123456",             // str?, 6 digits from the authenticator app; only when asked (step two_step)
  "newPassword": "..." }        // str?, only when asked (step new_password)
```

Order of the server's checks and its answers:

1. No such email: `401 { "message": "Invalid credentials" }`
2. Account switched off: `403 { "message": "Account is deactivated. Please contact an administrator." }`
3. Wrong password: `401 { "message": "Invalid credentials" }`
4. Two-step is on for this account and no `code` sent: `200 { "step": "two_step" }` (no tokens)
5. Wrong or already-used code: `401 { "message": "That code is not right. Use the newest code in your app.", "step": "two_step" }`.
   The code is checked against the current 30-second step and one either side, and a code is used up only when sign-in completes, so the same code may be sent again with the new password.
6. Head office asked this person to choose a new password and no `newPassword` sent: `200 { "step": "new_password" }`
7. New password refused: `400 { "message": <reason>, "step": "new_password" }`. Reasons, exactly:
   `Use at least 10 characters`, `That password is too long` (>200), `Use letters and at least one number`,
   `That password is too easy to guess`, `Do not use your email address in the password`,
   `Choose a password you have not used here before`.
8. Success, `200`:

```jsonc
{ "accessToken": "eyJ...",     // str, JWT HS256, lives 8 hours
  "refreshToken": "eyJ...",    // str, JWT, lives 7 days; NOT renewed by refresh (sign in again after 7 days)
  "user": {
    "id": "65f0...",           // id
    "firstName": "Tarek",      // str
    "lastName": "S",           // str
    "role": "Super Admin",     // str: "Admin" | "Super Admin" | "Country GM" | "Job Dispatcher" | "Coordinator" | "Call Center Agent" | "Mobile Support Specialist"
    "email": "ops@qtree.qa",   // str, as stored (lower case)
    "phone": "+974...",        // str
    "profilePicture": "..."    // str?, may be missing (undefined, so the key is absent)
  } }
```

Server failure: `503 { "message": "Auth temporarily unavailable" }`.

JWT payload (both tokens): `{ id, role, email, authTokenVersion: int, countryCode: str, iat, exp }`.
Decoding `exp` locally lets the app refresh shortly before the 8 hours are up.

### 1.2 `POST /auth/refresh-token`

Not rate limited, no `Authorization` header needed.

Request `{ "refreshToken": "eyJ..." }`. Success `200 { "accessToken": "eyJ..." }` (only that key;
role is re-read from the database and baked into the new token).

Errors: `401 No refresh token` (missing/not a string), `401 Invalid refresh token` (bad/expired),
`401 Account no longer exists`, `403 Account is deactivated`, `401 Session expired` (token version
changed: switched off or signed out everywhere), `503 Auth is not configured` /
`Auth temporarily unavailable`. Any 401/403 here = sign out.

### 1.3 `GET /auth/me`

Any signed-in admin. `200 { "user": { id, firstName, lastName, role, email, phone, profilePicture } }`
(same `user` shape as login). Errors: the auth errors of 0.3, plus `401 Account no longer exists`,
`403 Account is deactivated`, `503 Auth temporarily unavailable`.

### 1.4 Two-step sign-in (Super Admin only, each person for themselves)

| Call | Body | 200 answer | Errors |
|---|---|---|---|
| `GET /auth/two-step` | none | `{ "enabled": bool, "enabled_at": date? }` | 401 `Account no longer exists`, 500 `Failed to load two-step sign-in` |
| `POST /auth/two-step/start` (rate limited) | none | `{ "key": str, "link": str }` | **409** `Two-step sign-in is already on`; 500 `Two-step sign-in could not be started` |
| `POST /auth/two-step/confirm` (rate limited) | `{ "code": "123456" }` | `{ "enabled": true }` | 400 `Start again: there is no key waiting to be confirmed`; 400 `That code is not right. Use the newest code in your app.`; 500 |
| `POST /auth/two-step/off` (rate limited) | `{ "code": "123456" }` | `{ "enabled": false }` (also when it was already off) | 400 `That code is not right. Use the newest code in your app.`; 500 |

`key` is the base32 secret to type into an authenticator app; `link` is
`otpauth://totp/Sanad%20RSA%3A<email>?secret=<key>&issuer=Sanad%20RSA&algorithm=SHA1&digits=6&period=30`
(draw it as a QR code, or open it). Start only stores the key as pending; nothing is in force until
confirm succeeds. Turning off needs a current code, so a lost phone is handled by another Super
Admin with `POST /super/people/:id/two-step/reset` (section 6.5).

---

## 2. Overview, alerts, digest

### 2.1 `GET /super/insights/overview?from&to&countries`

Website: `SuperOverview.jsx` with `usePeriod`, the wall with `from=to=today`.

```jsonc
{
  "period": { "from": "2026-11-06", "to": "2026-12-05", "days": 30 },
  "previous_period": { "from": "2026-10-07", "to": "2026-11-05", "days": 30 },   // the same length straight before
  "total": {                          // all countries; counts summed, money in US dollars only
    "countries": 2,                   // int, rows included
    "jobs": 812,                      // int, jobs MADE in the period
    "completed": 640,                 // int, of those, completed
    "cancelled": 91,                  // int
    "cancel_rate": 11.2,              // num? percent
    "revenue_usd": 61234.5,           // num, completed jobs' price, in USD
    "revenue_usd_complete": true,     // bool, false = a country with money has no dollar rate and is left out
    "technicians_with_jobs": 57,      // int
    "new_customers": 210,             // int, sign-ups in the period
    "customers": 15890,               // int, all customers ever (not deleted)
    "changes": {                      // percent change vs previous_period (null when it was 0)
      "jobs": 8.4, "revenue_usd": -2.1, "completed": 5.0
    },
    "daily": [                        // one per day of the period, oldest first
      { "day": "2026-11-06", "jobs": 25, "revenue_usd": 1890.11, "new_customers": 7 }
    ]
  },
  "countries": [
    {
      // country head
      "code": "QA", "name": "Qatar", "currency": "QAR", "timezone": "Asia/Qatar", "active": true,
      // totals for the period (jobs made in it), see "Ops totals" below
      "jobs": 800, "completed": 632, "cancelled": 90, "assigned": 760, "arrived": 700, "paid": 600,
      "cancel_rate": 11.3, "completion_rate": 79.0,
      "revenue": { "amount": 221000, "currency": "QAR", "usd": 60714.29 },
      "average_job": { "amount": 349.68, "currency": "QAR", "usd": 96.07 },
      "minutes_to_assign": 4.2, "minutes_to_arrive": 23.8, "minutes_on_site": 31.5,
      "rating": 4.71, "rated": 210, "technicians_with_jobs": 55,
      "previous": { /* the same Ops totals object, for previous_period */ },
      "series": [ /* Daily point, one per day, see below */ ],
      "customers": { /* Customer counts, see below */ },
      "changes": {
        "jobs": 8.1,          // percent
        "revenue": -1.9,      // percent, on the country's own currency
        "completed": 4.7,     // percent
        "cancel_rate": -0.8   // PERCENTAGE POINTS (this period's rate minus the last one)
      }
    }
  ]
}
```

**Ops totals** (`opsTotals`), all for jobs made in the period:

| key | type | meaning |
|---|---|---|
| `jobs` | int | jobs made |
| `completed` / `cancelled` | int | of those, now completed / cancelled |
| `assigned` | int | got a technician (has `assigned_at`) |
| `arrived` | int | technician arrived (has `arrived_at`) |
| `paid` | int | completed and paid (`paid` or `partially_refunded`) |
| `cancel_rate`, `completion_rate` | num? | percent of `jobs` |
| `revenue` | Money | sum of `price` of the completed ones |
| `average_job` | Money | revenue / completed (0 when none) |
| `minutes_to_assign`, `minutes_to_arrive` | num? | averages, rule in 0.4 |
| `minutes_on_site` | num? | average started to completed |
| `rating` | num? | average stars of rated jobs |
| `rated` | int | how many were rated |
| `technicians_with_jobs` | int | distinct technicians assigned |

**Daily point** (`dailySeries`), one per local day:

```jsonc
{ "day": "2026-11-06", "jobs": 25, "cancelled": 3, "cancel_rate": 12.0,
  "completed": 20,              // completed jobs made that day
  "revenue": 7020,              // num, OWN currency (plain number here, not a Money object)
  "revenue_usd": 1928.57,       // num?, null without a rate
  "minutes_to_assign": 3.9, "minutes_to_arrive": 22.0,   // num?
  "rating": 4.8,                // num?
  "technicians_with_jobs": 14, "new_customers": 7 }
```

**Customer counts** (`customers()`):

```jsonc
{ "total": 15000,               // int, customers who signed up in this country, ever
  "new": 200,                   // int, signed up in the period
  "active": 520,                // int, distinct customers with a job made in the period
  "served_ever": 9000,          // int, customers with at least one completed job, ever
  "repeat_customers": 2100,     // int, of those, 2+ completed jobs
  "repeat_rate": 23.3,          // num? percent of served_ever
  "new_who_booked": 80,         // int, of the new ones, how many have any job
  "signup_to_first_job": 40.0 } // num? percent of new
```

### 2.2 `GET /super/insights/alerts?countries`

Website: `SuperAlerts.jsx`, polled every 60 s; badge in the head office menu.

```jsonc
{
  "at": "2026-12-05T09:14:02.511Z",
  "counts": { "urgent": 1, "warning": 3, "note": 2, "total": 6 },
  "alerts": [                      // sorted urgent, then warning, then note
    {
      "severity": "urgent",        // "urgent" | "warning" | "note"
      "kind": "sos_waiting",       // see list below
      "country": "QA",
      "country_name": "Qatar",
      "title": "2 SOS waiting, the oldest for 17 minutes",   // str, ready to show
      "detail": "Nobody has taken these requests yet.",      // str, ready to show (may hold "QAR 1,200 ($329.67)")
      "open": "/sos"               // str?, a page of the COUNTRY ADMIN website ("/jobs", "/sos", "/live-map") or null
    }
  ]
}
```

`kind` values and when they appear: `slow_assign`, `slow_arrive` (today's average over at least 3
jobs is above the country's target; urgent when over twice it), `sos_waiting` (see below),
`no_technicians` (open country, nobody online; urgent), `cancellations`
(8+ jobs today and 25 %+ cancelled), `outside_zone` (10+ pins refused this week; note), `unpaid`
(finished jobs unpaid over 30 days), `cash_not_settled` (technicians holding cash, no settlement
for 14 days), `no_usd_rate`, `no_gm` (note), `no_finance` (note), `zone_draft` (note),
`no_zone` (open, non-Qatar country with no published zone). There is no id: the pair
`country + kind` is unique per answer.

`sos_waiting` rule: in the last commit, an SOS still `pending` for 5+ minutes is a warning, urgent
at 15+ (title `"N SOS waiting, the oldest for M minutes"`). The worktree's **uncommitted**
`superFinance.js` (being edited by another session on 5 Dec) changes it to: SOS requests `pending`
or `in_call`, plus jobs made from an SOS that are still `pending` with no technician, counted from
when the customer asked; in an open country urgent from 2 minutes, in a closed one warning at 5,
urgent at 15. Titles become `"An SOS has waited M minutes"` (one) or `"N SOS waiting, the oldest for
M minutes"`, detail `"No technician has been sent yet."` / `"No technician has been sent to any of
them yet."`. The JSON shape is the same either way; only show `title`/`detail` as given.

### 2.3 `GET /super/insights/digest`

No params. Yesterday (server UTC date minus one) for every country, as the morning email would be.

```jsonc
{ "day": "2026-12-04",
  "subject": "Sanad RSA head office: 2026-12-04",
  "text": "Sanad RSA head office, 2026-12-04\n\nAll countries: 30 jobs, ...",   // str, plain text, \n separated
  "html": "<div style=...>...</div>",                                       // str
  "alerts": { "urgent": 0, "warning": 2, "note": 1, "total": 3 },            // the alert counts now
  "total": { "jobs": 30, "completed": 25, "revenue_usd": 2410.5 } }          // UNCOMMITTED addition (see note)
```

`total` (yesterday's group jobs made, completed, revenue in USD) exists only in the worktree's
uncommitted `superFinance.js` (another session, 5 Dec, "for the morning push on the phone app").
Treat it as optional until that is committed and deployed.

---

## 3. Maps

### 3.1 `GET /super/insights/map/live?countries`

No period. Website polls every 15 s (server memo 10 s).

```jsonc
{
  "at": "2026-12-05T09:14:02.511Z",
  "total": { "online": 12, "on_job": 7, "sos_waiting": 1, "jobs_under_way": 9 },   // ints, all countries
  "countries": [
    {
      "code": "QA", "name": "Qatar", "currency": "QAR", "timezone": "Asia/Qatar", "active": true,
      "center": { "lat": 25.2854, "lng": 51.531 },     // num?, num? the country's map centre
      "zones": [ { "id": "doha", "name": "Doha", "shape": { /* GeoJSON Polygon or MultiPolygon, [lng, lat] */ } } ],  // published zones only
      "counts": {
        "online": 10,            // technicians "Online"
        "on_job": 6,             // technicians "On Job"
        "without_position": 1,   // online/on job but no usable GPS fix (not on the map)
        "sos_waiting": 1,        // SOS "pending" or "in_call"
        "jobs_under_way": 8      // jobs in assigned/accepted/en_route/arrived/in_progress/on_hold
      },
      "technicians": [
        { "id": "...", "name": "Ali K", "status": "Online",   // "Online" | "On Job"
          "lat": 25.3, "lng": 51.5,
          "stale": false }        // bool, no heartbeat or location for over 5 minutes
      ],
      "sos": [
        { "id": "...", "status": "pending",   // "pending" | "in_call"
          "lat": 25.3, "lng": 51.5, "waiting_minutes": 4 }   // int, whole minutes since made
      ],
      "jobs": [
        { "id": "...", "status": "en_route", "service": "Towing", "lat": 25.3, "lng": 51.5 }   // service = jobType
      ]
    }
  ]
}
```

Lists leave out anything without a real position (missing, or 0,0), so list lengths can be smaller
than `counts`.

### 3.2 `GET /super/insights/map/heat?from&to&countries&layer&service&hourFrom&hourTo&grid`

| Param | Values | Default |
|---|---|---|
| `layer` | `demand` (jobs made), `response` (minutes to assign), `arrival` (minutes to arrive), `lost` (cancelled jobs) | `demand` (anything else becomes demand) |
| `service` | a job type string, e.g. `Towing` | all |
| `hourFrom`, `hourTo` | ints 0 to 23, local hour the job was made; both needed; `hourFrom > hourTo` wraps over midnight | all hours |
| `grid` | cell size in degrees, 0.002 to 0.05 | 0.01 (about 1 km) |

```jsonc
{
  "period": { "from": "...", "to": "...", "days": 30 },
  "layer": "demand",
  "countries": [
    {
      "code": "QA", "name": "Qatar", "currency": "QAR", "timezone": "Asia/Qatar", "active": true,
      "center": { "lat": 25.28, "lng": 51.53 },
      "layer": "demand",
      "grid": 0.01,                  // num, the cell size used
      "jobs": 790,                   // int, jobs on the map (sum of points[].jobs)
      "points": [                    // up to 4000 cells, busiest first
        { "lat": 25.29, "lng": 51.52,   // average position of the jobs in the cell
          "jobs": 41,
          "minutes": 22.4,              // ONLY on response/arrival layers; key absent otherwise
          "weight": 41 }                // what to draw: jobs, or minutes on the two speed layers
      ],
      "busiest": [ { "lat": 25.29, "lng": 51.52, "jobs": 41, "minutes": 22.4 } ],  // top 5 by jobs; minutes absent on demand/lost
      "slowest": [ /* up to 5 full points with jobs >= 3, slowest first; [] on demand/lost */ ],
      "zones": [ { "id": "doha", "name": "Doha", "shape": { /* GeoJSON */ } } ],
      "refused_pins": [ { "lat": 25.9, "lng": 51.1, "kind": "sos" } ],   // pins refused for being outside every zone in the period; kind is a str from CoverageMiss
      "idle_technicians": [ { "lat": 25.3, "lng": 51.5 } ]              // technicians Online right now (not on a job)
    }
  ]
}
```

---

## 4. Money

### 4.1 `GET /super/insights/financials?month&countries`

Months are each country's own calendar months. Revenue/cost/gross profit are the same sums the
country's finance portal uses, for jobs **completed** in the month. Every Money object here uses
that month's dollar rate.

```jsonc
{
  "month": "2026-11",
  "total": {                             // the group, US dollars only
    "complete": true,                    // bool, false = some country's money left out (no rate)
    "missing_rate": [],                  // [str] country codes with no dollar rate
    "jobs": 640,                         // int, completed jobs
    "revenue_usd": 60714.29,
    "cost_usd": 30000.0,                 // job costs (technician pay, parts...)
    "gross_profit_usd": 30714.29,
    "margin": 50.6,                      // num? percent
    "running_costs_usd": 8000.0,         // field costs + head-office-written overheads
    "profit_usd": 22714.29,              // gross profit minus running costs
    "previous_revenue_usd": 58000.0,
    "revenue_change": 4.7,               // num? percent
    "refunded_usd": 120.0,
    "unpaid_usd": 900.0,                 // completed jobs still unpaid, as it stands now
    "cash_with_technicians_usd": 2100.0,
    "cash_in_boxes_usd": 5400.0,
    "forecast_revenue_usd": 61000.0,     // where the month is heading (= actual when the month is over)
    "target_revenue_usd": 70000.0,       // sum of the countries' targets (0 when none)
    "revenue_per_job_usd": 94.87,
    "share_of_revenue": [ { "code": "QA", "name": "Qatar", "usd": 60714.29, "share": 100.0 } ]  // usd num?, share percent
  },
  "budget": null,                        // or Budget progress, see below; null when no budget is set
  "countries": [ /* Country month, below */ ]
}
```

**Budget progress** (`budgetProgress`, from `/super/settings` budget):

```jsonc
{ "revenue": { "target": 70000, "actual": 60714.29, "reached": 86.7, "forecast": 62000.5, "forecast_reached": 88.6 },  // or null if that line has no target
  "profit":  { /* same, or null */ },
  "jobs":    { /* same, counts */ },
  "running": true,       // bool, the month is the current UTC month
  "complete": true }     // bool, same as total.complete
```
`target`/`actual`/`forecast` are USD (jobs line: counts); `reached`/`forecast_reached` percent.

**Country month** (`financials()`):

```jsonc
{
  "code": "QA", "name": "Qatar", "currency": "QAR", "timezone": "Asia/Qatar", "active": true,
  "month": "2026-11",
  "usd_rate": 3.64,                      // num?, units of currency per USD in force that month
  "usd_rate_source": "peg",              // "set" | "peg" | "none"
  "jobs": 640,                           // int, completed in the month
  "truncated": false,                    // bool, true = too many jobs to scan, figures are partial
  "revenue": Money, "cost": Money, "gross_profit": Money,
  "margin": 50.6,                        // num? percent
  "refunded": Money, "waived": Money,
  "running_costs": Money,                // = field_costs + overheads
  "field_costs": Money,                  // petrol and work expenses from technicians' closed settlements
  "overheads": Money,                    // running costs head office wrote for the month (rent, salaries...)
  "profit": Money,                       // gross profit minus running costs
  "year_ago": { "month": "2025-11", "jobs": 300, "revenue": Money,
                "revenue_change": 102.3, "jobs_change": 113.3 },     // percent, null when last year was 0
  "head_office_fee": { "percent": 5, "due": Money },                  // or null when no fee is set
  "tax": { "name": "VAT", "percent": 14, "registration_number": "", // or null when no tax / 0 %
           "within_revenue": Money, "revenue_before_tax": Money },  // prices include tax
  "previous": { "month": "2026-10", "jobs": 600, "revenue": Money, "gross_profit": Money },
  "changes": { "revenue": 4.7, "gross_profit": 3.0, "jobs": 6.7 },    // percent
  "per_job":         { "revenue": Money, "cost": Money, "gross_profit": Money },
  "per_technician":  { "technicians": 55, "revenue": Money, "gross_profit": Money, "jobs": 11.6 },  // jobs num? per technician
  "per_online_hour": { "hours": 3200.5, "revenue": Money, "gross_profit": Money },               // hours = technicians' online hours in the month
  "payment_methods": [ { "method": "cash", "jobs": 300, "share": 46.9, "revenue": Money } ],  // method: card|wallet|cash|fawran|membership|waived|pay_later|"not recorded"
  "audit": { "audited": 500, "not_audited": 140, "share": 78.1 },
  "settlements": { "closed": 40,            // technicians' settlements closed in the month
                   "cash_to_collect": Money, "received": Money, "short": Money, "over": Money },
  "cash": {                                 // AS IT STANDS NOW, current rate
    "with_technicians": Money, "technicians_holding": 9, "overdue_technicians": 2,  // overdue = holding, no settlement for 14 days
    "overdue": Money, "in_cash_box": Money, "received": Money, "deposited": Money },
  "unpaid": {                               // completed, unpaid, price > 0, now
    "jobs": 12, "amount": Money,
    "buckets": [ { "key": "week",  "label": "Up to 7 days", "jobs": 5, "amount": Money },
                 { "key": "month", "label": "8 to 30 days", "jobs": 4, "amount": Money },
                 { "key": "older", "label": "Over 30 days", "jobs": 3, "amount": Money } ] },
  "target": {
    "monthly_revenue": Money,               // or null when not set
    "monthly_jobs": 700,                    // int?
    "revenue_reached": 86.7, "jobs_reached": 91.4,   // percent?
    "running": true,                        // bool, the month is still running
    "days_elapsed": 5, "days_in_month": 30,
    "forecast_revenue": Money, "forecast_jobs": 3840,  // straight-line to month end (= actual when finished)
    "forecast_reached": 548.6 }             // percent?
}
```

### 4.2 `GET /super/insights/financials/trend?month&months&countries`

`month` = last month shown (default current), `months` = 2 to 12 (default 6; website sends 6).

```jsonc
{ "months": ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
  "total": [ { "month": "2026-07", "jobs": 500, "revenue_usd": 50000.0, "gross_profit_usd": 25000.0 } ],
  "countries": [
    { "code": "QA", "name": "Qatar", "currency": "QAR", "timezone": "Asia/Qatar", "active": true,
      "points": [ { "month": "2026-07", "jobs": 500, "revenue": Money, "gross_profit": Money } ] } ] }
```
Each point's Money uses that month's rate. `total[i]` lines up with `months[i]` and `points[i]`.

### 4.3 `GET /super/insights/cash-chase?limit&countries`

`limit` 1 to 200, default 50 (per list, per country).

```jsonc
{ "at": "2026-12-05T09:14:02.511Z",
  "countries": [
    { "code": "QA", "name": "Qatar", "currency": "QAR", "timezone": "Asia/Qatar", "active": true,
      "with_technicians": Money,          // all cash held by technicians now
      "technicians_holding": 9,           // int, how many hold cash (before the limit)
      "technicians": [                    // never settled first, then longest wait, then most cash
        { "id": "...", "name": "Ali K",
          "active": true,                 // bool, the technician account is on
          "cash": Money,
          "last_settled": "2026-11-20T...",   // date? of the last closed settlement
          "days_since": 15,               // int?, whole days; null = never settled
          "overdue": true } ],            // bool, never settled or over 14 days
      "unpaid_jobs": [                    // completed, unpaid, price > 0, oldest first
        { "id": "...", "reference": "JOB-1234",   // job_reference or last 8 of the id, upper case
          "customer": "Ahmed", "service": "Towing",
          "technician": "Ali K",          // str?
          "amount": Money,
          "finished": "2026-10-01T...",   // date, completed_at or createdAt
          "days": 65 } ] } ] }            // int, whole days since finished
```

---

## 5. Operations and people lists

### 5.1 `GET /super/insights/operations?from&to&countries`

Website: `SuperOperations.jsx`. Heavy (several aggregations per country).

```jsonc
{ "period": { "from": "...", "to": "...", "days": 30 },
  "countries": [
    { /* country head */
      "totals": { /* Ops totals (2.1) */ },
      "series": [ /* Daily point (2.1) */ ],
      "funnel": {
        "stages": [                       // always these five, in this order
          { "key": "jobs", "label": "Jobs made", "value": 800, "share": 100.0 },
          { "key": "assigned", "label": "Technician assigned", "value": 760, "share": 95.0 },
          { "key": "arrived", "label": "Technician arrived", "value": 700, "share": 87.5 },
          { "key": "completed", "label": "Completed", "value": 632, "share": 79.0 },
          { "key": "paid", "label": "Paid", "value": 600, "share": 75.0 } ],   // share = percent of jobs made
        "app_requests": {
          "sos":      { "count": 300, "became_jobs": 270, "share": 90.0 },   // SOS from the app in the period
          "bookings": { "count": 120, "became_jobs": 100, "share": 83.3 } } },
      "busy_hours": {
        "matrix": [[0, 1, /* ...24 ints */]],       // 7 rows (0 = Sunday ... 6 = Saturday) x 24 hours, local clock, jobs made
        "busiest": { "weekday": 4, "hour": 19, "jobs": 30 } },   // or null
      "services": [ { "service": "Towing", "jobs": 300, "share": 37.5, "completed": 250, "revenue": Money } ],  // service "Other" when missing
      "cancellations": {
        "total": 90,
        "by": [ { "key": "customer", "jobs": 50, "share": 55.6 }, { "key": "technician", ... },
                { "key": "admin", ... }, { "key": "unknown", ... } ],    // always these four keys
        "reasons": [ { "reason": "Customer not reachable", "jobs": 20, "share": 22.2 } ] },  // top 8; "No reason given" for blanks
      "quality": {
        "rating": 4.71, "rated": 210,     // by when the rating was GIVEN in the period
        "stars": [ { "stars": 5, "count": 180, "share": 85.7 }, /* 4,3,2,1 */ ],
        "low_ratings": 8,                 // 1 and 2 stars
        "complaints": 12,                 // contact-us messages + support tickets in the period
        "complaints_per_100_jobs": 1.5,   // num?
        "refunds": 3, "refunded": Money,  // refunds requested/processing/succeeded in the period
        "refund_rate": 0.5 },             // percent of completed jobs that had a refund
      "technicians": {
        "roster": 70,                     // approved and switched on
        "active": 55,                     // with at least one job in the period
        "jobs_per_technician": 11.5,      // completed per active technician
        "hours_online": 3200.5, "hours_on_jobs": 900.2,   // num?, hours
        "utilisation": 28.1,              // percent of online time spent on jobs
        "top":    [ { "id": "...", "name": "Ali K", "jobs": 40, "completed": 38, "cancelled": 1,
                      "revenue": Money, "rating": 4.9, "hours_online": 120.5, "jobs_per_online_hour": 0.32 } ],  // 5 most completed
        "bottom": [ /* same shape, 5 fewest completed (least first); [] when 5 or fewer people */ ] },
      "launch": { "first_job": "2024-03-02",            // day? local day of the country's first job
                  "weeks": [ { "week": 1, "jobs": 12 } ] } } ] }   // up to 26 weeks from the first job
```

### 5.2 `GET /super/insights/league?from&to&countries&limit`

Every country's technicians in one table. `limit` 1 to 200, default 30.

```jsonc
{ "period": { ... },
  "technicians": 61,                     // int, everyone with a job in the period (before the limit)
  "total": { "completed": 640, "revenue_usd": 60714.29, "complete": true },
  "rows": [
    { "rank": 1, "id": "...", "name": "Ali K", "active": true,
      "country": "QA", "country_name": "Qatar",
      "given": 40,                       // jobs assigned to them, made in the period
      "completed": 38, "cancelled": 1,
      "completion_rate": 95.0,           // percent?
      "revenue": Money,                  // completed jobs' price, own currency
      "rating": 4.9, "rated": 20,        // num?, int
      "minutes_to_arrive": 21.4 } ] }    // num?
```
Sorted by completed, then rating, then name.

### 5.3 `GET /super/insights/dispatchers?from&to&countries`

Who took SOS requests and how fast (made to claimed, 0 to 6 hours only).

```jsonc
{ "period": { ... },
  "countries": [
    { /* country head */
      "sos_taken": 280,                  // int
      "minutes_to_take": 1.8,            // num?, average
      "people": [ { "id": "...", "name": "Mona", "role": "Job Dispatcher",   // name "Someone no longer here" if deleted
                    "taken": 150, "minutes_to_take": 1.5, "slowest_minutes": 22.0 } ] } ] }  // most taken first
```

### 5.4 `GET /super/insights/shift-cover?from&to&countries`

Grids are 7 rows (0 = Sunday) x 24 hours of the country's clock.

```jsonc
{ "period": { ... },
  "cap_hours": 6,                        // num, longer waits are ignored
  "countries": [
    { /* country head */
      "jobs": [[0, 2, ...]],             // int grid, jobs made
      "minutes": [[null, 3.5, ...]],     // num? grid, average minutes to assign
      "technicians": [[0, 2, ...]],      // int grid, distinct technicians assigned to jobs made then
      "overall_minutes": 4.1,            // num?, minutes to assign over the period
      "timed_jobs": 700,                 // int, jobs that had a usable assign time
      "slowest": [ { "weekday": 5, "hour": 3, "jobs": 6, "minutes": 18.2, "technicians": 1 } ],  // up to 5, cells with >= 3 timed jobs
      "arrive_minutes": [[null, 20.1, ...]],   // num? grid, average minutes to arrive
      "overall_arrive_minutes": 23.8,
      "arrived_jobs": 690,
      "slowest_arrivals": [ { "weekday": 5, "hour": 3, "jobs": 6, "minutes": 41.0, "technicians": 1 } ] } ] }
```

### 5.5 `GET /super/insights/customers?from&to&countries`

```jsonc
{ "period": { ... },
  "total": { "customers": 15890, "new": 210, "active": 540,
             "packages_active": 300, "packages_revenue_usd": 4100.0, "leads": 90 },
  "countries": [
    { /* country head */
      "customers": { /* Customer counts (2.1) */ },
      "packages": {
        "active": 290,            // active subscriptions not yet ended
        "holders": 280,           // distinct customers holding one
        "attach_rate": 1.9,       // percent of all customers
        "sold": 40,               // paid in the period (complimentary ones left out)
        "revenue": Money,
        "ended": 12,              // cancelled or ran out in the period
        "services_used": 85,      // allowance used on active packages
        "plans": [ { "plan": "Gold", "sold": 20, "revenue": Money } ] },
      "leads": {
        "total": 90, "per_day": 3.0, "converted": 30, "lost": 20,
        "open": 40,               // new + contacted + qualified
        "conversion": 33.3,
        "sources": [ { "source": "Instagram", "leads": 40, "converted": 15, "conversion": 37.5 } ] },  // top 8, "Other" when unknown
      "new_per_day": [ { "day": "2026-11-06", "new_customers": 7 } ] } ],
  "in_more_than_one_country": {   // customers with jobs in 2+ countries, ever
    "customers": 4,
    "pairs": [ { "countries": ["EG", "QA"], "customers": 4 } ] } }
```

### 5.6 `GET /super/insights/win-back?quiet_days&countries`

Customers (by phone number, as jobs carry it) with 2+ completed jobs and none for `quiet_days`
(30 to 365, default 60). `from`/`to` are accepted but not used.

```jsonc
{ "period": { ... },              // echoed, unused
  "countries": [
    { /* country head */
      "quiet_days": 60,
      "people": 140,              // int, how many such customers
      "spent": Money,             // what they spent in all, ever
      "list": [ { "phone": "+97455...", "name": "Ahmed",
                  "jobs": 5, "spent": Money,
                  "last": "2026-08-01T...",   // date of their last completed job (made)
                  "days": 126 } ] } ] }       // top 40 by spent
```

### 5.7 `GET /super/insights/business?from&to&countries`

```jsonc
{ "period": { ... },
  "countries": [
    { /* country head */
      "accounts": [               // every business account, most owed first, then most jobs
        { "id": "...", "name": "Fleet Co", "active": true,
          "jobs": 30,              // jobs made in the period
          "revenue": Money,        // completed ones in the period
          "owes": Money,           // completed, unpaid, any time
          "unpaid_jobs": 4,
          "oldest_unpaid_days": 40 } ],   // int?, null when nothing owed
      "owed": Money, "revenue": Money } ],
  "total": { "owed_usd": 1200.0, "revenue_usd": 8000.0 } }
```

### 5.8 `GET /super/insights/zones?from&to&countries`

Each published zone's own numbers (jobs whose pin is inside the zone).

```jsonc
{ "period": { ... },
  "countries": [
    { /* country head */
      "zones": [ { "id": "doha", "name": "Doha",
                   "unreadable": false,   // bool, the zone's shape could not be queried
                   "jobs": 600, "completed": 500, "cancel_rate": 10.2,
                   "revenue": Money, "average_job": Money,
                   "minutes_to_arrive": 22.0 } ],   // most jobs first
      "jobs": 800,                       // all jobs made in the country in the period
      "outside_or_unplaced": 200 } ] }   // jobs not counted in any zone (zones may overlap)
```

### 5.9 `GET /super/insights/launch?countries`

What each country still needs. No period.

```jsonc
{ "at": "...",
  "countries": [
    { /* country head */
      "active": false,
      "done": 6, "total": 9,             // required steps done / required steps (optional ones not counted)
      "next": "A finance user keeps its books",   // str?, label of the first required step not done
      "steps": [
        { "key": "zone",                 // zone|usd_rate|gm|admin|finance|support|technicians|first_job|target|open
          "label": "A zone is published",
          "done": true,
          "detail": "2 zones published", // str, ready to show
          "where": "super:/zones",       // "super:<head office page>" or "ops:<country admin page>"
          "optional": true } ] } ] }     // key present only on "target"
```

### 5.10 `GET /super/insights/health?countries`

Polled every 60 s by the website.

```jsonc
{ "at": "...",
  "server": {
    "mail_ready": true,                  // bool, the server can send email
    "messages_failed": 0,                // int, push/email outbox items that failed (all countries)
    "messages_waiting_long": 0,          // int, pending for over 10 minutes
    "release": "07f082d...",             // str?, git sha of the running server
    "started_at": "2026-12-05T06:00:00.000Z" },
  "countries": [
    { /* country head */
      "sign_in_codes": {                 // customer OTP sends, last 24 hours, by calling code
        "calling_code": "+974", "phones": 120, "sends": 140,
        "asked_again": 3,                // phones that asked 3+ times (code probably not arriving)
        "asked_again_share": 2.5 },
      "card_payments": {                 // last 7 days
        "adapter": "skipcash",           // "skipcash" | "cash_only"
        "attempts": 50, "paid": 40, "failed": 5, "abandoned": 5, "paid_share": 80.0 },
      "technician_app": [ { "version": "1.2.8", "technicians": 30 } ],   // last 7 days, top 6
      "last_job_at": "2026-12-05T08:59:00.000Z",   // date?
      "hours_since_last_job": 0,                   // int?
      "open": true,                                // bool, same as active
      "messages_stuck": 0 } ] }                    // same number as server.messages_failed
```

### 5.11 `GET /super/insights/sensitive?days&limit&countries`

Audit-log actions that move money, remove work, change access or settings. `days` 1 to 90
(default 7), `limit` 1 to 500 (default 200).

```jsonc
{ "days": 7,
  "counts": { "all": 12, "money": 4, "jobs": 3, "access": 2, "settings": 3 },
  "truncated": false,                    // bool, a country hit the limit; there may be more
  "rows": [
    { "id": "...", "at": "2026-12-04T...",
      "country": "EG", "country_name": "Egypt",   // the country ACTED ON
      "group": "money",                  // "money" | "jobs" | "access" | "settings"
      "action": "refund.approve",        // str, see list below
      "who": "Mona S",                   // or "Someone no longer here"
      "role": "Admin",
      "about": "Refund",                 // entity type
      "about_id": "...",                 // str?
      "note": [                          // up to 4 plain facts
        { "key": "amount", "to": 150 },
        { "key": "status", "from": "requested", "to": "succeeded" } ] } ] }   // "from" only when it was a change
```
`note[].to` is a str (max 120 chars) or num or bool. Actions: money `refund.request|approve|reject|approve_failed`,
`job.inspection_fee.waive`, `membership.grant|extend|usage_adjust|refund_request`, `country.cost.add|remove`;
jobs `job.delete|cancel`; access `admin.new_password.ask|cancel|ask_set_up_accounts`, `admin.two_step.reset`,
`admin_country_enter`; settings `ops_settings.update`, `membership_plan.create|update`,
`country.create|update|open|pause`, `zone.publish|unpublish|restore`, `outbox.replay`.

---

## 6. Search, people, staff

### 6.1 `GET /super/search?q=`

At least 3 characters, max 80 used, up to 5 words, every word must match. Up to 8 hits per kind
(customers overall; jobs and technicians per country).

Too short: `200 { "q": "al", "too_short": true, "min": 3, "customers": [], "countries": [] }`
(no `found` key).

```jsonc
{ "q": "ali 5512",
  "too_short": false,
  "customers": [   // one account everywhere
    { "id": "...", "name": "Ali Hassan", "phone": "+97455123456",
      "country": "QA",                  // where they signed up
      "joined": "2025-02-01T..." } ],
  "countries": [   // only countries with a job or technician hit
    { /* country head */
      "jobs": [ { "id": "...", "reference": "JOB-1234", "customer": "Ali Hassan", "phone": "+97455123456",
                  "service": "Towing", "status": "completed", "made": "2026-11-30T..." } ],  // newest first
      "technicians": [ { "id": "...", "name": "Ali K", "phone": "+974...", "active": true,
                         "status": "Online" } ] } ],   // currentStatus, "" when unknown
  "found": 3 }      // int, all hits
```
Job `status`: `pending|assigned|accepted|en_route|arrived|in_progress|on_hold|completed|cancelled`.

### 6.2 `GET /super/access`

Who can sign in where.

```jsonc
{ "at": "...",
  "recorded_since": "2026-11-26",        // day, last_sign_in is recorded from this day
  "head_office": [ Person ],             // every Super Admin
  "countries": [
    { /* country head */
      "people": [ Person ],              // the country's admins (not Super Admins), then its finance users
      "active": 8 } ],                   // int, people switched on   (NB: overrides head's "active")
  "counts": { "people": 20, "active": 18, "seed_accounts": 1 } }   // seed = set-up accounts (@clicks.local) still on
```

Note: in `countries[]`, `active` is the **number of active people**, overwriting the country head's
`active` bool. Model it as an int here.

Person:

```jsonc
{ "id": "...",
  "kind": "admin",                       // "admin" | "finance"
  "name": "Mona S",
  "role": "Country GM",                  // admin role, or "Finance <role>" e.g. "Finance user"
  "email": "mona@...",
  "active": true,
  "added": "2026-01-01T...",             // date?
  "last_sign_in": "2026-12-04T...",      // date?
  "seed_account": false,                 // bool, made by a set-up script: should be given its own password or switched off
  "new_password_asked": false,           // bool? (null for finance)
  "two_step": true }                     // bool? (null for finance)
```

### 6.3 `POST /super/people/:id/active`

Switch an **admin** account on or off (not finance users). Off also signs the person out everywhere.

Body `{ "on": true }`. Careful: only the literal `true` switches on; a missing body or anything
else switches **off**.

`200 { "id": "...", "name": "Mona S", "country": "QA", "active": true }`

Errors (`{ message }`): 404 `That person does not exist`; 400 `You cannot switch your own account off`;
400 `This is the only Super Admin still on. Add another before switching this one off.`;
500 `The account was not changed`.

### 6.4 `POST /super/people/:id/new-password`

Ask an admin to choose a new password at next sign-in. Body `{ "on": true }` (default true;
`{ "on": false }` takes the request back).

`200 { "id": "...", "name": "Mona S", "country": "QA", "asked": true }`. Errors: 404 `That person does not exist`; 500 `That could not be saved`.

(Also `POST /super/people/new-password/set-up-accounts`, no body: `200 { "asked": 3 }`, asks every switched-on seed account at once.)

### 6.5 `POST /super/people/:id/two-step/reset`

Turns off another Super Admin's two-step (lost phone). No body.

`200 { "id": "...", "name": "Tarek S", "country": "QA" }`. Errors: 400 `Turn your own two-step sign-in off with a code from your app`; 404 `That person does not exist`; 500 `That could not be saved`.

### 6.6 `GET /super/staff`

Who runs each country.

```jsonc
{ "countries": [
    { "code": "QA", "name": "Qatar", "brandName": "Sanad RSA",
      "country_gms":   [ { "id": "...", "name": "Mona S", "email": "..." } ],
      "admins":        [ { "id": "...", "name": "...", "email": "..." } ],
      "finance_users": [ { "id": "...", "name": "...", "email": "..." } ],
      "dispatchers": 12,                 // int, active staff other than GM / Admin / Super Admin
      "technicians": 70 } ] }            // int, technician accounts switched on
```
No `currency`/`timezone`/`active` here.

---

## 7. Tasks, notes, announcements

### 7.1 Tasks: `/super/tasks`

**Task** shape:

```jsonc
{ "id": "...",
  "title": "Chase Egypt's unpaid jobs",
  "note": "",
  "country": "EG",                      // str?
  "kind": "unpaid",                     // str, free text up to 60 (the website puts an alert kind here)
  "owner": "Mona S",                    // str, owner's name ("" when none)
  "owner_id": "...",                    // str?
  "due": "2026-12-10",                  // day?
  "done": false,
  "done_at": null,                      // date?
  "done_by": "",                        // str
  "by": "Tarek S",                      // who added it
  "at": "2026-12-05T...",               // date added
  "late": false }                       // bool, not done and due before today (UTC)
```

| Call | Params / body | 200 answer | Errors (`{ message }`) |
|---|---|---|---|
| `GET /super/tasks` | `?open=1` (or `true`) only not done; `?country=EG` | `{ "tasks": [Task], "counts": { "open": int, "late": int } }` (not done first, then by due, then newest; max 300) | 500 |
| `POST /super/tasks` | `{ title (3 to 160, required), note? (max 1000), country?, kind? (max 60), owner_id? (an admin id), owner_name? (used when no owner_id, max 120), due? "YYYY-MM-DD" }` | the new Task (status **200**, not 201) | 400 `Write what needs doing`; 404 `That country does not exist`; 400 `The date must look like 2026-12-01`; 404 `That person does not exist`; 500 `The task was not added` |
| `PATCH /super/tasks/:id` | any of `{ done: bool, note: str, due: "YYYY-MM-DD" or "" / null to clear }` (title, country, owner cannot be changed) | the updated Task | 404 `That task does not exist`; 400 `The date must look like 2026-12-01`; 400 `Nothing to change`; 500 |
| `DELETE /super/tasks/:id` | none | the removed Task | 404 `That task does not exist`; 500 |

### 7.2 Notes on the charts: `/super/notes`

**Note**: `{ "id": "...", "day": "2026-11-20", "country": "QA" /* str? null = all */, "text": "Price change", "by": "Tarek S" }`

| Call | Params / body | 200 answer | Errors |
|---|---|---|---|
| `GET /super/notes` | `?from=YYYY-MM-DD&to=YYYY-MM-DD` (both optional) | `{ "notes": [Note] }` (newest day first, max 200) | 500 |
| `POST /super/notes` | `{ day: "YYYY-MM-DD" (required), text (2 to 140, required), country? }` | the new Note (200) | 400 `Write what happened`; 400 `Choose the day`; 404 `That country does not exist`; 500 |
| `DELETE /super/notes/:id` | none | the removed Note | 404 `That note does not exist`; 500 |

### 7.3 Announcements: `/super/announcements`

A message from head office to the staff of some or all countries.

**Announcement**:

```jsonc
{ "id": "...",
  "title": "New price list from Sunday",
  "body": "",                           // str, max 1000
  "tone": "info",                       // "info" | "important"
  "countries": ["QA"],                  // [str], [] = every country
  "active": true,                       // bool, not taken down and not past ends_at
  "ends_at": "2026-12-12T...",          // date?, null = until taken down
  "by": "Tarek S",
  "at": "2026-12-05T..." }              // date sent
```

| Call | Body | Answer | Errors |
|---|---|---|---|
| `GET /super/announcements` | none | `200 { "announcements": [Announcement] }` (newest first, max 50, ended ones included) | 500 |
| `POST /super/announcements` | `{ title (3 to 120, required), body?, tone?: "important" (anything else = "info"), countries?: ["QA"], days?: 1 to 90 }` | **201** Announcement | 400 `Write a short title`; 400 `One of those countries does not exist`; 400 `Days must be between 1 and 90`; 500 `The announcement was not sent` |
| `DELETE /super/announcements/:id` | none | `200` the Announcement with `active: false` | 404 `That announcement does not exist`; 500 `The announcement was not taken down` |

---

## 8. Countries: stale jobs, zones, comparison, one country's dashboard

### 8.1 Stale jobs: `/super/countries/:code/stale-jobs`

Jobs still marked as under way (assigned/accepted/en_route/arrived/in_progress/on_hold) that nobody
has touched for N days.

`GET /super/countries/:code/stale-jobs?days=30` (`days` at least 7, default 30):

```jsonc
{ "country": "QA", "name": "Qatar",
  "days": 30,          // int, the value actually used
  "to_close": 14,      // int, would be closed (not paid)
  "paid_left": 2 }     // int, paid ones: never closed here, left for a person
```
Errors: 404 `That country does not exist`; 500 `Failed to count the jobs`.

`POST /super/countries/:code/stale-jobs/close`, body `{ "days": 30, "expect": 14 }`
(`expect` = the `to_close` the person saw; required, must still match):

```jsonc
{ "country": "QA", "name": "Qatar", "days": 30, "closed": 14, "by": "Tarek S" }
```
When nothing matches and `expect` was 0: `{ "country": "QA", "closed": 0, "days": 30 }` (no `name`, no `by`).
Jobs are set cancelled by admin, with a reason, quietly (nobody is messaged).

Errors: 404 `That country does not exist`; 400 `Only jobs untouched for 7 days or more can be closed here`;
**409** `The list has changed: 12 jobs would be closed now. Look again and confirm.` (re-fetch the count, ask again);
500 `The jobs were not closed`.

(There is also `GET /super/insights/stale-jobs?hours&limit&countries`, a list per country; not in the app's list.)

### 8.2 Zones: `/super/countries/:code/zones`

A zone shape is GeoJSON `{ "type": "Polygon", "coordinates": [[[lng, lat], ...]] }` (or
`MultiPolygon`), each ring closed (last point = first, at least 4 points). The website draws only
the first ring and writes coordinates rounded to 6 places.

**Zone**:

```jsonc
{ "id": "doha",                          // lowercase letters, digits, dashes; max 48
  "name": "Doha",
  "draft": { "type": "Polygon", "coordinates": [...] },       // object?, what head office is working on
  "published": { "type": "Polygon", "coordinates": [...] },   // object?, the only shape in use
  "publishedAt": "2026-11-26T...",       // date? (camelCase here)
  "updatedAt": null,                     // date?
  "hasUnpublishedChanges": false,        // bool, draft exists and differs from published
  "versions": [                          // earlier publishes, newest first, last 20 kept
    { "version": 3, "name": "Doha", "publishedAt": "2026-11-26T...", "publishedByName": "Tarek S" } ] }
```

| Call | Body | 200 answer |
|---|---|---|
| `GET /super/countries/:code/zones` | none | `{ "zones": [Zone] }` |
| `PUT /super/countries/:code/zones/:zoneId` (save draft; creates the zone if new) | `{ "name": "Doha" (1 to 60), "draft": GeoJSON }` | `{ "zones": [Zone] }` |
| `POST /super/countries/:code/zones/:zoneId/publish` | none | `{ "version": 4, "zones": [Zone] }` |
| `POST /super/countries/:code/zones/:zoneId/unpublish` | none | `{ "zones": [Zone] }` (draft and versions stay) |
| `POST /super/countries/:code/zones/:zoneId/restore` | `{ "version": 3 }` | `{ "version": 5, "zones": [Zone] }` (republished as a new version) |

Errors are `{ "message": str, "code": str }`: 404 `COUNTRY_NOT_FOUND` "Country not found",
404 `ZONE_NOT_FOUND` "Zone not found", 404 `ZONE_VERSION_NOT_FOUND` "That version was not found",
400 `ZONE_HAS_NO_DRAFT` "Save a draft before publishing", 400 `INVALID_ZONE` (bad id, name, or
shape; message says which, e.g. "A ring must end where it starts"). 500 has no code:
"That did not work. Try again.".

### 8.3 `GET /super/comparison?from&to`

The countries side by side (head office home). `from`/`to` are anything `new Date()` parses
(ISO date or date-time); without them: today, by each country's own clock. The website calls it
without params. No `countries` filter.

```jsonc
{ "countries": [
    { "code": "QA", "name": "Qatar", "brandName": "Sanad RSA",
      "currency": "QAR", "timezone": "Asia/Qatar",
      "window": { "from": "2026-12-04T21:00:00.000Z", "to": "2026-12-05T09:14:02.511Z" },   // dates actually used
      "status": "live",                                        // "live" | "paused" (closed after working) | "launching" (never opened)
      "techs_online":   { "value": 10,   "unit": "people",  "currency": null },   // Online or On Job
      "techs_roster":   { "value": 70,   "unit": "people",  "currency": null },
      "jobs":           { "value": 25,   "unit": "count",   "currency": null },   // made in the window
      "jobs_per_online_tech": { "value": 2.5, "unit": "ratio", "currency": null },   // num?, 2 decimals
      "median_minutes_to_assign_sos":    { "value": 3.0,  "unit": "minutes", "currency": null },  // num?, MEDIAN, no 6-hour cap
      "median_minutes_to_assign_booked": { "value": null, "unit": "minutes", "currency": null },
      "cancel_rate":    { "value": 8.0,  "unit": "percent", "currency": null },
      "sos_waiting":    { "value": 1,    "unit": "count",   "currency": null },   // pending now
      "pins_outside_zone_7d": { "value": 3, "unit": "count", "currency": null },
      "revenue": { "value": 7020.0, "unit": "money", "currency": "QAR", "usd": 1928.57 },  // completed in window, own currency; usd num?
      "membership_attach": { "value": 1.9, "unit": "percent", "currency": null } } ] }    // num?, null where packages are not sold
```
Every metric is `{ value: num?, unit: str, currency: str? }`; only `revenue` adds `usd`. No total row.
Error: 400 `{ "message": "from and to must be dates, from before to", "code": "INVALID_RANGE" }`; 500 `Failed to load the comparison`.

### 8.4 `GET /dashboard/summary` with `X-Country: <CODE>`

One country's own admin dashboard, exactly as its admins see it (the wall asks each open country
in turn, every 30 s). Roles: any ops role; a Super Admin gets the full answer including `earnings`.
"Today" and "yesterday" are that country's local days. Memo: 1 s.

```jsonc
{ "generatedAt": "2026-12-05T09:14:02.511Z",
  "currency": "QAR",                         // the country's currency
  "stats_computed_at": "2026-12-05T09:13:30.000Z",   // date?, when the background totals (earnings, sources) were last computed (about every minute)
  "jobs": {
    "total": 41000, "completed": 36000,
    "ongoing": 9,                            // in any ongoing status
    "onHold": 1, "pending": 3, "cancelled": 4000,
    "enRoute": 2, "arrived": 1, "inProgress": 3,
    "atGarage": 0, "returning": 0,           // garage phase
    "completedToday": 20, "completedYesterday": 31,   // by completed_at, local day
    "pendingList": [                         // up to 5 pending jobs, earliest dateTime first; raw job fields
      { "_id": "...", "clientName": "Ahmed", "clientMobileNumber": "+974...",
        "issue": "Flat tyre", "jobType": "Tyre Change",
        "location": "Lusail, ...",           // str, the typed address (not coordinates)
        "dateTime": "2026-12-05T10:00:00.000Z",
        "price": 150,                        // num?, may be absent
        "business_id": "...", "businessName": "Fleet Co",          // may be absent
        "created_by_technician": null, "createdByTechnicianName": "" } ] },   // may be absent on old jobs
  "technicians": { "active": 70, "online": 10, "onJob": 6, "offline": 54 },
  "sos": {
    "pending": 1, "inCall": 0, "open": 1,
    "waitingList": [ { "_id": "...", "status": "pending", "createdAt": "2026-12-05T09:10:00.000Z",
                       "customerName": "Customer", "customerPhone": "" } ] },   // up to 5, oldest first
  "earnings": {                              // full admins only (Super Admin, Admin, Country GM)
    "totalAllTime": 9100000, "today": 7020, "yesterday": 9800,   // num, OWN currency (no USD here)
    "currency": "QAR" },
  "fleet": { "vehicles": 80, "clients": 15890, "insuredVehicles": 60 },
  "trends": {
    "completedJobsPct": -35.5,               // num, percent change today vs yesterday (100 when yesterday was 0 and today > 0)
    "earningsPct": -28.4 },                  // full admins only
  "sources": {
    "top":        [ { "sourceId": "...", "name": "Instagram", "count": 9000, "percentage": 22 } ],   // top 5 job sources, percentage = int percent of all jobs
    "subSources": [ { "subSource": "Story ad", "sourceId": "...", "sourceName": "Instagram", "name": "Story ad", "count": 3000, "percentage": 7 } ] } }
```
The wall reads `jobs.completedToday` and `earnings.today` + `earnings.currency`. Without `X-Country`
the answer is for the caller's own country. Errors: 400 `COUNTRY_NOT_FOUND` (unknown code),
the auth errors of 0.3, 500 `{ "message": "Failed to fetch dashboard summary", "error": str }`.

---

## 9. Settings, wall aim, board pack

### 9.1 `GET /super/settings`

```jsonc
{ "budget": {                            // the group's monthly budget, US dollars
    "monthlyRevenueUsd": 70000,          // num?
    "monthlyProfitUsd": 15000,           // num?, may be negative
    "monthlyJobs": 800 },                // num?
  "digest": {                            // the morning summary email
    "enabled": true,
    "to": ["ceo@qtree.qa"],              // [str]
    "hour": 7,                           // int 0 to 23, QATAR time (UTC+3)
    "last_sent_at": "2026-12-05T04:00:12.000Z",   // date?
    "last_error": "",                    // str, "" when fine
    "mail_ready": true } }               // bool, the server has a mail account
```

`PUT /super/settings/budget`, body `{ "monthlyRevenueUsd": 70000, "monthlyProfitUsd": 15000, "monthlyJobs": 800 }`
(each num, `null` or `""` clears it; all three are replaced, so send all). Answer: the whole settings
object above. Error 400 `A budget figure must be a number, zero or more`; 500 `The budget was not saved`.

`PUT /super/settings/digest`, body `{ "enabled": true, "to": ["a@x.qa", "b@x.qa"], "hour": 7 }`
(`to` may also be a string split on commas/semicolons/spaces; `enabled` must be literally `true` to
be on; `hour` default 7). Answer: the whole settings object. Errors 400:
`One of those is not an email address`, `Ten addresses at most`, `The hour must be between 0 and 23`,
`Add at least one email address`; 500 `The daily summary was not saved`. When enabled, urgent
alerts are also emailed to the same addresses as they appear.

`POST /super/settings/digest/send-now`, no body: `200 { "sent": 2 }` or `400 { "message": "Nobody to send it to" | "The server has no mail account set up (...)" | <mail error> }`.

### 9.2 Wall aim: `/super/wall/aim`

Where a phone ("telescope") points the wall screen. A place and a width only.

`GET /super/wall/aim` → `200 { "aim": Aim | null }`

```jsonc
{ "aim": { "country": "QA",              // str?, two letters or null
           "lat": 25.2854, "lng": 51.531,
           "km": 5,                      // num, width of view, 0.5 to 200
           "at": "2026-12-05T09:14:02.511Z",   // date, when it was last sent
           "by_name": "Tarek S",
           "fresh": true } }             // bool, sent in the last 30 s (the wall follows only a fresh aim)
```

`POST /super/wall/aim`, body `{ "country": "QA", "lat": 25.2854, "lng": 51.531, "km": 5 }`
(`km` default 5, clamped 0.5 to 200; a non two-letter `country` is stored as null), or
`{ "off": true }` to let go (the answer is then `{ "aim": null }`). Answer: same as GET.
The website sends aims several times a second while pointing; the wall polls every 1 s (5 s when idle).
Errors: 400 `A place on the map is needed` (lat/lng missing, out of range, or 0,0); 500 `The wall could not be pointed there`.

### 9.3 `GET /super/insights/board-pack.xlsx?month&countries`

Not JSON. `month` `YYYY-MM` (default current), `countries` as in 0.5. Answer: an `.xlsx` file,
`Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`,
`Content-Disposition: attachment; filename="sanad-rsa-board-pack-<month>.xlsx"`. Sheets: Summary,
Profit and loss, Cash and unpaid, Targets, Operations, Customers, Budget, Running costs, Prices,
Marketing. Download with the Bearer header (it is not a public link). On failure:
`500 { "message": "Failed to build the board pack" }` (JSON). Slow: it builds financials,
operations, customers, prices, marketing and costs for the month.

---

## 10. Quick index

| Method | Path | Section |
|---|---|---|
| POST | /auth/login | 1.1 |
| POST | /auth/refresh-token | 1.2 |
| GET | /auth/me | 1.3 |
| GET / POST | /auth/two-step, /start, /confirm, /off | 1.4 |
| GET | /super/insights/overview | 2.1 |
| GET | /super/insights/alerts | 2.2 |
| GET | /super/insights/digest | 2.3 |
| GET | /super/insights/map/live | 3.1 |
| GET | /super/insights/map/heat | 3.2 |
| GET | /super/insights/financials | 4.1 |
| GET | /super/insights/financials/trend | 4.2 |
| GET | /super/insights/cash-chase | 4.3 |
| GET | /super/insights/operations | 5.1 |
| GET | /super/insights/league | 5.2 |
| GET | /super/insights/dispatchers | 5.3 |
| GET | /super/insights/shift-cover | 5.4 |
| GET | /super/insights/customers | 5.5 |
| GET | /super/insights/win-back | 5.6 |
| GET | /super/insights/business | 5.7 |
| GET | /super/insights/zones | 5.8 |
| GET | /super/insights/launch | 5.9 |
| GET | /super/insights/health | 5.10 |
| GET | /super/insights/sensitive | 5.11 |
| GET | /super/search | 6.1 |
| GET | /super/access | 6.2 |
| POST | /super/people/:id/active | 6.3 |
| POST | /super/people/:id/new-password | 6.4 |
| POST | /super/people/:id/two-step/reset | 6.5 |
| GET | /super/staff | 6.6 |
| GET / POST / PATCH / DELETE | /super/tasks[/:id] | 7.1 |
| GET / POST / DELETE | /super/notes[/:id] | 7.2 |
| GET / POST / DELETE | /super/announcements[/:id] | 7.3 |
| GET / POST | /super/countries/:code/stale-jobs[/close] | 8.1 |
| GET / PUT / POST | /super/countries/:code/zones[/:zoneId[/publish\|unpublish\|restore]] | 8.2 |
| GET | /super/comparison | 8.3 |
| GET | /dashboard/summary (X-Country) | 8.4 |
| GET / PUT / POST | /super/settings[/budget\|/digest\|/digest/send-now] | 9.1 |
| GET / POST | /super/wall/aim | 9.2 |
| GET | /super/insights/board-pack.xlsx | 9.3 |

Other head-office routes that exist but were not asked for: `GET /super/series`,
`POST /super/enter-country`, `GET /super/audit`, `GET /super/costs`, `POST /super/countries/:code/costs`,
`DELETE /super/costs/:id`, `POST /super/costs/repeat`, `GET /super/insights/{wall,wall/live,care,oddities,workforce,prices,marketing,stale-jobs}`.

Being added right now (uncommitted in this worktree, another session, not documented here):
`POST/GET /super/devices`, `PATCH /super/devices/:id/prefs`, `DELETE /super/devices/:id`,
`GET /super/people/:id/devices`, `DELETE /super/people/:id/devices/:deviceId`
(`controllers/hqDevicesController.js`, the phone app's push devices), and a `source` field on
`GET /super/audit` entries.
