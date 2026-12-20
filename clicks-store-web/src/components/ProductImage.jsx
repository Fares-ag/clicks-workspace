// A product's picture, or its kind's drawing when the seller gave none (or it does not load).
import React, { useState } from "react";
import { photoUrl } from "../api.js";
import { art } from "../catalog.js";

export default function ProductImage({ product, n = 0, alt = "", eager = false }) {
  const [failed, setFailed] = useState(false);
  const hasPhoto = (product.photoCount || 0) > n && !failed;
  return hasPhoto ? (
    <img src={photoUrl({ id: product.id || product.productId, photoVersion: product.photoVersion }, n)} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setFailed(true)} />
  ) : (
    <img className="sp-art" src={art(product.category)} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" />
  );
}
