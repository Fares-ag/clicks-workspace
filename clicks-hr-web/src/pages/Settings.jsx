import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { get, patch, post, put } from "../api.js";
import { ROLE_NAMES, useAuth } from "../auth.jsx";
import {
  Confirm,
  Empty,
  FormModal,
  Input,
  Loaded,
  Notice,
  PageHeader,
  Panel,
  Pill,
  Select,
  Tabs,
  fmtDay,
  fmtTime,
  useAction,
  useLoad,
} from "../components/ui.jsx";
import Activity from "../components/Activity.jsx";
import "./Settings.css";

// HR settings: the company details that print on every document, the leave
// rules, the payroll rules, the three switches that reach into the apps, the
// HR logins and the record of who did what. Only an HR manager changes them.

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** One group of settings with its own Save button. */
function Section({ title, note, canSave, onSave, children }) {
  const action = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <Panel title={title}>
      <form
        onChange={() => setSaved(false)}
        onSubmit={(e) => {
          e.preventDefault();
          action.run(async () => {
            await onSave();
            setSaved(true);
          });
        }}
      >
        {note ? <p className="hr-set-note">{note}</p> : null}
        <fieldset className="hr-set-fields" disabled={!canSave}>
          {children}
        </fieldset>
        {action.error ? <Notice tone="red">{action.error}</Notice> : null}
        {canSave ? (
          <div className="hr-set-foot">
            {saved ? <span className="hr-set-saved">Saved</span> : null}
            <button type="submit" className="primary-btn" disabled={action.busy}>
              {action.busy ? "Saving…" : "Save"}
            </button>
          </div>
        ) : null}
      </form>
    </Panel>
  );
}

function useDraft(initial) {
  const [draft, setDraft] = useState(initial);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));
  return [draft, set, setDraft];
}

function Company({ settings, canSave, onSaved }) {
  const [company, setCompany] = useDraft({ ...settings.company, address_lines: (settings.company.address_lines || []).join("\n") });
  const [signatory, setSignatory] = useDraft(settings.signatory);
  const save = async () => {
    const result = await put("/settings", { company, signatory });
    onSaved(result.settings);
  };
  return (
    <Section
      title="Company details on documents"
      note="These print at the top of every salary certificate, payslip and letter, exactly as typed here. Letters cannot be issued until the legal name and the person who signs are filled in."
      canSave={canSave}
      onSave={save}
    >
      <div className="hr-form">
        <Input label="Legal name" value={company.legal_name} onChange={setCompany("legal_name")} maxLength={160} />
        <Input label="Legal name in Arabic" value={company.legal_name_ar} onChange={setCompany("legal_name_ar")} dir="rtl" lang="ar" maxLength={160} />
        <Input label="Commercial registration number" value={company.registration_no} onChange={setCompany("registration_no")} maxLength={60} />
        <Input label="Phone" value={company.phone} onChange={setCompany("phone")} maxLength={40} />
        <Input
          label="Address"
          type="textarea"
          hint="One line on the letterhead for each line here, four at most"
          value={company.address_lines}
          onChange={setCompany("address_lines")}
          span={2}
        />
        <Input label="Email" type="email" value={company.email} onChange={setCompany("email")} maxLength={254} />
        <Input label="Website" value={company.website} onChange={setCompany("website")} maxLength={120} />
        <Input
          label="Name in the footer line"
          hint="Leave empty to use the legal name"
          value={company.footer_name}
          onChange={setCompany("footer_name")}
          maxLength={120}
          span={2}
        />
        <Input label="Signed by" hint="The name under the signature line" value={signatory.name} onChange={setSignatory("name")} maxLength={120} />
        <Input label="Their title" value={signatory.title} onChange={setSignatory("title")} maxLength={120} />
      </div>
    </Section>
  );
}

function LeaveRules({ settings, canSave, onSaved }) {
  const [leave, setLeave] = useDraft(settings.leave);
  const [daysOff, setDaysOff] = useState(settings.weekly_days_off || []);
  const [reminders, setReminders] = useState((settings.reminder_days || []).join(", "));
  const [holidays, setHolidays] = useState(settings.holidays || []);
  const [holiday, setHoliday] = useDraft({ day: "", name: "" });

  const toggle = (d) => setDaysOff((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]));
  const saveRules = async () => {
    const result = await put("/settings", {
      leave,
      weekly_days_off: daysOff,
      reminder_days: reminders.split(/[\s,]+/).filter(Boolean).map(Number),
    });
    onSaved(result.settings);
  };
  const saveHolidays = async (list) => {
    const result = await put("/settings", { holidays: list });
    setHolidays(result.settings.holidays);
    onSaved(result.settings);
  };
  const action = useAction();

  return (
    <div className="hr-stack">
      <Section title="Leave rules" canSave={canSave} onSave={saveRules}>
        <div className="hr-form">
          <Input label="Annual leave, days a year" type="number" min="0" max="90" value={leave.annual_days} onChange={setLeave("annual_days")} />
          <Input
            label="Annual leave after 5 years, days a year"
            type="number"
            min="0"
            max="90"
            value={leave.annual_days_after_5_years}
            onChange={setLeave("annual_days_after_5_years")}
          />
          <Input
            label="Sick leave starts after, months of service"
            type="number"
            min="0"
            max="24"
            value={leave.sick_after_months}
            onChange={setLeave("sick_after_months")}
          />
          <span />
          <Input label="Sick days a year on full pay" type="number" min="0" value={leave.sick_full_pay_days} onChange={setLeave("sick_full_pay_days")} />
          <Input
            label="Then sick days on half pay"
            hint="Sick days after these are unpaid"
            type="number"
            min="0"
            value={leave.sick_half_pay_days}
            onChange={setLeave("sick_half_pay_days")}
          />
          <div className="hr-input" style={{ gridColumn: "span 2" }}>
            <label>Weekly days off for office staff</label>
            <div className="hr-set-days">
              {WEEKDAYS.map((name, d) => (
                <label key={name} className="hr-set-day">
                  <input type="checkbox" checked={daysOff.includes(d)} onChange={() => toggle(d)} />
                  {name}
                </label>
              ))}
            </div>
          </div>
          <Input
            label="Warn about a document this many days before it expires"
            hint="Numbers with commas between them, such as 60, 30, 7, 0"
            value={reminders}
            onChange={setReminders}
            span={2}
          />
        </div>
      </Section>

      <Panel title="Public holidays" count={holidays.length}>
        <p className="hr-set-note">Nobody is counted absent on these days.</p>
        {holidays.length ? (
          <ul className="hr-list">
            {holidays.map((h) => (
              <li key={h.day}>
                <span>
                  <span className="hr-strong">{h.name}</span>
                  <span className="hr-sub">{fmtDay(h.day)}</span>
                </span>
                {canSave ? (
                  <button
                    type="button"
                    className="hr-link"
                    disabled={action.busy}
                    onClick={() => action.run(() => saveHolidays(holidays.filter((x) => x.day !== h.day)))}
                  >
                    Remove
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No public holidays entered yet.</Empty>
        )}
        {canSave ? (
          <form
            className="hr-set-add"
            onSubmit={(e) => {
              e.preventDefault();
              if (!holiday.day) return;
              action.run(async () => {
                await saveHolidays([...holidays.filter((x) => x.day !== holiday.day), { day: holiday.day, name: holiday.name }]);
                setHoliday("day")("");
                setHoliday("name")("");
              });
            }}
          >
            <Input label="Date" type="date" value={holiday.day} onChange={setHoliday("day")} required />
            <Input label="Name" value={holiday.name} onChange={setHoliday("name")} placeholder="National Day" maxLength={80} />
            <button type="submit" className="settlement-secondary-btn" disabled={action.busy}>
              Add holiday
            </button>
          </form>
        ) : null}
        {action.error ? <Notice tone="red">{action.error}</Notice> : null}
      </Panel>
    </div>
  );
}

function PayrollRules({ settings, canSave, onSaved, currency }) {
  const [payroll, setPayroll] = useDraft(settings.payroll);
  const save = async () => {
    const result = await put("/settings", { payroll });
    onSaved(result.settings);
  };
  return (
    <div className="hr-stack">
      <Section title="Payroll rules" canSave={canSave} onSave={save}>
        <div className="hr-form">
          <Input
            label="Technician commission, % of audited gross profit"
            hint="Paid on jobs finance has audited. 0 means no commission."
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={payroll.commission_percent}
            onChange={setPayroll("commission_percent")}
          />
          <Input
            label="Days in a pay month"
            hint="A day of pay is the monthly basic divided by this"
            type="number"
            min="26"
            max="31"
            value={payroll.day_divisor}
            onChange={setPayroll("day_divisor")}
          />
          <Input
            label="Most that can be deducted in a month, %"
            hint="Anything over this moves to the next month"
            type="number"
            min="0"
            max="100"
            value={payroll.max_deduction_percent}
            onChange={setPayroll("max_deduction_percent")}
          />
          <Input
            label="Most for advances and loans in a month, %"
            type="number"
            min="0"
            max="100"
            value={payroll.max_loan_percent}
            onChange={setPayroll("max_loan_percent")}
          />
          <Input
            label="End of service, days of basic pay for each year"
            hint="Paid only after one full year of service"
            type="number"
            min="0"
            max="60"
            value={payroll.end_of_service_days_per_year}
            onChange={setPayroll("end_of_service_days_per_year")}
          />
        </div>
      </Section>
      <Section
        title="Bank salary file"
        note={`The file the bank takes for the month's salaries (${currency}). Check the layout of the first file with your bank before uploading it.`}
        canSave={canSave}
        onSave={save}
      >
        <div className="hr-form">
          <Input label="Employer ID" hint="The company's establishment number with the ministry" value={payroll.employer_id} onChange={setPayroll("employer_id")} maxLength={40} />
          <Input label="Payer ID" hint="The establishment number or ID of the account that pays" value={payroll.payer_id} onChange={setPayroll("payer_id")} maxLength={40} />
          <Input label="Paying bank, short name" hint="The bank's four-letter code" value={payroll.payer_bank_code} onChange={setPayroll("payer_bank_code")} maxLength={12} />
          <Input label="Paying account IBAN" value={payroll.payer_iban} onChange={setPayroll("payer_iban")} maxLength={60} />
        </div>
      </Section>
    </div>
  );
}

function AppRules({ settings, canSave, onSaved }) {
  const [switches, setSwitches] = useDraft(settings.switches);
  const save = async () => {
    const result = await put("/settings", { switches });
    onSaved(result.settings);
  };
  const Row = ({ name, title, children }) => (
    <label className="hr-check-row">
      <input type="checkbox" checked={Boolean(switches[name])} onChange={(e) => setSwitches(name)(e.target.checked)} />
      <span>
        <span className="hr-strong">{title}</span>
        <span className="hr-sub">{children}</span>
      </span>
    </label>
  );
  return (
    <Section
      title="Rules that reach into the apps"
      note="All three are off until you switch them on. Each one takes effect within a minute."
      canSave={canSave}
      onSave={save}
    >
      {Row({
        name: "block_on_leave",
        title: "A technician on approved leave cannot go online",
        children: "The technician app refuses to go online on the days of an approved leave.",
      })}
      {Row({
        name: "block_expired_documents",
        title: "A technician with an expired work permit or driving licence cannot go online",
        children: "An HR manager can allow one person to keep working for a set time from the Documents page.",
      })}
      {switches.block_expired_documents ? (
        <div className="hr-form hr-set-indent">
          <Input
            label="Days of warning after the expiry date"
            hint="The technician can still go online for this many days after the date"
            type="number"
            min="0"
            max="60"
            value={switches.expired_grace_days}
            onChange={setSwitches("expired_grace_days")}
          />
        </div>
      ) : null}
      {Row({
        name: "office_check_in",
        title: "Office staff check in and out",
        children: "A small Check in button appears at the top of the admin and finance sites. Attendance for office staff comes from it.",
      })}
    </Section>
  );
}

/** Reading the details off a scan. Done on our own server it is on unless a manager switches it off; sent outside, it is off until one switches it on. */
function DocumentReading({ settings, canSave, onSaved }) {
  const reading = settings.document_reading || { on: false, ready: false };
  const [on, setOn] = useState(Boolean(reading.on));
  const save = async () => {
    const result = await put("/settings", { document_reading: { on } });
    onSaved(result.settings);
  };
  return (
    <Section
      title="Reading documents"
      note="When someone adds a QID, a passport, a visa or a licence to a staff file, the portal can read the number, the dates and the name off the scan and fill them in. It reads documents printed in Arabic, in English or in both. The person adding it still checks every value before saving."
      canSave={canSave && reading.ready}
      onSave={save}
    >
      {reading.ready ? null : (
        <Notice tone="amber">
          {reading.reader === "claude"
            ? "Not set up yet. The server needs a key for the reading service before this can be switched on. Until then documents are typed in as before."
            : reading.reader === "off"
              ? "Reading is switched off on the server. Documents are typed in as before."
              : "Not set up yet. The reading software is not installed on the server. Until then documents are typed in as before."}
        </Notice>
      )}
      <label className="hr-check-row">
        <input type="checkbox" checked={on} disabled={!reading.ready} onChange={(e) => setOn(e.target.checked)} />
        <span>
          <span className="hr-strong">Read the details from uploaded scans</span>
          <span className="hr-sub">
            {reading.reader === "claude"
              ? "To be read, the scan is sent to Claude, an AI model run by Anthropic, outside the HR system. Only the scan is sent: no name, staff number or other detail from the staff file goes with it. Every reading is written to the activity log."
              : "The scan is read on our own server, by free open-source software. Nothing is sent outside the HR system and there is nothing to pay. It reads the Qatar ID, the Qatar driving licence, entry visas and passports best; what it cannot read surely it leaves empty for you to type. Every reading is written to the activity log."}
          </span>
        </span>
      </label>
      {reading.switched_by ? (
        <p className="hr-set-note">
          Switched {reading.on ? "on" : "off"} by {reading.switched_by}
          {reading.switched_at ? ` on ${fmtDay(String(reading.switched_at).slice(0, 10))}` : ""}.
        </p>
      ) : null}
    </Section>
  );
}

let regionNames = null;

/** "Egypt and UAE" for ["EG", "AE"], in English; the codes if the browser cannot say. */
function countryNames(codes) {
  const names = (codes || []).map((code) => {
    try {
      if (!regionNames) regionNames = new window.Intl.DisplayNames(["en"], { type: "region" });
      return regionNames.of(String(code).toUpperCase()) || code;
    } catch {
      return code;
    }
  });
  if (names.length <= 1) return names[0] || "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * What may be done to a login from this country. The server says, for each
 * row, whether its name, password and on/off may change here (`can`): those
 * of someone who also works in another country are head office's. A row
 * without it is handled as it always was.
 */
function loginRights(user) {
  const others = Array.isArray(user?.other_countries) ? user.other_countries : [];
  return {
    others,
    edit: user?.can ? user.can.edit !== false : true,
    password: user?.can ? user.can.password !== false : true,
    switchOff: user?.can ? user.can.switch_off !== false : true,
  };
}

function Logins({ me }) {
  const state = useLoad(() => get("/users"), []);
  const [dialog, setDialog] = useState(null);
  const [form, setForm, resetForm] = useDraft({});
  const open = (kind, user = null) => {
    resetForm(
      kind === "add" ? { name: "", email: "", role: "officer", password: "" } : kind === "edit" ? { name: user.name, role: user.role } : { password: "" }
    );
    setDialog({ kind, user });
  };
  const editRights = dialog?.kind === "edit" ? loginRights(dialog.user) : null;
  const done = async () => {
    setDialog(null);
    await state.reload();
  };
  const roles = [
    { value: "officer", label: "HR Officer: everything except pay" },
    { value: "manager", label: "HR Manager: everything" },
  ];

  return (
    <Panel
      title="HR logins"
      pad={false}
      action={
        <button type="button" className="settlement-secondary-btn hr-btn-sm" onClick={() => open("add")}>
          Add a login
        </button>
      }
    >
      <Loaded state={state}>
        {({ users }) => (
          <div className="hr-table-wrap">
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Sign-in code</th>
                  <th>Last signed in</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const rights = loginRights(user);
                  return (
                    <tr key={user.id}>
                      <td>
                        <span className="hr-strong">{user.name}</span>
                        <span className="hr-sub">{user.email}</span>
                        {rights.others.length ? (
                          <span className="hr-sub">Also in {countryNames(rights.others)}</span>
                        ) : null}
                      </td>
                      {/* The role in this country. */}
                      <td>
                        {ROLE_NAMES[user.role] || user.role} {user.active ? null : <Pill tone="grey">Switched off</Pill>}
                      </td>
                      <td>{user.two_step ? <Pill tone="green">Set up</Pill> : <Pill tone="amber">Not set up yet</Pill>}</td>
                      <td className="hr-num">{user.last_login_at ? fmtTime(user.last_login_at) : "Never"}</td>
                      <td className="num">
                        <span className="hr-row-actions">
                          {/* Nothing to change here: the name is head
                              office's and the role cannot change. */}
                          {rights.edit || (user.id !== me.id && user.role !== "head_office") ? (
                            <button type="button" className="hr-link" onClick={() => open("edit", user)}>
                              Edit
                            </button>
                          ) : null}
                          {/* A password, a sign-in code or switching off of
                              someone who also works in another country is
                              head office's to change. */}
                          {rights.password ? (
                            <button type="button" className="hr-link" onClick={() => open("password", user)}>
                              New password
                            </button>
                          ) : null}
                          {user.two_step && rights.password ? (
                            <button type="button" className="hr-link" onClick={() => open("code", user)}>
                              Reset code
                            </button>
                          ) : null}
                          {user.id !== me.id && rights.switchOff ? (
                            <button type="button" className="hr-link" onClick={() => open("active", user)}>
                              {user.active ? "Switch off" : "Switch on"}
                            </button>
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>

      {dialog?.kind === "add" ? (
        <FormModal
          title="Add an HR login"
          submitLabel="Add login"
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await post("/users", form);
            await done();
          }}
        >
          <Input label="Name" value={form.name} onChange={setForm("name")} required maxLength={120} />
          <Input label="Email" type="email" value={form.email} onChange={setForm("email")} required autoComplete="off" />
          <Select label="Role" value={form.role} onChange={setForm("role")} options={roles} span={2} />
          <Input
            label="First password"
            hint="At least 10 characters. Tell it to the person yourself; they set up a sign-in code the first time they sign in and can change the password in Settings."
            type="password"
            value={form.password}
            onChange={setForm("password")}
            required
            minLength={10}
            autoComplete="new-password"
            span={2}
          />
        </FormModal>
      ) : null}
      {dialog?.kind === "edit" ? (
        <FormModal
          title={`Edit ${dialog.user.name}`}
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            // Someone who also works in another country: only their role
            // here changes on this page.
            const body = !editRights?.edit
              ? { role: form.role }
              : dialog.user.id === me.id
                ? { name: form.name }
                : form;
            await patch(`/users/${dialog.user.id}`, body);
            await done();
          }}
        >
          {!editRights?.edit && editRights?.others.length ? (
            <p className="hr-set-note" style={{ gridColumn: "span 2" }}>
              Also works in {countryNames(editRights.others)}. Head office changes this.
            </p>
          ) : null}
          <Input
            label="Name"
            value={form.name}
            onChange={setForm("name")}
            required
            maxLength={120}
            span={2}
            disabled={!editRights?.edit}
          />
          {dialog.user.id !== me.id && dialog.user.role !== "head_office" ? (
            <Select
              label={editRights?.others.length ? "Role in this country" : "Role"}
              value={form.role}
              onChange={setForm("role")}
              options={roles}
              span={2}
            />
          ) : null}
        </FormModal>
      ) : null}
      {dialog?.kind === "password" ? (
        <FormModal
          title={`New password for ${dialog.user.name}`}
          submitLabel="Set password"
          onClose={() => setDialog(null)}
          onSubmit={async () => {
            await patch(`/users/${dialog.user.id}`, { password: form.password });
            await done();
          }}
        >
          <Input
            label="New password"
            hint="At least 10 characters. This signs the person out everywhere."
            type="password"
            value={form.password}
            onChange={setForm("password")}
            required
            minLength={10}
            autoComplete="new-password"
            span={2}
          />
        </FormModal>
      ) : null}
      {dialog?.kind === "code" ? (
        <Confirm
          title="Reset the sign-in code"
          confirmLabel="Reset code"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await patch(`/users/${dialog.user.id}`, { reset_two_step: true });
            await done();
          }}
        >
          Use this when {dialog.user.name} has lost the phone with the authenticator app. They are signed out and set up a new code the next time they sign in.
        </Confirm>
      ) : null}
      {dialog?.kind === "active" ? (
        <Confirm
          title={dialog.user.active ? "Switch off this login" : "Switch this login back on"}
          confirmLabel={dialog.user.active ? "Switch off" : "Switch on"}
          danger={dialog.user.active}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await patch(`/users/${dialog.user.id}`, { active: !dialog.user.active });
            await done();
          }}
        >
          {dialog.user.active
            ? `${dialog.user.name} will no longer be able to sign in to the HR portal.`
            : `${dialog.user.name} will be able to sign in to the HR portal again.`}
        </Confirm>
      ) : null}
    </Panel>
  );
}

function Password() {
  const auth = useAuth();
  const action = useAction();
  const [form, setForm, reset] = useDraft({ current: "", next: "", again: "" });
  const [saved, setSaved] = useState(false);
  const submit = (e) => {
    e.preventDefault();
    setSaved(false);
    if (form.next !== form.again) {
      action.setError("The two new passwords are not the same");
      return;
    }
    action.run(async () => {
      const result = await post("/auth/password", { current: form.current, next: form.next });
      await auth.signIn(result.token);
      reset({ current: "", next: "", again: "" });
      setSaved(true);
    });
  };
  return (
    <Panel title="Your password">
      <form onSubmit={submit}>
        <p className="hr-set-note">Changing it signs you out on every other device.</p>
        <div className="hr-form">
          <Input label="Current password" type="password" value={form.current} onChange={setForm("current")} required autoComplete="current-password" span={2} />
          <Input label="New password" hint="At least 10 characters" type="password" value={form.next} onChange={setForm("next")} required minLength={10} autoComplete="new-password" />
          <Input label="New password again" type="password" value={form.again} onChange={setForm("again")} required minLength={10} autoComplete="new-password" />
        </div>
        {action.error ? <Notice tone="red">{action.error}</Notice> : null}
        <div className="hr-set-foot">
          {saved ? <span className="hr-set-saved">Password changed</span> : null}
          <button type="submit" className="primary-btn" disabled={action.busy}>
            {action.busy ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </Panel>
  );
}

function Settings() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const state = useLoad(() => get("/settings"), [auth.viewing?.code]);
  const tabs = [
    { key: "company", label: "Company details" },
    { key: "leave", label: "Leave and holidays" },
    auth.canSeePay ? { key: "payroll", label: "Payroll" } : null,
    { key: "apps", label: "App rules" },
    { key: "documents", label: "Reading documents" },
    auth.isManager ? { key: "logins", label: "HR logins" } : null,
    auth.canSeePay ? { key: "activity", label: "Activity" } : null,
    { key: "password", label: "Your password" },
  ].filter(Boolean);
  const wanted = params.get("tab");
  const tab = tabs.some((t) => t.key === wanted) ? wanted : "company";

  return (
    <div className="hr-page hr-set">
      <PageHeader title="Settings" subtitle={auth.viewing?.name} />
      <Tabs active={tab} tabs={tabs.map((t) => ({ ...t, onClick: () => setParams({ tab: t.key }) }))} />
      {!auth.isManager && tab !== "password" && tab !== "activity" ? (
        <Notice tone="grey">Only an HR manager can change these settings.</Notice>
      ) : null}
      {tab === "password" ? <Password /> : null}
      {tab === "logins" && auth.isManager ? <Logins me={auth.user} /> : null}
      {tab === "activity" && auth.canSeePay ? <Activity timezone={auth.viewing?.timezone} /> : null}
      {["company", "leave", "payroll", "apps", "documents"].includes(tab) ? (
        <Loaded state={state}>
          {({ settings }) => {
            const props = { settings, canSave: auth.isManager, onSaved: (next) => state.setData({ settings: next }) };
            if (tab === "company") return <Company key={auth.viewing?.code} {...props} />;
            if (tab === "leave") return <LeaveRules key={auth.viewing?.code} {...props} />;
            if (tab === "payroll" && settings.payroll) return <PayrollRules key={auth.viewing?.code} {...props} currency={settings.currency} />;
            if (tab === "documents") return <DocumentReading key={auth.viewing?.code} {...props} />;
            return <AppRules key={auth.viewing?.code} {...props} />;
          }}
        </Loaded>
      ) : null}
    </div>
  );
}

export default Settings;
