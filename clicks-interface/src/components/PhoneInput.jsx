import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_COUNTRY_CODE,
  OTHER_COUNTRY_CODE,
  normalizeCountryCode,
  parsePhoneEntry,
  toLocalDigits,
} from "../utils/phone";
import { COMMON_COUNTRY_ISOS, COUNTRIES } from "../utils/countryCallingCodes";
import "./PhoneInput.css";

/**
 * The longest text the box takes, so a pasted number with its code and
 * spaces ("+974 5512 3456", "00 44 7700 900 123") arrives whole. The digits
 * kept are still cut to the prefix's local length.
 */
const MAX_TYPED_CHARS = 24;

/** The country a shared code stands for until one is picked. */
const USUAL_COUNTRY_FOR_CODE = {
  "+1": "US",
  "+7": "RU",
  "+39": "IT",
  "+44": "GB",
  "+47": "NO",
  "+61": "AU",
  "+212": "MA",
  "+262": "RE",
  "+290": "SH",
  "+358": "FI",
  "+590": "GP",
  "+599": "CW",
};

const BY_ISO = new Map(COUNTRIES.map((c) => [c.iso, c]));
const COMMON = COMMON_COUNTRY_ISOS.map((iso) => BY_ISO.get(iso)).filter(Boolean);
const ALPHABETICAL = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name));

/** The countries a search finds: by code ("44", "+44") or by name ("uk", "india"). */
function searchCountries(query) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  if (/^\+?\d+$/.test(q)) {
    const digits = q.replace("+", "");
    return COUNTRIES.filter((c) => c.code.slice(1).startsWith(digits)).sort(
      (a, b) => a.code.length - b.code.length || a.name.localeCompare(b.name)
    );
  }
  const words = q.split(/\s+/);
  const found = COUNTRIES.filter((c) => words.every((w) => c.search.includes(w)));
  // A whole word first ("uk" → United Kingdom before Ukraine, "uae", "usa"),
  // then names that start with the search ("in" → India before Bahrain).
  const rank = (c) => {
    if (c.search.split(/\s+/).includes(q)) return 0;
    if (c.name.toLowerCase().startsWith(q)) return 1;
    return 2;
  };
  return found.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/**
 * Country code + local number (login-style Qatar UX), any country in the
 * world: the code is picked from a searchable list.
 * `value` / `onChange` always use local digits only (no +974 in the text field).
 * With the "Other" prefix (a stored number whose code no country has) the box
 * holds the full international number, country code first (see utils/phone.js).
 */
export default function PhoneInput({
  value,
  onChange,
  countryCode = DEFAULT_COUNTRY_CODE,
  onCountryCodeChange,
  placeholder = "12345678",
  disabled = false,
  required = false,
  error = false,
  name = "phone",
  id,
}) {
  const current = normalizeCountryCode(countryCode);
  const local = toLocalDigits(value, current);
  const canSwitch = Boolean(onCountryCodeChange) && !disabled;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pickedIso, setPickedIso] = useState(null);
  const rootRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);
  const numberRef = useRef(null);
  const buttonRef = useRef(null);

  // The country shown as chosen: the one picked, else the usual one for the code.
  const shownIso =
    pickedIso && BY_ISO.get(pickedIso)?.code === current
      ? pickedIso
      : USUAL_COUNTRY_FOR_CODE[current] || COUNTRIES.find((c) => c.code === current)?.iso || null;
  const shownCountry = shownIso ? BY_ISO.get(shownIso) : null;

  const found = useMemo(() => searchCountries(query), [query]);
  // Rows the arrow keys move through, in the order they are shown.
  const rows = useMemo(
    () =>
      found
        ? found.map((c) => ({ key: `f-${c.iso}`, country: c }))
        : [
            ...COMMON.map((c) => ({ key: `c-${c.iso}`, country: c, group: "common" })),
            ...ALPHABETICAL.map((c) => ({ key: `a-${c.iso}`, country: c, group: "all" })),
          ],
    [found]
  );

  // Close on a click anywhere else.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const openMenu = () => {
    if (!canSwitch) return;
    setQuery("");
    // Start on the chosen country: in the common list, else in the full list
    // (a UK number opens on United Kingdom, scrolled into view).
    const inCommon = COMMON.findIndex((c) => c.iso === shownIso);
    const inAll = ALPHABETICAL.findIndex((c) => c.iso === shownIso);
    setActive(inCommon >= 0 ? inCommon : inAll >= 0 ? COMMON.length + inAll : 0);
    setOpen(true);
  };

  const closeMenu = (focusButton = false) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };

  const pick = (country) => {
    setPickedIso(country.iso);
    if (country.code !== current) onCountryCodeChange?.(country.code);
    setOpen(false);
    numberRef.current?.focus();
  };

  const onSearchKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, rows.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      // Never submit the form from the search box.
      e.preventDefault();
      if (rows[active]) pick(rows[active].country);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
    } else if (e.key === "Tab") {
      closeMenu();
    }
  };

  const onButtonKey = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openMenu();
    }
  };

  const handleLocalChange = (e) => {
    const entry = parsePhoneEntry(e.target.value, current);
    if (entry.countryCode !== current) {
      if (canSwitch) {
        // A number with another code was pasted: switch the prefix, then
        // keep its local part (the prefix change re-reads the old digits).
        setPickedIso(null);
        onCountryCodeChange(entry.countryCode);
        onChange?.(entry.local);
        return;
      }
      onChange?.(toLocalDigits(e.target.value, current));
      return;
    }
    onChange?.(entry.local);
  };

  const label = current === OTHER_COUNTRY_CODE ? "Other" : current;
  const listId = `${id || name}-countries`;

  return (
    <div className="phone-input-field" ref={rootRef}>
      <div className={`phone-input-wrapper${error ? " phone-input-error" : ""}`}>
        <button
          type="button"
          ref={buttonRef}
          className="phone-input-prefix"
          onClick={() => (open ? closeMenu() : openMenu())}
          onKeyDown={onButtonKey}
          disabled={!canSwitch}
          aria-label={`Country code ${label}${shownCountry ? `, ${shownCountry.name}` : ""}. Change country`}
          aria-haspopup="listbox"
          aria-expanded={open}
          title={shownCountry ? `${shownCountry.name} ${current}` : label}
        >
          <span>{label}</span>
          <svg width="10" height="10" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M5 7.5L10 12.5L15 7.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div className="phone-input-divider" />
        <input
          id={id}
          ref={numberRef}
          type="tel"
          inputMode="numeric"
          name={name}
          className="phone-input-number"
          value={local}
          onChange={handleLocalChange}
          placeholder={current === OTHER_COUNTRY_CODE ? "Country code + number, e.g. 447700900123" : placeholder}
          disabled={disabled}
          required={required}
          maxLength={MAX_TYPED_CHARS}
          autoComplete="tel-national"
        />
      </div>

      {open && (
        <div className="phone-input-menu">
          <input
            ref={searchRef}
            type="search"
            className="phone-input-search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onSearchKey}
            placeholder="Search country or code"
            aria-label="Search country or code"
            aria-controls={listId}
            aria-activedescendant={rows[active] ? `${listId}-${rows[active].key}` : undefined}
            autoComplete="off"
          />
          <div className="phone-input-list" id={listId} role="listbox" ref={listRef} aria-label="Countries">
            {rows.length === 0 && <div className="phone-input-empty">No country matches "{query}"</div>}
            {rows.map((row, index) => {
              const c = row.country;
              const heading =
                (row.group === "common" && index === 0 && "Common") ||
                (row.group === "all" && index === COMMON.length && "All countries") ||
                null;
              const chosen = c.iso === shownIso;
              return (
                <div key={row.key}>
                  {heading && <div className="phone-input-heading">{heading}</div>}
                  <div
                    id={`${listId}-${row.key}`}
                    data-index={index}
                    role="option"
                    aria-selected={chosen}
                    className={`phone-input-country${index === active ? " is-active" : ""}${chosen ? " is-chosen" : ""}`}
                    onMouseEnter={() => setActive(index)}
                    // Keep focus in the search box until the pick lands.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(c)}
                  >
                    <span className="phone-input-country-name">{c.name}</span>
                    <span className="phone-input-country-code">{c.code}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
