# Sales to Repzo's books

Repzo Workstation is the accounting system behind the finance portal. The
server sends it the sales; Repzo posts the ledger entries itself.

Code: `clicks-api/clicks-shared/services/repzoSync.js` (the logic),
`repzoClient.js` (the calls), `models/RepzoSyncItem.js` (the queue),
`clicks-admin-api/src/controllers/financeRepzoController.js` (the portal's
endpoints under `/api/finance/repzo`), `clicks-finance-web/src/pages/Repzo`.

## What is sent

| In Sanad | In Repzo |
| --- | --- |
| A job, once finance has **audited** it | An invoice dated the day the job was completed, and its payment dated the day it was paid |
| A refund that went through | A credit note against that invoice, and the money going back |
| A package bought by card | An invoice, paid through the payment link |
| An SOS inspection fee paid by card | An invoice, paid through the payment link, once its job is audited |

A job is sent at the audit, not at completion: Repzo never changes a posted
document, so only signed-off figures go over.

**Nothing of a job reaches Repzo before its audit** (owner, 3 Dec 2026). A
job's inspection fee and its refunds are not even queued until finance has
audited the job, so neither the Repzo page nor the job's Repzo box shows them
before then. If the audit is reopened after something was queued but before
it was sent, it waits again. The one exception is a cancelled job, which can
never be audited (only completed jobs are): an inspection fee kept on it, and
that fee's refund, are sent, or that money would never be in the books.
Packages have no job and go when paid.

- **Lines.** The service at its full price (product named after the job type),
  then each repair (product "Parts and repairs"). What a package covered or
  discounted, and what was waived, comes off as one fixed discount, so the
  total is exactly what the customer was charged. Products that do not exist
  are made as services; until the accountant gives one its own income account
  it posts to Repzo's default sales account.
- **Customer.** People who pay on the spot share one customer, "Sanad app
  customers"; the job ID and the customer's name are in the invoice's notes.
  A business, and anyone who owes us (pay later, not paid), gets their own, so
  what they owe can be followed.
- **Payment method.** Cash goes to `Cash - <technician's name>` (full name
  first, then first name); Fawran to `Fawran`; a card paid through SkipCash to
  `Payment link`; any other card to `Card machine`. These must exist in Repzo
  with exactly these names, each linked to its ledger account. The sync never
  makes a payment method: which account it posts to is the accountant's call.
- **Reference.** Every invoice carries the custom field `sanad_ref`
  (`job:<id>`, `package:<payment id>`, `fee:<payment id>`). It is how a retry
  finds what it already made. The field is added to Repzo on the first run.

## What is not sent

- Jobs completed before `REPZO_SYNC_FROM`, and markets other than
  `REPZO_COUNTRY`.
- A job with nothing to charge (covered by a package, or waived in full).
- Card payments that were not kept (a duplicate that was refunded by itself).
- Costs: purchases, settlements, technicians' money requests. Repzo's
  accounting endpoints refuse a server key.

## What finance may have to do by hand

- **A part refund that is not an even share of a line.** Repzo's credit notes
  take back quantities (two decimals), not amounts. QAR 50 of a 250 line is
  0.20 of it and goes by itself; QAR 37 does not. The item fails with that
  message; finance makes the credit note in Repzo and presses "Handled by hand".
- **A refund given back by hand.** The credit note is made; how the money went
  back is recorded in Repzo.
- **A job audited again with another total after it was sent.** It is flagged
  "Changed after sending"; nothing is changed in Repzo by itself.

## Switching it on

Environment of the admin API:

| Variable | Meaning |
| --- | --- |
| `REPZO_SYNC=on` | Anything else leaves it off |
| `REPZO_API_KEY` | A Repzo Developer App key (`foxa-…`) with invoices, payments, contacts, products, payment methods and custom fields |
| `REPZO_SYNC_FROM` | `YYYY-MM-DD`, the first day (Qatar time) whose sales belong in Repzo |
| `REPZO_COUNTRY` | Market whose books the workspace keeps. Default `QA` |
| `REPZO_BASE_URL` | Default `https://workstation.repzo.com/api/v1` |

A sweeper runs every two minutes on one server instance at a time (a lease in
Mongo). It stays under Repzo's 120 calls a minute, sends an `Idempotency-Key`
with every write, and looks in Repzo for what it is about to make before
making it.

## Tests

`clicks-api/tests/integration/repzo-sync.integration.test.js` runs against an
in-memory stand-in (`tests/helpers/fakeRepzo.js`) that behaves the way the
real sandbox did on 2 Dec 2026. Screens: `docs/investigations/repzo-sync-2026-12-02/`.
