import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, savedSignIn } from "../api.js";
import Icon from "../components/Icons.jsx";
import MapView from "../components/MapView.jsx";
import { Loading, Note } from "../components/Bits.jsx";
import { PhotoGrid, SignatureBlock } from "../components/Proof.jsx";
import "../proof.css";
import { clock, dayLong, minutes, phone, service, when } from "../format.js";

/**
 * The job report of one finished case: one A4 sheet to print or save as a
 * PDF. What the insurer may see only: no technician, no prices, no Sanad cost.
 */
export default function CaseReport() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api
      .oneCase(id)
      .then((d) => live && setData(d))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [id]);

  const c = data?.case;
  const pins = useMemo(
    () => (c?.point ? [{ id: "car", lat: c.point.lat, lng: c.point.lng, label: "" }] : []),
    [c?.point?.lat, c?.point?.lng]
  );

  if (error && !data) {
    return (
      <>
        <div className="crumb">
          <Link to="/cases">All cases</Link>
        </div>
        <Note>{error}</Note>
      </>
    );
  }
  if (!c) return <Loading />;

  const insurerName = savedSignIn()?.insurer?.name || "";
  const target = data.target_minutes;
  const late = c.arrival_minutes != null && c.arrival_minutes > target;
  const proof = c.proof || { signature: null, photos: [] };
  const outcome =
    c.status === "completed"
      ? "Completed"
      : c.status === "cancelled"
        ? "Cancelled"
        : c.status_text;

  const times = [
    { step: "Case opened", at: c.requested_at, note: "" },
    { step: "On the way", at: c.en_route_at, note: "" },
    {
      step: "Arrived",
      at: c.arrived_at,
      note:
        c.arrival_minutes != null
          ? `${minutes(c.arrival_minutes)} after the call, target ${minutes(target)}`
          : "",
      late,
    },
    { step: "Finished", at: c.completed_at || c.cancelled_at, note: "" },
  ];

  return (
    <>
      <div className="report-bar no-print">
        <div className="crumb" style={{ margin: 0 }}>
          <Link to="/cases">All cases</Link> &nbsp;/&nbsp; <Link to={`/cases/${c.id}`}>{c.caseNumber}</Link> &nbsp;/&nbsp; Job report
        </div>
        <button type="button" className="btn" onClick={() => window.print()}>
          <Icon name="print" /> Download PDF
        </button>
      </div>
      {c.status !== "completed" ? (
        <div className="no-print" style={{ marginBottom: 16 }}>
          <Note kind="warn">This case is not finished yet, so the report is not complete.</Note>
        </div>
      ) : null}

      <article className="sheet">
        <div className="head">
          <div>
            <div className="mut">Job report</div>
            <h1>Case {c.caseNumber}</h1>
            <div className="mut" style={{ marginTop: 4 }}>
              {insurerName}
              {c.completed_at ? ` · finished ${dayLong(c.completed_at)}` : ""}
            </div>
          </div>
          <img src="/logo-red.png" alt="Sanad RSA" onError={(e) => (e.currentTarget.style.display = "none")} />
        </div>

        <h2>Case</h2>
        <div className="kv2">
          <span>Insurer</span>
          <b>{insurerName || "—"}</b>
          <span>Cover</span>
          <b>{c.covered ? "Covered" : `Not covered${c.reason_text ? `: ${c.reason_text}` : ""}`}</b>
          <span>Claim number</span>
          <b>{c.claimNumber || "—"}</b>
          <span>Policy number</span>
          <b>{c.policyNumber || "—"}</b>
          <span>Service</span>
          <b>{service(c.service) || "—"}</b>
          <span>Outcome</span>
          <b>{outcome}</b>
        </div>

        <h2>Car and driver</h2>
        <div className="kv2">
          <span>Car</span>
          <b>{c.car || "—"}</b>
          <span>Plate</span>
          <b className="plate">{c.plate || "—"}</b>
          <span>Driver</span>
          <b>{c.driver?.name || "—"}</b>
          <span>Phone</span>
          <b>{phone(c.driver?.phone) || "—"}</b>
        </div>

        <h2>Place</h2>
        {c.point ? (
          <div className="mapbox">
            <MapView still pins={pins} height={200} fitKey={`report:${c.id}`} />
          </div>
        ) : null}
        <div>{c.place || (c.point ? `${c.point.lat.toFixed(5)}, ${c.point.lng.toFixed(5)}` : "—")}</div>

        <h2>Times</h2>
        <table>
          <thead>
            <tr>
              <th>Step</th>
              <th>Time</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {times.map((t) => (
              <tr key={t.step}>
                <td>{t.step}</td>
                <td>{t.at ? `${dayLong(t.at)}, ${clock(t.at)}` : "—"}</td>
                <td className={t.note ? (t.late ? "late" : "ontime") : undefined}>{t.note}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h2>Photos</h2>
        <PhotoGrid photos={proof.photos} />

        <h2>Driver's signature</h2>
        <SignatureBlock signature={proof.signature} />

        <div className="foot">
          <span>Sanad RSA roadside assistance</span>
          <span>Printed {when(new Date())}</span>
        </div>
      </article>
    </>
  );
}
