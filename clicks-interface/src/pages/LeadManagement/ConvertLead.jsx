import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  useGetLeadByIdQuery,
  useConvertLeadMutation,
} from "../../store/leadApi";
import { useGetAssignmentRosterQuery } from "../../store/technicianApi";
import CustomSelect from "../../components/CustomSelect.jsx";
import DateTimePicker from "../../components/DateTimePicker.jsx";
import LocationPreview from "../../components/LocationPreview.jsx";
import {
  InsurerCaseBanner,
  InsurerCoverPanel,
  useInsurerCover,
} from "../../components/InsurerCover.jsx";
import { TowPermissionFields, useTowPermission } from "../../components/TowPermission.jsx";
import { JOB_TYPE_OPTIONS, matchesJobTypeExpertise } from "../../constants/jobTypes";
import "../JobManagement/AddNewJob.css";

function ConvertLead() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, isLoading: leadLoading } = useGetLeadByIdQuery(id);
  const [convertLead, { isLoading }] = useConvertLeadMutation();
  const { data: techniciansData, refetch: refetchTechnicians } =
    useGetAssignmentRosterQuery();

  const lead = data?.lead;
  const [formData, setFormData] = useState({
    location: "",
    dateTime: "",
    jobType: "",
    assignedTechnician: "",
    price: "",
    issue: "",
    // The words beside the pin and the note the technician reads.
    location_label: "",
    customer_note: "",
  });
  const [dateTimePickerOpen, setDateTimePickerOpen] = useState(false);
  const dateTimeInputRef = useRef(null);

  // The lead's plate is checked against every insurer's covered cars.
  const tow = useTowPermission(formData.jobType);
  const insurerCover = useInsurerCover({
    plate: lead?.licensePlate,
    jobType: formData.jobType,
    initialClaimNumber: lead?.insurer?.claimNumber || "",
  });

  const allTechnicians = techniciansData?.technicians || [];

  const { availableTechnicians, noSkillMatch } = useMemo(() => {
    const ready = allTechnicians.filter(
      (tech) =>
        tech.applicationStatus === "Approved" &&
        (tech.currentStatus === "Online" || tech.currentStatus === "On Job")
    );
    if (!formData.jobType) return { availableTechnicians: ready, noSkillMatch: false };
    const skilled = ready.filter((tech) =>
      matchesJobTypeExpertise(formData.jobType, tech.expertise || [])
    );
    // A new job type (Oil Change, Car Tinting...) nobody has been given yet:
    // offer everyone available rather than nobody, and say so.
    if (!skilled.length && ready.length) {
      return { availableTechnicians: ready, noSkillMatch: true };
    }
    return { availableTechnicians: skilled, noSkillMatch: false };
  }, [allTechnicians, formData.jobType]);

  // The job type list, with the lead's own type even if the list does not
  // hold it yet.
  const jobTypeOptions = useMemo(() => {
    const options = JOB_TYPE_OPTIONS.map(({ value, label }) => ({ value, label }));
    if (formData.jobType && !options.some((o) => o.value === formData.jobType)) {
      options.unshift({ value: formData.jobType, label: formData.jobType });
    }
    return options;
  }, [formData.jobType]);

  // Filled once per lead: a refetch must not undo what the dispatcher typed.
  const hydratedFor = useRef(null);
  useEffect(() => {
    if (!lead || hydratedFor.current === lead.lead_id) return;
    hydratedFor.current = lead.lead_id;
    setFormData((prev) => ({
      ...prev,
      location: lead.location || prev.location,
      issue: lead.inquiry || prev.issue,
      dateTime: lead.preferredDateTime
        ? new Date(lead.preferredDateTime).toISOString()
        : prev.dateTime,
      // A booking's service ("Battery Change") as its job type ("Battery
      // Replacement"), worked out by the server.
      jobType: lead.suggestedJobType || lead.serviceType || prev.jobType,
      price:
        lead.proposedPrice != null && lead.proposedPrice !== ""
          ? String(lead.proposedPrice)
          : prev.price,
      location_label: lead.location_label || prev.location_label,
      customer_note: lead.customer_note || prev.customer_note,
    }));
  }, [lead]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.location || !formData.dateTime || !formData.jobType || !formData.price || !formData.issue?.trim()) {
      alert("Please complete all required job fields");
      return;
    }
    if (tow.missing) {
      alert(tow.missing);
      return;
    }

    try {
      const result = await convertLead({
        id,
        location: formData.location,
        dateTime: formData.dateTime,
        jobType: formData.jobType,
        assignedTechnician: formData.assignedTechnician || undefined,
        price: Number(formData.price),
        issue: formData.issue.trim(),
        location_label: formData.location_label.trim(),
        customer_note: formData.customer_note.trim(),
        // Insurer cover: the choice not to use it, or the claim number.
        ...insurerCover.payload,
        ...tow.payload,
      }).unwrap();
      const jobId = result?.job?._id || result?.job?.id;
      navigate(jobId ? `/jobs/${jobId}` : "/jobs", {
        state: { successMessage: "Lead converted to job" },
      });
    } catch (error) {
      // The server says why (a cancelled booking, another dispatcher, a
      // value the job cannot take); show it as it is.
      alert(error?.data?.message || error?.data?.error || "Failed to convert lead");
      const jobId = error?.data?.job_id;
      if (jobId) navigate(`/jobs/${jobId}`);
    }
  };

  if (leadLoading) {
    return <div className="add-new-job-container">Loading…</div>;
  }
  if (!lead) {
    return <div className="add-new-job-container">Lead not found</div>;
  }
  // Mirrors CONVERTIBLE_LEAD_STATUSES on the API: lost leads may be converted.
  if (!["new", "contacted", "qualified", "lost"].includes(lead.status)) {
    return (
      <div className="add-new-job-container">
        <p>This lead cannot be converted (status: {lead.status}).</p>
        <button type="button" onClick={() => navigate(`/leads/${id}`)}>
          Back to lead
        </button>
      </div>
    );
  }

  return (
    <div className="add-new-job-container">
      <div className="add-new-job-header">
        <button
          type="button"
          className="add-new-job-back"
          onClick={() => navigate(`/leads/${id}`)}
        >
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <h1 className="add-new-job-title">Convert Lead to Job</h1>
      </div>

      <InsurerCaseBanner insurer={lead.insurer} />

      <div className="add-new-job-card" style={{ marginBottom: 16 }}>
        <p><strong>{lead.clientName}</strong> — {lead.clientMobileNumber}</p>
        <p>{lead.inquiry}</p>
        {(lead.vehicleMake || lead.vehicleModel || lead.licensePlate) && (
          <p>
            {[lead.vehicleYear, lead.vehicleMake, lead.vehicleModel, lead.licensePlate]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
        <button
          type="button"
          className="add-new-job-cancel"
          style={{ marginTop: 8 }}
          onClick={() => navigate(`/leads/${id}/edit`)}
        >
          Edit lead details
        </button>
      </div>

      {lead.status === "lost" && (
        <div
          className="add-new-job-card convert-lead-lost-banner"
          role="status"
          style={{
            marginBottom: 16,
            borderLeft: "4px solid #F79009",
            background: "#FFFAEB",
          }}
        >
          <p style={{ margin: 0 }}>
            <strong>This lead was marked lost.</strong> Converting it creates a job
            and reopens the lead.
            {lead.lost_reason ? (
              <>
                {" "}
                Previous reason: <em>{lead.lost_reason}</em>
              </>
            ) : null}
          </p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="add-new-job-form">
        <div className="add-new-job-card">
          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Job Details</h2>
            <InsurerCoverPanel state={insurerCover} />
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Location*</label>
                <input
                  type="text"
                  name="location"
                  value={formData.location}
                  onChange={handleInputChange}
                  placeholder="Address, lat/lng, or Google Maps / Waze link"
                  required
                />
                <LocationPreview value={formData.location} />
              </div>
              <div className="add-new-job-field" style={{ position: "relative" }}>
                <label>Date & Time*</label>
                <input
                  ref={dateTimeInputRef}
                  type="text"
                  value={
                    formData.dateTime
                      ? new Date(formData.dateTime).toLocaleString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                          hour12: true,
                        })
                      : ""
                  }
                  placeholder="Select date and time"
                  onClick={() => setDateTimePickerOpen(!dateTimePickerOpen)}
                  readOnly
                  required
                />
                {dateTimePickerOpen && (
                  <DateTimePicker
                    value={formData.dateTime}
                    onChange={(date) => {
                      setFormData((prev) => ({
                        ...prev,
                        dateTime: date.toISOString(),
                      }));
                      setDateTimePickerOpen(false);
                    }}
                    onClose={() => setDateTimePickerOpen(false)}
                    showTimePicker={true}
                  />
                )}
              </div>
            </div>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Type of Job*</label>
                <CustomSelect
                  value={formData.jobType}
                  onChange={(value) =>
                    setFormData((prev) => ({
                      ...prev,
                      jobType: value,
                      assignedTechnician: "",
                    }))
                  }
                  options={jobTypeOptions}
                  placeholder="Select Job Type"
                  searchable
                />
              </div>
              <div className="add-new-job-field">
                <label>Assigned Technician</label>
                <CustomSelect
                  value={formData.assignedTechnician}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, assignedTechnician: value }))
                  }
                  options={availableTechnicians.map((tech) => ({
                    value: tech._id,
                    label: `${tech.firstName} ${tech.lastName}`,
                  }))}
                  placeholder={
                    formData.jobType ? "Select Technician" : "Select Job Type First"
                  }
                  disabled={!formData.jobType}
                  searchable
                />
                {noSkillMatch && (
                  <div style={{ color: "#B54708", fontSize: 12, marginTop: 4 }}>
                    No available technician has {formData.jobType} as a skill yet, so everyone
                    available is listed.
                  </div>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => refetchTechnicians()}
                  style={{ marginTop: 8, fontSize: 12, padding: "6px 12px" }}
                >
                  Refresh technicians
                </button>
              </div>
              <div className="add-new-job-field">
                <label>Price*</label>
                <input
                  type="number"
                  name="price"
                  value={formData.price}
                  onChange={handleInputChange}
                  required
                />
              </div>
            </div>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Address for the technician</label>
                <input
                  type="text"
                  name="location_label"
                  value={formData.location_label}
                  onChange={handleInputChange}
                  maxLength={500}
                  placeholder="Tower 12, The Pearl"
                />
              </div>
              <div className="add-new-job-field" style={{ flex: "2 1 0" }}>
                <label>Note for the technician</label>
                <input
                  type="text"
                  name="customer_note"
                  value={formData.customer_note}
                  onChange={handleInputChange}
                  maxLength={500}
                  placeholder="Basement B2, slot 45, gate code 1234"
                />
              </div>
            </div>
            {tow.applies && <TowPermissionFields value={tow.value} onChange={tow.setValue} />}

            <div className="add-new-job-row">
              <div className="add-new-job-field full-width">
                <label>Issue*</label>
                <textarea
                  name="issue"
                  value={formData.issue}
                  onChange={handleInputChange}
                  rows={4}
                  required
                />
              </div>
            </div>
          </div>
        </div>
        <div className="add-new-job-actions">
          <button
            type="button"
            className="add-new-job-cancel"
            onClick={() => navigate(`/leads/${id}`)}
          >
            Cancel
          </button>
          <button type="submit" className="add-new-job-submit" disabled={isLoading}>
            {isLoading ? "Converting…" : "Convert to Job"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default ConvertLead;
