import { useEffect, useState } from "react";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Empty, Loading, Note, Pager, Pill } from "../components/Bits.jsx";
import { when } from "../format.js";

const GROUP_PILL = { sign_in: "way", security: "site", cases: "done", cars: "acc", downloads: "acc", team: "wait", alerts: "acc", account: "acc" };

/** /activity : who did what on the account, newest first. */
export default function Activity() {
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(typed.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [typed]);

  const params = { person, kind, from, to, q };
  useEffect(() => {
    let live = true;
    api
      .activity({ ...params, page, limit: 50 })
      .then((d) => live && (setData(d), setError("")))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person, kind, from, to, q, page]);

  const pick = (fn) => (e) => {
    fn(e.target.value);
    setPage(1);
  };

  const download = async () => {
    setDownloading(true);
    try {
      await api.downloadActivity(params);
    } catch (err) {
      setError(err.message);
    }
    setDownloading(false);
  };

  return (
    <>
      <div className="hd">
        <div>
          <h1>Activity</h1>
          <div className="sub">Every sign-in, case, change to your cars, download and team change on your account.</div>
        </div>
        <button type="button" className="btn g" onClick={download} disabled={downloading}>
          <Icon name="down" />
          {downloading ? "Preparing…" : "Download Excel"}
        </button>
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="card-hd">
          <div className="row">
            <select className="inp" value={person} onChange={pick(setPerson)} style={{ width: 200 }} aria-label="Person">
              <option value="">Everyone</option>
              {(data?.people || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select className="inp" value={kind} onChange={pick(setKind)} style={{ width: 170 }} aria-label="Kind">
              <option value="">Everything</option>
              {(data?.kinds || []).map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div className="row">
            <input className="inp" type="date" value={from} onChange={pick(setFrom)} style={{ width: 150 }} aria-label="From day" />
            <span className="mut">to</span>
            <input className="inp" type="date" value={to} onChange={pick(setTo)} style={{ width: 150 }} aria-label="To day" />
            <div className="search" style={{ width: 240 }}>
              <Icon name="search" />
              <input className="inp" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search" />
            </div>
          </div>
        </div>
        <Note>{error}</Note>
        {!data ? (
          <Loading />
        ) : data.rows.length === 0 ? (
          <Empty title="Nothing found">{person || kind || from || to || q ? "Nothing matches what you chose." : "What happens on your account will be listed here."}</Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>What happened</th>
                  <th>Kind</th>
                  <th>From</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{when(r.at)}</td>
                    <td>{r.who.name}</td>
                    <td>{r.text}</td>
                    <td>
                      <Pill kind={GROUP_PILL[r.group] || "acc"}>{r.group_label}</Pill>
                    </td>
                    <td>
                      {r.device}
                      {r.ip ? (
                        <>
                          <br />
                          <small>{r.ip}</small>
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data ? <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} noun="rows" /> : null}
      </div>
    </>
  );
}
