import { useState } from "react";
import { Empty } from "./Bits.jsx";
import { coverDay, minutes, money, when } from "../format.js";

// What a dealership's Reports and Statement pages show beyond an insurer's
// (server: clicks-shared/services/dealerReports.js).

function Breakdown({ title, head, rows }) {
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <div className="card-hd ct">{title}</div>
      {rows.length === 0 ? (
        <Empty title="No case in these days" />
      ) : (
        <table>
          <thead>
            <tr>
              <th>{head}</th>
              <th>Cases</th>
              <th>Arrival time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{r.cases}</td>
                <td>{minutes(r.arrival_minutes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Reports: cases by showroom, brand, model and year, and cars whose cover ends soon. */
export function DealerReport({ d }) {
  const [all, setAll] = useState(false);
  if (!d) return null;
  const ending = all ? d.ending_soon : d.ending_soon.slice(0, 15);
  return (
    <>
      <div className="two" style={{ marginTop: 16 }}>
        <Breakdown title="By showroom" head="Showroom" rows={d.branches} />
        <Breakdown title="By brand" head="Brand" rows={d.brands} />
      </div>
      <div className="two" style={{ marginTop: 16 }}>
        <Breakdown title="By model" head="Model" rows={d.models} />
        <Breakdown title="By year" head="Year" rows={d.years} />
      </div>
      <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
        <div className="card-hd">
          <span className="ct">Cover ending in the next {d.ending_days} days</span>
          <span className="mut">
            {d.ending_soon_total} {d.ending_soon_total === 1 ? "car" : "cars"}
            {d.ending_soon.length > ending.length ? (
              <>
                {" · "}
                <button type="button" className="link no-print" onClick={() => setAll(true)}>
                  Show all
                </button>
              </>
            ) : null}
          </span>
        </div>
        {d.ending_soon.length === 0 ? (
          <Empty title="No car's cover ends in the next days" />
        ) : (
          <div className="scroll-x">
            <table>
              <thead>
                <tr>
                  <th>Plate or VIN</th>
                  <th>Car</th>
                  <th>Owner</th>
                  <th>Showroom</th>
                  <th>Plan</th>
                  <th>Cover ends</th>
                </tr>
              </thead>
              <tbody>
                {ending.map((c) => (
                  <tr key={c.id}>
                    <td className="plate">{c.plate || "—"}</td>
                    <td>{c.car || "—"}</td>
                    <td>
                      {c.holderName || "—"}
                      <br />
                      <small>{c.holderPhone}</small>
                    </td>
                    <td>{c.branch || "—"}</td>
                    <td>{c.plan || "—"}</td>
                    <td>
                      {coverDay(c.coverEnd)}
                      <br />
                      <small className="mut">{c.days_left <= 1 ? "Ends today" : `In ${c.days_left} days`}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/** Statement: the cars a Sanad driver moved in the month (hire cars taken out, repaired cars taken back). */
export function DealerStatementMoves({ s }) {
  if (!s?.moves?.length) return null;
  return (
    <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
      <div className="card-hd">
        <span className="ct">Cars moved by a Sanad driver</span>
        <span className="mut">{`${s.moves.length} ${s.moves.length === 1 ? "car" : "cars"}`}</span>
      </div>
      <div className="scroll-x">
        <table>
          <thead>
            <tr>
              <th>Case</th>
              <th>Delivered</th>
              <th>What</th>
              <th>Car</th>
              <th className="r">Amount</th>
            </tr>
          </thead>
          <tbody>
            {s.moves.map((m, i) => (
              <tr key={m.id || i}>
                <td>{m.caseNumber}</td>
                <td>{when(m.delivered_at)}</td>
                <td>{m.kind_text}</td>
                <td>
                  <span className="plate">{m.plate}</span> {m.car}
                </td>
                <td className="r">{money(m.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Statement: the cars enrolled in the month, one line each at its plan's price. */
export function DealerStatementCars({ s }) {
  const [all, setAll] = useState(false);
  if (!s || !Array.isArray(s.cars)) return null;
  const shown = all ? s.cars : s.cars.slice(0, 15);
  return (
    <div className="card" style={{ overflow: "hidden", marginTop: 16 }}>
      <div className="card-hd">
        <span className="ct">Cars enrolled this month</span>
        <span className="mut">
          {s.cars.length > shown.length ? (
            <>
              Showing {shown.length} of {s.cars.length} ·{" "}
              <button type="button" className="link no-print" onClick={() => setAll(true)}>
                Show all
              </button>
            </>
          ) : (
            `${s.cars.length} ${s.cars.length === 1 ? "car" : "cars"}`
          )}
        </span>
      </div>
      {s.cars.length === 0 ? (
        <Empty title="No car enrolled in this month" />
      ) : (
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>Plate or VIN</th>
                <th>Car</th>
                <th>Owner</th>
                <th>Invoice</th>
                <th>Enrolled</th>
                <th>Showroom</th>
                <th>Plan</th>
                <th className="r">Amount</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.id}>
                  <td className="plate">{c.plate || "—"}</td>
                  <td>{c.car || "—"}</td>
                  <td>{c.holderName || "—"}</td>
                  <td>{c.invoiceNumber || "—"}</td>
                  <td>{when(c.enrolled_at)}</td>
                  <td>{c.branch?.name || "—"}</td>
                  <td>{c.plan?.name || "No plan"}</td>
                  <td className="r">{money(c.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
