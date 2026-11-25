import React, { useState, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { useGetSourcesQuery } from "../store/sourceApi";
import CustomSelect from "./CustomSelect";
import TimeFilterField from "./TimeFilterField.jsx";
import { JOB_TYPE_OPTIONS } from "../constants/jobTypes";
import "./FilterDropdown.css";
import { marketPlace } from "../utils/market";

export const EMPTY_LEAD_FILTERS = {
  status: "",
  dateFrom: "",
  dateTo: "",
  timeFrom: "",
  timeTo: "",
  serviceType: "",
  source: "",
  leadOrigin: "",
  timing: "",
};

const STATUS_OPTIONS = [
  { value: "", label: "Any status" },
  { value: "open", label: "Open" },
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
  { value: "converted", label: "Converted" },
  { value: "lost", label: "Lost" },
];

const ORIGIN_OPTIONS = [
  { value: "", label: "Any origin" },
  { value: "admin", label: "Dispatch / admin" },
  { value: "business", label: "Business portal" },
  { value: "app", label: "Customer app" },
];

const TIMING_OPTIONS = [
  { value: "", label: "Any timing" },
  { value: "immediate", label: "Immediate" },
  { value: "scheduled", label: "Scheduled" },
];

function LeadFilterDropdown({ open, onClose, onApply, onClear, initialFilters, anchorEl }) {
  const [status, setStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [timeFrom, setTimeFrom] = useState("");
  const [timeTo, setTimeTo] = useState("");
  const [serviceType, setServiceType] = useState("");
  const [source, setSource] = useState("");
  const [leadOrigin, setLeadOrigin] = useState("");
  const [timing, setTiming] = useState("");

  const { data: sourcesData } = useGetSourcesQuery(undefined, { skip: !open });

  useEffect(() => {
    if (!open) return;
    const f = initialFilters || EMPTY_LEAD_FILTERS;
    setStatus(f.status || "");
    setDateFrom(f.dateFrom || "");
    setDateTo(f.dateTo || "");
    setTimeFrom(f.timeFrom || "");
    setTimeTo(f.timeTo || "");
    setServiceType(f.serviceType || "");
    setSource(f.source || "");
    setLeadOrigin(f.leadOrigin || "");
    setTiming(f.timing || "");
  }, [open, initialFilters]);

  const sourceOptions = (sourcesData?.sources || []).map((src) => ({
    value: src._id,
    label: src.mainSourceName || src.name || "Source",
  }));

  const serviceTypeOptions = [
    { value: "", label: "Any service type" },
    ...JOB_TYPE_OPTIONS.map((o) => ({ value: o.value, label: o.label })),
  ];

  const handleApply = () => {
    onApply({
      status,
      dateFrom,
      dateTo,
      timeFrom,
      timeTo,
      serviceType,
      source,
      leadOrigin,
      timing,
    });
    onClose();
  };

  const handleClear = () => {
    setStatus("");
    setDateFrom("");
    setDateTo("");
    setTimeFrom("");
    setTimeTo("");
    setServiceType("");
    setSource("");
    setLeadOrigin("");
    setTiming("");
    onClear?.();
    onClose();
  };

  const [panelStyle, setPanelStyle] = useState({});

  useLayoutEffect(() => {
    if (!open) return;

    const positionPanel = () => {
      const pad = 12;
      const gap = 8;
      const node = anchorEl?.current ?? anchorEl;
      const rect = node?.getBoundingClientRect?.();
      if (!rect) {
        setPanelStyle({
          position: "fixed",
          top: pad,
          right: pad,
          bottom: "auto",
          marginTop: 0,
          maxHeight: `calc(100dvh - ${pad * 2}px)`,
        });
        return;
      }

      const spaceBelow = window.innerHeight - rect.bottom - gap - pad;
      const spaceAbove = rect.top - pad;
      const openUp = spaceBelow < 280 && spaceAbove > spaceBelow;
      const available = openUp ? spaceAbove - gap : spaceBelow;
      const maxHeight = Math.max(180, Math.min(available, window.innerHeight - pad * 2));

      setPanelStyle({
        position: "fixed",
        top: openUp ? "auto" : rect.bottom + gap,
        bottom: openUp ? window.innerHeight - rect.top + gap : "auto",
        right: Math.max(pad, window.innerWidth - rect.right),
        left: "auto",
        marginTop: 0,
        maxHeight,
      });
    };

    positionPanel();
    window.addEventListener("resize", positionPanel);
    window.addEventListener("scroll", positionPanel, true);
    return () => {
      window.removeEventListener("resize", positionPanel);
      window.removeEventListener("scroll", positionPanel, true);
    };
  }, [open, anchorEl]);

  if (!open) return null;

  return createPortal(
    <>
      <div className="filter-overlay" onClick={onClose} />
      <div className="filter-dropdown filter-dropdown--jobs" style={panelStyle}>
        <div className="filter-header">
          <span className="filter-title">Filter leads</span>
        </div>
        <div className="filter-subtitle">Received date, status, type, origin, and source</div>

        <div className="filter-scroll">
          <div className="filter-section-label">Received ({marketPlace()})</div>
          <div className="filter-row filter-row--two">
            <div className="filter-field">
              <label className="filter-label">Date from</label>
              <input
                type="date"
                className="filter-native-input"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>
            <div className="filter-field">
              <label className="filter-label">Date to</label>
              <input
                type="date"
                className="filter-native-input"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
          </div>
          <div className="filter-row filter-row--two">
            <TimeFilterField
              id="lead-filter-time-from"
              label="Time from"
              value={timeFrom}
              onChange={setTimeFrom}
            />
            <TimeFilterField
              id="lead-filter-time-to"
              label="Time to"
              value={timeTo}
              onChange={setTimeTo}
            />
          </div>

          <div className="filter-section-label">Lead details</div>
          <div className="filter-field">
            <label className="filter-label">Status</label>
            <CustomSelect
              value={status}
              onChange={setStatus}
              options={STATUS_OPTIONS}
              placeholder="Any status"
            />
          </div>
          <div className="filter-field">
            <label className="filter-label">Service type</label>
            <CustomSelect
              value={serviceType}
              onChange={setServiceType}
              options={serviceTypeOptions}
              placeholder="Any service type"
              searchable
            />
          </div>
          <div className="filter-field">
            <label className="filter-label">Timing</label>
            <CustomSelect
              value={timing}
              onChange={setTiming}
              options={TIMING_OPTIONS}
              placeholder="Any timing"
            />
          </div>
          <div className="filter-field">
            <label className="filter-label">Origin</label>
            <CustomSelect
              value={leadOrigin}
              onChange={setLeadOrigin}
              options={ORIGIN_OPTIONS}
              placeholder="Any origin"
            />
          </div>
          <div className="filter-field">
            <label className="filter-label">Source</label>
            <CustomSelect
              value={source}
              onChange={setSource}
              options={[{ value: "", label: "Any source" }, ...sourceOptions]}
              placeholder="Any source"
              searchable
            />
          </div>
        </div>

        <div className="filter-actions-row">
          <button type="button" className="filter-clear-btn" onClick={handleClear}>
            Clear
          </button>
          <button type="button" className="filter-apply-btn" onClick={handleApply}>
            Apply
          </button>
        </div>
      </div>
    </>,
    document.body
  );
}

export default LeadFilterDropdown;
