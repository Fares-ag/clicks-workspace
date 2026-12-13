import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { get, post, del, sendForm, fileUrl } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
  PageHeader,
  Panel,
  Person,
  SummaryCard,
  Tabs,
  Empty,
  Loaded,
  Notice,
  Modal,
  FormModal,
  Confirm,
  Input,
  ScanPicker,
  hasTwoSides,
  useLoad,
  useAction,
  num,
  fmtDay,
} from "../components/ui.jsx";
import { DocPill, days } from "../components/shared.jsx";
import "./Documents.css";

// Every document with an expiry date (GET /documents): what has run out,
// what is about to, and who is allowed to keep working in the meantime.
// A technician's work permit and driving licence dates come from the
// technician app, a van's Istimara from Vehicles.

const APP_TYPES = ["work_permit", "driving_licence"];
const OVERRIDE_MAX_DAYS = 60;

const BUCKETS = {
  expired: (d) => d.state === "expired",
  week: (d) => d.state === "due" && d.days_left <= 7,
  month: (d) => d.state === "due" && d.days_left > 7 && d.days_left <= 30,
  later: (d) => d.state === "due" && d.days_left > 30,
};

const shownName = (name) => String(name || "").trim() || "—";

/** Today in the country being looked at, as the server counts days. */
function todayIn(timezone) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "Asia/Qatar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

const addDays = (day, count) => new Date(Date.parse(`${day}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10);

/** The kinds of document in a list, for a card's small line. */
function kinds(rows) {
  const labels = [...new Set(rows.map((r) => r.label).filter(Boolean))];
  if (!labels.length) return "None";
  return labels.length > 3 ? `${labels.slice(0, 3).join(", ")} and more` : labels.join(", ");
}

// ---------------------------------------------------------------- dialogs --

function About({ row }) {
  return (
    <p className="hr-docs-about">
      <strong>{row.label}</strong> · {shownName(row.employee_name)}
      {row.expires ? ` · ${row.days_left < 0 ? "expired" : "expires"} ${fmtDay(row.expires)}` : ""}
    </p>
  );
}

/** PATCH /documents/:id: number, dates, note and scans. Only what changed is sent. */
function EditDocument({ row, onClose, onSaved }) {
  const [number, setNumber] = useState(row.number || "");
  const [issued, setIssued] = useState(row.issued || "");
  const [expires, setExpires] = useState(row.expires || "");
  const [note, setNote] = useState(row.note || "");
  const [front, setFront] = useState(null);
  const [back, setBack] = useState(null);
  const [oneFile, setOneFile] = useState(Boolean(row.both_sides));

  const submit = async () => {
    const fields = {};
    if (number.trim() !== (row.number || "")) fields.number = number.trim();
    if (issued !== (row.issued || "")) fields.issued = issued;
    // Sending the expiry at all ends a permission to keep working, so it goes only when it changed.
    if (expires !== (row.expires || "")) fields.expires = expires;
    if (note.trim() !== (row.note || "")) fields.note = note.trim();
    if (hasTwoSides(row.type)) {
      if (front) fields.front = front;
      if (back) fields.back = back;
      if (oneFile && front) fields.both_sides = "1";
    } else if (front || back) {
      // Any document but a QID is one file.
      fields.front = front || back;
    }
    if (!Object.keys(fields).length) {
      onClose();
      return;
    }
    await sendForm(`/documents/${row.id}`, fields, "PATCH");
    await onSaved();
  };

  return (
    <FormModal title="Update document" onClose={onClose} onSubmit={submit}>
      <About row={row} />
      <Input label="Number" value={number} onChange={setNumber} maxLength={80} autoComplete="off" />
      <Input label="Issued" type="date" value={issued} onChange={setIssued} />
      <Input
        label="Expires"
        type="date"
        value={expires}
        onChange={setExpires}
        hint={row.from_app ? "Also changes the date in the technician app" : undefined}
      />
      <Input label="Note" value={note} onChange={setNote} maxLength={500} />
      <ScanPicker
        front={front}
        back={back}
        onFront={setFront}
        onBack={setBack}
        oneFile={oneFile}
        onOneFile={setOneFile}
        hasFront={Boolean(row.has_front)}
        hasBack={Boolean(row.has_back)}
        bothOnFile={Boolean(row.both_sides)}
        sides={hasTwoSides(row.type)}
      />
      {row.state === "override" ? (
        <p className="hr-hint" style={{ gridColumn: "1 / -1", margin: 0 }}>
          A new expiry date ends the permission to keep working until {fmtDay(row.override_until)}.
        </p>
      ) : null}
    </FormModal>
  );
}

/**
 * Lets a person keep working past an expired document, for 60 days at most.
 * A date that lives in the technician app has no document of its own yet,
 * so it is allowed through the person's file.
 */
function AllowUntil({ row, today, onClose, onSaved }) {
  const [until, setUntil] = useState(row.override_until || "");
  const [reason, setReason] = useState(row.override_reason || "");
  const stop = useAction();
  const send = (body) =>
    row.id
      ? post(`/documents/${row.id}/override`, body)
      : post(`/staff/${row.employee_id}/documents/override`, { type: row.type, ...body });

  const submit = async () => {
    await send({ until, reason: reason.trim() });
    await onSaved();
  };
  const stopNow = () =>
    stop.run(async () => {
      await send({ until: null, reason: "" });
      await onSaved();
    });

  return (
    <FormModal title="Allow until" submitLabel="Allow" onClose={onClose} onSubmit={submit}>
      <About row={row} />
      <Input
        label="Allow until"
        type="date"
        value={until}
        onChange={setUntil}
        min={today}
        max={addDays(today, OVERRIDE_MAX_DAYS)}
        required
        hint={`${OVERRIDE_MAX_DAYS} days from today at most`}
      />
      <Input
        label="Reason"
        type="textarea"
        value={reason}
        onChange={setReason}
        maxLength={300}
        required
        span={2}
        hint="Why this person may keep working. It is kept in the HR log."
      />
      {row.state === "override" ? (
        <p className="hr-hint" style={{ gridColumn: "1 / -1", margin: 0 }}>
          Allowed until {fmtDay(row.override_until)} now.{" "}
          <button type="button" className="hr-link" disabled={stop.busy} onClick={stopNow}>
            {stop.busy ? "Stopping…" : "Stop allowing"}
          </button>
        </p>
      ) : null}
      {stop.error ? (
        <div style={{ gridColumn: "1 / -1" }}>
          <Notice tone="red">{stop.error}</Notice>
        </div>
      ) : null}
    </FormModal>
  );
}

/** A scan, fetched with the sign-in and shown from memory; forgotten when the viewer closes. */
function ScanViewer({ scan, onClose }) {
  const [file, setFile] = useState({ url: "", type: "", error: "" });
  useEffect(() => {
    let closed = false;
    let made = "";
    fileUrl(scan.id)
      .then(({ url, type }) => {
        if (closed) {
          URL.revokeObjectURL(url);
          return;
        }
        made = url;
        setFile({ url, type: type || "", error: "" });
      })
      .catch((err) => {
        if (!closed) setFile({ url: "", type: "", error: err?.message || "The scan could not be opened. Try again." });
      });
    return () => {
      closed = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [scan.id]);

  const isImage = file.type.startsWith("image/");
  const isPdf = file.type === "application/pdf";
  return (
    <Modal title={scan.title} onClose={onClose} wide>
      {file.error ? <Notice tone="red">{file.error}</Notice> : null}
      {!file.error && !file.url ? (
        <div className="hr-loading" role="status">
          Loading…
        </div>
      ) : null}
      {file.url ? (
        <>
          <div className="hr-docs-scan">
            {isImage ? <img src={file.url} alt={scan.title} /> : null}
            {isPdf ? <iframe src={file.url} title={scan.title} /> : null}
            {!isImage && !isPdf ? <Empty>This file cannot be shown here.</Empty> : null}
          </div>
          {isPdf ? (
            <p className="hr-docs-scan-foot">
              <a className="hr-link" href={file.url} target="_blank" rel="noopener noreferrer">
                Open in a new tab
              </a>
            </p>
          ) : null}
          {!isImage && !isPdf ? (
            <p className="hr-docs-scan-foot">
              <a className="hr-link" href={file.url} download={scan.title}>
                Download
              </a>
            </p>
          ) : null}
        </>
      ) : null}
    </Modal>
  );
}

// ------------------------------------------------------------------ table --

function DocTable({ rows, auth, empty, onEdit, onAllow, onRemove, onView }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const acts = auth.canWrite || auth.isManager;
  return (
    <div className="hr-table-wrap">
      <table className="hr-table">
        <thead>
          <tr>
            <th>Person or van</th>
            <th>Document</th>
            <th>Expires</th>
            <th>When</th>
            <th>Scans</th>
            {acts ? <th aria-label="Actions" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const name = shownName(row.employee_name);
            const person = <Person name={name} sub={row.job_title} size={32} />;
            const ownRecord = Boolean(row.id) && !row.van;
            const canEdit = auth.canWrite && ownRecord;
            const appDate = !row.van && row.from_app && row.employee_id && APP_TYPES.includes(row.type);
            const canAllow =
              auth.isManager && (row.state === "expired" || row.state === "override") && (ownRecord || appDate);
            const canOpenFile = auth.canWrite && !row.id && !row.van && row.employee_id;
            return (
              <tr
                key={row.id || `${row.employee_id}-${row.type}-${row.number}-${i}`}
                className={row.state === "expired" ? "hr-row-flag" : ""}
              >
                <td>
                  {row.employee_id ? (
                    <Link to={`/staff/${row.employee_id}?tab=documents`} className="hr-docs-person">
                      {person}
                    </Link>
                  ) : (
                    person
                  )}
                </td>
                <td>
                  <span className="hr-strong">{row.label}</span>
                  {row.number && !row.van ? <span className="hr-sub hr-num">{row.number}</span> : null}
                  {row.van ? (
                    <span className="hr-sub">Date from Vehicles</span>
                  ) : row.from_app ? (
                    <span className="hr-sub">Date from the technician app</span>
                  ) : null}
                  {row.state === "override" && row.override_reason ? (
                    <span className="hr-sub hr-docs-reason">Allowed: {row.override_reason}</span>
                  ) : null}
                  {row.note ? <span className="hr-sub">{row.note}</span> : null}
                </td>
                <td className="hr-num">{fmtDay(row.expires)}</td>
                <td>
                  <DocPill doc={row} />
                </td>
                <td>
                  {row.front || row.back ? (
                    <span className="hr-docs-scans">
                      {row.front && row.both_sides ? (
                        <button
                          type="button"
                          className="hr-link"
                          onClick={() => onView({ id: row.front, title: `${row.label} front and back · ${name}` })}
                        >
                          Front and back
                        </button>
                      ) : row.front ? (
                        <button
                          type="button"
                          className="hr-link"
                          onClick={() => onView({ id: row.front, title: `${row.label}${hasTwoSides(row.type) ? " front" : ""} · ${name}` })}
                        >
                          {hasTwoSides(row.type) ? "Front" : "Scan"}
                        </button>
                      ) : null}
                      {row.back ? (
                        <button
                          type="button"
                          className="hr-link"
                          onClick={() => onView({ id: row.back, title: `${row.label} back · ${name}` })}
                        >
                          Back
                        </button>
                      ) : null}
                    </span>
                  ) : (
                    <span className="hr-muted">None</span>
                  )}
                </td>
                {acts ? (
                  <td className="num">
                    <span className="hr-row-actions hr-docs-actions">
                      {canEdit ? (
                        <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => onEdit(row)}>
                          {row.state === "ok" ? "Edit" : "Upload renewed"}
                        </button>
                      ) : null}
                      {canOpenFile ? (
                        <Link to={`/staff/${row.employee_id}?tab=documents`} className="settlement-secondary-btn hr-btn-sm">
                          Open file
                        </Link>
                      ) : null}
                      {canAllow ? (
                        <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => onAllow(row)}>
                          Allow until
                        </button>
                      ) : null}
                      {canEdit && !row.from_app ? (
                        <button type="button" className="hr-link hr-docs-remove" onClick={() => onRemove(row)}>
                          Remove
                        </button>
                      ) : null}
                    </span>
                  </td>
                ) : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------- page --

function Documents() {
  const auth = useAuth();
  const [tab, setTab] = useState("soon");
  const [bucket, setBucket] = useState("");
  const [editing, setEditing] = useState(null);
  const [allowing, setAllowing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [viewing, setViewing] = useState(null);

  // Everything that is not simply valid; the valid ones are asked for when their tab opens.
  const main = useLoad(() => get("/documents"), []);
  const valid = useLoad(() => (tab === "ok" ? get("/documents?state=ok") : Promise.resolve(null)), [tab === "ok"]);

  const reload = () => Promise.all([main.reload(), tab === "ok" ? valid.reload() : null]);
  const saved = (close) => async () => {
    await reload();
    close(null);
  };
  const today = todayIn(auth.viewing?.timezone);
  const windowDays = Math.max(0, ...(main.data?.reminder_days || []));

  const pickTab = (key) => () => {
    setTab(key);
    setBucket("");
  };
  const pickBucket = (key) => () => {
    setTab("soon");
    setBucket((now) => (now === key && tab === "soon" ? "" : key));
  };
  const table = { auth, onEdit: setEditing, onAllow: setAllowing, onRemove: setRemoving, onView: setViewing };

  return (
    <div className="hr-page">
      <PageHeader
        title="Documents"
        subtitle={`QIDs, passports, work permits, driving licences, medicals and van Istimaras, listed${
          windowDays ? ` from ${days(windowDays)}` : ""
        } before they run out.`}
      >
        <Link to="/settings" className="settlement-secondary-btn">
          Reminder settings
        </Link>
      </PageHeader>

      <Loaded state={main}>
        {(data) => {
          const all = data.documents || [];
          const counts = data.counts || {};
          const inBucket = (key) => all.filter(BUCKETS[key]);
          const week = inBucket("week");
          const month = inBucket("month");
          const later = inBucket("later");
          const soon = (counts.expired || 0) + (counts.override || 0) + (counts.due || 0);
          const rows =
            tab === "override" ? all.filter((d) => d.state === "override") : bucket ? inBucket(bucket) : all;
          const cards = [
            {
              key: "expired",
              label: "Expired",
              value: num(counts.expired),
              tone: "red",
              lines: [
                data.block_expired
                  ? `Technician app blocks after ${days(data.grace_days ?? 0)}`
                  : "Technician app does not block yet",
                ...(counts.override ? [`${num(counts.override)} more allowed for now`] : []),
              ],
            },
            { key: "week", label: "In the next 7 days", value: num(week.length), tone: "red", lines: [kinds(week)] },
            { key: "month", label: "In 8 to 30 days", value: num(month.length), tone: "amber", lines: [kinds(month)] },
            {
              key: "later",
              label: windowDays > 30 ? `In 31 to ${windowDays} days` : "Later than 30 days",
              value: num(later.length),
              tone: "grey",
              lines: [kinds(later)],
            },
          ];
          return (
            <>
              <div className="hr-sums" style={{ "--cols": 4 }}>
                {cards.map(({ key, ...card }) => (
                  <button
                    key={key}
                    type="button"
                    className="hr-docs-card"
                    aria-pressed={tab === "soon" && bucket === key}
                    onClick={pickBucket(key)}
                  >
                    <SummaryCard {...card} active={tab === "soon" && bucket === key} />
                  </button>
                ))}
              </div>

              <Tabs
                active={tab}
                tabs={[
                  { key: "soon", label: "Running out", count: num(soon), hot: soon > 0, onClick: pickTab("soon") },
                  { key: "override", label: "Allowed for now", count: num(counts.override), onClick: pickTab("override") },
                  { key: "ok", label: "Valid", count: num(counts.ok), onClick: pickTab("ok") },
                ]}
              />

              <Panel pad={false}>
                {tab === "ok" ? (
                  <Loaded state={valid}>
                    {(answer) => (
                      <>
                        <DocTable rows={answer.documents || []} empty="No valid documents with an expiry date yet." {...table} />
                        {(answer.documents || []).length >= 500 ? (
                          <div className="hr-table-foot">
                            <span>Only the 500 that expire first are listed.</span>
                          </div>
                        ) : null}
                      </>
                    )}
                  </Loaded>
                ) : (
                  <>
                    <DocTable
                      rows={rows}
                      empty={
                        tab === "override"
                          ? "No one is working past an expired document."
                          : bucket
                            ? "No documents here."
                            : "No documents are running out."
                      }
                      {...table}
                    />
                    {rows.length ? (
                      <div className="hr-table-foot">
                        <span>
                          Showing {num(rows.length)} {rows.length === 1 ? "document" : "documents"}
                          {all.length >= 500 ? ". Only the 500 most urgent are listed." : ""}
                        </span>
                        {bucket ? (
                          <button type="button" className="hr-link" onClick={() => setBucket("")}>
                            Show all
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}
              </Panel>
            </>
          );
        }}
      </Loaded>

      {editing ? <EditDocument row={editing} onClose={() => setEditing(null)} onSaved={saved(setEditing)} /> : null}
      {allowing ? (
        <AllowUntil row={allowing} today={today} onClose={() => setAllowing(null)} onSaved={saved(setAllowing)} />
      ) : null}
      {removing ? (
        <Confirm
          title="Remove document"
          confirmLabel="Remove"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await del(`/documents/${removing.id}`);
            await saved(setRemoving)();
          }}
        >
          Remove the {removing.label} of {shownName(removing.employee_name)}? Its number, dates and scans are deleted
          for good.
          {removing.from_app ? " The expiry date stays, because it comes from the technician app." : ""}
        </Confirm>
      ) : null}
      {viewing ? <ScanViewer scan={viewing} onClose={() => setViewing(null)} /> : null}
    </div>
  );
}

export default Documents;
