import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import MapView from "../components/MapView.jsx";
import { Loading, Note, StatusPill } from "../components/Bits.jsx";
import ProofCard from "../components/Proof.jsx";
import TrackLinkCard from "../components/TrackLinkCard.jsx";
import DestinationCard from "../components/DestinationCard.jsx";
import { ago, clock, minutes, phone, service, when } from "../format.js";
import { t } from "../terms.js";

const REFRESH_MS = 10000;
const ORDER = ["received", "assigned", "accepted", "on_the_way", "on_site", "completed"];

function Progress({ c, now }) {
  if (c.status === "declined") {
    return (
      <div className="tl">
        <div className="s">
          <b>Case received</b>
          <small>
            {when(c.requested_at)}
            {c.opened_by_name ? ` · opened by ${c.opened_by_name}` : ""}
          </small>
        </div>
        <div className="s bad">
          <b>Not taken up by Sanad</b>
          <small>{c.declined_reason || "Call the dispatch desk for the reason"}</small>
        </div>
      </div>
    );
  }
  const at = c.status === "on_hold" ? ORDER.indexOf("on_site") : ORDER.indexOf(c.status);
  const cancelled = c.status === "cancelled";
  const steps = [
    {
      key: "received",
      title: "Case received",
      text: `${when(c.requested_at)}${c.opened_by_name ? ` · opened by ${c.opened_by_name}` : c.kind === "job" && !c.opened_by ? " · called in to Sanad" : ""}`,
      time: c.requested_at,
    },
    { key: "assigned", title: "Technician assigned", text: c.assigned_at ? clock(c.assigned_at) : "", time: c.assigned_at },
    { key: "accepted", title: "Technician accepted", text: c.accepted_at ? clock(c.accepted_at) : "", time: c.accepted_at },
    {
      key: "on_the_way",
      title: "On the way",
      text: c.en_route_at
        ? `Set off ${clock(c.en_route_at)}${c.status === "on_the_way" && c.eta_minutes != null ? ` · arrives in about ${minutes(c.eta_minutes)}` : ""}`
        : "",
      time: c.en_route_at,
    },
    {
      key: "on_site",
      title: "Arrived",
      text: c.arrived_at
        ? `${clock(c.arrived_at)}${c.arrival_minutes != null ? ` · ${minutes(c.arrival_minutes)} after the call` : ""}`
        : "Confirmed by the technician's GPS",
      time: c.arrived_at,
    },
    { key: "completed", title: "Completed", text: c.completed_at ? when(c.completed_at) : "With the driver's signature", time: c.completed_at },
  ];
  return (
    <div className="tl">
      {steps.map((s, i) => {
        // A step is done when its time is known or a later step has been reached.
        const done = !!s.time || (!cancelled && i < at) || (!cancelled && c.status === "completed");
        const current = !cancelled && i === at && c.status !== "completed";
        if (cancelled && !done) return null;
        return (
          <div key={s.key} className={`s${current ? " now" : done ? "" : " todo"}`}>
            <b>{s.title}</b>
            <small>{done || current ? s.text || (current ? ago(c.requested_at, now) : "") : s.text}</small>
          </div>
        );
      })}
      {cancelled ? (
        <div className="s bad">
          <b>Cancelled</b>
          <small>{when(c.cancelled_at)} · not charged, and no visit used</small>
        </div>
      ) : null}
    </div>
  );
}

export default function CaseDetail() {
  const { id } = useParams();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    try {
      setData(await api.oneCase(id));
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const isOpen = data?.case?.open;
  useEffect(() => {
    if (!isOpen) return undefined;
    const poll = setInterval(load, REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 5000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [isOpen, load]);

  const c = data?.case;
  const pins = useMemo(
    () => (c?.point ? [{ id: "car", lat: c.point.lat, lng: c.point.lng, label: "Your customer" }] : []),
    [c?.point?.lat, c?.point?.lng]
  );
  const techs = useMemo(
    () =>
      c?.technician
        ? [
            {
              id: "tech",
              lat: c.technician.lat,
              lng: c.technician.lng,
              label: c.eta_minutes != null ? minutes(c.eta_minutes) : "",
              to: c.point && c.status !== "on_site" ? c.point : null,
            },
          ]
        : [],
    [c?.technician?.lat, c?.technician?.lng, c?.eta_minutes, c?.status, c?.point]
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

  const u = data.usage;
  const soFar = c.arrived_at ? c.arrival_minutes : Math.max(0, Math.round((now - new Date(c.requested_at).getTime()) / 60000));
  const late = soFar != null && soFar > data.target_minutes;

  let banner = null;
  if (c.status === "on_the_way") {
    banner = c.eta_minutes != null
      ? { big: `Arrives in about ${minutes(c.eta_minutes)}`, small: c.technician ? `Position seen ${ago(c.technician.seen_at, now)}` : "" }
      : { big: "On the way", small: c.point ? "Waiting for the technician's position" : "This case has no pin, so the arrival time cannot be worked out" };
  } else if (c.status === "on_site") {
    banner = { big: "With the driver now", small: c.arrived_at ? `Arrived ${clock(c.arrived_at)}` : "" };
  } else if (c.status === "received") {
    banner = { big: "Finding a technician", small: `Sent to Sanad ${ago(c.requested_at, now)}` };
  } else if (c.status === "assigned" || c.status === "accepted") {
    banner = { big: c.status_text, small: "Setting off shortly" };
  }

  return (
    <>
      <div className="hd">
        <div>
          <div className="crumb">
            <Link to="/cases">All cases</Link> &nbsp;/&nbsp; {c.caseNumber}
          </div>
          <h1>
            Case {c.caseNumber} &nbsp;
            <StatusPill c={c} />
          </h1>
          <div className="sub">
            {[service(c.service), c.claimNumber && `${t("claim")} ${c.claimNumber}`, c.policyNumber && `${t("policy")} ${c.policyNumber}`, c.tow_destination?.name && `Towed to ${c.tow_destination.name}`].filter(Boolean).join(" · ")}
          </div>
        </div>
        <button type="button" className="btn g no-print" onClick={load}>
          <Icon name="clock" /> Refresh
        </button>
      </div>

      {location.state?.justSent && c.status === "received" ? (
        <>
          <Note kind="good">Sent to Sanad. This page updates by itself as the technician is assigned and sets off.</Note>
          <div style={{ height: 16 }} />
        </>
      ) : null}
      {error ? (
        <>
          <Note>{error}</Note>
          <div style={{ height: 16 }} />
        </>
      ) : null}

      <div className="two">
        <div>
          <div className="card map-card">
            <MapView pins={pins} techs={techs} height={430} fitKey={`${c.id}:${c.technician ? "t" : ""}:${c.point ? "p" : ""}`} />
            {banner ? (
              <div className="eta">
                <div className="mut">Sanad technician</div>
                <div className="big">{banner.big}</div>
                {banner.small ? (
                  <div className="mut" style={{ marginTop: 2 }}>
                    {banner.small}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="card facts" style={{ marginTop: 16 }}>
            <div>
              <div className="mut">Target</div>
              <b>Arrive within {minutes(data.target_minutes)}</b>
            </div>
            <div>
              <div className="mut">{c.arrived_at ? "Arrived after" : c.open ? "Time so far" : "Arrival"}</div>
              <b style={late && (c.open || c.arrived_at) ? { color: "#B42318" } : undefined}>
                {c.arrived_at || c.open ? minutes(soFar) : "—"}
              </b>
            </div>
            <div>
              <div className="mut">This visit</div>
              <b style={{ color: c.covered ? "#067647" : "#B42318" }}>{c.covered ? "Covered" : "Not covered"}</b>
              {!c.covered && c.reason_text ? <div className="mut">{c.reason_text}</div> : null}
            </div>
            <div>
              <div className="mut">Visits left for this car</div>
              <b>{u && u.visitLimit != null ? `${u.visitsLeft} of ${u.visitLimit}` : "No limit"}</b>
              {data.plan ? <div className="mut">{`On the ${data.plan.name} plan`}</div> : null}
              {data.waiting && !data.waiting.passed ? (
                <div className="mut">{`Waiting period of ${data.waiting.days} days, until ${when(data.waiting.ends_at)}`}</div>
              ) : null}
            </div>
          </div>
          <DestinationCard c={c} onChanged={load} />
          {c.status === "completed" ? <ProofCard c={c} /> : null}
        </div>

        <div>
          <div className="card pad">
            <div className="ct" style={{ marginBottom: 14 }}>
              Progress
            </div>
            <Progress c={c} now={now} />
          </div>
          <div className="card pad" style={{ marginTop: 16 }}>
            <div className="ct" style={{ marginBottom: 12 }}>
              Car and driver
            </div>
            <div className="kv">
              <span>Plate</span>
              <b className="plate">{c.plate}</b>
              {c.car ? (
                <>
                  <span>Car</span>
                  <b>{c.car}</b>
                </>
              ) : null}
              <span>Driver</span>
              <b>{c.driver.name}</b>
              <span>Phone</span>
              <b>{phone(c.driver.phone)}</b>
              <span>Place</span>
              <b>{c.place || (c.point ? "Pin on the map" : "—")}</b>
              {c.note ? (
                <>
                  <span>Note</span>
                  <b>{c.note}</b>
                </>
              ) : null}
            </div>
          </div>
          <TrackLinkCard c={c} />
        </div>
      </div>
    </>
  );
}
