import Icon from "./Icons.jsx";
import { coverDay } from "../format.js";
import { t } from "../terms.js";

function Usage({ label, used, limit }) {
  if (limit == null) return null;
  const part = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <>
      <div className="use">
        <span>{label}</span>
        <b style={{ fontWeight: 600 }}>
          {used} of {limit}
        </b>
      </div>
      <div className="bar">
        <i style={{ width: `${Math.max(2, part)}%` }} />
      </div>
    </>
  );
}

/** What a cover check said about one car. */
export default function CoverCard({ cover, searched, onPick }) {
  if (!cover) {
    return (
      <div className="ok idle">
        <div className="okh">The car's cover</div>
        <p>{t("coverIdle")}</p>
      </div>
    );
  }
  if (!cover.found && cover.ambiguous) {
    // More than one car matches (an owner with two cars, the same last 6 VIN
    // characters): the server never guesses, so the person picks.
    return (
      <div className="ok no">
        <div className="okh">
          <Icon name="search" size={22} /> {cover.matches.length} cars match
        </div>
        <p>More than one car matches “{searched}”. Choose the right one.</p>
        <div style={{ display: "grid", gap: 8 }}>
          {cover.matches.map((m) => (
            <button
              key={m.id}
              type="button"
              className="btn g sm"
              style={{ justifyContent: "flex-start", textAlign: "left" }}
              onClick={() => onPick && onPick(m.term)}
              disabled={!onPick}
            >
              {[m.plate || "No plate yet", m.vin_tail ? `VIN …${m.vin_tail}` : "", m.car, m.holderName].filter(Boolean).join(" · ")}
            </button>
          ))}
        </div>
      </div>
    );
  }
  if (!cover.found) {
    return (
      <div className="ok no">
        <div className="okh">
          <Icon name="cross" size={22} /> Not on your list
        </div>
        <p style={{ marginBottom: 0 }}>
          No covered car matches “{searched}”. {t("notOnList")}
        </p>
      </div>
    );
  }
  const v = cover.vehicle;
  const u = cover.usage;
  return (
    <div className={`ok${cover.covered ? "" : " no"}`}>
      <div className="okh">
        <Icon name={cover.covered ? "check" : "cross"} size={22} /> {cover.covered ? "Covered" : "Not covered"}
      </div>
      <p>
        {cover.covered
          ? t("paidByCover")
          : `${cover.reason_text}. If you send this case, the driver pays Sanad's normal price.`}
      </p>
      <div className="kv">
        <span>Plate</span>
        <b className="plate">{v.plate || "No plate yet"}</b>
        {v.vinNumber && !v.plate ? (
          <>
            <span>VIN</span>
            <b style={{ fontWeight: 600 }}>{v.vinNumber}</b>
          </>
        ) : null}
        {cover.plan ? (
          <>
            <span>Plan</span>
            <b style={{ fontWeight: 600 }}>{cover.plan.name}</b>
          </>
        ) : null}
        {v.policyNumber ? (
          <>
            <span>{t("policy")}</span>
            <b style={{ fontWeight: 600 }}>{v.policyNumber}</b>
          </>
        ) : null}
        {v.vehicleMake || v.vehicleModel ? (
          <>
            <span>Car</span>
            <b>{[v.vehicleMake, v.vehicleModel, v.vehicleYear].filter(Boolean).join(" ")}</b>
          </>
        ) : null}
        {v.holderName ? (
          <>
            <span>{t("holder")}</span>
            <b>{v.holderName}</b>
          </>
        ) : null}
        <span>Cover</span>
        <b>
          {coverDay(v.coverStart)} to {coverDay(v.coverEnd)}
        </b>
      </div>
      <Usage label="Visits used in this cover period" used={u.visits} limit={u.visitLimit} />
      <Usage label="Tows used in this cover period" used={u.tows} limit={u.towLimit} />
    </div>
  );
}
