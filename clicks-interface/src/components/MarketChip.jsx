import React from "react";
import { useDispatch, useSelector } from "react-redux";
import { leaveMarket } from "../store/marketSlice";
import { useGetCountriesQuery } from "../store/countryApi";
import { getEffectiveRole } from "../utils/authRole";
import { SUPER_ADMIN_ROLE, superUrl } from "../utils/shell";
import { countryName } from "../utils/market";
import "../pages/Super/Super.css";

/**
 * Says which country this admin is working in ("Egypt"), so nobody has
 * to guess. For a dispatcher or a Country GM it is simply a label. A Super
 * Admin can step back out to choose another country or return to head office.
 */
function MarketChip() {
  const dispatch = useDispatch();
  const user = useSelector((state) => state.auth.user);
  const token = useSelector((state) => state.auth.token);
  const market = useSelector((state) => state.market.code);
  const isSuperAdmin = getEffectiveRole(user, token) === SUPER_ADMIN_ROLE;
  const { data: countries = [] } = useGetCountriesQuery();

  // Everyone else is told about their own country only, so it is the first row.
  const current = isSuperAdmin ? countries.find((c) => c.code === market) : countries[0];
  if (!current) return null;
  // One country in all: the label would say nothing new.
  if (isSuperAdmin && countries.length < 2) return null;

  return (
    <span className="market-chip" title="The country you are working in">
      {countryName(current)}
      {isSuperAdmin && (
        <>
          <button
            type="button"
            className="super-link"
            onClick={() => {
              // A fresh page: nothing of the country just left stays on screen.
              dispatch(leaveMarket());
              window.location.assign("/dashboard");
            }}
          >
            Change
          </button>
          <a className="super-link" href={superUrl("/")}>
            Head office
          </a>
        </>
      )}
    </span>
  );
}

export default MarketChip;
