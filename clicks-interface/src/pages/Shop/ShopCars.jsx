import React, { useState } from "react";
import { useGetShopCarsQuery, useUpdateShopModelYearsMutation, useImportShopCarsMutation } from "../../store/shopApi";
import { ShopPage, Loading, Empty, Modal, Field, errorText } from "./shopShared.jsx";

function YearsCell({ model, onSave }) {
  const [from, setFrom] = useState(model.yearFrom ?? "");
  const [to, setTo] = useState(model.yearTo ?? "");
  const dirty = String(from) !== String(model.yearFrom ?? "") || String(to) !== String(model.yearTo ?? "");
  return (
    <span className="shop-row-actions" style={{ alignItems: "center" }}>
      <input className="shop-years-input" type="number" placeholder={String(model.years[model.years.length - 1])} value={from} onChange={(e) => setFrom(e.target.value)} />
      <span>–</span>
      <input className="shop-years-input" type="number" placeholder={String(model.years[0])} value={to} onChange={(e) => setTo(e.target.value)} />
      {dirty ? (
        <button type="button" className="shop-btn-small is-primary" onClick={() => onSave({ yearFrom: from === "" ? null : Number(from), yearTo: to === "" ? null : Number(to) })}>
          Save
        </button>
      ) : null}
    </span>
  );
}

export default function ShopCars() {
  const { data, isLoading, error } = useGetShopCarsQuery();
  const [updateYears] = useUpdateShopModelYearsMutation();
  const [importCars, { isLoading: importing }] = useImportShopCarsMutation();
  const [search, setSearch] = useState("");
  const [importing_, setImporting] = useState(false);
  const [sheet, setSheet] = useState("");
  const [result, setResult] = useState(null);
  const [err, setErr] = useState("");

  const makes = (data?.makes || []).filter((m) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return m.name.toLowerCase().includes(q) || m.models.some((mo) => mo.name.toLowerCase().includes(q));
  });

  const onImport = async () => {
    setErr("");
    setResult(null);
    try {
      const res = await importCars(sheet).unwrap();
      setResult(res);
      setSheet("");
    } catch (e) {
      setErr(errorText(e));
    }
  };

  return (
    <ShopPage
      title="Cars"
      sub="The makes, models and years a customer can pick. Shared with the rest of Sanad."
      active="cars"
      actions={
        <>
          <div className="biz-search">
            <img src="/icons/Search.svg" alt="" width={16} height={16} />
            <input type="text" placeholder="Search makes and models" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="button" className="biz-add-btn" onClick={() => setImporting(true)}>
            <span>+</span>
            Add from a sheet
          </button>
        </>
      }
    >
      {isLoading ? (
        <Loading />
      ) : error ? (
        <Empty>{errorText(error)}</Empty>
      ) : (
        <>
          <p className="shop-hint" style={{ margin: 0 }}>
            A model with no years of its own offers {data.defaultYears.from}–{data.defaultYears.to} (change that under Settings). Type a model's real years so a seller's sheet and the customer's picker agree.
          </p>
          {makes.length === 0 ? (
            <Empty>No makes match.</Empty>
          ) : (
            makes.map((make) => (
              <details key={make.id} className="shop-card shop-cars-make" open={Boolean(search.trim())}>
                <summary>
                  {make.name} <span className="biz-muted">· {make.models.length} models</span>
                  {!make.isActive ? <span className="shop-pill shop-pill--muted" style={{ marginLeft: 8 }}>Hidden</span> : null}
                </summary>
                <table className="shop-cat-table">
                  <thead>
                    <tr>
                      <th>Model</th>
                      <th>Years sold</th>
                      <th>Offered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {make.models
                      .filter((mo) => !search.trim() || make.name.toLowerCase().includes(search.trim().toLowerCase()) || mo.name.toLowerCase().includes(search.trim().toLowerCase()))
                      .map((mo) => (
                        <tr key={mo.id}>
                          <td>
                            {mo.name}
                            {!mo.isActive ? <span className="biz-muted"> · hidden</span> : null}
                          </td>
                          <td>
                            <YearsCell model={mo} onSave={(years) => updateYears({ modelId: mo.id, ...years })} />
                          </td>
                          <td className="biz-muted">
                            {mo.years[mo.years.length - 1]}–{mo.years[0]} ({mo.years.length} years)
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </details>
            ))
          )}
        </>
      )}

      {importing_ ? (
        <Modal title="Add cars from a sheet" onClose={() => setImporting(false)} width={620}>
          <Field label="One car per line: Make, Model, Years" hint="A make or model we already have is kept; years fill in where they were empty. Years: 2014-2024, 2016+ or one year.">
            <textarea className="shop-sheet" value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder={"Toyota, Corolla, 2014-2024\nKia, Sportage, 2016+"} />
          </Field>
          {result ? (
            <div className="shop-sheet-result">
              Added {result.addedMakes} make{result.addedMakes === 1 ? "" : "s"} and {result.addedModels} model{result.addedModels === 1 ? "" : "s"}; filled in years on {result.updatedYears}.
              {result.skipped?.length ? (
                <ul>
                  {result.skipped.map((s, i) => (
                    <li key={i}>
                      {s.row} <span className="biz-muted">(years not understood)</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {err ? <div className="biz-error">{err}</div> : null}
          <div className="biz-actions">
            <button type="button" className="biz-btn-primary" disabled={!sheet.trim() || importing} onClick={onImport}>
              {importing ? "Adding…" : "Add the cars"}
            </button>
            <button type="button" className="biz-btn-secondary" onClick={() => setImporting(false)}>
              Close
            </button>
          </div>
        </Modal>
      ) : null}
    </ShopPage>
  );
}
