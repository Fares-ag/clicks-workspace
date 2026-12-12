import React, { useEffect, useMemo, useState } from "react";
import { useGetAssignmentRosterQuery } from "../store/technicianApi";
import { useReassignJobMutation } from "../store/jobApi";
import { JOB_REASSIGN_REASONS } from "../utils/jobReassign";
import { matchesJobTypeExpertise } from "../constants/jobTypes";
import CustomSelect from "./CustomSelect";
import "./ReassignJobModal.css";

/** Steps where the technician is on the road or with the customer: moving the
 *  job takes it from someone working it, so the dispatcher confirms (12 Dec 2026). */
const ON_THE_WAY = ["en_route", "arrived"];

function minutesSince(value) {
  if (!value) return null;
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.floor(ms / 60000);
}

function forHowLong(value) {
  const minutes = minutesSince(value);
  if (minutes == null) return "";
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

/** Where the current technician is with the job, in words. */
function currentStep(job, name) {
  switch (job?.job_status) {
    case "assigned":
      return { tone: "info", text: `${name} has not accepted it yet.` };
    case "accepted": {
      const ago = forHowLong(job.accepted_at);
      return { tone: "info", text: `${name} accepted it${ago ? ` ${ago} ago` : ""}.` };
    }
    case "en_route": {
      const long = forHowLong(job.en_route_at);
      return {
        tone: "warn",
        text: `${name} is already on the way to this customer${long ? ` (for ${long})` : ""}.`,
      };
    }
    case "arrived": {
      const long = forHowLong(job.arrived_at);
      return {
        tone: "warn",
        text: `${name} is already at the customer${long ? ` (for ${long})` : ""}.`,
      };
    }
    default:
      return null;
  }
}

function ReassignJobModal({ open, onClose, job, onSuccess }) {
  const [technicianId, setTechnicianId] = useState("");
  const [reason, setReason] = useState("");
  const [reasonNote, setReasonNote] = useState("");
  const [search, setSearch] = useState("");
  const [takeConfirmed, setTakeConfirmed] = useState(false);
  const [problem, setProblem] = useState(null);
  const [reassignJob, { isLoading }] = useReassignJobMutation();
  const { data: techniciansData } = useGetAssignmentRosterQuery(undefined, {
    skip: !open,
  });

  // Every opening starts empty: a choice left from an earlier, cancelled
  // opening must not carry over to this job.
  useEffect(() => {
    if (!open) return;
    setTechnicianId("");
    setReason("");
    setReasonNote("");
    setSearch("");
    setTakeConfirmed(false);
    setProblem(null);
  }, [open, job?._id]);

  const currentId = String(
    job?.assignedTechnician?._id || job?.assignedTechnician || ""
  );

  const technicians = useMemo(() => {
    const list = techniciansData?.technicians || [];
    return list.filter((tech) => {
      if (String(tech._id) === currentId) return false;
      const fullName = `${tech.firstName} ${tech.lastName}`.toLowerCase();
      if (!fullName.includes(search.toLowerCase())) return false;
      if (tech.applicationStatus !== "Approved") return false;
      const matchesExpertise = job?.jobType
        ? matchesJobTypeExpertise(job.jobType, tech.expertise || [])
        : true;
      return matchesExpertise;
    });
  }, [techniciansData, currentId, search, job?.jobType]);

  const technicianOptions = technicians.map((tech) => ({
    value: tech._id,
    label: `${tech.firstName} ${tech.lastName} (${tech.currentStatus || "—"})`,
  }));

  if (!open) return null;

  const currentName = job?.assignedTechnician
    ? `${job.assignedTechnician.firstName || ""} ${job.assignedTechnician.lastName || ""}`.trim() ||
      "the current technician"
    : job?.legacyTechnicianName || "the current technician";
  const chosen = technicians.find((tech) => String(tech._id) === String(technicianId));
  const chosenName = chosen ? `${chosen.firstName} ${chosen.lastName}`.trim() : "";
  const step = currentStep(job, currentName);
  const onTheWay = ON_THE_WAY.includes(job?.job_status);
  const canSubmit = Boolean(technicianId && reason && (!onTheWay || takeConfirmed));

  const jobTitle = [job?.jobType, job?.subSource].filter(Boolean).join(" · ") || "Job";
  const jobFacts = [
    job?.job_reference ? `Job ID ${job.job_reference}` : null,
    job?.clientName || null,
    job?.location ? String(job.location).slice(0, 60) : null,
  ].filter(Boolean);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSubmit) return;
    setProblem(null);
    try {
      await reassignJob({
        id: job._id,
        technician_id: technicianId,
        reason,
        reason_note: reasonNote.trim(),
        // The server refuses if the job is no longer with this technician.
        expected_technician_id: currentId || undefined,
        ...(onTheWay ? { confirm_on_the_way: true } : {}),
      }).unwrap();
      onSuccess?.();
      onClose();
    } catch (err) {
      setProblem({
        code: err?.data?.code || "",
        message: err?.data?.message || "The job could not be moved. Please try again.",
      });
    }
  };

  return (
    <div className="reassign-modal-overlay" onClick={onClose}>
      <div
        className="reassign-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="reassign-modal-title"
      >
        <h2 id="reassign-modal-title" className="reassign-modal-title">
          Move this job to another technician
        </h2>

        {/* Which job this is, before anything else: a move once landed on the
            wrong job because the window did not say. */}
        <div className="reassign-job-card" data-testid="reassign-job-card">
          <div className="reassign-job-card-title">{jobTitle}</div>
          {jobFacts.length ? (
            <div className="reassign-job-card-facts">{jobFacts.join(" · ")}</div>
          ) : null}
          <div className="reassign-job-card-tech">
            Now with <strong>{currentName}</strong>
          </div>
        </div>

        {step ? (
          <div className={`reassign-step reassign-step--${step.tone}`} role={onTheWay ? "alert" : undefined}>
            {step.text}
            {onTheWay ? " Moving the job takes it away from them." : null}
          </div>
        ) : null}

        <form onSubmit={handleSubmit}>
          <label className="reassign-modal-label">New technician</label>
          <input
            type="text"
            className="reassign-modal-search"
            placeholder="Search by name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <CustomSelect
            value={technicianId}
            onChange={setTechnicianId}
            options={technicianOptions}
            placeholder="Select technician"
            searchable
          />

          <label className="reassign-modal-label">Reason</label>
          <CustomSelect
            value={reason}
            onChange={setReason}
            options={JOB_REASSIGN_REASONS}
            placeholder="Select reason"
          />

          <label className="reassign-modal-label">Notes (optional)</label>
          <textarea
            className="reassign-modal-textarea"
            rows={3}
            maxLength={500}
            value={reasonNote}
            onChange={(e) => setReasonNote(e.target.value)}
            placeholder="Short note for dispatch history"
          />

          {onTheWay ? (
            <label className="reassign-confirm">
              <input
                type="checkbox"
                checked={takeConfirmed}
                onChange={(e) => setTakeConfirmed(e.target.checked)}
              />
              <span>
                Yes, take this job from <strong>{currentName}</strong>
              </span>
            </label>
          ) : null}

          {problem ? (
            <div className="reassign-problem" role="alert">
              {problem.message}
            </div>
          ) : null}

          <p className="reassign-modal-subtitle reassign-modal-after">
            The job goes back to Assigned and both technicians are told.
          </p>

          <div className="reassign-modal-actions">
            <button type="button" className="reassign-modal-cancel" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="reassign-modal-submit"
              disabled={isLoading || !canSubmit}
            >
              {isLoading
                ? "Moving…"
                : chosenName
                  ? `Move to ${chosenName}`
                  : "Move job"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ReassignJobModal;
