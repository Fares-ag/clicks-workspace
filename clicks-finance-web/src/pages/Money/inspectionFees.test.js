import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canOpenFeeJob,
  feeHeadline,
  feeNote,
  feeStateLabel,
  showFees,
} from "./inspectionFees.js";

describe("inspection fees in the finance portal", () => {
  it("the report section appears once the fee is on or has been used", () => {
    assert.equal(showFees(null), false);
    assert.equal(showFees({ enabled: false, payments: 0, on_bill: { count: 0 } }), false);
    assert.equal(showFees({ enabled: true, payments: 0 }), true);
    // Switched off later: last month's payments are still shown.
    assert.equal(showFees({ enabled: false, payments: 3 }), true);
    assert.equal(showFees({ enabled: false, payments: 0, on_bill: { count: 1 } }), true);
  });

  it("names what happened to each payment", () => {
    assert.equal(feeStateLabel({ state: "kept" }), "Kept");
    assert.equal(feeStateLabel({ state: "refund_waiting" }), "Refund waiting");
    assert.equal(feeStateLabel({ state: "refunded", duplicate: true }), "Refunded (paid twice)");
  });

  it("links only to jobs the finance job page can open", () => {
    assert.equal(canOpenFeeJob({ job_id: "a", job_status: "completed" }), true);
    assert.equal(canOpenFeeJob({ job_id: "a", job_status: "cancelled" }), true);
    assert.equal(canOpenFeeJob({ job_id: "a", job_status: "en_route" }), false);
    assert.equal(canOpenFeeJob({ job_status: "completed" }), false);
  });

  it("says how a job's fee was settled", () => {
    assert.equal(feeHeadline({ how: "card", status: "paid" }), "Paid by card");
    assert.equal(feeHeadline({ how: "card", status: "refunded" }), "Paid by card, then refunded");
    assert.equal(
      feeHeadline({ how: "card", status: "paid", refunded_amount: 40 }),
      "Paid by card, partly refunded"
    );
    assert.equal(feeHeadline({ how: "bill", status: "waived" }), "On this job's bill");
    assert.equal(feeHeadline({ how: "none", status: "waived" }), "Not charged");
    assert.equal(feeHeadline({ how: "none", status: "expired" }), "Not paid in time");
  });

  it("says where the money is counted", () => {
    assert.match(feeNote({ how: "card" }), /not in this job's revenue/);
    assert.match(feeNote({ how: "bill" }), /already in this job's revenue/);
    assert.equal(feeNote(null), "");
  });
});
