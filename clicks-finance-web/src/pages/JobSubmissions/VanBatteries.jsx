import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  useAddVanBatteriesMutation,
  useAnswerMissingBatteryMutation,
  useCountVanBatteriesMutation,
  useListVanBatteriesQuery,
} from "../../store/papersApi";
import { cur } from "../../utils/market";
import { Choices, Dialog, Field, Loaded, Notice, Ok, PageHead, Pill, TheySee, Tiles } from "./parts.jsx";
import { amountFrom, errorText, firstName, plain, plural, shortDay, withCurrency } from "./papersUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./JobSubmissions.css";

const keyOf = (row) => `${row.technician_id}|${row.size}`;

export function AddBatteriesDialog({ technicians, start = "", onClose, onDone }) {
  const [technicianId, setTechnicianId] = useState(start || technicians[0]?.id || "");
  const [size, setSize] = useState("");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");
  const [add, { isLoading }] = useAddVanBatteriesMutation();
  const ready = technicianId && size.trim() && /^[1-9]\d{0,2}$/.test(quantity.trim()) && amountFrom(price, { zero: true }) !== null;
  const submit = async () => {
    setError("");
    try {
      await add({ technician_id: technicianId, size: size.trim(), quantity: Number(quantity), unit_cost: amountFrom(price, { zero: true }) }).unwrap();
      onDone();
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog
      title="Add batteries to a van"
      sub="For batteries already in the van. New ones come in with their van receipt."
      busy={isLoading}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Add them"
      submitDisabled={!ready}
      error={error}
    >
      <Field label="Technician">
        <select value={technicianId} onChange={(e) => setTechnicianId(e.target.value)}>
          {technicians.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="jp-grid jp-grid--3">
        <Field label="Battery">
          <input value={size} placeholder="70Ah" maxLength={40} onChange={(e) => setSize(e.target.value)} />
        </Field>
        <Field label="How many">
          <input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field label={`Price each (${cur()})`}>
          <input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
      </div>
    </Dialog>
  );
}

function MissingDialog({ row, missing, onClose, onDone }) {
  const [action, setAction] = useState("charge");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [answer, { isLoading }] = useAnswerMissingBatteryMutation();
  const many = missing.quantity > 1;
  const example = Math.max(1500, Math.ceil((missing.value * 2) / 500) * 500);
  const submit = async () => {
    setError("");
    try {
      await answer({ id: missing.id, action, reason: reason.trim() }).unwrap();
      onDone(action);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <Dialog
      title={many ? `${missing.quantity} batteries are missing` : "1 battery is missing"}
      sub={`${row.technician.name} · ${missing.size} · bought for ${plain(missing.value)}${missing.receipt_no ? `, receipt ${missing.receipt_no}` : ""}`}
      busy={isLoading}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Save"
      submitDisabled={action === "not_charge" && reason.trim().length < 3}
      error={error}
    >
      <Choices
        name="missing"
        value={action}
        onChange={setAction}
        options={[
          { value: "charge", label: `Take ${plain(missing.value)} off the next money request`, hint: `The technician pays for ${many ? "them" : "it"}` },
          { value: "found", label: many ? "They were found, count again" : "It was found, count again" },
          { value: "not_charge", label: many ? "Don’t charge for them" : "Don’t charge for it", hint: "You write why" },
        ]}
      />
      {action === "charge" ? (
        <>
          <dl className="jp-lines jp-lines--boxed">
            <div>
              <dt>For example, the next request</dt>
              <dd>{plain(example)}</dd>
            </div>
            <div>
              <dt>Missing battery</dt>
              <dd>− {plain(missing.value)}</dd>
            </div>
            <div>
              <dt>You send</dt>
              <dd>{plain(example - missing.value)}</dd>
            </div>
          </dl>
          <TheySee>
            {`${withCurrency(missing.value)} comes off your next money request: ${many ? `${missing.quantity} ${missing.size} batteries are` : `one ${missing.size} battery is`} missing.`}
          </TheySee>
        </>
      ) : null}
      {action === "not_charge" ? (
        <Field label="Why (needed)">
          <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
    </Dialog>
  );
}

function RowState({ row, typed, onOpen }) {
  const open = row.missing.find((m) => m.status === "open");
  if (open) {
    return (
      <button type="button" className="jp-btn" onClick={() => onOpen(open)}>
        {open.quantity} missing
      </button>
    );
  }
  if (typed !== "") {
    const n = Number(typed);
    if (n === row.expected) return <Ok>Correct</Ok>;
    return n < row.expected ? <Pill tone="red">{row.expected - n} missing</Pill> : <Pill tone="amber">{n - row.expected} more</Pill>;
  }
  const charged = row.missing.filter((m) => m.status === "charged");
  if (charged.length) return <Pill tone="amber">Comes off the next money request</Pill>;
  if (row.last_count) {
    return (
      <span className="jp-muted">
        {row.last_count.counted === row.last_count.expected ? "Correct" : "Counted"} {shortDay(row.last_count.at)}
      </span>
    );
  }
  return <span className="jp-muted">Not counted yet</span>;
}

function VanBatteriesPage({ data }) {
  const [counted, setCounted] = useState({});
  const [notice, setNotice] = useState(null);
  const [missing, setMissing] = useState(null);
  const [adding, setAdding] = useState(null);
  const [picked, setPicked] = useState("");
  const [count, { isLoading }] = useCountVanBatteriesMutation();
  const typed = data.rows.filter((row) => (counted[keyOf(row)] ?? "") !== "");
  const valid = typed.every((row) => /^\d{1,3}$/.test(counted[keyOf(row)].trim()));
  const people = [
    ...new Map([...data.rows.map((r) => [r.technician_id, r.technician.name]), ...data.not_counted_yet.map((t) => [t.id, t.name])]),
  ]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const shown = picked || data.rows[0]?.technician_id || "";
  const uses = data.rows
    .filter((r) => r.technician_id === shown)
    .flatMap((r) => r.lots.flatMap((l) => l.uses.map((u) => ({ ...u, size: r.size }))))
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, 12);
  const shownName = people.find((p) => p.id === shown)?.name || "";

  const save = async () => {
    setNotice(null);
    let first = null;
    const failed = [];
    const left = { ...counted };
    for (const row of typed) {
      try {
        const done = await count({ technician_id: row.technician_id, size: row.size, counted: Number(counted[keyOf(row)]) }).unwrap();
        delete left[keyOf(row)];
        if (done.missing && !first) first = { row, missing: done.missing };
      } catch (err) {
        failed.push(`${row.technician.name}, ${row.size}: ${errorText(err)}`);
      }
    }
    setCounted(left);
    if (failed.length) setNotice({ error: true, text: failed.join(" ") });
    else setNotice({ text: "The count is saved." });
    if (first) setMissing(first);
  };

  return (
    <div className="money-page jp-page">
      <PageHead
        title="Van batteries"
        sub="Count them when the technician comes for the settlement."
        back={
          <Link to="/job-submissions" className="jp-back">
            ← Job submissions
          </Link>
        }
      >
        <button type="button" className="settlement-secondary-btn" onClick={() => setAdding("any")}>
          Add batteries
        </button>
        <button type="button" className="jp-btn" disabled={!typed.length || !valid || isLoading} onClick={save}>
          {isLoading ? "Saving…" : "Save count"}
        </button>
      </PageHead>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <Tiles
        items={[
          { label: "Should be in the vans", value: data.total },
          { label: "Value", value: plain(data.value) },
          { label: "Missing", value: data.missing, tone: data.missing ? "red" : "" },
        ]}
      />
      <section className="jp-card jp-card--table">
        <div className="money-table-wrap">
          <table className="money-table jp-table">
            <thead>
              <tr>
                <th>Technician</th>
                <th>Battery</th>
                <th>Bought</th>
                <th>Used on jobs</th>
                <th>Should be in the van</th>
                <th>Counted</th>
                <th aria-label="Result" />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr key={keyOf(row)}>
                  <td className="jp-id">
                    <button type="button" className="mr-link-btn" onClick={() => setPicked(row.technician_id)}>
                      {row.technician.name}
                    </button>
                  </td>
                  <td data-label="Battery">{row.size}</td>
                  <td data-label="Bought">{row.bought}</td>
                  <td data-label="Used on jobs">{row.used}</td>
                  <td data-label="Should be in the van" className="jp-id">{row.expected}</td>
                  <td data-label="Counted">
                    <input
                      inputMode="numeric"
                      placeholder="Count"
                      aria-label={`${row.technician.name}, ${row.size}: counted`}
                      value={counted[keyOf(row)] ?? ""}
                      onChange={(e) => setCounted({ ...counted, [keyOf(row)]: e.target.value })}
                    />
                  </td>
                  <td data-label="Result">
                    <RowState row={row} typed={(counted[keyOf(row)] ?? "").trim()} onOpen={(m) => setMissing({ row, missing: m })} />
                  </td>
                </tr>
              ))}
              {!data.rows.length ? (
                <tr>
                  <td colSpan={7} className="money-empty">No batteries are counted yet. Add what is in each van today.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
      {uses.length ? (
        <section className="jp-card">
          <div className="jp-card-head">
            <h2>Where {firstName(shownName)}’s batteries went</h2>
          </div>
          <div className="jp-uses">
            {uses.map((u) => (
              <Link key={`${u.job_id}-${u.size}`} to={`/job-submissions/${u.job_id}`}>
                <strong>Job {u.job_reference}</strong>
                <span>{`${u.size} · ${shortDay(u.at)}`}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {data.not_counted_yet.length ? (
        <section className="jp-card">
          <p>
            <strong>{plural(data.not_counted_yet.length, "technician")} with no batteries:</strong>{" "}
            {data.not_counted_yet.map((t) => t.name).join(", ")}
          </p>
        </section>
      ) : null}
      {adding ? (
        <AddBatteriesDialog
          technicians={people}
          onClose={() => setAdding(null)}
          onDone={() => {
            setAdding(null);
            setNotice({ text: "The batteries are in the van." });
          }}
        />
      ) : null}
      {missing ? (
        <MissingDialog
          {...missing}
          onClose={() => setMissing(null)}
          onDone={(action) => {
            setMissing(null);
            setNotice({
              text: { charge: "It comes off the next money request, and the technician was told.", found: "Back in the van. Count again to be sure.", not_charge: "Nobody pays for it. Your reason is saved." }[action],
            });
          }}
        />
      ) : null}
    </div>
  );
}

export default function VanBatteries() {
  const query = useListVanBatteriesQuery();
  return <Loaded query={query}>{(data) => <VanBatteriesPage data={data} />}</Loaded>;
}
