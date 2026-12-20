import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Field, Loading, Note } from "../components/Bits.jsx";
import { coverDay } from "../format.js";

// A dealership enrols a car at handover, on a phone in the showroom: the car
// is covered from today, before it has a plate. Sales and Head office only.

const EMPTY = {
  vin: "",
  make: "",
  model: "",
  year: String(new Date().getFullYear()),
  holderName: "",
  holderPhone: "",
  invoiceNumber: "",
  plate: "",
};

/** The plan a brand is put on: one made for the brand first, then one for every brand. */
function planForBrand(plans, brand) {
  const key = String(brand || "").trim().toLowerCase();
  return (
    plans.find((p) => key && (p.brands || []).some((b) => b.toLowerCase() === key)) ||
    plans.find((p) => !(p.brands || []).length) ||
    null
  );
}

const vinClean = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export default function Enrol() {
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [handover, setHandover] = useState("");
  const [planId, setPlanId] = useState("");
  const [planTouched, setPlanTouched] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [welcome, setWelcome] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    api
      .enrolOptions()
      .then((o) => {
        setOptions(o);
        setHandover(o.today);
        setBranchId(o.my_branch_id || (o.showrooms.length === 1 ? o.showrooms[0].id : ""));
        setWelcome(o.welcome_text_available);
      })
      .catch((e) => setError(e.message));
  }, []);

  const plans = options?.plans || [];
  const brands = useMemo(() => [...new Set(plans.flatMap((p) => p.brands || []))].sort(), [plans]);
  // The plan follows the brand until someone picks one.
  useEffect(() => {
    if (planTouched) return;
    const p = planForBrand(plans, form.make);
    setPlanId(p ? p.id : "");
  }, [form.make, plans, planTouched]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const plan = plans.find((p) => p.id === planId) || null;
  const vin = vinClean(form.vin);
  const ready =
    vin.length >= 11 &&
    form.make.trim() &&
    form.model.trim() &&
    form.holderName.trim() &&
    form.holderPhone.replace(/\D/g, "").length >= 7 &&
    handover;

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const made = await api.enrol({
        vin,
        make: form.make.trim(),
        model: form.model.trim(),
        year: form.year ? Number(form.year) : undefined,
        holderName: form.holderName.trim(),
        holderPhone: form.holderPhone.trim(),
        invoiceNumber: form.invoiceNumber.trim(),
        handoverDate: handover,
        plan_id: planId || undefined,
        plate: form.plate.trim(),
        branch_id: branchId || undefined,
        send_welcome_text: welcome,
      });
      setDone(made);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const again = () => {
    setDone(null);
    setForm(EMPTY);
    setPlanTouched(false);
    setHandover(options?.today || "");
  };

  if (!options && !error) return <Loading />;

  if (done) {
    const c = done.car;
    return (
      <div className="card pad" style={{ maxWidth: 560 }}>
        <div className="ok">
          <div className="okh">
            <Icon name="check" size={22} /> Enrolled
          </div>
          <p>The car is covered from its handover. The owner can call Sanad RSA for help on the road.</p>
          <div className="kv">
            <span>VIN</span>
            <b className="plate">{c.vinNumber}</b>
            <span>Car</span>
            <b>{c.car}</b>
            <span>Owner</span>
            <b>{c.holderName}</b>
            {c.plan ? (
              <>
                <span>Plan</span>
                <b>{c.plan.name}</b>
              </>
            ) : null}
            <span>Cover</span>
            <b>
              {coverDay(c.coverStart)} to {coverDay(c.coverEnd)}
            </b>
          </div>
          {done.welcome_text === "sent" || done.welcome_text === "queued" ? (
            <Note kind="good">A welcome text is on its way to the owner.</Note>
          ) : done.welcome_text === "failed" ? (
            <Note kind="warn">The welcome text could not be sent. The car is enrolled all the same.</Note>
          ) : null}
        </div>
        <div className="row" style={{ marginTop: 18, justifyContent: "flex-end" }}>
          <Link className="btn g" to="/cars">
            See the cars sold
          </Link>
          <button type="button" className="btn" onClick={again}>
            Enrol another car
          </button>
        </div>
      </div>
    );
  }

  const mineFixed = Boolean(options?.my_branch_id);
  const showrooms = options?.showrooms || [];
  return (
    <>
      <div className="hd">
        <div>
          <h1>Enrol a car</h1>
          <div className="sub">At handover: the car is covered from today, before it has a plate.</div>
        </div>
      </div>

      <form className="card pad" onSubmit={submit} style={{ maxWidth: 720 }} noValidate>
        <div className="ct" style={{ marginBottom: 14 }}>
          1. The car
        </div>
        <Field label="VIN (chassis number)">
          <input
            className="inp big"
            value={form.vin}
            onChange={set("vin")}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="17 letters and digits"
            maxLength={24}
            autoFocus
          />
        </Field>
        {vin && vin.length < 11 ? <div className="mut" style={{ marginTop: 6 }}>A VIN has 17 letters and digits.</div> : null}
        <div className="grid2" style={{ marginTop: 14 }}>
          <Field label="Brand">
            <input className="inp" value={form.make} onChange={set("make")} list="enrol-brands" placeholder="Toyota" />
            <datalist id="enrol-brands">
              {brands.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Field>
          <Field label="Model">
            <input className="inp" value={form.model} onChange={set("model")} placeholder="Land Cruiser" />
          </Field>
          <Field label="Year">
            <input className="inp" value={form.year} onChange={set("year")} inputMode="numeric" maxLength={4} />
          </Field>
          <Field label="Plate (if it has one)">
            <input className="inp" value={form.plate} onChange={set("plate")} placeholder="Optional" />
          </Field>
        </div>

        <div className="rule" />
        <div className="ct" style={{ marginBottom: 14 }}>
          2. The buyer
        </div>
        <div className="grid2">
          <Field label="Buyer's name">
            <input className="inp" value={form.holderName} onChange={set("holderName")} autoComplete="off" />
          </Field>
          <Field label="Buyer's phone">
            <input className="inp" value={form.holderPhone} onChange={set("holderPhone")} inputMode="tel" placeholder="+974 5000 0000" />
          </Field>
          <Field label="Invoice number">
            <input className="inp" value={form.invoiceNumber} onChange={set("invoiceNumber")} placeholder="Optional" />
          </Field>
          <Field label="Handover day">
            <input className="inp" type="date" value={handover} max={options?.today} onChange={(e) => setHandover(e.target.value)} />
          </Field>
        </div>

        <div className="rule" />
        <div className="ct" style={{ marginBottom: 14 }}>
          3. The cover
        </div>
        <div className="grid2">
          <Field label="Plan">
            <select
              className="inp"
              value={planId}
              onChange={(e) => {
                setPlanTouched(true);
                setPlanId(e.target.value);
              }}
            >
              <option value="">{plans.length ? "No plan: the dealership's own terms" : "No plans yet"}</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.brands?.length ? ` (${p.brands.join(", ")})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Showroom">
            {mineFixed ? (
              <input className="inp" value={showrooms.find((s) => s.id === branchId)?.name || "Your showroom"} disabled />
            ) : (
              <select className="inp" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">{showrooms.length ? "Choose a showroom" : "No showrooms yet"}</option>
                {showrooms.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {plan ? (
          <div className="mut" style={{ marginTop: 10 }}>
            {plan.months} months from handover. {plan.visitLimit == null ? "No visit limit" : `${plan.visitLimit} visits a year`}
            {plan.towLimit == null ? "" : `, ${plan.towLimit} of them tows`}. {plan.partsIncluded ? "Parts included." : "The owner pays for parts."}
          </div>
        ) : null}

        {options?.welcome_text_available ? (
          <label className="row" style={{ marginTop: 16, gap: 8 }}>
            <input type="checkbox" checked={welcome} onChange={(e) => setWelcome(e.target.checked)} />
            Send the owner a welcome text in the dealership's name
          </label>
        ) : null}

        <Note>{error}</Note>
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}>
          <Link className="btn g" to="/cars">
            Cancel
          </Link>
          <button className="btn" type="submit" disabled={!ready || busy} style={{ minWidth: 160 }}>
            {busy ? "Enrolling…" : "Enrol the car"}
          </button>
        </div>
      </form>
    </>
  );
}
