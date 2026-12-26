import Icon from "./Icons.jsx";
import { coverDay } from "../format.js";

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
export default function CoverCard({ cover, searched }) {
  if (!cover) {
    return (
      <div className="ok idle">
        <div className="okh">The car's cover</div>
        <p>Type the plate and check the cover. What the policy pays for is shown here.</p>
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
          No covered car matches “{searched}”. Check the plate, or add the car under Covered cars first.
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
          ? "This visit is paid for by the policy. The driver pays only for parts, such as a new battery."
          : `${cover.reason_text}. If you send this case, the driver pays Sanad's normal price.`}
      </p>
      <div className="kv">
        <span>Plate</span>
        <b className="plate">{v.plate}</b>
        {v.policyNumber ? (
          <>
            <span>Policy</span>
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
            <span>Policyholder</span>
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
