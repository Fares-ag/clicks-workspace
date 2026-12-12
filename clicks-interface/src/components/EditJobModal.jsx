import React, { useState, useEffect } from "react";
import { useGetJobByIdQuery, useUpdateJobMutation } from "../store/jobApi";
import { useGetOnlineTechniciansQuery } from "../store/technicianApi";
import { useGetSourcesQuery } from "../store/sourceApi";
import { useGetVehicleMakesQuery, useGetVehicleModelsByMakeQuery } from "../store/vehicleConfigApi";
import CustomSelect from "./CustomSelect.jsx";
import PhoneInput from "./PhoneInput.jsx";
import {
  DEFAULT_COUNTRY_CODE,
  countryCodeFromPhone,
  isValidLocalPhone,
  toE164,
  toLocalDigits,
} from "../utils/phone";
import { isSourceLockedJob, formatJobSourceLabel } from "../utils/jobOrigin.js";
import { wallClockInZone, zonedWallClockToDate } from "../utils/marketTime";
import "./EditJobModal.css";

/**
 * <input type="datetime-local"> holds a wall-clock time; here it is the
 * market's clock (Qatar time), whatever zone the PC is set to.
 */
function toLocalInputValue(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const w = wallClockInZone(d);
  const p = (n) => String(n).padStart(2, "0");
  return `${w.year}-${p(w.month + 1)}-${p(w.day)}T${p(w.hour)}:${p(w.minute)}`;
}

/** The input's wall-clock text, read as the market's clock, to an instant. */
function fromLocalInputValue(text) {
  const m = String(text || "").match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  return zonedWallClockToDate({
    year: Number(m[1]),
    month: Number(m[2]) - 1,
    day: Number(m[3]),
    hour: Number(m[4]),
    minute: Number(m[5]),
  });
}

/** A job's make or model as the form shows it: "Unknown" (an SOS sent
 * without a car) shows as empty, the same as on Add Job. */
function vehicleText(value) {
  const text = String(value ?? "").trim();
  return text && text !== "Unknown" ? text : "";
}

/** The list's options, plus the job's own value when the list lacks it (a
 * make typed in the customer app, a model since removed), so it still shows. */
function withCurrent(options, current) {
  if (!current || options.some((o) => o.value === current)) return options;
  return [{ value: current, label: current }, ...options];
}

function EditJobModal({ open, onClose, jobId, onSuccess }) {
  const [formData, setFormData] = useState({
    clientName: "",
    clientMobileNumber: "",
    countryCode: DEFAULT_COUNTRY_CODE,
    vehicleMake: "",
    vehicleModel: "",
    issue: "",
    location: "",
    dateTime: "",
    assignedTechnician: "",
    price: "",
    source: ""
  });

  const { data: jobData } = useGetJobByIdQuery(jobId, { skip: !jobId || !open });
  const [updateJob, { isLoading }] = useUpdateJobMutation();
  const { data: techniciansData } = useGetOnlineTechniciansQuery(undefined, { skip: !open });
  const { data: sourcesData } = useGetSourcesQuery(undefined, { skip: !open });
  const { data: vehicleMakesData } = useGetVehicleMakesQuery(undefined, { skip: !open });
  const vehicleMakes = vehicleMakesData?.makes || [];
  const selectedMakeObj = vehicleMakes.find(
    (m) => m.makeName === formData.vehicleMake || m._id === formData.vehicleMake
  );
  const { data: vehicleModelsData } = useGetVehicleModelsByMakeQuery(selectedMakeObj?._id, {
    skip: !open || !selectedMakeObj?._id,
  });
  const vehicleMakeOptions = withCurrent(
    vehicleMakes.map((make) => ({ value: make.makeName, label: make.makeName })),
    formData.vehicleMake
  );
  const vehicleModelOptions = withCurrent(
    [
      ...(vehicleModelsData?.models || []).map((model) => ({
        value: model.modelName,
        label: model.modelName,
      })),
      { value: "Other", label: "Other" },
    ],
    formData.vehicleModel
  );
  
  const onlineTechnicians = techniciansData?.technicians || [];
  const sources = sourcesData?.sources || [];
  const job = jobData?.job;
  const sourceLocked = isSourceLockedJob(job);

  useEffect(() => {
    if (jobData?.job) {
      const job = jobData.job;
      setFormData({
        clientName: job.clientName || "",
        clientMobileNumber: toLocalDigits(
          job.clientMobileNumber || "",
          countryCodeFromPhone(job.clientMobileNumber)
        ),
        countryCode: countryCodeFromPhone(job.clientMobileNumber),
        vehicleMake: vehicleText(job.vehicleMake),
        vehicleModel: vehicleText(job.vehicleModel),
        issue: job.issue || "",
        location: job.location || "",
        dateTime: toLocalInputValue(job.dateTime),
        assignedTechnician: job.assignedTechnician?._id || job.assignedTechnician || "",
        // 0 is a real price (a free job); only a missing price is empty.
        price: job.price ?? "",
        source: job.source?._id || job.source || ""
      });
    }
  }, [jobData]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isValidLocalPhone(formData.clientMobileNumber, formData.countryCode)) {
      alert("Enter a valid local phone number (without the country code)");
      return;
    }
    // A new make clears the model; a car needs both.
    if (
      formData.vehicleMake &&
      !formData.vehicleModel &&
      formData.vehicleMake !== vehicleText(job?.vehicleMake)
    ) {
      alert("Pick the vehicle model for the new make");
      return;
    }
    try {
      const { countryCode, source, ...rest } = formData;
      const payload = {
        id: jobId,
        ...rest,
        clientMobileNumber: toE164(formData.clientMobileNumber, countryCode),
      };
      // The input holds the market's wall-clock time; send an absolute instant.
      if (formData.dateTime) {
        const parsed = fromLocalInputValue(formData.dateTime);
        if (parsed && !Number.isNaN(parsed.getTime())) {
          payload.dateTime = parsed.toISOString();
        }
      }
      if (!sourceLocked) {
        payload.source = source;
      }
      // Send only what changed: a field sent back as it was still counted as
      // an edit (a 0 price became empty, the signature was voided).
      if (job) {
        const original = {
          clientName: job.clientName || "",
          clientMobileNumber: job.clientMobileNumber || "",
          vehicleMake: vehicleText(job.vehicleMake),
          vehicleModel: vehicleText(job.vehicleModel),
          issue: job.issue || "",
          location: job.location || "",
          dateTime: job.dateTime ? new Date(job.dateTime).toISOString() : "",
          assignedTechnician: String(job.assignedTechnician?._id || job.assignedTechnician || ""),
          price: job.price ?? "",
          source: String(job.source?._id || job.source || ""),
        };
        for (const key of Object.keys(original)) {
          if (key in payload && String(payload[key] ?? "").trim() === String(original[key] ?? "").trim()) {
            delete payload[key];
          }
        }
        if (Object.keys(payload).length === 1) {
          handleCancel();
          return;
        }
      }
      await updateJob(payload).unwrap();
      handleCancel();
      onSuccess?.();
    } catch (error) {
      console.error("Error updating job:", error);
      // The server says why (a paid job's price is locked, a location it
      // cannot find…); show that instead of a generic line.
      alert(error?.data?.message || error?.data?.error || "Failed to update job. Please try again.");
    }
  };

  const handleCancel = () => {
    setFormData({
      clientName: "",
      clientMobileNumber: "",
      countryCode: DEFAULT_COUNTRY_CODE,
      vehicleMake: "",
      vehicleModel: "",
      issue: "",
      location: "",
      dateTime: "",
      assignedTechnician: "",
      price: "",
      source: ""
    });
    onClose();
  };

  if (!open) return null;

  return (
    <div className="edit-job-modal-backdrop">
      <div className="edit-job-modal">
        <button className="edit-job-modal-close" onClick={handleCancel} aria-label="Close">
          <span className="edit-job-modal-close-x">&#10005;</span>
        </button>
        <form onSubmit={handleSubmit} autoComplete="off">
          <div className="edit-job-modal-header">
            <div className="edit-job-modal-title">Edit Job</div>
            <div className="edit-job-modal-subtitle">Update job details</div>
          </div>
          <div className="edit-job-modal-section">
            <div className="edit-job-modal-section-title">Client Details</div>
            <div className="edit-job-modal-fields">
              <div className="edit-job-modal-row">
                <div className="edit-job-modal-field">
                  <label>Client Name*</label>
                  <input
                    type="text"
                    name="clientName"
                    value={formData.clientName}
                    onChange={handleInputChange}
                    required
                  />
                </div>
                <div className="edit-job-modal-field">
                  <label>Client Mobile Number*</label>
                  <PhoneInput
                    name="clientMobileNumber"
                    value={formData.clientMobileNumber}
                    onChange={(digits) =>
                      setFormData((prev) => ({
                        ...prev,
                        clientMobileNumber: digits,
                      }))
                    }
                    countryCode={formData.countryCode}
                    onCountryCodeChange={(code) =>
                      setFormData((prev) => ({
                        ...prev,
                        countryCode: code,
                        clientMobileNumber: toLocalDigits(
                          prev.clientMobileNumber,
                          code
                        ),
                      }))
                    }
                    required
                  />
                </div>
              </div>
              <div className="edit-job-modal-row">
                <div className="edit-job-modal-field">
                  <label>Vehicle Make</label>
                  <CustomSelect
                    value={formData.vehicleMake}
                    onChange={(value) =>
                      setFormData((prev) => ({
                        ...prev,
                        vehicleMake: value,
                        // A model belongs to its make.
                        vehicleModel: value === prev.vehicleMake ? prev.vehicleModel : "",
                      }))
                    }
                    options={vehicleMakeOptions}
                    placeholder="Select vehicle make"
                    searchable
                  />
                </div>
                <div className="edit-job-modal-field">
                  <label>Vehicle Model</label>
                  <CustomSelect
                    value={formData.vehicleModel}
                    onChange={(value) => setFormData((prev) => ({ ...prev, vehicleModel: value }))}
                    options={vehicleModelOptions}
                    placeholder={formData.vehicleMake ? "Select vehicle model" : "Select Make First"}
                    disabled={!formData.vehicleMake}
                    searchable
                  />
                </div>
              </div>
              <div className="edit-job-modal-row">
                <div className="edit-job-modal-field" style={{ width: 612 }}>
                  <label>Issue*</label>
                  <textarea
                    name="issue"
                    value={formData.issue}
                    onChange={handleInputChange}
                    className="edit-job-modal-textarea"
                    placeholder="Describe the issue..."
                    required
                  />
                </div>
              </div>
              <div className="edit-job-modal-row">
                <div className="edit-job-modal-field">
                  <label>Location*</label>
                  <input
                    type="text"
                    name="location"
                    value={formData.location}
                    onChange={handleInputChange}
                    placeholder="Job location"
                    required
                  />
                </div>
                <div className="edit-job-modal-field">
                  <label>Date & Time*</label>
                  <input
                    type="datetime-local"
                    name="dateTime"
                    value={formData.dateTime}
                    onChange={handleInputChange}
                    required
                  />
                </div>
              </div>
              <div className="edit-job-modal-row">
                <div className="edit-job-modal-field">
                  <label>Assigned Technician</label>
                  <CustomSelect
                    value={formData.assignedTechnician}
                    onChange={(value) => setFormData(prev => ({ ...prev, assignedTechnician: value }))}
                    options={onlineTechnicians.map(tech => ({
                      value: tech._id,
                      label: `${tech.firstName} ${tech.lastName}`
                    }))}
                    placeholder="Select Technician"
                  />
                </div>
              </div>
              <div className="edit-job-modal-row">
                <div className="edit-job-modal-field">
                  <label>Source*</label>
                  {sourceLocked ? (
                    <input
                      type="text"
                      value={formatJobSourceLabel(job)}
                      readOnly
                      disabled
                      title="Source is locked for Technician App and Business Portal jobs"
                    />
                  ) : (
                    <CustomSelect
                      value={formData.source}
                      onChange={(value) => setFormData(prev => ({ ...prev, source: value }))}
                      options={sources.filter(source => source.mainSourceName).map(source => ({
                        value: source._id,
                        label: source.mainSourceName
                      }))}
                      placeholder="Select Source"
                    />
                  )}
                </div>
                <div className="edit-job-modal-field">
                  <label>Price*</label>
                  <input
                    type="number"
                    name="price"
                    value={formData.price}
                    onChange={handleInputChange}
                    placeholder="0"
                    required
                  />
                </div>
              </div>
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
            <button className="edit-job-modal-submit" type="submit">
              Update Job
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default EditJobModal;
