import React, { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { get } from "../api.js";
import { useAuth } from "../auth.jsx";
import { t, tn } from "../i18n.js";
import { calendarDay, day, marketCurrency, money, monthName, number, when } from "../format.js";
import { Button, Card, Empty, ErrorBox, Loading, Page, Pill, Stat } from "../components/ui.jsx";
import { Icon } from "../components/visuals.jsx";

function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function shiftMonth(ym, by) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const CASH = { seller: "Your courier", sanad: "Sanad (technician)", none: "Not paid yet" };

function settledText(r) {
  if (r.cancelled) return { text: "Cancelled", tone: "muted" };
  if (r.refunded) return { text: "Refunded", tone: "muted" };
  if (r.mode === "fitting") {
    const s = r.payout?.status;
    if (s === "paid") return { text: "Paid to you", tone: "green" };
    if (s === "held") return { text: "Held: claim", tone: "red" };
    if (r.cashWith === "none") return { text: "Not paid yet", tone: "muted" };
    return { text: "Sanad owes you", tone: "amber" };
  }
  const s = r.commissionDue?.status;
  if (s === "paid") return { text: "Share settled", tone: "green" };
  if (s === "due") return { text: "You owe Sanad", tone: "amber" };
  return { text: "Not paid yet", tone: "muted" };
}

/** A spreadsheet of the month's orders, for the seller's own books. */
function downloadCsv(data, sellerName) {
  const head = ["Order", "Date", "Mode", "Status", "Parts", "Sanad's share", "You get", "Cash with", "Settled"];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [head.map(esc).join(",")];
  for (const r of data.rows) {
    lines.push(
      [r.number, new Date(r.date).toISOString().slice(0, 10), r.mode, r.status, r.parts, r.commission, r.sellerGets, CASH[r.cashWith], settledText(r).text].map(esc).join(",")
    );
  }
  lines.push("");
  lines.push([esc("Total"), "", "", "", data.summary.sales, data.summary.commission, data.summary.sellerGets].join(","));
  lines.push([esc(`Amounts in ${marketCurrency()}`)].join(","));
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Sanad Parts statement ${sellerName} ${data.month}.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** The month's sales, Sanad's share, payouts and claims, and what is owed each way right now. */
export default function Statement() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get("month") || "") ? params.get("month") : thisMonth();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!auth.isOwner) return;
    setData(null);
    get(`/statement?month=${month}`)
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch(setError);
  }, [month, auth.isOwner]);

  if (!auth.isOwner) return <Navigate to="/today" replace />;

  const go = (by) => setParams({ month: shiftMonth(month, by) });
  const canGoBack = !data?.firstOrderAt || shiftMonth(month, 0) > new Date(data.firstOrderAt).toISOString().slice(0, 7);
  const atNow = month >= thisMonth();

  return (
    <Page
      title={t("Statement")}
      sub={t("What your shop sold through Sanad Parts, Sanad's share, and what is owed each way.")}
      actions={
        data?.rows?.length ? (
          <Button icon="download" onClick={() => downloadCsv(data, auth.seller.name)}>
            {t("Download for Excel")}
          </Button>
        ) : null
      }
      wide
    >
      <div className="sc-month">
        <button type="button" className="sc-icon-btn" onClick={() => go(-1)} disabled={!canGoBack} aria-label={t("Month before")}>
          <Icon name="chevronLeft" size={18} className="sc-flip" />
        </button>
        <strong>{monthName(month)}</strong>
        <button type="button" className="sc-icon-btn" onClick={() => go(1)} disabled={atNow} aria-label={t("Next month")}>
          <Icon name="chevronRight" size={18} className="sc-flip" />
        </button>
      </div>
      <ErrorBox error={error} />
      {!data ? (
        <Loading />
      ) : (
        <>
          <div className="sc-balance-band">
            <div className="sc-balance-big">
              <span>{data.balances.net >= 0 ? t("Sanad pays you") : t("You pay Sanad")}</span>
              <strong>{money(Math.abs(data.balances.net))}</strong>
              <small className="sc-muted">{t("Owed right now, whatever the month")}</small>
            </div>
            <div className="sc-balance-parts">
              <div>
                <span>
                  <Icon name="wrench" size={15} /> {t("Sanad owes you")}
                </span>
                <strong>{money(data.balances.owedToSeller)}</strong>
                <small className="sc-muted">
                  {tn(data.balances.owedToSellerOrders, "1 fitting order: the technician took the payment", "{n} fitting orders: the technician took the payment")}
                  {data.balances.heldForClaims ? ` · ${t("{amount} held for claims", { amount: money(data.balances.heldForClaims) })}` : ""}
                </small>
              </div>
              <div>
                <span>
                  <Icon name="truck" size={15} /> {t("You owe Sanad")}
                </span>
                <strong>{money(data.balances.owedToSanad)}</strong>
                <small className="sc-muted">{tn(data.balances.owedToSanadOrders, "Sanad's share of 1 order your courier was paid for", "Sanad's share of {n} orders your courier was paid for")}</small>
              </div>
            </div>
          </div>

          <div className="sc-stats">
            <Stat icon="cart" label={t("Orders")} value={number(data.summary.orders)} hint={data.summary.cancelled ? t("{n} cancelled", { n: number(data.summary.cancelled) }) : null} />
            <Stat icon="tag" label={t("Sales")} value={money(data.summary.sales)} hint={t("{f} fitted by Sanad · {d} by your courier", { f: number(data.summary.fittingOrders), d: number(data.summary.deliveryOrders) })} />
            <Stat icon="percent" label={t("Sanad's share")} value={money(data.summary.commission)} />
            <Stat icon="wallet" label={t("You get")} value={money(data.summary.sellerGets)} tone="brand" />
          </div>

          <Card title={t("Orders this month")} icon="list" flush>
            {data.rows.length ? (
              <div className="sc-table-wrap">
                <table className="sc-table">
                  <thead>
                    <tr>
                      <th>{t("Order")}</th>
                      <th>{t("Date")}</th>
                      <th>{t("Parts")}</th>
                      <th className="sc-num">{t("Sales")}</th>
                      <th className="sc-num">{t("Sanad's share")}</th>
                      <th className="sc-num">{t("You get")}</th>
                      <th>{t("Cash with")}</th>
                      <th>{t("Settled")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => {
                      const s = settledText(r);
                      return (
                        <tr key={r.id} className={r.cancelled || r.refunded ? "is-void" : ""}>
                          <td>
                            <Link to={`/orders/${r.id}`} className="sc-link" dir="ltr">
                              {r.number}
                            </Link>
                            {r.claim ? (
                              <span className="sc-claim-flag" title={t("Customer claim")}>
                                <Icon name="flag" size={13} />
                              </span>
                            ) : null}
                          </td>
                          <td>{day(r.date)}</td>
                          <td className="sc-cell-items" dir="auto">{r.items.map((i) => (i.qty > 1 ? `${number(i.qty)} × ${i.name}` : i.name)).join(", ")}</td>
                          <td className="sc-num">{money(r.parts)}</td>
                          <td className="sc-num">{money(r.commission)}</td>
                          <td className="sc-num">
                            <strong>{money(r.sellerGets)}</strong>
                          </td>
                          <td>{t(CASH[r.cashWith])}</td>
                          <td>
                            <Pill tone={s.tone}>{t(s.text)}</Pill>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3}>{t("Total")}</td>
                      <td className="sc-num">{money(data.summary.sales)}</td>
                      <td className="sc-num">{money(data.summary.commission)}</td>
                      <td className="sc-num">{money(data.summary.sellerGets)}</td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <Empty icon="list">{t("No orders this month.")}</Empty>
            )}
          </Card>

          <div className="sc-cols sc-cols--even">
            <Card title={t("Payouts from Sanad this month")} icon="cash">
              {data.payouts.length ? (
                <ul className="sc-payouts">
                  {data.payouts.map((p) => (
                    <li key={`${p.number}-${p.paidAt}`}>
                      <span>
                        <strong dir="ltr">{p.number}</strong>
                        <span className="sc-muted">
                          {when(p.paidAt)}
                          {p.reference ? (
                            <>
                              {" · "}
                              <span dir="ltr">{p.reference}</span>
                            </>
                          ) : null}
                        </span>
                      </span>
                      <strong>{money(p.amount)}</strong>
                    </li>
                  ))}
                  <li className="sc-payouts-total">
                    <span>{t("Total paid to you")}</span>
                    <strong>{money(data.summary.paidToSeller)}</strong>
                  </li>
                </ul>
              ) : (
                <Empty icon="cash">{t("No payout this month yet.")}</Empty>
              )}
            </Card>
            <Card title={t("Customer claims")} icon="flag">
              {data.rows.some((r) => r.claim) ? (
                <ul className="sc-claims">
                  {data.rows
                    .filter((r) => r.claim)
                    .map((r) => (
                      <li key={r.id}>
                        <Link to={`/orders/${r.id}`} className="sc-link" dir="ltr">
                          {r.number}
                        </Link>
                        <bdi>{r.claim.reason || t("The customer says the part is faulty or wrong.")}</bdi>
                        <Pill tone={r.claim.resolvedAt ? "muted" : "red"}>{r.claim.resolvedAt ? t(r.claim.resolution) : t("Open since {day}", { day: calendarDay(new Date(r.claim.openedAt).toISOString().slice(0, 10)) })}</Pill>
                      </li>
                    ))}
                </ul>
              ) : (
                <Empty icon="check">{t("No claims this month.")}</Empty>
              )}
            </Card>
          </div>
        </>
      )}
    </Page>
  );
}
