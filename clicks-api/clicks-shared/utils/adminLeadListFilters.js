const { str, objectId } = require("./coerce");
const { ALL_JOB_TYPES } = require("../constants/jobTypes");
const {
  qatarBoundsForCalendarDate,
  parseTimeMinutes,
  qatarMinutesExpr,
  mergeAnd,
  eventWindowOr,
  startOfQatarDay,
  endOfQatarDay,
} = require("./adminJobListFilters");

const OPEN_LEAD_STATUSES = ["new", "contacted", "qualified"];
const LEAD_STATUSES = ["new", "contacted", "qualified", "converted", "lost"];
const JOB_TYPE_SET = new Set(ALL_JOB_TYPES);
const TIMING_VALUES = new Set(["immediate", "scheduled"]);
const TODAY_EVENT_KPIS = new Set(["createdToday", "convertedToday", "lostToday"]);
const LIVE_KPIS = new Set(["open", "new", "contacted", "qualified", "converted", "lost"]);

function leadKpiClause(kpi, { rangeStart, rangeEnd } = {}) {
  const start = rangeStart || startOfQatarDay();
  const end = rangeEnd || endOfQatarDay();
  switch (kpi) {
    case "createdToday":
      return { createdAt: { $gte: start, $lte: end } };
    case "convertedToday":
      return {
        status: "converted",
        converted_at: { $gte: start, $lte: end },
      };
    case "lostToday":
      return {
        $and: [
          { status: "lost" },
          eventWindowOr("lost_at", start, end, "updatedAt"),
        ],
      };
    case "open":
      return { status: { $in: OPEN_LEAD_STATUSES } };
    case "new":
    case "contacted":
    case "qualified":
    case "converted":
    case "lost":
      return { status: kpi };
    default:
      return null;
  }
}

function applySharedLeadFilters(rawQuery, query, filterKeyParts) {
  const {
    businessPortal,
    serviceType,
    source,
    leadOrigin,
    timing,
  } = rawQuery;

  const origin = str(leadOrigin, { maxLength: 24 }).trim().toLowerCase();
  const businessOnly =
    businessPortal === "1" || businessPortal === "true";
  if (origin === "business" || (!origin && businessOnly)) {
    query.business_id = { $exists: true, $ne: null };
    filterKeyParts.push("origin:business");
  } else if (origin === "app") {
    query.service_request_id = { $exists: true, $ne: null };
    filterKeyParts.push("origin:app");
  } else if (origin === "admin" || origin === "dispatch") {
    mergeAnd(query, {
      $nor: [
        { business_id: { $exists: true, $ne: null } },
        { service_request_id: { $exists: true, $ne: null } },
      ],
    });
    filterKeyParts.push("origin:admin");
  }

  const type = str(serviceType, { maxLength: 64 }).trim();
  if (type && JOB_TYPE_SET.has(type)) {
    query.serviceType = type;
    filterKeyParts.push(`type:${type}`);
  }

  const sourceId = objectId(source);
  if (sourceId) {
    query.source = sourceId;
    filterKeyParts.push(`source:${sourceId}`);
  }

  const timingKey = str(timing, { maxLength: 16 }).trim().toLowerCase();
  if (TIMING_VALUES.has(timingKey)) {
    query.timing = timingKey;
    filterKeyParts.push(`timing:${timingKey}`);
  }
}

function applyCreatedAtWindow(rawQuery, query, filterKeyParts, { skipDates, skipTimes } = {}) {
  const { dateFrom, dateTo, timeFrom, timeTo } = rawQuery;
  if (!skipDates) {
    const fromBounds = dateFrom ? qatarBoundsForCalendarDate(dateFrom) : null;
    const toBounds = dateTo ? qatarBoundsForCalendarDate(dateTo) : null;
    if (fromBounds || toBounds) {
      query.createdAt = {};
      if (fromBounds) {
        query.createdAt.$gte = fromBounds.start;
        filterKeyParts.push(`df:${dateFrom}`);
      }
      if (toBounds) {
        query.createdAt.$lte = toBounds.end;
        filterKeyParts.push(`dt:${dateTo}`);
      }
    }
  }

  if (skipTimes) return;
  const fromMin = parseTimeMinutes(timeFrom);
  const toMin = parseTimeMinutes(timeTo);
  if (fromMin == null && toMin == null) return;

  const minutesExpr = qatarMinutesExpr("$createdAt");
  const exprClauses = [];
  if (fromMin != null && toMin != null && fromMin <= toMin) {
    exprClauses.push({
      $and: [{ $gte: [minutesExpr, fromMin] }, { $lte: [minutesExpr, toMin] }],
    });
  } else if (fromMin != null && toMin != null && fromMin > toMin) {
    exprClauses.push({
      $or: [{ $gte: [minutesExpr, fromMin] }, { $lte: [minutesExpr, toMin] }],
    });
  } else if (fromMin != null) {
    exprClauses.push({ $gte: [minutesExpr, fromMin] });
  } else if (toMin != null) {
    exprClauses.push({ $lte: [minutesExpr, toMin] });
  }
  filterKeyParts.push(`tf:${timeFrom || ""}|tt:${timeTo || ""}`);
  mergeAnd(
    query,
    exprClauses.length === 1 ? { $expr: exprClauses[0] } : { $expr: { $and: exprClauses } }
  );
}

function eventRange(rawQuery) {
  const fromBounds = rawQuery.dateFrom
    ? qatarBoundsForCalendarDate(rawQuery.dateFrom)
    : null;
  const toBounds = rawQuery.dateTo ? qatarBoundsForCalendarDate(rawQuery.dateTo) : null;
  const hasDateFilter = Boolean(fromBounds || toBounds);
  return {
    hasDateFilter,
    rangeStart: hasDateFilter
      ? (fromBounds && fromBounds.start) || (toBounds && toBounds.start)
      : startOfQatarDay(),
    rangeEnd: hasDateFilter
      ? (toBounds && toBounds.end) || (fromBounds && fromBounds.end)
      : endOfQatarDay(),
  };
}

/**
 * Admin leads list filters — same shape as job management (Qatar dates/times,
 * status, type, origin, source) mapped onto Lead fields.
 */
function buildAdminLeadListFilters(rawQuery = {}) {
  const { status, open, kpi } = rawQuery;
  const query = {};
  const filterKeyParts = [];
  const kpiKey = str(kpi, { maxLength: 32 }).trim();
  const isEventKpi = TODAY_EVENT_KPIS.has(kpiKey);
  const { rangeStart, rangeEnd, hasDateFilter } = eventRange(rawQuery);

  applySharedLeadFilters(rawQuery, query, filterKeyParts);

  if (kpiKey && (TODAY_EVENT_KPIS.has(kpiKey) || LIVE_KPIS.has(kpiKey))) {
    const clause = leadKpiClause(kpiKey, { rangeStart, rangeEnd });
    if (clause) mergeAnd(query, clause);
    filterKeyParts.push(`kpi:${kpiKey}`);
  } else {
    const statusKey = str(status, { maxLength: 24 }).trim().toLowerCase();
    const openOnly = open === "1" || open === "true";
    if (statusKey === "open" || (!statusKey && openOnly)) {
      query.status = { $in: OPEN_LEAD_STATUSES };
      filterKeyParts.push("status:open");
    } else if (LEAD_STATUSES.includes(statusKey)) {
      query.status = statusKey;
      filterKeyParts.push(`status:${statusKey}`);
    }
  }

  applyCreatedAtWindow(rawQuery, query, filterKeyParts, {
    skipDates: isEventKpi,
    skipTimes: isEventKpi,
  });

  const sort =
    kpiKey === "convertedToday"
      ? { converted_at: -1, _id: -1 }
      : kpiKey === "lostToday"
        ? { lost_at: -1, updatedAt: -1, _id: -1 }
        : // _id breaks ties so a page never repeats or skips a lead.
          { createdAt: -1, _id: -1 };

  return {
    query,
    sort,
    filterKeyParts,
    hasListFilters: filterKeyParts.length > 0,
    hasDateFilter,
    rangeStart,
    rangeEnd,
  };
}

function buildAdminLeadStatsBaseFilters(rawQuery = {}) {
  const stripped = { ...(rawQuery || {}) };
  delete stripped.status;
  delete stripped.open;
  delete stripped.kpi;
  delete stripped.page;
  delete stripped.limit;
  return buildAdminLeadListFilters(stripped);
}

module.exports = {
  buildAdminLeadListFilters,
  buildAdminLeadStatsBaseFilters,
  leadKpiClause,
  OPEN_LEAD_STATUSES,
  LEAD_STATUSES,
  TODAY_EVENT_KPIS,
  LIVE_KPIS,
};
