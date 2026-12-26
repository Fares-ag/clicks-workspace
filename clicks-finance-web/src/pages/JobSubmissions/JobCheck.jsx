import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuditJobMutation } from "../../store/portalApi";
import {
  useAcceptPapersMutation,
  useGetPaperJobQuery,
  useGetPapersSettingsQuery,
  useReopenPapersMutation,
  useSetOriginalsMutation,
} from "../../store/papersApi";
import { cur } from "../../utils/market";
import { Check, Field, Loaded, Notice, Ok, PageHead, Photo, Pill, Thumb } from "./parts.jsx";
import { LotPicker, ReceiptEditor, Sums, editable, receiptBody, sumsOf } from "./receipts.jsx";
import { SendBackDialog, WithoutPapersDialog } from "./dialogs.jsx";
import OfficeHandIn from "./OfficeHandIn.jsx";
import SameReceipt from "./SameReceipt.jsx";
import {
  KIND_LABELS,
  ORIGINS,
  PAID_WITH,
  PAPER_LABELS,
  PAYMENT_WORDS,
  WITHOUT_REASONS,
  amountFrom,
  errorText,
  plain,
  waitingText,
  when,
} from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

const back = (
  <Link to="/job-submissions" className="jp-back">
    ← Job submissions
  </Link>
);

/** Every photo of the job, the one picked shown large. */
function PapersPanel({ job, papers }) {
  const pieces = [
    ...["job_card", "invoice", "card_slip", "fawran_shot"]
      .filter((key) => papers.papers[key])
      .map((key) => {
        const paper = papers.papers[key];
        return {
          id: key,
          photo: paper.photo_id,
          label: PAPER_LABELS[key],
          sub: paper.missing ? "The technician says it is lost" : `Sent ${when(paper.sent_at)}`,
          amount: key === "fawran_shot" ? null : job.total,
        };
      }),
    ...papers.receipts.map((r) => ({
      id: r.client_id,
      photo: r.photo_id,
      label: `${KIND_LABELS[r.kind]} receipt`,
      sub: r.no_receipt ? "No receipt. The technician typed the total" : r.total_source === "read" ? "Total confirmed by the technician" : "Total typed by the technician",
      amount: r.total,
    })),
  ];
  const [pick, setPick] = useState(pieces.find((p) => p.photo)?.id || pieces[0]?.id);
  const shown = pieces.find((p) => p.id === pick) || pieces[0];
  const here = pieces.filter((p) => p.photo).length;
  if (!pieces.length) {
    return (
      <section className="jp-card">
        <h2>Papers</h2>
        <p>No photos. The papers are with finance.</p>
      </section>
    );
  }
  return (
    <section className="jp-card">
      <div className="jp-card-head">
        <h2>Papers</h2>
        <Pill tone={here === pieces.length ? "green" : "amber"}>
          {here === pieces.length ? (here === 2 ? "Both are here" : `All ${here} are here`) : `${here} of ${pieces.length} are here`}
        </Pill>
      </div>
      <Photo id={shown.photo} label={shown.label} empty={shown.sub} />
      <div className="jp-papers">
        {pieces.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`jp-paper${p.id === shown.id ? " active" : ""}`}
            aria-pressed={p.id === shown.id}
            onClick={() => setPick(p.id)}
          >
            <Thumb id={p.photo} />
            <span className="jp-paper-text">
              <strong>{p.label}</strong>
              <small>{p.sub}</small>
            </span>
            {p.amount === null ? null : <b>{plain(p.amount)}</b>}
          </button>
        ))}
      </div>
    </section>
  );
}

function compareRows({ job, papers }) {
  const read = papers.papers.job_card?.read_number;
  return [
    { key: "id", label: "Job ID (NO. in red)", value: job.reference, read, agrees: read && read === job.reference },
    { key: "total", label: "Total Amount", value: plain(job.total) },
    { key: "payment", label: "Payment box", value: PAYMENT_WORDS[job.payment_method] || job.payment_method || "Not set" },
    { key: "service", label: "Service box", value: job.service || "Not set" },
    { key: "car", label: "Car No", value: job.plate || "Not in the system" },
    { key: "sign", label: "Customer’s signature", value: job.signed_at ? `Signed ${when(job.signed_at)}` : job.has_signature ? "Signed in the app" : "Not signed in the app" },
    ...(papers.papers.card_slip?.photo_id ? [{ key: "slip", label: "Card slip amount", value: plain(job.total) }] : []),
  ];
}

function OriginalsTick({ data }) {
  const [save, { isLoading }] = useSetOriginalsMutation();
  return (
    <section className="jp-card">
      <Check
        checked={data.papers.originals_received}
        disabled={isLoading}
        onChange={(received) => save({ id: data.job.id, received })}
        label="Original papers received"
        hint="Tick when the technician hands them over"
      />
    </section>
  );
}

/** Papers finance has answered already: what was decided, by whom. */
function AcceptedView({ data, onNotice, audit, auditing }) {
  const { job, papers, accepted } = data;
  const [reopen, { isLoading }] = useReopenPapersMutation();
  const undo = async () => {
    try {
      await reopen(job.id).unwrap();
    } catch (err) {
      onNotice({ error: true, text: errorText(err) });
    }
  };
  const how = { office: "Handed in at the office", without: "Accepted without papers", checked: "Checked" }[accepted?.how] || "Accepted";
  return (
    <div className="jp-check-page">
      <PapersPanel job={job} papers={papers} />
      <div className="jp-column">
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>{how}</h2>
            {job.audited ? <Ok>Audited</Ok> : <Pill tone="amber">Not audited yet</Pill>}
          </div>
          <dl className="jp-lines">
            <div>
              <dt>By</dt>
              <dd>{`${accepted?.by || "Finance"}, ${when(accepted?.at)}`}</dd>
            </div>
            {accepted?.how === "without" ? (
              <>
                <div>
                  <dt>Missing</dt>
                  <dd>{accepted.missing.map((k) => PAPER_LABELS[k] || "Receipts").join(", ")}</dd>
                </div>
                <div>
                  <dt>Why</dt>
                  <dd>{`${WITHOUT_REASONS[accepted.reason]}. ${accepted.note}`}</dd>
                </div>
              </>
            ) : null}
            {papers.receipts.map((r) => (
              <div key={r.client_id}>
                <dt>
                  {`${KIND_LABELS[r.kind]} receipt · ${PAID_WITH[r.paid_with]}`}
                  {r.shop ? ` · ${r.shop}` : ""}
                </dt>
                <dd>{plain(r.total)}</dd>
              </div>
            ))}
            {data.tip ? (
              <div>
                <dt>Tip</dt>
                <dd>{plain(data.tip)}</dd>
              </div>
            ) : null}
            {data.old_battery ? (
              <div>
                <dt>Old battery</dt>
                <dd>{data.old_battery === "returned" ? "Came back" : "Did not come back"}</dd>
              </div>
            ) : null}
          </dl>
          <div className="settlement-modal-actions" style={{ flexWrap: "wrap" }}>
            {!job.audited && !papers.receipts.length ? (
              <button type="button" className="settlement-secondary-btn" disabled={isLoading} onClick={undo}>
                Take the answer back
              </button>
            ) : null}
            <Link to={`/jobs/${job.id}`} className="settlement-secondary-btn">
              Open the job
            </Link>
            {!job.audited ? (
              <button type="button" className="jp-btn" disabled={auditing} onClick={audit}>
                {auditing ? "Auditing…" : "Audit and next"}
              </button>
            ) : null}
          </div>
        </section>
        <OriginalsTick data={data} />
      </div>
    </div>
  );
}

function CheckForm({ data, onDone, onSendBack, busy, form }) {
  const { job, papers } = data;
  const { ticks, setTicks, receipts, setReceipts, lot, setLot, tip, setTip, oldBattery, setOldBattery, originals, setOriginals } = form;
  const rows = compareRows(data);
  const fromVan = job.question === "battery" && papers.battery_from === "van" && !receipts.some((r) => r.kind === "battery");
  const picked = data.van_batteries.find((l) => l.id === lot);
  const sums = sumsOf({
    job,
    billLines: data.bill_lines,
    extraCosts: data.extra_costs || 0,
    receipts,
    lot: picked,
    lotTarget: data.battery_cost_on || "extra",
  });
  const all = rows.every((r) => r.agrees || ticks[r.key]);
  return (
    <div className="jp-column">
      {fromVan ? (
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>Which battery from the van?</h2>
            <Pill tone="blue">Technician tapped “From my van”</Pill>
          </div>
          {data.van_batteries.length ? null : (
            <p style={{ marginBottom: 10 }}>
              No battery is counted in this van. <Link to="/job-submissions/van-batteries" className="money-link">Add them first</Link>, or choose the last line.
            </p>
          )}
          <LotPicker lots={data.van_batteries} value={lot} onChange={setLot} skip />
          {picked ? (
            <p className="jp-hint">
              The money was already counted{picked.receipt_no ? ` on receipt ${picked.receipt_no}` : ""}. This only sets the cost of the job.
            </p>
          ) : null}
          {!receipts.length ? <Sums {...sums} /> : null}
        </section>
      ) : null}
      <section className="jp-card">
        <div className="jp-card-head">
          <h2>Compare with the job card and invoice</h2>
          {all ? null : (
            <button type="button" className="mr-link-btn" onClick={() => setTicks(Object.fromEntries(rows.map((r) => [r.key, true])))}>
              All of it agrees
            </button>
          )}
        </div>
        <table className="jp-compare">
          <thead>
            <tr>
              <th aria-label="What" />
              <th>In the system</th>
              <th>The papers agree</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td>{row.label}</td>
                <td>{row.value}</td>
                <td>
                  {row.agrees ? (
                    <Pill tone="green">Read by the app</Pill>
                  ) : (
                    <input
                      type="checkbox"
                      aria-label={`${row.label}: the papers agree`}
                      checked={Boolean(ticks[row.key])}
                      onChange={(e) => setTicks({ ...ticks, [row.key]: e.target.checked })}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows[0].read && !rows[0].agrees ? <p className="jp-bad">The app read {rows[0].read} on the card. Look at the red number.</p> : null}
        <p className="jp-hint">
          Something is different?{" "}
          <button type="button" className="mr-link-btn" onClick={onSendBack}>
            Send the paper back
          </button>{" "}
          or <Link to={`/jobs/${job.id}`} className="money-link">correct the job</Link>.
        </p>
      </section>
      {receipts.length ? (
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>Costs</h2>
            <Pill tone="blue">Money: the technician tapped it</Pill>
          </div>
          {receipts.map((receipt, i) => (
            <ReceiptEditor
              key={receipt.client_id}
              receipt={receipt}
              billLines={data.bill_lines}
              requests={data.money_requests}
              onChange={(next) => setReceipts(receipts.map((r, k) => (k === i ? next : r)))}
            />
          ))}
          <Sums {...sums} />
        </section>
      ) : fromVan ? null : (
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>Costs</h2>
            <Pill>Nothing was bought for this job</Pill>
          </div>
          <Sums {...sums} />
        </section>
      )}
      <section className="jp-card">
        <div className="jp-card-head">
          <h2>Also on the job card</h2>
        </div>
        <div className="jp-grid jp-grid--2">
          <Field label={`Tip (${cur()})`}>
            <input inputMode="decimal" placeholder="0" value={tip} onChange={(e) => setTip(e.target.value)} />
          </Field>
          {job.question === "battery" ? (
            <Field label="Old battery">
              <select value={oldBattery} onChange={(e) => setOldBattery(e.target.value)}>
                <option value="">Not said</option>
                <option value="returned">Came back</option>
                <option value="not_returned">Did not come back</option>
              </select>
            </Field>
          ) : null}
        </div>
        <p className="jp-hint">
          The tip goes into the settlement by itself.
          {job.question === "battery" ? " “No Scrap Battery” ticked on the card means the old battery did not come back." : ""}
        </p>
      </section>
      <section className="jp-card">
        <Check
          checked={originals}
          onChange={setOriginals}
          label="Original papers received"
          hint="Tick when the technician hands them over"
        />
      </section>
      <div className="settlement-modal-actions" style={{ marginTop: 0 }}>
        <button type="button" className="jp-btn" disabled={busy || !onDone} onClick={onDone || undefined}>
          {busy ? "Saving…" : "Audit and next"}
        </button>
      </div>
    </div>
  );
}

function CheckPage({ data, refetch, notice, setNotice }) {
  const navigate = useNavigate();
  const { job, papers, technician } = data;
  const { data: settings } = useGetPapersSettingsQuery();
  const [dialog, setDialog] = useState("");
  const [ticks, setTicks] = useState({});
  const [receipts, setReceipts] = useState(() => papers.receipts.map((r) => editable(r, data.cost_suggestions[r.client_id])));
  const [lot, setLot] = useState(data.van_batteries.length === 1 ? data.van_batteries[0].id : "");
  const [tip, setTip] = useState(data.tip ? String(data.tip) : "");
  const [oldBattery, setOldBattery] = useState(data.old_battery || "");
  const [originals, setOriginals] = useState(papers.originals_received);
  const [accept, { isLoading: accepting }] = useAcceptPapersMutation();
  const [auditJob, { isLoading: auditing }] = useAuditJobMutation();

  const accepted = papers.status === "accepted";
  const submitted = papers.status === "submitted";
  const waitingDays = Math.max(0, Math.floor((Date.now() - new Date(job.completed_at)) / 86400000));
  const sub = [
    job.service,
    technician.name,
    ORIGINS[job.origin],
    `Completed ${when(job.completed_at)}`,
    submitted || (accepted && papers.submitted_at) ? `Submitted ${when(papers.submitted_at)}` : accepted ? null : `Not submitted, ${waitingText(waitingDays).toLowerCase()}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const next = (note = null) => {
    if (data.next_job_id) navigate(`/job-submissions/${data.next_job_id}`, { state: { notice: note } });
    else navigate("/job-submissions");
  };
  const audit = async () => {
    try {
      await auditJob({ id: job.id }).unwrap();
      next({ text: `Job ${job.reference} is audited.` });
    } catch (err) {
      setNotice({ error: true, text: `The papers are accepted, but the audit did not go through: ${errorText(err)}` });
      refetch();
    }
  };
  const acceptAndAudit = async () => {
    setNotice(null);
    let done;
    try {
      done = await accept({
        id: job.id,
        receipts: receipts.map(receiptBody),
        tip: tip.trim() === "" ? 0 : amountFrom(tip, { zero: true }),
        old_battery: oldBattery,
        originals_received: originals,
        revision: papers.revision,
        ...(lot === "skip" ? { van_lot_skip: true } : lot ? { van_lot_id: lot } : {}),
      }).unwrap();
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
      if (err?.data?.code === "CHANGED") refetch();
      return;
    }
    if (done.warnings?.length || lot === "skip") {
      // Finance has something to put right first, so the audit waits for them.
      setNotice({
        error: true,
        text: `The papers are accepted. ${lot === "skip" ? "Add the battery cost on the job page. " : ""}${(done.warnings || []).join(" ")} Then audit the job.`,
      });
      return;
    }
    await audit();
  };

  // A receipt that looks like one already here is answered first.
  const open = submitted
    ? receipts.find((r) => !r.same_receipt_note && !r.shared_with_job && data.same_receipts[r.client_id]?.length)
    : null;
  if (open) {
    const rows = data.same_receipts[open.client_id];
    const same = rows.find((r) => r.counted) || rows[0];
    return (
      <SameReceipt
        key={open.client_id}
        job={job}
        technician={`The technician is ${technician.name}.`}
        receipt={open.sent}
        same={same}
        back={back}
        sub={`Job ${job.reference}, ${job.service} · ${technician.name} · Submitted ${when(papers.submitted_at)}`}
        onAnswer={({ note, share, amount }) =>
          setReceipts(
            receipts.map((r) =>
              r.client_id === open.client_id
                ? { ...r, same_receipt_note: note || (share ? `One receipt for this job and job ${same.job_reference}` : ""), shared_with_job: share || "", ...(share ? { total: String(amount) } : {}) }
                : r
            )
          )
        }
        onSentBack={() => next({ text: `The receipt of job ${job.reference} went back to ${technician.name}.` })}
      />
    );
  }

  const rows = compareRows(data);
  const fromVan = job.question === "battery" && papers.battery_from === "van" && !receipts.some((r) => r.kind === "battery");
  const ready =
    submitted &&
    rows.every((r) => r.agrees || ticks[r.key]) &&
    receipts.every((r) => amountFrom(r.total) !== null) &&
    (tip.trim() === "" || amountFrom(tip, { zero: true }) !== null) &&
    (!fromVan || Boolean(lot));
  const busy = accepting || auditing;

  return (
    <div className="money-page jp-page">
      <PageHead title={`Job ${job.reference}`} sub={sub} back={back}>
        {submitted ? (
          <>
            <button type="button" className="settlement-secondary-btn" onClick={() => setDialog("back")}>
              Send a paper back
            </button>
            <button type="button" className="jp-btn" disabled={!ready || busy} onClick={acceptAndAudit}>
              {busy ? "Saving…" : "Audit and next"}
            </button>
          </>
        ) : accepted ? null : (
          <button type="button" className="jp-btn" disabled>
            Audit opens when the papers are in
          </button>
        )}
      </PageHead>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {accepted ? (
        <AcceptedView data={data} onNotice={setNotice} audit={audit} auditing={auditing} />
      ) : submitted ? (
        <div className="jp-check-page">
          <PapersPanel job={job} papers={papers} />
          <CheckForm
            data={data}
            busy={busy}
            onDone={ready ? acceptAndAudit : null}
            onSendBack={() => setDialog("back")}
            form={{ ticks, setTicks, receipts, setReceipts, lot, setLot, tip, setTip, oldBattery, setOldBattery, originals, setOriginals }}
          />
        </div>
      ) : (
        <OfficeHandIn
          data={{ ...data, waiting_days: waitingDays }}
          office={settings?.settings?.office !== false}
          onNotice={setNotice}
          onWithout={() => setDialog("without")}
          onDone={(done) =>
            setNotice({
              error: Boolean(done.warnings?.length),
              text: done.warnings?.length ? done.warnings.join(" ") : "Saved. The job counts as submitted, and you can audit it now.",
            })
          }
        />
      )}
      {dialog === "back" ? (
        <SendBackDialog
          job={job}
          papers={papers}
          onClose={() => setDialog("")}
          onDone={() => next({ text: `A paper of job ${job.reference} went back to ${technician.name}.` })}
        />
      ) : null}
      {dialog === "without" ? (
        <WithoutPapersDialog
          row={data}
          technician={technician.name}
          onClose={() => setDialog("")}
          onDone={() => {
            setDialog("");
            setNotice({ text: "Accepted without papers. You can audit the job now." });
          }}
        />
      ) : null}
    </div>
  );
}

function JobCheck() {
  const { id } = useParams();
  const location = useLocation();
  // Kept here: the page below starts again when the papers change.
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    setNotice(location.state?.notice || null);
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = useGetPaperJobQuery(id, { refetchOnMountOrArgChange: true });
  // A new state of the papers starts the page again; typing is never mixed
  // with what the technician just changed.
  const key = useMemo(() => `${id}-${query.data?.papers?.revision}-${query.data?.papers?.status}`, [id, query.data]);
  useEffect(() => {
    document.querySelector(".admin-layout-main")?.scrollTo?.(0, 0);
    window.scrollTo(0, 0);
  }, [id]);
  const fresh = query.currentData ? query : { ...query, data: undefined };
  return (
    <Loaded query={fresh}>
      {(data) => <CheckPage key={key} data={data} refetch={query.refetch} notice={notice} setNotice={setNotice} />}
    </Loaded>
  );
}

export default JobCheck;
