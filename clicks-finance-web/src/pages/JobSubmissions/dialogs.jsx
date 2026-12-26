import React, { useState } from "react";
import { useAcceptPapersMutation, useSendPapersBackMutation } from "../../store/papersApi";
import { Check, Choices, Dialog, Field, TheySee } from "./parts.jsx";
import {
  KIND_LABELS,
  PAPER_LABELS,
  PAYMENT_WORDS,
  RECEIPT_REASONS,
  SEND_BACK_REASONS,
  WITHOUT_REASONS,
  errorText,
  plain,
  reasonSentence,
} from "./papersUi";

const optionsOf = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** What the technician sent that can go back: papers with a photo, and receipts. */
function sentPieces(papers) {
  return [
    ...Object.entries(papers.papers)
      .filter(([, p]) => p?.photo_id)
      .map(([key]) => ({ id: key, label: PAPER_LABELS[key], receipt: false })),
    ...papers.receipts.map((r) => ({
      id: r.client_id,
      label: `${KIND_LABELS[r.kind]} receipt, ${plain(r.total)}`,
      receipt: true,
    })),
  ];
}

export function SendBackDialog({ job, papers, start = "", onClose, onDone }) {
  const pieces = sentPieces(papers);
  const [pick, setPick] = useState(start || pieces[0]?.id || "");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [sendBack, { isLoading }] = useSendPapersBackMutation();
  const piece = pieces.find((p) => p.id === pick);
  const submit = async () => {
    setError("");
    try {
      const row = { reason, note: note.trim() };
      await sendBack({
        id: job.id,
        ...(piece.receipt ? { receipts: [{ client_id: pick, ...row }] } : { papers: [{ key: pick, ...row }] }),
      }).unwrap();
      onDone();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog
      title="Send a paper back"
      sub={`Job ${job.reference}. The technician takes a new photo of this one only.`}
      busy={isLoading}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Send it back"
      submitDisabled={!piece || !reason}
      error={error}
    >
      <p className="jp-label">Which one?</p>
      <Choices
        name="piece"
        value={pick}
        onChange={(next) => {
          setPick(next);
          setReason("");
        }}
        options={pieces.map((p) => ({ value: p.id, label: p.label }))}
      />
      <p className="jp-label">What is wrong?</p>
      <Choices
        name="reason"
        value={reason}
        onChange={setReason}
        options={optionsOf(piece?.receipt ? RECEIPT_REASONS : SEND_BACK_REASONS)}
      />
      <Field label="Note (optional)">
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {reason ? (
        <TheySee>
          Take the {piece?.receipt ? "receipt" : piece?.label.toLowerCase()} again. {reasonSentence(reason)} {note.trim()}
        </TheySee>
      ) : null}
    </Dialog>
  );
}

/** A lost or missing paper: the reason and finance's name stay on the job. */
export function WithoutPapersDialog({ row, technician, onClose, onDone }) {
  const { job, papers } = row;
  const keys = ["job_card", "invoice", ...(job.needs_card_slip ? ["card_slip"] : [])];
  const stateOf = (key) => {
    const paper = papers.papers[key];
    if (paper?.sent_back) return `Sent back, ${SEND_BACK_REASONS[paper.sent_back.reason]?.toLowerCase() || "again"}`;
    if (paper?.photo_id) return "It is here";
    if (paper?.missing) return "The technician says it is lost";
    return "Not sent";
  };
  const receiptDue = papers.still_due.some((k) => ["receipt", "receipt_again", "question"].includes(k));
  const pieces = [
    ...keys.map((key) => ({ key, label: PAPER_LABELS[key], state: stateOf(key), here: stateOf(key) === "It is here" })),
    ...(receiptDue ? [{ key: "receipts", label: "Receipts", state: "Not sent", here: false }] : []),
  ];
  const [missing, setMissing] = useState(pieces.filter((p) => !p.here && p.key !== "receipts").map((p) => p.key));
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [accept, { isLoading }] = useAcceptPapersMutation();
  const submit = async () => {
    setError("");
    try {
      const done = await accept({ id: job.id, how: "without", missing, reason, note: note.trim(), revision: papers.revision }).unwrap();
      onDone(done);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog
      title="Accept without papers"
      sub={[`Job ${job.reference}, ${job.service}`, technician, `${plain(job.total)} ${(PAYMENT_WORDS[job.payment_method] || "").toLowerCase()}`]
        .filter(Boolean)
        .join(" · ")}
      busy={isLoading}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Accept without it"
      submitDisabled={!missing.length || !reason || note.trim().length < 3}
      error={error}
    >
      <p className="jp-label">What is missing?</p>
      <div className="jp-stack">
        {pieces.map((p) => (
          <Check
            key={p.key}
            boxed
            checked={missing.includes(p.key)}
            onChange={(on) => setMissing(on ? [...missing, p.key] : missing.filter((k) => k !== p.key))}
            label={p.label}
            hint={p.state}
          />
        ))}
      </div>
      <p className="jp-label">Why?</p>
      <Choices name="why" value={reason} onChange={setReason} options={optionsOf(WITHOUT_REASONS)} />
      <Field label="Note (needed)">
        <input value={note} maxLength={600} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className="jp-hint">Your name, the date and the reason stay on the job.</p>
    </Dialog>
  );
}
