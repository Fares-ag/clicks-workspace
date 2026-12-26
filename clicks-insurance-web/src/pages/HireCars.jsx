import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api.js";
import { Dialog, Empty, Field, Loading, Note, Pill, Tile } from "../components/Bits.jsx";
import { count, money, phone, when } from "../format.js";
import "../hire.css";

// After-sales: the hire car an owner drives while theirs is in the workshop,
// and the repaired car going back to its owner. Either one can be driven by
// the dealership's own people or by a Sanad driver.

const HIRE_PILL = { booked: "wait", out: "way", back: "done", cancelled: "no" };
const MOVE_PILL = { booked: "wait", assigned: "acc", on_the_way: "way", with_driver: "site", delivered: "done", cancelled: "no" };
const FUEL = ["Full", "Three quarters", "Half", "A quarter", "Nearly empty"];
const daysWord = (n) => `${count(n)} ${n === 1 ? "day" : "days"}`;

/** The next full hour, as a date and time box writes it. */
function nextHour() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
const isoOf = (local) => {
  const d = new Date(local);
  return local && !Number.isNaN(d.getTime()) ? d.toISOString() : "";
};

/** One dialog that sends one form. `children` gets the values and the way to change them. */
function FormDialog({ title, start, send, action, ready = () => true, onClose, onDone, children }) {
  const [f, setF] = useState(start);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setF((v) => ({ ...v, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      onDone(await send(f));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn g" onClick={onClose}>
            Close
          </button>
          <button type="submit" form="hire-form" className="btn" disabled={busy || !ready(f)}>
            {busy ? "Saving…" : action}
          </button>
        </>
      }
    >
      <form id="hire-form" onSubmit={save}>
        {children(f, set)}
        <Note>{error}</Note>
      </form>
    </Dialog>
  );
}

function CarLine({ c }) {
  return (
    <div className="hire-car">
      <span className="plate">{c.plate || "No plate yet"}</span> <span>{c.car}</span>
      <div className="mut">{[c.owner?.name, c.owner?.phone ? phone(c.owner.phone) : ""].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

function CarChoice({ cars, value, onChange }) {
  return (
    <Field label="Whose car" style={{ marginBottom: 14 }}>
      <select className="inp" value={value} onChange={onChange}>
        <option value="">Choose a car in the workshop</option>
        {cars.map((c) => (
          <option key={c.id} value={c.id} data-no-translate>
            {[c.plate && `\u2066${c.plate}\u2069`, c.car, c.owner?.name].filter(Boolean).join(" · ")}
          </option>
        ))}
      </select>
    </Field>
  );
}

function RateLine({ rate }) {
  return (
    <div className="mut" style={{ marginTop: 12 }}>
      {rate ? `A Sanad driver costs ${money(rate)} for each car moved. It goes on your monthly statement.` : "A Sanad driver goes on your monthly statement, at your contract's rate."}
    </div>
  );
}

function HireDialog({ car, cars, rate, onClose, onDone }) {
  return (
    <FormDialog
      title="Give a hire car"
      action="Save"
      onClose={onClose}
      onDone={onDone}
      start={{
        case_id: car?.id || "",
        supplier: "own",
        supplier_name: "",
        plate: "",
        car: "",
        by: "own",
        pick_up: "",
        deliver_to: "",
        at: nextHour(),
        contact_phone: "",
        note: "",
      }}
      ready={(f) => f.case_id && f.plate.trim() && f.at && (f.by === "own" || f.deliver_to.trim().length > 2)}
      send={(f) => api.bookHire({ ...f, at: isoOf(f.at) }).then((d) => (d.hire?.delivered_by === "sanad" ? "Sent to Sanad. A driver will take the hire car." : "Saved. Press “Given to the owner” when they take it."))}
    >
      {(f, set) => (
        <>
          {car ? <CarLine c={car} /> : <CarChoice cars={cars} value={f.case_id} onChange={set("case_id")} />}
          <div className="grid2">
            <Field label="Hire car from">
              <select className="inp" value={f.supplier} onChange={set("supplier")}>
                <option value="own">Your courtesy cars</option>
                <option value="rental">A rental company</option>
              </select>
            </Field>
            {f.supplier === "rental" ? (
              <Field label="Rental company">
                <input className="inp" value={f.supplier_name} onChange={set("supplier_name")} maxLength={120} />
              </Field>
            ) : null}
            <Field label="Plate of the hire car">
              <input className="inp big" value={f.plate} onChange={set("plate")} maxLength={40} />
            </Field>
            <Field label="Which car (optional)">
              <input className="inp" value={f.car} onChange={set("car")} maxLength={120} placeholder="Make and model" />
            </Field>
            <Field label="Who takes it to the owner">
              <select className="inp" value={f.by} onChange={set("by")}>
                <option value="own">The owner collects it, or your staff</option>
                <option value="sanad">A Sanad driver</option>
              </select>
            </Field>
            <Field label="When">
              <input className="inp" type="datetime-local" value={f.at} onChange={set("at")} />
            </Field>
            {f.by === "sanad" && f.supplier === "rental" ? (
              <Field label="Pick it up from">
                <input className="inp" value={f.pick_up} onChange={set("pick_up")} maxLength={400} placeholder="Empty: your service centre" />
              </Field>
            ) : null}
            {f.by === "sanad" ? (
              <>
                <Field label="Deliver to">
                  <input className="inp" value={f.deliver_to} onChange={set("deliver_to")} maxLength={400} placeholder="Street, area, building" />
                </Field>
                <Field label="Phone for the driver">
                  <input className="inp" type="tel" value={f.contact_phone} onChange={set("contact_phone")} placeholder="Empty: the owner's phone" />
                </Field>
                <Field label="Note for the driver (optional)">
                  <input className="inp" value={f.note} onChange={set("note")} maxLength={200} />
                </Field>
              </>
            ) : null}
          </div>
          {f.by === "sanad" ? <RateLine rate={rate} /> : null}
        </>
      )}
    </FormDialog>
  );
}

function ReturnDialog({ car, cars, hires, rate, onClose, onDone }) {
  const hireOf = (id) => hires.find((h) => h.case_id === id && h.status === "out");
  return (
    <FormDialog
      title="Return a repaired car"
      action="Book a Sanad driver"
      onClose={onClose}
      onDone={onDone}
      start={{ case_id: car?.id || "", to: "", at: nextHour(), contact_name: "", contact_phone: "", collect_hire: true, note: "" }}
      ready={(f) => f.case_id && f.to.trim().length > 2 && f.at}
      send={(f) => api.bookReturn({ ...f, at: isoOf(f.at), collect_hire: f.collect_hire && Boolean(hireOf(f.case_id)) }).then(() => "Sent to Sanad. A driver will be given to it.")}
    >
      {(f, set) => {
        const hire = hireOf(f.case_id);
        return (
          <>
            {car ? <CarLine c={car} /> : <CarChoice cars={cars} value={f.case_id} onChange={set("case_id")} />}
            <div className="grid2">
              <Field label="Where the car goes">
                <input className="inp" value={f.to} onChange={set("to")} maxLength={400} placeholder="Street, area, building" />
              </Field>
              <Field label="When">
                <input className="inp" type="datetime-local" value={f.at} onChange={set("at")} />
              </Field>
              <Field label="Who receives it">
                <input className="inp" value={f.contact_name} onChange={set("contact_name")} maxLength={120} placeholder="Empty: the owner" />
              </Field>
              <Field label="Phone for the driver">
                <input className="inp" type="tel" value={f.contact_phone} onChange={set("contact_phone")} placeholder="Empty: the owner's phone" />
              </Field>
            </div>
            <Field label="Note for the driver (optional)" style={{ marginTop: 14 }}>
              <input className="inp" value={f.note} onChange={set("note")} maxLength={200} />
            </Field>
            {hire ? (
              <label className="row" style={{ marginTop: 12, gap: 8 }}>
                <input type="checkbox" checked={f.collect_hire} onChange={set("collect_hire")} />
                <span>{`Bring the hire car ${hire.plate} back on the way`}</span>
              </label>
            ) : null}
            <RateLine rate={rate} />
            <div className="mut" style={{ marginTop: 6 }}>
              If your own staff take it, or the owner collects it, press Returned on the Incoming page instead.
            </div>
          </>
        );
      }}
    </FormDialog>
  );
}

function ReadingDialog({ hire, step, onClose, onDone }) {
  const out = step === "out";
  return (
    <FormDialog
      title={out ? `Give ${hire.plate} to the owner` : `${hire.plate} is back`}
      action="Save"
      onClose={onClose}
      onDone={onDone}
      start={{ km: "", fuel: "", note: "" }}
      send={(f) => api.stepHire(hire.id, step, { ...f, km: f.km === "" ? null : Number(f.km) }).then(() => "Saved")}
    >
      {(f, set) => (
        <>
          <div className="grid2">
            <Field label="Kilometres">
              <input className="inp" value={f.km} onChange={set("km")} inputMode="numeric" />
            </Field>
            <Field label="Fuel">
              <select className="inp" value={f.fuel} onChange={set("fuel")}>
                <option value="">Not noted</option>
                {FUEL.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Marks, damage or anything to note" style={{ marginTop: 14 }}>
            <textarea className="inp" value={f.note} onChange={set("note")} maxLength={500} />
          </Field>
          {!out && hire.out?.km != null ? <div className="mut" style={{ marginTop: 10 }}>{`It left with ${count(hire.out.km)} km.`}</div> : null}
        </>
      )}
    </FormDialog>
  );
}

function HoursDialog({ hours, onClose, onDone }) {
  return (
    <FormDialog
      title="When a hire car is due"
      action="Save"
      onClose={onClose}
      onDone={onDone}
      start={{ hours: String(hours) }}
      ready={(f) => Number(f.hours) >= 1}
      send={(f) => api.saveHireSettings(Number(f.hours)).then(() => "Saved")}
    >
      {(f, set) => (
        <>
          <Field label="Hours in the workshop">
            <input className="inp" value={f.hours} onChange={set("hours")} inputMode="numeric" style={{ width: 140 }} />
          </Field>
          <div className="mut" style={{ marginTop: 10 }}>
            A car still in repair after this many hours is shown as due a hire car.
          </div>
        </>
      )}
    </FormDialog>
  );
}

export default function HireCars() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [good, setGood] = useState("");
  const [dialog, setDialog] = useState(null);
  const [working, setWorking] = useState("");
  const [params, setParams] = useSearchParams();

  const load = useCallback(
    () =>
      api
        .hireCars()
        .then((d) => {
          setData(d);
          setError("");
          return d;
        })
        .catch((e) => setError(e.message)),
    []
  );
  useEffect(() => {
    load();
    // The drivers move: read again every half minute.
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
  }, [load]);

  // "Book a return" on the Incoming page opens this page with that car's form.
  const asked = params.get("return");
  useEffect(() => {
    if (!asked || !data) return;
    const car = data.in_workshop.find((c) => c.id === asked && !c.has_return);
    if (car) setDialog({ kind: "return", car });
    setParams({}, { replace: true });
  }, [asked, data, setParams]);

  const done = (message) => {
    setDialog(null);
    setGood(typeof message === "string" ? message : "Saved");
    load();
  };
  const act = async (key, run, message) => {
    setWorking(key);
    setGood("");
    try {
      await run();
      setGood(message);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking("");
    }
  };
  const open = (next) => {
    setGood("");
    setDialog(next);
  };

  const s = data?.summary;
  const hires = data?.hires || [];
  const canHire = (data?.in_workshop || []).filter((c) => !c.has_hire);
  const canReturn = (data?.in_workshop || []).filter((c) => !c.has_return);
  return (
    <>
      <div className="hd">
        <div>
          <h1>Hire cars and returns</h1>
          <div className="sub">The car an owner drives while theirs is being repaired, and the repaired car going back to its owner.</div>
        </div>
        <div className="row">
          <button type="button" className="btn g" disabled={!canHire.length} onClick={() => open({ kind: "hire" })}>
            Give a hire car
          </button>
          <button type="button" className="btn" disabled={!canReturn.length} onClick={() => open({ kind: "return" })}>
            Return a repaired car
          </button>
        </div>
      </div>
      <Note>{error}</Note>
      <Note kind="good">{good}</Note>
      {error || good ? <div style={{ height: 16 }} /> : null}

      <div className="tiles three">
        <Tile label="Hire cars out now" value={s ? count(s.hire_out) : "—"} note={s?.longest_days ? `Longest: ${daysWord(s.longest_days)}` : ""} />
        <Tile
          label="Due a hire car"
          value={s ? count(s.due) : "—"}
          note={
            data ? (
              <>
                <span>{`In repair for more than ${count(data.settings.hire_after_hours)} hours`}</span>
                {data.settings.can_change ? (
                  <>
                    {" "}
                    <button type="button" className="link" onClick={() => open({ kind: "hours" })}>
                      Change
                    </button>
                  </>
                ) : null}
              </>
            ) : (
              ""
            )
          }
        />
        <Tile label="Returns booked" value={s ? count(s.returns_open) : "—"} note={s ? `${count(s.returns_next_7_days)} in the next 7 days` : ""} />
      </div>

      {!data ? (
        <div className="card">
          <Loading />
        </div>
      ) : (
        <>
          {data.due.length ? (
            <div className="hire-due">
              {data.due.map((c) => (
                <section key={c.id} className="card pad" aria-label="Hire car due">
                  <div className="hire-due-hd">
                    <Link className="id" to={`/cases/${c.id}`}>
                      {c.caseNumber}
                    </Link>
                    <Pill kind="wait">Hire car due</Pill>
                  </div>
                  <CarLine c={c} />
                  <div className="mut">{`In the workshop since ${when(c.received_at)}`}</div>
                  <div className="row" style={{ marginTop: 14 }}>
                    <button type="button" className="btn sm" onClick={() => open({ kind: "hire", car: c })}>
                      Give a hire car
                    </button>
                    <button
                      type="button"
                      className="btn g sm"
                      disabled={Boolean(working)}
                      onClick={() => act(`skip:${c.id}`, () => api.hireNotNeeded(c.id), "Saved. This car is no longer shown as due.")}
                    >
                      Not needed
                    </button>
                  </div>
                </section>
              ))}
            </div>
          ) : null}

          <div className="card" style={{ overflow: "hidden", marginBottom: 16 }}>
            <div className="card-hd">
              <span className="ct">Hire cars</span>
              <span className="mut">Booked, out, and back in the last 30 days</span>
            </div>
            {hires.length === 0 ? (
              <Empty title="No hire car yet">Give one to an owner whose car is in the workshop, and it is followed here until it comes back.</Empty>
            ) : (
              <div className="scroll-x hire-list">
                <table>
                  <thead>
                    <tr>
                      <th>Hire car</th>
                      <th>With</th>
                      <th>Own car</th>
                      <th>Status</th>
                      <th>Out and back</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {hires.map((h) => (
                      <tr key={h.id}>
                        <td>
                          <span className="plate">{h.plate}</span> {h.car}
                          <br />
                          <small>{h.supplier_text}</small>
                        </td>
                        <td>
                          {h.driver.name || "—"}
                          <br />
                          <small>{h.driver.phone ? phone(h.driver.phone) : ""}</small>
                        </td>
                        <td>
                          <Link className="id" to={`/cases/${h.case_id}`}>
                            {h.caseNumber}
                          </Link>
                          <br />
                          <small>
                            {h.own_car?.returned_at ? `Returned ${when(h.own_car.returned_at)}` : h.own_car?.ready_at ? `Ready ${when(h.own_car.ready_at)}` : "In repair"}
                          </small>
                        </td>
                        <td>
                          <Pill kind={HIRE_PILL[h.status] || "acc"}>{h.status_text}</Pill>
                          {h.overdue ? (
                            <>
                              {" "}
                              <Pill kind="no">Collect it</Pill>
                            </>
                          ) : null}
                          <br />
                          <small>
                            {h.status === "booked"
                              ? h.delivered_by === "sanad"
                                ? `Sanad driver: ${h.driver_state || "Booked"}`
                                : `Planned ${when(h.planned_at)}`
                              : h.days != null
                                ? h.days === 0
                                  ? "Less than a day"
                                  : daysWord(h.days)
                                : ""}
                          </small>
                        </td>
                        <td>
                          <small>
                            {h.out ? <span>{`Out ${when(h.out.at)}`}</span> : null}
                            {h.out?.km != null ? <span>{` · ${count(h.out.km)} km`}</span> : null}
                            {h.back ? (
                              <>
                                <br />
                                <span>{`Back ${when(h.back.at)}`}</span>
                                {h.back.km != null ? <span>{` · ${count(h.back.km)} km`}</span> : null}
                              </>
                            ) : null}
                            {h.back?.note || h.out?.note ? (
                              <>
                                <br />
                                <span data-no-translate>{h.back?.note || h.out?.note}</span>
                              </>
                            ) : null}
                          </small>
                        </td>
                        <td className="r" style={{ whiteSpace: "nowrap" }}>
                          {h.status === "booked" && h.delivered_by === "own" ? (
                            <button type="button" className="btn sm" onClick={() => open({ kind: "out", hire: h })}>
                              Given to the owner
                            </button>
                          ) : null}
                          {h.status === "out" ? (
                            <button type="button" className="btn sm" onClick={() => open({ kind: "back", hire: h })}>
                              It is back
                            </button>
                          ) : null}
                          {h.status === "booked" ? (
                            <button
                              type="button"
                              className="btn g sm"
                              style={{ marginInlineStart: 8 }}
                              disabled={Boolean(working)}
                              onClick={() => act(`off:${h.id}`, () => api.stepHire(h.id, "cancel", {}), "Hire car called off")}
                            >
                              Call off
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card" style={{ overflow: "hidden", marginBottom: 16 }}>
            <div className="card-hd">
              <span className="ct">Repaired cars going back</span>
              <span className="mut">Driven by a Sanad driver</span>
            </div>
            {data.returns.length === 0 ? (
              <Empty title="No return booked">A Sanad driver can take a repaired car to its owner, and bring the hire car back.</Empty>
            ) : (
              <div className="scroll-x hire-list">
                <table>
                  <thead>
                    <tr>
                      <th>Case</th>
                      <th>Car</th>
                      <th>To</th>
                      <th>When</th>
                      <th>Status</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {data.returns.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <Link className="id" to={`/cases/${r.case_id}`}>
                            {r.caseNumber}
                          </Link>
                        </td>
                        <td>
                          <span className="plate">{r.plate}</span> {r.car}
                        </td>
                        <td>
                          <span data-no-translate>{r.to}</span>
                          <br />
                          <small>{[r.contact.name, r.contact.phone ? phone(r.contact.phone) : ""].filter(Boolean).join(" · ")}</small>
                          {r.collect_hire ? (
                            <>
                              <br />
                              <small>Hire car collected on the way back</small>
                            </>
                          ) : null}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>{when(r.delivered_at || r.planned_at)}</td>
                        <td>
                          <Pill kind={MOVE_PILL[r.state] || "acc"}>{r.state_text}</Pill>
                        </td>
                        <td className="r">
                          {r.can_cancel ? (
                            <button
                              type="button"
                              className="btn g sm"
                              disabled={Boolean(working)}
                              onClick={() => act(`ret:${r.id}`, () => api.cancelReturn(r.id), "Return cancelled")}
                            >
                              Cancel
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {dialog?.kind === "hire" ? <HireDialog car={dialog.car} cars={canHire} rate={data.move_rate} onClose={() => setDialog(null)} onDone={done} /> : null}
      {dialog?.kind === "return" ? (
        <ReturnDialog car={dialog.car} cars={canReturn} hires={hires} rate={data.move_rate} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "out" || dialog?.kind === "back" ? (
        <ReadingDialog hire={dialog.hire} step={dialog.kind} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "hours" ? <HoursDialog hours={data.settings.hire_after_hours} onClose={() => setDialog(null)} onDone={done} /> : null}
    </>
  );
}
