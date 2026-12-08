import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useGetAdminPackageSalesQuery } from "../../store/packageSalesApi";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { usePageVisible } from "../../hooks/usePageVisible";
import { ConfirmFawranDialog, RejectFawranDialog } from "./PackageSaleDialogs.jsx";
import {
  METHOD_KEYS,
  SALE_METHODS,
  SALE_STATUSES,
  STALE_SALE_MESSAGE,
  STATUS_KEYS,
  carLine,
  currentMonth,
  durationLabel,
  methodLabel,
  money,
  monthLabel,
  referenceLine,
  soldAt,
  statusInfo,
  timeAgo,
} from "./packageSaleUi";
import "../MoneyRequests/MoneyRequests.css";
import "./PackageSales.css";

/**
 * Packages technicians sold from their app (owner, 6–7 Dec 2026), as the
 * finance portal lists them. A full admin can confirm a Fawran transfer here
 * too, like money requests.
 */

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const FILTER_KEYS = ["q", "technician", "method", "status"];

function errorText(error) {
  if (error?.status === 401 || error?.status === 403) return "Full admin access is required.";
  return error?.data?.message || "Could not load the package sales. Try again.";
}

function SoldOn({ sale, now }) {
  const at = soldAt(sale.created_at);
  return (
    <td data-label="Sold on">
      <div className="amr-strong amr-nowrap">{at.date}</div>
      <div className="amr-sub amr-nowrap">
        {at.time}
        {at.time ? " · " : ""}
        {timeAgo(sale.created_at, now)}
      </div>
    </td>
  );
}

function SaleCell({ sale }) {
  return (
    <td data-label="Sale">
      <div className="amr-strong amr-nowrap">{sale.number || "—"}</div>
      {sale.job?.id ? (
        <div className="amr-sub amr-nowrap">
          Job{" "}
          <Link to={`/jobs/${sale.job.id}`} className="amr-link">
            {sale.job.reference || "open"}
          </Link>
        </div>
      ) : null}
    </td>
  );
}

function CustomerCell({ sale }) {
  return (
    <td data-label="Customer">
      <div className="amr-strong">{sale.customer?.name || "—"}</div>
      {sale.customer?.phone ? <div className="amr-sub amr-nowrap">{sale.customer.phone}</div> : null}
      {carLine(sale) ? <div className="amr-sub">{carLine(sale)}</div> : null}
      {sale.customer && sale.customer.has_app === false ? <div className="amr-sub aps-noapp">No app yet</div> : null}
    </td>
  );
}

function PackageCell({ sale }) {
  const until = sale.valid_until ? soldAt(sale.valid_until).date : "";
  return (
    <td data-label="Package">
      <div className="amr-strong">{sale.plan?.name || "—"}</div>
      <div className="amr-sub">
        {durationLabel(sale.duration_months)}
        {sale.status === "paid" && until ? ` · ${sale.package_status === "expired" ? "ended" : "until"} ${until}` : ""}
      </div>
    </td>
  );
}

function StatusCell({ sale, now }) {
  const info = statusInfo(sale);
  const finance = sale.finance || {};
  let detail = null;
  if (sale.status === "paid" && sale.method === "fawran" && finance.by_name) {
    detail = (
      <div className="amr-sub">
        Confirmed by {finance.by_name}
        {finance.at ? `, ${timeAgo(finance.at, now)}` : ""}
      </div>
    );
  } else if (sale.status === "paid" && sale.method === "cash") {
    detail = <div className="amr-sub">{sale.settlement_id ? "In a settlement" : "Goes into the next settlement"}</div>;
  } else if (sale.status === "not_received") {
    detail = (
      <>
        {finance.note ? <div className="amr-reason">{finance.note}</div> : null}
        {finance.by_name ? <div className="amr-sub">by {finance.by_name}</div> : null}
      </>
    );
  } else if (sale.status === "refunding") {
    detail = <div className="amr-sub">The car already had a package of this kind. The money goes back to the customer.</div>;
  }
  return (
    <td data-label="Status">
      <span className={`amr-pill amr-pill--${info.tone}`}>{info.label}</span>
      {detail}
    </td>
  );
}

/** Fawran sales waiting for the money to be confirmed, whatever their month. */
function WaitingFawran({ sales, now, onAction }) {
  if (!sales.length) return null;
  const total = sales.reduce((sum, sale) => sum + (Number(sale.price) || 0), 0);
  return (
    <section className="amr-card aps-section aps-waiting" aria-labelledby="aps-waiting-title">
      <div className="aps-section-head">
        <div>
          <h2 id="aps-waiting-title" className="aps-section-title">
            Fawran to confirm <span className="amr-tab-count hot">{sales.length}</span>
          </h2>
          <p className="amr-subtitle">
            Check the company&apos;s Fawran account for each sale number and amount. The package goes on when it is
            confirmed, here or in the finance portal.
          </p>
        </div>
        <strong className="aps-section-total">{money(total, sales[0]?.currency)}</strong>
      </div>
      <div className="amr-table-wrap">
        <table className="amr-table responsive-table">
          <thead>
            <tr>
              <th>Sold on</th>
              <th>Sale</th>
              <th>Technician</th>
              <th>Customer</th>
              <th>Package</th>
              <th className="amr-num">Amount</th>
              <th className="amr-action-head">Action</th>
            </tr>
          </thead>
          <tbody>
            {sales.map((sale) => (
              <tr key={sale.id}>
                <SoldOn sale={sale} now={now} />
                <SaleCell sale={sale} />
                <td data-label="Technician">
                  <div className="amr-strong">{sale.sold_by?.name || "—"}</div>
                </td>
                <CustomerCell sale={sale} />
                <PackageCell sale={sale} />
                <td className="amr-amount" data-label="Amount">
                  <strong>{money(sale.price, sale.currency)}</strong>
                </td>
                <td className="amr-action-cell" data-label="Action">
                  <div className="amr-actions">
                    <button
                      type="button"
                      className="amr-act-btn amr-act-btn--ghost"
                      onClick={() => onAction("reject", sale)}
                    >
                      Not received
                    </button>
                    <button type="button" className="amr-act-btn" onClick={() => onAction("confirm", sale)}>
                      Confirm received
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The month's money by how it was paid. A card filters the list below. */
function MonthCards({ totals, month, method, onMethod }) {
  if (!totals) return null;
  const c = totals.currency;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const problems = [
    totals.not_received ? `${totals.not_received} not received` : "",
    totals.refunding ? `${totals.refunding} to refund` : "",
  ].filter(Boolean);
  const cards = [
    {
      key: "",
      label: `Sold in ${monthLabel(month, { short: true })}`,
      value: money(totals.amount, c),
      lines: [plural(totals.sold, "package"), problems.join(" · ")],
      tone: "",
    },
    {
      key: "cash",
      label: "Cash",
      value: money(totals.cash_amount, c),
      lines: [plural(totals.cash, "sale"), "Handed in with the settlement"],
      tone: "green",
    },
    {
      key: "card",
      label: "Card machine",
      value: money(totals.card_amount, c),
      lines: [plural(totals.card, "sale")],
      tone: "purple",
    },
    {
      key: "fawran",
      label: "Fawran",
      value: money(totals.fawran_amount, c),
      lines: [
        `${plural(totals.fawran, "sale")} confirmed`,
        totals.fawran_waiting ? `${totals.fawran_waiting} waiting · ${money(totals.fawran_waiting_amount, c)}` : "",
      ],
      tone: totals.fawran_waiting ? "amber" : "blue",
    },
  ];
  return (
    <div className="amr-summary-cards" aria-label={`${monthLabel(month)} by payment`}>
      {cards.map((card) => (
        <button
          key={card.key || "all"}
          type="button"
          className={`amr-summary-card${card.tone ? ` amr-summary-card--${card.tone}` : ""}${method === card.key ? " active" : ""}`}
          aria-pressed={method === card.key}
          onClick={() => onMethod(card.key)}
        >
          <span className="amr-summary-label">{card.label}</span>
          <strong className="amr-summary-value">{card.value}</strong>
          {card.lines.filter(Boolean).map((line) => (
            <span key={line} className="amr-summary-line">
              {line}
            </span>
          ))}
        </button>
      ))}
    </div>
  );
}

/** A row per technician. A name filters the list to that technician. */
function ByTechnician({ rows, currency, month, technicianId, onPick }) {
  return (
    <section className="amr-card aps-section" aria-labelledby="aps-bytech-title">
      <div className="aps-section-head">
        <div>
          <h2 id="aps-bytech-title" className="aps-section-title">
            By technician
          </h2>
          <p className="amr-subtitle">Paid sales in {monthLabel(month)}. Pick a technician to see only their sales.</p>
        </div>
      </div>
      <div className="amr-table-wrap">
        <table className="amr-table responsive-table">
          <thead>
            <tr>
              <th>Technician</th>
              <th className="amr-num">Sold</th>
              <th className="amr-num">Cash</th>
              <th className="amr-num">Card machine</th>
              <th className="amr-num">Fawran</th>
              <th className="amr-num">Fawran waiting</th>
              <th className="amr-num">Cash to hand in</th>
              <th className="amr-num">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="amr-empty">
                  No packages sold in {monthLabel(month)} yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const active = Boolean(technicianId) && technicianId === row.technician_id;
                return (
                  <tr key={row.technician_id || row.name} className={active ? "aps-picked" : ""}>
                    <td data-label="Technician">
                      <button
                        type="button"
                        className="aps-pick-btn"
                        aria-pressed={active}
                        onClick={() => onPick(active ? "" : row.technician_id)}
                      >
                        {row.name}
                      </button>
                    </td>
                    <td className="amr-num" data-label="Sold">
                      {row.sold}
                    </td>
                    <td className="amr-num" data-label="Cash">
                      {row.cash}
                    </td>
                    <td className="amr-num" data-label="Card machine">
                      {row.card}
                    </td>
                    <td className="amr-num" data-label="Fawran">
                      {row.fawran}
                    </td>
                    <td className={`amr-num${row.fawran_waiting ? " amr-warn" : ""}`} data-label="Fawran waiting">
                      {row.fawran_waiting}
                    </td>
                    <td className="amr-num" data-label="Cash to hand in">
                      {money(row.cash_total, currency)}
                    </td>
                    <td className="amr-num" data-label="Total">
                      <strong>{money(row.total, currency)}</strong>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Filters({ searchText, onSearchText, technicianId, technicians, method, status, onChange, onClear, active }) {
  return (
    <div className="amr-filters" role="search" aria-label="Filter package sales">
      <div className="amr-filter amr-filter--search">
        <label htmlFor="aps-filter-search">Search</label>
        <input
          id="aps-filter-search"
          type="search"
          placeholder="Sale number, customer, phone or plate"
          value={searchText}
          maxLength={64}
          onChange={(event) => onSearchText(event.target.value)}
        />
      </div>
      <div className="amr-filter">
        <label htmlFor="aps-filter-tech">Technician</label>
        <select id="aps-filter-tech" value={technicianId} onChange={(event) => onChange({ technician: event.target.value })}>
          <option value="">Every technician</option>
          {technicians.map((tech) => (
            <option key={tech._id} value={tech._id}>
              {tech.name || "Technician"}
            </option>
          ))}
        </select>
      </div>
      <div className="amr-filter">
        <label htmlFor="aps-filter-method">Paid by</label>
        <select id="aps-filter-method" value={method} onChange={(event) => onChange({ method: event.target.value })}>
          <option value="">Every way</option>
          {SALE_METHODS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      <div className="amr-filter">
        <label htmlFor="aps-filter-status">Status</label>
        <select id="aps-filter-status" value={status} onChange={(event) => onChange({ status: event.target.value })}>
          <option value="">Every status</option>
          {SALE_STATUSES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      <button type="button" className="amr-filter-clear" disabled={!active} onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

function PackageSales() {
  const [params, setParams] = useSearchParams();
  const thisMonth = currentMonth();
  const askedMonth = params.get("month") || "";
  const month = MONTH_RE.test(askedMonth) && askedMonth <= thisMonth ? askedMonth : thisMonth;
  const q = params.get("q") || "";
  const technicianId = /^[a-f0-9]{24}$/i.test(params.get("technician") || "") ? params.get("technician") : "";
  const method = METHOD_KEYS.includes(params.get("method")) ? params.get("method") : "";
  const status = STATUS_KEYS.includes(params.get("status")) ? params.get("status") : "";
  const filtering = Boolean(q || technicianId || method || status);
  const [searchText, setSearchText] = useState(q);
  const typedSearch = useDebouncedValue(searchText.trim(), 400);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const pageVisible = usePageVisible();

  const { data, isLoading, isFetching, error, refetch } = useGetAdminPackageSalesQuery(
    { month, technicianId, method, status, search: q },
    // Finance may confirm a transfer while this page is open.
    { pollingInterval: pageVisible ? 60000 : 0 }
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const changeParams = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };

  const clearFilters = () => {
    setSearchText("");
    const next = new URLSearchParams(params);
    FILTER_KEYS.forEach((key) => next.delete(key));
    setParams(next, { replace: true });
  };

  // The search box goes into the address once typing pauses.
  useEffect(() => {
    if (typedSearch === q) return;
    changeParams({ q: typedSearch });
  }, [typedSearch]);
  // Back and forward in the browser bring their own search with them.
  useEffect(() => {
    if (q !== typedSearch) setSearchText(q);
  }, [q]);

  const closeDialog = (result) => {
    setDialog(null);
    if (!result) return;
    if (result.stale) {
      setNotice({ kind: "error", text: STALE_SALE_MESSAGE });
      refetch();
      return;
    }
    if (result.message) setNotice({ kind: result.kind || "ok", text: result.message });
  };

  const sales = data?.sales || [];
  const waiting = data?.waiting_fawran || [];
  const totals = data?.totals;
  const currency = totals?.currency;
  const shownAmount = sales
    .filter((sale) => sale.status === "paid")
    .reduce((sum, sale) => sum + (Number(sale.price) || 0), 0);

  return (
    <div className="amr-page aps-page">
      <div className="amr-header">
        <div>
          <h1 className="amr-title">Package sales</h1>
          <p className="amr-subtitle">
            Packages technicians sold from their app, paid in cash, on the card machine or by Fawran.
          </p>
        </div>
        <div className="amr-filter aps-month">
          <label htmlFor="aps-month">Month</label>
          <input
            id="aps-month"
            type="month"
            value={month}
            max={thisMonth}
            onChange={(event) => changeParams({ month: event.target.value === thisMonth ? "" : event.target.value })}
          />
        </div>
      </div>

      {error ? <p className="amr-error">{errorText(error)}</p> : null}
      {notice ? (
        <p className={notice.kind === "ok" ? "amr-notice" : "amr-error"} role="status">
          {notice.text}
          <button type="button" className="amr-notice-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </p>
      ) : null}

      <WaitingFawran
        sales={waiting}
        now={now}
        onAction={(kind, sale) => {
          setNotice(null);
          setDialog({ kind, sale });
        }}
      />

      <MonthCards totals={totals} month={month} method={method} onMethod={(key) => changeParams({ method: key })} />

      {data ? (
        <ByTechnician
          rows={data.by_technician || []}
          currency={currency}
          month={month}
          technicianId={technicianId}
          onPick={(id) => changeParams({ technician: id })}
        />
      ) : null}

      <h2 className="aps-section-title aps-list-title">Every sale in {monthLabel(month)}</h2>
      <Filters
        searchText={searchText}
        onSearchText={setSearchText}
        technicianId={technicianId}
        technicians={data?.technicians || []}
        method={method}
        status={status}
        onChange={changeParams}
        onClear={clearFilters}
        active={filtering || Boolean(searchText.trim())}
      />
      {data && !error ? (
        <p className="amr-sent-summary" aria-live="polite">
          <strong>
            {sales.length} sale{sales.length === 1 ? "" : "s"}
          </strong>
          {filtering ? (sales.length === 1 ? " matches" : " match") : ""}
          {" · "}
          <strong className="amr-num">{money(shownAmount, currency)}</strong> paid
          {data.truncated ? " · showing the newest 2,000" : ""}
        </p>
      ) : null}

      <div className={`amr-card${isFetching && !isLoading ? " amr-fetching" : ""}`}>
        <div className="amr-table-wrap">
          <table className="amr-table responsive-table">
            <thead>
              <tr>
                <th>Sold on</th>
                <th>Sale</th>
                <th>Technician</th>
                <th>Customer</th>
                <th>Package</th>
                <th>Paid by</th>
                <th className="amr-num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="amr-empty">
                    Loading…
                  </td>
                </tr>
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={8} className="amr-empty">
                    {error ? (
                      "—"
                    ) : filtering ? (
                      <>
                        No sales in {monthLabel(month)} match these filters.{" "}
                        <button type="button" className="amr-link-btn" onClick={clearFilters}>
                          Clear the filters
                        </button>
                      </>
                    ) : (
                      `No packages sold in ${monthLabel(month)}.`
                    )}
                  </td>
                </tr>
              ) : (
                sales.map((sale) => (
                  <tr key={sale.id}>
                    <SoldOn sale={sale} now={now} />
                    <SaleCell sale={sale} />
                    <td data-label="Technician">
                      <div className="amr-strong">{sale.sold_by?.name || "—"}</div>
                    </td>
                    <CustomerCell sale={sale} />
                    <PackageCell sale={sale} />
                    <td data-label="Paid by">
                      <span className={`amr-method-pill amr-method-pill--${sale.method || "none"}`}>
                        {methodLabel(sale)}
                      </span>
                      {referenceLine(sale) ? <div className="amr-sub amr-nowrap">{referenceLine(sale)}</div> : null}
                    </td>
                    <td className="amr-amount" data-label="Amount">
                      <strong>{money(sale.price, sale.currency)}</strong>
                    </td>
                    <StatusCell sale={sale} now={now} />
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {dialog?.kind === "confirm" ? <ConfirmFawranDialog sale={dialog.sale} onClose={closeDialog} /> : null}
      {dialog?.kind === "reject" ? <RejectFawranDialog sale={dialog.sale} onClose={closeDialog} /> : null}
    </div>
  );
}

export default PackageSales;
