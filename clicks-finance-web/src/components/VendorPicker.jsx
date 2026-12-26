import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./VendorPicker.css";

// More than this many matches are not drawn: typing a few letters narrows them.
const SHOW_AT_MOST = 1000;
const NO_VENDORS = [];

/**
 * Text made comparable for searching: lower case, no accents or Arabic short
 * vowels, and the Arabic letters people type interchangeably made one
 * (أ إ آ ٱ → ا, ة → ه, ى → ي), so "ahmad" finds "Ahmad" and "احمد" finds "أحمد".
 */
export function foldForSearch(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

function indexVendor(vendor) {
  const phoneDigits = String(vendor.phone || "").replace(/\D/g, "");
  return {
    vendor,
    name: foldForSearch(vendor.name),
    nameAr: foldForSearch(vendor.nameAr),
    hay: foldForSearch(
      [vendor.name, vendor.nameAr, vendor.category, vendor.contactPerson, vendor.phone, phoneDigits].join(" ")
    ),
  };
}

/**
 * The vendors whose name, Arabic name, category, contact person or phone holds
 * every word typed, in any order. Names that start with the first word come
 * first; otherwise the list keeps its own (alphabetical) order.
 */
export function filterVendors(indexed, query) {
  const words = foldForSearch(query).split(" ").filter(Boolean);
  if (!words.length) return indexed.map((entry) => entry.vendor);
  const first = [];
  const rest = [];
  for (const entry of indexed) {
    if (!words.every((word) => entry.hay.includes(word))) continue;
    if (entry.name.startsWith(words[0]) || entry.nameAr.startsWith(words[0])) first.push(entry.vendor);
    else rest.push(entry.vendor);
  }
  return first.concat(rest);
}

function vendorLabel(vendor) {
  return vendor.isActive === false ? `${vendor.name} (inactive)` : vendor.name;
}

/**
 * A vendor dropdown you can type into. Click it (or press a letter on it) and
 * a search box opens over a list of the vendors; typing keeps only the ones
 * that match. Arrow keys move, Enter picks, Escape closes.
 *
 * emptyOption is the label of the "no vendor" choice at the top of the list
 * (value ""); pass null when a vendor must be chosen. placeholder is what the
 * box shows while nothing is chosen.
 */
function VendorPicker({
  vendors,
  value,
  onChange,
  emptyOption = "No vendor",
  placeholder,
  disabled = false,
  id,
  ariaLabel = "Vendor",
  className = "",
}) {
  const list = Array.isArray(vendors) ? vendors : NO_VENDORS;
  const current = value ? String(value) : "";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState(null);
  const triggerRef = useRef(null);
  const popRef = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const listboxId = useId();

  const indexed = useMemo(() => list.map(indexVendor), [list]);
  const matches = useMemo(() => filterVendors(indexed, query), [indexed, query]);
  const searching = Boolean(query.trim());
  const items = useMemo(() => {
    const rows = matches.slice(0, SHOW_AT_MOST).map((vendor) => ({ value: String(vendor._id), vendor }));
    if (emptyOption != null && !searching) rows.unshift({ value: "", vendor: null });
    return rows;
  }, [matches, emptyOption, searching]);

  const selected = current ? list.find((vendor) => String(vendor._id) === current) : null;
  let triggerText;
  if (selected) triggerText = vendorLabel(selected);
  else if (current) triggerText = list.length ? "Vendor not in the list" : "Loading…";
  else triggerText = placeholder ?? emptyOption ?? "Select vendor…";

  // Fixed to the screen, under the box (or over it when there is more room
  // above), so a table's scrolling or a dialog's edge never cuts the list off.
  const position = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(Math.max(rect.width, 300), vw - 16);
    const rtl = window.getComputedStyle(trigger).direction === "rtl";
    let left = rtl ? rect.right - width : rect.left;
    left = Math.max(8, Math.min(left, vw - width - 8));
    const below = vh - rect.bottom - 12;
    const above = rect.top - 12;
    const upward = below < 300 && above > below;
    const maxHeight = Math.max(180, Math.min(380, upward ? above : below));
    setPlace(
      upward
        ? { left, width, bottom: vh - rect.top + 4, maxHeight }
        : { left, width, top: rect.bottom + 4, maxHeight }
    );
  }, []);

  const close = useCallback((refocus) => {
    setOpen(false);
    setQuery("");
    if (refocus) triggerRef.current?.focus();
  }, []);

  const openPicker = (typed) => {
    if (disabled) return;
    setQuery(typed);
    if (typed) {
      setActive(0);
    } else {
      // Start on the vendor already chosen (row 0 is the "no vendor" choice).
      const at = list.findIndex((vendor) => String(vendor._id) === current);
      const offset = emptyOption != null ? 1 : 0;
      setActive(at >= 0 && at < SHOW_AT_MOST ? at + offset : 0);
    }
    position();
    setOpen(true);
  };

  const pick = (next) => {
    if (next !== current) onChange?.(next);
    close(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (event) => {
      if (triggerRef.current?.contains(event.target) || popRef.current?.contains(event.target)) return;
      close(false);
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("touchstart", onOutside, { passive: true });
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("touchstart", onOutside);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, close, position]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  // A locked job (or a list that shrank) can leave the pointer past the end.
  useEffect(() => {
    if (active > 0 && active >= items.length) setActive(Math.max(0, items.length - 1));
  }, [active, items.length]);

  useEffect(() => {
    if (disabled && open) close(false);
  }, [disabled, open, close]);

  const onTriggerKeyDown = (event) => {
    if (disabled || open) return;
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      openPicker("");
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Typing on the closed box starts the search with that letter.
      event.preventDefault();
      openPicker(event.key);
    }
  };

  const onSearchKeyDown = (event) => {
    const last = items.length - 1;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, last));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "PageDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 8, last));
    } else if (event.key === "PageUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 8, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[active];
      if (item) pick(item.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      event.preventDefault();
      close(true);
    }
  };

  const optionId = (index) => `${listboxId}-option-${index}`;
  const hidden = matches.length - Math.min(matches.length, SHOW_AT_MOST);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        id={id}
        className={`vendor-picker-trigger${current ? "" : " is-empty"}${open ? " is-open" : ""} ${className}`.trim()}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={selected ? vendorLabel(selected) : undefined}
        onClick={() => (open ? close(false) : openPicker(""))}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="vendor-picker-trigger-text">{triggerText}</span>
      </button>
      {open && place
        ? createPortal(
            <div
              ref={popRef}
              className="vendor-picker-pop"
              style={{
                left: place.left,
                width: place.width,
                top: place.top,
                bottom: place.bottom,
                maxHeight: place.maxHeight,
              }}
            >
              <div className="vendor-picker-search">
                <svg className="vendor-picker-search-icon" viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="7" cy="7" r="4.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
                <input
                  ref={inputRef}
                  type="text"
                  // "search-input" keeps the portal's shared box styling off it:
                  // the frame is drawn round the whole search row instead.
                  className="search-input vendor-picker-search-input"
                  role="combobox"
                  aria-label="Search vendors"
                  aria-expanded="true"
                  aria-controls={listboxId}
                  aria-autocomplete="list"
                  aria-activedescendant={items[active] ? optionId(active) : undefined}
                  placeholder="Search name, category or phone…"
                  autoComplete="off"
                  spellCheck={false}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onSearchKeyDown}
                />
              </div>
              <ul ref={listRef} id={listboxId} role="listbox" aria-label={ariaLabel} className="vendor-picker-list">
                {items.map((item, index) => {
                  const isSelected = item.value === current;
                  const vendor = item.vendor;
                  const sub = vendor
                    ? [vendor.nameAr && vendor.nameAr !== vendor.name ? vendor.nameAr : "", vendor.category]
                        .filter(Boolean)
                        .join(" · ")
                    : "";
                  return (
                    <li
                      key={item.value || "__none"}
                      id={optionId(index)}
                      role="option"
                      aria-selected={isSelected}
                      data-index={index}
                      className={`vendor-picker-option${index === active ? " is-active" : ""}${
                        isSelected ? " is-selected" : ""
                      }`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseMove={() => {
                        if (index !== active) setActive(index);
                      }}
                      onClick={() => pick(item.value)}
                    >
                      <span className="vendor-picker-option-text">
                        {vendor ? (
                          <>
                            <span className="vendor-picker-option-name">
                              <bdi>{vendor.name}</bdi>
                              {vendor.isActive === false ? (
                                <span className="vendor-picker-inactive">inactive</span>
                              ) : null}
                            </span>
                            {sub ? (
                              <span className="vendor-picker-option-sub">
                                <bdi>{sub}</bdi>
                              </span>
                            ) : null}
                          </>
                        ) : (
                          <span className="vendor-picker-option-name vendor-picker-option-none">{emptyOption}</span>
                        )}
                      </span>
                      {isSelected ? (
                        <svg className="vendor-picker-check" viewBox="0 0 16 16" aria-hidden="true">
                          <path
                            d="M3.5 8.5 6.5 11.5 12.5 4.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {searching && !matches.length ? (
                <p className="vendor-picker-note">No vendor matches “{query.trim()}”.</p>
              ) : hidden > 0 ? (
                <p className="vendor-picker-note">
                  Showing {SHOW_AT_MOST} of {matches.length}. Keep typing to narrow it down.
                </p>
              ) : searching ? (
                <p className="vendor-picker-note">
                  {matches.length} of {list.length} vendors
                </p>
              ) : null}
            </div>,
            document.getElementById("root") || document.body
          )
        : null}
    </>
  );
}

export default VendorPicker;
