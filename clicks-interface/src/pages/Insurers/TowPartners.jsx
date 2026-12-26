import React, { useMemo, useState } from "react";
import {
  useGetTowPartnersQuery,
  useSetTowPartnerDriverMutation,
  useUpdateTowPartnerVendorMutation,
} from "../../store/insurersApi";
import { useGetAssignmentRosterQuery } from "../../store/technicianApi";
import { curShort } from "../../utils/market";
import "../../components/InsurerCover.css";

const technicianName = (tech) =>
  [tech.firstName, tech.lastName].filter(Boolean).join(" ") || "Technician";

/** One vendor: whether it tows for us, at what rate, and its drivers' accounts. */
function VendorRow({ vendor, drivers, technicians, linkedVendorOf, vendorNames }) {
  const [updateVendor, { isLoading: saving }] = useUpdateTowPartnerVendorMutation();
  const [setDriver, { isLoading: linking }] = useSetTowPartnerDriverMutation();
  const [rate, setRate] = useState(String(vendor.towRate ?? 0));
  const [pick, setPick] = useState("");
  const [error, setError] = useState("");

  const rateChanged = Number(rate === "" ? 0 : rate) !== Number(vendor.towRate || 0);

  // Technicians who are not this partner's drivers yet.
  const choices = technicians.filter((tech) => linkedVendorOf.get(String(tech._id)) !== vendor.id);

  const togglePartner = async (e) => {
    setError("");
    try {
      await updateVendor({ vendorId: vendor.id, isTowPartner: e.target.checked }).unwrap();
    } catch (err) {
      setError(err?.data?.message || "The change was not saved.");
    }
  };

  const saveRate = async () => {
    setError("");
    const amount = Number(rate === "" ? 0 : rate);
    if (Number.isNaN(amount) || amount < 0) {
      setError("The rate is a number, 0 or more.");
      return;
    }
    try {
      await updateVendor({ vendorId: vendor.id, towRate: amount }).unwrap();
    } catch (err) {
      setError(err?.data?.message || "The rate was not saved.");
    }
  };

  const addDriver = async () => {
    if (!pick) return;
    setError("");
    try {
      await setDriver({ technicianId: pick, vendor_id: vendor.id }).unwrap();
      setPick("");
    } catch (err) {
      setError(err?.data?.message || "The driver was not added.");
    }
  };

  const removeDriver = async (driver) => {
    setError("");
    try {
      await setDriver({ technicianId: driver.id, vendor_id: null }).unwrap();
    } catch (err) {
      setError(err?.data?.message || "The driver was not removed.");
    }
  };

  return (
    <tr>
      <td>
        <div className="ins-strong">{vendor.name}</div>
        {vendor.phone && <div className="ins-sub">{vendor.phone}</div>}
        {error && <div className="biz-error">{error}</div>}
      </td>
      <td>
        <label className="ins-switch">
          <input
            type="checkbox"
            role="switch"
            checked={vendor.isTowPartner}
            onChange={togglePartner}
            disabled={saving}
            aria-label={`${vendor.name} is a tow partner`}
          />
          <span className="ins-switch-track" aria-hidden="true" />
          <span>{vendor.isTowPartner ? "Yes" : "No"}</span>
        </label>
      </td>
      <td>
        {vendor.isTowPartner ? (
          <div className="ins-rate">
            <input
              type="number"
              className="ins-inline-input"
              min="0"
              step="any"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              aria-label={`Rate per tow for ${vendor.name}, in ${curShort()}`}
            />
            {rateChanged && (
              <button type="button" className="ins-small-btn" onClick={saveRate} disabled={saving}>
                {saving ? "Saving…" : "Save"}
              </button>
            )}
          </div>
        ) : (
          <span className="ins-sub">—</span>
        )}
      </td>
      <td>
        {drivers.length > 0 && (
          <ul className="ins-drivers">
            {drivers.map((driver) => (
              <li key={driver.id}>
                <span>
                  <span className="ins-strong">{driver.name || "Technician"}</span>
                  {driver.phone ? <span className="ins-sub"> {driver.phone}</span> : null}
                </span>
                <button
                  type="button"
                  className="ins-small-btn"
                  onClick={() => removeDriver(driver)}
                  disabled={linking}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        {vendor.isTowPartner ? (
          <div className="ins-rate">
            <select
              className="ins-inline-select"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              aria-label={`Add a driver for ${vendor.name}`}
            >
              <option value="">Choose a technician account…</option>
              {choices.map((tech) => {
                const other = linkedVendorOf.get(String(tech._id));
                return (
                  <option key={tech._id} value={tech._id}>
                    {technicianName(tech)}
                    {other ? ` (now a driver for ${vendorNames.get(other) || "another partner"})` : ""}
                  </option>
                );
              })}
            </select>
            <button
              type="button"
              className="ins-small-btn"
              onClick={addDriver}
              disabled={!pick || linking}
            >
              {linking ? "Saving…" : "Add driver"}
            </button>
          </div>
        ) : (
          drivers.length === 0 && (
            <span className="ins-sub">Mark as a tow partner to add its drivers.</span>
          )
        )}
      </td>
    </tr>
  );
}

/**
 * Tow partners: towing companies (vendors) that tow for Sanad RSA at a rate
 * per tow, and the technician accounts their drivers sign in with.
 */
function TowPartners() {
  const { data, isLoading, error } = useGetTowPartnersQuery();
  const { data: rosterData } = useGetAssignmentRosterQuery();

  const technicians = rosterData?.technicians || [];

  const { vendors, driversOf, linkedVendorOf, vendorNames } = useMemo(() => {
    const vendorList = data?.vendors || [];
    const byVendor = new Map();
    const linked = new Map();
    for (const driver of data?.drivers || []) {
      linked.set(String(driver.id), driver.vendor_id);
      if (!byVendor.has(driver.vendor_id)) byVendor.set(driver.vendor_id, []);
      byVendor.get(driver.vendor_id).push(driver);
    }
    return {
      vendors: vendorList,
      driversOf: byVendor,
      linkedVendorOf: linked,
      vendorNames: new Map(vendorList.map((vendor) => [vendor.id, vendor.name])),
    };
  }, [data]);

  return (
    <>
      <p className="ins-modal-text">
        A tow partner is a towing company that tows for Sanad RSA at an agreed rate. Its drivers
        sign in with technician accounts; each tow one of them completes is recorded as owed to the
        partner at this rate.
      </p>
      <div className="biz-table-wrap">
        {isLoading ? (
          <div className="biz-loading">Loading tow partners…</div>
        ) : error ? (
          <div className="biz-empty">
            {error?.data?.message || "Failed to load tow partners. Full admin access is required."}
          </div>
        ) : vendors.length === 0 ? (
          <div className="biz-empty">
            No vendors yet. A towing company is added to the vendor list first; it can then be
            marked as a tow partner here.
          </div>
        ) : (
          <div className="ins-table-scroll">
            <table className="ins-table">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Tow partner</th>
                  <th>Rate per tow ({curShort()})</th>
                  <th>Drivers</th>
                </tr>
              </thead>
              <tbody>
                {vendors.map((vendor) => (
                  <VendorRow
                    key={vendor.id}
                    vendor={vendor}
                    drivers={driversOf.get(vendor.id) || []}
                    technicians={technicians}
                    linkedVendorOf={linkedVendorOf}
                    vendorNames={vendorNames}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

export default TowPartners;
