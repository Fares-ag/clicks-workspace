import React, { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  useCountVanReceiptMutation,
  useGetVanReceiptQuery,
  useSendVanReceiptBackMutation,
} from "../../store/papersApi";
import { Check, Choices, Cross, Dialog, Field, Loaded, Notice, Ok, PageHead, Photo, Pill, TheySee } from "./parts.jsx";
import { RequestSelect } from "./receipts.jsx";
import SameReceipt from "./SameReceipt.jsx";
import {
  KIND_LABELS,
  PAID_WITH,
  RECEIPT_REASONS,
  VAN_KINDS,
  amountFrom,
  dayText,
  errorText,
  plain,
  plural,
  reasonSentence,
  when,
} from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

const LIST = "/job-submissions/van-receipts";
const back = (
  <Link to={LIST} className="jp-back">
    ← Van receipts
  </Link>
);
const wholeNumber = (text) => (/^\d{1,3}$/.test(String(text).trim()) && Number(text) > 0 ? Number(text) : null);
const lineTotal = (line) => {
  const [n, price] = [wholeNumber(line.quantity), amountFrom(line.unit_cost, { zero: true })];
  return n === null || price === null ? null : Math.round(n * price * 100) / 100;
};

function BackDialog({ receipt, sendBack, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await sendBack({ reason, note: note.trim() });
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Send this receipt back"
      sub={`${receipt.technician.name} · ${KIND_LABELS[receipt.kind]}, ${plain(receipt.total)}`}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Send it back"
      submitDisabled={!reason}
      error={error}
    >
      <p className="jp-label">What is wrong?</p>
      <Choices
        name="reason"
        value={reason}
        onChange={setReason}
        options={Object.entries(RECEIPT_REASONS).map(([value, label]) => ({ value, label }))}
      />
      <Field label="Note (optional)">
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {reason ? <TheySee>Take the receipt again. {reasonSentence(reason)} {note.trim()}</TheySee> : null}
    </Dialog>
  );
}

function CountedReceipt({ receipt }) {
  return (
    <div className="jp-column">
      <section className="jp-card">
        <div className="jp-card-head">
          <h2>{KIND_LABELS[receipt.kind]}</h2>
          {receipt.status === "counted" ? <Ok>Counted</Ok> : <Pill tone="amber">Sent back</Pill>}
        </div>
        <dl className="jp-lines">
          {receipt.lines.map((l) => (
            <div key={`${l.size}-${l.unit_cost}`}>
              <dt>{`${l.size} · ${l.quantity} at ${plain(l.unit_cost)}`}</dt>
              <dd>{plain(l.quantity * l.unit_cost)}</dd>
            </div>
          ))}
          <div>
            <dt><strong>Total</strong></dt>
            <dd>{plain(receipt.total)}</dd>
          </div>
          <div>
            <dt>Shop</dt>
            <dd>{receipt.shop || "—"}</dd>
          </div>
          <div>
            <dt>Receipt</dt>
            <dd>{[receipt.receipt_no, receipt.date ? dayText(receipt.date) : ""].filter(Boolean).join(", ") || "—"}</dd>
          </div>
          <div>
            <dt>Paid with</dt>
            <dd>{[PAID_WITH[receipt.paid_with], receipt.money_request?.label].filter(Boolean).join(", ")}</dd>
          </div>
          {receipt.settlement ? (
            <div>
              <dt>Settlement</dt>
              <dd>{receipt.settlement.number ? `#${receipt.settlement.number}` : "Goes into the next one"}</dd>
            </div>
          ) : null}
          {receipt.counted_by ? (
            <div>
              <dt>Counted by</dt>
              <dd>{`${receipt.counted_by}, ${when(receipt.counted_at)}`}</dd>
            </div>
          ) : null}
          {receipt.sent_back ? (
            <div>
              <dt>Sent back</dt>
              <dd>{[RECEIPT_REASONS[receipt.sent_back.reason], receipt.sent_back.note].filter(Boolean).join(". ")}</dd>
            </div>
          ) : null}
        </dl>
      </section>
    </div>
  );
}

function VanReceiptPage({ data, refetch }) {
  const navigate = useNavigate();
  const { receipt } = data;
  const [notice, setNotice] = useState(null);
  const [dialog, setDialog] = useState(false);
  const [kind, setKind] = useState(receipt.kind);
  const [total, setTotal] = useState(String(receipt.total));
  const [shop, setShop] = useState(receipt.shop);
  const [number, setNumber] = useState(receipt.receipt_no);
  const [day, setDay] = useState(receipt.date);
  const [paidWith, setPaidWith] = useState(receipt.paid_with);
  const [request, setRequest] = useState("");
  const [original, setOriginal] = useState(false);
  const [sameNote, setSameNote] = useState("");
  const [lines, setLines] = useState(() =>
    receipt.lines.length
      ? receipt.lines.map((l) => ({ size: l.size, quantity: String(l.quantity), unit_cost: String(l.unit_cost) }))
      : [{ size: "", quantity: "", unit_cost: "" }]
  );
  const [count, { isLoading }] = useCountVanReceiptMutation();
  const [sendBackMutation] = useSendVanReceiptBackMutation();
  const sendBack = (body) => sendBackMutation({ id: receipt.id, ...body }).unwrap();

  const head = `Van receipt, ${receipt.technician.name}`;
  const sub = `Sent ${when(receipt.sent_at)} · ${receipt.total_source === "read" ? "Total confirmed by the technician" : "Total typed by the technician"}`;
  if (receipt.status === "waiting" && data.same_receipts.length && !sameNote) {
    return (
      <SameReceipt
        technician={`The technician is ${receipt.technician.name}.`}
        receipt={receipt}
        same={data.same_receipts.find((r) => r.counted) || data.same_receipts[0]}
        sub={`${head} · ${sub}`}
        back={back}
        sendBack={sendBack}
        onAnswer={({ note }) => setSameNote(note)}
        onSentBack={() => navigate(LIST)}
      />
    );
  }

  const typed = amountFrom(total);
  const sum = lines.reduce((n, l) => (n === null || lineTotal(l) === null ? null : n + lineTotal(l)), 0);
  const pieces = lines.reduce((n, l) => n + (wholeNumber(l.quantity) || 0), 0);
  const batteries = kind === "batteries";
  const agrees = !batteries || (sum !== null && typed !== null && Math.abs(sum - typed) <= 0.05);
  const ready = typed !== null && agrees && (!batteries || lines.every((l) => l.size.trim()));
  const setLine = (i, patch) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const save = async () => {
    setNotice(null);
    try {
      await count({
        id: receipt.id,
        kind,
        total: typed,
        shop: shop.trim(),
        receipt_no: number.trim(),
        date: day,
        paid_with: paidWith,
        lines: batteries
          ? lines.map((l) => ({ size: l.size.trim(), quantity: Number(l.quantity), unit_cost: amountFrom(l.unit_cost, { zero: true }) }))
          : [],
        ...(paidWith === "company" && request ? { money_request_id: request } : {}),
        ...(sameNote ? { same_receipt_note: sameNote } : {}),
        originals_received: original,
      }).unwrap();
      navigate(LIST);
    } catch (err) {
      setNotice({ error: true, text: errorText(err) });
      if (["CHANGED", "SAME_RECEIPT", "DONE"].includes(err?.data?.code)) refetch();
    }
  };

  const waiting = receipt.status === "waiting";
  return (
    <div className="money-page jp-page">
      <PageHead title={head} sub={sub} back={back}>
        {waiting ? (
          <>
            <button type="button" className="settlement-secondary-btn" onClick={() => setDialog(true)}>
              Send it back
            </button>
            <button type="button" className="jp-btn" disabled={!ready || isLoading} onClick={save}>
              {isLoading ? "Saving…" : batteries ? `Add ${pieces ? plural(pieces, "battery", "batteries") : "batteries"} to the van` : "Count it"}
            </button>
          </>
        ) : null}
      </PageHead>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="jp-check-page">
        <section className="jp-card">
          <Photo id={receipt.photo_id} label="The receipt" />
        </section>
        {waiting ? (
          <div className="jp-column">
            <section className="jp-card">
              <div className="jp-card-head">
                <h2>What was bought</h2>
                <Pill tone={receipt.total_source === "read" ? "green" : "amber"}>
                  {receipt.total_source === "read" ? "Read by the app" : "Typed by the technician"}
                </Pill>
              </div>
              <p style={{ marginBottom: 12 }}>Check it against the photo and correct anything that is wrong.</p>
              <div className="jp-grid jp-grid--2" style={{ marginBottom: 14 }}>
                <Field label="What">
                  <select value={kind} onChange={(e) => setKind(e.target.value)}>
                    {VAN_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Total on the receipt">
                  <input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
                </Field>
              </div>
              {batteries ? (
                <>
                  <div className="jp-battery-lines">
                    <div className="jp-battery-line jp-battery-line--head">
                      <span>Battery</span>
                      <span>How many</span>
                      <span>Price each</span>
                      <span>Total</span>
                      <span />
                    </div>
                    {lines.map((line, i) => (
                      <div key={i} className="jp-battery-line">
                        <input aria-label="Battery" placeholder="70Ah" value={line.size} maxLength={40} onChange={(e) => setLine(i, { size: e.target.value })} />
                        <input aria-label="How many" inputMode="numeric" value={line.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                        <input aria-label="Price each" inputMode="decimal" value={line.unit_cost} onChange={(e) => setLine(i, { unit_cost: e.target.value })} />
                        <b>{lineTotal(line) === null ? "—" : plain(lineTotal(line))}</b>
                        {lines.length > 1 ? (
                          <button type="button" className="jp-x" aria-label="Remove this line" onClick={() => setLines(lines.filter((_, k) => k !== i))}>
                            <Cross />
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    ))}
                  </div>
                  <button type="button" className="mr-link-btn" style={{ marginTop: 10 }} onClick={() => setLines([...lines, { size: "", quantity: "", unit_cost: "" }])}>
                    Add another size
                  </button>
                  <div className="jp-total-line">
                    <span>Total</span>
                    <span>{sum === null ? "—" : plain(sum)}</span>
                  </div>
                  {sum !== null && typed !== null ? (
                    agrees ? (
                      <Ok>Same as the total on the receipt</Ok>
                    ) : (
                      <p className="jp-bad" style={{ color: "#b42318" }}>The receipt says {plain(typed)}</p>
                    )
                  ) : null}
                </>
              ) : null}
            </section>
            <section className="jp-card">
              <div className="jp-grid jp-grid--3">
                <Field label="Shop">
                  <input value={shop} maxLength={120} onChange={(e) => setShop(e.target.value)} />
                </Field>
                <Field label="Receipt number">
                  <input value={number} maxLength={60} onChange={(e) => setNumber(e.target.value)} />
                </Field>
                <Field label="Date on it">
                  <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
                </Field>
              </div>
              <div className="jp-grid jp-grid--2">
                <Field label="Paid with">
                  <select value={paidWith} onChange={(e) => setPaidWith(e.target.value)}>
                    {Object.entries(PAID_WITH).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                {paidWith === "company" ? (
                  <RequestSelect requests={data.money_requests} value={request} onChange={setRequest} spent={typed || 0} />
                ) : null}
              </div>
            </section>
            <section className="jp-card">
              <p>
                <strong>Counted once.</strong>{" "}
                {paidWith === "company"
                  ? "Finance sent this money, so nothing is added to the settlement."
                  : `The ${plain(typed || 0)} goes into the settlement here.`}
                {batteries ? " Jobs that use these batteries only take the cost, not the money again." : ""}
                {paidWith === "own" ? " It is the technician’s own money, to give back." : ""}
              </p>
            </section>
            <section className="jp-card">
              <Check checked={original} onChange={setOriginal} label="Original receipt received" hint="Tick when the technician hands it over" />
            </section>
          </div>
        ) : (
          <CountedReceipt receipt={receipt} />
        )}
      </div>
      {dialog ? <BackDialog receipt={receipt} sendBack={sendBack} onClose={() => setDialog(false)} onDone={() => navigate(LIST)} /> : null}
    </div>
  );
}

export default function VanReceipt() {
  const { id } = useParams();
  const query = useGetVanReceiptQuery(id, { refetchOnMountOrArgChange: true });
  return (
    <Loaded query={query.currentData ? query : { ...query, data: undefined }}>
      {(data) => <VanReceiptPage key={`${id}-${data.receipt.revision}`} data={data} refetch={query.refetch} />}
    </Loaded>
  );
}
