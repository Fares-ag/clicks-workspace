import React, { useState } from "react";
import { useSendPapersBackMutation } from "../../store/papersApi";
import { cur } from "../../utils/market";
import { Banner, Choices, Field, PageHead, Photo, Pill, Warning } from "./parts.jsx";
import { amountFrom, dayText, errorText, plain, shortDay } from "./papersUi";

const WHY = {
  same_photo: "The photo is the same.",
  same_number: "Same number and same total.",
  same_day_and_shop: "Same shop, same day and same total.",
};

function Facts({ receipt }) {
  return (
    <dl className="jp-lines">
      <div>
        <dt>Shop</dt>
        <dd>{receipt.shop || "Not read"}</dd>
      </div>
      <div>
        <dt>Receipt number</dt>
        <dd>{receipt.receipt_no || "Not read"}</dd>
      </div>
      <div>
        <dt>Date on it</dt>
        <dd>{receipt.date ? dayText(receipt.date) : "Not read"}</dd>
      </div>
      <div>
        <dt>Total</dt>
        <dd>{plain(receipt.total)}</dd>
      </div>
    </dl>
  );
}

/**
 * The same receipt on two jobs, side by side. `onAnswer({ note })` counts it
 * as a different one; `onAnswer({ share, amount })` shares it with the job
 * that counted it; sending it back is done here.
 */
export default function SameReceipt({ job, technician, receipt, same, sub, back, sendBack, onAnswer, onSentBack }) {
  const shareable = Boolean(job) && same.where === "job" && same.counted;
  const [pick, setPick] = useState("same");
  const [note, setNote] = useState("");
  const [part, setPart] = useState("");
  const [error, setError] = useState("");
  const [sendPapersBack, { isLoading }] = useSendPapersBackMutation();
  const otherName = same.where === "job" ? `job ${same.job_reference}` : "a van receipt";
  const amount = amountFrom(part);
  const ready = pick === "same" || (pick === "different" ? note.trim().length >= 3 : amount !== null && amount < receipt.total);
  const save = async () => {
    setError("");
    if (pick === "different") return onAnswer({ note: note.trim() });
    if (pick === "share") return onAnswer({ share: same.job_id, amount, note: note.trim() });
    try {
      if (sendBack) await sendBack({ reason: "same_receipt", note: note.trim() });
      else {
        await sendPapersBack({
          id: job.id,
          receipts: [{ client_id: receipt.client_id, reason: "same_receipt", note: note.trim() }],
        }).unwrap();
      }
      return onSentBack();
    } catch (err) {
      return setError(errorText(err));
    }
  };
  return (
    <div className="money-page jp-page">
      <PageHead title="Is this the same receipt?" sub={sub} back={back} />
      <Banner tone="red" icon={<Warning />}>
        <strong>This receipt is already on {otherName}.</strong> {WHY[same.reason]}
      </Banner>
      <div className="jp-check-page jp-check-page--three">
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>{job ? `Job ${job.reference}, new` : "This one, new"}</h2>
            <Pill tone="amber">Not counted yet</Pill>
          </div>
          <Photo id={receipt.photo_id} label="The new receipt" />
          <Facts receipt={receipt} />
        </section>
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>{`${same.where === "job" ? `Job ${same.job_reference}` : "Van receipt"}, ${shortDay(same.at)}`}</h2>
            {same.counted ? <Pill tone="green">Counted, {plain(same.receipt.total)}</Pill> : <Pill>Not counted</Pill>}
          </div>
          <Photo id={same.receipt.photo_id} label="The receipt that was here before" />
          <Facts receipt={same.receipt} />
        </section>
        <section className="jp-card jp-stack">
          <h2>What do you want to do?</h2>
          <Choices
            name="same"
            value={pick}
            onChange={setPick}
            options={[
              { value: "same", label: "Same receipt, don’t count it", hint: "The technician is asked for the right one" },
              ...(shareable
                ? [{ value: "share", label: "One receipt for both jobs", hint: `You share the ${plain(receipt.total)} between them` }]
                : []),
              {
                value: "different",
                label: "A different receipt, count it",
                hint: `You write why, and it stays ${job ? "on the job" : "with the receipt"}`,
              },
            ]}
          />
          {pick === "share" ? (
            <Field
              label={`Part for job ${job.reference} (${cur()})`}
              hint={
                amount !== null && amount < receipt.total
                  ? `${plain(receipt.total - amount)} stays on job ${same.job_reference}. The money is counted once.`
                  : `Less than ${plain(receipt.total)}.`
              }
            >
              <input inputMode="decimal" value={part} onChange={(e) => setPart(e.target.value)} />
            </Field>
          ) : null}
          <Field label={pick === "different" ? "Why it is different (needed)" : "Note"}>
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          {error ? <p className="settlement-form-error" role="alert">{error}</p> : null}
          <div className="settlement-modal-actions" style={{ marginTop: 0 }}>
            <button type="button" className="jp-btn" disabled={!ready || isLoading} onClick={save}>
              {isLoading ? "Saving…" : "Save"}
            </button>
          </div>
          <p className="jp-hint" style={{ marginTop: 0 }}>{technician}</p>
        </section>
      </div>
    </div>
  );
}
