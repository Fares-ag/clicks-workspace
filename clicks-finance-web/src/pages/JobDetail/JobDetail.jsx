import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import JobStatusPill from "../../components/JobStatusPill.jsx";
import VendorPicker from "../../components/VendorPicker.jsx";
import {
  portalApi,
  useAuditJobMutation,
  useGetJobHistoryQuery,
  useGetJobQuery,
  useJobNeighboursQuery,
  useListVendorsQuery,
  useReauditJobMutation,
  useUpdateFinanceMutation,
} from "../../store/portalApi";
import JobPayments from "../Refunds/JobPayments.jsx";
import JobInspectionFee from "./JobInspectionFee.jsx";
import JobRepzo from "./JobRepzo.jsx";
import JobDetailIssues from "./JobDetailIssues.jsx";
import JobIdEditor from "./JobIdEditor.jsx";
import "./JobDetailIssues.css";
import {
  ATTENTION_LABELS,
  PAYMENT_METHOD_LABELS,
  apiFiltersFromParams,
  rememberedListParams,
} from "../Jobs/jobFilters";
import "./JobDetail.css";
import "../Jobs/Jobs.css";
import { cur, tz } from "../../utils/market";

const REAUDIT_REASON_MIN = 10;

const HISTORY_ACTION_LABELS = {
  update: "Edited",
  audit: "Audited",
  reaudit: "Re-audited",
  reopen: "Reopened",
  flag_issue: "Issue flagged",
  clear_issue: "Issue cleared",
  job_id_change: "Job ID changed",
};

const HISTORY_BY_PREFIX = {
  update: "Edited by",
  audit: "Audited by",
  reaudit: "Re-audited by",
  reopen: "Reopened by",
  flag_issue: "Flagged by",
  clear_issue: "Cleared by",
  job_id_change: "Changed by",
};

function financeAccountLabel(user) {
  if (!user || typeof user !== "object") return "";
  return String(user.name || user.email || "").trim();
}

function formatMoney(value) {
  const n = Number(value) || 0;
  return n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function distanceFeeOf(job) {
  const km = Number(job?.distance_km);
  return Number.isFinite(km) && km > 0 ? km * 2 : 0;
}

function repairsChargedOf(repairs) {
  return (repairs || []).reduce(
    (sum, row) =>
      sum + (Number(row.price) || 0) * (Number(row.qty ?? row.quantity) || 1),
    0
  );
}

// What to put in the price box: Job.price, or the remainder of the server
// total after parts, so a missing/zero base does not show as QAR 0.00 when
// the job actually charged something.
function seedJobPrice(payload) {
  const extras = repairsChargedOf(payload.repairs) + distanceFeeOf(payload.job);
  const jobP = Number(payload.job?.price);
  const revenue = Number(payload.finance?.revenue);
  const snapshot = Number(payload.finance?.snapshots?.revenue);
  const total = Number.isFinite(revenue) && revenue > 0
    ? revenue
    : Number.isFinite(snapshot) && snapshot > 0
      ? snapshot
      : null;
  if (Number.isFinite(jobP) && (jobP > 0 || total == null)) {
    return String(jobP);
  }
  if (total != null) {
    return String(Math.round((total - extras) * 100) / 100);
  }
  return "";
}

// Every job is identified by the Job ID the technician types in when completing
// it. Jobs completed before that field existed fall back to the tail of the _id.
function formatJobId(job) {
  const reference = String(job?.job_reference || "").trim();
  if (reference) return reference;
  const rawId = String(job?._id || "");
  return rawId ? `#${rawId.slice(-6)}` : "—";
}

function formatPaymentMethod(value) {
  const key = String(value || "").trim().toLowerCase();
  if (!key) return "—";
  return PAYMENT_METHOD_LABELS[key] || key.charAt(0).toUpperCase() + key.slice(1);
}

// vendor_id comes back raw or populated depending on which endpoint produced the
// row, so normalise both shapes to a plain string for the <select> value.
function vendorIdOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  return String(value._id || "");
}

let costKeySeq = 0;
const nextCostKey = () => `cost-${(costKeySeq += 1)}`;

const blankCost = () => ({
  key: nextCostKey(),
  _id: "",
  description: "",
  vendor_id: "",
  sku: "",
  quantity: 1,
  unit_cost: "",
  discount: "",
  receipt_ref: "",
  notes: "",
});

// What a cost row comes to: quantity × cost each, less any discount.
const costLineTotal = (row) =>
  Math.max(
    (Number(row.quantity) || 0) * (Number(row.unit_cost) || 0) - (Number(row.discount) || 0),
    0
  );

// A row counts once something was typed in it; quantity alone (it starts at
// 1) does not.
const filledCosts = (rows) =>
  rows.filter(
    (r) => r._id || r.description.trim() || r.vendor_id || Number(r.unit_cost) > 0 || r.receipt_ref
  );

function JobDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, isLoading, refetch } = useGetJobQuery(id);
  const { data: vendorData } = useListVendorsQuery({ isActive: true });
  const { data: historyData, isLoading: historyLoading } =
    useGetJobHistoryQuery(id);
  const [updateFinance, { isLoading: saving }] = useUpdateFinanceMutation();
  const [auditJob, { isLoading: auditing }] = useAuditJobMutation();
  const [reauditJob, { isLoading: reauditing }] = useReauditJobMutation();

  const [repairCosts, setRepairCosts] = useState([]);
  // One list for everything this job cost beyond the technician's own lines.
  // It starts empty: a row appears only when the auditor adds one, so nothing
  // half-filled is ever sent to the server.
  const [costs, setCosts] = useState([]);
  const [jobPrice, setJobPrice] = useState("");
  const [chargedDraft, setChargedDraft] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [notes, setNotes] = useState("");
  const [message, setMessage] = useState("");
  // An audited job stays read-only until the auditor explicitly starts a
  // re-audit; only then do the inputs unlock and the reason modal become
  // reachable.
  const [reauditMode, setReauditMode] = useState(false);
  const [reauditOpen, setReauditOpen] = useState(false);
  const [reauditReason, setReauditReason] = useState("");
  const [reauditError, setReauditError] = useState("");

  // The GET is refetched after every save (and again by tag invalidation). Without
  // these guards each new `data` reference reseeds the form and silently discards
  // whatever the auditor typed while those round trips were in flight.
  const seededJobRef = useRef(null);
  const unsavedRef = useRef(false);
  const editSeqRef = useRef(0);

  const markEdited = () => {
    unsavedRef.current = true;
    editSeqRef.current += 1;
  };

  // The list the auditor came from decides what "previous" and "next" mean.
  const listParams = useMemo(() => rememberedListParams(), []);
  const listFilters = useMemo(() => apiFiltersFromParams(listParams), [listParams]);
  const { data: neighbours } = useJobNeighboursQuery({ id, ...listFilters });
  const listUrl = `/jobs${listParams.toString() ? `?${listParams.toString()}` : ""}`;

  // Fetch the jobs the auditor is most likely to open next while they work
  // on this one, so stepping forward shows the next job at once.
  const prefetchJob = portalApi.usePrefetch("getJob");
  useEffect(() => {
    for (const nextId of [neighbours?.next_pending_id, neighbours?.next_id]) {
      if (nextId && String(nextId) !== String(id)) prefetchJob(String(nextId), { ifOlderThan: 60 });
    }
  }, [neighbours?.next_pending_id, neighbours?.next_id, id, prefetchJob]);

  const job = data?.job;
  const finance = data?.finance;
  const attention = data?.attention || [];
  const openIssues = job?.finance_open_issues || [];
  const settlement = data?.settlement || null;
  const isAudited = finance?.status === "audited";
  const reauditCount = Number(finance?.reauditCount) || 0;
  // A cancelled job can be looked at (a refund on one links here) but there
  // is nothing to audit on it.
  const isCancelled = job?.job_status === "cancelled";
  const locked = isCancelled || (isAudited && !reauditMode);
  const trimmedReason = reauditReason.trim();

  const seedFromData = useCallback((payload) => {
    setRepairCosts(
      (payload.repairs || []).map((r) => ({
        id: r._id,
        name: r.name || r.description || "Repair",
        qty: r.quantity || 1,
        price: r.price ?? 0,
        receipt: r.receipt_image_url || "",
        cost: r.cost ?? 0,
      }))
    );
    // Stored two ways (a cost with a vendor is a purchase in the ledger, one
    // without is a plain cost on the job) but shown and edited as one list.
    setCosts([
      ...(payload.finance?.purchases || []).map((row) => ({
        key: nextCostKey(),
        _id: row._id || "",
        description: row.description || "",
        vendor_id: vendorIdOf(row.vendor_id || row.vendor),
        sku: row.sku || "",
        quantity: row.quantity ?? 1,
        unit_cost: row.unit_cost ?? 0,
        discount: row.discount || "",
        receipt_ref: row.receipt_ref || "",
        notes: row.notes || "",
      })),
      ...(payload.finance?.extraCosts || []).map((row) => ({
        key: nextCostKey(),
        _id: "",
        description: row.label || "",
        vendor_id: vendorIdOf(row.vendor_id || row.vendor),
        sku: "",
        quantity: 1,
        // The stored amount is after the discount; show the cost before it.
        unit_cost: (Number(row.amount) || 0) + (Number(row.discount) || 0),
        discount: row.discount || "",
        receipt_ref: row.receipt_ref || "",
        notes: "",
      })),
    ]);
    setNotes(payload.finance?.notes || "");
    setJobPrice(seedJobPrice(payload));
    setChargedDraft(null);
    setPaymentMethod(payload.job?.payment_method || "");
  }, []);

  useEffect(() => {
    if (!data) return;
    if (seededJobRef.current === id && unsavedRef.current) return;
    seedFromData(data);
    seededJobRef.current = id;
    unsavedRef.current = false;
  }, [data, id, seedFromData]);

  // Navigating to another job must never carry an in-flight re-audit over.
  useEffect(() => {
    setReauditMode(false);
    setReauditOpen(false);
    setReauditReason("");
    setReauditError("");
    setMessage("");
  }, [id]);

  useEffect(() => {
    if (!reauditOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !reauditing) setReauditOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [reauditOpen, reauditing]);

  // Only active vendors are selectable, but a cost row saved earlier can point at
  // a vendor that has since been deactivated — keep that one in the list so
  // re-saving the row does not silently drop the link.
  const vendorOptions = useMemo(() => {
    // Absence from the fetched list only implies "deactivated" once that list
    // has actually arrived; while the query is in flight the vendor's state is
    // simply unknown, so it must not be labelled inactive.
    const vendorsLoaded = Array.isArray(vendorData?.vendors);
    const list = (vendorData?.vendors || []).filter(
      (v) => v && v.isActive !== false
    );
    const seen = new Set(list.map((v) => String(v._id)));
    (finance?.extraCosts || []).forEach((row) => {
      const vendorId = vendorIdOf(row.vendor_id || row.vendor);
      if (!vendorId || seen.has(vendorId)) return;
      seen.add(vendorId);
      list.push({
        _id: vendorId,
        name: row.vendor?.name || "Unknown vendor",
        isActive: vendorsLoaded ? false : undefined,
      });
    });
    (finance?.purchases || []).forEach((row) => {
      const vendorId = vendorIdOf(row.vendor_id || row.vendor);
      if (!vendorId || seen.has(vendorId)) return;
      seen.add(vendorId);
      list.push({
        _id: vendorId,
        name: row.vendor?.name || "Unknown vendor",
        isActive: vendorsLoaded ? false : undefined,
      });
    });
    return list;
  }, [vendorData, finance?.extraCosts, finance?.purchases]);

  const history = historyData?.history || [];

  const preview = useMemo(() => {
    const repairTotal = repairCosts.reduce(
      (sum, r) => sum + (Number(r.cost) || 0) * (Number(r.qty) || 1),
      0
    );
    const repairsCharged = repairsChargedOf(repairCosts);
    const distanceFee = distanceFeeOf(job);
    const otherTotal = costs.reduce((sum, r) => sum + costLineTotal(r), 0);
    const livePrice = (Number(jobPrice) || 0) + distanceFee + repairsCharged;
    const serverPrice =
      Number(finance?.revenue) ||
      Number(finance?.snapshots?.revenue) ||
      Number(job?.price) ||
      0;
    // After seed, prefer the live box. If that is still 0 and the server has a
    // charged total, show the server figure so the tile is not stuck at 0.00.
    const price = unsavedRef.current
      ? livePrice
      : livePrice > 0
        ? livePrice
        : serverPrice || livePrice;
    // Refunds, and the unpaid part of a waived job, did not stay with the
    // company: they come off the revenue and so off the profit.
    const refunded = finance?.adjustments?.refunded || 0;
    const waived = finance?.adjustments?.waived || 0;
    const revenue = price - refunded - waived;
    const costTotal = repairTotal + otherTotal;
    return {
      price,
      repairsCharged,
      refunded,
      waived,
      revenue,
      costTotal,
      netProfit: revenue - costTotal,
    };
  }, [
    repairCosts,
    costs,
    jobPrice,
    job?.distance_km,
    job?.price,
    finance?.revenue,
    finance?.snapshots?.revenue,
    finance?.adjustments,
    id,
  ]);

  const buildPayload = () => ({
    ...(paymentMethod && paymentMethod !== (job?.payment_method || "")
      ? { payment_method: paymentMethod }
      : {}),
    price:
      jobPrice === ""
        ? Number(job?.price) || 0
        : Number(jobPrice),
    repairCosts: repairCosts.map((r) => ({ id: r.id, cost: r.cost, price: r.price })),
    // A row with a vendor goes to the purchase ledger; one without is kept as
    // a plain cost on the job. The auditor never has to choose between them.
    purchases: filledCosts(costs)
      .filter((r) => r.vendor_id)
      .map((r) => ({
        ...(r._id ? { _id: r._id } : {}),
        description: r.description.trim() || "Other cost",
        vendor_id: r.vendor_id,
        sku: r.sku || "",
        quantity: Number(r.quantity) || 1,
        unit_cost: Number(r.unit_cost) || 0,
        discount: Number(r.discount) || 0,
        receipt_ref: r.receipt_ref || "",
        notes: r.notes || "",
      })),
    extraCosts: filledCosts(costs)
      .filter((r) => !r.vendor_id)
      .map((r) => ({
        label: r.description.trim(),
        amount: Math.round(costLineTotal(r) * 100) / 100,
        vendor_id: null,
        receipt_ref: r.receipt_ref || "",
        discount: Number(r.discount) || 0,
      })),
    notes,
  });

  const updateCost = (key, changes) => {
    markEdited();
    setCosts((rows) => rows.map((row) => (row.key === key ? { ...row, ...changes } : row)));
  };

  const onChargedTotalChange = (raw) => {
    markEdited();
    setChargedDraft(raw);
    if (raw === "") {
      setJobPrice("");
      return;
    }
    const next = Number(raw);
    if (!Number.isFinite(next) || next < 0) return;
    const others = repairsChargedOf(repairCosts) + distanceFeeOf(job);
    setJobPrice(String(Math.round((next - others) * 100) / 100));
  };

  const chargedInputValue =
    chargedDraft != null
      ? chargedDraft
      : jobPrice === ""
        ? ""
        : String(preview.price);

  const chargedPriceError = () => {
    if (jobPrice === "") return null;
    const parsed = Number(jobPrice);
    if (!Number.isFinite(parsed) || parsed < 0) return "Enter a valid price.";
    return null;
  };

  const handleSave = async () => {
    setMessage("");
    const priceError = chargedPriceError();
    if (priceError) {
      setMessage(priceError);
      return;
    }
    const seqAtSave = editSeqRef.current;
    try {
      await updateFinance({ id, ...buildPayload() }).unwrap();
      setMessage("Saved.");
      // Only let the refetch reseed the form if nothing was typed while the save
      // was in flight — otherwise those edits would be thrown away.
      if (editSeqRef.current === seqAtSave) {
        unsavedRef.current = false;
      }
      refetch();
    } catch (err) {
      setMessage(err?.data?.message || "Save failed.");
    }
  };

  // No "are you sure?" box: auditing dozens of jobs should not need a second
  // click each time, and a mistake is corrected with Re-audit.
  const handleAudit = async ({ thenNext = false } = {}) => {
    setMessage("");
    const priceError = chargedPriceError();
    if (priceError) {
      setMessage(priceError);
      return;
    }
    // Decided before the audit: afterwards this job is no longer "pending".
    const nextId = neighbours?.next_pending_id;
    try {
      await auditJob({ id, ...buildPayload() }).unwrap();
      // The job is locked from here on, so the server snapshot is the truth.
      unsavedRef.current = false;
      if (thenNext && nextId && String(nextId) !== String(id)) {
        navigate(`/jobs/${nextId}`);
        return;
      }
      setMessage(
        thenNext ? "Job audited. Nothing else in this list is waiting for an audit." : "Job audited."
      );
      refetch();
    } catch (err) {
      setMessage(err?.data?.message || "Audit failed.");
    }
  };

  // Ctrl+Enter (Cmd+Enter on a Mac) audits this job and opens the next one.
  const auditNextRef = useRef(null);
  auditNextRef.current = () => handleAudit({ thenNext: true });
  const papersBlock = data?.papers_block || null;
  const canAudit = Boolean(job) && !isAudited && !isCancelled && !papersBlock && !saving && !auditing;
  useEffect(() => {
    if (!canAudit) return undefined;
    const onKeyDown = (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        auditNextRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canAudit]);

  const startReaudit = () => {
    setMessage("");
    setReauditError("");
    setReauditReason("");
    setReauditMode(true);
  };

  const cancelReaudit = () => {
    // Drop the unsaved edits and go back to the audited snapshot.
    if (data) seedFromData(data);
    unsavedRef.current = false;
    setReauditMode(false);
    setReauditOpen(false);
    setReauditReason("");
    setReauditError("");
    setMessage("");
  };

  const handleReaudit = async () => {
    const reason = reauditReason.trim();
    if (reason.length < REAUDIT_REASON_MIN) {
      setReauditError(
        `Please give a reason of at least ${REAUDIT_REASON_MIN} characters.`
      );
      return;
    }
    setReauditError("");
    setMessage("");
    const priceError = chargedPriceError();
    if (priceError) {
      setReauditError(priceError);
      return;
    }
    try {
      await reauditJob({ id, reason, ...buildPayload() }).unwrap();
      setMessage("Re-audit saved.");
      // The job is locked again, so the server snapshot is the truth.
      unsavedRef.current = false;
      setReauditMode(false);
      setReauditOpen(false);
      setReauditReason("");
      refetch();
    } catch (err) {
      setReauditError(err?.data?.message || "Re-audit failed.");
    }
  };

  if (isLoading) {
    return <div className="job-detail-page">Loading…</div>;
  }

  if (!job) {
    return (
      <div className="job-detail-page">
        <p>Job not found.</p>
        <Link to={listUrl}>Back to jobs</Link>
      </div>
    );
  }

  return (
    <div className="job-detail-page">
      <div className="job-detail-header">
        <button type="button" className="job-detail-back" onClick={() => navigate(listUrl)}>
          ← Jobs
        </button>
        <h1 className="job-detail-title">{formatJobId(job)}</h1>
        {isCancelled ? (
          <span className="job-detail-audit-pill cancelled">Cancelled</span>
        ) : (
          <span className={`job-detail-audit-pill ${isAudited ? "audited" : "pending"}`}>
            {isAudited ? "Audited" : "Not audited"}
          </span>
        )}
        {isAudited && financeAccountLabel(finance?.auditedBy) ? (
          <span className="job-detail-audit-by">
            by {financeAccountLabel(finance.auditedBy)}
          </span>
        ) : null}
        {reauditCount > 0 && (
          <span className="job-detail-reaudit-pill">
            Re-audited ×{reauditCount}
          </span>
        )}
        {reauditCount > 0 && financeAccountLabel(finance?.lastReauditedBy) ? (
          <span className="job-detail-audit-by">
            by {financeAccountLabel(finance.lastReauditedBy)}
          </span>
        ) : null}
        <div className="job-detail-stepper">
          {neighbours?.position ? (
            <span className="job-detail-position">
              {neighbours.position} of {neighbours.total}
              {neighbours.pending_left > 0 ? ` · ${neighbours.pending_left} more to audit` : ""}
            </span>
          ) : null}
          <button
            type="button"
            className="job-detail-secondary-btn"
            disabled={!neighbours?.previous_id}
            onClick={() => navigate(`/jobs/${neighbours.previous_id}`)}
          >
            ← Previous
          </button>
          <button
            type="button"
            className="job-detail-secondary-btn"
            disabled={!neighbours?.next_id}
            onClick={() => navigate(`/jobs/${neighbours.next_id}`)}
          >
            Next →
          </button>
        </div>
      </div>

      {isCancelled && (
        <div className="job-detail-attention" role="status">
          <strong>This job was cancelled</strong>
          <ul>
            <li>
              It is shown so its payment and refunds can be checked. A cancelled job is not
              audited and is not counted in revenue or profit.
              {job.cancellation_reason ? ` Reason given: ${job.cancellation_reason}.` : ""}
              {job.cancel_fee_due ? " A cancellation fee is due on it." : ""}
            </li>
          </ul>
        </div>
      )}

      {papersBlock && !isCancelled && (
        <div className="job-detail-attention" role="status">
          <strong>The papers come first</strong>
          <ul>
            <li>
              {papersBlock.message}{" "}
              <Link to={`/job-submissions/${id}`} className="money-link">
                Open the papers
              </Link>
            </li>
          </ul>
        </div>
      )}

      {!isCancelled && attention.length > 0 && (
        <div className="job-detail-attention" role="alert">
          <strong>{isAudited ? "Needs attention" : "Check before you audit"}</strong>
          <ul>
            {attention.map((flag) => {
              const flagged = openIssues.find((row) => row.type === flag);
              return (
                <li key={flag}>
                  <span className="job-flag">{ATTENTION_LABELS[flag]?.short || flag}</span>
                  {flagged?.note
                    ? flagged.note
                    : ATTENTION_LABELS[flag]?.detail || ""}
                  {flag === "price_changed" && finance?.snapshots
                    ? ` Audited at ${cur()} ${formatMoney(finance.snapshots.revenue)}, now ${cur()} ${formatMoney(finance.revenue)}.`
                    : ""}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="job-detail-grid">
        <section className="job-detail-card">
          <h2>Job info</h2>
          <dl className="job-detail-dl">
            <dt>Job ID</dt>
            <dd>
              <JobIdEditor
                jobId={id}
                shown={formatJobId(job)}
                reference={String(job.job_reference || "").trim()}
                canEdit={!isCancelled}
              />
            </dd>
            <dt>Client name</dt>
            <dd>{job.clientName || "—"}</dd>
            <dt>Client phone</dt>
            <dd>{job.clientMobileNumber || "—"}</dd>
            <dt>Location</dt>
            <dd>{job.location || "—"}</dd>
            <dt>Issue</dt>
            <dd>{job.issue || "—"}</dd>
            <dt>Payment</dt>
            <dd>
              {paymentMethod ? (
                <span className={`job-detail-payment-pill job-pay-pill ${paymentMethod}`}>
                  {formatPaymentMethod(paymentMethod)}
                </span>
              ) : (
                "—"
              )}
            </dd>
            <dt>Status</dt>
            <dd>
              <JobStatusPill status={job.job_status || "completed"} />
            </dd>
            <dt>Completed</dt>
            <dd>
              {job.completed_at
                ? new Date(job.completed_at).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: tz(),
                  })
                : "—"}
            </dd>
            <dt>Technician</dt>
            <dd>
              {job.assignedTechnician
                ? `${job.assignedTechnician.firstName || ""} ${job.assignedTechnician.lastName || ""}`.trim()
                : job.legacyTechnicianName || "—"}
            </dd>
          </dl>
        </section>

        <JobPayments
          job={job}
          settlement={settlement}
          paymentMethod={paymentMethod}
          locked={locked}
          reauditing={reauditing}
          onPaymentMethodChange={(value) => {
            markEdited();
            setPaymentMethod(value);
          }}
          onStartReaudit={startReaudit}
          onChanged={refetch}
        />

        <JobInspectionFee job={job} fee={data?.inspection_fee} />
        <JobRepzo jobId={id} />

        {!isCancelled ? (
          <JobDetailIssues
            jobId={id}
            openIssues={openIssues}
            disabled={false}
            onChanged={refetch}
          />
        ) : null}

        <section className="job-detail-card job-detail-finance">
          <h2>Finance</h2>
          <div className="job-detail-summary-row">
            <div>
              <span className="job-detail-summary-label">
                {preview.refunded || preview.waived ? "Revenue kept" : "Price charged"}
              </span>
              {preview.refunded || preview.waived ? (
                <strong>{cur()} {formatMoney(preview.revenue)}</strong>
              ) : locked ? (
                <strong>{cur()} {formatMoney(preview.price)}</strong>
              ) : (
                <label className="job-detail-price-input">
                  <span>{cur()}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    aria-label="Price charged"
                    value={chargedInputValue}
                    onChange={(e) => onChargedTotalChange(e.target.value)}
                    onBlur={() => setChargedDraft(null)}
                  />
                </label>
              )}
              {preview.refunded || preview.waived ? (
                <span className="job-detail-summary-sub">
                  {cur()} {formatMoney(preview.price)} charged
                  {preview.refunded ? ` − ${formatMoney(preview.refunded)} refunded` : ""}
                  {preview.waived ? ` − ${formatMoney(preview.waived)} waived` : ""}
                </span>
              ) : null}
              {!locked && (preview.refunded || preview.waived) ? (
                <label className="job-detail-price-input job-detail-price-input--inline">
                  <span>{cur()}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    aria-label="Price charged"
                    value={chargedInputValue}
                    onChange={(e) => onChargedTotalChange(e.target.value)}
                    onBlur={() => setChargedDraft(null)}
                  />
                </label>
              ) : null}
              {locked && !isCancelled && isAudited ? (
                <button
                  type="button"
                  className="job-detail-change-price"
                  onClick={startReaudit}
                  disabled={reauditing}
                >
                  Change price
                </button>
              ) : null}
              {!locked ? (
                <span className="job-detail-summary-sub">
                  Match the paper receipt. This does not change what was already collected.
                  {job?.paid_amount != null &&
                  Math.abs(Number(job.paid_amount) - preview.price) > 0.009
                    ? ` Paid amount is ${cur()} ${formatMoney(job.paid_amount)}.`
                    : ""}
                </span>
              ) : null}
            </div>
            <div>
              <span className="job-detail-summary-label">Costs</span>
              <strong>{cur()} {formatMoney(preview.costTotal)}</strong>
            </div>
            <div className={`profit${preview.netProfit < 0 ? " negative" : ""}`}>
              <span className="job-detail-summary-label">Gross profit</span>
              <strong className="job-detail-profit">
                {cur()} {formatMoney(preview.netProfit)}
              </strong>
            </div>
          </div>

          {reauditMode && (
            <p className="job-detail-reaudit-banner">
              Re-audit in progress — adjust the price and costs below, then submit
              with a reason. The saved snapshot will be overwritten.
            </p>
          )}

          <h3>Parts and repairs on this job</h3>
          <p className="job-detail-section-hint">
            What the technician added to the job. Type what each one cost us (for example the
            battery taken from the van).
          </p>
          {repairCosts.length === 0 ? (
            <p className="job-detail-empty">The technician added no parts or repairs.</p>
          ) : null}
          <div className="job-detail-table-wrap" hidden={repairCosts.length === 0}>
            <table className="job-detail-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Charged (each)</th>
                  <th>Our cost (each)</th>
                </tr>
              </thead>
              <tbody>
                {repairCosts.map((row, idx) => (
                  <tr key={row.id}>
                    <td>
                      {row.name}
                      {row.receipt ? (
                        <>
                          {" "}
                          <a
                            className="job-detail-receipt-link"
                            href={/^https?:\/\//i.test(row.receipt || "") ? row.receipt : undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            View receipt
                          </a>
                        </>
                      ) : null}
                    </td>
                    <td>{row.qty}</td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`Charged each for ${row.name}`}
                        value={row.price}
                        disabled={locked}
                        onChange={(e) => {
                          markEdited();
                          const next = [...repairCosts];
                          next[idx] = { ...row, price: e.target.value };
                          setRepairCosts(next);
                        }}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={row.cost}
                        disabled={locked}
                        onChange={(e) => {
                          markEdited();
                          const next = [...repairCosts];
                          next[idx] = { ...row, cost: e.target.value };
                          setRepairCosts(next);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3>Other costs for this job</h3>
          <p className="job-detail-section-hint">
            Anything else this job cost: a part bought from a supplier, a garage invoice, fuel, a
            toll. Pick the vendor if there is one; leave it empty if not. If you were given a
            discount, enter it as an amount and it comes off that cost.
          </p>
          {costs.length === 0 ? (
            <p className="job-detail-empty">
              {locked ? "Nothing recorded." : "No other costs yet."}
            </p>
          ) : null}
          <div className="job-detail-table-wrap" hidden={costs.length === 0}>
            <table className="job-detail-table job-detail-purchase-table">
              <thead>
                <tr>
                  <th>What</th>
                  <th>Vendor</th>
                  <th>Qty</th>
                  <th>Cost (each)</th>
                  <th>Discount</th>
                  <th>Total</th>
                  <th>Receipt</th>
                  {!locked ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {costs.map((row) => {
                  const lineTotal = costLineTotal(row);
                  return (
                    <tr key={row.key}>
                      <td data-label="What">
                        <input
                          type="text"
                          placeholder="Battery, garage invoice, fuel…"
                          aria-label="What the cost was"
                          value={row.description}
                          disabled={locked}
                          onChange={(e) => updateCost(row.key, { description: e.target.value })}
                        />
                      </td>
                      <td data-label="Vendor">
                        <VendorPicker
                          vendors={vendorOptions}
                          value={row.vendor_id || ""}
                          disabled={locked}
                          ariaLabel="Vendor"
                          emptyOption="No vendor"
                          onChange={(vendorId) => updateCost(row.key, { vendor_id: vendorId })}
                        />
                      </td>
                      <td data-label="Qty">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          aria-label="Quantity"
                          value={row.quantity}
                          disabled={locked}
                          onChange={(e) => updateCost(row.key, { quantity: e.target.value })}
                        />
                      </td>
                      <td data-label="Cost (each)">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0"
                          aria-label="Cost each"
                          value={row.unit_cost}
                          disabled={locked}
                          onChange={(e) => updateCost(row.key, { unit_cost: e.target.value })}
                        />
                      </td>
                      <td data-label="Discount">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0"
                          aria-label="Discount"
                          title="A discount the supplier gave on this cost, as an amount"
                          value={row.discount}
                          disabled={locked}
                          onChange={(e) => updateCost(row.key, { discount: e.target.value })}
                        />
                      </td>
                      <td className="job-detail-purchase-total" data-label="Total">{cur()} {formatMoney(lineTotal)}</td>
                      <td data-label="Receipt">
                        <input
                          type="text"
                          placeholder="Invoice #"
                          aria-label="Receipt or invoice number"
                          value={row.receipt_ref}
                          disabled={locked}
                          onChange={(e) => updateCost(row.key, { receipt_ref: e.target.value })}
                        />
                      </td>
                      {!locked ? (
                        <td className="job-detail-purchase-remove">
                          <button
                            type="button"
                            className="job-detail-remove"
                            onClick={() => {
                              markEdited();
                              setCosts((rows) => rows.filter((r) => r.key !== row.key));
                            }}
                          >
                            Remove
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!locked && (
            <button
              type="button"
              className="job-detail-add-row"
              onClick={() => {
                markEdited();
                setCosts((rows) => [...rows, blankCost()]);
              }}
            >
              + Add a cost
            </button>
          )}

          <label className="job-detail-notes-label" htmlFor="finance-notes">
            Notes
          </label>
          <textarea
            id="finance-notes"
            className="job-detail-notes"
            rows={3}
            value={notes}
            disabled={locked}
            onChange={(e) => {
              markEdited();
              setNotes(e.target.value);
            }}
          />

          {message && <p className="job-detail-message">{message}</p>}

          {!isAudited && !isCancelled && (
            <div className="job-detail-actions">
              <PrimaryButton
                onClick={() => handleAudit({ thenNext: true })}
                disabled={!canAudit}
                style={{ background: "var(--color-approved)" }}
                width="190px"
              >
                {auditing ? "Auditing…" : "Audit and next"}
              </PrimaryButton>
              <button
                type="button"
                className="job-detail-secondary-btn"
                onClick={() => handleAudit()}
                disabled={!canAudit}
              >
                Audit only
              </button>
              <button
                type="button"
                className="job-detail-secondary-btn"
                onClick={handleSave}
                disabled={saving || auditing}
              >
                {saving ? "Saving…" : "Save without auditing"}
              </button>
              <span className="job-detail-shortcut">Ctrl + Enter audits and opens the next job</span>
            </div>
          )}

          {isAudited && !reauditMode && (
            <div className="job-detail-actions">
              <PrimaryButton onClick={startReaudit} disabled={reauditing}>
                Re-audit
              </PrimaryButton>
            </div>
          )}

          {isAudited && reauditMode && (
            <div className="job-detail-actions">
              <PrimaryButton
                onClick={() => setReauditOpen(true)}
                disabled={reauditing}
              >
                Submit re-audit
              </PrimaryButton>
              <button
                type="button"
                className="job-detail-secondary-btn"
                onClick={cancelReaudit}
                disabled={reauditing}
              >
                Cancel
              </button>
            </div>
          )}

          {isAudited && finance?.snapshots && (
            <p className="job-detail-snapshot-note">
              Snapshots saved — revenue {cur()} {formatMoney(finance.snapshots.revenue)},
              gross profit {cur()} {formatMoney(finance.snapshots.netProfit)}.
            </p>
          )}

          {isAudited && reauditCount > 0 && (
            <p className="job-detail-snapshot-note">
              Last re-audited{" "}
              {finance?.lastReauditedAt
                ? new Date(finance.lastReauditedAt).toLocaleString()
                : "—"}
              {finance?.lastReauditReason
                ? ` — ${finance.lastReauditReason}`
                : ""}
            </p>
          )}
        </section>

        <section className="job-detail-card">
          <h2>Audit history</h2>
          {historyLoading && (
            <p className="job-detail-history-empty">Loading…</p>
          )}
          {!historyLoading && history.length === 0 && (
            <p className="job-detail-history-empty">
              No finance activity recorded yet.
            </p>
          )}
          {history.length > 0 && (
            <ol className="job-detail-history">
              {history.map((entry, idx) => (
                <li key={entry._id || idx} className="job-detail-history-item">
                  <div className="job-detail-history-head">
                    <span
                      className={`job-detail-history-action ${entry.action || "update"}`}
                    >
                      {HISTORY_ACTION_LABELS[entry.action] || entry.action || "—"}
                    </span>
                    <span className="job-detail-history-at">
                      {entry.at ? new Date(entry.at).toLocaleString() : "—"}
                    </span>
                  </div>
                  <div className="job-detail-history-by">
                    {HISTORY_BY_PREFIX[entry.action] || "By"}{" "}
                    {financeAccountLabel(entry.finance_user_id) || "Finance user"}
                  </div>
                  {entry.reason && (
                    <div className="job-detail-history-reason">
                      Reason: {entry.reason}
                    </div>
                  )}
                  {entry.action === "job_id_change" && entry.notes ? (
                    <div className="job-detail-history-price">{entry.notes}</div>
                  ) : null}
                  {entry.price_before != null &&
                  entry.price_after != null &&
                  Math.abs(Number(entry.price_after) - Number(entry.price_before)) > 0.009 ? (
                    <div className="job-detail-history-price">
                      Price charged {cur()} {formatMoney(entry.price_before)} → {cur()}{" "}
                      {formatMoney(entry.price_after)}
                    </div>
                  ) : null}
                  {entry.payment_method_after &&
                  entry.payment_method_after !== entry.payment_method_before ? (
                    <div className="job-detail-history-price">
                      Paid by {formatPaymentMethod(entry.payment_method_before)} →{" "}
                      {formatPaymentMethod(entry.payment_method_after)}
                    </div>
                  ) : null}
                  {entry.issue_type ? (
                    <div className="job-detail-history-price">
                      {ATTENTION_LABELS[entry.issue_type]?.short || entry.issue_type}
                      {entry.issue_note ? `: ${entry.issue_note}` : ""}
                    </div>
                  ) : null}
                  {(entry.repair_price_changes || []).map((row) => (
                    <div
                      key={row.id || `${row.name}-${row.from}-${row.to}`}
                      className="job-detail-history-price"
                    >
                      {row.name || "Part"}: {cur()} {formatMoney(row.from)} → {cur()}{" "}
                      {formatMoney(row.to)}
                    </div>
                  ))}
                  {entry.finance_net_profit != null && (
                    <div className="job-detail-history-money">
                      Gross profit {cur()} {formatMoney(entry.finance_net_profit)}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      {reauditOpen && (
        <div
          className="job-detail-modal-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !reauditing) {
              setReauditOpen(false);
            }
          }}
        >
          <div
            className="job-detail-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reaudit-title"
          >
            <h2 id="reaudit-title" className="job-detail-modal-title">
              Re-audit {formatJobId(job)}
            </h2>
            <p className="job-detail-modal-copy">
              The edited costs will overwrite the saved snapshot. A reason is
              required and is kept in the audit history.
            </p>
            <label className="job-detail-notes-label" htmlFor="reaudit-reason">
              Reason for re-audit
            </label>
            <textarea
              id="reaudit-reason"
              className="job-detail-notes"
              rows={4}
              autoFocus
              maxLength={1000}
              value={reauditReason}
              placeholder="Why is this job being re-audited?"
              onChange={(e) => {
                setReauditReason(e.target.value);
                if (reauditError) setReauditError("");
              }}
            />
            <p className="job-detail-modal-hint">
              {trimmedReason.length}/{REAUDIT_REASON_MIN} characters minimum
            </p>
            {reauditError && (
              <p className="job-detail-modal-error">{reauditError}</p>
            )}
            <div className="job-detail-modal-actions">
              <button
                type="button"
                className="job-detail-secondary-btn"
                onClick={() => setReauditOpen(false)}
                disabled={reauditing}
              >
                Cancel
              </button>
              <PrimaryButton
                width="170px"
                onClick={handleReaudit}
                disabled={reauditing || trimmedReason.length < REAUDIT_REASON_MIN}
              >
                {reauditing ? "Saving…" : "Confirm re-audit"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Previous / Next move between jobs without leaving this route. Keying the
// page on the job id gives each job a fresh page, so nothing typed or loaded
// for one job can ever be shown, or saved, against another.
function JobDetailRoute() {
  const { id } = useParams();
  return <JobDetail key={id} />;
}

export default JobDetailRoute;
