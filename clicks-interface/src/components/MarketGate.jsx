import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { enterMarket, leaveMarket } from "../store/marketSlice";
import { setStaffCountries } from "../store/authSlice";
import { useGetCountriesQuery } from "../store/countryApi";
import { getEffectiveRole, toStaffCountries } from "../utils/authRole";
import { SUPER_ADMIN_ROLE, superUrl } from "../utils/shell";
import { countryName, setCurrentMarket } from "../utils/market";
import "../pages/Super/Super.css";

/** The server's two shapes for a country's name: `names` (a Country) or `name` {en, ar}. */
function withNames(country) {
  if (!country || country.names) return country;
  const name = country.name && typeof country.name === "object" ? country.name : null;
  return name ? { ...country, names: name } : country;
}

/** "Egypt": never an object on screen, whichever shape the server sent. */
function nameOf(country) {
  return countryName(withNames(country)) || country?.code || "";
}

/** True when the kept list and the server's list say the same countries and roles. */
function sameList(kept, fresh) {
  const key = (list) => (list || []).map((c) => `${c.code}:${c.role || ""}`).join(",");
  return key(kept) === key(fresh);
}

/**
 * The country admin is always inside one country, and knows which before it
 * draws a single page (so amounts carry the right currency from the start).
 *
 * Someone with one country goes straight through: the server knows it from
 * their sign-in.
 *
 * Someone who works in several countries (Admin in Qatar, Job Dispatcher in
 * Egypt) chooses one after signing in, from their own list with their role
 * in each. The choice lasts for this tab (store/marketSlice.js); "Switch" in
 * the top bar asks again. A kept choice that is no longer on their list
 * (head office took that country away) is asked again too.
 *
 * A Super Admin opens a country only from head office (?enter=EG). Arriving
 * here without one, they are sent back to head office: there is no
 * all-countries view and no country picker for them on this address.
 *
 * Changing country reloads the page on purpose: nothing loaded for one
 * country is left on screen or in memory for the next.
 */
function MarketGate({ children }) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  const market = useSelector((state) => state.market.code);
  // The login's own role (not a country's): only a Super Admin's matters here.
  const isSuperAdmin = getEffectiveRole(user, token) === SUPER_ADMIN_ROLE;

  const params = new URLSearchParams(location.search);
  const entering = (params.get("enter") || "").toUpperCase();
  const enteringNow = Boolean(entering) && isSuperAdmin && /^[A-Z]{2}$/.test(entering) && entering !== market;
  const toHeadOffice = isSuperAdmin && !market && !enteringNow;

  // Arriving from head office with a country already chosen.
  useEffect(() => {
    if (!entering) return;
    params.delete("enter");
    const rest = params.toString();
    const clean = `${location.pathname}${rest ? `?${rest}` : ""}`;
    if (enteringNow) {
      dispatch(enterMarket(entering));
      window.location.replace(clean);
      return;
    }
    navigate(clean, { replace: true });
    // Runs when the address carries a country, not on every render.
  }, [entering, enteringNow]);

  // A Super Admin with no country here: head office is where one is opened.
  useEffect(() => {
    if (toHeadOffice) window.location.replace(superUrl("/"));
  }, [toHeadOffice]);

  // A Super Admin is told about every country; anyone else about their own,
  // each with their role there.
  const {
    data: countries = [],
    isLoading,
    isFetching,
    isError,
    error: loadError,
    refetch,
  } = useGetCountriesQuery(undefined, { skip: enteringNow || toHeadOffice });

  const own = isSuperAdmin ? [] : countries;
  // The kept country was refused (no longer theirs) or is not on the list.
  const refused = !isSuperAdmin && Boolean(market) && loadError?.data?.code === "COUNTRY_NOT_ALLOWED";
  const notTheirs = !isSuperAdmin && Boolean(market) && own.length > 0 && !own.some((c) => c.code === market);

  useEffect(() => {
    if (!refused && !notTheirs) return;
    dispatch(leaveMarket());
    // Asked again without the country, so the server answers for their home.
    if (refused) refetch();
  }, [refused, notTheirs, dispatch, refetch]);

  // Keep the sign-in's list of countries and roles as the server has it now,
  // so every screen follows the role in this country.
  useEffect(() => {
    if (isSuperAdmin || isError || !countries.length) return;
    const fresh = toStaffCountries(countries);
    if (!sameList(user?.countries, fresh)) dispatch(setStaffCountries(fresh));
  }, [isSuperAdmin, isError, countries, user?.countries, dispatch]);

  if (enteringNow || toHeadOffice) return <div className="market-gate super-dim">Opening…</div>;
  // Also while the list is asked again after a refusal.
  if (isLoading || refused || (isError && isFetching)) {
    return <div className="market-gate super-dim">Loading…</div>;
  }

  const needsChoice = !isSuperAdmin && own.length > 1 && (!market || notTheirs);

  if (!needsChoice) {
    // The words on every page follow this country. If the list could not be
    // loaded the pages still open, with the wording they always had.
    const here = isSuperAdmin
      ? countries.find((c) => c.code === market)
      : own.find((c) => c.code === market) || own[0];
    setCurrentMarket(isError ? null : withNames(here));
    return children;
  }

  function choose(country) {
    dispatch(enterMarket(country.code));
    // A fresh page: everything is loaded again for this country.
    window.location.reload();
  }

  return (
    <div className="market-gate">
      <section className="super-card">
        <h1>Which country?</h1>
        <p className="super-dim">
          You work in more than one country. Choose the one to work in now. It stays until you close this tab or
          switch from the top bar.
        </p>
        <ul>
          {own.map((country) => (
            <li key={country.code}>
              <button type="button" onClick={() => choose(country)}>
                <span>{nameOf(country)}</span>
                {country.role && <span className="super-pill super-pill--paused">{country.role}</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default MarketGate;
