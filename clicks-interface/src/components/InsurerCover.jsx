import React, { useEffect, useRef, useState } from "react";
import { useGetCoverCheckQuery, useGetJobDestinationsQuery, useMoveJobDestinationMutation } from "../store/insurersApi";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import "./InsurerCover.css";

/**
 * Insurer cover on the office screens.
 *
 * - useInsurerCover + InsurerCoverPanel: the check the job forms make as a
 *   licence plate is typed, and what they show under the vehicle fields.
 * - InsurerTag: the small "<insurer> · <case number>" mark on a job or lead.
 * - InsurerCaseBanner: the line at the top of a lead an insurer opened.
 */

const MIN_PLATE_CHARACTERS = 2;

/** Why a visit is not covered, in words (the server's list, services/insurerCover.js). */
const NOT_COVERED_REASONS = {
  cancelled: "this car was taken off cover",
  not_started: "cover has not started yet",
  expired: "cover has ended",
  insurer_inactive: "the insurer's account is not active",
  contract_not_started: "the insurer's contract has not started yet",
  contract_ended: "the insurer's contract has ended",
  service_not_covered: "this service is not part of the cover",
  limit_used: "every covered visit has been used",
  tow_limit_used: "every covered tow has been used",
  set_aside: "dispatch made this a paid visit",
};

/** Letters and digits of what was typed: "12 345" has five. */
function plateCharacters(plate) {
  return String(plate || "").replace(/[^\p{L}\p{N}]/gu, "").length;
}

/** A reason as the end of a sentence: "This car was…" becomes "this car was…". */
function lowerFirst(text) {
  const value = String(text || "").trim().replace(/\.$/, "");
  return value ? value.charAt(0).toLowerCase() + value.slice(1) : "";
}

/** A cover date as "14 Jan 2027". Cover dates are whole days, kept in UTC. */
export function coverDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Checks a typed plate against every insurer's covered cars.
 *
 * Waits until typing has stopped for a moment, needs at least two characters,
 * and asks again when the job type changes. `payload` holds the fields to add
 * to the job being made: nothing at all unless the car is covered, in which
 * case it carries the dispatcher's choice not to use the cover, or the
 * insurer's claim number.
 */
export function useInsurerCover({ plate, jobType, initialClaimNumber = "", vin = "", phone = "", location = "" }) {
  const typed = String(plate || "").trim();
  const debouncedPlate = useDebouncedValue(typed, 400);
  const askFor = plateCharacters(debouncedPlate) >= MIN_PLATE_CHARACTERS ? debouncedPlate : "";

  // A dealership's new car may have no plate yet: it is also looked for by
  // its VIN, by the owner's phone when neither a plate nor a VIN is typed, or
  // as the car picked from a list (services/dealerCover.js officeLookup).
  const typedVin = String(vin || "").replace(/[^A-Za-z0-9]/g, "");
  const typedPhone = String(phone || "").replace(/\D/g, "");
  const debouncedVin = useDebouncedValue(typedVin, 400);
  const debouncedPhone = useDebouncedValue(typedPhone, 400);
  const [picked, setPicked] = useState("");
  const askVin = debouncedVin.length >= 6 ? debouncedVin : "";
  const askPhone = !askFor && !askVin && debouncedPhone.length >= 7 ? debouncedPhone : "";
  const wantPlate = plateCharacters(typed) >= MIN_PLATE_CHARACTERS ? typed : "";
  const wantVin = typedVin.length >= 6 ? typedVin : "";
  const wantPhone = !wantPlate && !wantVin && typedPhone.length >= 7 ? typedPhone : "";
  const askedKey = [askFor, askVin, askPhone, picked].join("|");
  const wantedKey = [wantPlate, wantVin, wantPhone, picked].join("|");
  const asking = Boolean(askFor || askVin || askPhone || picked);
  useEffect(() => {
    setPicked("");
  }, [askFor, askVin, askPhone]);

  const askedType = jobType || "";
  // Once a covered car is found, the place is sent too: a tow's garage or service centre is sorted by distance.
  const [wantsPlace, setWantsPlace] = useState(false);
  const debouncedLocation = useDebouncedValue(String(location || "").trim(), 800);
  const { currentData, isError } = useGetCoverCheckQuery(
    {
      plate: askFor,
      jobType: askedType,
      vin: askVin,
      phone: askPhone,
      vehicle_id: picked,
      // A tow needs the place: the nearest garage or service centre.
      location: wantsPlace ? debouncedLocation : "",
    },
    { skip: !asking, refetchOnMountOrArgChange: true }
  );

  // The last answer, and the plate and job type it was for. It stays on
  // screen while a newer check is on its way (the job type was changed), so
  // the dispatcher's choice is not lost in between. It is dropped as soon as
  // the plate differs, or when the newer check fails.
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    if (currentData) setAnswer({ plate: askFor, key: askedKey, jobType: askedType, result: currentData });
  }, [currentData, askFor, askedKey, askedType]);

  const settled = asking && askedKey === wantedKey;
  const answerFits =
    settled &&
    Boolean(answer) &&
    answer.key === wantedKey &&
    !(isError && answer.jobType !== askedType);
  const cover = answerFits && answer.result.found ? answer.result : null;
  // Several dealership cars fit the VIN's end or the phone: the dispatcher picks one.
  const matches = answerFits && !cover && answer.result.ambiguous ? answer.result.matches || [] : [];
  const isDealerCar = cover?.insurer?.kind === "dealer";
  const foundCover = Boolean(cover);
  useEffect(() => {
    setWantsPlace(foundCover);
  }, [foundCover]);

  const [useCover, setUseCover] = useState(true);
  const [claimNumber, setClaimNumber] = useState(initialClaimNumber);
  // A dealership car's tow: "" is the suggested (nearest) service centre.
  const [towTo, setTowTo] = useState("");

  // Another plate starts with the cover in use again; changing only the job
  // type keeps the dispatcher's choice.
  useEffect(() => {
    setUseCover(true);
    setTowTo("");
  }, [askFor, askVin, askPhone, picked]);

  // A lead's own claim number arrives after the first draw.
  const seededClaim = useRef(initialClaimNumber);
  useEffect(() => {
    if (!initialClaimNumber || seededClaim.current === initialClaimNumber) return;
    seededClaim.current = initialClaimNumber;
    setClaimNumber((current) => current || initialClaimNumber);
  }, [initialClaimNumber]);

  const covered = Boolean(cover?.covered);
  const payload = {};
  if (covered && !useCover) payload.insurer_cover = "none";
  if (covered && useCover && claimNumber.trim()) {
    payload.insurer = { claimNumber: claimNumber.trim() };
  }
  // A dealership's car may have been found by VIN, phone or a pick: the job
  // is made for exactly that car, and a tow goes to the chosen centre.
  if (isDealerCar && !(covered && !useCover)) {
    payload.insurer = { ...(payload.insurer || {}), covered_vehicle_id: cover.vehicle.id };
  }
  // The dispatcher's own choice of garage or service centre for a tow (else the rules decide).
  if (covered && useCover && towTo && cover.tow_applies) {
    payload.insurer = { ...(payload.insurer || {}), tow_destination_branch_id: towTo };
  }

  return {
    cover,
    failed: settled && isError && !cover,
    useCover,
    setUseCover,
    claimNumber,
    setClaimNumber,
    payload,
    matches,
    pick: setPicked,
    towTo,
    setTowTo,
  };
}

function CheckIcon() {
  return (
    <svg
      className="ins-cover-check"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

/** What the plate's cover says, under the vehicle fields of a job form. */
export function InsurerCoverPanel({ state }) {
  const { cover, failed, useCover, setUseCover, claimNumber, setClaimNumber } = state;

  if (!cover && state.matches?.length) {
    return (
      <div className="ins-cover">
        <div className="ins-cover-banner ins-cover-banner--amber" role="status">
          <div className="ins-cover-text" style={{ width: "100%" }}>
            <div className="ins-cover-title">Several dealership cars match. Pick the caller's car:</div>
            <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
              {state.matches.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="ins-cover-pick"
                  style={{ textAlign: "left", padding: "8px 10px", borderRadius: 8, border: "1px solid #d0d5dd", background: "#fff", cursor: "pointer" }}
                  onClick={() => state.pick(m.id)}
                >
                  <strong>{m.car || "Car"}</strong>
                  {" · "}
                  {m.plate || "no plate yet"}
                  {m.vin_tail ? ` · VIN …${m.vin_tail}` : ""}
                  {m.holderName ? ` · ${m.holderName}` : ""}
                  {m.insurerName ? ` · ${m.insurerName}` : ""}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!cover) {
    if (!failed) return null;
    return (
      <p className="ins-cover-note" role="status">
        The insurers' lists could not be checked just now. If this car is covered, the cover is
        still applied when the job is made.
      </p>
    );
  }

  const name = cover.insurer?.name || "the insurer";
  const vehicle = cover.vehicle || {};
  const usage = cover.usage || {};
  const hasLimit = usage.visitLimit != null;

  const dealer = cover.insurer?.kind === "dealer";
  const who = dealer ? "dealership" : "insurer";
  const facts = [];
  if (dealer) {
    // A dealership's car may have no plate yet: say which car it is.
    const car = [vehicle.vehicleMake, vehicle.vehicleModel].filter(Boolean).join(" ");
    if (car) facts.push(car);
    facts.push(vehicle.plate ? `plate ${vehicle.plate}` : "no plate yet");
    if (vehicle.vinNumber) facts.push(`VIN …${String(vehicle.vinNumber).slice(-6)}`);
    if (vehicle.holderName) facts.push(vehicle.holderName);
    if (cover.plan?.name) facts.push(`plan ${cover.plan.name}`);
    if (vehicle.policyNumber) facts.push(`Invoice ${vehicle.policyNumber}`);
  } else if (vehicle.policyNumber) facts.push(`Policy ${vehicle.policyNumber}`);
  facts.push(
    hasLimit ? `${usage.visitsLeft ?? 0} of ${usage.visitLimit} visits left` : "no limit on visits"
  );
  if (vehicle.coverEnd) facts.push(`cover until ${coverDate(vehicle.coverEnd)}`);

  const technicianNote =
    cover.note || `${name} covers this visit. Charge the customer only for parts.`;
  const changes = [
    `The job appears on ${name}'s portal, with live tracking.`,
    "The inspection fee is not charged.",
    `The technician is told: “${technicianNote}”`,
    hasLimit
      ? `One of the car's ${usage.visitLimit} visits is counted, and the visit goes on the ${who}'s monthly statement.`
      : `The visit is counted for this car, and goes on the ${who}'s monthly statement.`,
  ];
  const choices = cover.tow_applies ? cover.tow_choices || [] : [];
  const suggested = cover.tow_destination;
  const km = (c) => (c.distance_km != null ? ` · ${c.distance_km} km` : "");
  const kindOf = (c) => (c.kind_text ? ` · ${c.kind_text}` : "");
  const suggestedWhy = suggested?.rule?.name ? ` (rule: ${suggested.rule.name})` : suggested?.chosen_by === "nearest" ? " (nearest)" : "";

  return (
    <div className="ins-cover">
      {cover.open_case && (
        <div className="ins-cover-banner ins-cover-banner--warn" role="status">
          <span>
            <strong>This car already has an open case</strong>
            {cover.open_case.caseNumber ? `, ${cover.open_case.caseNumber}` : ""}.
          </span>
        </div>
      )}

      {cover.covered ? (
        <>
          <div className="ins-cover-banner ins-cover-banner--ok" role="status">
            <div className="ins-cover-text">
              <div className="ins-cover-title">
                <CheckIcon />
                Covered by {name}
              </div>
              <div className="ins-cover-detail">{facts.join(" · ")}</div>
            </div>
            <label className="ins-switch">
              <span className="ins-switch-label">Use the cover</span>
              <input
                type="checkbox"
                role="switch"
                checked={useCover}
                onChange={(e) => setUseCover(e.target.checked)}
              />
              <span className="ins-switch-track" aria-hidden="true" />
            </label>
          </div>

          {useCover ? (
            <div className="ins-cover-body">
              <div className="add-new-job-field ins-cover-claim">
                <label htmlFor="ins-cover-claim-number">
                  {dealer ? "Dealership's job card number" : "Insurer's claim number"}
                </label>
                <input
                  id="ins-cover-claim-number"
                  type="text"
                  value={claimNumber}
                  onChange={(e) => setClaimNumber(e.target.value)}
                  maxLength={80}
                  placeholder="Optional"
                />
              </div>
              {choices.length > 0 && (
                <div className="add-new-job-field ins-cover-claim">
                  <label htmlFor="ins-cover-tow-to">{dealer ? "Tow to the dealership's service centre" : `Tow to ${name}'s garage`}</label>
                  <select
                    id="ins-cover-tow-to"
                    value={state.towTo}
                    onChange={(e) => state.setTowTo(e.target.value)}
                  >
                    <option value="">
                      {suggested
                        ? `${dealer ? "Nearest" : "Suggested"}: ${suggested.name}${km(suggested)}${suggestedWhy}`
                        : dealer
                          ? "The nearest to the car's place (set when the job is made)"
                          : "Decided when the job is made (the insurer's rules, else the nearest approved garage)"}
                    </option>
                    {choices.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {kindOf(c)}
                        {km(c)}
                        {c.address ? ` · ${c.address}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="ins-cover-changes">
                <div className="ins-cover-changes-title">What the cover changes</div>
                <ul>
                  {changes.map((line) => (
                    <li key={line}>
                      <CheckIcon />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="ins-cover-note">
              The cover is not used. The job is made as an ordinary paid job.
            </p>
          )}
        </>
      ) : (
        <div className="ins-cover-banner ins-cover-banner--amber" role="status">
          <span>
            On {name}'s list, but this visit is not covered:{" "}
            {lowerFirst(cover.reason_text) || "the cover does not apply today"}.{" "}
            {cover.active
              ? `The customer pays for it. The job still shows on ${name}'s portal, marked not covered.`
              : "The job will be made as an ordinary paid job."}
          </span>
        </div>
      )}
    </div>
  );
}

/** "<insurer> · <case number>" on a job or a lead; nothing when it is not a case. */
export function InsurerTag({ insurer }) {
  if (!insurer || !insurer.insurer_id) return null;
  const label = [insurer.insurerName || "Insurer", insurer.caseNumber].filter(Boolean).join(" · ");
  return (
    <span className="ins-tags">
      <span className="ins-tag" title="An insurer's case">
        {label}
      </span>
      {insurer.covered === false && (
        <span className="ins-tag ins-tag--off" title="The insurer does not pay for this visit">
          not covered
        </span>
      )}
    </span>
  );
}

/** On a job's page: the case's policy and claim numbers, and why a visit is not covered. */
export function InsurerCaseLine({ insurer }) {
  if (!insurer || !insurer.insurer_id) return null;
  const facts = [
    insurer.policyNumber ? `Policy ${insurer.policyNumber}` : null,
    insurer.claimNumber ? `Claim ${insurer.claimNumber}` : null,
    insurer.covered === false
      ? `Not covered: ${NOT_COVERED_REASONS[insurer.reason] || "the customer pays for this visit"}`
      : null,
  ].filter(Boolean);
  if (facts.length === 0) return null;
  return (
    <div className="ins-case-line">
      <span className="ins-case-line-name">{insurer.insurerName || "Insurer"}</span>
      <span>{facts.join(" · ")}</span>
    </div>
  );
}

const CHOSEN_BY = {
  rule: "picked by the insurer's tow rule",
  nearest: "the nearest",
  office: "chosen by dispatch",
  insurer: "chosen by the insurer",
  driver: "chosen by the driver",
};
const MOVED_BY = { office: "dispatch", insurer: "the insurer", driver: "the driver" };

/**
 * On a job's page: where a towed car is going (the insurer's garage or the
 * dealership's service centre), who chose it, every move, and a button to
 * send it somewhere else with a reason, until the garage has received it.
 */
export function TowDestinationPanel({ job }) {
  const tow = job?.insurer?.towDestination;
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const places = useGetJobDestinationsQuery(job?._id, { skip: !open || !job?._id });
  const [move, { isLoading: moving }] = useMoveJobDestinationMutation();
  if (!tow || !tow.branch_id) return null;
  const closed = tow.received_at || ["cancelled", "completed"].includes(job.job_status);
  const chosen = tow.rule?.name ? `picked by the rule “${tow.rule.name}”` : CHOSEN_BY[tow.chosen_by] || "";
  const others = (places.data?.places || []).filter((p) => p.id !== String(tow.branch_id));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await move({ jobId: job._id, branch_id: to, reason: reason.trim() }).unwrap();
      setOpen(false);
      setTo("");
      setReason("");
    } catch (err) {
      setError(err?.data?.message || "The car could not be moved.");
    }
  };

  return (
    <div className="ins-case-line" style={{ marginTop: 10, alignItems: "flex-start" }}>
      <span className="ins-case-line-name">Towed to</span>
      <span style={{ flex: 1, minWidth: 200 }}>
        <strong>{tow.name}</strong>
        {tow.kind ? ` (${{ agency: "brand workshop", approved: "approved garage", salvage: "salvage yard" }[tow.kind] || tow.kind})` : ""}
        {tow.address ? ` · ${tow.address}` : ""}
        {chosen ? ` · ${chosen}` : ""}
        {tow.received_at ? " · received" : ""}
        {(tow.changes || []).length > 0 && (
          <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13 }}>
            {tow.changes.map((ch, i) => (
              <li key={i}>
                {ch.from_name ? `From ${ch.from_name} to ${ch.to_name}` : `To ${ch.to_name}`} by {MOVED_BY[ch.by] || ch.by}
                {ch.reason ? `: ${ch.reason}` : ""}
              </li>
            ))}
          </ul>
        )}
      </span>
      {!closed && !open && (
        <button type="button" className="biz-btn-secondary" onClick={() => setOpen(true)}>
          Send it somewhere else
        </button>
      )}
      {open && (
        <form onSubmit={submit} style={{ display: "flex", flexWrap: "wrap", gap: 8, width: "100%", alignItems: "center" }}>
          <select value={to} onChange={(e) => setTo(e.target.value)} required style={{ minWidth: 240 }} aria-label="New place">
            <option value="">{places.isLoading ? "Loading…" : others.length ? "Choose where the car goes" : "No other place is in use"}</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.kind_text ? ` · ${p.kind_text}` : ""}
                {p.distance_km != null ? ` · ${p.distance_km} km` : ""}
              </option>
            ))}
          </select>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (required)" maxLength={300} required style={{ flex: 1, minWidth: 200 }} />
          <button type="submit" className="biz-btn-primary" disabled={moving || !to || reason.trim().length < 3}>
            {moving ? "Moving…" : "Move the car"}
          </button>
          <button type="button" className="biz-btn-secondary" onClick={() => setOpen(false)}>
            Cancel
          </button>
          {error && <span className="biz-error" style={{ width: "100%" }}>{error}</span>}
        </form>
      )}
    </div>
  );
}

/**
 * Minutes from the insurer's request (or the job's creation) to the
 * technician's arrival, as the insurer's reports measure it
 * (services/insurerCases.js). null when the technician has not arrived.
 */
export function insurerArrivalMinutes(job) {
  const from = new Date(job?.insurer?.requested_at || job?.createdAt || NaN).getTime();
  const to = new Date(job?.arrived_at || NaN).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return null;
  return Math.round((to - from) / 60000);
}

/**
 * On a job's page, for an insurer's case that arrived after the contract's
 * promise: the reason it ran late, which the insurer reads on its monthly
 * report. Shown to full admins and dispatchers only (the server checks too).
 */
export function InsurerLateReason({ job, canEdit, onSave }) {
  const insurer = job?.insurer;
  const saved = insurer?.late_reason || "";
  const [text, setText] = useState(saved);
  const [state, setState] = useState({ busy: false, message: "", error: false });
  useEffect(() => {
    setText(saved);
  }, [saved]);

  if (!canEdit || !insurer?.insurer_id) return null;
  const promise = Number(insurer.promise_minutes) || 60;
  const minutes = insurerArrivalMinutes(job);
  if (minutes == null || minutes <= promise) return null;

  const changed = text.replace(/\s+/g, " ").trim() !== saved;
  const save = async (e) => {
    e.preventDefault();
    setState({ busy: true, message: "", error: false });
    try {
      await onSave(text);
      setState({ busy: false, message: "Saved.", error: false });
    } catch (err) {
      setState({
        busy: false,
        message: err?.data?.message || "The reason could not be saved. Try again.",
        error: true,
      });
    }
  };

  return (
    <form className="ins-late" onSubmit={save}>
      <label htmlFor="ins-late-reason" className="ins-late-label">
        Reason it ran late (shown to the insurer)
      </label>
      <p className="ins-late-hint">
        Arrived in {minutes} min; the contract promises {promise} min. Write it for the insurer to
        read: no names, phone numbers or prices.
      </p>
      <div className="ins-late-row">
        <input
          id="ins-late-reason"
          type="text"
          value={text}
          maxLength={200}
          placeholder="For example: heavy traffic on the Corniche after an accident"
          onChange={(e) => {
            setText(e.target.value);
            setState({ busy: false, message: "", error: false });
          }}
        />
        <button type="submit" className="ins-late-save" disabled={state.busy || !changed}>
          {state.busy ? "Saving…" : "Save"}
        </button>
      </div>
      {state.message && (
        <p className={state.error ? "ins-late-msg ins-late-msg--error" : "ins-late-msg"} role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}

/** "<dealership> · car move" on a lead a dealership booked: a car to take somewhere, not a breakdown. */
export function CarMoveTag({ move }) {
  if (!move) return null;
  return (
    <span className="ins-tags">
      <span className="ins-tag" title="A car to move for a dealership, not a breakdown">
        {[move.insurerName || "Dealership", "car move", move.caseNumber].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}

/** On a lead and on the convert form: what a car move is, and who pays. */
export function CarMoveBanner({ move }) {
  if (!move) return null;
  return (
    <div className="ins-case-banner" role="status">
      <div className="ins-case-banner-title">
        {move.kind === "return" ? "Take a repaired car back to its owner" : "Take a hire car to the owner"}, for{" "}
        {move.insurerName || "a dealership"}
      </div>
      <div className="ins-case-banner-detail">
        Not a breakdown. {move.insurerName || "The dealership"} pays on its monthly statement, so keep the price at 0. The
        owner is not charged and no covered visit is used.
      </div>
    </div>
  );
}

/** On the convert form: the insurer's case this lead is, with its numbers. */
export function InsurerCaseBanner({ insurer }) {
  if (!insurer || !insurer.insurer_id) return null;
  const numbers = [
    insurer.claimNumber ? `Claim number ${insurer.claimNumber}` : "No claim number yet",
    insurer.policyNumber ? `Policy number ${insurer.policyNumber}` : null,
  ].filter(Boolean);
  return (
    <div className="ins-case-banner" role="status">
      <div className="ins-case-banner-title">
        Case {insurer.caseNumber || "—"} from {insurer.insurerName || "an insurer"}
      </div>
      <div className="ins-case-banner-detail">{numbers.join(" · ")}</div>
    </div>
  );
}
