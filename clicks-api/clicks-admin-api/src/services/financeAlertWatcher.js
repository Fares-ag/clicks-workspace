/**
 * Pushes the finance team's alerts to Sanad Finance, the finance phone app.
 *
 * Every 30 seconds one server instance (a Mongo lease, as the other sweepers
 * do) looks for what has just come in for finance:
 *
 *   money_request   a technician asked for money (waiting for finance);
 *   package_sale    a technician sold a package for Fawran, and finance has
 *                   to see the money arrive before it is switched on;
 *   refund          a refund was asked for. Only a finance admin can approve
 *                   one, so only finance admins' phones are told.
 *
 * Each is pushed once, to the phones of that market's finance team that
 * want that kind of alert, in each phone's language. Someone who keeps the
 * books of several markets is in each of those teams, and their alerts name
 * the market in front of the title ("Egypt · New money request"). More than three of one
 * kind in the same look go as one notice ("5 new money requests"). What has
 * been pushed is kept in Mongo (FinancePushState), so a restart or a second
 * instance does not push it again. Only things from the last 30 minutes are
 * pushed: a server that was down for an hour does not wake everyone with old
 * news, and they are all on the app's lists anyway.
 *
 * A push names the technician, the amount, what it is for, the job and the
 * shop: never a customer's name, phone number or address.
 *
 * Does nothing while no phone is registered, or while the server has no
 * Firebase account (FIREBASE_SERVICE_ACCOUNT_JSON).
 */
const {
  CustomerSubscription,
  FinanceDevice,
  FinancePushState,
  FinanceUser,
  Job,
  MoneyRequest,
  Refund,
  Technician,
} = require("../../../clicks-shared/models");
const { acquireLease } = require("../../../clicks-shared/services/opsLease");
const { countryCodeOf, getCountry } = require("../../../clicks-shared/services/countryRegistry");
const { accessOf } = require("../../../clicks-shared/services/staffAccess");
const { saleLabel } = require("../../../clicks-shared/services/packageSales");

const WATCH_EVERY_MS = 30 * 1000;
/** Held a little under the interval, so the next tick of any instance can take it. */
const LEASE_MS = 25 * 1000;
/** Older than this is not pushed. */
const FRESH_MS = 30 * 60 * 1000;
/** How long the record of a push is kept: well past FRESH_MS. */
const KEEP_MS = 2 * 24 * 3600 * 1000;
/** More than this many of one kind in one look go out as one notice. */
const ONE_BY_ONE = 3;
const CHANNEL = "finance_alerts";
const INVALID_TOKEN = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token"]);

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const AR_DIGITS = { 0: "٠", 1: "١", 2: "٢", 3: "٣", 4: "٤", 5: "٥", 6: "٦", 7: "٧", 8: "٨", 9: "٩", ",": "٬", ".": "٫" };
const AR_CURRENCY = { QAR: "ر.ق", AED: "د.إ", SAR: "ر.س", KWD: "د.ك", OMR: "ر.ع", BHD: "د.ب", EGP: "ج.م" };
const PURPOSE = {
  en: { job_part: "Parts", battery_stock: "Battery refill" },
  ar: { job_part: "قطع غيار", battery_stock: "تعبئة بطاريات" },
};

function amountText(value, currency, lang) {
  const n = Math.round((Number(value) || 0) * 100) / 100;
  const plain = Number.isInteger(n)
    ? n.toLocaleString("en")
    : n.toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (lang !== "ar") return `${currency} ${plain}`;
  const digits = plain.replace(/[0-9,.]/g, (c) => AR_DIGITS[c]);
  return `${digits} ${AR_CURRENCY[currency] || currency}`;
}

const countText = (n, lang) => (lang === "ar" ? String(n).replace(/[0-9]/g, (c) => AR_DIGITS[c]) : String(n));
const join = (parts) => parts.filter(Boolean).join(" · ");

/** Up to two names and how many more: "Khalid Hassan, Yousef Ali and 2 more". */
function namesText(names, lang) {
  const unique = [...new Set(names.filter(Boolean))];
  const shown = unique.slice(0, 2);
  const more = unique.length - shown.length;
  if (lang === "ar") return more > 0 ? `${shown.join("، ")} و${countText(more, "ar")} غيرهم` : shown.join(" و");
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.join(" and ");
}

/** One alert's title and text in a language. */
function words(event, lang) {
  const money = amountText(event.amount, event.currency, lang);
  if (event.kind === "money_request") {
    return {
      title: lang === "ar" ? `طلب مبلغ جديد · ${money}` : `New money request · ${money}`,
      body: join([event.technician, PURPOSE[lang][event.purpose] || "", event.job, lang === "ar" ? event.shopAr || event.shop : event.shop]),
    };
  }
  if (event.kind === "package_sale") {
    const plan = lang === "ar" ? event.planAr || event.plan : event.plan;
    return {
      title: lang === "ar" ? `بيع باقة بانتظار التأكيد · ${money}` : `Package sale to confirm · ${money}`,
      body:
        lang === "ar"
          ? join([event.number, plan ? `${plan}، مدفوعة عبر فورا` : "مدفوعة عبر فورا", event.technician ? `البائع: ${event.technician}` : ""])
          : join([event.number, plan ? `${plan}, paid by Fawran` : "Paid by Fawran", event.technician ? `sold by ${event.technician}` : ""]),
    };
  }
  // refund
  const what =
    event.job
      ? lang === "ar"
        ? `المهمة ${event.job}`
        : `Job ${event.job}`
      : event.refundKind === "membership"
        ? lang === "ar"
          ? "اشتراك"
          : "Membership"
        : "";
  let who;
  if (event.askedBy) who = lang === "ar" ? `بطلب من ${event.askedBy}` : `asked by ${event.askedBy}`;
  else if (event.askedByType === "admin") who = lang === "ar" ? "بطلب من مشرف" : "asked by an admin";
  else who = lang === "ar" ? "فتحه النظام" : "opened by the system";
  return {
    title: lang === "ar" ? `استرداد بانتظار الموافقة · ${money}` : `Refund to approve · ${money}`,
    body: join([what, who]),
  };
}

/** Several of one kind as one notice. */
function summaryWords(kind, events, lang) {
  const total = amountText(
    events.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    events[0].currency,
    lang
  );
  const n = events.length;
  const names = namesText(events.map((e) => e.technician || e.askedBy), lang);
  if (kind === "money_request") {
    return {
      title: lang === "ar" ? `طلبات مبالغ جديدة: ${countText(n, "ar")} · ${total}` : `${n} new money requests · ${total}`,
      body: names,
    };
  }
  if (kind === "package_sale") {
    return {
      title: lang === "ar" ? `باقات بانتظار التأكيد: ${countText(n, "ar")} · ${total}` : `${n} package sales to confirm · ${total}`,
      body: lang === "ar" ? `مدفوعة عبر فورا · ${names}` : `Paid by Fawran · ${names}`,
    };
  }
  return {
    title: lang === "ar" ? `طلبات استرداد بانتظار الموافقة: ${countText(n, "ar")} · ${total}` : `${n} refunds to approve · ${total}`,
    body: names,
  };
}

// ---------------------------------------------------------------------------
// What came in
// ---------------------------------------------------------------------------

const technicianName = (t) => `${t?.firstName || ""} ${t?.lastName || ""}`.trim();

async function currencyOf(code, cache) {
  if (!cache.has(code)) cache.set(code, (await getCountry(code))?.currency || "QAR");
  return cache.get(code);
}

/** Everything for finance from the last 30 minutes that has not been pushed. */
async function freshEvents(now) {
  const since = new Date(now.getTime() - FRESH_MS);
  const [requests, sales, refunds] = await Promise.all([
    MoneyRequest.find({ status: "waiting", createdAt: { $gte: since } })
      .select("number technician_id purpose amount_requested job_reference shop vendor_name_ar countryCode createdAt")
      .lean(),
    CustomerSubscription.find({
      source: "technician",
      status: "pending_payment",
      "sale.method": "fawran",
      "sale.finance_status": "waiting",
      createdAt: { $gte: since },
    })
      .select("sale planName planNameAr priceQar currency countryCode createdAt")
      .lean(),
    Refund.find({ status: "requested", createdAt: { $gte: since } })
      .select("kind job_id fee_job_id amount currency requested_by countryCode createdAt")
      .lean(),
  ]);

  const ids = [
    ...requests.map((r) => `money_request|${r._id}`),
    ...sales.map((s) => `package_sale|${s._id}`),
    ...refunds.map((r) => `refund|${r._id}`),
  ];
  if (!ids.length) return [];
  const done = new Set((await FinancePushState.find({ _id: { $in: ids } }).select("_id").lean()).map((r) => r._id));

  const newRequests = requests.filter((r) => !done.has(`money_request|${r._id}`));
  const newSales = sales.filter((s) => !done.has(`package_sale|${s._id}`));
  const newRefunds = refunds.filter((r) => !done.has(`refund|${r._id}`));

  const techIds = [...new Set(newRequests.map((r) => String(r.technician_id)).filter(Boolean))];
  const jobIds = [...new Set(newRefunds.map((r) => String(r.job_id || r.fee_job_id || "")).filter(Boolean))];
  const [techs, jobs] = await Promise.all([
    techIds.length ? Technician.find({ _id: { $in: techIds } }).select("firstName lastName").lean() : [],
    jobIds.length ? Job.find({ _id: { $in: jobIds } }).select("job_reference").lean() : [],
  ]);
  const techById = new Map(techs.map((t) => [String(t._id), technicianName(t)]));
  const jobById = new Map(jobs.map((j) => [String(j._id), j.job_reference || ""]));
  const currencies = new Map();

  const events = [];
  for (const r of newRequests) {
    const market = countryCodeOf(r);
    events.push({
      key: `money_request|${r._id}`,
      kind: "money_request",
      id: String(r._id),
      market,
      at: r.createdAt,
      amount: r.amount_requested,
      currency: await currencyOf(market, currencies),
      technician: techById.get(String(r.technician_id)) || "",
      purpose: r.purpose,
      job: r.job_reference || "",
      shop: r.shop || "",
      shopAr: r.vendor_name_ar || "",
    });
  }
  for (const s of newSales) {
    const market = countryCodeOf(s);
    events.push({
      key: `package_sale|${s._id}`,
      kind: "package_sale",
      id: String(s._id),
      market,
      at: s.createdAt,
      amount: s.priceQar,
      currency: s.currency || (await currencyOf(market, currencies)),
      technician: s.sale?.sold_by_name || "",
      number: saleLabel(s.sale?.number),
      plan: s.planName || "",
      planAr: s.planNameAr || "",
    });
  }
  for (const r of newRefunds) {
    const market = countryCodeOf(r);
    events.push({
      key: `refund|${r._id}`,
      kind: "refund",
      id: String(r._id),
      market,
      at: r.createdAt,
      amount: r.amount,
      currency: r.currency || (await currencyOf(market, currencies)),
      refundKind: r.kind,
      job: jobById.get(String(r.job_id || r.fee_job_id || "")) || "",
      askedBy: r.requested_by?.name || "",
      askedByType: r.requested_by?.type || "system",
    });
  }
  return events.sort((a, b) => new Date(a.at) - new Date(b.at));
}

// ---------------------------------------------------------------------------
// Who is told
// ---------------------------------------------------------------------------

const PREF_OF = { money_request: "moneyRequests", package_sale: "packageSales", refund: "refunds" };

/**
 * The phones of active finance users, each with its owner's countries and
 * role in each. A person who keeps the books of several countries gets the
 * alerts of all of them on every phone of theirs, whatever country the phone
 * was registered from.
 */
async function financePhones() {
  const devices = await FinanceDevice.find({}).select("token prefs language financeUser").lean();
  if (!devices.length) return [];
  const users = await FinanceUser.find({ _id: { $in: [...new Set(devices.map((d) => String(d.financeUser)))] } })
    .select("role isActive countryCode access")
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  return devices
    .map((d) => ({ ...d, user: byId.get(String(d.financeUser)) }))
    .filter((d) => d.user && d.user.isActive !== false)
    .map((d) => {
      // (A lean row does not get the schema's default role.)
      const access = accessOf("finance", { ...d.user, role: d.user.role || "operator" });
      return {
        token: d.token,
        prefs: d.prefs || {},
        language: d.language === "ar" ? "ar" : "en",
        // Market -> the owner's role there.
        roles: new Map(access.map((a) => [a.countryCode, a.role])),
        // Alerts name their country when the owner keeps more than one's books.
        named: access.length > 1,
      };
    });
}

function wants(phone, kind, market) {
  const role = phone.roles.get(market);
  if (!role) return false;
  if (phone.prefs[PREF_OF[kind]] === false) return false;
  // Refunds go to the people who may approve them in that country.
  if (kind === "refund" && role !== "admin") return false;
  return true;
}

/** The market's name in a language, for alerts to people who work in several. */
async function marketName(code, lang, cache) {
  if (!cache.has(code)) cache.set(code, (await getCountry(code))?.names || {});
  const names = cache.get(code);
  return (lang === "ar" ? names.ar || names.en : names.en) || code;
}

/** The title with the country in front: "Egypt · New money request · EGP 200". */
const namedTitle = (name, title) => `${name} · ${title}`;

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

function fcmMessage({ title, body, data }) {
  const strings = {};
  for (const [k, v] of Object.entries(data || {})) strings[k] = v == null ? "" : String(v);
  return {
    notification: { title: String(title).slice(0, 120), body: String(body || "").slice(0, 240) },
    data: strings,
    android: { priority: "high", notification: { channelId: CHANNEL, sound: "default" } },
    apns: { headers: { "apns-priority": "10" }, payload: { aps: { sound: "default" } } },
  };
}

/** The same Firebase sender as QTree HQ's. */
function defaultSend(tokens, message) {
  return require("./hqAlertWatcher").fcmSend(tokens, message);
}

function firebaseReady() {
  return Boolean(require("./partnerFcmService").initFirebase());
}

/** Sends to the phones and takes off the ones Firebase says are gone. */
async function pushTo(tokens, message, send) {
  let result;
  try {
    result = (await send(tokens, message)) || {};
  } catch (err) {
    // Firebase could not be reached: nothing is marked pushed, the next look tries again.
    return { sent: 0, error: String(err?.message || err).slice(0, 200) };
  }
  if (result.invalid?.length) await FinanceDevice.deleteMany({ token: { $in: result.invalid } });
  return { sent: result.sent || 0, error: result.error };
}

const markPushed = (events, to, now) =>
  Promise.all(
    events.map((e) =>
      FinancePushState.updateOne(
        { _id: e.key },
        { $set: { pushedAt: now, to, expiresAt: new Date(now.getTime() + KEEP_MS) } },
        { upsert: true }
      )
    )
  );

/**
 * One kind in one market: one by one, or as one notice when there are many.
 * Phones whose owner keeps the books of several countries get the same alert
 * with the country's name in front of its title.
 */
async function pushGroup(kind, market, events, phones, now, send, names = new Map()) {
  const to = phones.filter((p) => wants(p, kind, market));
  if (!to.length) {
    // Nobody in that market wants it: it is not pushed later either.
    await markPushed(events, 0, now);
    return { kind, market, events: events.length, to: 0, sent: 0 };
  }
  // Who hears it the same way: one language, with or without the country's name.
  const audiences = [];
  for (const p of to) {
    if (!audiences.some((a) => a.lang === p.language && a.named === p.named)) {
      audiences.push({ lang: p.language, named: p.named });
    }
  }
  for (const audience of audiences) {
    audience.prefix = audience.named ? await marketName(market, audience.lang, names) : null;
  }
  const said = (audience, text) => (audience.prefix ? { ...text, title: namedTitle(audience.prefix, text.title) } : text);
  // The app opens the right country's books when an alert names one.
  const dataFor = (audience, data) => (audience.named ? { ...data, country: market } : data);
  const messages = [];
  if (events.length > ONE_BY_ONE) {
    for (const audience of audiences) {
      messages.push({
        audience,
        message: fcmMessage({
          ...said(audience, summaryWords(kind, events, audience.lang)),
          data: dataFor(audience, { type: kind, id: "", count: events.length }),
        }),
      });
    }
  } else {
    for (const event of events) {
      for (const audience of audiences) {
        messages.push({
          audience,
          message: fcmMessage({ ...said(audience, words(event, audience.lang)), data: dataFor(audience, { type: kind, id: event.id }) }),
        });
      }
    }
  }
  let sent = 0;
  for (const { audience, message } of messages) {
    const tokens = to.filter((p) => p.language === audience.lang && p.named === audience.named).map((p) => p.token);
    const result = await pushTo(tokens, message, send);
    if (result.error) return { kind, market, events: events.length, to: to.length, sent, error: result.error };
    sent += result.sent;
  }
  await markPushed(events, to.length, now);
  return { kind, market, events: events.length, to: to.length, sent };
}

/**
 * One look. `send` can be handed in (tests); otherwise Firebase is used.
 * Answers what was pushed, or why nothing was.
 */
async function watchFinanceAlerts({ now = new Date(), send = null } = {}) {
  if (!send && !firebaseReady()) return { skipped: "push is not set up" };
  if (!(await FinanceDevice.exists({}))) return { skipped: "no phones" };
  const lease = await acquireLease("finance-alert-watcher", LEASE_MS, { now });
  if (!lease) return { skipped: "another instance looked" };
  const events = await freshEvents(now);
  if (!events.length) return { pushed: [] };
  const phones = await financePhones();
  const groups = new Map();
  for (const event of events) {
    const key = `${event.kind}|${event.market}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(event);
  }
  const pushed = [];
  const names = new Map();
  for (const [key, list] of groups) {
    const [kind, market] = key.split("|");
    pushed.push(await pushGroup(kind, market, list, phones, now, send || defaultSend, names));
  }
  return { pushed };
}

function startFinanceAlertWatcher() {
  const tick = async () => {
    try {
      const out = await watchFinanceAlerts();
      const told = (out.pushed || []).filter((p) => p.sent > 0);
      if (told.length) {
        console.log(`[finance-app] pushed ${told.map((p) => `${p.events} ${p.kind} (${p.market})`).join(", ")}`);
      }
      for (const p of out.pushed || []) {
        if (p.error) console.error(`[finance-app] push of ${p.kind} failed:`, p.error);
      }
    } catch (err) {
      console.error("[finance-app] alert push failed:", err.message);
    }
  };
  const handle = setInterval(tick, WATCH_EVERY_MS);
  // Never keeps the process alive on its own.
  if (typeof handle.unref === "function") handle.unref();
  return handle;
}

module.exports = {
  startFinanceAlertWatcher,
  watchFinanceAlerts,
  words,
  summaryWords,
  amountText,
  WATCH_EVERY_MS,
  FRESH_MS,
};
