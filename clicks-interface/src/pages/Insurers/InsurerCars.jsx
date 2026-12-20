import React, { useState } from "react";
import {
  useCancelInsurerCarMutation,
  useGetInsurerCarsQuery,
  useImportInsurerCarsMutation,
  useRestoreInsurerCarMutation,
} from "../../store/insurersApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { coverDate } from "../../components/InsurerCover.jsx";
import { CAR_COLUMNS, CARS_PER_REQUEST, readCarsFile } from "./carsSheet";

const CARS_PER_PAGE = 25;

const SHOW_OPTIONS = [
  { value: "all", label: "All cars" },
  { value: "on", label: "On cover" },
  { value: "ending", label: "Ending within 30 days" },
  { value: "ended", label: "Cover ended" },
  { value: "off", label: "Taken off cover" },
];

/** One insurer's covered cars: search, and take a car off cover or put it back. */
export function CoveredCarsList({ insurerId }) {
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 400);
  const [show, setShow] = useState("all");
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState("");
  const [confirmOff, setConfirmOff] = useState(null);

  const { data, isLoading, isFetching, error } = useGetInsurerCarsQuery({
    insurerId,
    q,
    show,
    page,
    limit: CARS_PER_PAGE,
  });
  const [cancelCar, { isLoading: cancelling }] = useCancelInsurerCarMutation();
  const [restoreCar, { isLoading: restoring }] = useRestoreInsurerCarMutation();

  const cars = data?.cars || [];
  const total = data?.total || 0;
  const pages = data?.pages || 1;
  const visitLimit = data?.visitLimit;

  const takeOff = async () => {
    if (!confirmOff) return;
    setActionError("");
    try {
      await cancelCar({ insurerId, carId: confirmOff.id }).unwrap();
      setConfirmOff(null);
    } catch (err) {
      setActionError(err?.data?.message || "The car was not taken off cover.");
      setConfirmOff(null);
    }
  };

  const putBack = async (car) => {
    setActionError("");
    try {
      await restoreCar({ insurerId, carId: car.id }).unwrap();
    } catch (err) {
      setActionError(err?.data?.message || "The car was not put back on cover.");
    }
  };

  return (
    <section className="ins-card ins-card--flush ins-cars" aria-label="Covered cars list">
      <div className="ins-card-head">
        <h2 className="ins-card-title">Covered cars list</h2>
        <div className="ins-cars-tools">
          <input
            type="search"
            placeholder="Search plate, policy, name or phone"
            aria-label="Search covered cars"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="Which cars to show"
            value={show}
            onChange={(e) => {
              setShow(e.target.value);
              setPage(1);
            }}
          >
            {SHOW_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {actionError && (
        <div className="ins-error" style={{ margin: "0 24px 16px" }} role="alert">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <div className="ins-empty">Loading cars…</div>
      ) : error ? (
        <div className="ins-empty">{error?.data?.message || "The list could not be loaded."}</div>
      ) : cars.length === 0 ? (
        <div className="ins-empty">
          {q || show !== "all" ? "No cars match." : "No cars on the list yet. Upload a list to add them."}
        </div>
      ) : (
        <div className="ins-table-scroll">
          <table className="ins-table">
            <thead>
              <tr>
                <th>Plate</th>
                <th>Policy number</th>
                <th>Policyholder</th>
                <th>Car</th>
                <th>Cover</th>
                <th>Visits used</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {cars.map((car) => (
                <tr key={car.id}>
                  <td className="ins-strong">{car.plate}</td>
                  <td>{car.policyNumber || "—"}</td>
                  <td>
                    <div>{car.holderName || "—"}</div>
                    {car.holderPhone && <div className="ins-sub">{car.holderPhone}</div>}
                  </td>
                  <td>{car.car || "—"}</td>
                  <td>
                    <div>{coverDate(car.coverStart) || "—"}</div>
                    <div className="ins-sub">to {coverDate(car.coverEnd) || "—"}</div>
                  </td>
                  <td className="ins-number">
                    <div>
                      {car.visits ?? 0}
                      {visitLimit != null ? ` of ${visitLimit}` : ""}
                    </div>
                    {car.tows > 0 && (
                      <div className="ins-sub">
                        {car.tows} {car.tows === 1 ? "tow" : "tows"}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`ins-status ins-status--${car.status?.key || "on"}`}>
                      {car.status?.text || "—"}
                    </span>
                  </td>
                  <td>
                    {car.status?.key === "off" ? (
                      <button
                        type="button"
                        className="ins-small-btn"
                        onClick={() => putBack(car)}
                        disabled={restoring}
                      >
                        Put back on cover
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ins-small-btn"
                        onClick={() => {
                          setActionError("");
                          setConfirmOff(car);
                        }}
                        disabled={cancelling}
                      >
                        Take off cover
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 && (
        <div className="ins-pager">
          <span>
            Page {data?.page || page} of {pages} · {total.toLocaleString()} {total === 1 ? "car" : "cars"}
            {isFetching ? " · Loading…" : ""}
          </span>
          <div className="ins-pager-buttons">
            <button
              type="button"
              className="ins-small-btn"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || isFetching}
            >
              Previous
            </button>
            <button
              type="button"
              className="ins-small-btn"
              onClick={() => setPage((p) => Math.min(pages, p + 1))}
              disabled={page >= pages || isFetching}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {confirmOff && (
        <div className="biz-modal-backdrop" onClick={() => setConfirmOff(null)}>
          <div
            className="biz-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Take a car off cover"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="biz-section-title">Take {confirmOff.plate} off cover?</h2>
            <p className="ins-modal-text">
              From now, a job for this car is an ordinary paid job. Its past cases stay as they are,
              and the car can be put back on cover at any time.
            </p>
            <div className="biz-actions">
              <button type="button" className="biz-btn-primary" onClick={takeOff} disabled={cancelling}>
                {cancelling ? "Taking off…" : "Take off cover"}
              </button>
              <button type="button" className="biz-btn-secondary" onClick={() => setConfirmOff(null)}>
                Keep on cover
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Upload a list of covered cars. The Excel or CSV file is read in this
 * browser; the rows are sent 1000 at a time, and the answer says how many
 * were added, how many updated, and which rows were refused and why.
 */
export function UploadCarsModal({ insurer, onClose }) {
  const [importCars] = useImportInsurerCarsMutation();
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState(null);
  const [parseError, setParseError] = useState("");
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(0);
  const [result, setResult] = useState(null);

  const rows = parsed?.rows || [];
  const hasContractDates = Boolean(insurer.contractStart && insurer.contractEnd);

  const close = () => {
    if (sending) return;
    onClose();
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    // The same file can be chosen again after it was corrected.
    e.target.value = "";
    setParsed(null);
    setParseError("");
    setResult(null);
    setFileName("");
    if (!file) return;

    const name = file.name.toLowerCase();
    if (![".xlsx", ".xls", ".csv"].some((ending) => name.endsWith(ending))) {
      setParseError("Choose an Excel file (.xlsx) or a CSV file.");
      return;
    }
    setReading(true);
    try {
      const read = await readCarsFile(file);
      setFileName(file.name);
      setParsed(read);
    } catch (err) {
      setParseError(err?.message || "The file could not be read.");
    } finally {
      setReading(false);
    }
  };

  const handleUpload = async () => {
    if (!rows.length || sending) return;
    setSending(true);
    setSent(0);
    let added = 0;
    let updated = 0;
    let done = 0;
    let failure = "";
    const rejected = [];
    for (let start = 0; start < rows.length; start += CARS_PER_REQUEST) {
      const chunk = rows.slice(start, start + CARS_PER_REQUEST);
      try {
        const answer = await importCars({ insurerId: insurer.id, rows: chunk }).unwrap();
        added += Number(answer?.added) || 0;
        updated += Number(answer?.updated) || 0;
        for (const refused of answer?.rejected || []) {
          // The server counts rows inside this request; the file's own row is shown.
          const index = start + (Number(refused.row) || 1) - 1;
          rejected.push({
            line: parsed.lines[index] ?? index + 2,
            plate: refused.plate || "",
            reason: refused.reason || "Not accepted",
          });
        }
        done = start + chunk.length;
        setSent(done);
      } catch (err) {
        failure = err?.data?.message || "The upload stopped: the server did not answer.";
        break;
      }
    }
    setResult({ added, updated, rejected, failure, done, total: rows.length });
    setSending(false);
  };

  return (
    <div className="biz-modal-backdrop" onClick={close}>
      <div
        className="biz-modal ins-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ins-upload-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="biz-section-title" id="ins-upload-title">
          Upload a list of covered cars
        </h2>

        {!result && (
          <>
            <p className="ins-modal-text">
              Choose an Excel or CSV file for {insurer.name}. Its first row holds the headings.
              Only “Plate” is a must; the other columns are used when they are there:
            </p>
            <ul className="ins-columns">
              {CAR_COLUMNS.map((column) => (
                <li key={column}>{column}</li>
              ))}
            </ul>
            <p className="ins-modal-text">
              Dates are written as 2026-12-31 or 31/12/2026. A plate already on the list is updated,
              and put back on cover if it had been taken off.
            </p>

            <label className="ins-file">
              <input
                type="file"
                accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFile}
                disabled={reading || sending}
              />
              <span className="ins-outline-btn">{fileName ? "Choose another file" : "Choose file"}</span>
              <span className="ins-file-name">
                {reading
                  ? "Reading the file…"
                  : fileName
                    ? `${fileName}: ${rows.length.toLocaleString()} ${rows.length === 1 ? "car" : "cars"}`
                    : "No file chosen"}
              </span>
            </label>

            {parseError && (
              <div className="ins-error" role="alert">
                {parseError}
              </div>
            )}

            {parsed && parsed.missingDates && (
              <div className={hasContractDates ? "ins-warn" : "ins-error"} role="status">
                {hasContractDates
                  ? `The file has no “Cover starts” and “Cover ends” columns: each car takes the contract's dates, ${coverDate(insurer.contractStart)} to ${coverDate(insurer.contractEnd)}.`
                  : "The file has no “Cover starts” and “Cover ends” columns, and the contract has no dates yet. Add the two columns, or save the contract's dates first; cars with no dates are refused."}
              </div>
            )}

            {rows.length > 0 && (
              <div className="ins-rejected" style={{ marginBottom: 16 }}>
                <table className="ins-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Plate</th>
                      <th>Policy number</th>
                      <th>Policyholder</th>
                      <th>Cover starts</th>
                      <th>Cover ends</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((row, index) => (
                      <tr key={parsed.lines[index]}>
                        <td>{parsed.lines[index]}</td>
                        <td>{row.plate || "—"}</td>
                        <td>{row.policyNumber || "—"}</td>
                        <td>{row.holderName || "—"}</td>
                        <td>{row.coverStart || "—"}</td>
                        <td>{row.coverEnd || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rows.length > 5 && (
              <p className="ins-modal-text">
                The first 5 of {rows.length.toLocaleString()} cars are shown, to check the columns
                were read as meant.
              </p>
            )}

            {sending && (
              <p className="ins-modal-text" role="status">
                Sending… {sent.toLocaleString()} of {rows.length.toLocaleString()} cars sent. Keep
                this window open.
              </p>
            )}

            <div className="biz-actions">
              <button
                type="button"
                className="biz-btn-primary"
                onClick={handleUpload}
                disabled={!rows.length || sending || reading}
              >
                {sending
                  ? "Uploading…"
                  : rows.length
                    ? `Upload ${rows.length.toLocaleString()} ${rows.length === 1 ? "car" : "cars"}`
                    : "Upload"}
              </button>
              <button type="button" className="biz-btn-secondary" onClick={close} disabled={sending}>
                Cancel
              </button>
            </div>
          </>
        )}

        {result && (
          <>
            {result.failure && (
              <div className="ins-error" role="alert">
                {result.failure} {result.done.toLocaleString()} of {result.total.toLocaleString()}{" "}
                cars were sent before it stopped. The file can be uploaded again: cars already added
                are only updated.
              </div>
            )}
            <div className="ins-result-counts">
              <div className="ins-result-count">
                <strong>{result.added.toLocaleString()}</strong>
                <span>added</span>
              </div>
              <div className="ins-result-count">
                <strong>{result.updated.toLocaleString()}</strong>
                <span>updated</span>
              </div>
              <div className="ins-result-count">
                <strong>{result.rejected.length.toLocaleString()}</strong>
                <span>not accepted</span>
              </div>
            </div>

            {result.rejected.length > 0 && (
              <>
                <p className="ins-modal-text">
                  These rows were not accepted. Correct them in the file and upload it again.
                </p>
                <div className="ins-rejected">
                  <table className="ins-table">
                    <thead>
                      <tr>
                        <th>Row in the file</th>
                        <th>Plate</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.rejected.map((refused, index) => (
                        <tr key={`${refused.line}-${index}`}>
                          <td>{refused.line}</td>
                          <td>{refused.plate || "—"}</td>
                          <td>{refused.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div className="biz-actions">
              <button type="button" className="biz-btn-primary" onClick={close}>
                Done
              </button>
              <button
                type="button"
                className="biz-btn-secondary"
                onClick={() => {
                  setResult(null);
                  setParsed(null);
                  setFileName("");
                  setSent(0);
                }}
              >
                Upload another file
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
