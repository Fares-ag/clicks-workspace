import React, { useCallback, useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { get } from "../api.js";
import { t } from "../i18n.js";
import { number } from "../format.js";
import { Empty, ErrorBox, Loading, Page } from "../components/ui.jsx";
import { Icon } from "../components/visuals.jsx";
import { OrderRow, useTick } from "../components/orderBits.jsx";

const TABS = [
  { key: "todo", label: "To prepare", icon: "ticket", empty: "Nothing to prepare." },
  { key: "ready", label: "Ready", icon: "store", empty: "No part is waiting for pickup." },
  { key: "on_the_way", label: "On the way", icon: "truck", empty: "Nothing is on the way to a customer." },
  { key: "done", label: "Done", icon: "check", empty: "No finished orders in the last 60 days." },
];

/** Every order, by where it stands. */
export default function Orders() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((x) => x.key === params.get("tab")) ? params.get("tab") : "todo";
  const { refreshCounts } = useOutletContext() || {};
  const now = useTick();
  const [q, setQ] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await get(`/orders?tab=${tab}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`);
      setData(res);
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [tab, q]);

  useEffect(() => {
    const id = window.setTimeout(load, q ? 250 : 0);
    return () => window.clearTimeout(id);
  }, [load, q]);

  useEffect(() => {
    const id = window.setInterval(load, 60000);
    return () => window.clearInterval(id);
  }, [load]);

  const current = TABS.find((x) => x.key === tab);
  return (
    <Page title={t("Orders")} wide>
      <div className="sc-toolbar">
        <div className="sc-tabs" role="tablist">
          {TABS.map((x) => (
            <button
              key={x.key}
              type="button"
              role="tab"
              aria-selected={tab === x.key}
              className={`sc-tab${tab === x.key ? " is-active" : ""}`}
              onClick={() => setParams({ tab: x.key })}
            >
              <Icon name={x.icon} size={16} />
              {t(x.label)}
              {data?.counts?.[x.key] ? <span className="sc-tab-count">{number(data.counts[x.key])}</span> : null}
            </button>
          ))}
        </div>
        <label className="sc-search">
          <Icon name="search" size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Order number")} aria-label={t("Search by order number")} />
        </label>
      </div>
      <ErrorBox error={error} />
      {!data ? (
        <Loading />
      ) : data.orders.length ? (
        <div className="sc-card sc-card--flush">
          <div className="sc-order-list">
            {data.orders.map((o) => (
              <OrderRow
                key={o.id}
                order={o}
                now={now}
                showSteps={tab !== "done"}
                onChanged={() => {
                  load();
                  refreshCounts?.();
                }}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="sc-card">
          <Empty icon={current.icon}>{q ? t("No order with that number here.") : t(current.empty)}</Empty>
        </div>
      )}
    </Page>
  );
}
