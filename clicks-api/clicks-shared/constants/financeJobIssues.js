/** Auditor-raised issues on a completed job (missing paper, mismatches, etc.). */

const FINANCE_ISSUE_TYPES = [
  "missing_manual_invoice",
  "receipt_price_mismatch",
  "missing_vendor_paper",
  "settlement_cash_mismatch",
  "other",
];

const FINANCE_ISSUE_NOTE_MAX = 500;
const FINANCE_ISSUE_OTHER_NOTE_MIN = 10;

function isFinanceIssueType(value) {
  return FINANCE_ISSUE_TYPES.includes(String(value || "").trim());
}

function parseFinanceIssueInput(body) {
  const src = body && typeof body === "object" ? body : {};
  const type = String(src.type || "").trim();
  if (!isFinanceIssueType(type)) {
    return { error: "Invalid issue type" };
  }
  const note = String(src.note || "").trim().slice(0, FINANCE_ISSUE_NOTE_MAX);
  if (type === "other" && note.length < FINANCE_ISSUE_OTHER_NOTE_MIN) {
    return {
      error: `Please describe the issue in at least ${FINANCE_ISSUE_OTHER_NOTE_MIN} characters`,
    };
  }
  return { type, note };
}

function openIssueAttentionTypes(job) {
  const out = [];
  for (const row of job?.finance_open_issues || []) {
    const type = String(row?.type || "").trim();
    if (isFinanceIssueType(type) && !out.includes(type)) out.push(type);
  }
  return out;
}

module.exports = {
  FINANCE_ISSUE_TYPES,
  FINANCE_ISSUE_NOTE_MAX,
  FINANCE_ISSUE_OTHER_NOTE_MIN,
  isFinanceIssueType,
  parseFinanceIssueInput,
  openIssueAttentionTypes,
};