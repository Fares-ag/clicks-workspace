// "Find parts that fit": the car (make, model, year) or a tyre size. The car
// is saved to "My garage", so every page then shows only what fits it.
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { t } from "../i18n.js";
import { year as yearText } from "../format.js";
import { useShop } from "../shop.jsx";
import { errorText } from "../api.js";

const WIDTHS = [155, 165, 175, 185, 195, 205, 215, 225, 235, 245, 255, 265, 275, 285, 295, 305, 315, 325, 335];
const PROFILES = [30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85];
const RIMS = [13, 14, 15, 16, 17, 18, 19, 20, 21, 22];

export default function CarPicker({ compact = false, onDone, startWith = "car" }) {
  const { garage, setGarage, loadCars, cars } = useShop();
  const navigate = useNavigate();
  const [mode, setMode] = useState(startWith);
  const [makeId, setMakeId] = useState(garage?.makeId || "");
  const [modelId, setModelId] = useState(garage?.modelId || "");
  const [year, setYear] = useState(garage?.year ? String(garage.year) : "");
  const [tyre, setTyre] = useState({ width: "265", profile: "65", rim: "17" });
  const [error, setError] = useState(null);

  useEffect(() => {
    loadCars().catch(setError);
  }, [loadCars]);

  const make = useMemo(() => (cars || []).find((m) => m.id === makeId), [cars, makeId]);
  const model = useMemo(() => (make?.models || []).find((m) => m.id === modelId), [make, modelId]);
  const years = useMemo(() => [...(model?.years || [])].sort((a, b) => b - a), [model]);

  const ready = make && model && year;

  function pickCar(e) {
    e.preventDefault();
    if (!ready) return;
    setGarage({ makeId: make.id, modelId: model.id, year: Number(year), makeName: make.name, modelName: model.name });
    if (onDone) onDone();
    else navigate("/all");
  }

  function pickTyre(e) {
    e.preventDefault();
    if (onDone) onDone();
    navigate(`/c/tyre?tyre=${tyre.width}/${tyre.profile}R${tyre.rim}`);
  }

  return (
    <div className={`sp-picker${compact ? " sp-picker--compact" : ""}`}>
      <div className="sp-seg" role="tablist" aria-label={t("Find parts by")}>
        <button type="button" role="tab" aria-selected={mode === "car"} className={mode === "car" ? "is-on" : ""} onClick={() => setMode("car")}>
          {t("By car")}
        </button>
        <button type="button" role="tab" aria-selected={mode === "tyre"} className={mode === "tyre" ? "is-on" : ""} onClick={() => setMode("tyre")}>
          {t("Tyre size")}
        </button>
      </div>

      {error && <div className="sp-alert">{errorText(error)}</div>}

      {mode === "car" ? (
        <form onSubmit={pickCar} className="sp-picker__form">
          <label className="sp-field">
            <span>{t("Make")}</span>
            <select
              value={makeId}
              onChange={(e) => {
                setMakeId(e.target.value);
                setModelId("");
                setYear("");
              }}
              disabled={!cars}
            >
              <option value="">{cars ? t("Choose the make") : t("Loading…")}</option>
              {(cars || []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <div className="sp-row2">
            <label className="sp-field">
              <span>{t("Model")}</span>
              <select
                value={modelId}
                onChange={(e) => {
                  setModelId(e.target.value);
                  setYear("");
                }}
                disabled={!make}
              >
                <option value="">{t("Model")}</option>
                {(make?.models || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sp-field sp-field--year">
              <span>{t("Year")}</span>
              <select value={year} onChange={(e) => setYear(e.target.value)} disabled={!model}>
                <option value="">{t("Year")}</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {yearText(y)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button type="submit" className="sp-btn sp-btn--red sp-btn--block" disabled={!ready}>
            {onDone ? t("Save my car") : t("Show parts that fit")}
          </button>
          <p className="sp-small sp-muted">{t("Saved to your garage, so every page shows only what fits.")}</p>
          {garage && onDone && (
            <button
              type="button"
              className="sp-linkbtn sp-small"
              onClick={() => {
                setGarage(null);
                onDone();
              }}
            >
              {t("Remove my car")}
            </button>
          )}
        </form>
      ) : (
        <form onSubmit={pickTyre} className="sp-picker__form">
          <p className="sp-small sp-muted sp-mt0">{t("The size is on the side of your tyre, for example 265/65 R17.")}</p>
          <div className="sp-row3" dir="ltr">
            <label className="sp-field">
              <span>{t("Width")}</span>
              <select value={tyre.width} onChange={(e) => setTyre({ ...tyre, width: e.target.value })}>
                {WIDTHS.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
            <label className="sp-field">
              <span>{t("Profile")}</span>
              <select value={tyre.profile} onChange={(e) => setTyre({ ...tyre, profile: e.target.value })}>
                {PROFILES.map((w) => (
                  <option key={w}>{w}</option>
                ))}
              </select>
            </label>
            <label className="sp-field">
              <span>{t("Rim")}</span>
              <select value={tyre.rim} onChange={(e) => setTyre({ ...tyre, rim: e.target.value })}>
                {RIMS.map((w) => (
                  <option key={w} value={w}>
                    R{w}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button type="submit" className="sp-btn sp-btn--red sp-btn--block">
            {t("Show tyres in this size")}
          </button>
        </form>
      )}
    </div>
  );
}
