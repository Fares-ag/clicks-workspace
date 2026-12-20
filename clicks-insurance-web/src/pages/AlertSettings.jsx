// Which alerts this login gets, and where: the portal's bell, email, text.
// The account owner also sets the account's defaults for logins that have
// not chosen their own.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { Loading, Note } from "../components/Bits.jsx";
import { EventIcon, askDesktop, desktopState } from "../components/alertKit.jsx";

const CHANNEL_TEXT = { portal: "Portal", email: "Email", text: "Text" };

function PrefsTable({ events, channels, prefs, onChange, disabled = {} }) {
  return (
    <div className="scroll-x">
      <table className="al-table">
        <thead>
          <tr>
            <th>Alert</th>
            {channels.map((ch) => (
              <th key={ch} className="c">
                {CHANNEL_TEXT[ch] || ch}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.event}>
              <td>
                <div className="al-ev">
                  <EventIcon event={e.event} />
                  <div>
                    <b>{e.label}</b>
                    <small className="mut">{e.hint}</small>
                  </div>
                </div>
              </td>
              {channels.map((ch) => (
                <td key={ch} className="c">
                  <input
                    type="checkbox"
                    aria-label={`${e.label}: ${CHANNEL_TEXT[ch] || ch}`}
                    checked={!!prefs[e.event]?.[ch]}
                    disabled={!!disabled[ch]}
                    onChange={(ev) => onChange(e.event, ch, ev.target.checked)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const setCell = (prefs, event, ch, on) => ({ ...prefs, [event]: { ...prefs[event], [ch]: on } });

export default function AlertSettings() {
  const [s, setS] = useState(null);
  const [prefs, setPrefs] = useState(null);
  const [defaults, setDefaults] = useState(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [desktop, setDesktop] = useState(() => desktopState());

  useEffect(() => {
    let live = true;
    api
      .alertSettings()
      .then((d) => {
        if (!live) return;
        setS(d);
        setPrefs(d.prefs);
        if (d.can_edit_defaults) {
          api
            .alertDefaults()
            .then((x) => live && setDefaults(x.defaults))
            .catch(() => {});
        }
      })
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, []);

  const run = async (fn, message) => {
    setBusy(true);
    setError("");
    setDone("");
    try {
      await fn();
      setDone(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const saveMine = () =>
    run(async () => {
      const d = await api.saveAlertSettings({ prefs });
      setS(d);
      setPrefs(d.prefs);
    }, "Your alert settings are saved.");

  const useDefaults = () =>
    run(async () => {
      const d = await api.saveAlertSettings({ reset: true });
      setS(d);
      setPrefs(d.prefs);
    }, "You now get the account's default alerts.");

  const saveDefaults = () =>
    run(async () => {
      const d = await api.saveAlertDefaults(defaults);
      setDefaults(d.defaults);
      const mine = await api.alertSettings();
      setS(mine);
      setPrefs(mine.prefs);
    }, "The account's default alerts are saved.");

  if (!s || !prefs) {
    return (
      <>
        <div className="hd">
          <div>
            <h1>Alert settings</h1>
          </div>
        </div>
        <Note>{error}</Note>
        {!error ? <Loading /> : null}
      </>
    );
  }

  return (
    <>
      <div className="hd">
        <div>
          <div className="crumb">
            <Link to="/alerts">Alerts</Link> / Settings
          </div>
          <h1>Alert settings</h1>
          <div className="sub">Choose which alerts you get, and where you get them.</div>
        </div>
      </div>

      <Note kind="good">{done}</Note>
      <Note>{error}</Note>
      {!s.email_on ? (
        <Note kind="warn">Email alerts are not switched on for the portal yet. They start as soon as Sanad turns them on.</Note>
      ) : null}
      {!s.has_phone ? (
        <Note kind="warn">Texts need a mobile number on your login. Ask your account owner to add one.</Note>
      ) : null}

      <div className="card" style={{ marginTop: 16 }}>
        <div className="card-hd">
          <div>
            <div className="ct">Your alerts</div>
            <div className="mut">
              {s.custom ? "Your own choices." : "You get the account's default alerts until you change them here."}
            </div>
          </div>
          <div className="row">
            {s.custom ? (
              <button type="button" className="btn g sm" onClick={useDefaults} disabled={busy}>
                Use the account's defaults
              </button>
            ) : null}
            <button type="button" className="btn sm" onClick={saveMine} disabled={busy}>
              Save my alerts
            </button>
          </div>
        </div>
        <PrefsTable
          events={s.events}
          channels={s.channels}
          prefs={prefs}
          disabled={{ text: !s.has_phone }}
          onChange={(event, ch, on) => setPrefs((p) => setCell(p, event, ch, on))}
        />
      </div>

      {desktop === "default" || desktop === "denied" ? (
        <div className="card pad" style={{ marginTop: 16 }}>
          <div className="ct">Desktop alerts</div>
          <div className="mut" style={{ margin: "4px 0 12px" }}>
            {desktop === "denied"
              ? "Your browser blocks desktop alerts for this portal. Allow them in the browser's site settings."
              : "Get a desktop alert when something happens on a case, even when the portal is in another tab."}
          </div>
          {desktop === "default" ? (
            <button type="button" className="btn g sm" onClick={async () => setDesktop(await askDesktop())}>
              Turn on desktop alerts
            </button>
          ) : null}
        </div>
      ) : null}

      {s.can_edit_defaults && defaults ? (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="card-hd">
            <div>
              <div className="ct">Account defaults</div>
              <div className="mut">What every login of your account gets until it chooses its own.</div>
            </div>
            <button type="button" className="btn sm" onClick={saveDefaults} disabled={busy}>
              Save the defaults
            </button>
          </div>
          <PrefsTable
            events={s.events}
            channels={s.channels}
            prefs={defaults}
            onChange={(event, ch, on) => setDefaults((p) => setCell(p, event, ch, on))}
          />
        </div>
      ) : null}
    </>
  );
}
