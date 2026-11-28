import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import CustomSelect from "../../components/CustomSelect.jsx";
import {
  useAddOnboardingNoteMutation,
  useAddOnboardingVehicleMutation,
  useGetOnboardingCatalogQuery,
  useGetOnboardingCustomerQuery,
  useGetOnboardingStaffQuery,
  useRecordOnboardingInviteMutation,
  useRemoveOnboardingVehicleMutation,
  useUpdateOnboardingCustomerMutation,
} from "../../store/onboardingApi";
import {
  CarFields,
  EMPTY_CAR,
  MANUAL_STATUSES,
  STATUS_META,
  StatusBadge,
  carPayload,
  carProblem,
  errorText,
  formatDate,
  formatMoney,
  isDue,
  toLocalInput,
} from "./onboardingShared.jsx";
import { customerMessage, inviteMessage, whatsappLink } from "./inviteMessage";
import FreeInspectionCard from "./FreeInspectionCard.jsx";
import { usePageVisible } from "../../hooks/usePageVisible";
import "../JobManagement/AddNewJob.css";
import "./Onboarding.css";

const NOTE_KIND_LABEL = { note: "Note", call: "Call", system: "Update" };

function OnboardingDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  // Refreshed while the page is open, so a customer who confirms in the app
  // (or asks for another time) shows up without a reload.
  const pageVisible = usePageVisible();
  const { data, isLoading, isError, error } = useGetOnboardingCustomerQuery(id, {
    pollingInterval: pageVisible ? 30000 : 0,
  });
  const { data: staffData } = useGetOnboardingStaffQuery();
  const { data: catalog } = useGetOnboardingCatalogQuery();
  const makes = useMemo(() => catalog?.makes || [], [catalog]);

  const [updateCustomer, { isLoading: saving }] = useUpdateOnboardingCustomerMutation();
  const [addNote, { isLoading: savingNote }] = useAddOnboardingNoteMutation();
  const [recordInvite] = useRecordOnboardingInviteMutation();
  const [addVehicle, { isLoading: savingCar }] = useAddOnboardingVehicleMutation();
  const [removeVehicle] = useRemoveOnboardingVehicleMutation();

  const [problem, setProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [language, setLanguage] = useState("en");
  const [message, setMessage] = useState("");
  const [messageEdited, setMessageEdited] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [followUp, setFollowUp] = useState("");
  const [newCar, setNewCar] = useState(null);
  const [editing, setEditing] = useState(false);
  const [profile, setProfile] = useState({ first_name: "", last_name: "", email: "" });

  const onboarding = data?.onboarding;
  const customer = data?.customer;
  const firstName = customer?.first_name || "";
  const phone = customer?.phone_number || "";

  // The suggested message follows the name, number and language until edited:
  // the invite before the customer signs in, a plain message after.
  const isSignedIn = onboarding?.status === "signed_in";
  const inspectionNow = data?.inspection;
  useEffect(() => {
    if (!customer || messageEdited) return;
    setMessage(
      isSignedIn
        ? customerMessage({ firstName, language, inspection: inspectionNow })
        : inviteMessage({ firstName, phone, language })
    );
  }, [customer, firstName, phone, language, messageEdited, isSignedIn, inspectionNow]);

  useEffect(() => {
    setFollowUp(toLocalInput(onboarding?.follow_up_at));
  }, [onboarding?.follow_up_at]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  if (isLoading) return <div className="add-new-job-container">Loading customer…</div>;
  if (isError || !data) {
    return (
      <div className="add-new-job-container">
        <div className="onb-alert onb-alert--error">
          {errorText(error, "This customer could not be loaded.")}
        </div>
        <button type="button" className="onb-secondary-btn" onClick={() => navigate("/onboarding")}>
          Back to the list
        </button>
      </div>
    );
  }

  const { vehicles, history, inspection } = data;
  // Signing in does not take controls away from staff (owner, 27 Nov
  // 2026): details, cars and the call-back date stay as they were. Only the
  // invite goes (the customer is in the app) and the status is fixed.
  const signedIn = onboarding.status === "signed_in";

  /** Run one change and show what went wrong in plain words. */
  const run = async (action, fallback, done) => {
    setProblem("");
    try {
      await action();
      if (done) setNotice(done);
      return true;
    } catch (err) {
      setProblem(errorText(err, fallback));
      return false;
    }
  };

  const saveStatus = (status) =>
    run(
      () => updateCustomer({ id, status }).unwrap(),
      "The status could not be changed.",
      "Status saved."
    );

  const saveFollowUp = (value) =>
    run(
      () =>
        updateCustomer({ id, follow_up_at: value ? new Date(value).toISOString() : null }).unwrap(),
      "The follow-up date could not be saved.",
      value ? "Follow-up date saved." : "Follow-up date cleared."
    );

  const saveOwner = (assigned_to) =>
    run(
      () => updateCustomer({ id, assigned_to }).unwrap(),
      "The customer could not be handed over.",
      "Handed over."
    );

  const sendInvite = async (channel) => {
    if (channel === "whatsapp") {
      window.open(whatsappLink(phone, message), "_blank", "noopener");
    } else if (channel === "copy") {
      try {
        await navigator.clipboard.writeText(message);
      } catch {
        setProblem("The message could not be copied. Select the text and copy it by hand.");
        return;
      }
    }
    await run(
      () => recordInvite({ id, channel }).unwrap(),
      "The invite could not be recorded.",
      channel === "copy" ? "Message copied and invite recorded." : "Invite recorded."
    );
  };

  // After sign-in: WhatsApp opens with the message, and the page notes that it was opened.
  const messageCustomer = async (channel) => {
    if (channel === "whatsapp") {
      window.open(whatsappLink(phone, message), "_blank", "noopener");
    } else {
      try {
        await navigator.clipboard.writeText(message);
      } catch {
        setProblem("The message could not be copied. Select the text and copy it by hand.");
        return;
      }
    }
    const said = message.trim().split("\n").slice(1).join(" ").trim();
    await run(
      () =>
        addNote({
          id,
          kind: "note",
          text: `${channel === "whatsapp" ? "Opened WhatsApp" : "Copied a message"} to the customer${said ? `: “${said.slice(0, 280)}”` : "."}`,
        }).unwrap(),
      "The message was not noted on the account.",
      channel === "copy" ? "Message copied." : ""
    );
  };

  const submitNote = async (kind) => {
    const ok = await run(
      () => addNote({ id, text: noteText.trim(), kind }).unwrap(),
      "The note could not be saved."
    );
    if (ok) setNoteText("");
  };

  const submitCar = async () => {
    const issue = carProblem(newCar, vehicles.length + 1);
    if (issue) {
      setProblem(`${issue}.`);
      return;
    }
    const ok = await run(
      () => addVehicle({ id, ...carPayload(newCar) }).unwrap(),
      "The car could not be added.",
      "Car added."
    );
    if (ok) setNewCar(null);
  };

  const startEditing = () => {
    setProfile({
      first_name: customer.first_name,
      last_name: customer.last_name,
      phone_number: customer.phone_number,
      email: customer.email,
    });
    setEditing(true);
  };

  const saveProfile = async () => {
    const ok = await run(
      () =>
        updateCustomer({
          id,
          first_name: profile.first_name.trim(),
          last_name: profile.last_name.trim(),
          phone_number: profile.phone_number.trim(),
          email: profile.email.trim(),
        }).unwrap(),
      "The details could not be saved.",
      "Details saved."
    );
    if (ok) {
      setEditing(false);
      setMessageEdited(false);
    }
  };

  const staff = staffData?.staff || [];

  return (
    <div className="add-new-job-container onb-details">
      <div className="add-new-job-header">
        <button type="button" className="add-new-job-back" onClick={() => navigate("/onboarding")}>
          <img src="/icons/long-arrow-left.svg" alt="Back" />
        </button>
        <div className="onb-details-heading">
          <h1 className="add-new-job-title">
            {customer.first_name} {customer.last_name}
          </h1>
          <StatusBadge status={onboarding.status} />
        </div>
      </div>

      {problem && (
        <div className="onb-alert onb-alert--error" role="alert">
          {problem}
        </div>
      )}
      {notice && (
        <div className="onb-alert onb-alert--ok" role="status">
          {notice}
        </div>
      )}

      <div className="onb-details-grid">
        <div className="onb-col">
          <section className="onb-card">
            <div className="onb-card-head">
              <h2 className="onb-card-title">Account</h2>
              {!editing && (
                <button type="button" className="onb-link" onClick={startEditing}>
                  Edit details
                </button>
              )}
            </div>
            {editing ? (
              <>
                <div className="onb-car-grid onb-car-grid--4">
                  <div className="add-new-job-field">
                    <label>First name*</label>
                    <input
                      type="text"
                      value={profile.first_name}
                      onChange={(e) => setProfile((p) => ({ ...p, first_name: e.target.value }))}
                    />
                  </div>
                  <div className="add-new-job-field">
                    <label>Last name*</label>
                    <input
                      type="text"
                      value={profile.last_name}
                      onChange={(e) => setProfile((p) => ({ ...p, last_name: e.target.value }))}
                    />
                  </div>
                  <div className="add-new-job-field">
                    <label>Mobile*</label>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={profile.phone_number}
                      onChange={(e) => setProfile((p) => ({ ...p, phone_number: e.target.value }))}
                      placeholder="+974 5551 2345"
                    />
                  </div>
                  <div className="add-new-job-field">
                    <label>Email (optional)</label>
                    <input
                      type="email"
                      value={profile.email}
                      onChange={(e) => setProfile((p) => ({ ...p, email: e.target.value }))}
                    />
                  </div>
                </div>
                {profile.phone_number.replace(/\D/g, "") !== customer.phone_number.replace(/\D/g, "") && (
                  <p className="onb-hint">
                    Changing the mobile number moves this account to the new number. The old number will
                    no longer have an account{signedIn ? ", and the customer signs in again with the new one" : ""}.
                  </p>
                )}
                <div className="onb-actions">
                  <button type="button" className="onb-secondary-btn" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                  <button type="button" className="onb-primary-btn" onClick={saveProfile} disabled={saving}>
                    Save details
                  </button>
                </div>
              </>
            ) : (
              <dl className="onb-facts">
                <div>
                  <dt>Mobile</dt>
                  <dd>{customer.phone_number}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{customer.email || "Not given yet"}</dd>
                </div>
                <div>
                  <dt>Customer ID</dt>
                  <dd>{customer.client_id || "—"}</dd>
                </div>
                <div>
                  <dt>Added</dt>
                  <dd>
                    {formatDate(onboarding.created_at)}
                    {onboarding.created_by ? ` by ${onboarding.created_by.name}` : ""}
                  </dd>
                </div>
              </dl>
            )}
            <p className={`onb-state${signedIn ? " onb-state--good" : ""}`}>
              {signedIn
                ? `The customer signed in to the app on ${formatDate(onboarding.signed_in_at, true)}. They can change their details and cars in the app too.`
                : "Waiting for the customer to sign in to the app. Until then nobody is using this account."}
            </p>
          </section>

          {!signedIn && (
            <section className="onb-card">
              <div className="onb-card-head">
                <h2 className="onb-card-title">Invite to the app</h2>
                <div className="onb-segment" role="group" aria-label="Message language">
                  {[
                    ["en", "English"],
                    ["ar", "العربية"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={language === key ? "is-active" : ""}
                      onClick={() => {
                        setLanguage(key);
                        setMessageEdited(false);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="onb-hint">
                The customer downloads the app, taps <strong>Sign in</strong> and enters this number. A
                code is sent to the phone by text message.
              </p>
              <textarea
                className="onb-message"
                dir={language === "ar" ? "rtl" : "ltr"}
                rows={6}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setMessageEdited(true);
                }}
              />
              <div className="onb-actions onb-actions--start">
                <button type="button" className="onb-primary-btn" onClick={() => sendInvite("whatsapp")}>
                  Open in WhatsApp
                </button>
                <button type="button" className="onb-secondary-btn" onClick={() => sendInvite("copy")}>
                  Copy message
                </button>
                <button type="button" className="onb-secondary-btn" onClick={() => sendInvite("call")}>
                  I told them by phone
                </button>
              </div>
              <p className="onb-hint">
                {onboarding.invite_count > 0
                  ? `Invited ${onboarding.invite_count} time${onboarding.invite_count === 1 ? "" : "s"}, last on ${formatDate(onboarding.invited_at, true)}.`
                  : "No invite recorded yet."}
              </p>
            </section>
          )}

          {signedIn && (
            <section className="onb-card">
              <div className="onb-card-head">
                <h2 className="onb-card-title">Message on WhatsApp</h2>
                <div className="onb-segment" role="group" aria-label="Message language">
                  {[
                    ["en", "English"],
                    ["ar", "العربية"],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={language === key ? "is-active" : ""}
                      onClick={() => {
                        setLanguage(key);
                        setMessageEdited(false);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="onb-hint">
                The customer is in the app, so there is no invite to send. Write to them here; WhatsApp opens
                with the message ready, and it is noted on this account.
              </p>
              <textarea
                className="onb-message"
                dir={language === "ar" ? "rtl" : "ltr"}
                rows={5}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setMessageEdited(true);
                }}
              />
              <div className="onb-actions onb-actions--start">
                <button
                  type="button"
                  className="onb-primary-btn"
                  onClick={() => messageCustomer("whatsapp")}
                  disabled={!message.trim() || savingNote}
                >
                  Open in WhatsApp
                </button>
                <button
                  type="button"
                  className="onb-secondary-btn"
                  onClick={() => messageCustomer("copy")}
                  disabled={!message.trim() || savingNote}
                >
                  Copy message
                </button>
                {messageEdited && (
                  <button type="button" className="onb-secondary-btn" onClick={() => setMessageEdited(false)}>
                    Start again
                  </button>
                )}
              </div>
            </section>
          )}

          <FreeInspectionCard
            id={id}
            inspection={inspection}
            vehicles={vehicles}
            signedIn={signedIn}
            run={run}
          />

          <section className="onb-card">
            <div className="onb-card-head">
              <h2 className="onb-card-title">Cars</h2>
              {!newCar && (
                <button type="button" className="onb-link" onClick={() => setNewCar({ ...EMPTY_CAR })}>
                  + Add a car
                </button>
              )}
            </div>
            {vehicles.length === 0 && !newCar && <p className="onb-hint">No cars on this account yet.</p>}
            {vehicles.length > 0 && (
              <ul className="onb-list">
                {vehicles.map((v) => (
                  <li key={v.id}>
                    <div>
                      <span className="onb-list-main">
                        {v.make} {v.model} {v.year}
                      </span>
                      <span className="onb-list-sub">
                        {[v.color, v.plate && `plate ${v.plate}`].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="onb-link onb-link--danger"
                      onClick={() =>
                        run(
                          () => removeVehicle({ id, vehicleId: v.id }).unwrap(),
                          "The car could not be removed.",
                          "Car removed."
                        )
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {newCar && (
              <>
                <CarFields car={newCar} makes={makes} title="New car" onChange={setNewCar} />
                <div className="onb-actions">
                  <button type="button" className="onb-secondary-btn" onClick={() => setNewCar(null)}>
                    Cancel
                  </button>
                  <button type="button" className="onb-primary-btn" onClick={submitCar} disabled={savingCar}>
                    Add car
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="onb-card">
            <h2 className="onb-card-title">Past jobs under this number</h2>
            {history.count === 0 ? (
              <p className="onb-hint">No past jobs under this number.</p>
            ) : (
              <>
                <p className="onb-hint">
                  {history.count} job{history.count === 1 ? "" : "s"}, {history.completed} completed,
                  last on {formatDate(history.last_job_at)}
                  {history.total_spent > 0 ? `, ${formatMoney(history.total_spent)} spent` : ""}.
                </p>
                <table className="onb-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Job</th>
                      <th>Car</th>
                      <th>Status</th>
                      <th className="onb-num">Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.recent.map((job) => (
                      <tr key={job.id}>
                        <td>{formatDate(job.date)}</td>
                        <td>{job.issue || "—"}</td>
                        <td>{job.vehicle || "—"}</td>
                        <td className="onb-cap">{String(job.status).replace(/_/g, " ")}</td>
                        <td className="onb-num">{job.price ? formatMoney(job.price) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        </div>

        <div className="onb-col">
          <section className="onb-card">
            <h2 className="onb-card-title">Follow-up</h2>
            <div className="add-new-job-field">
              <label>Status</label>
              {signedIn ? (
                <>
                  <CustomSelect
                    value="signed_in"
                    onChange={() => {}}
                    options={[{ value: "signed_in", label: STATUS_META.signed_in.label }]}
                    placeholder={STATUS_META.signed_in.label}
                    disabled
                  />
                  <p className="onb-hint">Set by the app when the customer signed in.</p>
                </>
              ) : (
                <CustomSelect
                  value={onboarding.status}
                  onChange={(value) => value !== onboarding.status && saveStatus(value)}
                  options={MANUAL_STATUSES.map((s) => ({ value: s, label: STATUS_META[s].label }))}
                  placeholder="Choose status"
                />
              )}
            </div>
            <div className="add-new-job-field">
              <label>
                Call back on
                {onboarding.follow_up_at && isDue(onboarding.follow_up_at) ? (
                  <span className="onb-due"> · due</span>
                ) : null}
              </label>
              <div className="onb-inline">
                <input
                  type="datetime-local"
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                />
                <button
                  type="button"
                  className="onb-primary-btn"
                  disabled={saving || followUp === toLocalInput(onboarding.follow_up_at)}
                  onClick={() => saveFollowUp(followUp)}
                >
                  Save
                </button>
              </div>
              {onboarding.follow_up_at && (
                <button type="button" className="onb-link" onClick={() => saveFollowUp("")}>
                  Clear the date
                </button>
              )}
            </div>
            <div className="add-new-job-field">
              <label>Followed by</label>
              <CustomSelect
                value={onboarding.assigned_to?.id || ""}
                onChange={(value) => value !== onboarding.assigned_to?.id && saveOwner(value)}
                options={staff.map((s) => ({ value: s.id, label: s.name }))}
                placeholder={onboarding.assigned_to?.name || "Choose a person"}
                searchable
              />
            </div>
          </section>

          <section className="onb-card">
            <h2 className="onb-card-title">Notes</h2>
            <textarea
              className="onb-message"
              rows={3}
              maxLength={2000}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="What was said, or what to do next"
            />
            <div className="onb-actions onb-actions--start">
              <button
                type="button"
                className="onb-primary-btn"
                disabled={savingNote || !noteText.trim()}
                onClick={() => submitNote("note")}
              >
                Add note
              </button>
              <button
                type="button"
                className="onb-secondary-btn"
                disabled={savingNote || !noteText.trim()}
                onClick={() => submitNote("call")}
              >
                Save as a call
              </button>
            </div>
            <ol className="onb-timeline">
              {onboarding.notes.map((note) => (
                <li key={note.id} className={`onb-timeline-item onb-timeline-item--${note.kind}`}>
                  <div className="onb-timeline-meta">
                    <span className="onb-timeline-kind">{NOTE_KIND_LABEL[note.kind] || "Note"}</span>
                    <span>
                      {formatDate(note.at, true)}
                      {note.by_name ? ` · ${note.by_name}` : ""}
                    </span>
                  </div>
                  <p>{note.text}</p>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

export default OnboardingDetails;
