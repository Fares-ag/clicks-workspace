import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { readCarsFile } from "../sheet.js";
import Icon from "../components/Icons.jsx";
import { Dialog, Empty, Field, Loading, Note, Pager, Pill, Tile, Used } from "../components/Bits.jsx";
import { count, coverDay, dayShort } from "../format.js";
import { isDealer, t } from "../terms.js";

/** A car's plate, or its VIN's last characters while it has no plate (a dealership's new car). */
const plateOrVin = (c) => c.plate || (c.vinNumber ? `VIN …${c.vinNumber.slice(-6)}` : "—");

const STATUS_PILL = { on: "done", ending: "wait", used: "wait", ended: "acc", soon: "acc", off: "no" };
const SHOW = [
  ["all", "All cars"],
  ["on", "On cover today"],
  ["ending", "Ending within 30 days"],
  ["ended", "Ended"],
  ["off", "Taken off cover"],
];
const CHUNK = 1000;

function UploadDialog({ onClose, onDone }) {
  const input = useRef(null);
  const [read, setRead] = useState(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [sent, setSent] = useState(0);

  const choose = async (file) => {
    if (!file) return;
    setError("");
    setResult(null);
    setRead(null);
    setName(file.name);
    if (file.size > 15 * 1024 * 1024) {
      setError("That file is larger than 15 MB. Split it in two.");
      return;
    }
    try {
      setRead(await readCarsFile(file));
    } catch (err) {
      setError(err.message || "That file could not be read. Save it as .xlsx or .csv and try again.");
    }
  };

  const upload = async () => {
    setBusy(true);
    setError("");
    const total = { added: 0, updated: 0, rejected: [] };
    try {
      for (let i = 0; i < read.rows.length; i += CHUNK) {
        const part = await api.importCars(read.rows.slice(i, i + CHUNK), name);
        total.added += part.added;
        total.updated += part.updated;
        // Row numbers as the file shows them: its headings are row 1.
        total.rejected.push(...part.rejected.map((r) => ({ ...r, row: r.row + i + 1 })));
        setSent(Math.min(read.rows.length, i + CHUNK));
      }
      setResult(total);
      onDone();
    } catch (err) {
      const saved = total.added + total.updated;
      setError(`${err.message}${saved ? ` (${saved} cars were saved before this.)` : ""}`);
    } finally {
      setBusy(false);
    }
  };

  const carsWord = (n) => (n === 1 ? "car" : "cars");

  return (
    <Dialog
      title={t("uploadTitle")}
      wide
      onClose={onClose}
      footer={
        result ? (
          <button type="button" className="btn" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button type="button" className="btn g" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn" disabled={!read || busy} onClick={upload}>
              {busy
                ? `Saving… ${count(sent)} of ${count(read.rows.length)}`
                : read
                  ? `Add ${count(read.rows.length)} ${carsWord(read.rows.length)}`
                  : "Add cars"}
            </button>
          </>
        )
      }
    >
      {result ? (
        <>
          <Note kind="good">
            {count(result.added)} added, {count(result.updated)} updated
            {result.rejected.length ? `, ${count(result.rejected.length)} not saved` : ""}.
          </Note>
          {result.rejected.length ? (
            <div className="scroll-x" style={{ marginTop: 14, maxHeight: 280, overflowY: "auto" }}>
              <table>
                <thead>
                  <tr>
                    <th>Row in the file</th>
                    <th>Plate</th>
                    <th>Why it was not saved</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rejected.map((r) => (
                    <tr key={r.row}>
                      <td>{r.row}</td>
                      <td>{r.plate || "—"}</td>
                      <td>{r.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="drop">
            <b>{name || "Choose an Excel or CSV file"}</b>
            {read ? `${count(read.rows.length)} ${carsWord(read.rows.length)} found in it` : "One car per row, with a Plate column, the cover dates and, if you have plans, a Plan column."}
            <div style={{ marginTop: 14 }}>
              <button type="button" className="btn g sm" onClick={() => input.current.click()}>
                <Icon name="up" /> {name ? "Choose another file" : "Choose a file"}
              </button>
            </div>
            <input ref={input} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => choose(e.target.files[0])} />
          </div>
          {read?.missingDates ? (
            <Note kind="warn">No cover dates were found in the file. Each car will take your contract's dates.</Note>
          ) : null}
          <Note>{error}</Note>
          <div className="mut" style={{ marginTop: 14 }}>
            A plate already on your list is updated, which is how a renewal is recorded. Nothing is removed by an upload.{" "}
            <button type="button" className="link" onClick={() => api.downloadTemplate().catch((e) => setError(e.message))}>
              Download the template
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}

const NEW_CAR = { plate: "", policyNumber: "", holderName: "", holderPhone: "", make: "", model: "", year: "", coverStart: "", coverEnd: "", plan: "" };

/** The uploads of the car list, newest first, each with the rows it refused. */
function UploadsDialog({ onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState("");
  useEffect(() => {
    api
      .carUploads()
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  const VIA = { portal: "Uploaded here", office: "Uploaded by Sanad RSA", api: "Sent by your system" };
  return (
    <Dialog
      title="Uploads of the list"
      wide
      onClose={onClose}
      footer={
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      }
    >
      <Note>{error}</Note>
      {!data ? (
        <Loading />
      ) : data.uploads.length === 0 ? (
        <Empty title="No upload yet">Each upload of the list is kept here, with the rows it refused.</Empty>
      ) : (
        <div className="scroll-x" style={{ maxHeight: 420, overflowY: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>How</th>
                <th>File</th>
                <th>Rows</th>
                <th>Added</th>
                <th>Updated</th>
                <th>Refused</th>
              </tr>
            </thead>
            <tbody>
              {data.uploads.map((u) => (
                <Fragment key={u.id}>
                  <tr>
                    <td style={{ whiteSpace: "nowrap" }}>{dayShort(u.at)}</td>
                    <td>
                      {VIA[u.via] || u.via}
                      {u.by ? <small className="mut">{` · ${u.by}`}</small> : null}
                    </td>
                    <td>{u.fileName || "—"}</td>
                    <td>{count(u.rows)}</td>
                    <td>{count(u.added)}</td>
                    <td>{count(u.updated)}</td>
                    <td>
                      {u.rejected ? (
                        <button type="button" className="link" onClick={() => setOpen(open === u.id ? "" : u.id)}>
                          {count(u.rejected)} {open === u.id ? "(hide)" : "(show)"}
                        </button>
                      ) : (
                        "0"
                      )}
                    </td>
                  </tr>
                  {open === u.id ? (
                    <tr>
                      <td colSpan={7} style={{ background: "#FCFCFD" }}>
                        <ul style={{ margin: 0, paddingLeft: 18 }}>
                          {u.rejectedRows.map((r, i) => (
                            <li key={i}>
                              Row {r.row}
                              {r.plate ? ` (${r.plate})` : ""}: {r.reason}
                            </li>
                          ))}
                          {u.rejected > u.rejectedRows.length ? <li className="mut">and {count(u.rejected - u.rejectedRows.length)} more</li> : null}
                        </ul>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}

function AddDialog({ onClose, onDone }) {
  const [f, setF] = useState(NEW_CAR);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setF((v) => ({ ...v, [key]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.addCar(f);
      onDone();
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Add a car"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn g" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="add-car" className="btn" disabled={busy || f.plate.trim().length < 2}>
            {busy ? "Saving…" : "Add the car"}
          </button>
        </>
      }
    >
      <form id="add-car" onSubmit={save}>
        <div className="grid2">
          <Field label="Plate number">
            <input className="inp big" value={f.plate} onChange={set("plate")} autoFocus />
          </Field>
          <Field label={t("policyNumber")}>
            <input className="inp" value={f.policyNumber} onChange={set("policyNumber")} />
          </Field>
          <Field label={t("holder")}>
            <input className="inp" value={f.holderName} onChange={set("holderName")} />
          </Field>
          <Field label="Phone">
            <input className="inp" value={f.holderPhone} onChange={set("holderPhone")} inputMode="tel" />
          </Field>
          <Field label="Make">
            <input className="inp" value={f.make} onChange={set("make")} />
          </Field>
          <Field label="Model and year">
            <div className="row" style={{ flexWrap: "nowrap" }}>
              <input className="inp" value={f.model} onChange={set("model")} />
              <input className="inp" value={f.year} onChange={set("year")} inputMode="numeric" placeholder="Year" style={{ width: 90 }} />
            </div>
          </Field>
          <Field label="Cover starts">
            <input className="inp" type="date" value={f.coverStart} onChange={set("coverStart")} />
          </Field>
          <Field label="Cover ends">
            <input className="inp" type="date" value={f.coverEnd} onChange={set("coverEnd")} />
          </Field>
          <Field label="Plan (optional)">
            <input className="inp" value={f.plan} onChange={set("plan")} placeholder="As Sanad RSA named it, e.g. Gold" />
          </Field>
        </div>
        <div className="mut" style={{ marginTop: 12 }}>
          Leave the dates empty to use your contract's dates. A plate already on the list is updated.
        </div>
        <Note>{error}</Note>
      </form>
    </Dialog>
  );
}

export default function Cars({ session }) {
  const navigate = useNavigate();
  const [show, setShow] = useState("all");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState("");
  const [working, setWorking] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(typed.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [typed]);

  const load = useCallback(
    () =>
      api
        .cars({ q, show, page, limit: 25 })
        .then((d) => {
          setData(d);
          setError("");
        })
        .catch((err) => setError(err.message)),
    [q, show, page]
  );

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (car) => {
    const off = car.status.key !== "off";
    if (off && !window.confirm(`Take ${plateOrVin(car)} off cover from now? Its past cases stay on your records.`)) return;
    setWorking(car.id);
    try {
      await (off ? api.cancelCar(car.id) : api.restoreCar(car.id));
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking("");
    }
  };

  // The QR stickers of the cars on this page, of one car, or of every car without one.
  const print = async (body) => {
    setWorking("stickers");
    setError("");
    try {
      navigate("/cars/stickers", { state: await api.makeStickers(body) });
    } catch (err) {
      setError(err.message);
      setWorking("");
    }
  };
  const onCover = (c) => ["on", "ending", "used"].includes(c.status.key);
  const pageCars = (data?.cars || []).filter(onCover);
  // The demo has no stickers: its cars are made up.
  const stickers = !session?.demo && (session?.rights || []).includes("cars.manage");

  const s = data?.summary;
  const filtered = q || show !== "all";
  return (
    <>
      <div className="hd">
        <div>
          <h1>{t("coveredCars")}</h1>
          <div className="sub">
            {isDealer()
              ? "A job for one of these cars is your case, and the owner is not charged for the visit."
              : "A job for one of these plates is your case, and the driver is not charged for the visit."}
          </div>
        </div>
        <div className="row">
          {isDealer() ? (
            <Link className="btn g" to="/enrol">
              <Icon name="plus" /> Enrol at handover
            </Link>
          ) : null}
          <button type="button" className="btn g" onClick={() => api.downloadCars().catch((e) => setError(e.message))}>
            <Icon name="down" /> Download list
          </button>
          <button type="button" className="btn g" onClick={() => setDialog("uploads")}>
            <Icon name="list" /> Uploads
          </button>
          <button type="button" className="btn g" onClick={() => setDialog("add")}>
            <Icon name="plus" /> Add a car
          </button>
          <button type="button" className="btn" onClick={() => setDialog("upload")}>
            <Icon name="up" /> Upload a list
          </button>
        </div>
      </div>

      <div className="tiles">
        <Tile label="On cover today" value={s ? count(s.on_cover) : "—"} note="" />
        <Tile
          label="Added this month"
          value={s ? count(s.added_this_month) : "—"}
          note={s?.last_change_at ? `Last change ${dayShort(s.last_change_at)}` : ""}
        />
        <Tile label="Ending within 30 days" value={s ? count(s.ending_soon) : "—"} note="" />
        <Tile
          label="Used every visit"
          value={s ? count(s.no_visits_left) : "—"}
          note={data && data.visitLimit == null ? "Your contract has no visit limit" : ""}
        />
      </div>

      <div className="card" style={{ overflow: "hidden" }}>
        <div className="card-hd">
          <span className="ct">{data ? `${count(data.total)} ${data.total === 1 ? "car" : "cars"}` : "Cars"}</span>
          <div className="row">
            <select
              className="inp"
              style={{ width: 210 }}
              value={show}
              onChange={(e) => {
                setShow(e.target.value);
                setPage(1);
              }}
              aria-label="Which cars"
            >
              {SHOW.map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
            {stickers ? (
              <select
                className="inp"
                style={{ width: 190 }}
                value=""
                disabled={working === "stickers"}
                onChange={(e) => (e.target.value === "page" ? print({ ids: pageCars.map((c) => c.id) }) : print({ without: true }))}
                aria-label="Print QR stickers"
              >
                <option value="">Print QR stickers</option>
                {pageCars.length ? <option value="page">The cars on this page</option> : null}
                <option value="without">Cars without a sticker</option>
              </select>
            ) : null}
            <div className="search" style={{ width: 300 }}>
              <Icon name="search" />
              <input className="inp" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("carsSearch")} />
            </div>
          </div>
        </div>
        <Note>{error}</Note>
        {!data ? (
          <Loading />
        ) : data.cars.length === 0 ? (
          <Empty title={filtered ? "No car found" : "No covered car yet"}>
            {filtered ? "Nothing matches what you chose." : t("carsEmpty")}
          </Empty>
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Plate</th>
                  <th>{t("policy")}</th>
                  <th>{t("holderAndCar")}</th>
                  <th>Plan</th>
                  <th>Cover dates</th>
                  <th>Visits used</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.cars.map((c) => (
                  <tr key={c.id}>
                    <td className="plate">{plateOrVin(c)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{c.policyNumber || "—"}</td>
                    <td>
                      {c.holderName || "—"}
                      <br />
                      <small>{[c.car, c.branch?.name].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td>{c.plan?.name || <span className="mut">Account's cover</span>}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {coverDay(c.coverStart)} – {coverDay(c.coverEnd)}
                    </td>
                    <td>
                      <Used used={c.visits} limit={c.visitLimit !== undefined ? c.visitLimit : data.visitLimit} />
                    </td>
                    <td>
                      <Pill kind={STATUS_PILL[c.status.key] || "acc"}>{c.status.text}</Pill>
                    </td>
                    <td className="r car-acts">
                      {c.status.key === "on" || c.status.key === "ending" ? (
                        <Link className="link" to={`/open?plate=${encodeURIComponent(c.plate || c.vinNumber || "")}`}>
                          Open a case
                        </Link>
                      ) : null}
                      {stickers && onCover(c) ? (
                        <button
                          type="button"
                          className="link"
                          disabled={working === "stickers"}
                          onClick={() => print({ ids: [c.id] })}
                        >
                          QR sticker
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="link"
                        style={{ color: "var(--muted)" }}
                        disabled={working === c.id}
                        onClick={() => toggle(c)}
                      >
                        {c.status.key === "off" ? "Put back on cover" : "Take off cover"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data ? <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} noun="cars" /> : null}
      </div>

      {dialog === "upload" ? <UploadDialog onClose={() => setDialog("")} onDone={load} /> : null}
      {dialog === "add" ? <AddDialog onClose={() => setDialog("")} onDone={load} /> : null}
      {dialog === "uploads" ? <UploadsDialog onClose={() => setDialog("")} /> : null}
    </>
  );
}
