import React, { useState } from "react";
import { get } from "../api.js";
import { ROLE_NAMES } from "../auth.jsx";
import { Empty, Loaded, Panel, fmtTime, useLoad } from "./ui.jsx";

// The record of who did what: for the whole country, or for one staff file.

const actionText = (action) => {
  const words = String(action || "").replace(/[._]/g, " ");
  return words ? words[0].toUpperCase() + words.slice(1) : "";
};

const detailText = (detail) => {
  if (!detail || typeof detail !== "object") return "";
  return Object.entries(detail)
    .filter(([, value]) => value !== null && value !== undefined && value !== "" && typeof value !== "object")
    .map(([key, value]) => `${key.replace(/_/g, " ")}: ${value}`)
    .join(" · ");
};

function Activity({ employeeId = "", timezone, title = "Who did what" }) {
  const [page, setPage] = useState(1);
  const state = useLoad(
    () => get(`/audit?page=${page}${employeeId ? `&employee_id=${employeeId}` : ""}`),
    [page, employeeId]
  );
  return (
    <Panel title={title} pad={false}>
      <Loaded state={state}>
        {({ rows, pages, total }) =>
          rows.length ? (
            <>
              <div className="hr-table-wrap">
                <table className="hr-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Who</th>
                      <th>What</th>
                      <th>About</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td className="hr-num">{fmtTime(row.at, timezone)}</td>
                        <td>
                          <span className="hr-strong">{row.who}</span>
                          <span className="hr-sub">{ROLE_NAMES[row.role] || row.role}</span>
                        </td>
                        <td>{actionText(row.action)}</td>
                        <td>
                          {row.subject}
                          <span className="hr-sub">{detailText(row.detail)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="hr-table-foot">
                <span>
                  Page {page} of {pages} · {total.toLocaleString("en-US")} entries
                </span>
                <span className="hr-row-actions">
                  <button type="button" className="settlement-secondary-btn hr-btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Newer
                  </button>
                  <button type="button" className="settlement-secondary-btn hr-btn-sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    Older
                  </button>
                </span>
              </div>
            </>
          ) : (
            <Empty>Nothing recorded yet.</Empty>
          )
        }
      </Loaded>
    </Panel>
  );
}

export default Activity;
