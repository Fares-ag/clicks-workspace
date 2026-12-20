import React, { useState, useEffect } from "react";
import {
  useGetAdminByIdQuery,
  useUpdateAdminMutation
} from "../store/adminApi.js";
import CustomSelect from "./CustomSelect.jsx";
import PhoneInput from "./PhoneInput.jsx";
import {
  DEFAULT_COUNTRY_CODE,
  countryCodeFromPhone,
  isValidLocalPhone,
  localLengthHint,
  toE164,
  toLocalDigits,
} from "../utils/phone";
import { adminRoleOptions, staffRow, useStaffContext } from "../utils/staffRows";
import "./AddAdminModal.css";

const COUNTRY_GM = "Country GM";

const initialErrors = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  role: ""
};

/**
 * Edit an admin login, in the country this admin works in.
 *
 * `row` is the line from the Admin Management list when there is one: it
 * carries the role in this country, the person's other countries and what
 * may be changed from here. Someone who also works in another country has
 * their name, email and phone changed by head office; only their role here
 * changes on this page. A Country GM is head office's to change.
 */
export default function EditAdminModal({ open, onClose, adminId, onSuccess, row = null }) {
  const { data: adminData, isLoading: isLoadingAdmin } = useGetAdminByIdQuery(adminId, {
    skip: !open || !adminId
  });
  const [updateAdmin, { isLoading: isUpdating }] = useUpdateAdminMutation();
  const { market, actorIsSuperAdmin } = useStaffContext();

  const [fields, setFields] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    countryCode: DEFAULT_COUNTRY_CODE,
    profileImage: null,
    role: ""
  });

  const [errors, setErrors] = useState(initialErrors);
  const [touched, setTouched] = useState({});
  const [submitError, setSubmitError] = useState("");

  // The record, with the list's line on top when it is this admin's.
  const listed = row && String(row._id || row.id) === String(adminId) ? row : null;
  const admin = adminData?.admin ? { ...adminData.admin, ...(listed || {}) } : listed;
  const here = staffRow(admin, { market, actorIsSuperAdmin });
  const personalLocked = Boolean(admin) && !here.can.edit;
  const roleLocked = here.role === COUNTRY_GM && !actorIsSuperAdmin;
  const nothingToChange = personalLocked && roleLocked;

  useEffect(() => {
    if (open && admin) {
      setFields({
        firstName: admin.firstName || "",
        lastName: admin.lastName || "",
        email: admin.email || "",
        phone: toLocalDigits(admin.phone || "", countryCodeFromPhone(admin.phone)),
        countryCode: countryCodeFromPhone(admin.phone),
        profileImage: null,
        // The role in this country.
        role: here.role || admin.role || ""
      });
      setTouched({});
      setErrors(initialErrors);
      setSubmitError("");
    }
    // Filled again when the record (or the list's line) arrives.
  }, [open, adminData, listed]);

  if (!open) return null;

  const handleChange = (field, value) => {
    setFields(f => ({ ...f, [field]: value }));
    setTouched(t => ({ ...t, [field]: true }));
    setErrors(e => ({ ...e, [field]: "" }));
  };

  const handleFileChange = (field, e) => {
    const file = e.target.files[0];
    handleChange(field, file || null);
  };

  const validate = () => {
    const newErrors = { ...initialErrors };
    // Fields head office keeps are not checked: they are not sent.
    if (!personalLocked) {
      if (!fields.firstName) newErrors.firstName = "First Name required.";
      if (!fields.lastName) newErrors.lastName = "Last Name required.";
      if (!fields.email) newErrors.email = "Email Address required.";
      if (!fields.phone) newErrors.phone = "Phone required.";
      else if (!isValidLocalPhone(fields.phone, fields.countryCode)) {
        const cc = fields.countryCode || DEFAULT_COUNTRY_CODE;
        newErrors.phone = `Enter the ${localLengthHint(cc)} local number (without ${cc}).`;
      }
    }
    if (!fields.role) newErrors.role = "Role required.";
    setErrors(newErrors);
    return Object.values(newErrors).every(e => !e);
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (nothingToChange) return;
    setTouched({
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      role: true
    });

    if (!validate()) return;
    setSubmitError("");

    try {
      if (personalLocked) {
        // Only the role in this country changes here.
        await updateAdmin({ id: adminId, role: fields.role }).unwrap();
      } else {
        const formData = new FormData();
        Object.keys(fields).forEach((key) => {
          // `countryCode` here is the phone's dialling code, not the country.
          if (key === "countryCode") return;
          if (key === "role" && roleLocked) return;
          if (key === "phone") {
            formData.append(
              "phone",
              toE164(fields.phone, fields.countryCode || DEFAULT_COUNTRY_CODE)
            );
            return;
          }
          if (fields[key] !== null && fields[key] !== "") {
            formData.append(key, fields[key]);
          }
        });

        await updateAdmin({ id: adminId, ...Object.fromEntries(formData) }).unwrap();
      }

      if (onSuccess) onSuccess();
      onClose();
    } catch (error) {
      console.error("Error updating admin:", error);
      setSubmitError(error?.data?.message || "The changes could not be saved. Try again.");
    }
  };

  const handleClose = () => {
    setTouched({});
    setErrors(initialErrors);
    setSubmitError("");
    onClose();
  };

  return (
    <div className="add-admin-modal-backdrop">
      <div className="add-admin-modal">
        <button className="add-admin-modal-close" onClick={handleClose} aria-label="Close">
          <span className="add-admin-modal-close-x">&#10005;</span>
        </button>
        <form onSubmit={handleSubmit} autoComplete="off">
          {isUpdating && <div className="add-admin-modal-error-text">Submitting...</div>}
          <div className="add-admin-modal-header">
            <div className="add-admin-modal-title">Edit Admin</div>
            <div className="add-admin-modal-subtitle">Update admin details</div>
          </div>
          {(personalLocked || roleLocked) && (
            <div className="add-admin-modal-note" role="note">
              {roleLocked
                ? "Only head office changes a Country GM."
                : here.lockedNote || "Head office changes this person's details."}
            </div>
          )}
          {submitError && (
            <div className="add-admin-modal-error-text" role="alert">
              {submitError}
            </div>
          )}
          <div className="add-admin-modal-section">
            <div className="add-admin-modal-section-title">Personal Information</div>
            <div className="add-admin-modal-fields">
              <div className="add-admin-modal-row">
                <div className="add-admin-modal-field">
                  <label>First Name*</label>
                  <input
                    type="text"
                    className={errors.firstName && touched.firstName ? "input-error" : ""}
                    value={fields.firstName}
                    disabled={personalLocked}
                    onChange={e => handleChange("firstName", e.target.value)}
                  />
                  {errors.firstName && touched.firstName && (
                    <div className="add-admin-modal-error-text">{errors.firstName}</div>
                  )}
                </div>
                <div className="add-admin-modal-field">
                  <label>Last Name*</label>
                  <input
                    type="text"
                    className={errors.lastName && touched.lastName ? "input-error" : ""}
                    value={fields.lastName}
                    disabled={personalLocked}
                    onChange={e => handleChange("lastName", e.target.value)}
                  />
                  {errors.lastName && touched.lastName && (
                    <div className="add-admin-modal-error-text">{errors.lastName}</div>
                  )}
                </div>
              </div>
              <div className="add-admin-modal-row">
                <div className="add-admin-modal-field" style={{ width: 612 }}>
                  <label>{here.multi ? "Role in this country*" : "Role*"}</label>
                  <CustomSelect
                    value={fields.role}
                    onChange={(value) => handleChange("role", value)}
                    options={adminRoleOptions(actorIsSuperAdmin, fields.role)}
                    placeholder="Select role"
                    error={errors.role && touched.role}
                    disabled={roleLocked}
                  />
                  {errors.role && touched.role && (
                    <div className="add-admin-modal-error-text">{errors.role}</div>
                  )}
                </div>
              </div>
              <div className="add-admin-modal-row">
                <div className="add-admin-modal-field">
                  <label>Email Address*</label>
                  <input
                    type="email"
                    className={errors.email && touched.email ? "input-error" : ""}
                    value={fields.email}
                    disabled={personalLocked}
                    onChange={e => handleChange("email", e.target.value)}
                  />
                  {errors.email && touched.email && (
                    <div className="add-admin-modal-error-text">{errors.email}</div>
                  )}
                </div>
                <div className="add-admin-modal-field">
                  <label>Phone*</label>
                  <PhoneInput
                    value={fields.phone}
                    countryCode={fields.countryCode || DEFAULT_COUNTRY_CODE}
                    onCountryCodeChange={(code) =>
                      handleChange("countryCode", code)
                    }
                    onChange={(digits) => handleChange("phone", digits)}
                    error={!!(errors.phone && touched.phone)}
                    disabled={personalLocked}
                  />
                  {errors.phone && touched.phone && (
                    <div className="add-admin-modal-error-text">{errors.phone}</div>
                  )}
                </div>
              </div>
              {!personalLocked && (
                <div className="add-admin-modal-row">
                  <div className="add-admin-modal-field" style={{ width: 612 }}>
                    <label>Profile Image</label>
                    <label className="add-admin-modal-upload">
                      <span className="add-admin-modal-upload-text">
                        {fields.profileImage ? fields.profileImage.name : "Upload File here"}
                      </span>
                      <img src="/icons/job.svg" alt="Upload" className="add-admin-modal-upload-icon" />
                      <input
                        type="file"
                        accept="image/*"
                        onChange={e => handleFileChange("profileImage", e)}
                      />
                    </label>
                    <div style={{ fontSize: '12px', color: '#667085', marginTop: '4px' }}>
                      Current: {adminData?.admin?.profileImage || "No image"}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 24 }}>
            <button
              className="add-admin-modal-submit"
              type="submit"
              disabled={isUpdating || isLoadingAdmin || nothingToChange}
            >
              {isUpdating ? "Submitting..." : "Submit"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
