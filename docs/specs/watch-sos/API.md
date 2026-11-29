# Sanad RSA on the watch: server contract

Everything a watch app needs from the server. Three calls do all the work; a fourth renews the sign-in.

- Base address: the `base_url` the phone app hands over (production: the customer API's address).
- Every call carries `Authorization: Bearer <token>` (the customer's token) and `Accept: application/json`.
- Send `X-Sanad-Client: wear_os` or `apple_watch` so the logs can tell the apps apart.
- Server code: `clicks-api/clicks-customer-tech-api/src/routes/sosRoutes.js`, `routes/watchRoutes.js`, `clicks-shared/services/watchState.js`.
- Tests: `clicks-api/tests/integration/watch-sos.integration.test.js`.

**Stability rule:** fields may be added to these answers. Fields are not renamed or removed. A watch app must ignore fields it does not know.

## 1. Read the status

```
GET /api/watch/state
```

Answer `200`:

```json
{
  "state": "en_route",
  "sos_id": null,
  "job_id": "6750a1...",
  "technician": { "name": "Ahmed Al-Mansouri", "first_name": "Ahmed", "phone": "+97466342291" },
  "eta_minutes": 12,
  "fee": null,
  "can_cancel": false,
  "can_request": false,
  "support_phone": "70090118",
  "vehicles": [
    { "id": "674f...", "name": "Toyota Land Cruiser", "plate": "384721" }
  ],
  "last_finished": null,
  "server_time": "2026-11-29T15:58:28.037Z"
}
```

| Field | Meaning |
|---|---|
| `state` | The one word the watch chooses its screen by. See the table below. |
| `sos_id` | The open SOS, while nobody has taken it. Needed to cancel. |
| `job_id` | The job, once dispatch has made one. |
| `technician` | `null` until one is assigned. `first_name` is for sentences; `phone` is what Call dials. |
| `eta_minutes` | Minutes until arrival, only while `state` is `en_route` and the technician's position is fresh (under a minute old). Otherwise `null`: show no number. It is the same estimate the phone shows (straight line at 40 km/h, at least 1). |
| `fee` | `{ "amount": 100, "currency": "QAR" }` while `state` is `fee_due`, else `null`. |
| `can_cancel` | The watch may offer Cancel. True only while the SOS is open and no job exists. |
| `can_request` | The SOS button may be shown. |
| `support_phone` | Sanad's support number, for Call before a technician is assigned. May be `null`. |
| `vehicles` | The customer's cars, newest first, at most 20. |
| `last_finished` | `{ "job_id", "outcome": "completed" \| "cancelled", "at" }` for a job that ended in the last 10 minutes, reported only when nothing is running. Lets the watch say how the request ended. |
| `server_time` | The server's clock. |

`state` values:

| `state` | When |
|---|---|
| `idle` | Nothing running. |
| `finding` | An SOS is open, or a job exists with no technician yet. |
| `fee_due` | The inspection fee must be paid (on the phone) before a technician is sent. |
| `assigned` | A technician is assigned (job `assigned` or `accepted`). |
| `en_route` | The technician is driving to the customer. |
| `arrived` | The technician is at the customer's place. |
| `in_progress` | Work has started. Also the fallback for any job status not listed here. |
| `on_hold` | Dispatch paused the job. |
| `payment_due` | Nothing running, but an earlier job is unpaid. The watch treats it as `idle`. |

A watch app must treat a `state` it does not know as `in_progress`.

Other answers: `401` (sign-in expired or missing: renew, section 4), `403` (account blocked: show "Sign in on your phone"), `500`.

How often: every 5 seconds while a request is running and the app is on screen; every 30 seconds otherwise; once on opening.

## 2. Ask for help

```
POST /api/sos
Content-Type: application/json
```

```json
{
  "latitude": 25.2843,
  "longitude": 51.4950,
  "accuracy_m": 8,
  "fix_time": "2026-11-29T15:57:02.000Z",
  "location_source": "gps",
  "created_via": "wear_os",
  "client_request_id": "watch-1764431822000-3f9c2a7be1d4",
  "customer_vehicle_id": "674f..."
}
```

| Field | |
|---|---|
| `latitude`, `longitude` | Required. The reading the customer confirmed. |
| `accuracy_m` | The reading's accuracy radius in metres. |
| `fix_time` | When the reading was taken (ISO 8601, UTC). |
| `location_source` | Always `"gps"` from a watch (the watch never moves the pin). |
| `created_via` | `"wear_os"` or `"apple_watch"`. Recorded on the request. |
| `client_request_id` | Required in practice. Up to 64 characters, unique per confirmed request, made once and reused on every retry. |
| `customer_vehicle_id` | The chosen car. Send this, **or** `"skip_vehicle": true` when the customer has no car. |

This runs the same code as the phone app's own SOS, so the same rules apply, dispatch is paged the same way, and the customer's phone app (if open) moves to the request.

Success:

- `201` first time, `200` when the same `client_request_id` was already accepted (`"duplicate": true`). Both mean the request exists. Treat them the same.

```json
{ "ok": true, "sos_id": "6750b2...", "status": "pending", "expires_at": "...", "client_request_id": "...", "high_demand": false }
```

Refusals, all with `{ "ok": false, "code": "...", "message": "..." }`:

| Status | `code` | Watch screen |
|---|---|---|
| 422 | `OUTSIDE_COVERAGE`, `SERVICE_NOT_AVAILABLE_IN_AREA`, `COUNTRY_INACTIVE` | We don't cover this place yet |
| 422 | `SOS_LOCATION_REQUIRED` | Can't get your location |
| 422 | `SOS_VEHICLE_REQUIRED` | Request not sent (should not happen: send a car or `skip_vehicle`) |
| 404 | `SOS_VEHICLE_NOT_FOUND` | Request not sent (the car was removed: read the status again) |
| 409 | `SOS_ALREADY_ACTIVE` (carries the open `sos_id`), `LIVE_JOB_ACTIVE`, `SERVICE_REQUEST_ALREADY_ACTIVE` | Read the status and show that request |
| 429 | `SOS_THROTTLED` | Too many requests |
| 503 | `LAUNCH_PUBLIC_SOS_OFF` | SOS is not available now |
| 500 | `SOS_CREATE_FAILED` | Request not sent |
| 401 | | Renew the sign-in (section 4), then try once more |

Show the screen for the `code`. Do not show the server's `message` to the customer: it is English only.

No answer at all (timeout, no network): the request **may** have been created. Send it again with the same `client_request_id`, on either route. Never make a new id for a retry.

## 3. Withdraw the request

```
POST /api/sos/{sos_id}/cancel
Content-Type: application/json

{ "reason": "no_longer_needed" }
```

- `200` `{ "ok": true, ... }`: cancelled.
- `409` `SOS_NOT_CANCELLABLE` (and similar): a job already exists. Show "Could not cancel" and read the status.

Offer this only while the status says `can_cancel`.

## 4. Renew the sign-in

Tokens last 7 days. When any call answers `401`:

```
POST /api/customers/token/refresh
Authorization: Bearer <the expired token>
```

- `200` `{ "token": "...", "refreshed": true }`: store the new token and repeat the call once.
- `401` / `403`: the sign-in is gone. Fall back to the phone route; if that also has no sign-in, show "Sign in on your phone".

A recently expired token is accepted. Renewing does not invalidate the phone's token: the phone and the watch renew independently.

## 5. The link between phone and watch

The link has three parts. On Wear OS they use the Wearable Data Layer; on Apple Watch, WatchConnectivity (see APPLE-WATCH.md). The contents are the same.

### 5.1 The sign-in, phone to watch

A stored item the watch can read at any time, replaced whenever it changes:

```json
{ "token": "eyJ...", "base_url": "https://...", "language": "en", "updated_at": 1764431822000 }
```

An empty `token` means signed out.

The Flutter app triggers it through the method channel **`sanad/watch`** (`lib/core/services/watch_bridge.dart`), which each platform implements natively:

| Method | Arguments | Native side must |
|---|---|---|
| `setSession` | `token`, `base_url`, `language` | Keep them for the relay, and pass them to the watch. |
| `clearSession` | none | Forget them, and tell the watch to forget. |

The Dart side already calls this on iOS and Android at app start, on sign-in, on renewal, on sign-out, on resume, and when the language changes.

### 5.2 The relay, watch to phone and back

Used only when the watch cannot reach the server itself. The watch sends:

```json
{ "id": "a-unique-id", "method": "POST", "path": "/api/sos", "body": { ... } }
```

The phone sends the HTTP request with **its own** stored sign-in and answers:

```json
{ "id": "the-same-id", "status": 201, "body": "<the server's answer, as text>" }
```

`status` is the HTTP status, or: `0` the phone could not reach the server; `-1` nobody is signed in on the phone; `-2` the path is not allowed.

The phone relays only:

| Method | Path |
|---|---|
| `GET` | `/api/watch/state` |
| `POST` | `/api/sos` |
| `POST` | `/api/sos/{24 hex characters}/cancel` |

It must work with the phone app closed (Android: a `WearableListenerService`; iOS: `WCSession` message handling wakes the app in the background).

Wear OS names: sign-in item at path `/sanad/session`; relay request message `/sanad/relay`; relay answer message `/sanad/relay/result`. The watch waits up to 25 seconds for an answer.

### 5.3 Open on phone

The watch asks the phone to bring the app forward. On Android this is the link `sanadrsa://open`. The app does not read the link: it simply resumes and shows the live request, as on any resume.

## 6. Trying it without production

`clicks-api/scripts/watch-demo-server.js` runs the real customer API on a throwaway in-memory database with one customer (two cars) and prints that customer's token.

```
cd clicks-api
node scripts/watch-demo-server.js          # http://localhost:5055
```

Then, standing in for dispatch and the technician:

```
curl http://localhost:5055/__demo/step/assigned      # then en_route, arrived, in_progress, completed
curl http://localhost:5055/__demo/step/fee_due
curl http://localhost:5055/__demo/step/reset
curl http://localhost:5055/__demo/cars/1             # 0, 1 or 2 cars
curl http://localhost:5055/__demo/token
```

The demo token lasts one hour; restart the server for a new one.
