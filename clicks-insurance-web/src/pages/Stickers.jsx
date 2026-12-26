// The QR stickers of covered cars, ready to print: /cars/stickers, opened from
// the car list with the stickers it was given. The sticker's own words are in
// English and Arabic whatever language the portal is in, for any driver.
import { useMemo, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import Icon from "../components/Icons.jsx";
import { Note } from "../components/Bits.jsx";
import { phone as phoneText } from "../format.js";
import { qrPath } from "../qr.js";
import "../sticker.css";

const MONTH = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "short", year: "numeric" });

function Code({ url }) {
  const { size, path } = useMemo(() => qrPath(url), [url]);
  // Four light squares all round: a code without them does not read.
  return (
    <svg className="stk-qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`} role="img" aria-label="QR code" shapeRendering="crispEdges">
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function Sticker({ s, account, phone }) {
  const until = s.coverEnd ? MONTH.format(new Date(s.coverEnd)) : "";
  return (
    <article className="stk" data-no-translate lang="en" dir="ltr">
      <header>
        <img src="/logo-white.png" alt="Sanad RSA" />
        <span>with {account}</span>
      </header>
      <div className="stk-body">
        <h2>Broken down? Scan for help.</h2>
        <h2 lang="ar" dir="rtl">
          تعطّلت سيارتك؟ امسح الرمز للمساعدة.
        </h2>
        <Code url={s.url} />
        <p>No app needed. Your car and cover are already known, so we only ask where you are.</p>
        <p lang="ar" dir="rtl">
          لا تحتاج إلى تطبيق. سيارتك وتغطيتك معروفتان لدينا، فنسألك فقط أين أنت.
        </p>
        <footer>
          <div>
            {phone ? (
              <>
                <small>
                  Or call, any time · <span lang="ar">أو اتصل في أي وقت</span>
                </small>
                <b>{phoneText(phone)}</b>
              </>
            ) : null}
          </div>
          <div className="stk-car">
            <b>{s.plate || (s.vin_tail ? `VIN …${s.vin_tail}` : s.car)}</b>
            <small>{[s.plan, until ? `to ${until}` : ""].filter(Boolean).join(" ")}</small>
          </div>
        </footer>
      </div>
      <div className="stk-tape" aria-hidden="true" />
    </article>
  );
}

export default function Stickers() {
  const location = useLocation();
  const navigate = useNavigate();
  const given = location.state?.stickers?.length ? location.state : null;
  const [each, setEach] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!given) return <Navigate to="/cars" replace />;
  const { stickers, account, phone, left } = given;

  const replace = async () => {
    if (!window.confirm("Make a new code for this car? The sticker already printed stops working.")) return;
    setBusy(true);
    setError("");
    try {
      const d = await api.replaceSticker(stickers[0].id);
      navigate("/cars/stickers", { replace: true, state: { ...given, stickers: [d.sticker] } });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // Four to an A4 sheet, or one to an A6 page for a label printer.
  const sheets = [];
  for (let i = 0; i < stickers.length; i += each ? 1 : 4) sheets.push(stickers.slice(i, i + (each ? 1 : 4)));
  return (
    <>
      <style>{`@media print { @page { size: ${each ? "105mm 148mm" : "A4 portrait"}; margin: 0; } }`}</style>
      <div className="no-print">
        <div className="crumb">
          <Link to="/cars">Back to the cars</Link>
        </div>
        <div className="hd">
          <div>
            <h1>QR stickers</h1>
            <div className="sub">Print them on sticker paper and put each one inside its own car's windscreen.</div>
          </div>
          <div className="row">
            <select className="inp" style={{ width: 230 }} value={each ? "one" : "four"} onChange={(e) => setEach(e.target.value === "one")} aria-label="Paper">
              <option value="four">Four on an A4 sheet</option>
              <option value="one">One on each A6 page</option>
            </select>
            {stickers.length === 1 ? (
              <button type="button" className="btn g" disabled={busy} onClick={replace}>
                {busy ? "Saving…" : "Replace this code"}
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => window.print()}>
              <Icon name="print" /> Print
            </button>
          </div>
        </div>
        <Note>{error}</Note>
        <Note kind="warn">
          Each code belongs to one car. Check the plate on the sticker before you put it on. In the print window, choose no margins and 100% size.
        </Note>
        {left ? <Note kind="warn">{`${left} more cars have no sticker yet. Print these, then press “Cars without a sticker” again.`}</Note> : null}
        {!phone ? <Note kind="err">No help number is set for your account, so the stickers show none. Ask Sanad RSA to add it before you print.</Note> : null}
        <div style={{ height: 18 }} />
      </div>
      <div className={`stk-sheets${each ? " one" : ""}`}>
        {sheets.map((four) => (
          <div className="stk-sheet" key={four[0].id}>
            {four.map((s) => (
              <Sticker key={s.id} s={s} account={account} phone={phone} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
