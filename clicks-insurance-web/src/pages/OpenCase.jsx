import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api.js";
import MapView from "../components/MapView.jsx";
import CoverCard from "../components/CoverCard.jsx";
import { Field, Note } from "../components/Bits.jsx";
import { service } from "../format.js";
import { isDealer, t } from "../terms.js";

export default function OpenCase({ session }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [plate, setPlate] = useState(params.get("plate") || "");
  const [searched, setSearched] = useState("");
  const [cover, setCover] = useState(null);
  const [checking, setChecking] = useState(false);
  const [jobType, setJobType] = useState("");
  const [form, setForm] = useState({ driverName: "", driverPhone: "", claimNumber: "", place: "", note: "" });
  const [pin, setPin] = useState(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  // A dealership car on a cover plan has the plan's services; otherwise the account's.
  const services = (cover?.found && cover.services?.length ? cover.services : session.insurer.coveredServices) || [];

  const check = async (type = jobType, quiet = false, term) => {
    const q = String(term ?? plate).trim();
    if (q.length < 2) return;
    if (!quiet) setChecking(true);
    setError("");
    try {
      const found = await api.cover(q, type || undefined);
      setCover(found);
      setSearched(q);
      if (found.found && !quiet) {
        setForm((f) => ({
          ...f,
          driverName: f.driverName || found.vehicle.holderName || "",
          driverPhone: f.driverPhone || found.vehicle.holderPhone || "",
        }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setChecking(false);
    }
  };

  const pickService = (type) => {
    setJobType(type);
    // The answer depends on the service: a tow has its own limit.
    if (cover?.found) check(type, true);
  };

  const openCase = cover?.open_case;
  const ready = cover?.found && !openCase && jobType && form.driverPhone.trim() && (pin || form.place.trim().length >= 3);

  const send = async (e) => {
    e.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError("");
    try {
      const made = await api.openCase({
        vehicle_id: cover.vehicle.id,
        jobType,
        driverName: form.driverName.trim(),
        driverPhone: form.driverPhone.trim(),
        claimNumber: form.claimNumber.trim(),
        place: form.place.trim(),
        note: form.note.trim(),
        ...(pin ? { lat: pin.lat, lng: pin.lng } : {}),
        // Someone who sends after reading "Not covered" has chosen to.
        send_uncovered: !cover.covered,
      });
      navigate(`/cases/${made.case.id}`, { state: { justSent: true } });
    } catch (err) {
      if (err.body?.cover) setCover(err.body.cover);
      setError(err.message);
      setSending(false);
    }
  };

  return (
    <>
      <div className="hd">
        <div>
          <h1>Open a case</h1>
          <div className="sub">Check the car's cover, say what happened, and Sanad sends a technician.</div>
        </div>
      </div>

      <div className="two">
        <form className="card pad" onSubmit={send}>
          <div className="ct" style={{ marginBottom: 16 }}>
            1. Which car?
          </div>
          <div className="row" style={{ alignItems: "flex-end", flexWrap: "nowrap" }}>
            <Field label={isDealer() ? "Plate, VIN or owner's phone" : "Plate number"} style={{ flex: 1 }}>
              <input
                className="inp big"
                value={plate}
                onChange={(e) => setPlate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    check();
                  }
                }}
                placeholder="31 4827"
                autoFocus
              />
            </Field>
            <button type="button" className="btn" onClick={() => check()} disabled={checking || plate.trim().length < 2}>
              {checking ? "Checking…" : "Check cover"}
            </button>
          </div>
          <div className="mut" style={{ marginTop: 8 }}>
            {t("searchHint")}
          </div>

          <div className="rule" />
          <div className="ct" style={{ marginBottom: 14 }}>
            2. What happened?
          </div>
          <div className="chips">
            {services.map((s) => (
              <button type="button" key={s} className={`chip${jobType === s ? " on" : ""}`} onClick={() => pickService(s)}>
                {service(s)}
              </button>
            ))}
          </div>

          <div className="grid2" style={{ marginTop: 18 }}>
            <Field label="Driver's name">
              <input className="inp" value={form.driverName} onChange={set("driverName")} />
            </Field>
            <Field label="Driver's phone">
              <input className="inp" value={form.driverPhone} onChange={set("driverPhone")} inputMode="tel" placeholder="+974 5000 0000" />
            </Field>
            <Field label={t("yourClaimNumber")}>
              <input className="inp" value={form.claimNumber} onChange={set("claimNumber")} placeholder="Optional" />
            </Field>
            <Field label="Where is the car?">
              <input className="inp" value={form.place} onChange={set("place")} placeholder="Street, area, a landmark" />
            </Field>
          </div>
          <Field label="Note for the technician" style={{ marginTop: 14 }}>
            <textarea className="inp" value={form.note} onChange={set("note")} placeholder="Optional: where exactly, which car, a gate code" />
          </Field>

          {openCase ? (
            <Note kind="warn">
              This car already has an open case, <Link className="id" to={`/cases/${openCase.id}`}>{openCase.caseNumber}</Link>. Follow that one.
            </Note>
          ) : null}
          <Note>{error}</Note>

          <div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}>
            <Link className="btn g" to="/">
              Cancel
            </Link>
            <button className="btn" type="submit" disabled={!ready || sending}>
              {sending ? "Sending…" : cover?.found && !cover.covered ? "Send anyway, the driver pays" : "Send to Sanad"}
            </button>
          </div>
        </form>

        <div>
          <CoverCard
            cover={cover}
            searched={searched}
            onPick={(term) => check(jobType, false, term)}
          />
          <div className="card map-card" style={{ marginTop: 16 }}>
            <MapView
              height={250}
              pins={pin ? [{ id: "pin", lat: pin.lat, lng: pin.lng }] : []}
              onPick={setPin}
              fitKey={pin ? "picked" : "none"}
            />
            <div className="mut" style={{ padding: "12px 16px", fontSize: 13 }}>
              {pin ? (
                <>
                  Pin set. Click the map again to move it, or{" "}
                  <button type="button" className="link" onClick={() => setPin(null)}>
                    remove it
                  </button>
                  .
                </>
              ) : (
                "Click the map where the car is, or type the place. With a pin, the technician is tracked to it."
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
