import { useCallback, useEffect, useState } from "react";
import { api } from "../api.js";
import { Dialog, Empty, Field, Loading, Note, Pill } from "../components/Bits.jsx";
import { when } from "../format.js";

const STATUS_PILL = { active: "done", invited: "wait", off: "acc" };

/** What came back about an invitation: emailed, or a link for the owner to pass on. */
function Invitation({ invitation }) {
  const [copied, setCopied] = useState(false);
  if (!invitation) return null;
  if (invitation.sent || !invitation.link) return <Note kind={invitation.sent ? "good" : "warn"}>{invitation.message}</Note>;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invitation.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="note warn">
      {invitation.message}
      <div className="row" style={{ marginTop: 10, flexWrap: "nowrap" }}>
        <input className="inp" readOnly value={invitation.link} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0 }} aria-label="Invitation link" />
        <button type="button" className="btn g sm" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

export default function Team() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [invitation, setInvitation] = useState(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "staff" });
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(() => {
    return api
      .team()
      .then((d) => (setData(d), setError("")))
      .catch((err) => setError(err.message));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (id, fn, message) => {
    if (busy) return;
    setBusy(id);
    setError("");
    setNotice("");
    setInvitation(null);
    try {
      const res = await fn();
      if (res?.invitation) setInvitation(res.invitation);
      else if (message) setNotice(typeof message === "function" ? message(res) : message);
      await load();
    } catch (err) {
      setError(err.message);
    }
    setBusy("");
  };

  const add = async (e) => {
    e.preventDefault();
    setFormError("");
    if (!form.name.trim() || !form.email.trim()) return setFormError("Type a name and an email.");
    setBusy("add");
    try {
      const res = await api.addToTeam({ name: form.name.trim(), email: form.email.trim(), role: form.role });
      setAdding(false);
      setForm({ name: "", email: "", role: "staff" });
      setNotice("");
      setInvitation(res.invitation);
      await load();
    } catch (err) {
      setFormError(err.message);
    }
    setBusy("");
  };

  return (
    <>
      <div className="hd">
        <div>
          <h1>Team</h1>
          <div className="sub">Who can sign in to your account, and what each person can do.</div>
        </div>
        <button type="button" className="btn" onClick={() => (setAdding(true), setFormError(""))}>
          Add a person
        </button>
      </div>
      <Note kind="good">{notice}</Note>
      <Invitation invitation={invitation} />
      <Note>{error}</Note>

      <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
        {!data ? (
          <Loading />
        ) : data.logins.length === 0 ? (
          <Empty title="No one yet">Add the people who open cases and keep your list of cars.</Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Two-step</th>
                  <th>Last sign-in</th>
                  <th className="r">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.logins.map((l) => {
                  const self = l.id === data.me;
                  return (
                    <tr key={l.id}>
                      <td>
                        {l.name}
                        {self ? <small> (you)</small> : null}
                        <br />
                        <small>{l.email}</small>
                      </td>
                      <td>
                        {self || l.status === "off" ? (
                          l.role_label
                        ) : (
                          <select
                            className="inp"
                            value={l.role}
                            disabled={busy === l.id}
                            onChange={(e) =>
                              act(l.id, () => api.changeLogin(l.id, { role: e.target.value }), `${l.name}'s role is changed. They are signed out and sign in again with the new role.`)
                            }
                            aria-label={`Role of ${l.name}`}
                            style={{ height: 34, width: 160 }}
                          >
                            {data.roles.map((r) => (
                              <option key={r.key} value={r.key}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        <Pill kind={STATUS_PILL[l.status] || "acc"}>{l.status_text}</Pill>
                        {l.invitation_ended ? <small> Invitation ended</small> : null}
                        {l.paused_until ? <small> Paused after wrong passwords</small> : null}
                      </td>
                      <td>{l.two_step ? "On" : "Off"}</td>
                      <td>{l.lastLoginAt ? when(l.lastLoginAt) : "Never"}</td>
                      <td className="r">
                        <div className="row" style={{ justifyContent: "flex-end", gap: 12 }}>
                          {l.status === "invited" ? (
                            <button type="button" className="link" disabled={!!busy} onClick={() => act(l.id, () => api.resendInvitation(l.id))}>
                              Send invitation again
                            </button>
                          ) : null}
                          {l.two_step ? (
                            <button
                              type="button"
                              className="link"
                              disabled={!!busy}
                              onClick={() => {
                                if (window.confirm(`Reset two-step sign-in for ${l.name}? They are signed out and set it up again at their next sign-in.`)) {
                                  act(l.id, () => api.resetTwoStep(l.id), (res) => res.message);
                                }
                              }}
                            >
                              Reset two-step
                            </button>
                          ) : null}
                          {self ? null : l.isActive ? (
                            <button
                              type="button"
                              className="link"
                              disabled={!!busy}
                              onClick={() => {
                                if (window.confirm(`Switch off ${l.name}'s login? They are signed out at once.`)) {
                                  act(l.id, () => api.changeLogin(l.id, { isActive: false }), `${l.name}'s login is switched off.`);
                                }
                              }}
                            >
                              Switch off
                            </button>
                          ) : (
                            <button type="button" className="link" disabled={!!busy} onClick={() => act(l.id, () => api.changeLogin(l.id, { isActive: true }), `${l.name}'s login is switched on.`)}>
                              Switch on
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {adding ? (
        <Dialog
          title="Add a person"
          onClose={() => setAdding(false)}
          footer={
            <>
              <button type="button" className="btn g" onClick={() => setAdding(false)}>
                Cancel
              </button>
              <button type="submit" form="team-add" className="btn" disabled={busy === "add"}>
                {busy === "add" ? "Sending…" : "Send invitation"}
              </button>
            </>
          }
        >
          <form id="team-add" onSubmit={add} noValidate>
            <div className="sub" style={{ marginBottom: 16 }}>
              They get an email with a link to choose their password. The link works for 7 days.
            </div>
            <Field label="Name">
              <input className="inp" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </Field>
            <div style={{ height: 14 }} />
            <Field label="Work email">
              <input className="inp" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <div style={{ height: 14 }} />
            <Field label="Role">
              <select className="inp" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {(data?.roles || []).map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.label}
                  </option>
                ))}
              </select>
            </Field>
            <Note>{formError}</Note>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}
