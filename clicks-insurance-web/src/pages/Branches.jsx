import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { Dialog, Empty, Field, Loading, Note, Pill } from "../components/Bits.jsx";
import MapView from "../components/MapView.jsx";
import { money, service } from "../format.js";
import { roleName } from "../terms.js";

// A dealership's showrooms and service centres, and the cover plans Sanad set
// for it. Head office adds and changes branches and says who works where;
// everyone else reads. Tows go to the nearest active service centre that
// serves the car's brand, so a centre needs its place on the map.

const TYPE = { showroom: "Showroom", service_centre: "Service centre" };
const EMPTY = { type: "service_centre", name: "", address: "", brands: "", hours: "", phone: "", lat: "", lng: "", isActive: true };

const limitText = (n) => (n == null ? "No limit" : `${n} a year`);

function BranchDialog({ branch, onClose, onSaved }) {
  const [form, setForm] = useState(() =>
    branch
      ? {
          type: branch.type,
          name: branch.name,
          address: branch.address,
          brands: (branch.brands || []).join(", "),
          hours: branch.hours,
          phone: branch.phone,
          lat: branch.location?.lat ?? "",
          lng: branch.location?.lng ?? "",
          isActive: branch.isActive,
        }
      : EMPTY,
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
      if (branch) await api.changeBranch(branch.id, body);
      else await api.addBranch(body);
      onSaved();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Dialog
      title={branch ? `Change ${branch.name}` : "Add a branch"}
      wide
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn g" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" disabled={saving || !form.name.trim()} onClick={save}>
            {saving ? "Saving…" : branch ? "Save" : "Add the branch"}
          </button>
        </>
      }
    >
      <Note>{error}</Note>
      <div className="grid2">
        <Field label="Type">
          <select className="inp" value={form.type} onChange={set("type")}>
            <option value="service_centre">Service centre</option>
            <option value="showroom">Showroom</option>
          </select>
        </Field>
        <Field label="Name">
          <input className="inp" value={form.name} onChange={set("name")} maxLength={160} />
        </Field>
        <Field label="Address">
          <input className="inp" value={form.address} onChange={set("address")} maxLength={400} />
        </Field>
        <Field label="Brands it serves (comma between them, empty for every brand)">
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
          pins={hasPlace ? [{ id: "here", lat: Number(form.lat), lng: Number(form.lng), color: "#C8102E", label: form.name || "Branch" }] : []}
          onPick={({ lat, lng }) => setForm((f) => ({ ...f, lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 }))}
          fitKey={branch?.id || "new"}
        />
      </Field>
      <div className="row" style={{ marginTop: 8, justifyContent: "space-between" }}>
        <small className="mut">
          {hasPlace ? `${form.lat}, ${form.lng}` : form.type === "service_centre" ? "Without a place, tows cannot be sent here by distance." : ""}
        </small>
        {hasPlace ? (
          <button type="button" className="btn g sm" onClick={() => setForm((f) => ({ ...f, lat: "", lng: "" }))}>
            Clear the place
          </button>
        ) : null}
      </div>
      <label className="row" style={{ marginTop: 12, gap: 8 }}>
        <input type="checkbox" checked={form.isActive} onChange={set("isActive")} />
        Open (a closed branch gets no tows and no new cars)
      </label>
    </Dialog>
  );
}

export default function Branches({ session }) {
  const [branches, setBranches] = useState(null);
  const [people, setPeople] = useState(null);
  const [plans, setPlans] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null, "new" or a branch
  const [moving, setMoving] = useState("");
  const rights = session?.rights || session?.user?.rights || [];
  const headOffice = rights.includes("branches.manage");

  const load = useCallback(() => {
    return Promise.all([api.branches(), api.plans()])
      .then(([b, p]) => {
        setBranches(b.branches);
        setPeople(b.people || null);
        setPlans(p.plans);
        setError("");
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const moveLogin = async (person, branchId) => {
    setMoving(person.id);
    try {
      await api.setLoginBranch(person.id, branchId);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setMoving("");
    }
  };

  const open = (branches || []).filter((b) => b.isActive);
  return (
    <>
      <div className="hd">
        <div>
          <h1>Branches and plans</h1>
          <div className="sub">Your showrooms and service centres, and the cover plans Sanad RSA set for your cars.</div>
        </div>
        {headOffice ? (
          <div className="row">
            <button type="button" className="btn" onClick={() => setEditing("new")}>
              Add a branch
            </button>
          </div>
        ) : null}
      </div>

      <Note>{error}</Note>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="card-hd ct">Branches</div>
        {!branches ? (
          <Loading />
        ) : branches.length === 0 ? (
          <Empty title="No branch yet">
            {headOffice
              ? "Add your showrooms and service centres. Tows go to the nearest service centre that serves the car's brand."
              : "Your head office adds the showrooms and service centres."}
          </Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>Brands</th>
                  <th>Hours and phone</th>
                  <th>On the map</th>
                  <th>Logins</th>
                  {headOffice ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {branches.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.name}</strong> {b.isActive ? null : <Pill kind="no">Closed</Pill>}
                      <br />
                      <small>
                        {TYPE[b.type]}
                        {b.address ? ` · ${b.address}` : ""}
                      </small>
                    </td>
                    <td>{b.brands.length ? b.brands.join(", ") : "Every brand"}</td>
                    <td>
                      {b.hours || "—"}
                      <br />
                      <small>{b.phone}</small>
                    </td>
                    <td>{b.location ? "Yes" : b.type === "service_centre" ? <Pill kind="wait">Not marked</Pill> : "No"}</td>
                    <td>{b.logins}</td>
                    {headOffice ? (
                      <td className="r">
                        <button type="button" className="btn g sm" onClick={() => setEditing(b)}>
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

      {headOffice && people ? (
        <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
          <div className="card-hd ct">Who works where</div>
          <div style={{ padding: "12px 22px" }}>
            <small className="mut">
              Sales at a showroom see and enrol only that showroom's cars. After-sales at a service centre see only the cars towed there.
            </small>
          </div>
          {people.length === 0 ? (
            <Empty title="No login yet" />
          ) : (
            <div className="scroll-x">
              <table>
                <thead>
                  <tr>
                    <th>Login</th>
                    <th>Role</th>
                    <th>Branch</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {p.name} {p.isActive ? null : <Pill kind="no">Switched off</Pill>}
                      </td>
                      <td>{roleName(p.role)}</td>
                      <td>
                        <select
                          className="inp"
                          style={{ minWidth: 220 }}
                          value={p.branch_id || ""}
                          disabled={moving === p.id}
                          onChange={(e) => moveLogin(p, e.target.value)}
                          aria-label={`Branch of ${p.name}`}
                        >
                          <option value="">Every branch</option>
                          {(branches || [])
                            .filter((b) => b.isActive || b.id === p.branch_id)
                            .map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name} ({TYPE[b.type]})
                              </option>
                            ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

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
                  <th>Brands</th>
                  <th>Cover</th>
                  <th>Services</th>
                  <th>Visits</th>
                  <th>Tows</th>
                  <th>Parts</th>
                  {headOffice ? <th className="r">Price per car</th> : null}
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong> {p.isActive ? null : <Pill kind="no">Not in use</Pill>}
                    </td>
                    <td>{p.brands.length ? p.brands.join(", ") : "Every brand"}</td>
                    <td>{p.months % 12 === 0 ? `${p.months / 12} year${p.months === 12 ? "" : "s"}` : `${p.months} months`}</td>
                    <td>{p.coveredServices.length ? p.coveredServices.map(service).join(", ") : "Every service"}</td>
                    <td>{limitText(p.visitLimit)}</td>
                    <td>{limitText(p.towLimit)}</td>
                    <td>{p.partsIncluded ? "Included" : "Not included"}</td>
                    {headOffice ? <td className="r">{p.pricePerCar != null ? money(p.pricePerCar) : "—"}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {plans && plans.length ? (
          <div style={{ padding: "12px 22px" }}>
            <small className="mut">Limits count from the handover date, one year at a time. To change a plan, ask Sanad RSA.</small>
          </div>
        ) : null}
      </div>

      {open.length === 0 && branches && branches.length > 0 ? (
        <Note kind="warn">Every branch is closed: tows cannot be sent to a service centre.</Note>
      ) : null}

      {editing ? (
        <BranchDialog
          branch={editing === "new" ? null : editing}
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
