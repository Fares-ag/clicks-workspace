import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import PhoneInput from "../../components/PhoneInput.jsx";
import { DEFAULT_COUNTRY_CODE, MIN_LOCAL_LENGTH, toLocalDigits } from "../../utils/phone";
import {
  useCreateOnboardingCustomerMutation,
  useGetOnboardingCatalogQuery,
  useLookupOnboardingPhoneQuery,
} from "../../store/onboardingApi";
import {
  CarFields,
  EMPTY_CAR,
  carIsStarted,
  carPayload,
  carProblem,
  errorText,
  formatDate,
  formatMoney,
} from "./onboardingShared.jsx";
import "../JobManagement/AddNewJob.css";
import "./Onboarding.css";

function splitName(full) {
  const parts = String(full || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first: "", last: "" };
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

/** What the business already knows about the number being typed. */
function LookupPanel({ lookup, loading, onUseName, onUseCar }) {
  if (loading) return <div className="onb-lookup onb-lookup--quiet">Checking this number…</div>;
  if (!lookup?.valid) return null;

  if (lookup.account) {
    const { account } = lookup;
    return (
      <div className="onb-lookup onb-lookup--stop" role="alert">
        <strong>This number already has an account ({account.name || "no name"}).</strong>
        <span>
          {account.deleted
            ? "The account was deleted. The customer can bring it back by signing up in the app again."
            : account.claimed
              ? "The customer is already using the app with this number."
              : "It was created here and is waiting for the customer to sign up."}{" "}
          {account.onboarding_id && (
            <Link to={`/onboarding/${account.onboarding_id}`}>Open this customer</Link>
          )}
        </span>
      </div>
    );
  }
  if (!lookup.allowed) {
    return (
      <div className="onb-lookup onb-lookup--stop" role="alert">
        <strong>This country is not open for sign-up.</strong>
        <span>A full admin can allow it under App Settings.</span>
      </div>
    );
  }

  const history = lookup.history;
  if (!history?.count) {
    return (
      <div className="onb-lookup onb-lookup--quiet">
        No past jobs under this number. You can still create the account.
      </div>
    );
  }
  return (
    <div className="onb-lookup">
      <strong>
        We know this number: {history.count} job{history.count === 1 ? "" : "s"}, last on{" "}
        {formatDate(history.last_job_at)}
        {history.total_spent > 0 ? `, ${formatMoney(history.total_spent)} spent` : ""}.
      </strong>
      {history.names.length > 0 && (
        <div className="onb-lookup-row">
          <span className="onb-lookup-label">Name on past jobs</span>
          {history.names.map((name) => (
            <button key={name} type="button" className="onb-chip" onClick={() => onUseName(name)}>
              {name} · use
            </button>
          ))}
        </div>
      )}
      {history.vehicles.length > 0 && (
        <div className="onb-lookup-row">
          <span className="onb-lookup-label">Cars on past jobs</span>
          {history.vehicles.map((v) => {
            const text = [v.make, v.model, v.year, v.plate && `plate ${v.plate}`]
              .filter(Boolean)
              .join(" ");
            return (
              <button key={text} type="button" className="onb-chip" onClick={() => onUseCar(v)}>
                {text} · add
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AddOnboardingCustomer() {
  const navigate = useNavigate();
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY_CODE);
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    phone: "",
    email: "",
    note: "",
    follow_up_at: "",
  });
  const [cars, setCars] = useState([]);
  const [problem, setProblem] = useState("");
  const [lookupPhone, setLookupPhone] = useState("");

  const { data: catalog } = useGetOnboardingCatalogQuery();
  const makes = useMemo(() => catalog?.makes || [], [catalog]);
  const [createCustomer, { isLoading: saving }] = useCreateOnboardingCustomerMutation();

  const fullPhone = form.phone ? `${countryCode}${form.phone}` : "";
  const phoneComplete = form.phone.length >= MIN_LOCAL_LENGTH;

  // Look the number up shortly after the last digit is typed.
  useEffect(() => {
    if (!phoneComplete) {
      setLookupPhone("");
      return undefined;
    }
    const timer = setTimeout(() => setLookupPhone(fullPhone), 400);
    return () => clearTimeout(timer);
  }, [fullPhone, phoneComplete]);

  const { data: lookup, isFetching: lookingUp } = useLookupOnboardingPhoneQuery(lookupPhone, {
    skip: !lookupPhone,
  });
  const shownLookup = lookupPhone && lookupPhone === fullPhone ? lookup : null;
  const blocked = Boolean(shownLookup?.valid && (shownLookup.account || !shownLookup.allowed));

  const setField = (field) => (event) => setForm((prev) => ({ ...prev, [field]: event.target.value }));

  const applyName = (name) => {
    const { first, last } = splitName(name);
    setForm((prev) => ({ ...prev, first_name: first, last_name: last }));
  };

  const applyCar = (known) => {
    const make = makes.find(
      (m) => m.name.trim().toLowerCase() === String(known.make || "").trim().toLowerCase()
    );
    setCars((prev) => [
      ...prev.filter(carIsStarted),
      {
        ...EMPTY_CAR,
        vehicle_make: make ? make.id : "",
        modelHint: make ? known.model || "" : "",
        year: known.year ? String(known.year) : "",
        plate_number: known.plate || "",
      },
    ]);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setProblem("");
    if (!form.first_name.trim() || !form.last_name.trim()) {
      setProblem("Enter the customer's first and last name.");
      return;
    }
    if (!phoneComplete) {
      setProblem("Enter the customer's mobile number.");
      return;
    }
    const started = cars.filter(carIsStarted);
    for (let i = 0; i < started.length; i += 1) {
      const issue = carProblem(started[i], i + 1);
      if (issue) {
        setProblem(`${issue}.`);
        return;
      }
    }
    try {
      const created = await createCustomer({
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        phone_number: fullPhone,
        email: form.email.trim(),
        note: form.note.trim(),
        follow_up_at: form.follow_up_at ? new Date(form.follow_up_at).toISOString() : undefined,
        vehicles: started.map(carPayload),
      }).unwrap();
      navigate(`/onboarding/${created.onboarding.id}`, { replace: true });
    } catch (error) {
      setProblem(errorText(error, "The account could not be created. Try again."));
    }
  };

  return (
    <div className="add-new-job-container">
      <div className="add-new-job-header">
        <button type="button" className="add-new-job-back" onClick={() => navigate("/onboarding")}>
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <h1 className="add-new-job-title">Add customer</h1>
      </div>

      <form onSubmit={handleSubmit} className="add-new-job-form" noValidate>
        <div className="add-new-job-card">
          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Customer</h2>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Mobile number*</label>
                <PhoneInput
                  value={form.phone}
                  onChange={(value) => setForm((prev) => ({ ...prev, phone: value }))}
                  countryCode={countryCode}
                  onCountryCodeChange={(code) => {
                    setCountryCode(code);
                    setForm((prev) => ({ ...prev, phone: toLocalDigits(prev.phone, code) }));
                  }}
                  required
                />
              </div>
              <div className="add-new-job-field">
                <label>First name*</label>
                <input type="text" value={form.first_name} onChange={setField("first_name")} />
              </div>
              <div className="add-new-job-field">
                <label>Last name*</label>
                <input type="text" value={form.last_name} onChange={setField("last_name")} />
              </div>
            </div>
            <LookupPanel
              lookup={shownLookup}
              loading={Boolean(lookupPhone) && lookingUp && !shownLookup}
              onUseName={applyName}
              onUseCar={applyCar}
            />
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Email (optional)</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={setField("email")}
                  placeholder="The customer can add it later in the app"
                />
              </div>
            </div>
          </div>

          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Cars (optional)</h2>
            {cars.length === 0 && (
              <p className="onb-hint">
                Cars added here are already in the app when the customer signs in.
              </p>
            )}
            {cars.map((car, index) => (
              <CarFields
                // Rows have no id of their own; the position is stable enough
                // because rows are only appended or removed.
                key={index}
                car={car}
                makes={makes}
                title={`Car ${index + 1}`}
                onChange={(next) => setCars((prev) => prev.map((c, i) => (i === index ? next : c)))}
                onRemove={() => setCars((prev) => prev.filter((_, i) => i !== index))}
              />
            ))}
            <div>
              <button
                type="button"
                className="onb-secondary-btn"
                onClick={() => setCars((prev) => [...prev, { ...EMPTY_CAR }])}
              >
                + {cars.length ? "Add another car" : "Add a car"}
              </button>
            </div>
          </div>

          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Follow-up (optional)</h2>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Call back on</label>
                <input type="datetime-local" value={form.follow_up_at} onChange={setField("follow_up_at")} />
              </div>
              <div className="add-new-job-field" style={{ gridColumn: "span 2" }}>
                <label>Note</label>
                <textarea
                  value={form.note}
                  onChange={setField("note")}
                  maxLength={2000}
                  placeholder="Anything the next person should know"
                />
              </div>
            </div>
          </div>
        </div>

        <p className="onb-hint onb-hint--foot">
          No password is set here. The customer taps Sign up in the app, receives a code on this
          number and chooses their own password.
        </p>
        {problem && (
          <div className="onb-alert onb-alert--error" role="alert">
            {problem}
          </div>
        )}

        <div className="add-new-job-actions">
          <button type="button" className="add-new-job-cancel" onClick={() => navigate("/onboarding")}>
            Cancel
          </button>
          <button type="submit" className="add-new-job-submit" disabled={saving || blocked}>
            {saving ? "Creating…" : "Create account"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default AddOnboardingCustomer;
