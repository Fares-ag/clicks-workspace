import { useEffect, useState } from "react";
import { api } from "../api.js";
import { Empty, Loading, Note, Tile } from "../components/Bits.jsx";
import { count, money, monthName } from "../format.js";

// A dealership's Won back report (D1, 22 Dec 2026): of the cars towed to its
// service centres in a month, how many were received, how many got a repair
// order, what the orders were worth, and how many owners who had stopped
// servicing with the dealership came back. By centre; After-sales see their
// own centre.

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export default function WonBack() {
  const [month, setMonth] = useState(thisMonth);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(month)) return undefined;
    let live = true;
    setData(null);
    api
      .wonBack(month)
      .then((d) => {
        if (!live) return;
        setData(d);
        setError("");
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [month]);

  const t = data?.total;
  return (
    <>
      <div className="row no-print" style={{ justifyContent: "flex-end", marginBottom: 16 }}>
        <label className="row" style={{ gap: 8 }}>
          <span className="mut">Month</span>
          <input className="inp" type="month" value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value)} style={{ width: 170 }} />
        </label>
      </div>
      <Note>{error}</Note>
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="tiles">
            <Tile label="Cars towed to you" value={t.tows} note={t.received ? `${count(t.received)} received so far` : ""} />
            <Tile label="Repair orders" value={t.orders} note={t.tows ? `${t.order_rate}% of the tows` : ""} />
            <Tile label="Repair work" value={money(t.value)} note={t.orders ? `Average ${money(t.average_order)} an order` : "Before tax"} />
            <Tile label="Owners won back" value={t.lapsed} note="Had stopped servicing with you" />
          </div>
          <div className="card" style={{ overflow: "hidden" }}>
            <div className="card-hd ct">{`By service centre, ${monthName(month)}`}</div>
            {data.centres.length === 0 ? (
              <Empty title="No car towed to you this month">A tow to one of your service centres shows here, with its repair order once After-sales open one.</Empty>
            ) : (
              <div className="scroll-x">
                <table>
                  <thead>
                    <tr>
                      <th>Service centre</th>
                      <th>Towed</th>
                      <th>Received</th>
                      <th>Repair orders</th>
                      <th>Order rate</th>
                      <th>Value</th>
                      <th>Paid</th>
                      <th>Warranty</th>
                      <th>Goodwill</th>
                      <th>Won back</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.centres.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <strong>{c.name}</strong>
                        </td>
                        <td>{count(c.tows)}</td>
                        <td>{count(c.received)}</td>
                        <td>{count(c.orders)}</td>
                        <td>{c.tows ? `${c.order_rate}%` : "—"}</td>
                        <td>{money(c.value)}</td>
                        <td>{money(c.paid)}</td>
                        <td>{money(c.warranty)}</td>
                        <td>{money(c.goodwill)}</td>
                        <td>{count(c.lapsed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ padding: "12px 22px" }}>
              <small className="mut">
                Values are repair orders before tax, as After-sales enter them under Incoming. Cancelled tows are not counted.
              </small>
            </div>
          </div>
        </>
      )}
    </>
  );
}
