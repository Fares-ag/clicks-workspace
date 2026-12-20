import React, { useState } from "react";
import { useDispatch, useSelector, useStore } from "react-redux";
import { logout } from "../store/authSlice";
import { FINANCE_ROLE_NAMES, marketName, switchToCountry } from "../utils/countrySwitch";
import "../pages/Login/Login.css";

/**
 * "Which country?" after sign-in, for someone who keeps the books of more
 * than one country. Only their own countries are listed, each with their
 * role there. Nothing of any country is loaded before they choose.
 */
function CountryPicker() {
  const dispatch = useDispatch();
  const store = useStore();
  const markets = useSelector((state) => state.auth.markets) || [];
  const [busy, setBusy] = useState("");

  const choose = async (code) => {
    if (busy) return;
    setBusy(code);
    await switchToCountry(store, code);
  };

  return (
    <div className="login-root">
      <div className="login-left">
        <img src="/logo/SanadLogo.png" alt="Sanad RSA" className="login-logo" />
        <div className="login-title">Which country?</div>
        <div className="login-subtitle">
          You keep the books of more than one country. Choose the one to work on now. You can switch from the top
          bar.
        </div>
        <div className="login-country-list">
          {markets.map((market) => (
            <button
              key={market.code}
              type="button"
              className="login-country-btn"
              disabled={Boolean(busy)}
              onClick={() => choose(market.code)}
            >
              <span>{marketName(market)}</span>
              <span className="login-country-role">
                {busy === market.code ? "Opening…" : FINANCE_ROLE_NAMES[market.role] || market.role || ""}
              </span>
            </button>
          ))}
        </div>
        <div className="login-forgot-row">
          <button type="button" className="login-forgot-link login-country-out" onClick={() => dispatch(logout())}>
            Sign out
          </button>
        </div>
      </div>
      <div className="login-right" />
    </div>
  );
}

export default CountryPicker;
