import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { get, patch } from "../api.js";
import { useAuth } from "../auth.jsx";
import { t, tn } from "../i18n.js";
import { calendarDay, money, number, percent } from "../format.js";
import { Card, Empty, ErrorBox, Loading, Page, Pill } from "../components/ui.jsx";
import { ColumnChart, Icon, Meter, Thumb } from "../components/visuals.jsx";
import { OrderRow, useTick } from "../components/orderBits.jsx";

const STANDING = {
  good: { label: "Good standing", tone: "green" },
  watch: { label: "Sanad is watching", tone: "amber" },
  new: { label: "New shop", tone: "blue" },
  paused: { label: "Paused", tone: "red" },
};

/** What needs doing now: the orders to prepare and hand over, then how the shop is going. */
export default function Today() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { refreshCounts } = useOutletContext() || {};
  const now = useTick();
  const [home, setHome] = useState(null);
  const [queue, setQueue] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const [h, todo, ready] = await Promise.all([get("/home"), get("/orders?tab=todo"), get("/orders?tab=ready")]);
      setHome(h);
      setQueue({ todo: todo.orders, ready: ready.orders });
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, []);

  useEffect(() => {
    load();
    // A new order shows up within a minute without a click.
    const id = window.setInterval(load, 60000);
    return () => window.clearInterval(id);
  }, [load]);

  const changed = () => {
    load();
    refreshCounts?.();
  };

  if (!home && error) return <Page title={t("Today")}><ErrorBox error={error} /></Page>;
  if (!home || !queue) return <Loading />;

  const standing = STANDING[home.performance.standing] || STANDING.new;
  const greeting = t("Hello, {name}", { name: auth.user.name.split(" ")[0] });

  return (
    <Page title={greeting} sub={t("Orders must be ready within {n} min of being placed. Late orders may go to another seller.", { n: number(home.readyWithinMin) })} wide>
      <ErrorBox error={error} />

      <div className="sc-strip">
        <button type="button" className={`sc-strip-tile${home.toDo ? " is-hot" : ""}`} onClick={() => navigate("/orders?tab=todo")}>
          <span className="sc-strip-icon"><Icon name="ticket" size={22} /></span>
          <strong>{number(home.toDo)}</strong>
          <span>{t("To prepare")}</span>
        </button>
        <button type="button" className="sc-strip-tile" onClick={() => navigate("/orders?tab=ready")}>
          <span className="sc-strip-icon"><Icon name="store" size={22} /></span>
          <strong>{number(home.statusCounts.ready)}</strong>
          <span>{t("Ready, waiting for pickup")}</span>
        </button>
        <button type="button" className="sc-strip-tile" onClick={() => navigate("/orders?tab=on_the_way")}>
          <span className="sc-strip-icon"><Icon name="truck" size={22} /></span>
          <strong>{number(home.statusCounts.collected + home.statusCounts.out_for_delivery)}</strong>
          <span>{t("On the way to customers")}</span>
        </button>
        <div className={`sc-strip-tile is-static${home.late ? " is-alarm" : ""}`}>
          <span className="sc-strip-icon"><Icon name="clock" size={22} /></span>
          <strong>{number(home.late)}</strong>
          <span>{t("Late")}</span>
        </div>
      </div>

      <div className="sc-today">
        <div className="sc-today-main">
          <Card title={t("To prepare")} icon="ticket" flush action={<Link to="/orders" className="sc-link">{t("All orders")}</Link>}>
            {queue.todo.length ? (
              <div className="sc-order-list">
                {queue.todo.map((o) => (
                  <OrderRow key={o.id} order={o} now={now} onChanged={changed} />
                ))}
              </div>
            ) : (
              <Empty icon="check">{t("Nothing to prepare. New orders show here as soon as they are placed.")}</Empty>
            )}
          </Card>

          <Card title={t("Ready, waiting for pickup")} icon="store" flush>
            {queue.ready.length ? (
              <div className="sc-order-list">
                {queue.ready.map((o) => (
                  <OrderRow key={o.id} order={o} now={now} onChanged={changed} />
                ))}
              </div>
            ) : (
              <Empty icon="store">{t("No part is waiting for pickup.")}</Empty>
            )}
          </Card>
        </div>

        <div className="sc-today-side">
          <Card title={t("Today so far")} icon="calendar">
            <div className="sc-mini-stats">
              <div>
                <strong>{number(home.today.orders)}</strong>
                <span>{t("Orders")}</span>
              </div>
              <div>
                <strong>{money(home.today.sales, { whole: true })}</strong>
                <span>{t("Sales")}</span>
              </div>
              <div>
                <strong>{money(home.today.sellerGets, { whole: true })}</strong>
                <span>{t("You get")}</span>
              </div>
            </div>
            <div className="sc-sub-head">{t("Orders, last 7 days")}</div>
            <ColumnChart
              days={home.week}
              labelOf={(d) => calendarDay(d.day, { weekday: "narrow" })}
              tooltipOf={(d) => tn(d.count, "{day}: 1 order, {sales}", "{day}: {n} orders, {sales}", { day: calendarDay(d.day), sales: money(d.sales, { whole: true }) })}
              maxLabel={(m) => tn(m, "1 order", "{n} orders")}
              height={90}
            />
          </Card>

          <Card title={t("Your standing")} icon="shield">
            <div className="sc-standing">
              <Pill tone={standing.tone}>{t(standing.label)}</Pill>
              <div className="sc-standing-row">
                <span>{t("Ready on time")}</span>
                <strong>{home.performance.onTimePct == null ? "—" : percent(home.performance.onTimePct)}</strong>
              </div>
              <Meter value={home.performance.onTimePct ?? 0} label={t("Ready on time")} color={home.performance.onTimePct != null && home.performance.onTimePct < 80 ? "#b54708" : "#981f1f"} />
              <div className="sc-standing-row">
                <span>{t("Customer claims")}</span>
                <strong>{number(home.performance.claims)}</strong>
              </div>
              <p className="sc-muted sc-small">{t("Sanad keeps an eye on shops that are ready on time less than 80% of the time, or have many claims.")}</p>
            </div>
          </Card>

          {home.balances ? (
            <Card title={t("Money")} icon="wallet" action={<Link to="/statement" className="sc-link">{t("Statement")}</Link>}>
              <div className="sc-balance">
                <div>
                  <span>{t("Sanad owes you")}</span>
                  <strong>{money(home.balances.owedToSeller)}</strong>
                </div>
                <div>
                  <span>{t("You owe Sanad")}</span>
                  <strong>{money(home.balances.owedToSanad)}</strong>
                </div>
              </div>
              <p className="sc-muted sc-small">
                {t("Sanad pays sellers every week. Next payout day: {day}.", { day: calendarDay(home.nextPayoutDay, { weekday: "long", day: "numeric", month: "long" }) })}
              </p>
            </Card>
          ) : null}

          <LowStock home={home} onSaved={load} />

          <Card title={t("Your parts")} icon="layers" action={<Link to="/parts" className="sc-link">{t("Parts and stock")}</Link>}>
            <div className="sc-part-counts">
              <Link to="/parts?status=live">
                <strong>{number(home.products.live)}</strong>
                <span>{t("On the shop")}</span>
              </Link>
              <Link to="/parts?status=pending">
                <strong>{number(home.products.pending)}</strong>
                <span>{t("Waiting for Sanad")}</span>
              </Link>
              <Link to="/parts?status=rejected" className={home.products.rejected ? "is-alarm" : ""}>
                <strong>{number(home.products.rejected)}</strong>
                <span>{t("Refused")}</span>
              </Link>
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}

/** Parts on the shop with 3 or fewer left, with a quick way to add stock. */
function LowStock({ home, onSaved }) {
  const [editing, setEditing] = useState({});
  const [error, setError] = useState(null);
  const list = home.products.low;
  if (!list.length) return null;
  const save = async (p) => {
    try {
      await patch(`/products/${p.id}`, { stock: Number(editing[p.id]) });
      setEditing((e) => ({ ...e, [p.id]: undefined }));
      onSaved();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <Card title={t("Running low")} icon="alert">
      <ErrorBox error={error} />
      <ul className="sc-low">
        {list.map((p) => (
          <li key={p.id}>
            <Thumb photo={p.photo} category={p.category} size={34} />
            <span className="sc-low-name" dir="auto">{p.name}</span>
            {editing[p.id] !== undefined ? (
              <span className="sc-low-edit">
                <input type="number" min="0" inputMode="numeric" value={editing[p.id]} onChange={(e) => setEditing({ ...editing, [p.id]: e.target.value })} aria-label={t("Stock")} />
                <button type="button" className="sc-btn sc-btn--primary sc-btn--small" onClick={() => save(p)}>
                  {t("Save")}
                </button>
              </span>
            ) : (
              <button type="button" className="sc-low-stock" onClick={() => setEditing({ ...editing, [p.id]: p.stock })}>
                <Pill tone={p.stock ? "amber" : "red"}>{p.stock ? t("{n} left", { n: number(p.stock) }) : t("Out of stock")}</Pill>
                <Icon name="edit" size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
