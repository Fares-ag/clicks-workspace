import React, { useEffect, useRef, useState } from "react";
import { useGetCoverCheckQuery } from "../store/insurersApi";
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
export function useInsurerCover({ plate, jobType, initialClaimNumber = "" }) {
  const typed = String(plate || "").trim();
  const debouncedPlate = useDebouncedValue(typed, 400);
  const askFor = plateCharacters(debouncedPlate) >= MIN_PLATE_CHARACTERS ? debouncedPlate : "";

  const askedType = jobType || "";
  const { currentData, isError } = useGetCoverCheckQuery(
    { plate: askFor, jobType: askedType },
    { skip: !askFor, refetchOnMountOrArgChange: true }
  );

  // The last answer, and the plate and job type it was for. It stays on
  // screen while a newer check is on its way (the job type was changed), so
  // the dispatcher's choice is not lost in between. It is dropped as soon as
  // the plate differs, or when the newer check fails.
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    if (currentData) setAnswer({ plate: askFor, jobType: askedType, result: currentData });
  }, [currentData, askFor, askedType]);

  const settled = Boolean(askFor) && askFor === typed;
  const answerFits =
    settled &&
    Boolean(answer) &&
    answer.plate === typed &&
    !(isError && answer.jobType !== askedType);
  const cover = answerFits && answer.result.found ? answer.result : null;

  const [useCover, setUseCover] = useState(true);
  const [claimNumber, setClaimNumber] = useState(initialClaimNumber);

  // Another plate starts with the cover in use again; changing only the job
  // type keeps the dispatcher's choice.
  useEffect(() => {
    setUseCover(true);
  }, [askFor]);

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

  return {
    cover,
    failed: settled && isError && !cover,
    useCover,
    setUseCover,
    claimNumber,
    setClaimNumber,
    payload,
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

  const facts = [];
  if (vehicle.policyNumber) facts.push(`Policy ${vehicle.policyNumber}`);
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
      ? `One of the car's ${usage.visitLimit} visits is counted, and the visit goes on the insurer's monthly statement.`
      : "The visit is counted for this car, and goes on the insurer's monthly statement.",
  ];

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
                <label htmlFor="ins-cover-claim-number">Insurer's claim number</label>
                <input
                  id="ins-cover-claim-number"
                  type="text"
                  value={claimNumber}
                  onChange={(e) => setClaimNumber(e.target.value)}
                  maxLength={80}
                  placeholder="Optional"
                />
              </div>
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
