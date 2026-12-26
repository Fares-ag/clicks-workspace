import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useCreateJobMutation, useGetInspectionFeeSettingQuery } from "../../store/jobApi";
import LocationPreview from "../../components/LocationPreview.jsx";
import { marketTimeZone } from "../../utils/marketTime";
import { marketCallingCode } from "../../utils/market";
import { useSosClaimKeepAlive } from "../../hooks/useSosClaimKeepAlive";
import { dispatchFeeNote } from "../../utils/inspectionFee.js";
import "../../components/InspectionFee.css";
import { useGetAssignmentRosterQuery } from "../../store/technicianApi";
import { useGetSourcesQuery } from "../../store/sourceApi";
import { useGetVehicleMakesQuery, useGetVehicleModelsByMakeQuery } from "../../store/vehicleConfigApi";
import CustomSelect from "../../components/CustomSelect.jsx";
import DateTimePicker from "../../components/DateTimePicker.jsx";
import PhoneInput from "../../components/PhoneInput.jsx";
import { InsurerCoverPanel, useInsurerCover } from "../../components/InsurerCover.jsx";
import { TowPermissionFields, useTowPermission } from "../../components/TowPermission.jsx";
import {
  DEFAULT_COUNTRY_CODE,
  isValidLocalPhone,
  localLengthHint,
  toE164,
  toLocalDigits,
} from "../../utils/phone";
import "./AddNewJob.css";
import {
  JOB_TYPE_OPTIONS,
  jobTypeLabel,
  matchesJobTypeExpertise,
} from "../../constants/jobTypes";

function vehicleFieldsFromPayload(vehicle) {
  if (!vehicle) {
    return {
      vehicleMake: "",
      vehicleModel: "",
      vehicleYear: "",
      licensePlate: "",
    };
  }
  return {
    vehicleMake: vehicle.make && vehicle.make !== "Unknown" ? vehicle.make : "",
    vehicleModel: vehicle.model && vehicle.model !== "Unknown" ? vehicle.model : "",
    vehicleYear: vehicle.year && vehicle.year !== "Unknown" ? String(vehicle.year) : "",
    licensePlate: vehicle.plate && vehicle.plate !== "Unknown" ? vehicle.plate : "",
  };
}

function AddNewJob() {
  const navigate = useNavigate();
  const location = useLocation();
  const sosData = location.state?.sosData;
  const serviceRequestData = location.state?.serviceRequestData;
  // Keeps this dispatcher's claim on the SOS while the form is open (it used
  // to lapse after 5 minutes and pass to someone else — dispatcher QA, 28 Nov)
  // and shows a notice if the claim is lost or the SOS closed.
  const sosClaim = useSosClaimKeepAlive(sosData?.sos_id);
  const sosClaimLost = Boolean(sosData?.sos_id) && ["lost", "closed"].includes(sosClaim?.state);

  const [formData, setFormData] = useState({
    customer_id: "",
    customer_vehicle_id: "",
    clientName: "",
    // The country being worked in: +20 in Egypt's office.
    countryCode: marketCallingCode(),
    clientMobileNumber: "",
    clientEmail: "",
    vehicleMake: "",
    vehicleModel: "",
    vehicleYear: "",
    licensePlate: "",
    vinNumber: "",
    issue: "",
    location: "",
    dateTime: "",
    jobType: "",
    assignedTechnician: "",
    price: "",
    source: "",
    subSource: "",
    sos_id: "",
    service_request_id: "",
    // Words the technician reads beside the pin (gate, floor, landmark).
    customer_note: "",
    location_label: "",
  });
  // The SOS pin the form was filled with: if dispatch changes the place
  // (the customer moved), the job must follow the typed place, not the old
  // pin (dispatcher QA, 28 Nov: the typed place was ignored).
  const [sosPrefillLocation, setSosPrefillLocation] = useState("");

  // SOS jobs wait for the customer's inspection fee unless dispatch says not to.
  const { data: feeSetting } = useGetInspectionFeeSettingQuery(undefined, { skip: !sosData });
  const feeNote = sosData ? dispatchFeeNote(feeSetting) : null;
  const [skipFee, setSkipFee] = useState(false);
  const [skipFeeReason, setSkipFeeReason] = useState("");

  // The plate is checked against every insurer's covered cars as it is typed.
  const tow = useTowPermission(formData.jobType);
  const insurerCover = useInsurerCover({
    plate: formData.licensePlate,
    jobType: formData.jobType,
    // A dealership's new car with no plate yet: found by its VIN or the owner's phone.
    vin: formData.vinNumber,
    phone: formData.clientMobileNumber,
    location: formData.location,
  });

  const [dateTimePickerOpen, setDateTimePickerOpen] = useState(false);
  const dateTimeInputRef = useRef(null);
  const [phoneError, setPhoneError] = useState("");

  const [createJob, { isLoading }] = useCreateJobMutation();
  const { data: techniciansData, refetch: refetchTechnicians } = useGetAssignmentRosterQuery();
  const { data: sourcesData } = useGetSourcesQuery();
  const { data: vehicleMakesData } = useGetVehicleMakesQuery();
  
  // Get models for selected make
  const selectedMakeObj = vehicleMakesData?.makes?.find(m => m.makeName === formData.vehicleMake || m._id === formData.vehicleMake);
  const { data: vehicleModelsData } = useGetVehicleModelsByMakeQuery(selectedMakeObj?._id, { skip: !selectedMakeObj?._id });
  
  const allTechnicians = techniciansData?.technicians || [];
  const sources = sourcesData?.sources || [];
  const vehicleMakes = vehicleMakesData?.makes || [];
  const vehicleModels = vehicleModelsData?.models || [];

  // Get sub-sources for selected source
  const selectedSource = sources.find(s => s._id === formData.source);
  const subSources = selectedSource?.subSources || [];

  // Build vehicle make options with search
  const vehicleMakeOptions = vehicleMakes.map(make => ({
    value: make.makeName,
    label: make.makeName
  }));

  // Build vehicle model options with "Other" option
  const vehicleModelOptions = [
    ...vehicleModels.map(model => ({
      value: model.modelName,
      label: model.modelName
    })),
    { value: "Other", label: "Other" }
  ];

  // Filter technicians by online/on_job status and expertise matching job type
  const availableTechnicians = useMemo(() => {
    const filtered = allTechnicians.filter(tech => {
      const isApproved = tech.applicationStatus === 'Approved';
      const isAvailable = tech.currentStatus === 'Online' || tech.currentStatus === 'On Job';
      
      if (!formData.jobType) {
        return isApproved && isAvailable;
      }
      
      const techExpertise = tech.expertise || [];
      const matchesExpertise = matchesJobTypeExpertise(
        formData.jobType,
        techExpertise
      );
      
      return isApproved && isAvailable && matchesExpertise;
    });
    
    return filtered;
  }, [allTechnicians, formData.jobType]);

  // Populate form with SOS data if available. Do not put `sources` (a new
  // [] each render) in the deps — that re-ran this effect and wiped `issue`.
  useEffect(() => {
    if (!sosData) return;
    const sosSource = (sourcesData?.sources || []).find(
      (s) => s.mainSourceName?.toLowerCase() === "sos"
    );
    const skipIssue = sosData.skip_vehicle
      ? "SOS — vehicle not provided by customer"
      : "";

    const sosVehicle = sosData.skip_vehicle ? null : sosData.vehicle;

    setFormData((prev) => {
      const sosChanged = prev.sos_id !== sosData.sos_id;
      if (sosChanged) setSosPrefillLocation(String(sosData.location?.coordinates || ""));
      return {
        ...prev,
        // An SOS is now: start with the current time, not an empty picker.
        dateTime: sosChanged || !prev.dateTime ? new Date().toISOString() : prev.dateTime,
        customer_id: sosData.customer_id,
        customer_vehicle_id: sosData.customer_vehicle_id || "",
        clientName: sosData.customer?.name || "",
        clientMobileNumber: toLocalDigits(
          sosData.customer?.phone || "",
          prev.countryCode || DEFAULT_COUNTRY_CODE
        ),
        ...(sosVehicle && (sosChanged || !prev.vehicleMake)
          ? vehicleFieldsFromPayload(sosVehicle)
          : {}),
        issue: sosChanged ? skipIssue : (prev.issue.trim() ? prev.issue : skipIssue),
        location: sosChanged
          ? sosData.location?.coordinates || ""
          : prev.location || sosData.location?.coordinates || "",
        jobType:
          sosChanged && sosData.service_type
            ? sosData.service_type
            : prev.jobType,
        source: prev.source || sosSource?._id || "",
        sos_id: sosData.sos_id,
      };
    });
  }, [sosData, sourcesData]);

  // Populate form from Service Request (no claim step)
  useEffect(() => {
    if (!serviceRequestData) return;
    const sourceList = sourcesData?.sources || [];
    const appSource =
      sourceList.find((s) => s.mainSourceName?.toLowerCase() === "app") ||
      sourceList.find((s) => s.mainSourceName?.toLowerCase() === "mobile") ||
      sourceList[0];
    const vehicle = serviceRequestData.vehicle || {};
    const scheduled =
      serviceRequestData.timing === "scheduled" &&
      serviceRequestData.scheduled_for
        ? new Date(serviceRequestData.scheduled_for)
        : null;
    const srId =
      serviceRequestData.service_request_id || serviceRequestData._id || "";

    setFormData((prev) => {
      const srChanged = prev.service_request_id !== srId;
      const catalogIssue = serviceRequestData.service_type || "";
      return {
        ...prev,
        customer_id: serviceRequestData.customer_id || "",
        customer_vehicle_id: serviceRequestData.customer_vehicle_id || "",
        clientName: serviceRequestData.customer?.name || "",
        clientMobileNumber: toLocalDigits(
          serviceRequestData.customer?.phone || "",
          prev.countryCode || DEFAULT_COUNTRY_CODE
        ),
        ...vehicleFieldsFromPayload(vehicle),
        issue: srChanged ? catalogIssue : (prev.issue.trim() ? prev.issue : catalogIssue),
        location: srChanged
          ? serviceRequestData.location?.coordinates || ""
          : prev.location || serviceRequestData.location?.coordinates || "",
        dateTime:
          scheduled && !Number.isNaN(scheduled.getTime())
            ? scheduled.toISOString()
            : prev.dateTime,
        source: prev.source || appSource?._id || "",
        service_request_id: srId,
        // The customer's own address and note for the technician (they
        // never reached the job before — dispatcher QA, 28 Nov).
        location_label:
          srChanged || !prev.location_label
            ? String(serviceRequestData.location_label || serviceRequestData.address || "").slice(0, 500)
            : prev.location_label,
        customer_note:
          srChanged || !prev.customer_note
            ? String(serviceRequestData.customer_note || serviceRequestData.note || "").slice(0, 500)
            : prev.customer_note,
      };
    });
  }, [serviceRequestData, sourcesData]);

  // A technician picked before a Refresh who is no longer available must not
  // be sent with the job while the field shows "Select Technician".
  useEffect(() => {
    if (!formData.assignedTechnician) return;
    if (!availableTechnicians.some((t) => t._id === formData.assignedTechnician)) {
      setFormData((prev) => ({ ...prev, assignedTechnician: "" }));
    }
  }, [availableTechnicians, formData.assignedTechnician]);

  const handlePhoneChange = (localDigits) => {
    setFormData((prev) => ({ ...prev, clientMobileNumber: localDigits }));
  };

  // Checked against the prefix as it is now: a pasted "+20…" switches the
  // prefix in the same change, and checking inside the handler read the old
  // one and flashed a wrong-length error.
  useEffect(() => {
    const cc = formData.countryCode || DEFAULT_COUNTRY_CODE;
    const digits = formData.clientMobileNumber || "";
    if (digits.length > 0 && !isValidLocalPhone(digits, cc)) {
      setPhoneError(`Enter the ${localLengthHint(cc)} local number (without ${cc})`);
    } else {
      setPhoneError("");
    }
  }, [formData.clientMobileNumber, formData.countryCode]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    // Validate issue is provided
    if (!formData.issue || !formData.issue.trim()) {
      alert("Issue description is mandatory");
      return;
    }
    
    if (!isValidLocalPhone(formData.clientMobileNumber, formData.countryCode)) {
      alert("Enter a valid local phone number (without the country code)");
      return;
    }
    if (feeNote && skipFee && !skipFeeReason.trim()) {
      alert("Say why this job is confirmed without the inspection fee.");
      return;
    }
    if (tow.missing) {
      alert(tow.missing);
      return;
    }

    try {
      const jobData = {
        customer_id: formData.customer_id,
        customer_vehicle_id: formData.customer_vehicle_id,
        clientName: formData.clientName,
        clientMobileNumber: toE164(
          formData.clientMobileNumber,
          formData.countryCode
        ),
        clientEmail: formData.clientEmail,
        vehicleMake: formData.vehicleMake,
        vehicleModel: formData.vehicleModel,
        vehicleYear: formData.vehicleYear ? Number(formData.vehicleYear) : undefined,
        licensePlate: formData.licensePlate,
        vinNumber: formData.vinNumber,
        issue: formData.issue.trim(),
        location: formData.location,
        dateTime: formData.dateTime,
        jobType: formData.jobType,
        assignedTechnician: formData.assignedTechnician,
        price: formData.price,
        source: formData.source,
        subSource: formData.subSource
      };
      
      if (formData.customer_note.trim()) jobData.customer_note = formData.customer_note.trim();
      if (formData.location_label.trim()) jobData.location_label = formData.location_label.trim();
      if (formData.sos_id) {
        jobData.sos_request_id = formData.sos_id;
        // The dispatcher changed the pre-filled pin: the customer moved.
        if (formData.location.trim() !== sosPrefillLocation.trim()) {
          jobData.use_typed_location = true;
        }
        if (feeNote && skipFee) {
          jobData.inspection_fee_waive_reason = skipFeeReason.trim();
        }
      }
      if (formData.service_request_id) {
        jobData.service_request_id = formData.service_request_id;
      }
      // Insurer cover: the dispatcher's choice not to use it, or the claim
      // number. With neither, the server applies the cover by the plate.
      Object.assign(jobData, insurerCover.payload, tow.payload);

      const created = await createJob(jobData).unwrap();
      const held = created?.job?.inspection_fee?.status === "due";
      navigate("/jobs", {
        state: {
          successMessage: held
            ? "Job created. It waits for the customer's inspection fee; the technician is called when it is paid."
            : "Job created successfully",
        },
      });
    } catch (error) {
      console.error("Error creating job:", error);
      alert(error?.data?.message || "Failed to create job. Please try again.");
    }
  };

  const handleCancel = () => {
    navigate("/jobs");
  };

  return (
    <div className="add-new-job-container">
      <div className="add-new-job-header">
        <button className="add-new-job-back" onClick={handleCancel}>
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <h1 className="add-new-job-title">Add New Job</h1>
      </div>

      <form onSubmit={handleSubmit} className="add-new-job-form">
        <div className="add-new-job-card">
          {/* Section 1: Client Details */}
          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Client Details</h2>
            
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Client Name*</label>
                <input
                  type="text"
                  name="clientName"
                  value={formData.clientName}
                  onChange={handleInputChange}
                  disabled={!!sosData}
                  required
                  placeholder="Enter client name"
                />
              </div>

              <div className="add-new-job-field">
                <label>Client Phone Number*</label>
                <PhoneInput
                  name="clientMobileNumber"
                  value={formData.clientMobileNumber}
                  onChange={handlePhoneChange}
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
                  disabled={!!sosData}
                  required
                  error={!!phoneError}
                />
                {phoneError && <span className="field-error-text">{phoneError}</span>}
              </div>

              <div className="add-new-job-field">
                <label>Client Email Address</label>
                <input
                  type="email"
                  name="clientEmail"
                  value={formData.clientEmail}
                  onChange={handleInputChange}
                  placeholder="client@example.com"
                  disabled={!!sosData}
                />
              </div>
            </div>

            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Source*</label>
                <CustomSelect
                  value={formData.source}
                  onChange={(value) => setFormData(prev => ({ ...prev, source: value, subSource: "" }))}
                  options={sources.filter(source => source.mainSourceName).map(source => ({
                    value: source._id,
                    label: source.mainSourceName
                  }))}
                  placeholder="Select Source"
                  searchable
                />
              </div>

              <div className="add-new-job-field">
                <label>Sub Source</label>
                <CustomSelect
                  value={formData.subSource}
                  onChange={(value) => setFormData(prev => ({ ...prev, subSource: value }))}
                  options={subSources.map(sub => ({
                    value: sub.name,
                    label: sub.name
                  }))}
                  placeholder={formData.source ? "Select Sub Source" : "Select Source First"}
                  disabled={!formData.source || subSources.length === 0}
                  searchable
                />
              </div>

              <div className="add-new-job-field"></div>
            </div>

            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Vehicle Make*</label>
                <CustomSelect
                  value={formData.vehicleMake}
                  onChange={(value) => setFormData(prev => ({ ...prev, vehicleMake: value, vehicleModel: "" }))}
                  options={vehicleMakeOptions}
                  placeholder="Select vehicle make"
                  searchable
                />
              </div>

              <div className="add-new-job-field">
                <label>Vehicle Model*</label>
                <CustomSelect
                  value={formData.vehicleModel}
                  onChange={(value) => setFormData(prev => ({ ...prev, vehicleModel: value }))}
                  options={vehicleModelOptions}
                  placeholder={formData.vehicleMake ? "Select vehicle model" : "Select Make First"}
                  disabled={!formData.vehicleMake}
                  searchable
                />
              </div>

              <div className="add-new-job-field">
                <label>Vehicle Year</label>
                <input
                  type="number"
                  name="vehicleYear"
                  value={formData.vehicleYear || ''}
                  onChange={handleInputChange}
                  placeholder="e.g. 2024"
                  min="1900"
                  max="2030"
                />
              </div>
            </div>

            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>License Plate</label>
                <input
                  type="text"
                  name="licensePlate"
                  value={formData.licensePlate || ''}
                  onChange={handleInputChange}
                  placeholder="Enter license plate"
                />
              </div>

              <div className="add-new-job-field">
                <label>VIN Number</label>
                <input
                  type="text"
                  name="vinNumber"
                  value={formData.vinNumber || ''}
                  onChange={handleInputChange}
                  placeholder="Enter VIN number"
                />
              </div>

              <div className="add-new-job-field"></div>
            </div>

            <InsurerCoverPanel state={insurerCover} />
          </div>

          {/* Section 2: Job Details */}
          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Job Details</h2>
            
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
                <LocationPreview
                  value={formData.location}
                  note={
                    formData.sos_id
                      ? formData.location.trim() === sosPrefillLocation.trim()
                        ? "This is the customer's SOS pin. If they moved, paste their new pin or link here."
                        : "You changed the SOS pin: the technician goes to the place below."
                      : null
                  }
                />
              </div>

              <div className="add-new-job-field" style={{ position: 'relative' }}>
                <label>Date & Time*</label>
                <input
                  ref={dateTimeInputRef}
                  type="text"
                  name="dateTime"
                  value={formData.dateTime ? new Date(formData.dateTime).toLocaleString('en-GB', {
                    timeZone: marketTimeZone(),
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true
                  }) : ''}
                  placeholder="Select date and time"
                  onClick={() => setDateTimePickerOpen(!dateTimePickerOpen)}
                  readOnly
                  required
                />
                {dateTimePickerOpen && (
                  <DateTimePicker
                    value={formData.dateTime}
                    onChange={(date) => {
                      setFormData(prev => ({ 
                        ...prev, 
                        dateTime: date.toISOString()
                      }));
                      setDateTimePickerOpen(false);
                    }}
                    onClose={() => setDateTimePickerOpen(false)}
                    showTimePicker={true}
                  />
                )}
              </div>

              <div className="add-new-job-field"></div>
            </div>

            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Type of Job*</label>
                <CustomSelect
                  value={formData.jobType}
                  onChange={(value) => {
                    setFormData(prev => ({ 
                      ...prev, 
                      jobType: value,
                      assignedTechnician: "" // Reset technician when job type changes
                    }));
                  }}
                  options={JOB_TYPE_OPTIONS.map(({ value, label }) => ({
                    value,
                    label,
                  }))}
                  placeholder="Select Job Type"
                  searchable
                />
              </div>

              <div className="add-new-job-field">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                  <label style={{ margin: 0 }}>Assigned Technician</label>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      refetchTechnicians();
                    }}
                    style={{
                      background: 'none',
                      border: '1px solid #D0D5DD',
                      borderRadius: '6px',
                      padding: '2px 8px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      fontSize: '12px',
                      color: '#344054'
                    }}
                    title="Refresh technician list"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="23 4 23 10 17 10"></polyline>
                      <polyline points="1 20 1 14 7 14"></polyline>
                      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                    </svg>
                    Refresh
                  </button>
                </div>
                <CustomSelect
                  value={formData.assignedTechnician}
                  onChange={(value) => setFormData(prev => ({ ...prev, assignedTechnician: value }))}
                  options={availableTechnicians.map((tech) => ({
                    value: tech._id,
                    label: `${tech.firstName} ${tech.lastName}${tech.currentStatus ? ` · ${tech.currentStatus}` : ""}`,
                  }))}
                  placeholder={formData.jobType ? "Select Technician" : "Select Job Type First"}
                  disabled={!formData.jobType}
                  searchable
                />
                {formData.jobType && availableTechnicians.length === 0 && (
                  <p style={{ marginTop: 8, fontSize: 12, color: '#B42318' }}>
                    No Online/On Job technicians with expertise “{jobTypeLabel(formData.jobType)}”.
                    Edit the technician and set expertise to match this job type, then click Refresh.
                  </p>
                )}
              </div>

              <div className="add-new-job-field">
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

            {tow.applies && <TowPermissionFields value={tow.value} onChange={tow.setValue} />}

            <div className="add-new-job-row">
              <div className="add-new-job-field full-width">
                <label>Issue*</label>
                <textarea
                  name="issue"
                  value={formData.issue}
                  onChange={handleInputChange}
                  placeholder="Describe the issue..."
                  rows={4}
                  required
                />
              </div>
            </div>

            <div className="add-new-job-row">
              <div className="add-new-job-field full-width">
                <label>Note for the technician</label>
                <textarea
                  name="customer_note"
                  value={formData.customer_note}
                  onChange={handleInputChange}
                  placeholder="Building, floor, gate code, landmark… (the technician sees this with the location)"
                  rows={2}
                  maxLength={500}
                />
              </div>
            </div>

            {feeNote && (
              <div className="fee-dispatch">
                <div>{feeNote}</div>
                <label className="fee-dispatch-check">
                  <input
                    type="checkbox"
                    checked={skipFee}
                    onChange={(e) => setSkipFee(e.target.checked)}
                  />
                  Confirm without the payment (the fee goes on the bill)
                </label>
                {skipFee && (
                  <input
                    type="text"
                    className="fee-dispatch-reason"
                    maxLength={500}
                    placeholder="Reason, e.g. customer has no card"
                    value={skipFeeReason}
                    onChange={(e) => setSkipFeeReason(e.target.value)}
                  />
                )}
              </div>
            )}
          </div>
        </div>

        <div className="add-new-job-actions">
          <button type="button" className="add-new-job-cancel" onClick={handleCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className="add-new-job-submit"
            disabled={isLoading || sosClaimLost}
            title={sosClaimLost ? sosClaim?.message || "This SOS is no longer yours to dispatch" : undefined}
          >
            {isLoading ? "Creating..." : "Add Job"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default AddNewJob;
