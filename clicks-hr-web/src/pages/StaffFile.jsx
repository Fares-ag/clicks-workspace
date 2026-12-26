import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { del, fileUrl, get, post, put, patch, sendForm } from "../api.js";
import { useAuth } from "../auth.jsx";
import Activity from "../components/Activity.jsx";
import { CheckList } from "../components/checks.jsx";
import { DocPill, LeavePill, StatusPill, days } from "../components/shared.jsx";
import {
  Avatar,
  Confirm,
  Empty,
  Field,
  FormModal,
  Input,
  Loaded,
  Modal,
  Notice,
  Panel,
  Pill,
  ScanPicker,
  hasTwoSides,
  Select,
  Tabs,
  cap,
  fmtDay,
  fmtMonth,
  money,
  num,
  useAction,
  useLoad,
} from "../components/ui.jsx";
import "./StaffFile.css";

// One person's HR file: who they are, their documents and scans, their pay
// and bank account (HR managers and head office only), their leave, and the
// letters issued to them.

const DOCUMENT_TYPES = [
  { value: "qid", label: "QID" },
  { value: "passport", label: "Passport" },
  { value: "work_permit", label: "Work permit" },
  { value: "driving_licence", label: "Driving licence" },
  { value: "business_visa", label: "Business visa" },
  { value: "work_visa", label: "Work visa" },
  { value: "visit_visa", label: "Visit visa" },
  { value: "residence_permit", label: "Residence permit (outside Qatar)" },
  { value: "national_id", label: "National ID" },
  { value: "health_card", label: "Health card" },
  { value: "contract", label: "Employment contract" },
  { value: "medical", label: "Medical fitness" },
  { value: "certificate", label: "Certificate" },
  { value: "other", label: "Other" },
];
const NAMED_TYPES = ["certificate", "other"];
const LEAVE_TYPES = [
  { value: "annual", label: "Annual" },
  { value: "sick", label: "Sick" },
  { value: "emergency", label: "Emergency (comes out of annual leave)" },
  { value: "unpaid", label: "Unpaid" },
];
const LEAVE_STATUS = {
  requested: ["amber", "Waiting for the line manager"],
  manager_approved: ["amber", "Waiting for HR"],
  approved: ["green", "Approved"],
  refused: ["red", "Refused"],
  cancelled: ["grey", "Cancelled"],
};
const LETTER_NAMES = {
  salary_certificate: "Salary certificate",
  employment_certificate: "Employment certificate",
  end_of_service: "End of service statement",
  no_objection: "No objection letter",
  salary_advance: "Salary advance request form",
};
const PAY_LETTERS = ["salary_certificate", "end_of_service"];
/** How finance sent an approved advance. */
const PAID_BY = { fawran: "Fawran", bank_transfer: "bank transfer", cash: "cash" };
const ADVANCE_STATE = {
  requested: ["amber", "Waiting for approval"],
  repaying: ["blue", "Being paid back"],
  repaid: ["green", "Paid back"],
  settled: ["green", "Settled"],
  refused: ["red", "Refused"],
  cancelled: ["grey", "Cancelled"],
};

function useForm(initial) {
  const [form, setForm] = useState(initial);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  return [form, set, setForm];
}

// ---------------------------------------------------------------- scans --

/** A scan, fetched with the sign-in and shown from memory. */
function ScanViewer({ id, title, onClose }) {
  const [state, setState] = useState({ url: "", type: "", error: "" });
  useEffect(() => {
    let made = "";
    let gone = false;
    fileUrl(id)
      .then(({ url, type }) => {
        made = url;
        if (gone) URL.revokeObjectURL(url);
        else setState({ url, type, error: "" });
      })
      .catch((err) => !gone && setState({ url: "", type: "", error: err.message }));
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);
  return (
    <Modal title={title} onClose={onClose} wide>
      {state.error ? <Notice tone="red">{state.error}</Notice> : null}
      {!state.url && !state.error ? <div className="hr-loading">Loading…</div> : null}
      {state.url && state.type === "application/pdf" ? <iframe className="hr-scan-frame" src={state.url} title={title} /> : null}
      {state.url && state.type !== "application/pdf" ? <img className="hr-scan-image" src={state.url} alt={title} /> : null}
    </Modal>
  );
}

// ------------------------------------------------------------ documents --

const READ_FIELDS = ["number", "issued", "expires"];
const GAP_NAMES = {
  nationality: "Nationality",
  date_of_birth: "Date of birth",
  name_ar: "Name in Arabic",
  start_date: "Start date",
  contract_end: "Contract ends",
  contract_type: "Contract type",
  probation_end: "Probation ends",
  job_title: "Job title",
  job_title_ar: "Job title in Arabic",
};
const GAP_DAYS = ["date_of_birth", "start_date", "contract_end", "probation_end"];
// The readings each staff file value comes from: when one was hard to read, so is the value ("contract." for a contract's own).
const GAP_FROM = {
  nationality: ["nationality"],
  date_of_birth: ["date_of_birth"],
  name_ar: ["holder_name_ar"],
  job_title: ["occupation"],
  job_title_ar: ["occupation_ar"],
  start_date: ["contract.start_date"],
  contract_end: ["contract.start_date", "contract.term"],
  contract_type: ["contract.term"],
  probation_end: ["contract.start_date", "contract.probation"],
};
const hardToRead = (reading, key) =>
  key.startsWith("contract.") ? Boolean(reading.contract?.unsure?.includes(key.slice(9))) : Boolean(reading.unsure?.includes(key));
/** A value as read, with a reminder beside it when it was hard to read. */
const asRead = (text, hard) => (text && hard ? { text, hard: true } : text);
const HARD_FLAG = <span className="hr-read-flag hr-read-flag--amber">Hard to read: check it</span>;
const gapText = (key, value) => (GAP_DAYS.includes(key) ? fmtDay(value) : key === "contract_type" && value === "fixed" ? "Fixed term" : value);

const lengthText = (months) =>
  months % 12 === 0 ? `${months / 12} year${months === 12 ? "" : "s"}` : `${months} month${months === 1 ? "" : "s"}`;

/** The pay lines of a contract, one per line: basic, each allowance, and the monthly total. */
const payLines = (pay) => {
  const m = (value) => money(value, { currency: pay.currency, decimals: Number.isInteger(value) ? 0 : 2 });
  const total = pay.total ?? pay.basic + pay.allowances.reduce((sum, a) => sum + a.amount, 0);
  return [`Basic ${m(pay.basic)}`, ...pay.allowances.map((a) => `${a.name} ${m(a.amount)}`), `Total ${m(total)} a month`];
};

/** What an employment contract says besides the form's fields: when work starts, the term, the probation, the number on it and the pay. */
function contractFacts(contract) {
  if (!contract) return [];
  const marked = (key, text) => asRead(text, contract.unsure.includes(key));
  const term = contract.unlimited
    ? "Unlimited"
    : contract.term_months
    ? `${lengthText(contract.term_months)}${contract.end_date ? `, to ${fmtDay(contract.end_date)}` : ""}`
    : "";
  const none = contract.probation_months === 0 || contract.probation_days === 0;
  const length = contract.probation_months ? lengthText(contract.probation_months) : contract.probation_days ? `${contract.probation_days} days` : "";
  const probation = none ? "None" : length ? `${length}${contract.probation_end ? `, to ${fmtDay(contract.probation_end)}` : ""}` : "";
  const pay = contract.pay;
  const housing = pay?.housing === "provided" ? `Given by the employer${pay.housing_kind ? ` (${pay.housing_kind.toLowerCase()})` : ""}` : "";
  return [
    ["Work starts", [marked("start_date", contract.start_date ? fmtDay(contract.start_date) : "")]],
    ["Term", [marked("term", term)]],
    ["Probation", [marked("probation", probation)]],
    ["Personal number on it", [marked("id_number", contract.id_number)]],
    ["Pay", pay ? [...payLines(pay), ...(pay.unsure.length ? ["Some figures were hard to read: check them"] : [])] : []],
    ["Housing", [housing]],
  ];
}

/** Under a field the scan filled: a reminder to check it, stronger when it was hard to read. */
function readHint(read, key) {
  if (!read?.filled.includes(key)) return undefined;
  return read.unsure.includes(key) ? (
    <span className="hr-read-flag hr-read-flag--amber">Hard to read on the scan: check it</span>
  ) : (
    <span className="hr-read-flag">Read from the scan: check it</span>
  );
}

/** What the scan said besides the fields of the form, and anything HR should look at. */
function ReadResult({ read, fill, onFill, payToo, onPayToo }) {
  const { reading, checks, gaps, payOffer } = read;
  const contract = reading.contract;
  const value = (key, text = reading[key]) => asRead(text, hardToRead(reading, key));
  // Documents are printed in English, in Arabic or in both: each value shows as it was read in each.
  const facts = [
    ["Name on the document", [value("holder_name"), value("holder_name_ar")]],
    ["Nationality", [value("nationality")]],
    ["Date of birth", [value("date_of_birth", reading.date_of_birth ? fmtDay(reading.date_of_birth) : "")]],
    [contract ? "Signed in" : "Issued in", [value("issuing_country")]],
    ["Last date to enter", [value("last_entry_date", reading.last_entry_date ? fmtDay(reading.last_entry_date) : "")]],
    ["Length of stay", [value("duration_of_stay")]],
    ["May drive", [value("may_drive")]],
    [contract ? "Profession" : "Occupation", [value("occupation"), value("occupation_ar")]],
    [contract ? "Employer" : "Sponsor or employer", [value("sponsor"), value("sponsor_ar")]],
    ...contractFacts(contract),
  ]
    .map(([label, values]) => [label, values.filter(Boolean)])
    .filter(([, values]) => values.length);
  const gapKeys = Object.keys(gaps);
  return (
    <div className="hr-read" style={{ gridColumn: "1 / -1" }}>
      {checks.map((check) => (
        <Notice key={check.code} tone={check.tone}>
          {check.text}
        </Notice>
      ))}
      {reading.remark ? <Notice tone="grey">{reading.remark}</Notice> : null}
      {reading.readable ? (
        <div className="hr-read-box">
          <p className="hr-read-title">
            {read.filled.length
              ? "The details were read from the scan. Check each one against the scan before you save."
              : "Nothing for this form could be read from the scan. Type the details."}
          </p>
          {facts.length ? (
            <dl className="hr-read-facts">
              {facts.map(([label, values]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  {values.map((value, index) =>
                    value.hard ? (
                      <dd key={index}>
                        <bdi>{value.text}</bdi> {HARD_FLAG}
                      </dd>
                    ) : (
                      <dd key={index} dir="auto">
                        {value}
                      </dd>
                    )
                  )}
                </div>
              ))}
            </dl>
          ) : null}
          {contract?.check_link ? (
            <p className="hr-read-link">
              The QR code on the contract leads to the Ministry of Labour's own record of it.{" "}
              <a href={contract.check_link} target="_blank" rel="noopener noreferrer">
                Check it on the ministry's site
              </a>
            </p>
          ) : null}
          {gapKeys.length ? (
            <label className="hr-check-row hr-read-fill">
              <input type="checkbox" checked={fill} onChange={(e) => onFill(e.target.checked)} />
              <span>
                <span className="hr-strong">Also put on the staff file, where it is empty</span>
                <span className="hr-sub">
                  {gapKeys.map((key, index) => (
                    <React.Fragment key={key}>
                      {index ? " · " : ""}
                      {GAP_NAMES[key] || key}: <bdi>{gapText(key, gaps[key])}</bdi>
                      {(GAP_FROM[key] || []).some((from) => hardToRead(reading, from)) ? <> {HARD_FLAG}</> : null}
                    </React.Fragment>
                  ))}
                </span>
              </span>
            </label>
          ) : null}
          {payOffer ? (
            <label className="hr-check-row hr-read-fill">
              <input type="checkbox" checked={payToo} onChange={(e) => onPayToo(e.target.checked)} />
              <span>
                <span className="hr-strong">Make this the pay on the staff file, from {fmtDay(payOffer.effective_from)}</span>
                <span className="hr-sub">
                  {payLines(payOffer).join(" · ")}.{" "}
                  {payOffer.replaces
                    ? `It follows the pay on file now, ${money(payOffer.replaces.total, { currency: payOffer.currency })} a month from ${fmtDay(payOffer.replaces.effective_from)}, which stays in the history.`
                    : "The staff file has no pay yet."}{" "}
                  Payslips are worked out from it.
                  {payOffer.unsure ? " Some figures were hard to read: check them against the contract before you tick this." : ""}
                </span>
              </span>
            </label>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DocumentForm({ employeeId, doc, canRead = false, onClose, onSaved }) {
  const adding = !doc;
  const [read, setRead] = useState(null);
  const [fill, setFill] = useState(true);
  // A contract's pay is set on the file only with this box ticked: ticked for HR when every figure was read clearly.
  const [payToo, setPayToo] = useState(false);
  const reader = useAction();
  const [form, set, setForm] = useForm({
    type: doc?.type || "qid",
    title: doc && NAMED_TYPES.includes(doc.type) ? doc.label : "",
    number: doc?.number || "",
    issued: doc?.issued || "",
    expires: doc?.expires || "",
    note: doc?.note || "",
    front: null,
    back: null,
    // One picture or page that shows both sides; it is sent as the front.
    bothSides: Boolean(doc?.both_sides),
  });
  // Another scan chosen after reading: what was read is of the old one, so it goes.
  const newScan = (key) => (value) => {
    set(key)(value);
    setRead(null);
    setPayToo(false);
  };
  // The scan to read: the files chosen here, or the ones already on file.
  const onFile = Boolean(doc?.id && (doc.has_front || doc.has_back));
  const canReadNow = canRead && Boolean(form.front || form.back || onFile);
  const readScan = () =>
    reader.run(async () => {
      const chosen = form.front || form.back;
      const result = await sendForm("/documents/read", {
        type: form.type,
        employee_id: employeeId,
        front: form.front,
        back: form.back,
        document_id: chosen ? undefined : doc?.id,
        keep_kind: adding ? undefined : "1",
      });
      const { reading } = result;
      const values = {};
      for (const key of READ_FIELDS) if (reading.readable && reading[key]) values[key] = reading[key];
      // A new document takes the kind the scan shows; an existing one keeps its kind.
      if (adding && reading.readable && reading.type) values.type = reading.type;
      // What a licence allows is kept in the note, so it stays on the file; a note already typed is left alone.
      const drive = reading.readable && reading.may_drive ? `May drive: ${reading.may_drive}` : "";
      const noted = Boolean(drive) && !form.note.trim();
      setForm((f) => ({ ...f, ...values, ...(noted ? { note: drive } : {}) }));
      // A name that could not be compared with the staff file: the file is left alone unless HR ticks the box.
      setFill(result.name_match !== "unknown" && result.name_match !== "partial");
      // A contract's pay becomes the file's pay unless some figure was hard to read.
      const offer = reading.readable ? result.pay_offer || null : null;
      setPayToo(Boolean(offer) && !offer.unsure);
      setRead({
        readingId: result.reading_id || "",
        reading,
        checks: result.checks || [],
        gaps: result.staff_file || {},
        payOffer: reading.readable ? result.pay_offer || null : null,
        filled: [...READ_FIELDS.filter((key) => values[key]), ...(noted ? ["note"] : [])],
        unsure: reading.unsure || [],
      });
    });
  // What was read is kept with the document, and the staff file checked against it, when the scan saved is the scan read.
  // The server fills the file's empty fields from it (fill) and sets the contract's pay (set_pay), when the boxes are ticked.
  const withReading = read?.readingId
    ? {
        reading_id: read.readingId,
        fill: fill && Object.keys(read.gaps).length ? "1" : undefined,
        set_pay: read.payOffer && payToo ? "1" : undefined,
      }
    : {};
  // Only a QID has a front and a back; any other document is one file, sent as the front.
  const twoSides = hasTwoSides(form.type);
  const files = twoSides
    ? { front: form.front, back: form.back, both_sides: form.bothSides && form.front ? "1" : undefined }
    : { front: form.front || form.back };
  const submit = async () => {
    let result;
    if (doc?.id) {
      // Only what changed: a new expiry date ends an earlier "allow until".
      const changed = {};
      if (NAMED_TYPES.includes(doc.type) && form.title !== doc.label) changed.title = form.title;
      if (form.number !== (doc.number || "")) changed.number = form.number;
      if (form.issued !== (doc.issued || "")) changed.issued = form.issued;
      if (form.expires !== (doc.expires || "")) changed.expires = form.expires;
      if (form.note !== (doc.note || "")) changed.note = form.note;
      result = await sendForm(
        `/documents/${doc.id}`,
        { ...changed, ...files, ...withReading },
        "PATCH"
      );
    } else {
      result = await sendForm(`/staff/${employeeId}/documents`, {
        type: form.type,
        title: NAMED_TYPES.includes(form.type) ? form.title : undefined,
        number: form.number,
        issued: form.issued,
        expires: doc && form.expires === (doc.expires || "") ? undefined : form.expires,
        note: form.note,
        ...files,
        ...withReading,
      });
    }
    onSaved(result.documents);
  };
  const readBar = canRead ? (
    <div className="hr-read-bar">
      <button type="button" className="settlement-secondary-btn" onClick={readScan} disabled={!canReadNow || reader.busy}>
        {reader.busy ? "Reading the scan…" : read ? "Read the scan again" : "Read the details from the scan"}
      </button>
      <span className="hr-hint">
        {reader.busy
          ? "This takes up to half a minute."
          : canReadNow
          ? "Fills in the kind, number and dates for you to check. Nothing is saved until you press Save."
          : "Choose a scan first, and its details can be read for you."}
      </span>
    </div>
  ) : null;
  const scans = (
    <ScanPicker
      front={form.front}
      back={form.back}
      onFront={newScan("front")}
      onBack={newScan("back")}
      oneFile={form.bothSides}
      onOneFile={newScan("bothSides")}
      hasFront={Boolean(doc?.has_front)}
      hasBack={Boolean(doc?.has_back)}
      bothOnFile={Boolean(doc?.both_sides)}
      sides={twoSides}
      footer={readBar}
    />
  );
  return (
    <FormModal title={adding ? "Add a document" : `Edit ${doc.label}`} onClose={onClose} onSubmit={submit} wide>
      {adding ? <Select label="Kind of document" value={form.type} onChange={set("type")} options={DOCUMENT_TYPES} /> : null}
      {NAMED_TYPES.includes(form.type) ? (
        <Input label="What it is" value={form.title} onChange={set("title")} placeholder="First aid certificate" maxLength={120} />
      ) : adding ? (
        <span />
      ) : null}
      {canRead ? (
        <>
          {scans}
          {reader.error ? (
            <div style={{ gridColumn: "1 / -1" }}>
              <Notice tone="red">{reader.error}</Notice>
            </div>
          ) : null}
          {read ? <ReadResult read={read} fill={fill} onFill={setFill} payToo={payToo} onPayToo={setPayToo} /> : null}
        </>
      ) : null}
      <Input label="Number" value={form.number} onChange={set("number")} maxLength={80} span={2} hint={readHint(read, "number")} />
      <Input label="Issued" type="date" value={form.issued} onChange={set("issued")} hint={readHint(read, "issued")} />
      <Input
        label="Expires"
        type="date"
        value={form.expires}
        onChange={set("expires")}
        hint={
          readHint(read, "expires") ||
          (doc?.from_app ? "This date is shared with the technician app: changing it here changes it there" : undefined)
        }
      />
      {canRead ? null : scans}
      <Input label="Note" type="textarea" value={form.note} onChange={set("note")} maxLength={500} span={2} hint={readHint(read, "note")} />
    </FormModal>
  );
}

function AllowForm({ employeeId, doc, onClose, onSaved }) {
  const [form, set] = useForm({ until: "", reason: "" });
  const submit = async () => {
    const result = doc.id
      ? await post(`/documents/${doc.id}/override`, form)
      : await post(`/staff/${employeeId}/documents/override`, { ...form, type: doc.type });
    onSaved(result.documents);
  };
  return (
    <FormModal title={`Allow work past the ${doc.label.toLowerCase()} expiry`} submitLabel="Allow" onClose={onClose} onSubmit={submit}>
      <Input label="Allow until" hint="60 days at most" type="date" value={form.until} onChange={set("until")} required />
      <span />
      <Input
        label="Why"
        hint="Kept on the file with your name"
        type="textarea"
        value={form.reason}
        onChange={set("reason")}
        required
        maxLength={300}
        span={2}
      />
    </FormModal>
  );
}

function Documents({ employeeId, documents, canRead, onChange }) {
  const auth = useAuth();
  const [dialog, setDialog] = useState(null);
  const close = () => setDialog(null);
  const saved = (list) => {
    onChange(list);
    close();
  };
  return (
    <Panel
      title="Documents"
      count={documents.length}
      action={
        auth.canWrite ? (
          <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => setDialog({ kind: "add" })}>
            Add a document
          </button>
        ) : null
      }
    >
      {documents.length ? (
        <div className="hr-doc-grid">
          {documents.map((d) => (
            <div key={d.id || d.type} className={`hr-doc${["due", "expired"].includes(d.state) ? " hr-doc--warn" : ""}`}>
              <div className="hr-doc-head">
                <span>
                  <span className="hr-strong">{d.label}</span>
                  <span className="hr-sub">{d.number || "No number on file"}</span>
                </span>
                <DocPill doc={d} />
              </div>
              <div className="hr-doc-body">
                <span className="hr-scans">
                  {(hasTwoSides(d.type)
                    ? [
                        ["front", "F", "Front"],
                        ["back", "B", "Back"],
                      ]
                    : // One file; a back saved before only a QID kept one is still shown.
                      [["front", "S", "Scan"], ...(d.back ? [["back", "B", "Back"]] : [])]
                  ).map(([side, letter, name]) =>
                    d[side] || (d.both_sides && d.front) ? (
                      <button
                        key={side}
                        type="button"
                        className="hr-scan hr-scan--on"
                        title={d.both_sides ? "See the scan (front and back in one file)" : name === "Scan" ? "See the scan" : `See the ${name.toLowerCase()} scan`}
                        onClick={() =>
                          setDialog({
                            kind: "scan",
                            id: d.both_sides ? d.front : d[side],
                            title: `${d.label}: ${d.both_sides ? "front and back" : name.toLowerCase()}`,
                          })
                        }
                      >
                        {letter}
                      </button>
                    ) : (
                      <span key={side} className="hr-scan" title={name === "Scan" ? "No scan on file" : `No ${name.toLowerCase()} scan on file`}>
                        {letter}
                      </span>
                    )
                  )}
                </span>
                <div className="hr-doc-dates">
                  <span>Issued</span>
                  <span>Expires</span>
                  <strong className="hr-num">{fmtDay(d.issued) || "Not set"}</strong>
                  <strong className="hr-num">{fmtDay(d.expires) || "Not set"}</strong>
                </div>
              </div>
              {d.from_app ? <p className="hr-doc-from">The expiry date is the one in the technician app.</p> : null}
              {d.state === "override" ? (
                <p className="hr-doc-note">
                  Allowed to keep working until {fmtDay(d.override_until)}: {d.override_reason}
                </p>
              ) : null}
              {d.note ? <p className="hr-doc-note">{d.note}</p> : null}
              {auth.canWrite ? (
                <div className="hr-row-actions">
                  <button type="button" className="hr-link" onClick={() => setDialog({ kind: "edit", doc: d })}>
                    Edit
                  </button>
                  {auth.isManager && d.state === "expired" ? (
                    <button type="button" className="hr-link" onClick={() => setDialog({ kind: "allow", doc: d })}>
                      Allow work past the expiry
                    </button>
                  ) : null}
                  {auth.isManager && d.state === "override" && d.id ? (
                    <button type="button" className="hr-link" onClick={() => setDialog({ kind: "end", doc: d })}>
                      End the permission
                    </button>
                  ) : null}
                  {d.id && !d.from_app ? (
                    <button type="button" className="hr-link" onClick={() => setDialog({ kind: "remove", doc: d })}>
                      Remove
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <Empty>No documents on this file yet.</Empty>
      )}

      {dialog?.kind === "add" ? <DocumentForm employeeId={employeeId} canRead={canRead} onClose={close} onSaved={saved} /> : null}
      {dialog?.kind === "edit" ? (
        <DocumentForm employeeId={employeeId} doc={dialog.doc} canRead={canRead} onClose={close} onSaved={saved} />
      ) : null}
      {dialog?.kind === "allow" ? <AllowForm employeeId={employeeId} doc={dialog.doc} onClose={close} onSaved={saved} /> : null}
      {dialog?.kind === "scan" ? <ScanViewer id={dialog.id} title={dialog.title} onClose={close} /> : null}
      {dialog?.kind === "end" ? (
        <Confirm
          title="End the permission"
          confirmLabel="End it"
          onClose={close}
          onConfirm={async () => saved((await post(`/documents/${dialog.doc.id}/override`, { until: "" })).documents)}
        >
          The {dialog.doc.label.toLowerCase()} will count as expired again from now.
        </Confirm>
      ) : null}
      {dialog?.kind === "remove" ? (
        <Confirm
          title={`Remove ${dialog.doc.label}`}
          confirmLabel="Remove"
          danger
          onClose={close}
          onConfirm={async () => {
            await del(`/documents/${dialog.doc.id}`);
            saved(documents.filter((x) => x.id !== dialog.doc.id));
          }}
        >
          The document and its scans are deleted from this file. This cannot be undone.
        </Confirm>
      ) : null}
    </Panel>
  );
}

// ------------------------------------------------------------------ pay --

function PayForm({ employeeId, current, currency, onClose, onSaved }) {
  const [form, set] = useForm({ effective_from: "", basic: current?.basic ?? "", note: "" });
  const [allowances, setAllowances] = useState(
    current?.allowances?.length ? current.allowances.map((a) => ({ ...a })) : [{ name: "Housing", amount: "" }, { name: "Transport", amount: "" }]
  );
  const change = (i, key) => (value) => setAllowances((list) => list.map((a, n) => (n === i ? { ...a, [key]: value } : a)));
  const total = (Number(form.basic) || 0) + allowances.reduce((sum, a) => sum + (Number(a.amount) || 0), 0);
  return (
    <FormModal
      title={current ? "Change pay" : "Set pay"}
      submitLabel="Save pay"
      onClose={onClose}
      onSubmit={async () => {
        // A named allowance left without an amount is simply not given.
        await post(`/staff/${employeeId}/pay`, { ...form, allowances: allowances.filter((x) => String(x.amount).trim() !== "") });
        onSaved();
      }}
      wide
    >
      <Input
        label="Starts on"
        hint="The pay before this day stays as it was. A month finance has approved cannot be changed."
        type="date"
        value={form.effective_from}
        onChange={set("effective_from")}
        required
      />
      <Input label={`Basic salary a month (${currency})`} type="number" min="0" step="0.01" value={form.basic} onChange={set("basic")} required />
      {allowances.map((a, i) => (
        <React.Fragment key={i}>
          <Input label={`Allowance ${i + 1}`} value={a.name} onChange={change(i, "name")} placeholder="Housing" maxLength={60} />
          <Input label={`Amount a month (${currency})`} type="number" min="0" step="0.01" value={a.amount} onChange={change(i, "amount")} />
        </React.Fragment>
      ))}
      <div style={{ gridColumn: "span 2" }}>
        {allowances.length < 12 ? (
          <button type="button" className="hr-link" onClick={() => setAllowances((list) => [...list, { name: "", amount: "" }])}>
            Add another allowance
          </button>
        ) : null}
      </div>
      <Input label="Why" hint="Such as: yearly raise, promotion" value={form.note} onChange={set("note")} maxLength={300} span={2} />
      <p className="hr-confirm-text" style={{ gridColumn: "span 2" }}>
        Fixed pay a month: <strong>{money(total, { currency, decimals: 2 })}</strong>
      </p>
    </FormModal>
  );
}

function BankForm({ employeeId, bank, onClose, onSaved }) {
  const [form, set] = useForm({ name: bank.name || "", iban: bank.iban || "" });
  return (
    <FormModal
      title="Bank account"
      onClose={onClose}
      onSubmit={async () => {
        await put(`/staff/${employeeId}/bank`, form);
        onSaved();
      }}
    >
      <Input label="Bank name" value={form.name} onChange={set("name")} maxLength={120} span={2} />
      <Input label="IBAN" hint="Salaries and the bank salary file use this account" value={form.iban} onChange={set("iban")} maxLength={60} span={2} />
    </FormModal>
  );
}

function Pay({ employeeId }) {
  const auth = useAuth();
  const state = useLoad(() => get(`/staff/${employeeId}/pay`), [employeeId]);
  const [dialog, setDialog] = useState("");
  const [showIban, setShowIban] = useState(false);
  const m = (value) => money(value, { currency: auth.currency, decimals: 2 });
  const saved = async () => {
    setDialog("");
    await state.reload();
  };
  return (
    <Loaded state={state}>
      {({ current, history, bank, payslips }) => (
        <div className="hr-stack">
          <Panel
            title="Monthly pay"
            pad={false}
            action={
              <span className="hr-row-actions">
                <span className="hr-lock" title="Only HR managers and head office see this">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect width="18" height="11" x="3" y="11" rx="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  HR managers only
                </span>
                {auth.isManager ? (
                  <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => setDialog("pay")}>
                    {current ? "Change pay" : "Set pay"}
                  </button>
                ) : null}
              </span>
            }
          >
            {current ? (
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>Since</th>
                    <th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="hr-strong">Basic salary</td>
                    <td className="hr-num">{fmtDay(current.effective_from)}</td>
                    <td className="num">{m(current.basic)}</td>
                  </tr>
                  {current.allowances.map((a) => (
                    <tr key={a.name}>
                      <td className="hr-strong">{a.name}</td>
                      <td className="hr-num">{fmtDay(current.effective_from)}</td>
                      <td className="num">{m(a.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Fixed pay a month</td>
                    <td />
                    <td className="num">{m(current.total)}</td>
                  </tr>
                </tfoot>
              </table>
            ) : (
              <Empty>No salary on this file yet. Payroll leaves this person out until one is set.</Empty>
            )}
          </Panel>

          <div className="hr-grid hr-grid--two">
            <Panel
              title="Paid into"
              action={
                auth.isManager ? (
                  <button type="button" className="hr-link" onClick={() => setDialog("bank")}>
                    {bank.iban ? "Change" : "Add"}
                  </button>
                ) : null
              }
            >
              {bank.iban ? (
                <dl className="hr-fields" style={{ "--cols": 1 }}>
                  <Field label="Bank" value={bank.name || "Not set"} />
                  <Field
                    label="IBAN"
                    value={
                      <span className="hr-num">
                        {showIban ? bank.iban : bank.iban_masked}{" "}
                        <button type="button" className="hr-link" onClick={() => setShowIban(!showIban)}>
                          {showIban ? "Hide" : "Show"}
                        </button>
                      </span>
                    }
                  />
                </dl>
              ) : (
                <Empty>No bank account on file. Salary certificates and the bank salary file need one.</Empty>
              )}
            </Panel>
            <Panel title="Changes to pay">
              {history.length ? (
                <ul className="hr-list">
                  {history.map((h) => (
                    <li key={h.id} style={{ alignItems: "flex-start" }}>
                      <span>
                        <span className="hr-strong">
                          {m(h.total)} a month{h.note ? ` · ${h.note}` : ""}
                        </span>
                        <span className="hr-sub">
                          From {fmtDay(h.effective_from)} · basic {m(h.basic)} · entered by {h.by}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>Nothing yet.</Empty>
              )}
            </Panel>
          </div>

          <Panel title="Payslips" count={payslips.length} pad={false}>
            {payslips.length ? (
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Earnings</th>
                    <th className="num">Deductions</th>
                    <th className="num">Net pay</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {payslips.map((p) => (
                    <tr key={p.id}>
                      <td className="hr-strong">{fmtMonth(p.month)}</td>
                      <td className="num">{m(p.earnings)}</td>
                      <td className="num">{m(p.deductions)}</td>
                      <td className="num hr-strong">{m(p.net)}</td>
                      <td className="num">
                        <Link className="hr-link" to={`/payroll/payslip/${p.id}`}>
                          Open payslip
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty>Payslips show here once finance has approved a month.</Empty>
            )}
          </Panel>

          {dialog === "pay" ? (
            <PayForm employeeId={employeeId} current={current} currency={auth.currency} onClose={() => setDialog("")} onSaved={saved} />
          ) : null}
          {dialog === "bank" ? <BankForm employeeId={employeeId} bank={bank} onClose={() => setDialog("")} onSaved={saved} /> : null}
        </div>
      )}
    </Loaded>
  );
}

// ---------------------------------------------------------------- leave --

function LeaveForm({ employeeId, name, onClose, onSaved }) {
  const [form, set] = useForm({ type: "annual", from: "", to: "", reason: "" });
  return (
    <FormModal
      title={`Enter leave for ${name}`}
      submitLabel="Enter request"
      onClose={onClose}
      onSubmit={async () => {
        await post("/leave", { ...form, employee_id: employeeId });
        onSaved();
      }}
    >
      <Select label="Kind of leave" value={form.type} onChange={set("type")} options={LEAVE_TYPES} span={2} />
      <Input label="First day" type="date" value={form.from} onChange={(v) => { set("from")(v); if (!form.to || form.to < v) set("to")(v); }} required />
      <Input label="Last day" type="date" value={form.to} min={form.from || undefined} onChange={set("to")} required />
      <Input label="Reason" type="textarea" value={form.reason} onChange={set("reason")} span={2} />
      <p className="hr-hint" style={{ gridColumn: "span 2" }}>
        The request then waits for the line manager and HR on the Leave page.
      </p>
    </FormModal>
  );
}

function PersonLeave({ employeeId, version }) {
  const state = useLoad(() => get(`/leave/person/${employeeId}`), [employeeId, version]);
  return (
    <Panel title="Leave" pad={false}>
      <Loaded state={state}>
        {({ leave }) =>
          leave.length ? (
            <div className="hr-table-wrap">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Kind</th>
                    <th>From</th>
                    <th>To</th>
                    <th className="num">Days</th>
                    <th>Pay</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {leave.map((l) => {
                    const [tone, text] = LEAVE_STATUS[l.status] || ["grey", cap(l.status)];
                    const pay = [
                      l.paid_days ? `${l.paid_days} paid` : "",
                      l.half_paid_days ? `${l.half_paid_days} half pay` : "",
                      l.unpaid_days ? `${l.unpaid_days} unpaid` : "",
                    ].filter(Boolean);
                    return (
                      <tr key={l.id}>
                        <td>
                          <LeavePill type={l.type} />
                        </td>
                        <td className="hr-num">{fmtDay(l.from)}</td>
                        <td className="hr-num">{fmtDay(l.to)}</td>
                        <td className="num">{l.days}</td>
                        <td>{l.status === "approved" ? pay.join(" · ") : ""}</td>
                        <td>
                          <Pill tone={tone}>{text}</Pill>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>No leave on this file.</Empty>
          )
        }
      </Loaded>
    </Panel>
  );
}

// -------------------------------------------------------------- letters --

function Letters({ staff }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const state = useLoad(() => get(`/letters?employee_id=${staff.id}`), [staff.id]);
  const [kind, setKind] = useState("");
  const [form, set, reset] = useForm({ transfer_month: "", addressed_to: "", purpose: "" });
  const open = (type) => {
    reset({ transfer_month: "", addressed_to: "", purpose: "" });
    setKind(type);
  };
  const leaving = ["leaving", "left"].includes(staff.record_status);
  return (
    <Panel
      title="Letters"
      pad={false}
      action={
        auth.canWrite ? (
          <span className="hr-row-actions">
            {auth.isManager ? (
              <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => open("salary_certificate")}>
                Salary certificate
              </button>
            ) : null}
            <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => open("employment_certificate")}>
              Employment certificate
            </button>
            {!leaving ? (
              <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => open("no_objection")}>
                No objection letter
              </button>
            ) : null}
            {auth.isManager && leaving ? (
              <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => open("end_of_service")}>
                End of service statement
              </button>
            ) : null}
          </span>
        ) : null
      }
    >
      <Loaded state={state}>
        {({ letters }) =>
          letters.length ? (
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Letter</th>
                  <th>Reference</th>
                  <th>Issued</th>
                  <th>By</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {letters.map((l) => (
                  <tr key={l.id}>
                    <td className="hr-strong">{LETTER_NAMES[l.type] || l.type}</td>
                    <td className="hr-num">{l.ref_no}</td>
                    <td className="hr-num">{fmtDay(String(l.issued_at).slice(0, 10))}</td>
                    <td>{l.issued_by}</td>
                    <td className="num">
                      {PAY_LETTERS.includes(l.type) && !auth.canSeePay ? (
                        <span className="hr-muted">HR managers only</span>
                      ) : (
                        <Link className="hr-link" to={`/letters/${l.id}`}>
                          Open and print
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty>No letters issued yet. Every letter prints on the company letterhead and keeps its reference number here.</Empty>
          )
        }
      </Loaded>

      {kind ? (
        <FormModal
          title={`Issue ${LETTER_NAMES[kind].toLowerCase()}`}
          submitLabel="Issue"
          onClose={() => setKind("")}
          onSubmit={async () => {
            const result = await post(`/staff/${staff.id}/letters`, { type: kind, ...form });
            navigate(`/letters/${result.letter.id}`);
          }}
        >
          {kind === "salary_certificate" ? (
            <Input
              label="Salary goes to this account from"
              hint="The month named in the certificate. Empty means this month."
              type="month"
              value={form.transfer_month}
              onChange={set("transfer_month")}
              span={2}
            />
          ) : null}
          {kind === "no_objection" ? (
            <Input
              label="The company has no objection to"
              hint="Finishes the sentence on the letter"
              value={form.purpose}
              onChange={set("purpose")}
              placeholder="the employee applying for a family residence visa"
              required
              maxLength={300}
              span={2}
            />
          ) : null}
          {kind !== "end_of_service" ? (
            <Input
              label="Addressed to"
              hint="Empty prints “To Whom It May Concern”"
              value={form.addressed_to}
              onChange={set("addressed_to")}
              placeholder="The Manager, Example Bank"
              maxLength={160}
              span={2}
            />
          ) : null}
          <p className="hr-confirm-text" style={{ gridColumn: "span 2" }}>
            {kind === "salary_certificate"
              ? "The certificate shows the person's name, nationality, QID and passport numbers, job title, joining date, total monthly salary and bank account."
              : kind === "end_of_service"
                ? "The statement works out the end of service pay and unused annual leave up to the last working day."
                : kind === "no_objection"
                  ? "The letter shows the person's name, nationality, QID and passport numbers, job title and joining date. It does not show pay."
                  : "The certificate shows the person's name, nationality, QID and passport numbers, job title and joining date. It does not show pay."}{" "}
            {kind !== "end_of_service"
              ? "The name, nationality and job title are printed as the QID (or the passport) prints them, when its scan was read. "
              : ""}
            It gets a reference number and is kept here as issued.
          </p>
        </FormModal>
      ) : null}
    </Panel>
  );
}

// ------------------------------------------------------------- advances --

/** The salary advance form's terms against the person: a tick or a reason each. */
function AdvanceTerms({ terms, basic = null, amount = null, currency }) {
  const asked = Number(amount) || 0;
  return (
    <ul className="hr-terms">
      {terms.map((term) => {
        // Term 2 follows the amount as it is typed.
        const ok = term.key === "amount" && basic !== null && asked > 0 ? asked <= basic : term.ok;
        const words =
          term.key === "amount" && basic !== null && asked > basic
            ? `More than one month's basic salary (${money(basic, { currency })})`
            : term.text;
        return (
          <li key={term.key} className={ok ? "hr-term--ok" : "hr-term--no"}>
            <span className="hr-term-mark" aria-hidden="true">
              {ok ? "✓" : "!"}
            </span>
            <span>{words}</span>
          </li>
        );
      })}
    </ul>
  );
}

function AskAdvance({ staff, data, onClose }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: auth.viewing?.timezone || "Asia/Qatar" });
  const [form, set] = useForm({ amount: "", requested_on: today });
  return (
    <FormModal
      title="New salary advance request"
      submitLabel="Record and print the form"
      onClose={onClose}
      onSubmit={async () => {
        const made = await post(`/staff/${staff.id}/advances`, form);
        navigate(`/letters/${made.form_id}`);
      }}
    >
      <Input
        label={`Amount asked for (${data.currency})`}
        type="number"
        min="1"
        step="0.01"
        value={form.amount}
        onChange={set("amount")}
        required
      />
      <Input label="Date of request" type="date" max={today} value={form.requested_on} onChange={set("requested_on")} required />
      <div style={{ gridColumn: "span 2" }}>
        <div className="hr-terms-title">The form&rsquo;s terms today</div>
        <AdvanceTerms terms={data.terms} basic={data.basic ?? null} amount={form.amount} currency={data.currency} />
      </div>
      <p className="hr-confirm-text" style={{ gridColumn: "span 2" }}>
        This records the request and prints the salary advance request form in English and Arabic, with its five terms, for{" "}
        {staff.name} to sign. {auth.isManager ? "You" : "An HR manager"} then approve{auth.isManager ? "" : "s"} or refuse
        {auth.isManager ? "" : "s"} it here. Once approved, it comes off the monthly salary in payroll until it is paid back.
      </p>
    </FormModal>
  );
}

function ApproveAdvance({ staff, advance, data, onClose, onSaved }) {
  // The terms for this request: it does not count against itself.
  const state = useLoad(() => get(`/staff/${staff.id}/advances?exclude=${advance.id}&amount=${advance.amount}`), [advance.id]);
  const [form, set] = useForm({ amount: String(advance.amount), first_month: data.first_month || "", per_month: "", exception: false, note: "" });
  return (
    <FormModal
      title={`Approve ${advance.ref_no}`}
      submitLabel="Approve"
      wide
      onClose={onClose}
      onSubmit={async () => {
        await post(`/advances/${advance.id}/decision`, { action: "approve", ...form });
        onSaved();
      }}
    >
      <Loaded state={state}>
        {(now) => {
          const outstanding = now.terms.some((t) => t.key === "one_at_a_time" && !t.ok);
          const total = Number(form.amount) || 0;
          const instalment = Number(form.per_month) || 0;
          const perMonth = now.monthly_limit ? (instalment > 0 ? Math.min(instalment, now.monthly_limit) : now.monthly_limit) : instalment;
          const months = perMonth > 0 && total > 0 ? Math.ceil(total / perMonth) : null;
          return (
            <>
              <div style={{ gridColumn: "span 2" }}>
                <div className="hr-terms-title">
                  The form&rsquo;s terms ({staff.name} asked for {money(advance.amount, { currency: now.currency })} on{" "}
                  {fmtDay(advance.requested_on)})
                </div>
                <AdvanceTerms terms={now.terms} basic={now.basic ?? null} amount={form.amount} currency={now.currency} />
              </div>
              <Input
                label={`Amount approved (${now.currency})`}
                hint="Up to the amount asked for"
                type="number"
                min="1"
                max={advance.amount}
                step="0.01"
                value={form.amount}
                onChange={set("amount")}
                required
              />
              <Input
                label="First month it comes off pay"
                hint="A month whose payroll is not yet with finance"
                type="month"
                value={form.first_month}
                onChange={set("first_month")}
                required
              />
              <Input
                label={`Monthly instalment (${now.currency})`}
                hint={`Empty: as much as the law allows each month, ${now.limit_percent}% of the month's pay${
                  now.monthly_limit ? ` (about ${money(now.monthly_limit, { currency: now.currency })} now)` : ""
                }`}
                type="number"
                min="0"
                step="0.01"
                value={form.per_month}
                onChange={set("per_month")}
                placeholder="As much as allowed"
                span={2}
              />
              {months ? (
                <p className="hr-hint" style={{ gridColumn: "span 2" }}>
                  About {months} {months === 1 ? "month" : "months"} at up to {money(perMonth, { currency: now.currency })} a month,
                  from {fmtMonth(form.first_month)}. If the person leaves first, what is still owed comes off the final pay.
                </p>
              ) : null}
              {outstanding ? (
                <label className="hr-check-row" style={{ gridColumn: "span 2" }}>
                  <input type="checkbox" checked={form.exception} onChange={(e) => set("exception")(e.target.checked)} />
                  <span>
                    <span className="hr-strong">Approve as an exception</span>
                    <span className="hr-sub">Term 4: another advance is still being paid back. The company may decide otherwise; say why below.</span>
                  </span>
                </label>
              ) : null}
              <Input
                label={form.exception ? "Why the exception" : "Note"}
                value={form.note}
                onChange={set("note")}
                required={Boolean(form.exception)}
                maxLength={300}
                span={2}
              />
            </>
          );
        }}
      </Loaded>
    </FormModal>
  );
}

function Advances({ staff }) {
  const auth = useAuth();
  const state = useLoad(() => get(`/staff/${staff.id}/advances`), [staff.id]);
  const [asking, setAsking] = useState(false);
  const [approving, setApproving] = useState(null);
  const [refusing, setRefusing] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [settling, setSettling] = useState(null);
  const [note, setNote] = useState("");
  const gone = staff.record_status === "left";
  const done = () => {
    setApproving(null);
    setRefusing(null);
    setCancelling(null);
    setSettling(null);
    setNote("");
    state.reload();
  };
  return (
    <Loaded state={state}>
      {(data) => {
        const m = (value) => money(value, { currency: data.currency });
        return (
          <>
            <Panel
              title="Salary advances"
              pad={false}
              action={
                auth.canWrite && !gone ? (
                  <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => setAsking(true)}>
                    New request
                  </button>
                ) : null
              }
            >
              {data.advances.length ? (
                <div className="hr-table-wrap">
                  <table className="hr-table">
                    <thead>
                      <tr>
                        <th>Request</th>
                        <th className="num">Amount</th>
                        <th>Status</th>
                        {auth.canSeePay ? <th>Paid back</th> : null}
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {data.advances.map((a) => {
                        const [tone, words] = ADVANCE_STATE[a.state] || ["grey", cap(a.state)];
                        const why = a.settled?.note
                          ? `Settled: ${a.settled.note}`
                          : a.decision_note
                            ? `${a.exception ? "Exception" : a.status === "refused" ? "Why" : "Note"}: ${a.decision_note}`
                            : "";
                        return (
                          <tr key={a.id}>
                            <td className="hr-num">
                              {a.form_id ? (
                                <Link className="hr-link" to={`/letters/${a.form_id}`} title="Open and print the form">
                                  {a.ref_no}
                                </Link>
                              ) : (
                                a.ref_no
                              )}
                              <span className="hr-sub">Asked {fmtDay(a.requested_on)}</span>
                              {a.source === "app" ? <span className="hr-sub">In the app, signed</span> : null}
                            </td>
                            <td className="num">
                              {a.approved_amount !== null && a.approved_amount !== a.amount ? (
                                <>
                                  {m(a.approved_amount)}
                                  <span className="hr-sub">asked {m(a.amount)}</span>
                                </>
                              ) : (
                                m(a.amount)
                              )}
                            </td>
                            <td>
                              <Pill tone={tone}>{words}</Pill>
                              {["approved", "refused"].includes(a.status) && a.decided_by ? (
                                <span className="hr-sub">
                                  {a.status === "approved" ? "Approved" : "Refused"} by {a.decided_by}
                                  {a.decided_in === "finance" ? ", finance" : ""}, {fmtDay(String(a.decided_at).slice(0, 10))}
                                </span>
                              ) : null}
                              {a.paid ? (
                                <span className="hr-sub">
                                  Money sent {fmtDay(a.paid.day)} by {PAID_BY[a.paid.method] || a.paid.method}
                                  {a.paid.reference ? `, ${a.paid.reference}` : ""}
                                </span>
                              ) : a.source === "app" && a.status === "approved" ? (
                                <span className="hr-sub">Finance has not sent the money yet</span>
                              ) : null}
                              {why ? <span className="hr-sub">{why}</span> : null}
                            </td>
                            {auth.canSeePay ? (
                              <td>
                                {a.status === "approved" ? (
                                  <>
                                    <span className="hr-nowrap">
                                      {m(a.deducted)} of {num(a.approved_amount)}
                                    </span>
                                    <span className="hr-sub">
                                      {a.next
                                        ? `From ${fmtMonth(a.next.month)} pay${a.per_month ? `, ${m(a.per_month)} a month` : ""}`
                                        : a.state === "settled"
                                          ? `${m(a.settled.amount)} settled`
                                          : a.remaining > 0
                                            ? `${m(a.remaining)} still owed`
                                            : "Nothing owed"}
                                    </span>
                                  </>
                                ) : (
                                  <span className="hr-muted">—</span>
                                )}
                              </td>
                            ) : null}
                            <td className="num">
                              <span className="hr-row-actions">
                                {a.status === "requested" && auth.isManager ? (
                                  <>
                                    <button type="button" className="hr-link" onClick={() => setApproving(a)}>
                                      Approve
                                    </button>
                                    <button type="button" className="hr-link" onClick={() => setRefusing(a)}>
                                      Refuse
                                    </button>
                                  </>
                                ) : null}
                                {a.status === "requested" && auth.canWrite ? (
                                  <button type="button" className="hr-link" onClick={() => setCancelling(a)}>
                                    Cancel
                                  </button>
                                ) : null}
                                {a.state === "repaying" && auth.isManager ? (
                                  <button type="button" className="hr-link hr-link--wrap" onClick={() => setSettling(a)}>
                                    Settle the rest
                                  </button>
                                ) : null}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  No salary advances. A request prints the salary advance request form for the person to sign; once a
                  manager approves it, it comes off the monthly salary in payroll until it is paid back.
                </Empty>
              )}
            </Panel>

            <Panel title="The form's terms today">
              <AdvanceTerms terms={data.terms} />
            </Panel>

            {asking ? <AskAdvance staff={staff} data={data} onClose={() => setAsking(false)} /> : null}
            {approving ? <ApproveAdvance staff={staff} advance={approving} data={data} onClose={() => setApproving(null)} onSaved={done} /> : null}
            {refusing ? (
              <FormModal
                title={`Refuse ${refusing.ref_no}`}
                submitLabel="Refuse"
                danger
                onClose={() => setRefusing(null)}
                onSubmit={async () => {
                  await post(`/advances/${refusing.id}/decision`, { action: "refuse", note });
                  done();
                }}
              >
                <Input label="Why it is refused" value={note} onChange={setNote} required maxLength={300} span={2} />
              </FormModal>
            ) : null}
            {cancelling ? (
              <FormModal
                title={`Cancel ${cancelling.ref_no}?`}
                submitLabel="Cancel the request"
                danger
                onClose={() => setCancelling(null)}
                onSubmit={async () => {
                  await post(`/advances/${cancelling.id}/decision`, { action: "cancel", note });
                  done();
                }}
              >
                <Input label="Note" hint="For example: the person withdrew it" value={note} onChange={setNote} maxLength={300} span={2} />
              </FormModal>
            ) : null}
            {settling ? (
              <FormModal
                title={`Settle the rest of ${settling.ref_no}`}
                submitLabel="Settle"
                danger
                onClose={() => setSettling(null)}
                onSubmit={async () => {
                  await post(`/advances/${settling.id}/settle`, { note });
                  done();
                }}
              >
                <p className="hr-confirm-text" style={{ gridColumn: "span 2" }}>
                  {m(settling.remaining)} is still owed. Settling it stops the deductions in payroll: use it when the rest was
                  paid back in cash, or written off.
                </p>
                <Input label="How it was settled" value={note} onChange={setNote} required maxLength={300} span={2} placeholder="Paid back in cash on …" />
              </FormModal>
            ) : null}
          </>
        );
      }}
    </Loaded>
  );
}

// ------------------------------------------------------------- the file --

function EditFile({ staff, onClose, onSaved }) {
  const people = useLoad(() => get("/staff"), []);
  const [form, set] = useForm({
    name: staff.name || "",
    name_ar: staff.name_ar || "",
    job_title: staff.job_title || "",
    job_title_ar: staff.job_title_ar || "",
    team: staff.team || "",
    shift: staff.shift || "",
    phone: staff.phone || "",
    email: staff.email || "",
    nationality: staff.nationality || "",
    date_of_birth: staff.date_of_birth || "",
    start_date: staff.start_date || "",
    probation_end: staff.probation_end || "",
    contract_type: staff.contract_type || "unlimited",
    contract_end: staff.contract_end || "",
    manager_id: staff.manager?.id || "",
    notes: staff.notes || "",
  });
  const [contact, setContact] = useForm({ name: "", phone: "", relation: "", ...staff.emergency_contact });
  const [opening, setOpening] = useForm({ days: staff.leave_opening?.days || "", as_of: staff.leave_opening?.as_of || "" });
  const managers = [
    { value: "", label: "Nobody" },
    ...(people.data?.staff || []).filter((p) => p.id !== staff.id).map((p) => ({ value: p.id, label: `${p.name}${p.job_title ? ` · ${p.job_title}` : ""}` })),
  ];
  if (form.manager_id && !managers.some((m) => m.value === form.manager_id) && staff.manager) {
    managers.push({ value: staff.manager.id, label: staff.manager.name });
  }
  return (
    <FormModal
      title="Edit file"
      onClose={onClose}
      onSubmit={async () => {
        const result = await patch(`/staff/${staff.id}`, {
          ...form,
          contract_end: form.contract_type === "fixed" ? form.contract_end : "",
          emergency_contact: contact,
          leave_opening: { days: opening.days === "" ? 0 : opening.days, as_of: opening.as_of },
        });
        onSaved(result.staff);
      }}
      wide
    >
      <Input label="Name" value={form.name} onChange={set("name")} required maxLength={120} />
      <Input label="Name in Arabic" value={form.name_ar} onChange={set("name_ar")} dir="rtl" lang="ar" maxLength={120} />
      <Input label="Job title" value={form.job_title} onChange={set("job_title")} maxLength={120} />
      <Input label="Job title in Arabic" value={form.job_title_ar} onChange={set("job_title_ar")} dir="rtl" lang="ar" maxLength={120} />
      <Input label="Team" value={form.team} onChange={set("team")} maxLength={80} />
      <Input label="Shift" value={form.shift} onChange={set("shift")} placeholder="08:00 to 17:00" maxLength={80} hint="A start time here is what “late” is measured from" />
      <Input label="Phone" value={form.phone} onChange={set("phone")} maxLength={40} />
      <Input label="Email" type="email" value={form.email} onChange={set("email")} maxLength={254} />
      <Input label="Nationality" value={form.nationality} onChange={set("nationality")} maxLength={80} />
      <Input label="Date of birth" type="date" value={form.date_of_birth} onChange={set("date_of_birth")} />
      <Input label="Date of joining" type="date" value={form.start_date} onChange={set("start_date")} hint="Leave, sick pay and end of service count from this day" />
      <Input label="Probation ends" type="date" value={form.probation_end} onChange={set("probation_end")} />
      <Select
        label="Contract"
        value={form.contract_type}
        onChange={set("contract_type")}
        options={[
          { value: "unlimited", label: "No end date" },
          { value: "fixed", label: "Fixed term" },
          { value: "part_time", label: "Part time" },
        ]}
      />
      {form.contract_type === "fixed" ? (
        <Input label="Contract ends" type="date" value={form.contract_end} onChange={set("contract_end")} />
      ) : (
        <span />
      )}
      <Select label="Line manager" value={form.manager_id} onChange={set("manager_id")} options={managers} span={2} />
      <Input label="Emergency contact" value={contact.name} onChange={setContact("name")} maxLength={120} />
      <Input label="Their phone" value={contact.phone} onChange={setContact("phone")} maxLength={40} />
      <Input label="Who they are to the person" value={contact.relation} onChange={setContact("relation")} placeholder="Brother" maxLength={60} span={2} />
      <Input
        label="Annual leave carried in, days"
        hint="For people who joined before the HR portal: the balance on the day below"
        type="number"
        step="0.5"
        value={opening.days}
        onChange={setOpening("days")}
      />
      <Input label="Balance as of" type="date" value={opening.as_of} onChange={setOpening("as_of")} />
      <Input label="Notes" type="textarea" value={form.notes} onChange={set("notes")} maxLength={2000} span={2} />
    </FormModal>
  );
}

function LeavingForm({ staff, onClose, onSaved }) {
  const [form, set] = useForm({ last_working_day: "", reason: "" });
  return (
    <FormModal
      title={`${staff.name} is leaving`}
      submitLabel="Start the checklist"
      onClose={onClose}
      onSubmit={async () => {
        await post(`/staff/${staff.id}/leaving`, form);
        onSaved();
      }}
    >
      <Input label="Last working day" type="date" value={form.last_working_day} onChange={set("last_working_day")} required />
      <span />
      <Input label="Reason" hint="Such as: resigned, contract ended" type="textarea" value={form.reason} onChange={set("reason")} maxLength={300} span={2} />
      <p className="hr-hint" style={{ gridColumn: "span 2" }}>
        Payroll pays this person up to the last working day and adds end of service and unused leave to the last payslip.
      </p>
    </FormModal>
  );
}

function FromApps({ apps, currency }) {
  const m = (value) => money(value, { currency, decimals: 2 });
  const rows = [
    ["App login", apps.account_active ? "Active" : "Switched off", ""],
    ["Right now", apps.status, apps.online_since ? `Online since ${apps.online_since}` : ""],
    ["Van", apps.van ? apps.van.plate : "None assigned", apps.van?.istimara_expires ? `Istimara to ${fmtDay(apps.van.istimara_expires)}` : ""],
    ["Jobs this month", String(apps.jobs_this_month), `${apps.audited_jobs_this_month} audited by finance`],
    ["Audited profit", m(apps.audited_profit_this_month), "This month, on audited jobs"],
    ["Cash held", m(apps.cash_held), apps.cash_held > 0 ? "Not yet handed to finance" : "Nothing to hand in"],
    ["Money requests", String(apps.open_money_requests), "Still open"],
  ];
  return (
    <Panel title="From the Sanad system">
      <ul className="hr-sys">
        {rows.map(([label, value, sub]) => (
          <li key={label}>
            <span className="hr-sys-label">{label}</span>
            <span>
              <span className="hr-strong">{value}</span>
              {sub ? <span className="hr-sub">{sub}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** "From the QID read on 13 Dec 2026": where a fact on the file came from, when a document's scan filled it. */
const fromDocument = (staff, key) => {
  const source = staff.sources?.[key];
  return source ? `From the ${source.label}${source.at ? ` read on ${fmtDay(source.at)}` : ""}` : undefined;
};

function StaffFile() {
  const { id } = useParams();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const state = useLoad(() => get(`/staff/${id}`), [id, auth.viewing?.code]);
  const [dialog, setDialog] = useState("");
  const [leaveVersion, setLeaveVersion] = useState(0);

  return (
    <div className="hr-page">
      <div>
        <Link to="/staff" className="hr-link" style={{ fontSize: 14 }}>
          ← Staff
        </Link>
      </div>
      <Loaded state={state}>
        {({ staff, documents, leave, upcoming_leave: upcoming, from_apps: apps, checks, can_see_pay: seesPay, can_read_documents: canRead }) => {
          const tabs = [
            { key: "documents", label: "Documents", count: documents.length, hot: staff.docs?.tone === "red" },
            seesPay ? { key: "pay", label: "Contract and pay" } : null,
            { key: "leave", label: "Leave" },
            { key: "letters", label: "Letters" },
            { key: "advances", label: "Advances" },
            seesPay ? { key: "history", label: "History" } : null,
          ].filter(Boolean);
          const wanted = params.get("tab");
          const tab = tabs.some((t) => t.key === wanted) ? wanted : "documents";
          const gone = staff.record_status === "left";
          const leavingNow = staff.record_status === "leaving";
          const contact = staff.emergency_contact || {};
          const probationOver = staff.probation_end && staff.probation_end < new Date().toISOString().slice(0, 10);
          const decision = staff.probation_decision;
          const probationText = staff.probation_end
            ? decision?.outcome === "passed" && decision.end === staff.probation_end
              ? `Passed probation ${fmtDay(staff.probation_end)}`
              : `Probation ${probationOver ? "ended" : "ends"} ${fmtDay(staff.probation_end)}${decision?.outcome === "extended" ? " (extended)" : ""}`
            : undefined;
          const toLook = (checks?.open?.length || 0) + (checks?.deadlines?.length || 0);
          return (
            <>
              <Panel>
                <div className="hr-header" style={{ alignItems: "center" }}>
                  <div className="hr-profile">
                    <Avatar name={staff.name} size={72} />
                    <div>
                      <h1 className="hr-profile-name">
                        {staff.name}
                        {staff.name_ar ? (
                          <span className="hr-ar" dir="rtl" lang="ar">
                            {staff.name_ar}
                          </span>
                        ) : null}
                      </h1>
                      <div className="hr-profile-meta">
                        <StatusPill row={staff} />
                        <span>{[staff.job_title, staff.team].filter(Boolean).join(" · ") || cap(staff.kind)}</span>
                        <span className="hr-dot-sep hr-num">{staff.staff_no}</span>
                        {staff.start_date ? (
                          <span className="hr-dot-sep">
                            Started {fmtDay(staff.start_date)} ({staff.service})
                          </span>
                        ) : null}
                        {staff.phone ? <span className="hr-dot-sep hr-num">{staff.phone}</span> : null}
                      </div>
                    </div>
                  </div>
                  {auth.canWrite ? (
                    <div className="hr-actions">
                      {!gone ? (
                        <button type="button" className="settlement-secondary-btn" onClick={() => setDialog("leave")}>
                          Enter leave
                        </button>
                      ) : null}
                      {leavingNow ? (
                        <Link className="settlement-secondary-btn" to="/leaving">
                          Leaving checklist
                        </Link>
                      ) : null}
                      {!gone && !leavingNow ? (
                        <button type="button" className="settlement-secondary-btn" onClick={() => setDialog("leaving")}>
                          Start leaving checklist
                        </button>
                      ) : null}
                      <button type="button" className="primary-btn" onClick={() => setDialog("edit")}>
                        Edit file
                      </button>
                    </div>
                  ) : null}
                </div>
                <dl className="hr-fields hr-file-facts">
                  <Field label="Nationality" value={staff.nationality || "Not set"} sub={fromDocument(staff, "nationality")} />
                  <Field label="Born" value={fmtDay(staff.date_of_birth) || "Not set"} sub={fromDocument(staff, "date_of_birth")} />
                  <Field label="Line manager" value={staff.manager?.name || "Nobody"} sub={staff.manager?.job_title} />
                  <Field
                    label="Contract"
                    value={
                      staff.contract_type === "fixed"
                        ? `Fixed term${staff.contract_end ? ` to ${fmtDay(staff.contract_end)}` : ""}`
                        : staff.contract_type === "part_time"
                          ? "Part time"
                          : "No end date"
                    }
                    sub={[probationText, fromDocument(staff, "contract_end") || fromDocument(staff, "start_date")].filter(Boolean).join(" · ") || undefined}
                  />
                  <Field
                    label="Emergency contact"
                    value={contact.name ? `${contact.name}${contact.relation ? ` (${contact.relation})` : ""}` : "Not set"}
                    sub={contact.phone}
                  />
                </dl>
              </Panel>

              <Tabs active={tab} tabs={tabs.map((t) => ({ ...t, onClick: () => setParams({ tab: t.key }, { replace: true }) }))} />

              <div className="hr-grid hr-grid--main-side">
                <div className="hr-stack">
                  {tab === "documents" ? (
                    <Documents employeeId={staff.id} documents={documents} canRead={Boolean(canRead)} onChange={() => state.reload()} />
                  ) : null}
                  {tab === "pay" && seesPay ? <Pay employeeId={staff.id} /> : null}
                  {tab === "leave" ? <PersonLeave employeeId={staff.id} version={leaveVersion} /> : null}
                  {tab === "letters" ? <Letters staff={staff} /> : null}
                  {tab === "advances" ? <Advances staff={staff} /> : null}
                  {tab === "history" && seesPay ? (
                    <Activity employeeId={staff.id} timezone={auth.viewing?.timezone} title="What happened on this file" />
                  ) : null}
                </div>
                <div className="hr-stack">
                  {checks && (toLook || checks.seen?.length) ? (
                    <Panel
                      title="Needs a look"
                      count={toLook}
                      action={
                        <Link to="/checks" className="hr-link" style={{ fontSize: 13 }}>
                          Everyone
                        </Link>
                      }
                    >
                      {toLook ? null : <p className="hr-muted hr-checks-none">The file agrees with its documents.</p>}
                      <CheckList employeeId={staff.id} checks={checks} onChange={() => state.reload()} />
                    </Panel>
                  ) : null}
                  {apps ? <FromApps apps={apps} currency={auth.currency} /> : null}
                  <Panel title="Leave">
                    {leave?.known ? (
                      <dl className="hr-fields" style={{ "--cols": 2 }}>
                        <Field
                          label="Annual leave left"
                          value={days(leave.left)}
                          sub={`${leave.yearly} a year${leave.waiting ? ` · ${days(leave.waiting)} waiting` : ""}`}
                        />
                        <Field label="Sick leave this year" value={days(leave.sick_this_year)} />
                      </dl>
                    ) : (
                      <p className="hr-muted" style={{ margin: 0, fontSize: 13 }}>
                        Add the date of joining to work out the leave balance.
                      </p>
                    )}
                    {upcoming.length ? (
                      <ul className="hr-list" style={{ marginTop: 14 }}>
                        {upcoming.map((l) => (
                          <li key={l.id}>
                            <span>
                              <LeavePill type={l.type} />{" "}
                              <span className="hr-num">
                                {fmtDay(l.from, { year: false })} to {fmtDay(l.to)}
                              </span>
                            </span>
                            <span className="hr-muted">{l.status === "approved" ? days(l.days) : "Waiting"}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </Panel>
                  {staff.notes ? (
                    <Panel title="Notes">
                      <p className="hr-file-notes">{staff.notes}</p>
                    </Panel>
                  ) : null}
                </div>
              </div>

              {dialog === "edit" ? (
                <EditFile
                  staff={staff}
                  onClose={() => setDialog("")}
                  onSaved={() => {
                    setDialog("");
                    state.reload();
                  }}
                />
              ) : null}
              {dialog === "leave" ? (
                <LeaveForm
                  employeeId={staff.id}
                  name={staff.name}
                  onClose={() => setDialog("")}
                  onSaved={() => {
                    setDialog("");
                    setLeaveVersion((v) => v + 1);
                    state.reload();
                    setParams({ tab: "leave" }, { replace: true });
                  }}
                />
              ) : null}
              {dialog === "leaving" ? <LeavingForm staff={staff} onClose={() => setDialog("")} onSaved={() => navigate("/leaving")} /> : null}
            </>
          );
        }}
      </Loaded>
    </div>
  );
}

export default StaffFile;
