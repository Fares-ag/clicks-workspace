import React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { del, download, get, post } from "../api.js";
import { useAuth } from "../auth.jsx";
import {
  Confirm,
  Empty,
  FormModal,
  Input,
  Loaded,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Person,
  Pill,
  Select,
  SummaryCard,
  fmtMonth,
  fmtTime,
  money,
  useAction,
  useLoad,
} from "../components/ui.jsx";
import "./Payroll.css";

// Payroll: the list of months (/payroll) and one month (/payroll/:id).
//
// A month moves draft -> with finance -> approved (locked). HR works it out
// and sends it; finance approves it, sends it back with a note, and marks it
// paid, all in the finance portal. Only the HR manager and head office see
// this page; the server decides, and its 403 is shown as one plain line.

const DENIED = "Only the HR manager and head office can see payroll";

const safeName = (name) => String(name || "").trim() || "—";
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const lastOf = (history, action) => [...(history || [])].reverse().find((h) => h.action === action) || null;
const lastEvent = (run) => (run.history || [])[(run.history || []).length - 1] || null;

function statusOf(run) {
  if (run.status === "draft") {
    return lastEvent(run)?.action === "sent_back" ? { tone: "red", text: "Sent back by finance" } : { tone: "grey", text: "Draft" };
  }
  if (run.status === "review") return { tone: "amber", text: "With finance" };
  if (run.paid_at) return { tone: "green", text: "Paid" };
  return { tone: "blue", text: "Approved, not paid yet" };
}

/** Loading, the "not for your role" line, a failed load, or the page. */
function PayLoaded({ state, back = false, children }) {
  if (state.data) return children(state.data);
  if (state.error?.status === 403) {
    return (
      <>
        <PageHeader title="Payroll" />
        <Notice>{DENIED}</Notice>
      </>
    );
  }
  return (
    <>
      {state.error ? <PageHeader title="Payroll" /> : null}
      <Loaded state={state}>{() => null}</Loaded>
      {state.error && back ? (
        <div>
          <Link to="/payroll" className="hr-link pay-back">
            ← All months
          </Link>
        </div>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------ the months --

function Months() {
  const auth = useAuth();
  const navigate = useNavigate();
  const state = useLoad(() => get("/payroll"), []);
  const action = useAction();
  const [starting, setStarting] = React.useState("");
  const m = (value) => money(value, { currency: auth.currency, decimals: 2 });

  const start = (month) => {
    setStarting(month);
    action.run(async () => {
      try {
        const made = await post("/payroll/runs", { month });
        navigate(`/payroll/${made.run.id}`);
      } catch (err) {
        // Someone else may have started it meanwhile: show the list as it is now.
        state.reload();
        throw err;
      }
    });
  };

  return (
    <PayLoaded state={state}>
      {(data) => {
        const runs = data.runs || [];
        // The server lists this month first; the main button sits last.
        const canStart = auth.isManager ? [...(data.can_start || [])].reverse() : [];
        const rate = Number(data.commission_percent) || 0;
        return (
          <>
            <PageHeader
              title="Payroll"
              subtitle={`One payroll a month. HR checks it and sends it to finance; finance approves and pays it.${
                rate ? ` Technicians' commission is ${rate}% of audited gross profit.` : ""
              }`}
            >
              {canStart.map((month, i) => (
                <button
                  key={month}
                  type="button"
                  className={i === canStart.length - 1 ? "primary-btn" : "settlement-secondary-btn"}
                  disabled={action.busy}
                  onClick={() => start(month)}
                >
                  {action.busy && starting === month ? "Starting…" : `Start ${fmtMonth(month)}`}
                </button>
              ))}
            </PageHeader>

            {action.error ? <Notice tone="red">{action.error}</Notice> : null}

            <Panel pad={false} title="Months" count={runs.length}>
              {runs.length ? (
                <div className="hr-table-wrap">
                  <table className="hr-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Status</th>
                        <th className="num">People</th>
                        <th className="num">Gross pay</th>
                        <th className="num">Deductions</th>
                        <th className="num">Net to pay</th>
                        <th>To check</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => {
                        const status = statusOf(run);
                        const totals = run.totals || {};
                        return (
                          <tr key={run.id}>
                            <td>
                              <Link to={`/payroll/${run.id}`} className="pay-person">
                                <span className="hr-strong">{fmtMonth(run.month)}</span>
                              </Link>
                              {run.paid_at ? <span className="hr-sub">Paid {fmtTime(run.paid_at, auth.viewing?.timezone)}</span> : null}
                            </td>
                            <td>
                              <Pill tone={status.tone}>{status.text}</Pill>
                            </td>
                            <td className="num">{totals.people || 0}</td>
                            <td className="num">{m(totals.earnings)}</td>
                            <td className="num">{totals.deductions ? `−${m(totals.deductions)}` : "—"}</td>
                            <td className="num hr-strong">{m(totals.net)}</td>
                            <td>
                              {run.status !== "approved" && run.warnings ? (
                                <Pill tone="amber">{count(run.warnings, "warning", "warnings")}</Pill>
                              ) : (
                                <span className="hr-muted">—</span>
                              )}
                            </td>
                            <td className="num">
                              <Link to={`/payroll/${run.id}`} className="hr-link">
                                Open
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty>
                  {canStart.length
                    ? `No payroll yet. Start ${fmtMonth(canStart[canStart.length - 1])} to work out the first one.`
                    : "No payroll yet. The HR manager starts the first month."}
                </Empty>
              )}
            </Panel>

            <div className="hr-note-box">
              <span>
                <strong>How a month moves.</strong> HR starts it, checks it and sends it to finance. Finance approves
                it, which locks it, or sends it back with a note. Finance marks it paid in the finance portal once the
                bank file has gone.
              </span>
            </div>
          </>
        );
      }}
    </PayLoaded>
  );
}

// -------------------------------------------------------------- one month --

function Steps({ run, timezone }) {
  const by = (event, verb) =>
    event ? `${verb}${event.by ? ` by ${event.by}` : ""}${event.at ? `, ${fmtTime(event.at, timezone)}` : ""}` : "";
  const status = run.status;
  const approved = status === "approved";
  const steps = [
    {
      state: status === "draft" ? "now" : "done",
      title: "Draft",
      sub: by(lastOf(run.history, "started"), "Started") || "HR works the month out and checks it",
    },
    {
      state: status === "review" ? "now" : approved ? "done" : "",
      title: "Finance approval",
      sub:
        (status === "review" && by(lastOf(run.history, "sent_to_finance"), "Sent")) ||
        (approved && by(lastOf(run.history, "approved"), "Approved")) ||
        "Finance approves it or sends it back",
    },
    {
      state: approved ? "done" : "",
      title: "Locked",
      sub: approved && run.locked_at ? `Locked ${fmtTime(run.locked_at, timezone)}` : "Payslips and the bank salary file",
    },
    {
      state: run.paid_at ? "done" : approved ? "now" : "",
      title: "Paid",
      sub: run.paid_at
        ? by(lastOf(run.history, "paid"), "Marked paid") || `Paid ${fmtTime(run.paid_at, timezone)}`
        : "Finance marks it paid once the bank file has gone",
    },
  ];
  return (
    <ol className="hr-steps">
      {steps.map((s, i) => (
        <li key={s.title} className={`hr-step ${s.state}`}>
          <span className="hr-step-dot">{s.state === "done" ? "✓" : i + 1}</span>
          <span className="hr-step-text">
            <span className="hr-strong">{s.title}</span>
            <span className="hr-sub">{s.sub}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A new addition or deduction for one person in this month. */
function AddItem({ run, people, onClose, onSaved }) {
  const auth = useAuth();
  // The bank's reason codes come with the list of months.
  const state = useLoad(async () => {
    const [staff, list] = await Promise.all([get("/staff"), get("/payroll")]);
    return { staff: staff.staff || [], reasons: list.reasons || {} };
  }, []);
  const [form, setForm] = React.useState({ employee_id: "", kind: "addition", label: "", amount: "", reason_code: "", note: "" });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const title = "Add an addition or a deduction";

  if (!state.data) {
    return (
      <Modal title={title} onClose={onClose}>
        <Loaded state={state}>{() => null}</Loaded>
      </Modal>
    );
  }

  // Everyone on staff, and anyone paid this month who has since left.
  const seen = new Set();
  const persons = [
    ...state.data.staff.map((s) => ({ id: s.id, name: s.name, staff_no: s.staff_no })),
    ...people.map((p) => ({ id: p.employee_id, name: p.name, staff_no: p.staff_no })),
  ]
    .filter((p) => p.id && !seen.has(p.id) && seen.add(p.id))
    .sort((a, b) => safeName(a.name).localeCompare(safeName(b.name)));
  const reasons = Object.entries(state.data.reasons).sort(([a], [b]) => a.localeCompare(b));
  const isDeduction = form.kind === "deduction";
  const needsNote = isDeduction && form.reason_code === "99";

  const save = async () => {
    await post("/payroll/items", {
      employee_id: form.employee_id,
      month: run.month,
      kind: form.kind,
      label: form.label.trim(),
      amount: Number(form.amount),
      reason_code: isDeduction ? form.reason_code : "",
      note: form.note.trim(),
    });
    onSaved();
  };

  return (
    <FormModal title={title} onClose={onClose} onSubmit={save} submitLabel="Add">
      <Select
        label="Person"
        span={2}
        required
        value={form.employee_id}
        onChange={set("employee_id")}
        options={[
          { value: "", label: "Pick the person" },
          ...persons.map((p) => ({ value: p.id, label: `${safeName(p.name)}${p.staff_no ? ` · ${p.staff_no}` : ""}` })),
        ]}
      />
      <Select
        label="Kind"
        value={form.kind}
        onChange={set("kind")}
        options={[
          { value: "addition", label: "Addition (bonus, overtime…)" },
          { value: "deduction", label: "Deduction (advance, fine…)" },
        ]}
      />
      <Input
        label={`Amount (${auth.currency})`}
        type="number"
        min="0.01"
        step="0.01"
        required
        value={form.amount}
        onChange={set("amount")}
      />
      <Input
        label="What it is for"
        span={2}
        required
        maxLength={120}
        value={form.label}
        onChange={set("label")}
        hint={`Printed on the ${fmtMonth(run.month)} payslip.`}
      />
      {isDeduction ? (
        <Select
          label="The bank's reason for the deduction"
          span={2}
          required
          value={form.reason_code}
          onChange={set("reason_code")}
          options={[{ value: "", label: "Pick a reason" }, ...reasons.map(([code, label]) => ({ value: code, label: `${label} (${code})` }))]}
          hint="Deductions are limited by law. What does not fit moves to the next month."
        />
      ) : null}
      <Input
        label={needsNote ? "Note" : "Note (optional)"}
        type="textarea"
        span={2}
        required={needsNote}
        maxLength={300}
        value={form.note}
        onChange={set("note")}
        hint={needsNote ? "A deduction for another reason needs a note." : undefined}
      />
    </FormModal>
  );
}

/** The month's one-off additions and deductions. */
function Items({ run, people, onChanged }) {
  const auth = useAuth();
  const state = useLoad(() => get(`/payroll/items?month=${encodeURIComponent(run.month)}`), [run.month]);
  const [adding, setAdding] = React.useState(false);
  const [removing, setRemoving] = React.useState(null);
  const m = (value) => money(value, { currency: auth.currency, decimals: 2 });
  // The server refuses a change once the month is with finance or locked.
  const open = run.status === "draft";
  const canChange = open && auth.isManager;
  const changed = () => {
    state.reload();
    onChanged();
  };

  return (
    <>
    <Panel
      pad={false}
      title="Additions and deductions"
      count={state.data ? (state.data.items || []).length : undefined}
      action={
        canChange ? (
          <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => setAdding(true)}>
            Add
          </button>
        ) : null
      }
    >
      <Loaded state={state}>
        {(data) => {
          const items = data.items || [];
          if (!items.length) {
            return <Empty>No bonuses, advances or fines for {fmtMonth(run.month)}.</Empty>;
          }
          return (
            <div className="hr-table-wrap">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>What it is for</th>
                    <th>Kind</th>
                    <th>Bank reason</th>
                    <th className="num">Amount</th>
                    <th>Added by</th>
                    {canChange ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <Link to={`/staff/${item.employee_id}`} className="pay-person">
                          <span className="hr-strong">{safeName(item.name)}</span>
                        </Link>
                      </td>
                      <td>
                        {item.label}
                        {item.carried_from ? (
                          <>
                            {" "}
                            <Pill tone="blue">Carried over from {fmtMonth(item.carried_from)}</Pill>
                          </>
                        ) : null}
                        {item.note ? <span className="hr-sub">{item.note}</span> : null}
                      </td>
                      <td>
                        <Pill tone={item.kind === "deduction" ? "amber" : "green"}>
                          {item.kind === "deduction" ? "Deduction" : "Addition"}
                        </Pill>
                      </td>
                      <td>{item.reason || <span className="hr-muted">—</span>}</td>
                      <td className="num">
                        {item.kind === "deduction" ? <span className="pay-down">−{m(item.amount)}</span> : m(item.amount)}
                      </td>
                      <td>{item.by || <span className="hr-muted">—</span>}</td>
                      {canChange ? (
                        <td className="num">
                          {item.locked ? null : item.advance_id ? (
                            <Link
                              to={`/staff/${item.employee_id}?tab=advances`}
                              className="hr-link"
                              title="It pays back a salary advance: settle it there"
                            >
                              Advances
                            </Link>
                          ) : (
                            <button type="button" className="hr-link" onClick={() => setRemoving(item)}>
                              Remove
                            </button>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Loaded>
      {open ? null : (
        <div className="hr-table-foot">
          <span>
            {run.status === "review"
              ? "This month is with finance. Take it back from finance to change these."
              : "Locked with the month. Put a correction in the next month."}
          </span>
        </div>
      )}
    </Panel>

      {adding ? (
        <AddItem
          run={run}
          people={people}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            changed();
          }}
        />
      ) : null}
      {removing ? (
        <Confirm
          danger
          title={`Remove this ${removing.kind === "deduction" ? "deduction" : "addition"}?`}
          confirmLabel="Remove"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await del(`/payroll/items/${removing.id}`);
            setRemoving(null);
            changed();
          }}
        >
          {removing.label}, {m(removing.amount)}, for {safeName(removing.name)}.
          {removing.carried_from
            ? ` It was carried over from ${fmtMonth(removing.carried_from)} because it did not fit there.`
            : ""}{" "}
          The draft is worked out again without it.
        </Confirm>
      ) : null}
    </>
  );
}

function MonthView({ data, state }) {
  const auth = useAuth();
  const navigate = useNavigate();
  const action = useAction();
  const [ask, setAsk] = React.useState("");
  const [note, setNote] = React.useState("");
  const [filter, setFilter] = React.useState("all");
  const [everyWarning, setEveryWarning] = React.useState(false);
  const [saved, setSaved] = React.useState("");
  const [sheet, setSheet] = React.useState("");

  const { run } = data;
  const people = data.people || [];
  const warnings = data.warnings || [];
  const previous = data.previous || null;
  const totals = run.totals || {};
  const timezone = auth.viewing?.timezone;
  const m = (value) => money(value, { currency: auth.currency, decimals: 2 });
  const cell = (value) => (value ? m(value) : "—");
  const monthName = fmtMonth(run.month);
  const before = previous ? fmtMonth(previous.month) : "";

  const isDraft = run.status === "draft";
  const approved = run.status === "approved";
  const canChange = isDraft && auth.isManager;
  const canSend = isDraft && auth.canSeePay;
  const last = lastEvent(run);
  const sentBack = isDraft && last?.action === "sent_back" ? last : null;

  const act = (path) => action.run(async () => state.setData(await post(`/payroll/runs/${run.id}/${path}`)));

  // What the figures say, for the cards and the checks.
  const joiners = previous ? people.filter((p) => p.is_new) : [];
  const changed = previous ? people.filter((p) => !p.is_new && p.change) : [];
  const finals = people.filter((p) => p.final);
  const withDeductions = people.filter((p) => p.deductions > 0);
  const commission = people.reduce((sum, p) => sum + (Number(p.commission) || 0), 0);
  const netBefore = Number(previous?.totals?.net) || 0;
  const netChange = netBefore ? (((Number(totals.net) || 0) - netBefore) / netBefore) * 100 : null;

  const filters = [
    { value: "all", label: "Everyone" },
    previous ? { value: "changed", label: `Changed since ${before}` } : null,
    { value: "warnings", label: "With warnings" },
    { value: "deductions", label: "With deductions" },
  ].filter(Boolean);
  const shown = people.filter((p) => {
    if (filter === "changed") return p.is_new || Boolean(p.change);
    if (filter === "warnings") return (p.warnings || []).length > 0;
    if (filter === "deductions") return p.deductions > 0;
    return true;
  });
  const sum = (key) => shown.reduce((total, p) => total + (Number(p[key]) || 0), 0);
  const listedWarnings = everyWarning ? warnings : warnings.slice(0, 6);

  const subtitle = isDraft
    ? `Draft${run.calculated_at ? `, worked out ${fmtTime(run.calculated_at, timezone)}` : ""}. Check it, then send it to finance.`
    : run.status === "review"
      ? "With finance. Finance approves it or sends it back with a note."
      : run.paid_at
        ? "Approved and paid. Nothing in it can change."
        : "Approved by finance and locked. Finance marks it paid in the finance portal.";

  return (
    <>
      <div>
        <Link to="/payroll" className="hr-link pay-back">
          ← All months
        </Link>
      </div>
      <PageHeader title={`Payroll · ${monthName}`} subtitle={subtitle}>
        {approved ? <span className="hr-lock">Locked</span> : null}
        {canChange ? (
          <button type="button" className="settlement-secondary-btn" disabled={action.busy} onClick={() => setAsk("delete")}>
            Delete the draft
          </button>
        ) : null}
        {canChange ? (
          <button type="button" className="settlement-secondary-btn" disabled={action.busy} onClick={() => act("recalculate")}>
            Recalculate
          </button>
        ) : null}
        {canSend ? (
          <button type="button" className="primary-btn" disabled={action.busy} onClick={() => setAsk("send")}>
            Send to finance
          </button>
        ) : null}
        {run.status === "review" && auth.isManager ? (
          <button type="button" className="settlement-secondary-btn" disabled={action.busy} onClick={() => act("withdraw")}>
            Take back from finance
          </button>
        ) : null}
      </PageHeader>

      {sentBack ? (
        <Notice tone="amber">
          <strong>
            Finance sent this month back
            {sentBack.by ? ` (${sentBack.by}${sentBack.at ? `, ${fmtTime(sentBack.at, timezone)}` : ""})` : ""}.
          </strong>{" "}
          {sentBack.note}
        </Notice>
      ) : null}
      {action.error ? <Notice tone="red">{action.error}</Notice> : null}

      <Panel>
        <Steps run={run} timezone={timezone} />
      </Panel>

      <div className="hr-sums" style={{ "--cols": 4 }}>
        <SummaryCard
          label="People paid"
          value={totals.people || 0}
          lines={[
            [joiners.length ? `${joiners.length} new` : "", finals.length ? `${finals.length} on final pay` : ""]
              .filter(Boolean)
              .join(" · "),
          ].filter(Boolean)}
        />
        <SummaryCard
          label="Gross pay"
          value={m(totals.earnings)}
          lines={commission > 0 ? [`Commission ${m(commission)}`] : []}
        />
        <SummaryCard
          label="Deductions"
          value={m(totals.deductions)}
          tone="amber"
          lines={[withDeductions.length ? `${count(withDeductions.length, "person", "people")} · each with a bank reason` : "None this month"]}
        />
        <SummaryCard
          label="Net to pay"
          value={m(totals.net)}
          tone="brand"
          lines={[
            previous
              ? `${before} ${m(netBefore)}${netChange === null ? "" : ` · ${netChange >= 0 ? "+" : "−"}${Math.abs(netChange).toFixed(1)}%`}`
              : "No payroll for the month before",
          ]}
        />
      </div>

      <div className="hr-grid hr-grid--main-side">
        <Panel title={approved ? "Checks" : "Checks before finance"} count={warnings.length || undefined}>
          {people.length || warnings.length ? null : <Empty>Nothing to check yet.</Empty>}
          <ul className="hr-checks">
            {warnings.length === 0 && people.length ? (
              <li>
                <span className="hr-tick hr-tick--ok">✓</span>
                <span>
                  No warnings. Salaries, bank accounts, ID numbers and the legal limits on deductions were checked for
                  everyone.
                </span>
              </li>
            ) : null}
            {listedWarnings.map((w, i) => (
              <li key={`${w.employee}-${i}`}>
                <span className="hr-tick hr-tick--warn">!</span>
                <span>
                  {w.employee ? (
                    <Link to={`/staff/${w.employee}`} className="hr-link">
                      {safeName(w.name)}
                    </Link>
                  ) : (
                    <span className="hr-strong">{safeName(w.name)}</span>
                  )}
                  : {w.text}
                </span>
              </li>
            ))}
            {warnings.length > 6 ? (
              <li>
                <span className="hr-tick hr-tick--warn">!</span>
                <span>
                  <button type="button" className="hr-link" onClick={() => setEveryWarning((all) => !all)}>
                    {everyWarning ? "Show fewer" : `Show all ${warnings.length} warnings`}
                  </button>
                </span>
              </li>
            ) : null}
            {finals.map((p) => (
              <li key={`final-${p.id}`}>
                <span className="hr-tick hr-tick--warn">!</span>
                <span>
                  {safeName(p.name)} is on final pay this month: {m(p.net)}.{" "}
                  <Link to={`/payroll/payslip/${p.id}`} className="hr-link">
                    Look at the payslip
                  </Link>
                </span>
              </li>
            ))}
            {previous && (changed.length || joiners.length) ? (
              <li>
                <span className="hr-tick hr-tick--warn">!</span>
                <span>
                  {[
                    changed.length ? `${count(changed.length, "person's", "people's")} pay changed` : "",
                    joiners.length ? `${joiners.length} new` : "",
                  ]
                    .filter(Boolean)
                    .join(" and ")}{" "}
                  since {before}.{" "}
                  <button type="button" className="hr-link" onClick={() => setFilter("changed")}>
                    Look at them
                  </button>
                </span>
              </li>
            ) : null}
            {previous && !changed.length && !joiners.length && people.length ? (
              <li>
                <span className="hr-tick hr-tick--ok">✓</span>
                <span>Nobody&apos;s pay changed since {before}</span>
              </li>
            ) : null}
          </ul>
        </Panel>
        <div className="hr-stack">
          {approved && auth.isManager ? (
            <Panel title="Bank salary file">
              <button
                type="button"
                className="primary-btn"
                disabled={action.busy}
                onClick={() =>
                  action.run(async () => setSaved(await download(`/payroll/runs/${run.id}/bank-file`)))
                }
              >
                Download the bank salary file
              </button>
              <p className="hr-sub pay-quiet">Check the layout of the first file with your bank before uploading it.</p>
              {data.not_in_bank_file ? (
                <p className="hr-sub pay-quiet">
                  {data.not_in_bank_file === 1 ? "1 person is" : `${data.not_in_bank_file} people are`} not in the file, because their
                  net pay this month is zero.
                </p>
              ) : null}
              {saved ? <p className="hr-sub pay-quiet">Downloaded {saved}</p> : null}
            </Panel>
          ) : null}
          <Panel title="Payslips">
            <p className="hr-sub" style={{ margin: 0 }}>
              Each person gets one in English and Arabic. Open it from the table below, or print them all in one go.
              {approved ? "" : " They stay drafts until finance approves the month."}
            </p>
            {people.length ? (
              <Link to={`/payroll/${run.id}/payslips`} className="settlement-secondary-btn pay-side-btn">
                Print all {people.length} payslips
              </Link>
            ) : null}
          </Panel>
          <Panel title="Summary sheet">
            <p className="hr-sub" style={{ margin: 0 }}>
              The month as one spreadsheet for finance and the accountant: a row per person with basic pay, allowances,
              commission, deductions and net pay, then the totals.
            </p>
            <button
              type="button"
              className="settlement-secondary-btn pay-side-btn"
              disabled={action.busy}
              onClick={() => action.run(async () => setSheet(await download(`/payroll/runs/${run.id}/summary`)))}
            >
              Download the summary sheet
            </button>
            {sheet ? <p className="hr-sub pay-quiet">Downloaded {sheet}</p> : null}
          </Panel>
          <div className="hr-note-box">
            <span>
              <strong>Mistakes after locking</strong> are corrected in the next month, never changed in place, so the
              bank file and every payslip always match.
            </span>
          </div>
        </div>
      </div>

      <Panel
        pad={false}
        title="People"
        count={people.length}
        action={
          <select className="pay-filter" aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {filters.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        }
      >
        {shown.length ? (
          <div className="hr-table-wrap">
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Person</th>
                  <th className="num">Basic</th>
                  <th className="num">Allowances</th>
                  <th className="num">Commission</th>
                  <th className="num">Other pay</th>
                  <th className="num">Deductions</th>
                  <th className="num">Net</th>
                  <th>{previous ? `Since ${before}` : "Since last month"}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const flags = p.warnings || [];
                  const reasons = p.reasons || [];
                  return (
                    <tr key={p.id} className={flags.length ? "hr-row-flag" : undefined}>
                      <td>
                        <div className="pay-who">
                          <Link to={`/staff/${p.employee_id}`} className="pay-person">
                            <Person name={safeName(p.name)} sub={p.job_title || p.staff_no} size={30} />
                          </Link>
                          {p.final ? <Pill tone="amber">Final pay</Pill> : null}
                        </div>
                        {flags.map((text) => (
                          <div key={text} className="hr-warn-text pay-warn">
                            {text}
                          </div>
                        ))}
                      </td>
                      <td className="num">{cell(p.basic)}</td>
                      <td className="num">{cell(p.allowances)}</td>
                      <td className="num">{cell(p.commission)}</td>
                      <td className="num">{cell(p.extra)}</td>
                      <td className="num">
                        {p.deductions ? (
                          <>
                            <span className="pay-down">−{m(p.deductions)}</span>
                            {reasons.length ? <span className="hr-sub">{reasons.join(", ")}</span> : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="num hr-strong">{m(p.net)}</td>
                      <td>
                        {!previous ? (
                          <span className="hr-muted">—</span>
                        ) : p.is_new ? (
                          <Pill tone="blue">New</Pill>
                        ) : p.change ? (
                          <span className={`hr-num ${p.change > 0 ? "pay-up" : "pay-down"}`}>
                            {p.change > 0 ? "+" : ""}
                            {m(p.change)}
                          </span>
                        ) : (
                          <span className="hr-muted">No change</span>
                        )}
                      </td>
                      <td className="num">
                        <Link to={`/payroll/payslip/${p.id}`} className="hr-link">
                          Payslip
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td>{filter === "all" ? `All ${count(shown.length, "person", "people")}` : `These ${count(shown.length, "person", "people")}`}</td>
                  <td className="num">{m(sum("basic"))}</td>
                  <td className="num">{m(sum("allowances"))}</td>
                  <td className="num">{m(sum("commission"))}</td>
                  <td className="num">{m(sum("extra"))}</td>
                  <td className="num">−{m(sum("deductions"))}</td>
                  <td className="num">{m(sum("net"))}</td>
                  <td />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <Empty>
            {people.length
              ? "Nobody matches this filter."
              : "There is nobody to pay in this month. Check start dates and salaries on the staff files, then recalculate."}
          </Empty>
        )}
      </Panel>

      <Items run={run} people={people} onChanged={state.reload} />

      {ask === "send" ? (
        <FormModal
          title={`Send ${monthName} to finance?`}
          submitLabel="Send to finance"
          onClose={() => setAsk("")}
          onSubmit={async () => {
            state.setData(await post(`/payroll/runs/${run.id}/submit`, { note: note.trim() }));
            setNote("");
            setAsk("");
          }}
        >
          <p className="hr-confirm-text pay-span">
            {count(totals.people || 0, "person", "people")}, {m(totals.net)} to pay. Finance approves it or sends it back
            with a note. While it is with finance nothing in it can be changed.
          </p>
          <div className="pay-span">
            {warnings.length ? (
              <Notice tone="amber">
                {count(warnings.length, "warning is", "warnings are")} still open. You can send it anyway.
              </Notice>
            ) : (
              <Notice tone="green">No warnings.</Notice>
            )}
          </div>
          <Input label="Note for finance (optional)" type="textarea" span={2} maxLength={300} value={note} onChange={setNote} />
        </FormModal>
      ) : null}
      {ask === "delete" ? (
        <Confirm
          danger
          title={`Delete the ${monthName} draft?`}
          confirmLabel="Delete the draft"
          onClose={() => setAsk("")}
          onConfirm={async () => {
            await del(`/payroll/runs/${run.id}`);
            navigate("/payroll");
          }}
        >
          The draft and its payslips are removed. The additions and deductions entered for {monthName} are kept, and
          the month can be started again.
        </Confirm>
      ) : null}
    </>
  );
}

function Month({ id }) {
  const state = useLoad(() => get(`/payroll/runs/${id}`), [id]);
  return (
    <PayLoaded state={state} back>
      {(data) => <MonthView data={data} state={state} />}
    </PayLoaded>
  );
}

function Payroll() {
  const { id } = useParams();
  return <div className="hr-page">{id ? <Month key={id} id={id} /> : <Months />}</div>;
}

export default Payroll;
