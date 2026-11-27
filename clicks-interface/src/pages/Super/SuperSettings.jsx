import React, { useState } from "react";
import { useUpdateCountryMutation } from "../../store/countryApi";
import { num } from "./superKit";

/**
 * The lowest and highest price head office expects for a service in one
 * country. Nothing is refused at dispatch: a job priced outside them shows
 * under "Worth a second look" on the Operations page.
 */
const SERVICES = [
  "Battery Replacement",
  "Flat Tire",
  "Tire Change",
  "Mechanical",
  "Lock Out",
  "No Start",
  "Fuel Delivery",
  "Towing",
  "Battery Change",
  "Oil Change",
  "Tyre Change",
  "Full Service",
  "Car Wash - Interior",
  "Car Wash - Exterior",
  "Car Wash - Full",
  "Car Wash - Full Polish",
  "Car Tinting",
  "Inspection",
];

export function PriceLimits({ country }) {
  const [updateCountry, { isLoading }] = useUpdateCountryMutation();
  const [rows, setRows] = useState(() => (country.priceLimits || []).map((l) => ({ service: l.service, min: l.min ?? "", max: l.max ?? "" })));
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const set = (i, key) => (e) => setRows(rows.map((r, n) => (n === i ? { ...r, [key]: e.target.value } : r)));
  const known = [...new Set([...SERVICES, ...rows.map((r) => r.service).filter(Boolean)])];
  const saved = country.priceLimits || [];

  return (
    <>
      <h3>Price limits</h3>
      <p className="super-note">
        {saved.length === 0
          ? "None set. Without limits, a job is only listed when its price is far from what the service usually costs here."
          : `${num(saved.length)} set: ${saved.map((l) => `${l.service} ${l.min ?? "any"} to ${l.max ?? "any"} ${country.currency}`).join("; ")}.`}{" "}
        <button type="button" className="super-link" onClick={() => setOpen((v) => !v)}>
          {open ? "Close" : saved.length ? "Change them" : "Set limits"}
        </button>
      </p>
      {error && <p className="super-error">{error}</p>}
      {said && <p className="super-fine">{said}</p>}
      {open && (
        <form
          className="super-limits"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            setSaid("");
            try {
              await updateCountry({
                code: country.code,
                priceLimits: rows.filter((r) => r.service).map((r) => ({ service: r.service, min: r.min === "" ? null : Number(r.min), max: r.max === "" ? null : Number(r.max) })),
              }).unwrap();
              setSaid("Saved.");
              setOpen(false);
            } catch (err) {
              setError(err?.data?.message || "The limits were not saved. Try again.");
            }
          }}
        >
          {rows.map((row, i) => (
            <div key={i} className="super-limits-row">
              <select value={row.service} onChange={set(i, "service")} aria-label="Service" required>
                <option value="" disabled>
                  Choose a service
                </option>
                {known.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input type="number" min="0" step="any" value={row.min} onChange={set(i, "min")} placeholder={`Lowest, ${country.currency}`} aria-label="Lowest price" />
              <input type="number" min="0" step="any" value={row.max} onChange={set(i, "max")} placeholder={`Highest, ${country.currency}`} aria-label="Highest price" />
              <button type="button" className="super-link" onClick={() => setRows(rows.filter((_, n) => n !== i))}>
                Remove
              </button>
            </div>
          ))}
          <div className="super-limits-row">
            <button type="button" className="super-link" onClick={() => setRows([...rows, { service: "", min: "", max: "" }])}>
              Add a service
            </button>
            <button type="submit" className="super-button" disabled={isLoading}>
              Save the limits
            </button>
          </div>
        </form>
      )}
    </>
  );
}

export default PriceLimits;
