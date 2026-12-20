// Every alert of the account, newest first (the bell shows the last few).
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { Empty, Loading, Note, Pager } from "../components/Bits.jsx";
import { EventIcon } from "../components/alertKit.jsx";
import { ago, when } from "../format.js";

export default function Alerts() {
  const navigate = useNavigate();
  const [only, setOnly] = useState("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    return api
      .alerts({ page, limit: 25, unread: only === "unread" ? "1" : "" })
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((err) => setError(err.message));
  }, [page, only]);

  useEffect(() => {
    load();
  }, [load]);

  const open = async (a) => {
    if (!a.read) await api.readAlerts({ ids: [a.id] }).catch(() => {});
    if (a.link) navigate(a.link);
    else load();
  };

  const readAll = async () => {
    try {
      await api.readAlerts({ all: true });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <>
      <div className="hd">
        <div>
          <h1>Alerts</h1>
          <div className="sub">What happened on your cases, your cars and your contract.</div>
        </div>
        <div className="row">
          <Link className="btn g" to="/alerts/settings">
            Alert settings
          </Link>
          <button type="button" className="btn" onClick={readAll} disabled={!data || !data.unread}>
            Mark all as read
          </button>
        </div>
      </div>
      <Note>{error}</Note>
      <div className="card">
        <div className="card-hd">
          <div className="tabs">
            {[
              ["all", "All"],
              ["unread", data ? `Unread (${data.unread})` : "Unread"],
            ].map(([key, text]) => (
              <button
                key={key}
                type="button"
                className={`chip${only === key ? " on" : ""}`}
                onClick={() => {
                  setOnly(key);
                  setPage(1);
                }}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
        {!data ? (
          <Loading />
        ) : data.alerts.length ? (
          data.alerts.map((a) => (
            <div key={a.id} className={`al-row${a.read ? "" : " new"}`}>
              <EventIcon event={a.event} />
              <span className="bell-tx">
                <b>{a.title}</b>
                <span>{a.body}</span>
                {a.link ? (
                  <button type="button" className="link" style={{ alignSelf: "flex-start", marginTop: 4 }} onClick={() => open(a)}>
                    {a.case_id ? "Open the case" : "Open"}
                  </button>
                ) : null}
              </span>
              <span className="when" title={when(a.createdAt)}>
                {ago(a.createdAt)}
              </span>
            </div>
          ))
        ) : (
          <Empty title={only === "unread" ? "Nothing unread" : "No alerts yet"}>
            Alerts appear here as your cases move.
          </Empty>
        )}
        {data ? <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} noun="alerts" /> : null}
      </div>
    </>
  );
}
