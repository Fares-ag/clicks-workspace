import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import Icon from "./Icons.jsx";
import { when } from "../format.js";
import "../proof.css";

/** A proof picture loaded with the sign-in (never a public link). */
export function ProofPicture({ path, alt, className }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url = "";
    let live = true;
    setSrc("");
    setFailed(false);
    api
      .picture(path)
      .then((u) => {
        url = u;
        if (live) setSrc(u);
        else URL.revokeObjectURL(u);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  if (failed) return <div className={`pic-missing ${className || ""}`}>Picture not available</div>;
  if (!src) return <div className={`pic-wait ${className || ""}`} aria-busy="true" />;
  return <img src={src} alt={alt} className={className} />;
}

function placeText(sig) {
  if (sig.place) return sig.place;
  if (sig.point) return `${sig.point.lat.toFixed(5)}, ${sig.point.lng.toFixed(5)}`;
  return "";
}

export function SignatureBlock({ signature }) {
  if (!signature) return <div className="mut">No signature on this case.</div>;
  const place = placeText(signature);
  return (
    <div className="sig">
      <ProofPicture path={signature.image} alt="Driver's signature" className="sig-img" />
      <div className="mut">
        Signed by {signature.signed_by || "the driver"} · {when(signature.signed_at)}
        {place ? ` · ${place}` : ""}
      </div>
    </div>
  );
}

export function PhotoGrid({ photos }) {
  if (!photos || !photos.length) {
    return <div className="mut">Photos arrive with the technician app update.</div>;
  }
  return (
    <div className="photos">
      {photos.map((p) => (
        <figure key={p.id}>
          <ProofPicture path={p.image} alt={p.stage_text || "Job photo"} className="photo-img" />
          <figcaption>
            <b>{p.stage_text}</b> · {when(p.taken_at)}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

/** The case page's "Proof of the job" card, for a finished case. */
export default function ProofCard({ c }) {
  const proof = c.proof || { signature: null, photos: [] };
  return (
    <div className="card pad proof" style={{ marginTop: 16 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div className="ct">Proof of the job</div>
        <Link className="btn g sm no-print" to={`/cases/${c.id}/report`}>
          <Icon name="print" /> Job report
        </Link>
      </div>
      <div className="proof-h">Driver's signature</div>
      <SignatureBlock signature={proof.signature} />
      <div className="proof-h" style={{ marginTop: 16 }}>
        Photos
      </div>
      <PhotoGrid photos={proof.photos} />
    </div>
  );
}
