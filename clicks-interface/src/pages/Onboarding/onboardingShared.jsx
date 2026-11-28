import React, { useEffect } from "react";
import CustomSelect from "../../components/CustomSelect.jsx";
import { useGetOnboardingModelsQuery } from "../../store/onboardingApi";
import { curCode } from "../../utils/market";

/** Shared pieces of the Customer Onboarding pages. */

export const STATUS_META = {
  account_created: { label: "Account created", tone: "neutral" },
  invited: { label: "Invited", tone: "info" },
  signed_in: { label: "Signed in", tone: "good" },
  unreachable: { label: "Unreachable", tone: "warn" },
  not_interested: { label: "Not interested", tone: "muted" },
};

/** Statuses a person may choose. "Signed in" is set by the app, never by hand. */
export const MANUAL_STATUSES = ["account_created", "invited", "unreachable", "not_interested"];

export function StatusBadge({ status }) {
  const meta = STATUS_META[status] || { label: status || "—", tone: "neutral" };
  return <span className={`onb-badge onb-badge--${meta.tone}`}>{meta.label}</span>;
}

/** Where the customer's free inspection stands. */
export const INSPECTION_META = {
  none: { label: "Not offered", tone: "muted" },
  proposed: { label: "Waiting for customer", tone: "info" },
  time_requested: { label: "Asked for another time", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "good" },
  completed: { label: "Done", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "muted" },
};

export function InspectionBadge({ status }) {
  const meta = INSPECTION_META[status] || INSPECTION_META.none;
  return <span className={`onb-badge onb-badge--${meta.tone}`}>{meta.label}</span>;
}

/** "Tue 24 Nov 2026, 10:00 AM": a booking time, always with its weekday. */
export function formatWhen(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const day = date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return `${day}, ${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

export function formatDate(value, withTime = false) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  if (!withTime) return day;
  return `${day}, ${date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

export function formatMoney(value) {
  return `${curCode()} ${(Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

/** True when a follow-up date is today or already past. */
export function isDue(value) {
  if (!value) return false;
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  return new Date(value).getTime() <= end.getTime();
}

/** A Date as the value of an <input type="datetime-local">. */
export function toLocalInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

export function errorText(error, fallback) {
  return error?.data?.message || error?.data?.error || fallback;
}

export const EMPTY_CAR = {
  vehicle_make: "",
  vehicle_model: "",
  year: "",
  vehicle_color: "",
  plate_number: "",
  modelHint: "",
};

/** A car row counts as filled once anything was typed into it. */
export function carIsStarted(car) {
  return Boolean(
    car.vehicle_make || car.vehicle_model || car.year || car.vehicle_color || car.plate_number
  );
}

export function carPayload(car) {
  return {
    vehicle_make: car.vehicle_make,
    vehicle_model: car.vehicle_model,
    year: Number(car.year),
    vehicle_color: car.vehicle_color.trim(),
    plate_number: car.plate_number.trim(),
  };
}

/**
 * One car: make, model (from the chosen make), year, colour and plate.
 * `car.modelHint` is a model name known from a past job; once the make's
 * models have loaded, the matching one is chosen automatically.
 */
export function CarFields({ car, makes, onChange, onRemove, title }) {
  const { data, isFetching } = useGetOnboardingModelsQuery(car.vehicle_make, {
    skip: !car.vehicle_make,
  });
  const models = car.vehicle_make ? data?.models || [] : [];

  useEffect(() => {
    if (!car.modelHint || car.vehicle_model || !models.length) return;
    const wanted = car.modelHint.trim().toLowerCase();
    const match = models.find((m) => m.name.trim().toLowerCase() === wanted);
    onChange({ ...car, vehicle_model: match ? match.id : "", modelHint: "" });
    // Runs when the models for the chosen make arrive.
  }, [models.length, car.modelHint]);

  const set = (field) => (event) => onChange({ ...car, [field]: event.target.value });

  return (
    <div className="onb-car">
      <div className="onb-car-head">
        <span className="onb-car-title">{title}</span>
        {onRemove && (
          <button type="button" className="onb-link onb-link--danger" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      <div className="onb-car-grid">
        <div className="add-new-job-field">
          <label>Make*</label>
          <CustomSelect
            value={car.vehicle_make}
            onChange={(value) => onChange({ ...car, vehicle_make: value, vehicle_model: "" })}
            options={makes.map((m) => ({ value: m.id, label: m.name }))}
            placeholder="Select make"
            searchable
          />
        </div>
        <div className="add-new-job-field">
          <label>Model*</label>
          <CustomSelect
            value={car.vehicle_model}
            onChange={(value) => onChange({ ...car, vehicle_model: value })}
            options={models.map((m) => ({ value: m.id, label: m.name }))}
            placeholder={isFetching ? "Loading…" : "Select model"}
            searchable
            disabled={!car.vehicle_make}
          />
        </div>
        <div className="add-new-job-field">
          <label>Year*</label>
          <input
            type="number"
            inputMode="numeric"
            min="1950"
            max={new Date().getFullYear() + 1}
            value={car.year}
            onChange={set("year")}
            placeholder="2021"
          />
        </div>
        <div className="add-new-job-field">
          <label>Colour (optional)</label>
          <input type="text" value={car.vehicle_color} onChange={set("vehicle_color")} placeholder="White" />
        </div>
        <div className="add-new-job-field">
          <label>Plate*</label>
          <input type="text" value={car.plate_number} onChange={set("plate_number")} placeholder="123456" />
        </div>
      </div>
    </div>
  );
}

/** What is missing from a started car, in words; "" when it is complete. */
export function carProblem(car, position) {
  if (!car.vehicle_make || !car.vehicle_model) return `Car ${position}: choose the make and the model`;
  if (!car.year) return `Car ${position}: enter the year`;
  if (!car.plate_number.trim()) return `Car ${position}: enter the plate number`;
  return "";
}
