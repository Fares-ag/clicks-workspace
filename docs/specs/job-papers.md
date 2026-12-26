# Job papers and salary advances from the technician app

A technician sends photos of a job's papers after the job is completed, today
or another day. Finance checks them. All of a technician's papers must be in
before their next settlement is closed, and a job is audited once its papers
are checked. Complete Job is unchanged and is never held up by papers.

Off everywhere until a finance `admin` starts it for their country
(`JobPapersSetting`). Only the countries in `JOB_PAPERS_COUNTRIES` (default
`QA`) can start it. While off, every screen and guard behaves as before.

## Which jobs need papers

Completed on or after the first day, by a technician, and paid for by the
customer: total above 0 and payment method not `membership` / `waived`, not
covered by an insurer. Free inspections, package jobs and cancelled jobs need
none.

- Job card and customer invoice: always.
- Card slip: paid by card on the card machine (method `card`, no online
  payment on the job).
- Fawran screenshot: optional.
- Battery job: from the van, bought with a receipt, or bought without one.
- Any other job: did you buy anything? yes with a receipt, yes without, no.

A paper the technician no longer has is `missing`: finance sees it.
The job card's box "CARD - SkipCash" ticked for a card machine payment is right.

## States of a job's papers

`none` (no record) → `open` (some photos are in) → `submitted` →
`accepted` | `sent_back` → `submitted`. The technician can change what they
sent until finance accepts it. `accepted.how` is `checked`, `office` (handed in
at the office) or `without` (accepted without a paper, with the reason).

## Money

Accepting papers, or counting a van receipt, writes one `PaperMoneyLine` per
receipt paid with customers' cash or the technician's own money. A line goes
into the technician's open settlement, or waits for the next one, exactly like
a money request's lines (`entries[].paper_line_id`). Money finance sent is
already in the settlement through its money request, so it writes no line.

| Receipt | Settlement line |
|---|---|
| battery, for a job or for the van | `battery_restock_cash` |
| petrol for the van | `petrol` |
| anything else | `work_expense_cash` |

A receipt's cost goes on the job once: on the bill line it belongs to
(replacing the cost typed there) or as an extra cost. A battery from the van
only sets the job's cost; its money was counted on the van receipt.

A tip typed while checking fills the job's settlement line.

## Van batteries

`VanBatteryLot`: batteries of one size at one price in one technician's van.
Counting fewer than expected makes a `VanBatteryMissing`; finance charges it
(taken off the technician's next money request when finance marks it sent),
marks it found, or does not charge it (with the reason).

## Salary advance

Same record as HR's (`HrAdvance`), `source: "app"`, signed on the phone. An HR
manager or a finance `admin` decides, whoever is first; the form (version 2)
prints that name. Finance records the money sent. The terms are HR's:
three months' service, confirmed, at most one month's basic, one at a time.

## Endpoints

Technician (`/api/technicians`):

- `GET  papers/summary` → `{ enabled, to_submit, sent_back, oldest, start_day }`
- `GET  papers/jobs?tab=to_submit|sent_back|submitted` → `{ jobs, counts }`
- `GET  papers/jobs/:jobId` → `{ job, papers }`
- `POST papers/photos` multipart `photo`, `client_id`, `kind`, `job_id?` → `{ photo }` (same `client_id` twice = same photo)
- `PUT  papers/jobs/:jobId` whole state, `submit: true|false`
- `GET  papers/photos/:clientId` → the picture
- `GET  papers/van-receipts`, `POST papers/van-receipts`
- `POST papers/van-receipts/:id/photo` a sent-back receipt, photographed again
- `GET  papers/questions`, `POST papers/questions/:number` skipped job card numbers finance asked about
- `GET  salary-advance`, `POST salary-advance`, `POST salary-advance/:id/cancel`, `GET salary-advance/:id/form`

Finance (`/api/finance/papers`): `settings`, `counts`, `jobs`, `jobs/:jobId`,
`jobs/:jobId/{accept,send-back,office,without,originals,remind,reopen}`,
`remind-all`, `photos/:id`, `van-receipts…`, `van-batteries…`, `skipped…`,
`settlements/:id`. Salary advances: `/api/finance/salary-advances…`.
