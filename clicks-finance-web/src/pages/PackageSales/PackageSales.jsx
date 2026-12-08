import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import PrimaryButton from "../../components/PrimaryButton.jsx";
import { useGetPackageSaleCountsQuery, useListPackageSalesQuery } from "../../store/packageSalesApi";
import { askedAt, money, timeAgo } from "../MoneyRequests/moneyRequestUi";
import { ConfirmFawranDialog, RejectFawranDialog } from "./PackageSaleDialogs.jsx";
import {
  METHOD_KEYS,
  SALE_METHODS,
  SALE_STATUSES,
  STALE_SALE_MESSAGE,
  STATUS_KEYS,
  carLine,
  currentMonth,
  dayLabel,
  durationLabel,
  methodLabel,
  monthLabel,
  referenceLine,
  statusInfo,
} from "./packageSaleUi";
import "../Settlements/Settlements.css";
import "../Money/Money.css";
import "../MoneyRequests/MoneyRequests.css";
import "./PackageSales.css";

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const FILTER_KEYS = ["q", "technician", "method", "status"];

function SoldOn({ sale, now }) {
  const at = askedAt(sale.created_at);
  return (
    <td data-label="Sold on">
      <div className="mr-strong mr-nowrap">{at.date}</div>
      <div className="mr-sub mr-nowrap">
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
      <div className="mr-strong mr-nowrap">{sale.number || "—"}</div>
      {sale.job?.id ? (
        <div className="mr-sub mr-nowrap">
          Job{" "}
          <Link to={`/jobs/${sale.job.id}`} className="money-link">
            {sale.job.reference || "open"}
          </Link>
        </div>
      ) : null}
    </td>
  );
}

function CustomerCell({ sale }) {
  return (
    <td data-label="Customer" className="ps-wide">
      <div className="mr-strong">{sale.customer?.name || "—"}</div>
      {sale.customer?.phone ? <div className="mr-sub mr-nowrap">{sale.customer.phone}</div> : null}
      {carLine(sale) ? <div className="mr-sub">{carLine(sale)}</div> : null}
      {sale.customer && sale.customer.has_app === false ? <div className="mr-sub ps-noapp">No app yet</div> : null}
    </td>
  );
}

function PackageCell({ sale }) {
  return (
    <td data-label="Package">
      <div className="mr-strong">{sale.plan?.name || "—"}</div>
      <div className="mr-sub">
        {durationLabel(sale.duration_months)}
        {sale.status === "paid" && sale.valid_until
          ? ` · ${sale.package_status === "expired" ? "ended" : "until"} ${dayLabel(sale.valid_until)}`
          : ""}
      </div>
    </td>
  );
}

function MethodCell({ sale }) {
  return (
    <td data-label="Paid by">
      <span className={`mr-method-pill mr-method-pill--${sale.method || "none"}`}>{methodLabel(sale)}</span>
      {referenceLine(sale) ? <div className="mr-sub mr-nowrap">{referenceLine(sale)}</div> : null}
    </td>
  );
}

/** The pill, then what happened: who confirmed, the settlement, the reason. */
function StatusCell({ sale, now }) {
  const info = statusInfo(sale);
  const finance = sale.finance || {};
  let detail = null;
  if (sale.status === "paid" && sale.method === "fawran" && finance.by_name) {
    detail = (
      <div className="mr-sub">
        Confirmed by {finance.by_name}
        {finance.at ? `, ${timeAgo(finance.at, now)}` : ""}
      </div>
    );
  } else if (sale.status === "paid" && sale.method === "cash") {
    detail = (
      <div className="mr-sub">
        {sale.settlement_id ? (
          <Link to={`/settlements/${sale.settlement_id}`} className="money-link">
            In a settlement
          </Link>
        ) : (
          "Goes into the next settlement"
        )}
      </div>
    );
  } else if (sale.status === "not_received") {
    detail = (
      <>
        {finance.note ? <div className="mr-reason">{finance.note}</div> : null}
        {finance.by_name ? <div className="mr-sub">by {finance.by_name}</div> : null}
      </>
    );
  } else if (sale.status === "refunding") {
    detail = <div className="mr-sub">The car already had a package of this kind. The money goes back to the customer.</div>;
  } else if (sale.status === "waiting_finance") {
    detail = <div className="mr-sub">Confirm it above once the money is in</div>;
  }
  return (
    <td data-label="Status" className="mr-outcome ps-wide">
      <span className={`ps-pill ps-pill--${info.tone}`}>{info.label}</span>
      {detail}
    </td>
  );
}

/**
 * Fawran sales waiting for finance, whatever month they were sold in: the
 * one thing on this page that needs doing.
 */
function WaitingFawran({ sales, now, onAction }) {
  if (!sales.length) return null;
  const total = sales.reduce((sum, sale) => sum + (Number(sale.price) || 0), 0);
  return (
    <section className="money-card mr-card ps-waiting" aria-labelledby="ps-waiting-title">
      <div className="ps-section-head">
        <div>
          <h2 id="ps-waiting-title" className="ps-section-title">
            Fawran to confirm <span className="mr-tab-count hot">{sales.length}</span>
          </h2>
          <p className="ps-section-sub">
            Check the company&apos;s Fawran account for each sale number and amount. The package goes on when you
            confirm.
          </p>
        </div>
        <strong className="ps-section-total">{money(total, sales[0]?.currency)}</strong>
      </div>
      <div className="money-table-wrap">
        <table className="money-table mr-table ps-table">
          <thead>
            <tr>
              <th>Sold on</th>
              <th>Sale</th>
              <th>Technician</th>
              <th>Customer</th>
              <th>Package</th>
              <th className="num">Amount</th>
              <th>
                <span className="mr-visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sales.map((sale) => (
              <tr key={sale.id}>
                <SoldOn sale={sale} now={now} />
                <SaleCell sale={sale} />
                <td data-label="Technician">
                  <div className="mr-strong">{sale.sold_by?.name || "—"}</div>
                </td>
                <CustomerCell sale={sale} />
                <PackageCell sale={sale} />
                <td className="mr-amount" data-label="Amount">
                  <strong>{money(sale.price, sale.currency)}</strong>
                </td>
                <td className="mr-action-cell">
                  <div className="mr-actions">
                    <button type="button" className="vendor-action-btn" onClick={() => onAction("reject", sale)}>
                      Not received
                    </button>
                    <PrimaryButton
                      height="32px"
                      style={{ minWidth: 0, padding: "0 14px" }}
                      onClick={() => onAction("confirm", sale)}
                    >
                      Confirm received
                    </PrimaryButton>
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
    <div className="mr-summary-cards" aria-label={`${monthLabel(month)} by payment`}>
      {cards.map((card) => (
        <button
          key={card.key || "all"}
          type="button"
          className={`mr-summary-card${card.tone ? ` mr-summary-card--${card.tone}` : ""}${method === card.key ? " active" : ""}`}
          aria-pressed={method === card.key}
          onClick={() => onMethod(card.key)}
        >
          <span className="mr-summary-label">{card.label}</span>
          <strong className="mr-summary-value">{card.value}</strong>
          {card.lines.filter(Boolean).map((line) => (
            <span key={line} className="mr-summary-line">
              {line}
            </span>
          ))}
        </button>
      ))}
    </div>
  );
}

/** A row per technician. A row filters the list to that technician. */
function ByTechnician({ rows, currency, month, technicianId, onPick }) {
  return (
    <section className="money-card mr-card" aria-labelledby="ps-bytech-title">
      <div className="ps-section-head">
        <div>
          <h2 id="ps-bytech-title" className="ps-section-title">
            By technician
          </h2>
          <p className="ps-section-sub">Paid sales in {monthLabel(month)}. Pick a technician to see only their sales.</p>
        </div>
      </div>
      <div className="money-table-wrap">
        <table className="money-table mr-table ps-table ps-bytech">
          <thead>
            <tr>
              <th>Technician</th>
              <th className="num">Sold</th>
              <th className="num">Cash</th>
              <th className="num">Card machine</th>
              <th className="num">Fawran</th>
              <th className="num">Fawran waiting</th>
              <th className="num">Cash to hand in</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="money-empty">
                  No packages sold in {monthLabel(month)} yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const active = technicianId && technicianId === row.technician_id;
                return (
                  <tr key={row.technician_id || row.name} className={`ps-pick${active ? " active" : ""}`}>
                    <td data-label="Technician" className="ps-wide">
                      <button
                        type="button"
                        className="ps-pick-btn"
                        aria-pressed={Boolean(active)}
                        onClick={() => onPick(active ? "" : row.technician_id)}
                      >
                        {row.name}
                      </button>
                    </td>
                    <td className="num" data-label="Sold">
                      {row.sold}
                    </td>
                    <td className="num" data-label="Cash">
                      {row.cash}
                    </td>
                    <td className="num" data-label="Card machine">
                      {row.card}
                    </td>
                    <td className="num" data-label="Fawran">
                      {row.fawran}
                    </td>
                    <td className={`num${row.fawran_waiting ? " mr-warn" : ""}`} data-label="Fawran waiting">
                      {row.fawran_waiting}
                    </td>
                    <td className="num" data-label="Cash to hand in">
                      {money(row.cash_total, currency)}
                    </td>
                    <td className="num" data-label="Total">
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
    <div className="mr-filters" role="search" aria-label="Filter package sales">
      <div className="mr-filter mr-filter--search">
        <label className="mr-filter-label" htmlFor="ps-filter-search">
          Search
        </label>
        <input
          id="ps-filter-search"
          type="search"
          className="mr-filter-input"
          placeholder="Sale number, customer, phone or plate"
          value={searchText}
          maxLength={64}
          onChange={(event) => onSearchText(event.target.value)}
        />
      </div>
      <div className="mr-filter">
        <label className="mr-filter-label" htmlFor="ps-filter-tech">
          Technician
        </label>
        <select
          id="ps-filter-tech"
          className="mr-filter-input"
          value={technicianId}
          onChange={(event) => onChange({ technician: event.target.value })}
        >
          <option value="">Every technician</option>
          {technicians.map((tech) => (
            <option key={tech._id} value={tech._id}>
              {tech.name || "Technician"}
            </option>
          ))}
        </select>
      </div>
      <div className="mr-filter">
        <label className="mr-filter-label" htmlFor="ps-filter-method">
          Paid by
        </label>
        <select
          id="ps-filter-method"
          className="mr-filter-input"
          value={method}
          onChange={(event) => onChange({ method: event.target.value })}
        >
          <option value="">Every way</option>
          {SALE_METHODS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      <div className="mr-filter">
        <label className="mr-filter-label" htmlFor="ps-filter-status">
          Status
        </label>
        <select
          id="ps-filter-status"
          className="mr-filter-input"
          value={status}
          onChange={(event) => onChange({ status: event.target.value })}
        >
          <option value="">Every status</option>
          {SALE_STATUSES.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>
      <button type="button" className="mr-filter-clear" disabled={!active} onClick={onClear}>
        Clear
      </button>
    </div>
  );
}

function PackageSales() {
  const [params, setParams] = useSearchParams();
  const thisMonth = currentMonth();
  const asked = params.get("month") || "";
  const month = MONTH_RE.test(asked) && asked <= thisMonth ? asked : thisMonth;
  const q = params.get("q") || "";
  const technicianId = /^[a-f0-9]{24}$/i.test(params.get("technician") || "") ? params.get("technician") : "";
  const method = METHOD_KEYS.includes(params.get("method")) ? params.get("method") : "";
  const status = STATUS_KEYS.includes(params.get("status")) ? params.get("status") : "";
  const filtering = Boolean(q || technicianId || method || status);
  const [searchText, setSearchText] = useState(q);
  const [typedSearch, setTypedSearch] = useState(q.trim());
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  const main = useListPackageSalesQuery({ month, technicianId, method, status, search: q });
  const { data, isLoading, isFetching, error } = main;

  // The menu polls the waiting count; a change there means this page is out of date.
  const { data: liveCounts } = useGetPackageSaleCountsQuery();
  const seenCounts = useRef(null);
  useEffect(() => {
    if (!liveCounts) return;
    const key = `${liveCounts.fawran_waiting}|${liveCounts.latest_waiting_at || ""}`;
    if (seenCounts.current !== null && seenCounts.current !== key) main.refetch();
    seenCounts.current = key;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveCounts]);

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

  // The search box waits for a pause in typing, then goes into the address.
  useEffect(() => {
    const timer = window.setTimeout(() => setTypedSearch(searchText.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [searchText]);
  useEffect(() => {
    if (typedSearch === q) return;
    changeParams({ q: typedSearch });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typedSearch]);
  useEffect(() => {
    if (q !== typedSearch) setSearchText(q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const closeDialog = (result) => {
    setDialog(null);
    if (!result) return;
    if (result.stale) {
      setNotice({ kind: "error", text: STALE_SALE_MESSAGE });
      main.refetch();
      return;
    }
    if (result.message) setNotice({ kind: result.kind || "ok", text: result.message });
  };

  const sales = data?.sales || [];
  const waiting = data?.waiting_fawran || [];
  const totals = data?.totals;
  const currency = totals?.currency;
  const shownPaid = sales.filter((sale) => sale.status === "paid");
  const shownAmount = shownPaid.reduce((sum, sale) => sum + (Number(sale.price) || 0), 0);

  return (
    <div className="money-page mr-page ps-page">
      <div className="money-header">
        <div>
          <h1 className="money-title">Package sales</h1>
          <p className="money-subtitle">
            Packages technicians sold from their app, paid in cash, on the card machine or by Fawran.
          </p>
        </div>
        <div className="ps-month">
          <label className="mr-filter-label" htmlFor="ps-month">
            Month
          </label>
          <input
            id="ps-month"
            type="month"
            className="mr-filter-input"
            value={month}
            max={thisMonth}
            onChange={(event) => changeParams({ month: event.target.value === thisMonth ? "" : event.target.value })}
          />
        </div>
      </div>

      {notice ? (
        <div className={`mr-notice ${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button type="button" className="mr-notice-close" aria-label="Dismiss" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="money-error">{error?.data?.message || "Could not load the package sales. Try again."}</p>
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

      <div className="ps-list-head">
        <h2 className="ps-section-title">Every sale in {monthLabel(month)}</h2>
      </div>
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
        <p className="mr-sent-summary" aria-live="polite">
          <strong>
            {sales.length} sale{sales.length === 1 ? "" : "s"}
          </strong>
          {filtering ? (sales.length === 1 ? " matches" : " match") : ""}
          {" · "}
          <strong className="mr-num">{money(shownAmount, currency)}</strong> paid
          {data.truncated ? " · showing the newest 2,000" : ""}
        </p>
      ) : null}

      <div className={`money-card mr-card${isFetching && !isLoading ? " mr-fetching" : ""}`}>
        <div className="money-table-wrap">
          <table className="money-table mr-table ps-table">
            <thead>
              <tr>
                <th>Sold on</th>
                <th>Sale</th>
                <th>Technician</th>
                <th>Customer</th>
                <th>Package</th>
                <th>Paid by</th>
                <th className="num">Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="money-empty">
                    Loading…
                  </td>
                </tr>
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={8} className="money-empty">
                    {filtering ? (
                      <>
                        No sales in {monthLabel(month)} match these filters.{" "}
                        <button type="button" className="mr-link-btn" onClick={clearFilters}>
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
                      <div className="mr-strong">{sale.sold_by?.name || "—"}</div>
                    </td>
                    <CustomerCell sale={sale} />
                    <PackageCell sale={sale} />
                    <MethodCell sale={sale} />
                    <td className="mr-amount" data-label="Amount">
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

      {dialog?.kind === "confirm" && <ConfirmFawranDialog sale={dialog.sale} onClose={closeDialog} />}
      {dialog?.kind === "reject" && <RejectFawranDialog sale={dialog.sale} onClose={closeDialog} />}
    </div>
  );
}

export default PackageSales;
