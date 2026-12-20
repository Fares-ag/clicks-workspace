import React, { useState } from "react";
import {
  useGetCountriesQuery,
  useUpdateCountryMutation,
  useCreateCountryMutation,
  useGetSuperStaffQuery,
} from "../../store/countryApi";
import { useCreateSuperPersonMutation } from "../../store/superInsightsApi";
import { countryName } from "../../utils/market";
import { LaunchChecklist } from "./SuperLists";
import { Link } from "react-router-dom";
import { PriceLimits } from "./SuperSettings";

/**
 * Each country's settings, for head office: open or pause it, what it offers,
 * the names it trades under, and who runs it.
 */
const FLAGS = [
  ["publicSos", "SOS"],
  ["publicSignup", "New sign-ups"],
  ["customerMembership", "Packages"],
  ["jobCardPay", "Card payment for jobs"],
  ["membershipCard", "Card payment for packages"],
  ["membershipAutoRenew", "Packages renew by themselves"],
  ["savedCards", "Saved cards"],
];
const CARD_FLAGS = ["jobCardPay", "membershipCard", "membershipAutoRenew", "savedCards"];

// Who runs a country, as head office lists and adds them.
const PEOPLE = {
  "Country GM": { field: "country_gms", one: "Country GM", many: "Country GM", none: "None yet" },
  Admin: { field: "admins", one: "Admin", many: "Admins", none: "None yet" },
  Finance: { field: "finance_users", one: "Finance user", many: "Finance", none: "None yet" },
};

function messageOf(err, fallback) {
  return err?.data?.message || fallback;
}

function CountryCard({ country, staff }) {
  const [updateCountry, { isLoading }] = useUpdateCountryMutation();
  // Head office's own endpoint: the person is placed in this country whatever
  // country head office happens to be working in.
  const [createPerson, { isLoading: addingPerson }] = useCreateSuperPersonMutation();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [names, setNames] = useState({
    brandName: country.brandName,
    legalName: country.legalName,
    supportPhone: country.supportPhone || "",
  });
  const [moneySettings, setMoneySettings] = useState({
    usdRate: country.usdRate ?? "",
    monthlyRevenue: country.targets?.monthlyRevenue ?? "",
    monthlyJobs: country.targets?.monthlyJobs ?? "",
    assignMinutes: country.targets?.assignMinutes ?? "",
    arriveMinutes: country.targets?.arriveMinutes ?? "",
    headOfficeFeePercent: country.headOfficeFeePercent ?? "",
    taxRate: country.tax?.ratePercent ?? "",
    taxNumber: country.tax?.registrationNumber || "",
  });
  // The person being added, and as what: "Country GM", "Admin" or "Finance".
  const [gm, setGm] = useState(null);
  const [adding, setAdding] = useState("Country GM");

  async function change(body, done) {
    setError("");
    setSaved("");
    try {
      await updateCountry({ code: country.code, ...body }).unwrap();
      setSaved(done);
    } catch (err) {
      setError(messageOf(err, "That change was not saved. Try again."));
    }
  }

  function togglePause() {
    const question = country.active
      ? `Pause ${countryName(country)}? New bookings and SOS will be refused there. Jobs already under way carry on.`
      : `Open ${countryName(country)}? Customers whose pin is in its zones will be able to book.`;
    if (!window.confirm(question)) return;
    change({ active: !country.active }, country.active ? "Paused." : "Opened.");
  }

  async function addGm(e) {
    e.preventDefault();
    setError("");
    setSaved("");
    try {
      if (adding === "Finance") {
        await createPerson({
          kind: "finance",
          name: `${gm.firstName || ""} ${gm.lastName || ""}`.trim(),
          email: gm.email,
          phone: gm.phone,
          password: gm.password,
          countries: [{ code: country.code, role: "operator" }],
        }).unwrap();
      } else {
        await createPerson({
          kind: "admin",
          firstName: gm.firstName,
          lastName: gm.lastName,
          email: gm.email,
          phone: gm.phone,
          password: gm.password,
          countries: [{ code: country.code, role: adding }],
        }).unwrap();
      }
      setGm(null);
      setSaved(`${PEOPLE[adding].one} added.`);
    } catch (err) {
      setError(messageOf(err, `The ${PEOPLE[adding].one.toLowerCase()} was not added. Check the details and try again.`));
    }
  }

  const cashOnly = country.paymentAdapter !== "skipcash";

  return (
    <section className="super-card super-country-card">
      <header>
        <div>
          <h2>
            {countryName(country)}{" "}
            <Link className="super-link" to={`/country/${country.code}`}>
              Its own page
            </Link>
          </h2>
          <p className="super-dim">
            {country.code} · {country.currency} · {country.timezone} · {country.callingCode} ·{" "}
            {cashOnly ? "cash only" : "cash and card"}
          </p>
        </div>
        <div className="super-actions">
          <span className={`super-pill super-pill--${country.active ? "live" : "paused"}`}>
            {country.active ? "Open" : "Closed"}
          </span>
          <button type="button" className="super-button" onClick={togglePause} disabled={isLoading}>
            {country.active ? "Pause" : "Open"}
          </button>
        </div>
      </header>

      {error && <p className="super-error">{error}</p>}
      {saved && <p className="super-ok">{saved}</p>}

      <LaunchChecklist code={country.code} />

      <h3>What this country offers</h3>
      {country.flagsFromServer ? (
        <p className="super-note">
          These follow the server&apos;s own settings in this country, as they always have, and are changed
          there.
        </p>
      ) : (
        <div className="super-flags">
          {FLAGS.map(([key, label]) => {
            const needsCards = CARD_FLAGS.includes(key) && cashOnly;
            return (
              <label key={key} className={needsCards ? "is-off" : ""}>
                <input
                  type="checkbox"
                  checked={country.flags?.[key] === true}
                  disabled={isLoading || needsCards}
                  onChange={(e) => change({ flags: { [key]: e.target.checked } }, "Saved.")}
                />
                <span>
                  {label}
                  {needsCards && <span className="super-dim"> (needs card payment)</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}

      <h3>Names and support</h3>
      <form
        className="super-form"
        onSubmit={(e) => {
          e.preventDefault();
          change(names, "Saved.");
        }}
      >
        <label>
          Brand name
          <input
            value={names.brandName}
            onChange={(e) => setNames({ ...names, brandName: e.target.value })}
            required
          />
        </label>
        <label>
          Name on receipts
          <input
            value={names.legalName}
            onChange={(e) => setNames({ ...names, legalName: e.target.value })}
            required
          />
        </label>
        <label>
          Support number
          <input
            value={names.supportPhone}
            placeholder="With the country code"
            onChange={(e) => setNames({ ...names, supportPhone: e.target.value })}
          />
        </label>
        <button type="submit" className="super-button" disabled={isLoading}>
          Save
        </button>
      </form>
      <p className="super-note">
        A new name on receipts applies to jobs made from now on. Receipts already issued keep the name they
        were issued under.
      </p>

      <h3>Dollars, targets, service times, fee and tax</h3>
      <form
        className="super-form"
        onSubmit={(e) => {
          e.preventDefault();
          change(
            {
              usdRate: moneySettings.usdRate === "" ? null : Number(moneySettings.usdRate),
              headOfficeFeePercent: moneySettings.headOfficeFeePercent === "" ? null : Number(moneySettings.headOfficeFeePercent),
              tax: {
                name: country.tax?.name || "VAT",
                ratePercent: moneySettings.taxRate === "" ? null : Number(moneySettings.taxRate),
                registrationNumber: moneySettings.taxNumber,
              },
              targets: {
                monthlyRevenue: moneySettings.monthlyRevenue === "" ? null : Number(moneySettings.monthlyRevenue),
                monthlyJobs: moneySettings.monthlyJobs === "" ? null : Number(moneySettings.monthlyJobs),
                assignMinutes: moneySettings.assignMinutes === "" ? null : Number(moneySettings.assignMinutes),
                arriveMinutes: moneySettings.arriveMinutes === "" ? null : Number(moneySettings.arriveMinutes),
              },
            },
            "Saved."
          );
        }}
      >
        <label>
          {country.currency} to one US dollar
          <input
            type="number"
            min="0"
            step="any"
            value={moneySettings.usdRate}
            placeholder={country.usdRateSource === "peg" ? `${country.usdRateInForce} (pegged)` : "Not set"}
            onChange={(e) => setMoneySettings({ ...moneySettings, usdRate: e.target.value })}
          />
        </label>
        <label>
          Revenue target a month, {country.currency}
          <input
            type="number"
            min="0"
            step="any"
            value={moneySettings.monthlyRevenue}
            placeholder="No target"
            onChange={(e) => setMoneySettings({ ...moneySettings, monthlyRevenue: e.target.value })}
          />
        </label>
        <label>
          Jobs target a month
          <input
            type="number"
            min="0"
            step="1"
            value={moneySettings.monthlyJobs}
            placeholder="No target"
            onChange={(e) => setMoneySettings({ ...moneySettings, monthlyJobs: e.target.value })}
          />
        </label>
        <label>
          Assign a technician within, minutes
          <input
            type="number"
            min="0"
            step="1"
            value={moneySettings.assignMinutes}
            placeholder="No target"
            onChange={(e) => setMoneySettings({ ...moneySettings, assignMinutes: e.target.value })}
          />
        </label>
        <label>
          Arrive within, minutes
          <input
            type="number"
            min="0"
            step="1"
            value={moneySettings.arriveMinutes}
            placeholder="No target"
            onChange={(e) => setMoneySettings({ ...moneySettings, arriveMinutes: e.target.value })}
          />
        </label>
        <label>
          Head-office fee, percent of revenue
          <input
            type="number"
            min="0"
            max="100"
            step="any"
            value={moneySettings.headOfficeFeePercent}
            placeholder="No fee"
            onChange={(e) => setMoneySettings({ ...moneySettings, headOfficeFeePercent: e.target.value })}
          />
        </label>
        <label>
          Tax (VAT) rate, percent
          <input
            type="number"
            min="0"
            max="50"
            step="any"
            value={moneySettings.taxRate}
            placeholder="No tax"
            onChange={(e) => setMoneySettings({ ...moneySettings, taxRate: e.target.value })}
          />
        </label>
        <label>
          Tax registration number
          <input
            value={moneySettings.taxNumber}
            maxLength={40}
            placeholder="If there is one"
            onChange={(e) => setMoneySettings({ ...moneySettings, taxNumber: e.target.value })}
          />
        </label>
        <button type="submit" className="super-button" disabled={isLoading}>
          Save
        </button>
      </form>
      <p className="super-note">
        {country.usdRateSource === "none"
          ? `No rate is set, so ${country.currency} amounts are not shown in dollars and are left out of the group totals.`
          : country.usdRateSource === "peg"
            ? `${country.currency} is pegged to the dollar at ${country.usdRateInForce}. Leave the box empty to use the peg.`
            : `Head office shows ${country.currency} amounts in dollars at ${country.usdRateInForce} to the dollar.`}{" "}
        A new rate starts this month; months already reported keep the rate they had.
        {(country.usdRateHistory || []).length > 1 &&
          ` Earlier: ${country.usdRateHistory
            .slice(1)
            .map((h) => `${h.rate} ${h.from === "0000-00" ? "before that" : `from ${h.from}`}`)
            .join(", ")}.`}
      </p>

      <PriceLimits country={country} />

      <h3>People</h3>
      <p className="super-note">
        Each country has its own team. They sign in to the country admin (or the finance portal) and see
        this country only.
      </p>
      {staff ? (
        <ul className="super-people">
          {Object.entries(PEOPLE).map(([kind, words]) => {
            const list = staff[words.field] || [];
            return (
              <li key={kind}>
                <strong>{words.many}</strong>
                <span>{list.length ? list.map((g) => g.name || g.email).join(", ") : words.none}</span>
                <button
                  type="button"
                  className="super-link"
                  onClick={() => {
                    setAdding(kind);
                    setGm({});
                    setError("");
                    setSaved("");
                  }}
                >
                  Add
                </button>
              </li>
            );
          })}
          <li>
            <strong>Others</strong>
            <span className="super-dim">
              {staff.dispatchers} dispatch and support staff · {staff.technicians} technicians
            </span>
          </li>
        </ul>
      ) : (
        <p className="super-dim">Loading…</p>
      )}
      {gm ? (
        <form className="super-form" onSubmit={addGm}>
          {[
            ["firstName", "First name", "text"],
            ["lastName", "Last name", "text"],
            ["email", "Email", "email"],
            ["phone", "Phone", "tel"],
            ["password", "Password", "password"],
          ].map(([key, label, type]) => (
            <label key={key}>
              {label}
              <input
                type={type}
                value={gm[key] || ""}
                onChange={(e) => setGm({ ...gm, [key]: e.target.value })}
                required
                minLength={key === "password" ? 10 : undefined}
              />
            </label>
          ))}
          <button type="submit" className="super-button" disabled={addingPerson}>
            Add {PEOPLE[adding].one.toLowerCase()} for {countryName(country)}
          </button>
          <button type="button" className="super-link" onClick={() => setGm(null)}>
            Cancel
          </button>
        </form>
      ) : null}
    </section>
  );
}

// One brand in every country: a new one starts as Sanad RSA.
const EMPTY_COUNTRY = {
  code: "",
  nameEn: "",
  nameAr: "",
  brandName: "Sanad RSA",
  legalName: "Sanad RSA",
  timezone: "",
  callingCode: "",
  nationalMin: "",
  nationalMax: "",
  currency: "",
  lat: "",
  lng: "",
};

// What head office would otherwise have to look up. "Digits" is how long a
// mobile number is after the calling code; the map centre is the capital.
const KNOWN_COUNTRIES = [
  { code: "EG", nameEn: "Egypt", nameAr: "مصر", timezone: "Africa/Cairo", callingCode: "+20", digits: [10, 10], currency: "EGP", lat: 30.0444, lng: 31.2357 },
  { code: "AE", nameEn: "United Arab Emirates", nameAr: "الإمارات العربية المتحدة", timezone: "Asia/Dubai", callingCode: "+971", digits: [9, 9], currency: "AED", lat: 24.4539, lng: 54.3773 },
  { code: "SA", nameEn: "Saudi Arabia", nameAr: "المملكة العربية السعودية", timezone: "Asia/Riyadh", callingCode: "+966", digits: [9, 9], currency: "SAR", lat: 24.7136, lng: 46.6753 },
  { code: "KW", nameEn: "Kuwait", nameAr: "الكويت", timezone: "Asia/Kuwait", callingCode: "+965", digits: [8, 8], currency: "KWD", lat: 29.3759, lng: 47.9774 },
  { code: "BH", nameEn: "Bahrain", nameAr: "البحرين", timezone: "Asia/Bahrain", callingCode: "+973", digits: [8, 8], currency: "BHD", lat: 26.2285, lng: 50.586 },
  { code: "OM", nameEn: "Oman", nameAr: "عُمان", timezone: "Asia/Muscat", callingCode: "+968", digits: [8, 8], currency: "OMR", lat: 23.588, lng: 58.3829 },
  { code: "JO", nameEn: "Jordan", nameAr: "الأردن", timezone: "Asia/Amman", callingCode: "+962", digits: [9, 9], currency: "JOD", lat: 31.9539, lng: 35.9106 },
];
const OTHER_COUNTRY = "other";

const formOf = (known) => ({
  ...EMPTY_COUNTRY,
  code: known.code,
  nameEn: known.nameEn,
  nameAr: known.nameAr,
  timezone: known.timezone,
  callingCode: known.callingCode,
  nationalMin: String(known.digits[0]),
  nationalMax: String(known.digits[1]),
  currency: known.currency,
  lat: String(known.lat),
  lng: String(known.lng),
});

function NewCountry({ onDone, existing = [] }) {
  const [createCountry, { isLoading }] = useCreateCountryMutation();
  const choices = KNOWN_COUNTRIES.filter((k) => !existing.includes(k.code));
  const [choice, setChoice] = useState("");
  const [form, setForm] = useState(EMPTY_COUNTRY);
  const [details, setDetails] = useState(false);
  const [error, setError] = useState("");
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const manual = choice === OTHER_COUNTRY;

  function choose(value) {
    setChoice(value);
    setError("");
    const known = KNOWN_COUNTRIES.find((k) => k.code === value);
    setForm(known ? formOf(known) : EMPTY_COUNTRY);
    setDetails(value === OTHER_COUNTRY);
  }

  async function submit(e) {
    e.preventDefault();
    setError("");
    try {
      await createCountry({
        code: form.code.trim().toUpperCase(),
        names: { en: form.nameEn, ar: form.nameAr },
        brandName: form.brandName,
        legalName: form.legalName,
        timezone: form.timezone,
        callingCode: form.callingCode,
        nationalLength: { min: Number(form.nationalMin), max: Number(form.nationalMax) },
        currency: form.currency.trim().toUpperCase(),
        mapCenter: { lat: Number(form.lat), lng: Number(form.lng) },
      }).unwrap();
      onDone();
    } catch (err) {
      setError(messageOf(err, "The country was not added. Check the details and try again."));
    }
  }

  return (
    <section className="super-card">
      <h2>Add a country</h2>
      <p className="super-note">
        Choose the country and press Add. It is added closed and cash only: draw and publish its zone, then open it.
      </p>
      {error && <p className="super-error">{error}</p>}
      <form className="super-form" onSubmit={submit}>
        <label>
          Country
          <select value={choice} onChange={(e) => choose(e.target.value)} required>
            <option value="" disabled>
              Choose a country
            </option>
            {choices.map((k) => (
              <option key={k.code} value={k.code}>
                {k.nameEn}
              </option>
            ))}
            <option value={OTHER_COUNTRY}>Another country</option>
          </select>
        </label>
        {choice && !manual && (
          <p className="super-form-summary">
            {form.nameEn} ({form.nameAr}) · {form.currency} · numbers start {form.callingCode} and have{" "}
            {form.nationalMin === form.nationalMax ? form.nationalMin : `${form.nationalMin} to ${form.nationalMax}`} digits ·
            clock {form.timezone} · named Sanad RSA.{" "}
            <button type="button" className="super-link" onClick={() => setDetails((v) => !v)}>
              {details ? "Hide the details" : "Change the details"}
            </button>
          </p>
        )}
        {details && (
          <>
            <label>
              Country code (two letters)
              <input value={form.code} onChange={set("code")} placeholder="EG" maxLength={2} required readOnly={!manual} />
            </label>
            <label>
              Country name
              <input value={form.nameEn} onChange={set("nameEn")} placeholder="Egypt" required />
            </label>
            <label>
              Country name in Arabic
              <input value={form.nameAr} onChange={set("nameAr")} placeholder="مصر" dir="rtl" required />
            </label>
            <label>
              Brand name
              <input value={form.brandName} onChange={set("brandName")} required />
            </label>
            <label>
              Name on receipts
              <input value={form.legalName} onChange={set("legalName")} required />
            </label>
            <label>
              Time zone
              <input value={form.timezone} onChange={set("timezone")} placeholder="Africa/Cairo" required />
            </label>
            <label>
              Calling code
              <input value={form.callingCode} onChange={set("callingCode")} placeholder="+20" required />
            </label>
            <label>
              How many digits in a mobile number, at least
              <input type="number" value={form.nationalMin} onChange={set("nationalMin")} min={4} max={15} placeholder="10" required />
            </label>
            <label>
              and at most
              <input type="number" value={form.nationalMax} onChange={set("nationalMax")} min={4} max={15} placeholder="10" required />
            </label>
            <label>
              Currency (three letters)
              <input value={form.currency} onChange={set("currency")} placeholder="EGP" maxLength={3} required />
            </label>
            <label>
              Map centre, latitude
              <input type="number" step="any" value={form.lat} onChange={set("lat")} placeholder="30.0444" required />
            </label>
            <label>
              longitude
              <input type="number" step="any" value={form.lng} onChange={set("lng")} placeholder="31.2357" required />
            </label>
            <p className="super-form-summary">
              The number of digits is a count, not a phone number: an Egyptian mobile has 10 digits after +20.
            </p>
          </>
        )}
        <button type="submit" className="super-button" disabled={isLoading || !choice}>
          {choice && !manual ? `Add ${form.nameEn}` : "Add country"}
        </button>
      </form>
    </section>
  );
}

function SuperCountries() {
  const { data: countries = [], isLoading, isError } = useGetCountriesQuery();
  const { data: staff = [] } = useGetSuperStaffQuery();
  const [adding, setAdding] = useState(false);
  const staffOf = (code) => staff.find((s) => s.code === code);

  return (
    <div className="super-page">
      <div className="super-title">
        <div>
          <h1>Countries</h1>
          <p className="super-dim">Open or pause a country, choose what it offers, and name who runs it.</p>
        </div>
        <button type="button" className="super-button" onClick={() => setAdding((v) => !v)}>
          {adding ? "Close" : "Add a country"}
        </button>
      </div>
      {adding && <NewCountry onDone={() => setAdding(false)} existing={countries.map((c) => c.code)} />}
      {isLoading && <p className="super-dim">Loading…</p>}
      {isError && <p className="super-error">The countries could not be loaded. Try again.</p>}
      {countries.map((country) => (
        <CountryCard key={`${country.code}-${country.updatedAt}`} country={country} staff={staffOf(country.code)} />
      ))}
    </div>
  );
}

export default SuperCountries;
