import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { Dialog, Empty, Field, Loading, Note, Pill } from "../components/Bits.jsx";
import MapView from "../components/MapView.jsx";
import { service } from "../format.js";

// An insurer's garages and tow rules (22 Dec 2026). A towed car goes to one
// of the insurer's garages: the brand's own workshop, an approved garage or a
// salvage yard. The rules say which, read top to bottom: the first rule that
// fits the car (its age, brand, plan and the kind of job) decides, and the
// garage of that kind nearest the car is chosen. With no fitting rule, the
// nearest approved garage. The account owner keeps both; the claims team
// reads them. The plans Sanad set for the account are listed at the bottom.

const EMPTY_GARAGE = { kind: "approved", name: "", address: "", brands: "", hours: "", phone: "", lat: "", lng: "", isActive: true };
const RULE_JOB_TYPES = ["Towing", "Accident"];
const newRule = () => ({ key: Math.random().toString(36).slice(2), name: "", sendTo: "agency", minCarAge: "", maxCarAge: "", brands: "", plan_ids: [], jobTypes: [], isActive: true });

const ageText = (r) => {
  if (r.minCarAge == null && r.maxCarAge == null) return "Any age";
  if (r.minCarAge == null) return `Up to ${r.maxCarAge} years old`;
  if (r.maxCarAge == null) return `${r.minCarAge} years or older`;
  return `${r.minCarAge} to ${r.maxCarAge} years old`;
};
const limitText = (n) => (n == null ? "No limit" : String(n));

function GarageDialog({ garage, kinds, onClose, onSaved }) {
  const [form, setForm] = useState(() =>
    garage
      ? {
          kind: garage.kind,
          name: garage.name,
          address: garage.address || "",
          brands: (garage.brands || []).join(", "),
          hours: garage.hours || "",
          phone: garage.phone || "",
          lat: garage.location?.lat ?? "",
          lng: garage.location?.lng ?? "",
          isActive: garage.isActive,
        }
      : EMPTY_GARAGE,
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const hasPlace = form.lat !== "" && form.lng !== "";

  const save = async () => {
    setSaving(true);
    setError("");
    const body = {
      ...form,
      brands: form.brands
        .split(",")
        .map((b) => b.trim())
        .filter(Boolean),
      lat: form.lat === "" ? null : Number(form.lat),
      lng: form.lng === "" ? null : Number(form.lng),
    };
    try {
      if (garage) await api.changeGarage(garage.id, body);
      else await api.addGarage(body);
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={garage ? `Change ${garage.name}` : "Add a garage"}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn g" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" disabled={saving || !form.name.trim()} onClick={save}>
            {saving ? "Saving…" : garage ? "Save" : "Add the garage"}
          </button>
        </>
      }
    >
      <Note>{error}</Note>
      <div className="grid2">
        <Field label="Kind">
          <select className="inp" value={form.kind} onChange={set("kind")}>
            {kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Name">
          <input className="inp" value={form.name} onChange={set("name")} maxLength={160} />
        </Field>
        <Field label="Address">
          <input className="inp" value={form.address} onChange={set("address")} maxLength={400} />
        </Field>
        <Field label={form.kind === "agency" ? "Brands it repairs (comma between them)" : "Brands it takes (empty for every brand)"}>
          <input className="inp" value={form.brands} onChange={set("brands")} placeholder="Toyota, Lexus" />
        </Field>
        <Field label="Opening hours">
          <input className="inp" value={form.hours} onChange={set("hours")} maxLength={200} placeholder="Sat to Thu, 7:00 to 19:00" />
        </Field>
        <Field label="Phone">
          <input className="inp" value={form.phone} onChange={set("phone")} maxLength={40} inputMode="tel" />
        </Field>
      </div>
      <Field label={hasPlace ? "Place on the map (click to move it)" : "Place on the map (click where it is)"} style={{ marginTop: 12 }}>
        <MapView
          height={260}
          pins={hasPlace ? [{ id: "here", lat: Number(form.lat), lng: Number(form.lng), color: "#C8102E", label: form.name || "Garage" }] : []}
          onPick={({ lat, lng }) => setForm((f) => ({ ...f, lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 }))}
          fitKey={garage?.id || "new"}
        />
      </Field>
      <div className="row" style={{ marginTop: 8, justifyContent: "space-between" }}>
        <small className="mut">{hasPlace ? `${form.lat}, ${form.lng}` : "Without a place, the garage cannot be picked by distance."}</small>
        {hasPlace ? (
          <button type="button" className="btn g sm" onClick={() => setForm((f) => ({ ...f, lat: "", lng: "" }))}>
            Clear the place
          </button>
        ) : null}
      </div>
      <label className="row" style={{ marginTop: 12, gap: 8 }}>
        <input type="checkbox" checked={form.isActive} onChange={set("isActive")} />
        In use (a garage not in use gets no tows)
      </label>
    </Dialog>
  );
}

/** One rule being edited. */
function RuleRow({ rule, index, total, kinds, plans, onChange, onMove, onRemove }) {
  const set = (key) => (e) => onChange({ ...rule, [key]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  const toggleIn = (key, value) => () =>
    onChange({ ...rule, [key]: rule[key].includes(value) ? rule[key].filter((v) => v !== value) : [...rule[key], value] });
  return (
    <div className="rule" style={{ padding: "14px 0", borderTop: index ? "1px solid #E4E7EC" : "none" }}>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div className="row" style={{ gap: 10, flex: 1, minWidth: 0 }}>
          <b style={{ minWidth: 22 }}>{index + 1}.</b>
          <input className="inp" value={rule.name} onChange={set("name")} placeholder="Name the rule, e.g. Young Toyotas to the agency" maxLength={120} style={{ flex: 1, minWidth: 220 }} />
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn g sm" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move up">
            ↑
          </button>
          <button type="button" className="btn g sm" disabled={index === total - 1} onClick={() => onMove(1)} aria-label="Move down">
            ↓
          </button>
          <button type="button" className="btn g sm" onClick={onRemove}>
            Remove
          </button>
        </div>
      </div>
      <div className="grid3" style={{ marginTop: 10 }}>
        <Field label="Send the car to">
          <select className="inp" value={rule.sendTo} onChange={set("sendTo")}>
            {kinds.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Car's age, in years (empty for any)">
          <div className="row" style={{ flexWrap: "nowrap", gap: 8 }}>
            <input className="inp" value={rule.minCarAge} onChange={set("minCarAge")} inputMode="numeric" placeholder="From" style={{ width: 90 }} />
            <input className="inp" value={rule.maxCarAge} onChange={set("maxCarAge")} inputMode="numeric" placeholder="To" style={{ width: 90 }} />
          </div>
        </Field>
        <Field label="Brands (comma between them, empty for every brand)">
          <input className="inp" value={rule.brands} onChange={set("brands")} placeholder="Toyota, Lexus" />
        </Field>
      </div>
      <div className="row" style={{ marginTop: 8, gap: 18, alignItems: "flex-start" }}>
        <div>
          <small className="mut">Kind of job (none ticked: both)</small>
          <div className="row" style={{ gap: 12, marginTop: 4 }}>
            {RULE_JOB_TYPES.map((jt) => (
              <label key={jt} className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={rule.jobTypes.includes(jt)} onChange={toggleIn("jobTypes", jt)} />
                {service(jt)}
              </label>
            ))}
          </div>
        </div>
        {plans.length ? (
          <div>
            <small className="mut">Only cars on these plans (none ticked: every car)</small>
            <div className="row" style={{ gap: 12, marginTop: 4 }}>
              {plans.map((p) => (
                <label key={p.id} className="row" style={{ gap: 6 }}>
                  <input type="checkbox" checked={rule.plan_ids.includes(p.id)} onChange={toggleIn("plan_ids", p.id)} />
                  {p.name}
                </label>
              ))}
            </div>
          </div>
        ) : null}
        <label className="row" style={{ gap: 6, marginLeft: "auto" }}>
          <input type="checkbox" checked={rule.isActive} onChange={set("isActive")} />
          In use
        </label>
      </div>
    </div>
  );
}

function RulesCard({ data, canManage, onSaved }) {
  const fromServer = (list) =>
    list.map((r) => ({
      key: r.id,
      name: r.name,
      sendTo: r.sendTo,
      minCarAge: r.minCarAge ?? "",
      maxCarAge: r.maxCarAge ?? "",
      brands: r.brands.join(", "),
      plan_ids: r.plan_ids,
      jobTypes: r.jobTypes,
      isActive: r.isActive,
    }));
  const [editing, setEditing] = useState(false);
  const [rules, setRules] = useState(() => fromServer(data.rules));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const plansById = new Map(data.plans.map((p) => [p.id, p.name]));

  const start = () => {
    setRules(fromServer(data.rules));
    setError("");
    setEditing(true);
  };
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.saveTowRules(
        rules.map((r) => ({
          name: r.name,
          sendTo: r.sendTo,
          minCarAge: r.minCarAge === "" ? null : Number(r.minCarAge),
          maxCarAge: r.maxCarAge === "" ? null : Number(r.maxCarAge),
          brands: r.brands,
          plan_ids: r.plan_ids,
          jobTypes: r.jobTypes,
          isActive: r.isActive,
        })),
      );
      setEditing(false);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  const change = (i, next) => setRules((list) => list.map((r, j) => (j === i ? next : r)));
  const move = (i, by) =>
    setRules((list) => {
      const next = [...list];
      const [r] = next.splice(i, 1);
      next.splice(i + by, 0, r);
      return next;
    });

  return (
    <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
      <div className="card-hd">
        <span className="ct">Tow rules</span>
        {canManage ? (
          editing ? (
            <div className="row">
              <button type="button" className="btn g sm" disabled={saving} onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="button" className="btn sm" disabled={saving || rules.length > 30} onClick={save}>
                {saving ? "Saving…" : "Save the rules"}
              </button>
            </div>
          ) : (
            <button type="button" className="btn g sm" onClick={start}>
              Change the rules
            </button>
          )
        ) : null}
      </div>
      <div style={{ padding: "12px 22px 0" }}>
        <small className="mut">
          Read from the top: the first rule that fits the car decides, and the garage of that kind nearest the car is chosen. A car no rule fits goes to the
          nearest approved garage. Dispatch can always choose another garage, and the car can be moved with a reason until it is received.
        </small>
      </div>
      <Note>{error}</Note>
      {editing ? (
        <div style={{ padding: "4px 22px 16px" }}>
          {rules.map((r, i) => (
            <RuleRow
              key={r.key}
              rule={r}
              index={i}
              total={rules.length}
              kinds={data.kinds}
              plans={data.plans.filter((p) => p.isActive || r.plan_ids.includes(p.id))}
              onChange={(next) => change(i, next)}
              onMove={(by) => move(i, by)}
              onRemove={() => setRules((list) => list.filter((_, j) => j !== i))}
            />
          ))}
          <button type="button" className="btn g sm" style={{ marginTop: 12 }} disabled={rules.length >= 30} onClick={() => setRules((l) => [...l, newRule()])}>
            Add a rule
          </button>
        </div>
      ) : data.rules.length === 0 ? (
        <Empty title="No rule yet">Every towed car goes to the nearest approved garage.</Empty>
      ) : (
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>Order</th>
                <th>Rule</th>
                <th>Fits</th>
                <th>Sends the car to</th>
              </tr>
            </thead>
            <tbody>
              {data.rules.map((r, i) => (
                <tr key={r.id}>
                  <td>{i + 1}</td>
                  <td>
                    <strong>{r.name}</strong> {r.isActive ? null : <Pill kind="no">Not in use</Pill>}
                  </td>
                  <td>
                    {[
                      ageText(r),
                      r.brands.length ? r.brands.join(", ") : "every brand",
                      r.plan_ids.length ? `on ${r.plan_ids.map((id) => plansById.get(id) || "a plan").join(" or ")}` : null,
                      r.jobTypes.length ? r.jobTypes.map(service).join(" or ") : "tows and accidents",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </td>
                  <td>{r.sendTo_text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Garages() {
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null, "new" or a garage

  const load = useCallback(() => {
    return Promise.all([api.garages(), api.plans()])
      .then(([g, p]) => {
        setData(g);
        setPlans(p.plans);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const canManage = !!data?.can_manage;
  const inUse = (data?.garages || []).filter((g) => g.isActive);
  return (
    <>
      <div className="hd">
        <div>
          <h1>Garages and tow rules</h1>
          <div className="sub">Where a towed car goes: your brand workshops, approved garages and salvage yards, and the rules that pick one.</div>
        </div>
        {canManage ? (
          <div className="row">
            <button type="button" className="btn" onClick={() => setEditing("new")}>
              Add a garage
            </button>
          </div>
        ) : null}
      </div>

      <Note>{error}</Note>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="card-hd ct">Garages</div>
        {!data ? (
          <Loading />
        ) : data.garages.length === 0 ? (
          <Empty title="No garage yet">
            {canManage
              ? "Add the garages a towed car may go to. Until then dispatch chooses where each car goes."
              : "Your account owner adds the garages. Until then dispatch chooses where each car goes."}
          </Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Garage</th>
                  <th>Kind</th>
                  <th>Brands</th>
                  <th>Hours and phone</th>
                  <th>On the map</th>
                  <th>Towed there, 30 days</th>
                  {canManage ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {data.garages.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <strong>{g.name}</strong> {g.isActive ? null : <Pill kind="no">Not in use</Pill>}
                      {g.address ? (
                        <>
                          <br />
                          <small>{g.address}</small>
                        </>
                      ) : null}
                    </td>
                    <td>{g.kind_text}</td>
                    <td>{g.brands.length ? g.brands.join(", ") : "Every brand"}</td>
                    <td>
                      {g.hours || "—"}
                      <br />
                      <small>{g.phone}</small>
                    </td>
                    <td>{g.location ? "Yes" : <Pill kind="wait">Not marked</Pill>}</td>
                    <td>{g.towed_30_days}</td>
                    {canManage ? (
                      <td className="r">
                        <button type="button" className="btn g sm" onClick={() => setEditing(g)}>
                          Change
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && data.garages.length > 0 && inUse.length === 0 ? <Note kind="warn">No garage is in use: dispatch chooses where each towed car goes.</Note> : null}

      {data ? <RulesCard key={JSON.stringify(data.rules)} data={data} canManage={canManage} onSaved={load} /> : null}

      <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
        <div className="card-hd ct">Cover plans</div>
        {!plans ? (
          <Loading />
        ) : plans.length === 0 ? (
          <Empty title="No plan yet">Sanad RSA sets your plans. Until then every car has your account's cover.</Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Services</th>
                  <th>Visits</th>
                  <th>Tows</th>
                  <th>Waiting period</th>
                  <th>Parts</th>
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong> {p.isActive ? null : <Pill kind="no">Not in use</Pill>}
                    </td>
                    <td>{p.coveredServices.length ? p.coveredServices.map(service).join(", ") : "Every service"}</td>
                    <td>{limitText(p.visitLimit)}</td>
                    <td>{limitText(p.towLimit)}</td>
                    <td>{p.waitingDays == null ? "Your account's" : p.waitingDays === 0 ? "None" : `${p.waitingDays} days`}</td>
                    <td>{p.partsIncluded ? "Included" : "Not included"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {plans && plans.length ? (
          <div style={{ padding: "12px 22px" }}>
            <small className="mut">
              A car is put on a plan by the Plan column of your upload. Its limits count over the whole cover period. To change a plan, ask Sanad RSA.
            </small>
          </div>
        ) : null}
      </div>

      {editing ? (
        <GarageDialog
          garage={editing === "new" ? null : editing}
          kinds={data?.kinds || []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      ) : null}
    </>
  );
}
