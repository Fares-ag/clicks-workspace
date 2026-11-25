import React from "react";
import { useGetSuperAuditQuery } from "../../store/countryApi";

/** What head office has done: countries entered, zones published, pauses, flags. */
const LABELS = {
  admin_country_enter: "Entered a country",
  admin_country_switch: "Worked in another country",
  "country.create": "Added a country",
  "country.update": "Changed a country's settings",
  "country.open": "Opened a country",
  "country.pause": "Paused a country",
  "zone.draft": "Saved a zone draft",
  "zone.publish": "Published a zone",
  "zone.restore": "Published an earlier zone version again",
  "zone.unpublish": "Took a zone out of use",
};

function detail(entry) {
  const c = entry.changes || {};
  if (c.country?.to) return c.country.from ? `${c.country.from} → ${c.country.to}` : c.country.to;
  const parts = [];
  if (c.code) parts.push(typeof c.code === "object" ? c.code.to : c.code);
  if (c.zone) parts.push(c.zone);
  if (c.version) parts.push(`version ${c.version}`);
  const flags = Object.keys(c).filter((k) => k.startsWith("flags."));
  for (const f of flags) parts.push(`${f.slice(6)}: ${c[f].to ? "on" : "off"}`);
  return parts.join(" · ");
}

function SuperActivity() {
  const { data: entries = [], isLoading, isError } = useGetSuperAuditQuery({ limit: 100 });
  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Activity</h1>
          <p className="super-dim">Who entered a country, published a zone, or paused or changed a country.</p>
        </div>
      </div>
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The activity could not be loaded. Try again.</p>}
      {!isLoading && !isError && (
        <div className="super-card super-table-wrap">
          <table className="super-table super-table--plain">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">What</th>
                <th scope="col">Country</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 && (
                <tr>
                  <td colSpan={5} className="super-dim">
                    Nothing yet.
                  </td>
                </tr>
              )}
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>{new Date(e.at).toLocaleString()}</td>
                  <td>{e.admin_name || "–"}</td>
                  <td>{LABELS[e.action] || e.action}</td>
                  <td>{e.country || "–"}</td>
                  <td>{detail(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default SuperActivity;
