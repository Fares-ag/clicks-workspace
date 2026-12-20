import React from "react";
import { useDispatch, useSelector } from "react-redux";
import { leaveMarket } from "../store/marketSlice";
import { useGetCountriesQuery } from "../store/countryApi";
import { getEffectiveRole } from "../utils/authRole";
import { SUPER_ADMIN_ROLE, superUrl } from "../utils/shell";
import { countryName } from "../utils/market";
import "../pages/Super/Super.css";

/** "Egypt", whichever shape the server sent the name in. */
function nameOf(country) {
  if (country?.name && typeof country.name === "object" && !country.names) {
    return country.name.en || country.code || "";
  }
  return countryName(country);
}

/**
 * Says which country this admin is working in ("Egypt"), so nobody has
 * to guess.
 *   - One country: simply its name.
 *   - Several countries: the name, the role there ("Egypt · Job
 *     Dispatcher") and "Switch", which asks again which country.
 *   - A Super Admin: the name and a link back to head office, where another
 *     country is opened.
 */
function MarketChip() {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  const market = useSelector((state) => state.market.code);
  const isSuperAdmin = getEffectiveRole(user, token) === SUPER_ADMIN_ROLE;
  const { data: countries = [] } = useGetCountriesQuery();

  // Everyone else is told about their own countries only, home first.
  const current = isSuperAdmin
    ? countries.find((c) => c.code === market)
    : countries.find((c) => c.code === market) || countries[0];
  if (!current) return null;
  const several = !isSuperAdmin && countries.length > 1;

  return (
    <span className="market-chip" title="The country you are working in">
      {nameOf(current)}
      {several && current.role ? ` · ${current.role}` : ""}
      {several && (
        <button
          type="button"
          className="super-link"
          onClick={() => {
            // A fresh page that asks which country: nothing of the country
            // just left stays on screen.
            dispatch(leaveMarket());
            window.location.assign("/dashboard");
          }}
        >
          Switch
        </button>
      )}
      {isSuperAdmin && (
        <a className="super-link" href={superUrl("/")}>
          Head office
        </a>
      )}
    </span>
  );
}

export default MarketChip;
