import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canConfirmWithoutPayment,
  dispatchFeeNote,
  hasFeeReceipt,
  feeView,
  formatTimeLeft,
} from "./inspectionFee.js";

const NOW = Date.parse("2026-11-20T10:00:00.000Z");
const held = (fee, extra = {}) => ({
  job_status: "pending",
  assignedTechnician: null,
  inspection_fee: { amount: 100, ...fee },
  ...extra,
});

describe("inspection fee in the admin", () => {
  it("a job with no fee shows nothing", () => {
    assert.equal(feeView({ job_status: "assigned" }), null);
    assert.equal(feeView({ inspection_fee: { status: "none" } }), null);
    assert.equal(feeView(null), null);
  });

  it("due: waiting, with the time left", () => {
    const view = feeView(held({ status: "due", due_until: "2026-11-20T10:06:12.000Z" }), NOW);
    assert.equal(view.tone, "pending");
    assert.equal(view.label, "Awaiting inspection fee");
    assert.equal(view.detail, "QAR 100, 6:12 left to pay");
  });

  it("due but past the time: says so until the sweep marks it", () => {
    const view = feeView(held({ status: "due", due_until: "2026-11-20T09:59:00.000Z" }), NOW);
    assert.equal(view.detail, "QAR 100, time to pay is up");
  });

  it("expired and paid-but-unassigned ask dispatch to act", () => {
    assert.equal(feeView(held({ status: "expired" })).tone, "alert");
    const paid = feeView(held({ status: "paid" }));
    assert.equal(paid.state, "paid_unassigned");
    assert.equal(paid.tone, "alert");
  });

  it("paid and assigned is settled", () => {
    const view = feeView({
      job_status: "assigned",
      assignedTechnician: "t1",
      inspection_fee: { status: "paid", amount: 100 },
    });
    assert.deepEqual([view.state, view.tone, view.detail], ["paid", "ok", "QAR 100 by card"]);
  });

  it("confirmed without payment: on the bill, with the reason", () => {
    const view = feeView({
      job_status: "assigned",
      inspection_fee: {
        status: "waived",
        amount: 100,
        collect_on_site: true,
        waived_reason: "No card, on the highway",
      },
    });
    assert.equal(view.label, "Inspection fee on the bill");
    assert.equal(view.detail, "QAR 100, collected on site. No card, on the highway");
  });

  it("only a job still waiting can be confirmed without payment", () => {
    assert.equal(canConfirmWithoutPayment(held({ status: "due" })), true);
    assert.equal(canConfirmWithoutPayment(held({ status: "expired" })), true);
    assert.equal(canConfirmWithoutPayment(held({ status: "paid" })), false);
    assert.equal(canConfirmWithoutPayment(held({ status: "due" }, { job_status: "cancelled" })), false);
    assert.equal(canConfirmWithoutPayment({}), false);
  });

  it("the dispatch form explains the fee only when it is on", () => {
    assert.equal(dispatchFeeNote({ enabled: false, amount: 100 }), null);
    assert.equal(dispatchFeeNote(null), null);
    assert.match(
      dispatchFeeNote({ enabled: true, amount: 100, pay_minutes: 10 }),
      /pay QAR 100 in the app first.*10 minutes to pay/
    );
  });

  it("only a fee paid by card has a receipt", () => {
    assert.equal(hasFeeReceipt(held({ status: "paid", attempt_id: "a1" })), true);
    assert.equal(hasFeeReceipt(held({ status: "refunded", attempt_id: "a1" })), true);
    assert.equal(hasFeeReceipt(held({ status: "due" })), false);
    assert.equal(hasFeeReceipt(held({ status: "waived", collect_on_site: true })), false);
    assert.equal(hasFeeReceipt({}), false);
  });

  it("formats the countdown", () => {
    assert.equal(formatTimeLeft(545000), "9:05");
    assert.equal(formatTimeLeft(-5), "0:00");
  });
});
