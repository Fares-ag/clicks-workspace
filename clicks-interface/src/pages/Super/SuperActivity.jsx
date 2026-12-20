import React from "react";
import { useGetCountriesQuery, useGetSuperAuditQuery } from "../../store/countryApi";
import { countryName } from "../../utils/market";
import { SensitiveCard } from "./SuperLists";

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
  staff_create: "Added a person",
  staff_access_change: "Changed someone's countries or roles",
  staff_active: "Switched a login on or off",
  staff_password: "Set a new password for someone",
};

// A country's settings, as the Countries page calls them.
const SETTINGS = {
  brandName: "Brand name",
  legalName: "Name on receipts",
  supportPhone: "Support number",
  names: "Country name",
  paymentAdapter: "How it is paid",
  timezone: "Time zone",
  currency: "Currency",
  callingCode: "Calling code",
  nationalLength: "Digits in a local number",
  mapCenter: "Map centre",
  "flags.publicSos": "SOS",
  "flags.publicSignup": "New sign-ups",
  "flags.customerMembership": "Packages",
  "flags.jobCardPay": "Card payment for jobs",
  "flags.membershipCard": "Card payment for packages",
  "flags.membershipAutoRenew": "Packages renew by themselves",
  "flags.savedCards": "Saved cards",
};

/** What happened, in words: countries and zones by name, never by code. */
function detail(entry, nameOf) {
  const c = entry.changes || {};
  if (c.country?.to) {
    return c.country.from ? `From ${nameOf(c.country.from)} to ${nameOf(c.country.to)}` : nameOf(c.country.to);
  }
  const parts = [];
  if (c.zone) parts.push(c.zone_name || c.zone);
  if (c.version) parts.push(`version ${c.version}`);
  for (const [key, change] of Object.entries(c)) {
    if (!SETTINGS[key] || !change || typeof change !== "object") continue;
    if (key.startsWith("flags.")) parts.push(`${SETTINGS[key]} ${change.to ? "on" : "off"}`);
    else if (typeof change.to === "string" && change.to) parts.push(`${SETTINGS[key]}: ${change.to}`);
    else parts.push(SETTINGS[key]);
  }
  return parts.join(" · ");
}

function SuperActivity() {
  const { data: entries = [], isLoading, isError } = useGetSuperAuditQuery({ limit: 100 });
  const { data: countries = [] } = useGetCountriesQuery();
  const nameOf = (code) => countryName(countries.find((c) => c.code === code)) || code;
  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Activity</h1>
          <p className="super-dim">Who entered a country, published a zone, or paused or changed a country.</p>
        </div>
      </div>
      <SensitiveCard />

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
                  <td>{e.country ? nameOf(e.country) : "–"}</td>
                  <td>{detail(e, nameOf)}</td>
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
