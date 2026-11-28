import React, { useEffect, useState } from "react";
import CustomSelect from "../../components/CustomSelect.jsx";
import {
  useOfferOnboardingInspectionMutation,
  useWithdrawOnboardingInspectionMutation,
} from "../../store/onboardingApi";
import { InspectionBadge, formatDate, formatWhen, toLocalInput } from "./onboardingShared.jsx";

/**
 * The customer's free inspection (one per customer). The specialist offers a
 * time here; the customer confirms it, or asks for another time, in the app.
 * A confirmed inspection is a booking and belongs to dispatch from then on.
 */

const CUSTOMER_CHOOSES = "";

function carLabel(vehicle) {
  if (!vehicle) return "";
  return [vehicle.make, vehicle.model, vehicle.year].filter(Boolean).join(" ");
}

/** How the last offer ended: withdrawn by staff, or its booking was cancelled. */
function cancelledLine(inspection) {
  const on = inspection.cancelled_at ? ` on ${formatDate(inspection.cancelled_at, true)}` : "";
  if (inspection.events?.[0]?.kind === "booking_cancelled") {
    return `The booking was cancelled${on}.`;
  }
  const reason = inspection.cancel_reason;
  return reason && reason !== "Withdrawn by staff"
    ? `The offer was withdrawn${on}: ${reason}.`
    : `The offer was withdrawn${on}.`;
}

function progressLine(booking) {
  if (!booking) return "";
  if (booking.stage === "job_created") {
    return booking.job_reference
      ? `Dispatch has created the job (${booking.job_reference}).`
      : "Dispatch has created the job.";
  }
  if (booking.stage === "done") return "The visit is done.";
  return "It is with dispatch as a lead, waiting to be made into a job.";
}

function FreeInspectionCard({ id, inspection, vehicles, signedIn, run }) {
  const [offer, { isLoading: offering }] = useOfferOnboardingInspectionMutation();
  const [withdraw, { isLoading: withdrawing }] = useWithdrawOnboardingInspectionMutation();

  const status = inspection?.status || "none";
  const pending = status === "proposed" || status === "time_requested";
  const canOffer = !inspection || inspection.can_offer;

  const [formOpen, setFormOpen] = useState(false);
  const [when, setWhen] = useState("");
  const [car, setCar] = useState(CUSTOMER_CHOOSES);
  const [note, setNote] = useState("");
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [reason, setReason] = useState("");

  // With one car on the account, it is the car.
  const onlyCar = vehicles.length === 1 ? vehicles[0].id : CUSTOMER_CHOOSES;

  useEffect(() => {
    // A new state from the server closes whatever was half-typed.
    setFormOpen(false);
    setWithdrawOpen(false);
    setReason("");
  }, [status, inspection?.proposed_for]);

  const openForm = (prefill) => {
    setWhen(toLocalInput(prefill || (pending ? inspection.proposed_for : "")));
    setCar(inspection?.vehicle?.id || onlyCar);
    setNote(pending ? inspection.staff_note || "" : "");
    setWithdrawOpen(false);
    setFormOpen(true);
  };

  const send = async () => {
    const ok = await run(
      () =>
        offer({
          id,
          scheduled_for: when ? new Date(when).toISOString() : "",
          customer_vehicle_id: car || undefined,
          note: note.trim(),
        }).unwrap(),
      "The offer could not be sent.",
      pending ? "New time sent to the customer's app." : "Sent to the customer's app."
    );
    if (ok) setFormOpen(false);
  };

  const sendRequested = () =>
    run(
      () =>
        offer({
          id,
          use_requested: true,
          customer_vehicle_id: inspection?.vehicle?.id || undefined,
          note: inspection?.staff_note || "",
        }).unwrap(),
      "The offer could not be sent.",
      "That time is now offered. The customer confirms it in the app."
    );

  const takeBack = async () => {
    const ok = await run(
      () => withdraw({ id, reason: reason.trim() }).unwrap(),
      "The offer could not be withdrawn.",
      "Offer withdrawn."
    );
    if (ok) setWithdrawOpen(false);
  };

  const showForm = canOffer && (formOpen || !pending);
  const booking = inspection?.booking;
  const proposedCar = carLabel(inspection?.vehicle);

  return (
    <section className="onb-card onb-inspection">
      <div className="onb-card-head">
        <h2 className="onb-card-title">Free inspection</h2>
        <InspectionBadge status={status} />
      </div>

      {status === "none" && (
        <p className="onb-hint">
          Every customer brought into the app gets one free inspection. Choose a time with the customer;
          they confirm it in the app, and only then does it go to dispatch.
        </p>
      )}

      {status === "cancelled" && (
        <p className="onb-state">
          {cancelledLine(inspection)} The free inspection has not been used and can be offered again.
        </p>
      )}

      {status === "proposed" && (
        <p className={`onb-state${inspection.time_passed ? " onb-state--warn" : ""}`}>
          <strong>Offered: {formatWhen(inspection.proposed_for)}</strong>
          {proposedCar ? ` · ${proposedCar}` : ""}
          <br />
          {inspection.time_passed
            ? "This time has passed without an answer. Offer a new time."
            : "Waiting for the customer to confirm in the app."}
          {inspection.staff_note ? (
            <>
              <br />
              Your note to the customer: “{inspection.staff_note}”
            </>
          ) : null}
        </p>
      )}

      {status === "time_requested" && (
        <p className="onb-state onb-state--warn">
          <strong>The customer asked for another time: {formatWhen(inspection.requested_for)}</strong>
          {inspection.requested_note ? (
            <>
              <br />“{inspection.requested_note}”
            </>
          ) : null}
          <br />
          You had offered {formatWhen(inspection.proposed_for)}. Offer their time, or a different one;
          they confirm it in the app.
        </p>
      )}

      {status === "confirmed" && (
        <p className="onb-state onb-state--good">
          <strong>Booked for {formatWhen(booking?.scheduled_for || inspection.proposed_for)}</strong>
          {proposedCar ? ` · ${proposedCar}` : ""}
          <br />
          {booking?.by_dispatch
            ? `Dispatch made it into a job on ${formatDate(inspection.confirmed_at, true)}, without waiting for the customer to confirm in the app.`
            : `Confirmed by the customer on ${formatDate(inspection.confirmed_at, true)}.`}
          {booking?.address ? ` Place: ${booking.address}.` : ""}
          {booking?.moved_by_customer ? " The customer has since moved the time in the app." : ""}
          <br />
          {progressLine(booking)}
        </p>
      )}

      {status === "completed" && (
        <p className="onb-state">
          <strong>Done on {formatDate(inspection.completed_at)}.</strong> This customer has used their
          free inspection.
        </p>
      )}

      {pending && !formOpen && !withdrawOpen && (
        <div className="onb-actions onb-actions--start">
          {status === "time_requested" && (
            <button type="button" className="onb-primary-btn" onClick={sendRequested} disabled={offering}>
              Offer this time
            </button>
          )}
          <button
            type="button"
            className={status === "time_requested" ? "onb-secondary-btn" : "onb-primary-btn"}
            onClick={() => openForm()}
          >
            {status === "time_requested" ? "Offer a different time" : "Change the time"}
          </button>
          <button type="button" className="onb-secondary-btn" onClick={() => setWithdrawOpen(true)}>
            Withdraw offer
          </button>
        </div>
      )}

      {withdrawOpen && (
        <>
          <div className="add-new-job-field">
            <label>Reason (optional, for your team)</label>
            <input
              type="text"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Customer is travelling"
            />
          </div>
          <div className="onb-actions">
            <button type="button" className="onb-secondary-btn" onClick={() => setWithdrawOpen(false)}>
              Keep the offer
            </button>
            <button type="button" className="onb-primary-btn" onClick={takeBack} disabled={withdrawing}>
              Withdraw offer
            </button>
          </div>
        </>
      )}

      {showForm && (
        <>
          <div className="onb-inspection-grid">
            <div className="add-new-job-field">
              <label>Date and time*</label>
              <input
                type="datetime-local"
                value={when}
                min={toLocalInput(new Date())}
                onChange={(e) => setWhen(e.target.value)}
              />
            </div>
            <div className="add-new-job-field">
              <label>Car</label>
              <CustomSelect
                value={car}
                onChange={setCar}
                options={[
                  { value: CUSTOMER_CHOOSES, label: "The customer chooses in the app" },
                  ...vehicles.map((v) => ({
                    value: v.id,
                    label: [v.make, v.model, v.year, v.plate && `(${v.plate})`].filter(Boolean).join(" "),
                  })),
                ]}
                placeholder="The customer chooses in the app"
              />
            </div>
          </div>
          <div className="add-new-job-field">
            <label>Note to the customer (optional)</label>
            <input
              type="text"
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Shown in the app next to the time"
            />
          </div>
          <p className="onb-hint">
            Visits are between 6:00 AM and 10:00 PM.{" "}
            {signedIn
              ? "The customer gets a notification and confirms the time, or asks for another one, in the app."
              : "The customer has not signed in yet: the offer will be waiting on their Home screen when they do."}
          </p>
          <div className="onb-actions">
            {pending && (
              <button type="button" className="onb-secondary-btn" onClick={() => setFormOpen(false)}>
                Cancel
              </button>
            )}
            <button type="button" className="onb-primary-btn" onClick={send} disabled={offering || !when}>
              {pending ? "Send the new time" : "Send to the customer's app"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export default FreeInspectionCard;
