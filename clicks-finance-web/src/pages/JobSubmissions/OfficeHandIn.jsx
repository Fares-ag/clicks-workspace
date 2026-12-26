import React, { useState } from "react";
import { Link } from "react-router-dom";
import { useAcceptPapersMutation, useAddOfficeScanMutation, useRemindTechnicianMutation } from "../../store/papersApi";
import { cur } from "../../utils/market";
import { qatarToday } from "../Jobs/jobFilters";
import { Camera, Check, Field, Pill } from "./parts.jsx";
import { LotPicker, ReceiptEditor, blankReceipt, editable, receiptBody } from "./receipts.jsx";
import { PAPER_LABELS, amountFrom, errorText, papersText, plural, shrinkPhoto, waitingText } from "./papersUi";

/** The technician brought the papers to the office: tick them and it is done. */
export default function OfficeHandIn({ data, office, onDone, onWithout, onNotice }) {
  const { job, papers, technician } = data;
  const paperKeys = ["job_card", "invoice", ...(job.needs_card_slip ? ["card_slip"] : [])];
  const [ticked, setTicked] = useState(() => paperKeys.filter((key) => papers.papers[key]?.photo_id));
  const [receipts, setReceipts] = useState(() =>
    papers.receipts.map((r) => editable(r, data.cost_suggestions[r.client_id]))
  );
  const [nothing, setNothing] = useState(papers.bought === "no");
  const [fromVan, setFromVan] = useState(papers.battery_from === "van");
  const [lot, setLot] = useState("");
  const [cardNumber, setCardNumber] = useState(job.has_reference ? job.reference : "");
  const [cardTotal, setCardTotal] = useState("");
  const [day, setDay] = useState(qatarToday());
  const [scans, setScans] = useState([]);
  const [error, setError] = useState("");
  const [accept, { isLoading: saving }] = useAcceptPapersMutation();
  const [addScan, { isLoading: scanning }] = useAddOfficeScanMutation();
  const [remind, { isLoading: reminding }] = useRemindTechnicianMutation();

  const HINTS = {
    job_card: "Signed by the customer",
    invoice: "The copy from the technician’s book",
    card_slip: "From the card machine",
  };
  const tick = (key) => (on) => setTicked(on ? [...ticked, key] : ticked.filter((k) => k !== key));
  const answered = nothing || receipts.length > 0 || (fromVan && lot);
  const ready =
    paperKeys.every((key) => ticked.includes(key)) &&
    answered &&
    receipts.every((r) => amountFrom(r.total) !== null) &&
    (cardTotal === "" || amountFrom(cardTotal, { zero: true }) !== null);
  const typedTotal = amountFrom(cardTotal, { zero: true });

  const pickScan = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    const kind = paperKeys.find((key) => !scans.some((s) => s.kind === key)) || "job_card";
    try {
      const { photo } = await addScan({ id: job.id, kind, file: await shrinkPhoto(file) }).unwrap();
      setScans([...scans, { id: photo.id, kind, name: file.name }]);
    } catch (err) {
      setError(err?.data ? errorText(err) : "That file is not a photo. Choose a photo or a scan saved as a picture.");
    }
  };

  const save = async () => {
    setError("");
    try {
      const done = await accept({
        id: job.id,
        how: "office",
        handed_in: [...ticked, ...(receipts.length ? ["receipts"] : [])],
        card_number: cardNumber.trim(),
        card_total: cardTotal === "" ? "" : typedTotal,
        received_on: day,
        receipts: receipts.map(receiptBody),
        photos: Object.fromEntries(scans.map((s) => [s.kind, s.id])),
        ...(fromVan && lot && lot !== "skip" ? { van_lot_id: lot } : {}),
        revision: papers.revision,
      }).unwrap();
      onDone(done);
    } catch (err) {
      const same = err?.data?.code === "SAME_RECEIPT" ? err.data.same?.[0] : null;
      setError(
        same
          ? `This receipt is already on ${same.where === "job" ? `job ${same.job_reference}` : "a van receipt"}. Take it off here, or ask the technician for the right one.`
          : errorText(err)
      );
    }
  };

  const sendReminder = async () => {
    try {
      await remind(job.id).unwrap();
      onNotice({ text: `${technician.name} was reminded.` });
    } catch (err) {
      onNotice({ error: true, text: errorText(err) });
    }
  };

  const side = (
    <div className="jp-column">
      <section className="jp-card">
        <div className="jp-card-head">
          <h2>Sent in the app</h2>
          <Pill tone={papers.status === "sent_back" ? "amber" : "grey"}>{papersText(data)}</Pill>
        </div>
        <p>{papers.status === "sent_back" ? "The technician was asked for a new photo." : waitingText(data.waiting_days || 0)}</p>
        <div className="settlement-modal-actions" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <button type="button" className="settlement-secondary-btn" disabled={reminding} onClick={sendReminder}>
            Remind {technician.name}
          </button>
          <button type="button" className="settlement-secondary-btn" onClick={onWithout}>
            Accept without papers
          </button>
        </div>
      </section>
      {office ? (
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>After you save</h2>
          </div>
          <ol className="jp-steps">
            <li>The job counts as submitted, and the audit opens.</li>
            <li>The originals are marked as received.</li>
            <li>The technician sees “Handed in at the office” in the app and gets no more reminders.</li>
          </ol>
        </section>
      ) : null}
    </div>
  );
  if (!office) return side;

  return (
    <div className="jp-check-page">
      <section className="jp-card jp-stack">
        <div>
          <h2>Papers handed in at the office</h2>
          <p>Tick what the technician gave you.</p>
        </div>
        {paperKeys.map((key) => (
          <Check key={key} boxed checked={ticked.includes(key)} onChange={tick(key)} label={PAPER_LABELS[key]} hint={HINTS[key]} />
        ))}
        {job.question === "battery" ? (
          <Check
            boxed
            checked={fromVan}
            onChange={(on) => {
              setFromVan(on);
              if (on) {
                setNothing(false);
                setReceipts([]);
              }
            }}
            label="The battery came from the van"
            hint="No receipt to wait for"
          />
        ) : null}
        {fromVan ? <LotPicker lots={data.van_batteries} value={lot} onChange={setLot} skip /> : null}
        <Check
          boxed
          checked={receipts.length > 0}
          onChange={(on) => {
            setReceipts(on ? [{ ...blankReceipt(), kind: job.question === "battery" ? "battery" : job.question === "fuel" ? "fuel" : "other" }] : []);
            if (on) {
              setNothing(false);
              setFromVan(false);
            }
          }}
          label="Receipts"
          hint="Battery, fuel, parts or anything else bought for this job"
        />
        {receipts.length ? (
          <div className="jp-lines--boxed" style={{ padding: 14 }}>
            {receipts.map((receipt, i) => (
              <ReceiptEditor
                key={receipt.client_id}
                receipt={receipt}
                billLines={data.bill_lines}
                requests={data.money_requests}
                onChange={(next) => setReceipts(receipts.map((r, k) => (k === i ? next : r)))}
                onRemove={receipt.sent.photo_id ? null : () => setReceipts(receipts.filter((_, k) => k !== i))}
              />
            ))}
            <button type="button" className="mr-link-btn" style={{ marginTop: 12 }} onClick={() => setReceipts([...receipts, blankReceipt()])}>
              Add another receipt
            </button>
          </div>
        ) : null}
        <Check
          boxed
          checked={nothing}
          onChange={(on) => {
            setNothing(on);
            if (on) {
              setReceipts([]);
              setFromVan(false);
            }
          }}
          label="Nothing was bought for this job"
          hint="No receipts to wait for"
        />
        <div className="jp-grid jp-grid--3">
          <Field label="NO. on the job card">
            <input inputMode="numeric" value={cardNumber} maxLength={40} onChange={(e) => setCardNumber(e.target.value)} />
          </Field>
          <Field label={`Total on the job card (${cur()})`}>
            <input inputMode="decimal" value={cardTotal} onChange={(e) => setCardTotal(e.target.value)} />
          </Field>
          <Field label="Received on">
            <input type="date" value={day} max={qatarToday()} onChange={(e) => setDay(e.target.value)} />
          </Field>
        </div>
        {job.has_reference && cardNumber.trim() && cardNumber.trim() !== job.reference ? (
          <p className="jp-bad">The job in the system is {job.reference}. Correct the Job ID on the job page if the card is right.</p>
        ) : null}
        {typedTotal !== null && typedTotal !== job.total ? (
          <p className="jp-bad">The system says {job.total.toFixed(2)}. Correct the price on the job page if the card is right.</p>
        ) : null}
        {scans.map((scan, i) => (
          <div key={scan.id} className="jp-grid jp-grid--2">
            <Field label={scan.name}>
              <select
                value={scan.kind}
                onChange={(e) => setScans(scans.map((s, k) => (k === i ? { ...s, kind: e.target.value } : s)))}
              >
                {paperKeys.map((key) => (
                  <option key={key} value={key}>
                    {PAPER_LABELS[key]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        ))}
        <label className="jp-scan">
          <Camera />
          {scanning ? "Adding…" : scans.length ? `Add another (${plural(scans.length, "scan")} added)` : "Add a photo or scan (optional)"}
          <input type="file" accept="image/*" disabled={scanning} onChange={pickScan} />
        </label>
        {!answered ? <p className="jp-hint">Say what was bought, or tick “Nothing was bought for this job”.</p> : null}
        {error ? <p className="settlement-form-error" role="alert">{error}</p> : null}
        <div className="settlement-modal-actions" style={{ marginTop: 0 }}>
          <Link to="/job-submissions" className="settlement-secondary-btn">
            Cancel
          </Link>
          <button type="button" className="jp-btn" disabled={!ready || saving} onClick={save}>
            {saving ? "Saving…" : "Save as handed in"}
          </button>
        </div>
      </section>
      {side}
    </div>
  );
}
