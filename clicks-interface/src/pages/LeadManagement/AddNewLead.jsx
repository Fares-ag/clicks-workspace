import React, { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useLocation, useParams } from "react-router-dom";
import {
  useCreateLeadMutation,
  useGetLeadByIdQuery,
  useUpdateLeadMutation,
} from "../../store/leadApi";
import { useGetSourcesQuery } from "../../store/sourceApi";
import { useGetVehicleMakesQuery, useGetVehicleModelsByMakeQuery } from "../../store/vehicleConfigApi";
import CustomSelect from "../../components/CustomSelect.jsx";
import PhoneInput from "../../components/PhoneInput.jsx";
import LocationPreview from "../../components/LocationPreview.jsx";
import { PhoneIcon } from "../../components/CallerCard.jsx";
import { phoneSource } from "../../utils/phoneCalls";
import { JOB_TYPE_OPTIONS } from "../../constants/jobTypes";
import {
  DEFAULT_COUNTRY_CODE,
  OTHER_COUNTRY_CODE,
  countryCodeFromPhone,
  isValidLocalPhone,
  localLengthHint,
  toE164,
  toLocalDigits,
} from "../../utils/phone";
import { marketCallingCode, marketPlace } from "../../utils/market";
import { wallClockInZone, zonedWallClockToDate } from "../../utils/marketTime";
import "../JobManagement/AddNewJob.css";

/** The same empty list on every render, so effects that read it stay still. */
const NO_ROWS = [];

const EMPTY_FORM = {
  clientName: "",
  countryCode: DEFAULT_COUNTRY_CODE,
  clientMobileNumber: "",
  clientEmail: "",
  inquiry: "",
  internalNotes: "",
  serviceType: "",
  timing: "",
  preferredDateTime: "",
  location: "",
  location_label: "",
  customer_note: "",
  vehicleMake: "",
  vehicleModel: "",
  vehicleYear: "",
  licensePlate: "",
  vinNumber: "",
  source: "",
  subSource: "",
  customer_id: "",
  customer_vehicle_id: "",
  service_request_id: "",
};

const TIMING_OPTIONS = [
  { value: "", label: "Not said" },
  { value: "immediate", label: "Now" },
  { value: "scheduled", label: "At a chosen time" },
];

// ---------------------------------------------------------------------------
// The preferred time is shown and typed in the market's own clock (Qatar),
// whatever the browser's clock is. It used to be shown in UTC, 3 hours early,
// and sent back without a zone (dispatcher QA, 28 Nov 2026).
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, "0");

/** An instant as "YYYY-MM-DDTHH:mm" on the market's clock, for a datetime-local box. */
function toMarketInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const w = wallClockInZone(date);
  return `${w.year}-${pad(w.month + 1)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`;
}

/** "YYYY-MM-DDTHH:mm" on the market's clock → the instant, as ISO (with its zone). */
function fromMarketInput(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(text || ""));
  if (!m) return null;
  const date = zonedWallClockToDate({
    year: Number(m[1]),
    month: Number(m[2]) - 1,
    day: Number(m[3]),
    hour: Number(m[4]),
    minute: Number(m[5]),
  });
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** The form as it opens for a saved lead. */
function formFromLead(lead) {
  const sourceId =
    typeof lead.source === "object" ? lead.source?._id || "" : lead.source || "";
  const countryCode = countryCodeFromPhone(lead.clientMobileNumber, DEFAULT_COUNTRY_CODE);
  return {
    ...EMPTY_FORM,
    clientName: lead.clientName || "",
    countryCode,
    clientMobileNumber: toLocalDigits(lead.clientMobileNumber || "", countryCode),
    clientEmail: lead.clientEmail || "",
    inquiry: lead.inquiry || "",
    internalNotes: lead.internalNotes || "",
    serviceType: lead.suggestedJobType || lead.serviceType || "",
    timing: lead.timing || "",
    preferredDateTime: toMarketInput(lead.preferredDateTime),
    location: lead.location || "",
    location_label: lead.location_label || "",
    customer_note: lead.customer_note || "",
    vehicleMake: lead.vehicleMake || "",
    vehicleModel: lead.vehicleModel || "",
    vehicleYear: lead.vehicleYear != null ? String(lead.vehicleYear) : "",
    licensePlate: lead.licensePlate || "",
    vinNumber: lead.vinNumber || "",
    source: sourceId,
    subSource: lead.subSource || "",
    customer_id: lead.customer_id || "",
    customer_vehicle_id: lead.customer_vehicle_id || "",
    service_request_id: lead.service_request_id || "",
  };
}

/** What the server is sent for these form values. */
function payloadFromForm(form) {
  return {
    clientName: form.clientName.trim(),
    clientMobileNumber: toE164(form.clientMobileNumber, form.countryCode),
    clientEmail: form.clientEmail,
    inquiry: form.inquiry.trim(),
    internalNotes: form.internalNotes,
    serviceType: form.serviceType,
    timing: form.timing || null,
    preferredDateTime: fromMarketInput(form.preferredDateTime),
    location: form.location,
    location_label: form.location_label.trim(),
    customer_note: form.customer_note.trim(),
    vehicleMake: form.vehicleMake,
    vehicleModel: form.vehicleModel,
    // An emptied year box clears the year.
    vehicleYear: form.vehicleYear ? Number(form.vehicleYear) : null,
    licensePlate: form.licensePlate,
    vinNumber: form.vinNumber,
    source: form.source,
    subSource: form.subSource,
  };
}

/**
 * Only the fields the user changed. Sending the whole form re-saved values
 * the form had only read, so an edit to the notes could rewrite the phone
 * number (dispatcher QA, 28 Nov 2026).
 */
function changedFields(form, initial) {
  const now = payloadFromForm(form);
  const before = payloadFromForm(initial);
  const out = {};
  for (const key of Object.keys(now)) {
    if (now[key] !== before[key]) out[key] = now[key];
  }
  return out;
}

function phoneProblem(form) {
  if (!form.clientMobileNumber) return "";
  if (isValidLocalPhone(form.clientMobileNumber, form.countryCode)) return "";
  if (form.countryCode === OTHER_COUNTRY_CODE) {
    return "Type the full number, starting with its country code (e.g. 447700900123)";
  }
  return `Enter the ${localLengthHint(form.countryCode)} local number (without ${form.countryCode})`;
}

function AddNewLead() {
  const navigate = useNavigate();
  const location = useLocation();
  const { id: leadId } = useParams();
  const isEdit = Boolean(leadId);
  const serviceRequestData = location.state?.serviceRequestData;
  // Opened from the caller card or a missed call.
  const fromCall = isEdit ? null : location.state?.fromCall || null;

  // A new lead's phone box starts on the country being worked in (+20 in
  // Egypt's office); EMPTY_FORM is made before that country is known.
  const [formData, setFormData] = useState(() => ({
    ...EMPTY_FORM,
    countryCode: marketCallingCode(),
  }));
  const [createLead, { isLoading: creating }] = useCreateLeadMutation();
  const [updateLead, { isLoading: updating }] = useUpdateLeadMutation();
  const isSaving = creating || updating;
  const { data: leadData, isLoading: leadLoading } = useGetLeadByIdQuery(leadId, {
    skip: !isEdit,
  });
  const lead = leadData?.lead;
  const { data: sourcesData } = useGetSourcesQuery();
  const { data: vehicleMakesData } = useGetVehicleMakesQuery();

  // Memoised: a new [] on every render re-ran the booking prefill below on
  // every render, which set state, which rendered again ("Maximum update
  // depth exceeded" when opened from the booking popup).
  const sources = useMemo(() => sourcesData?.sources || NO_ROWS, [sourcesData]);
  const selectedSource = sources.find((s) => s._id === formData.source);
  const subSources = selectedSource?.subSources || NO_ROWS;
  const vehicleMakes = vehicleMakesData?.makes || NO_ROWS;
  const selectedMakeObj = vehicleMakes.find(
    (m) => m.makeName === formData.vehicleMake || m._id === formData.vehicleMake
  );
  const { data: vehicleModelsData } = useGetVehicleModelsByMakeQuery(
    selectedMakeObj?._id,
    { skip: !selectedMakeObj?._id }
  );
  const vehicleModels = vehicleModelsData?.models || NO_ROWS;

  // A booking opened as a new lead: fill the form once.
  const prefilledFromBooking = useRef(false);
  useEffect(() => {
    if (!serviceRequestData || prefilledFromBooking.current) return;
    prefilledFromBooking.current = true;
    const vehicle = serviceRequestData.vehicle || {};
    const phone = serviceRequestData.customer?.phone || "";
    const countryCode = countryCodeFromPhone(phone, DEFAULT_COUNTRY_CODE);
    const scheduled =
      serviceRequestData.timing === "scheduled" ? serviceRequestData.scheduled_for : null;
    const known = (v) => (v && v !== "Unknown" ? String(v) : "");

    setFormData((prev) => ({
      ...prev,
      customer_id: serviceRequestData.customer_id || "",
      customer_vehicle_id: serviceRequestData.customer_vehicle_id || "",
      clientName: serviceRequestData.customer?.name || "",
      countryCode,
      clientMobileNumber: toLocalDigits(phone, countryCode),
      inquiry: serviceRequestData.service_type || "",
      serviceType: serviceRequestData.service_type || "",
      timing: serviceRequestData.timing || "",
      preferredDateTime: toMarketInput(scheduled),
      location: serviceRequestData.location?.coordinates || "",
      location_label: serviceRequestData.location?.address || "",
      customer_note: serviceRequestData.note || "",
      vehicleMake: known(vehicle.make),
      vehicleModel: known(vehicle.model),
      vehicleYear: known(vehicle.year),
      licensePlate: known(vehicle.plate),
      service_request_id:
        serviceRequestData.service_request_id ||
        serviceRequestData._id ||
        "",
    }));
  }, [serviceRequestData]);

  // ...and the app source, once the sources have loaded.
  useEffect(() => {
    if (!serviceRequestData || !sources.length) return;
    const appSource =
      sources.find((s) => s.mainSourceName?.toLowerCase() === "app") ||
      sources.find((s) => s.mainSourceName?.toLowerCase() === "mobile") ||
      sources[0];
    if (!appSource) return;
    setFormData((prev) => (prev.source ? prev : { ...prev, source: appSource._id }));
  }, [serviceRequestData, sources]);

  // A call opened as a new lead: who it is once, and the source when it loads.
  const prefilledFromCall = useRef("");
  useEffect(() => {
    if (!fromCall || prefilledFromCall.current === location.key) return;
    prefilledFromCall.current = location.key;
    const countryCode = countryCodeFromPhone(fromCall.phone, marketCallingCode());
    setFormData((prev) => ({
      ...prev,
      clientName: fromCall.name || prev.clientName,
      customer_id: fromCall.customerId || "",
      ...(fromCall.phone
        ? { countryCode, clientMobileNumber: toLocalDigits(fromCall.phone, countryCode) }
        : {}),
    }));
  }, [fromCall, location.key]);
  const callSource = fromCall ? phoneSource(sources) : null;
  useEffect(() => {
    if (!callSource) return;
    setFormData((prev) => (prev.source ? prev : { ...prev, source: callSource._id }));
  }, [callSource]);

  // Editing: fill the form once per lead. A refetch (another tab, a socket
  // event) must not wipe what is being typed; only changed fields are saved.
  const hydratedFor = useRef(null);
  const initialForm = useRef(EMPTY_FORM);
  useEffect(() => {
    if (!lead || hydratedFor.current === lead.lead_id) return;
    const next = formFromLead(lead);
    hydratedFor.current = lead.lead_id;
    initialForm.current = next;
    setFormData(next);
  }, [lead]);

  const phoneError = phoneProblem(formData);

  const handlePhoneChange = (localDigits) => {
    setFormData((prev) => ({ ...prev, clientMobileNumber: localDigits }));
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.inquiry?.trim()) {
      alert("Inquiry description is required");
      return;
    }
    if (!isValidLocalPhone(formData.clientMobileNumber, formData.countryCode)) {
      alert(phoneProblem(formData) || "Enter a valid phone number");
      return;
    }
    if (!formData.source) {
      alert("Source is required");
      return;
    }
    if (formData.preferredDateTime && !fromMarketInput(formData.preferredDateTime)) {
      alert("The preferred date and time is not valid");
      return;
    }

    try {
      if (isEdit) {
        const patch = changedFields(formData, initialForm.current);
        if (Object.keys(patch).length) {
          await updateLead({ id: leadId, ...patch }).unwrap();
        }
        navigate(`/leads/${leadId}`, {
          state: { successMessage: Object.keys(patch).length ? "Lead updated" : "No changes" },
        });
        return;
      }
      const payload = payloadFromForm(formData);
      const result = await createLead({
        ...payload,
        timing: payload.timing || undefined,
        customer_id: formData.customer_id || undefined,
        customer_vehicle_id: formData.customer_vehicle_id || undefined,
        service_request_id: formData.service_request_id || undefined,
        phone_call_id: fromCall?.callId || undefined,
      }).unwrap();
      const newId = result?.lead?.lead_id || result?.lead?._id;
      if (result?.possible_duplicate && newId) {
        // Saved anyway; the lead page says which open lead it may repeat.
        navigate(`/leads/${newId}`, {
          state: { possibleDuplicate: result.possible_duplicate },
        });
        return;
      }
      navigate("/leads", { state: { successMessage: "Lead created successfully" } });
    } catch (error) {
      alert(error?.data?.message || (isEdit ? "Failed to update lead" : "Failed to create lead"));
    }
  };

  const lockContactFromSr = Boolean(serviceRequestData) && !isEdit;
  const backTo = isEdit ? `/leads/${leadId}` : "/leads";
  // A booking's service name the list does not hold ("Oil Change" before the
  // list knows it) still shows as chosen.
  const serviceTypeOptions = useMemo(() => {
    const options = JOB_TYPE_OPTIONS.map(({ value, label }) => ({ value, label }));
    if (formData.serviceType && !options.some((o) => o.value === formData.serviceType)) {
      options.unshift({ value: formData.serviceType, label: formData.serviceType });
    }
    return options;
  }, [formData.serviceType]);

  if (isEdit && leadLoading) {
    return <div className="add-new-job-container">Loading lead…</div>;
  }
  if (isEdit && !lead) {
    return <div className="add-new-job-container">Lead not found</div>;
  }
  if (isEdit && lead.status === "converted") {
    return (
      <div className="add-new-job-container">
        <p>This lead is already a job and cannot be edited.</p>
        <button type="button" onClick={() => navigate(`/leads/${leadId}`)}>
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
          onClick={() => navigate(backTo)}
        >
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <h1 className="add-new-job-title">{isEdit ? "Edit Lead" : "Add New Lead"}</h1>
      </div>

      {fromCall && (
        <div className="from-call-strip" role="status">
          <span><PhoneIcon /></span>
          <div>
            <b>Started from a call.</b>{" "}
            {fromCall.phone
              ? callSource
                ? "The phone number and the source are filled in."
                : "The phone number is filled in."
              : "The caller's number is hidden, so ask for it."}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="add-new-job-form">
        <div className="add-new-job-card">
          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Contact</h2>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Client Name*</label>
                <input
                  type="text"
                  name="clientName"
                  value={formData.clientName}
                  onChange={handleInputChange}
                  required
                  disabled={lockContactFromSr}
                />
              </div>
              <div className="add-new-job-field">
                <label>Client Phone Number*</label>
                <PhoneInput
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
                  disabled={lockContactFromSr}
                  required
                  error={!!phoneError}
                />
                {phoneError && (
                  <div style={{ color: "#B42318", fontSize: 12, marginTop: 4 }}>{phoneError}</div>
                )}
              </div>
              <div className="add-new-job-field">
                <label>Client Email</label>
                <input
                  type="email"
                  name="clientEmail"
                  value={formData.clientEmail}
                  onChange={handleInputChange}
                />
              </div>
            </div>
          </div>

          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Inquiry</h2>
            <div className="add-new-job-row">
              <div className="add-new-job-field" style={{ flex: "1 1 100%" }}>
                <label>What did they inquire about?*</label>
                <textarea
                  name="inquiry"
                  value={formData.inquiry}
                  onChange={handleInputChange}
                  required
                  rows={3}
                  placeholder="Describe the service need, symptoms, or questions"
                />
              </div>
            </div>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Source*</label>
                <CustomSelect
                  value={formData.source}
                  onChange={(value) =>
                    setFormData((prev) => ({
                      ...prev,
                      source: value,
                      subSource: "",
                    }))
                  }
                  options={sources
                    .filter((s) => s.mainSourceName)
                    .map((s) => ({ value: s._id, label: s.mainSourceName }))}
                  placeholder="Select Source"
                  searchable
                />
              </div>
              <div className="add-new-job-field">
                <label>Sub Source</label>
                <CustomSelect
                  value={formData.subSource}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, subSource: value }))
                  }
                  options={subSources.map((s) => ({
                    value: s.name,
                    label: s.name,
                  }))}
                  placeholder="Select Sub Source"
                  disabled={!formData.source}
                />
              </div>
              <div className="add-new-job-field">
                <label>Location (optional)</label>
                <input
                  type="text"
                  name="location"
                  value={formData.location}
                  onChange={handleInputChange}
                  placeholder="Address, lat/lng, or Google Maps / Waze link"
                />
                <LocationPreview value={formData.location} />
              </div>
            </div>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Address for the technician (optional)</label>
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
                <label>Note for the technician (optional)</label>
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
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Service type</label>
                <CustomSelect
                  value={formData.serviceType}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, serviceType: value }))
                  }
                  options={serviceTypeOptions}
                  placeholder="Select service type"
                  searchable
                />
              </div>
              <div className="add-new-job-field">
                <label>When</label>
                <CustomSelect
                  value={formData.timing}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, timing: value }))
                  }
                  options={TIMING_OPTIONS}
                  placeholder="Not said"
                />
              </div>
              <div className="add-new-job-field">
                <label>Preferred date & time ({marketPlace()} time)</label>
                <input
                  type="datetime-local"
                  name="preferredDateTime"
                  value={formData.preferredDateTime}
                  onChange={handleInputChange}
                />
              </div>
            </div>
            <div className="add-new-job-row">
              <div className="add-new-job-field" style={{ flex: "1 1 100%" }}>
                <label>Internal notes</label>
                <textarea
                  name="internalNotes"
                  value={formData.internalNotes}
                  onChange={handleInputChange}
                  rows={2}
                />
              </div>
            </div>
          </div>

          <div className="add-new-job-section">
            <h2 className="add-new-job-section-title">Vehicle (optional)</h2>
            <div className="add-new-job-row">
              <div className="add-new-job-field">
                <label>Make</label>
                <CustomSelect
                  value={formData.vehicleMake}
                  onChange={(value) =>
                    setFormData((prev) => ({
                      ...prev,
                      vehicleMake: value,
                      vehicleModel: "",
                    }))
                  }
                  options={vehicleMakes.map((m) => ({
                    value: m.makeName,
                    label: m.makeName,
                  }))}
                  placeholder="Select Make"
                  searchable
                />
              </div>
              <div className="add-new-job-field">
                <label>Model</label>
                <CustomSelect
                  value={formData.vehicleModel}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, vehicleModel: value }))
                  }
                  options={vehicleModels.map((m) => ({
                    value: m.modelName,
                    label: m.modelName,
                  }))}
                  placeholder="Select Model"
                  searchable
                  disabled={!formData.vehicleMake}
                />
              </div>
              <div className="add-new-job-field">
                <label>Year</label>
                <input
                  type="number"
                  name="vehicleYear"
                  value={formData.vehicleYear}
                  onChange={handleInputChange}
                />
              </div>
              <div className="add-new-job-field">
                <label>Plate</label>
                <input
                  type="text"
                  name="licensePlate"
                  value={formData.licensePlate}
                  onChange={handleInputChange}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="add-new-job-actions">
          <button type="button" className="add-new-job-cancel" onClick={() => navigate(backTo)}>
            Cancel
          </button>
          <button type="submit" className="add-new-job-submit" disabled={isSaving}>
            {isSaving ? "Saving…" : isEdit ? "Save changes" : "Create Lead"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default AddNewLead;
