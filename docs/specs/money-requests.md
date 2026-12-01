# Technician money requests

Technicians ask finance for purchase money from the technician app instead of WhatsApp.
Owner decisions (1 Dec 2026): the money always goes by Fawran transfer from the company; only
finance approves; no receipt is required; finance is alerted by a badge and a sound on the
finance portal page. After seeing the first build (1 Dec): no Fawran reference is needed; the
technician may type a job ID but does not have to; some requests are general purchases. Design canvas: https://claude.ai/artifact/8zbtuG6ibm36C1sC9CMo46 (private).

## Lifecycle

```
waiting ──approve──▶ approved ──mark sent──▶ sent
   │  ╲                 │
   │   ╲──refuse──▶ refused ◀──refuse──┘
   └──cancel (technician)──▶ cancelled
```

- `waiting`: the technician asked. The technician may cancel it.
- `approved`: finance approved an amount (may differ from the amount asked) with an optional note.
- `sent`: finance sent the Fawran transfer (reference optional). Final.
- `refused`: finance refused, with a reason. Final.
- `cancelled`: the technician took it back while it was waiting. Final.

Every change is a guarded update on the current status, so two finance users pressing the same
button cannot both succeed (the second gets `409`).

## What "sent" does

1. **Settlement.** Two money movements go into the technician's open (draft) settlement:
   `fawran_from_company` (owed by the technician) and a matching credit of the same amount:
   `work_expense_fawran` for a job part, tool or other, `battery_restock_fawran` for battery stock,
   `petrol` for petrol. They cancel out, so Cash To Collect does not change. Both entries carry
   `money_request_id`. With no draft settlement, the request waits (`settlement_id: null`) and
   is added to the next settlement created for that technician. Deleting a draft settlement
   frees its requests for the next one. Adding entries bumps the settlement's `revision`, so a
   finance user with that settlement open gets the usual "changed meanwhile" message on save
   instead of silently removing the new lines.
2. **Job cost.** A part, tool or general purchase that names a job is added to that job's
   `finance_extra_costs` (label `Part (money request MR-12)`, `General purchase (…)`, …;
   `receipt_ref` = the Fawran reference if one was typed), so the job's gross profit is right. A job already audited by finance is not changed; the request records
   `job_cost_added: false` with the reason, and finance adds it by re-auditing if wanted.
3. **Technician told**: inbox notification, socket event and push (below).

With no receipt, the whole amount sent is taken as spent. Finance can edit the settlement lines
before closing.

## Data: `MoneyRequest` (clicks-shared/models/MoneyRequest.js)

Market-scoped (`countryCode`, countryScope plugin with `stamp`). Fields: `number` (global
sequence, shown as `MR-<number>`), `technician_id`, `purpose`
(`job_part` "Part" | `battery_stock` | `petrol` | `tool` | `other` "General purchase"),
`job_id`, `job_reference` (optional; only for part, tool and general purchase),
`amount_requested`, `amount_approved`, `amount_sent`, `shop`, `note`, `photo` (data URL or
storage URL, `select: false`), `has_photo`, `status`, `finance_note`, `refused_reason`,
`fawran_reference`, `sent_date` (YYYY-MM-DD, Qatar day), `approved_by/at`, `refused_by/at`,
`sent_by/at`, `cancelled_at`, `settlement_id`, `job_cost_added`, `job_cost_note`, `history[]`.

## Technician API (clicks-tech-api, `/api/technicians`, approved technician token)

Request JSON (technician view), used by every endpoint below:

```json
{
  "id": "…", "number": 12, "label": "MR-12",
  "purpose": "job_part", "purpose_label": "Part",
  "status": "waiting",
  "currency": "QAR",
  "amount_requested": 350, "amount_approved": null, "amount_sent": null,
  "job": { "id": "…", "reference": "SAN-4821" },
  "shop": "Al Attiyah Auto Parts", "note": "Alternator…", "has_photo": true,
  "finance_note": "", "refused_reason": "", "fawran_reference": "", "sent_date": "",
  "created_at": "ISO", "approved_at": null, "sent_at": null, "refused_at": null, "cancelled_at": null
}
```

- `GET /money-requests?status=all|waiting|approved|sent|refused&page=1&limit=20`
  → `{ requests: [...], page, limit, total, summary: { waiting, approved, sent_this_week } }`
  (`refused` also lists `cancelled`; newest first).
- `POST /money-requests`: `multipart/form-data` (or JSON without a photo). Fields `purpose`,
  `amount` (number > 0, at most 100000), `shop` (optional, ≤ 120), `note` (required, 3–500),
  `photo` (optional image file), and an optional job for `job_part`, `tool` and `other`
  (ignored for battery stock and petrol): `job_id` (the job's id, sent when the form was opened
  from the job screen) or `job` (the job ID typed as the app shows it: the job reference such
  as `SAN-4821` in any case, or `#` and the last six characters of the id; a leading
  "Job Id:" is ignored). It must be this technician's job and not cancelled.
  → `201 { request }`.
  Errors: `400 { code }` with `INVALID_PURPOSE`, `INVALID_AMOUNT`, `NOTE_REQUIRED`;
  `404 JOB_NOT_FOUND`; `409 TOO_MANY_WAITING` (5 waiting already);
  `413 PHOTO_TOO_LARGE` (stored photo over 600 KB: the app must shrink it first, target
  1280 px longest side, JPEG quality 70).
- `GET /money-requests/:id` → `{ request }` (404 `NOT_FOUND` for another technician's).
- `GET /money-requests/:id/photo` → `{ photo }` (404 `NO_PHOTO`).
- `POST /money-requests/:id/cancel` → `{ request }`; `409 NOT_WAITING`.

Telling the app (admin API → tech API internal call through the outbox):
`POST /api/technicians/internal/money-request-updated` `{ technician_id, request_id, status, title, body }`.

- Socket event to the technician: `moneyRequestUpdated` `{ request_id, status }`.
- Push data: `{ type: "money_request_updated", request_id, status, title, body }` with a visible
  notification (tag `money_request_<id>`) on the job-updates channel.
- Inbox row (`Notification`, audience `technician`, type `money_request`,
  data `{ request_id, status }`), written by the admin API.

Copy (English; the app shows its own Arabic for the same status):
- approved: "Money request approved" / "Finance approved QAR 300 for your request MR-12."
- sent: "Money sent" / "Finance sent QAR 300 to you by Fawran (MR-12)."
  (No reference in any copy.)
- refused: "Money request refused" / "MR-12 was refused: <reason>"

## Finance API (clicks-admin-api, `/api/finance`, finance token, the finance user's market)

Request JSON = the technician view plus
`technician: { id, name, phone }`, `approved_by_name`, `sent_by_name`, `refused_by_name`,
`settlement: { id, number, status } | null`, `job_cost_added` (true / false / null when the
purpose has no job), `job_cost_note`.

- `GET /money-requests?status=waiting|approved|sent|refused|cancelled&page&limit&technician_id`
  (`status` may list several, comma-separated: the portal's Refused tab asks `refused,cancelled`)
  → `{ requests, page, limit, total, counts: { waiting, approved, sent, refused, cancelled } }`.
  `waiting` and `approved` are oldest first (a queue); the others newest first.
- `GET /money-requests/counts` → `{ waiting, approved, latest_waiting_at }`: polled by the
  portal for the menu badge and the sound.
- `GET /money-requests/:id/photo` → `{ photo }`.
- `POST /money-requests/:id/approve` `{ amount, note }` → `{ request }`; `409 NOT_WAITING`.
- `POST /money-requests/:id/refuse` `{ reason }` (required, 3–300) → `{ request }`;
  `409 NOT_OPEN` unless waiting or approved.
- `POST /money-requests/:id/sent` `{ amount, date, reference? }` (reference optional ≤ 60; date
  YYYY-MM-DD, default today in Qatar) → `{ request, settlement: { id, number } | null }`;
  `409 NOT_APPROVED`.

Settlements: each entry in `GET /settlements/:id` carries `money_request_id` (string or null) and
`money_request_label` (`MR-12` or ""). `PATCH /settlements/:id` keeps `money_request_id` when the
client sends it back.
