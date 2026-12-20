import React, { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { get, patch, post } from "../api.js";
import { useAuth } from "../auth.jsx";
import { t, tn } from "../i18n.js";
import { money, number, percent } from "../format.js";
import { Button, Card, ErrorBox, Field, Loading, Notice, Page, Pill, ProductStatusPill } from "../components/ui.jsx";
import { CATEGORY_LABEL, CATEGORY_ORDER, CategoryArt, Icon } from "../components/visuals.jsx";

/** The figures asked for each kind of part. Tyre sizes use width, profile and rim: "any car on this size" reads them. */
const SPEC_FIELDS = {
  battery: [
    { key: "Capacity (Ah)", label: "Capacity (Ah)", placeholder: "70" },
    { key: "CCA", label: "Cold cranking amps (CCA)", placeholder: "640" },
    { key: "Size group", label: "Size group", placeholder: "DIN 66 / L3" },
  ],
  tyre: [
    { key: "width", label: "Width (mm)", placeholder: "265" },
    { key: "profile", label: "Profile (%)", placeholder: "65" },
    { key: "rim", label: "Rim (inches)", placeholder: "17" },
    { key: "Load and speed", label: "Load and speed index", placeholder: "112H" },
  ],
  oil: [
    { key: "Grade", label: "Grade", placeholder: "5W-30" },
    { key: "Litres", label: "Litres", placeholder: "4" },
    { key: "Type", label: "Type", placeholder: "Fully synthetic" },
  ],
  part: [],
};

const MAX_PHOTOS = 6;

/** Makes a phone photo small enough to send: at most 900 px wide or high, as a JPEG. */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("read"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("image"));
      img.onload = () => {
        const scale = Math.min(1, 900 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const blank = (category) => ({
  category,
  name: "",
  nameAr: "",
  brand: "",
  partNumber: "",
  quality: "standard",
  warrantyMonths: "",
  price: "",
  salePrice: "",
  stock: "",
  photos: [],
  specs: {},
  fitmentMode: category === "oil" ? "universal" : "cars",
  fits: [],
  description: "",
  descriptionAr: "",
});

const fitKey = (f) => `${f.modelId}:${f.yearFrom ?? ""}:${f.yearTo ?? ""}`;

/** Add a part, or change one. A new part, or a change to what customers see, waits for Sanad. */
export default function PartForm() {
  const { id } = useParams();
  const editing = Boolean(id);
  const auth = useAuth();
  const navigate = useNavigate();
  const mine = CATEGORY_ORDER.filter((c) => !auth.seller.categories.length || auth.seller.categories.includes(c));
  const [form, setForm] = useState(editing ? null : blank(mine[0] || "battery"));
  const [original, setOriginal] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState("");
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    if (!editing) return;
    get(`/products/${id}`)
      .then(({ product }) => {
        setOriginal(product);
        setForm({
          ...blank(product.category),
          ...product,
          warrantyMonths: product.warrantyMonths || "",
          salePrice: product.salePrice ?? "",
          price: String(product.price),
          stock: String(product.stock),
          specs: product.specs || {},
        });
      })
      .catch(setError);
  }, [editing, id]);

  if (!auth.isOwner) return <Navigate to="/parts" replace />;
  if (!form) return error ? <Page title={t("Part")}><ErrorBox error={error} /></Page> : <Loading />;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setSpec = (key) => (e) => setForm((f) => ({ ...f, specs: { ...f.specs, [key]: e.target.value } }));
  const sharePct = auth.me.shares?.[form.category] ?? 10;
  const price = Number(form.price) || 0;
  const sale = form.salePrice === "" ? null : Number(form.salePrice);
  const customerPays = sale != null && sale < price ? sale : price;
  const share = Math.round(customerPays * sharePct) / 100;
  const youGet = Math.round((customerPays - share) * 100) / 100;

  const body = () => {
    const out = {
      category: form.category,
      name: form.name.trim(),
      nameAr: form.nameAr.trim(),
      brand: form.brand.trim(),
      partNumber: form.partNumber.trim(),
      quality: form.quality,
      warrantyMonths: form.warrantyMonths === "" ? 0 : Number(form.warrantyMonths),
      price: Number(form.price),
      salePrice: form.salePrice === "" ? null : Number(form.salePrice),
      stock: form.stock === "" ? 0 : Number(form.stock),
      photos: form.photos,
      specs: Object.fromEntries(Object.entries(form.specs || {}).filter(([, v]) => String(v || "").trim())),
      fitmentMode: form.fitmentMode,
      fits: form.fitmentMode === "cars" ? form.fits : [],
      description: form.description,
      descriptionAr: form.descriptionAr,
    };
    if (!editing) return out;
    // Send only what changed, so a price change alone keeps the part on the shop.
    const changed = {};
    for (const [k, v] of Object.entries(out)) {
      if (JSON.stringify(v) !== JSON.stringify(k === "salePrice" ? original.salePrice ?? null : original[k])) changed[k] = v;
    }
    return changed;
  };

  const check = () => {
    if (!form.name.trim()) return t("Give the part a name");
    if (!(Number(form.price) > 0)) return t("Type the price");
    if (sale != null && sale >= price) return t("The sale price must be lower than the price");
    if (form.fitmentMode === "cars" && !form.fits.length) return t("Pick the cars this part fits, or choose another fit");
    if (form.fitmentMode === "tyre_size" && !(form.specs.width && form.specs.profile && form.specs.rim)) return t("Type the tyre's width, profile and rim");
    return "";
  };

  const save = async (mode) => {
    const problem = mode === "draft" ? (form.name.trim() && Number(form.price) > 0 ? "" : t("A draft needs a name and a price")) : check();
    if (problem) {
      setError({ message: problem });
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setBusy(mode);
    setError(null);
    try {
      if (editing) {
        const changes = body();
        if (!Object.keys(changes).length) {
          navigate("/parts");
          return;
        }
        const res = await patch(`/products/${id}`, changes);
        setSaved({ product: res.product, sentToSanad: res.sentToSanad });
        setOriginal(res.product);
      } else {
        const res = await post("/products", { ...body(), draft: mode === "draft" });
        setSaved({ product: res.product, created: true });
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } finally {
      setBusy("");
    }
  };

  if (saved) {
    const p = saved.product;
    return (
      <Page title={saved.created ? t("Part added") : t("Changes saved")}>
        <Card>
          <div className="sc-saved">
            <CategoryArt category={p.category} size={64} />
            <div>
              <h2 dir="auto">{p.name}</h2>
              <ProductStatusPill status={p.status} />
              <p className="sc-muted">
                {p.status === "live"
                  ? t("It is on the shop now.")
                  : p.status === "pending"
                    ? t("Sanad checks it before customers can see it. You can follow it under Parts and stock, Waiting for Sanad.")
                    : p.status === "draft"
                      ? t("Kept as a draft. Send it to Sanad when it is ready.")
                      : ""}
              </p>
            </div>
          </div>
          <div className="sc-form-foot">
            <Button kind="primary" icon="layers" onClick={() => navigate("/parts")}>
              {t("Back to parts")}
            </Button>
            {saved.created ? (
              <Button
                icon="plus"
                onClick={() => {
                  setSaved(null);
                  setForm(blank(form.category));
                }}
              >
                {t("Add another part")}
              </Button>
            ) : null}
          </div>
        </Card>
      </Page>
    );
  }

  return (
    <Page
      title={editing ? t("Change a part") : t("Add a part")}
      sub={editing ? null : t("Sanad checks each new part before customers see it.")}
      actions={
        <Link to="/parts" className="sc-btn sc-btn--ghost">
          <Icon name="chevronLeft" size={17} className="sc-flip" />
          <span>{t("Parts and stock")}</span>
        </Link>
      }
    >
      <ErrorBox error={error} />
      {editing && original?.status === "live" ? (
        <Notice icon="alert">{t("Prices and stock change on the shop at once. A change to the name, pictures, details or cars sends the part back to Sanad to check.")}</Notice>
      ) : null}
      {editing && original?.status === "rejected" && original.rejectReason ? (
        <Notice tone="red" icon="alert">
          {t("Sanad's reason")}: <bdi>{original.rejectReason}</bdi>
        </Notice>
      ) : null}

      <Card title={t("What it is")} icon="tag">
        <div className="sc-kind-pick" role="radiogroup" aria-label={t("Kind of part")}>
          {mine.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={form.category === c}
              className={`sc-kind${form.category === c ? " is-active" : ""}`}
              onClick={() => setForm((f) => ({ ...f, category: c, fitmentMode: c === "oil" ? "universal" : f.fitmentMode === "tyre_size" && c !== "tyre" ? "cars" : f.fitmentMode }))}
            >
              <CategoryArt category={c} size={44} />
              <span>{t(CATEGORY_LABEL[c])}</span>
            </button>
          ))}
        </div>
        <div className="sc-form-grid">
          <Field label={t("Name customers see")} wide>
            <input value={form.name} onChange={set("name")} maxLength={200} placeholder={t("For example: Varta Blue 70Ah battery")} />
          </Field>
          <Field label={t("Name in Arabic")} hint={t("Optional. Shown to customers who use the shop in Arabic.")} wide>
            <input value={form.nameAr} onChange={set("nameAr")} maxLength={200} dir="rtl" />
          </Field>
          <Field label={t("Brand")}>
            <input value={form.brand} onChange={set("brand")} maxLength={100} />
          </Field>
          <Field label={t("Part number")}>
            <input value={form.partNumber} onChange={set("partNumber")} maxLength={80} dir="ltr" />
          </Field>
          <Field label={t("Quality")}>
            <div className="sc-toggle">
              {["original", "standard"].map((q) => (
                <button key={q} type="button" className={form.quality === q ? "is-active" : ""} onClick={() => setForm((f) => ({ ...f, quality: q }))}>
                  {t(q === "original" ? "Original or equal" : "Standard")}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t("Warranty (months)")}>
            <input type="number" min="0" max="120" inputMode="numeric" value={form.warrantyMonths} onChange={set("warrantyMonths")} placeholder="0" />
          </Field>
        </div>
      </Card>

      <Card title={t("Price and stock")} icon="cash">
        <div className="sc-form-grid sc-form-grid--3">
          <Field label={t("Price")}>
            <input type="number" min="0" step="0.5" inputMode="decimal" value={form.price} onChange={set("price")} />
          </Field>
          <Field label={t("Sale price")} hint={t("Optional: a lower price for now.")}>
            <input type="number" min="0" step="0.5" inputMode="decimal" value={form.salePrice} onChange={set("salePrice")} />
          </Field>
          <Field label={t("In stock")}>
            <input type="number" min="0" inputMode="numeric" value={form.stock} onChange={set("stock")} placeholder="0" />
          </Field>
        </div>
        {price > 0 ? (
          <div className="sc-split" aria-label={t("What you get")}>
            <div className="sc-split-bar">
              <span className="sc-split-you" style={{ flexGrow: youGet }} />
              <span className="sc-split-sanad" style={{ flexGrow: share }} />
            </div>
            <div className="sc-split-legend">
              <span>
                <i className="sc-dot sc-dot--you" />
                {t("You get")} <strong>{money(youGet)}</strong>
              </span>
              <span>
                <i className="sc-dot sc-dot--sanad" />
                {t("Sanad's share {pct}", { pct: percent(sharePct) })} <strong>{money(share)}</strong>
              </span>
              <span className="sc-muted">
                {t("Customer pays")} {money(customerPays)}
              </span>
            </div>
          </div>
        ) : null}
      </Card>

      <Card title={t("Pictures")} icon="camera">
        <Photos photos={form.photos} onChange={(photos) => setForm((f) => ({ ...f, photos }))} />
      </Card>

      {SPEC_FIELDS[form.category].length ? (
        <Card title={t("Details")} icon="list">
          <div className="sc-form-grid sc-form-grid--3">
            {SPEC_FIELDS[form.category].map((s) => (
              <Field key={s.key} label={t(s.label)}>
                <input value={form.specs[s.key] || ""} onChange={setSpec(s.key)} placeholder={s.placeholder} dir="ltr" />
              </Field>
            ))}
          </div>
        </Card>
      ) : null}

      <Card title={t("Which cars it fits")} icon="car">
        <div className="sc-fit-modes" role="radiogroup">
          {[
            { key: "cars", label: "Pick the cars", hint: "Make, model and years. Most parts." },
            form.category === "tyre" ? { key: "tyre_size", label: "Any car on this tyre size", hint: "Uses the width, profile and rim above." } : null,
            { key: "universal", label: "Every car", hint: "Oil, accessories, anything that fits all cars." },
          ]
            .filter(Boolean)
            .map((m) => (
              <button key={m.key} type="button" role="radio" aria-checked={form.fitmentMode === m.key} className={`sc-fit-mode${form.fitmentMode === m.key ? " is-active" : ""}`} onClick={() => setForm((f) => ({ ...f, fitmentMode: m.key }))}>
                <strong>{t(m.label)}</strong>
                <span>{t(m.hint)}</span>
              </button>
            ))}
        </div>
        {form.fitmentMode === "cars" ? <CarPicker fits={form.fits} onChange={(fits) => setForm((f) => ({ ...f, fits }))} /> : null}
      </Card>

      <Card title={t("Description")} icon="edit">
        <div className="sc-form-grid">
          <Field label={t("In English")} wide>
            <textarea rows={4} value={form.description} onChange={set("description")} maxLength={4000} />
          </Field>
          <Field label={t("In Arabic")} wide>
            <textarea rows={4} value={form.descriptionAr} onChange={set("descriptionAr")} maxLength={4000} dir="rtl" />
          </Field>
        </div>
      </Card>

      <div className="sc-form-foot sc-form-foot--sticky">
        {editing ? (
          <Button kind="primary" icon="check" busy={busy === "save"} onClick={() => save("save")}>
            {t("Save changes")}
          </Button>
        ) : (
          <>
            <Button kind="primary" icon="send" busy={busy === "send"} onClick={() => save("send")}>
              {auth.seller.autoApprove ? t("Put on the shop") : t("Send to Sanad")}
            </Button>
            <Button busy={busy === "draft"} onClick={() => save("draft")}>
              {t("Save as draft")}
            </Button>
          </>
        )}
      </div>
    </Page>
  );
}

function Photos({ photos, onChange }) {
  const [error, setError] = useState("");
  const add = async (e) => {
    const files = [...(e.target.files || [])].slice(0, MAX_PHOTOS - photos.length);
    e.target.value = "";
    setError("");
    try {
      const shrunk = await Promise.all(files.map(shrinkPhoto));
      onChange([...photos, ...shrunk].slice(0, MAX_PHOTOS));
    } catch {
      setError(t("That file is not a picture we can read. Use a JPG or PNG."));
    }
  };
  return (
    <div>
      <div className="sc-photos">
        {photos.map((src, i) => (
          <div key={src.slice(-40) + i} className="sc-photo">
            <img src={src} alt="" />
            {i === 0 ? <span className="sc-photo-first">{t("Main picture")}</span> : null}
            <button type="button" className="sc-photo-x" aria-label={t("Remove picture")} onClick={() => onChange(photos.filter((_, j) => j !== i))}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <label className="sc-photo-add">
            <Icon name="camera" size={24} />
            <span>{t("Add pictures")}</span>
            <input type="file" accept="image/*" multiple onChange={add} />
          </label>
        ) : null}
      </div>
      <p className="sc-muted sc-small">{t("Up to {n} pictures. A clear picture of the part itself on a plain background sells best.", { n: number(MAX_PHOTOS) })}</p>
      {error ? <ErrorBox>{error}</ErrorBox> : null}
    </div>
  );
}

/** Tick makes, models and years from Sanad's car list, or paste a sheet of them. */
function CarPicker({ fits, onChange }) {
  const [cars, setCars] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [openMake, setOpenMake] = useState("");
  const [tab, setTab] = useState("tick");

  useEffect(() => {
    get("/cars").then(setCars).catch(setError);
  }, []);

  const picked = useMemo(() => new Map(fits.map((f) => [f.modelId, f])), [fits]);
  const shown = useMemo(() => {
    if (!cars) return [];
    const needle = q.trim().toLowerCase();
    if (!needle) return cars.makes;
    return cars.makes
      .map((m) => (m.name.toLowerCase().includes(needle) ? m : { ...m, models: m.models.filter((mo) => mo.name.toLowerCase().includes(needle)) }))
      .filter((m) => m.models.length);
  }, [cars, q]);

  if (error) return <ErrorBox error={error} />;
  if (!cars) return <Loading />;

  const yearsOf = (model) => model.years || { from: cars.defaultYears.from, to: cars.defaultYears.to };
  const toggle = (make, model) => {
    if (picked.has(model.id)) onChange(fits.filter((f) => f.modelId !== model.id));
    else {
      const y = yearsOf(model);
      onChange([...fits, { makeId: make.id, modelId: model.id, makeName: make.name, modelName: model.name, yearFrom: y.from ?? null, yearTo: y.to ?? null }]);
    }
  };
  // By place in the list: a sheet can give one model twice, for two runs of years.
  const setYears = (index, key, value) => onChange(fits.map((f, i) => (i === index ? { ...f, [key]: value === "" ? null : Number(value) } : f)));
  const yearList = (from, to) => {
    const out = [];
    for (let y = to; y >= from; y -= 1) out.push(y);
    return out;
  };

  return (
    <div className="sc-cars">
      <div className="sc-tabs">
        <button type="button" className={`sc-tab${tab === "tick" ? " is-active" : ""}`} onClick={() => setTab("tick")}>
          <Icon name="check" size={16} />
          {t("Tick from the list")}
        </button>
        <button type="button" className={`sc-tab${tab === "sheet" ? " is-active" : ""}`} onClick={() => setTab("sheet")}>
          <Icon name="sheet" size={16} />
          {t("Paste a sheet")}
        </button>
      </div>

      {tab === "tick" ? (
        <div className="sc-car-pick">
          <label className="sc-search">
            <Icon name="search" size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find a make or model")} />
          </label>
          <div className="sc-makes">
            {shown.map((make) => {
              const count = make.models.filter((mo) => picked.has(mo.id)).length;
              const open = openMake === make.id || q.trim();
              return (
                <div key={make.id} className={`sc-make${open ? " is-open" : ""}`}>
                  <button type="button" className="sc-make-head" onClick={() => setOpenMake(openMake === make.id ? "" : make.id)} aria-expanded={Boolean(open)}>
                    <span>{make.name}</span>
                    {count ? <Pill tone="red">{t("{n} picked", { n: number(count) })}</Pill> : <span className="sc-muted">{tn(make.models.length, "1 model", "{n} models")}</span>}
                    <Icon name="chevronRight" size={16} className="sc-make-chev" />
                  </button>
                  {open ? (
                    <div className="sc-models">
                      {make.models.map((model) => (
                        <label key={model.id} className={`sc-model${picked.has(model.id) ? " is-picked" : ""}`}>
                          <input type="checkbox" checked={picked.has(model.id)} onChange={() => toggle(make, model)} />
                          <span>{model.name}</span>
                          <span className="sc-muted sc-tiny">
                            {yearsOf(model).from}–{yearsOf(model).to}
                          </span>
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
            {!shown.length ? <p className="sc-muted">{t("No make or model by that name on Sanad's list. Ask Sanad to add it.")}</p> : null}
          </div>
        </div>
      ) : (
        <SheetPaste fits={fits} onChange={onChange} />
      )}

      <div className="sc-picked">
        <div className="sc-sub-head">
          {fits.length ? tn(fits.length, "Fits 1 car model", "Fits {n} car models") : t("No cars picked yet")}
          {fits.length ? (
            <button type="button" className="sc-link" onClick={() => onChange([])}>
              {t("Clear all")}
            </button>
          ) : null}
        </div>
        {fits.length ? (
          <ul className="sc-picked-list">
            {fits.map((f, index) => {
              const model = cars.makes.find((m) => m.id === f.makeId)?.models.find((mo) => mo.id === f.modelId);
              const y = model ? yearsOf(model) : { from: cars.defaultYears.from, to: cars.defaultYears.to };
              const low = Math.min(y.from || cars.defaultYears.from, f.yearFrom || 9999);
              const high = Math.max(y.to || cars.defaultYears.to, f.yearTo || 0);
              const range = yearList(low, high);
              return (
                <li key={`${fitKey(f)}-${index}`}>
                  <strong>
                    {f.makeName} {f.modelName}
                  </strong>
                  <span className="sc-years">
                    <select value={f.yearFrom ?? ""} onChange={(e) => setYears(index, "yearFrom", e.target.value)} aria-label={t("From year")}>
                      {range
                        .slice()
                        .reverse()
                        .map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                    </select>
                    <span>–</span>
                    <select value={f.yearTo ?? ""} onChange={(e) => setYears(index, "yearTo", e.target.value)} aria-label={t("To year")}>
                      {range.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </span>
                  <button type="button" className="sc-icon-btn" aria-label={t("Remove")} onClick={() => onChange(fits.filter((_, i) => i !== index))}>
                    <Icon name="x" size={15} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/** A sheet copied from Excel: one car per row, make, model and years. Checked against Sanad's list before anything is added. */
function SheetPaste({ fits, onChange }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await post("/products/check-sheet", { sheet: text }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const addMatched = () => {
    const have = new Set(fits.map(fitKey));
    onChange([...fits, ...result.fits.filter((f) => !have.has(fitKey(f)))]);
    setResult(null);
    setText("");
  };
  return (
    <div className="sc-sheet">
      <p className="sc-muted sc-small">{t("Copy the rows from Excel or Google Sheets and paste them here: make, model and years on each row.")}</p>
      <textarea rows={6} dir="ltr" value={text} onChange={(e) => setText(e.target.value)} placeholder={"Toyota, Land Cruiser, 2016-2021\nNissan, Patrol, 2010-2020\nLexus, LX570, 2016"} />
      <Button icon="search" busy={busy} disabled={!text.trim()} onClick={run}>
        {t("Check the sheet")}
      </Button>
      <ErrorBox error={error} />
      {result ? (
        <div className="sc-sheet-result">
          <div className="sc-sheet-counts">
            <span className="is-good">
              <Icon name="check" size={16} /> {tn(result.matched, "1 row matches Sanad's car list", "{n} rows match Sanad's car list")}
            </span>
            {result.unmatched.length ? (
              <span className="is-bad">
                <Icon name="alert" size={16} /> {tn(result.unmatched.length, "1 row not recognised", "{n} rows not recognised")}
              </span>
            ) : null}
          </div>
          {result.unmatched.length ? (
            <ul className="sc-unmatched">
              {result.unmatched.map((u, i) => (
                <li key={`${u.row}-${i}`}>
                  <span dir="ltr">{u.row || t("(empty row)")}</span>
                  {u.suggestion ? (
                    <span className="sc-muted">{u.reason === "years" ? t(u.suggestion) : t("Did you mean {s}", { s: u.suggestion })}</span>
                  ) : (
                    <span className="sc-muted">{t(u.reason === "make" ? "Make not on Sanad's list" : "Model not on Sanad's list")}</span>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          {result.matched ? (
            <Button kind="primary" icon="plus" onClick={addMatched}>
              {tn(result.matched, "Add the matching car", "Add the {n} matching cars")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
