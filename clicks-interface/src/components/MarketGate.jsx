import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { enterMarket } from "../store/marketSlice";
import { useGetCountriesQuery, useEnterCountryMutation } from "../store/countryApi";
import { getEffectiveRole } from "../utils/authRole";
import { SUPER_ADMIN_ROLE } from "../utils/shell";
import { countryName, setCurrentMarket } from "../utils/market";
import "../pages/Super/Super.css";

/**
 * The country admin is always inside one country, and knows which before it
 * draws a single page (so amounts carry the right currency from the start).
 *
 * Dispatchers and Country GMs are in the country they were hired into. The
 * server knows it from their sign-in and tells this page; they go straight
 * through.
 *
 * A Super Admin belongs to no single country, so they are in exactly one at
 * a time: the one they entered from head office (?enter=EG), or one they
 * pick here, once, for this tab. There is no all-countries view on this
 * address.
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
  const isSuperAdmin = getEffectiveRole(user, token) === SUPER_ADMIN_ROLE;
  const [enterCountry] = useEnterCountryMutation();
  const [error, setError] = useState("");

  const params = new URLSearchParams(location.search);
  const entering = (params.get("enter") || "").toUpperCase();
  const enteringNow = Boolean(entering) && isSuperAdmin && /^[A-Z]{2}$/.test(entering) && entering !== market;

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

  // A Super Admin is told about every country; anyone else about their own.
  const { data: countries = [], isLoading, isError } = useGetCountriesQuery(undefined, {
    skip: enteringNow,
  });

  const needsChoice = isSuperAdmin && !market && countries.length > 1;

  useEffect(() => {
    // One country in all: there is nothing to choose.
    if (isSuperAdmin && !market && countries.length === 1) dispatch(enterMarket(countries[0].code));
  }, [isSuperAdmin, market, countries, dispatch]);

  if (enteringNow) return <div className="market-gate super-dim">Opening…</div>;
  if (isLoading) return <div className="market-gate super-dim">Loading…</div>;

  if (!needsChoice) {
    // The words on every page follow this country. If the list could not be
    // loaded the pages still open, with the wording they always had.
    const here = isSuperAdmin ? countries.find((c) => c.code === market) : countries[0];
    setCurrentMarket(isError ? null : here);
    return children;
  }

  async function choose(country) {
    setError("");
    try {
      await enterCountry(country.code).unwrap();
      dispatch(enterMarket(country.code));
      window.location.reload();
    } catch (err) {
      setError(err?.data?.message || "That country could not be opened. Try again.");
    }
  }

  return (
    <div className="market-gate">
      <section className="super-card">
        <h1>Which country?</h1>
        <p className="super-dim">
          This admin works inside one country at a time. Choose the one to work in. It stays until you
          close this tab or change it from the top bar.
        </p>
        {error && <p className="super-error">{error}</p>}
        <ul>
          {countries.map((country) => (
            <li key={country.code}>
              <button type="button" onClick={() => choose(country)}>
                <span>{countryName(country)}</span>
                <span className={`super-pill super-pill--${country.active ? "live" : "paused"}`}>
                  {country.active ? "Open" : "Closed"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default MarketGate;
