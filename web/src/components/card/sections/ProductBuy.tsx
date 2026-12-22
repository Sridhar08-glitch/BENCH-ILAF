"use client";

import { useEffect } from "react";
import { needsChoice } from "@/lib/commerce/product-options";
import type { PublicProduct } from "@/lib/public-api";
import s from "./sections.module.css";

/** The name of the browser event a product button sends; the cart bar listens for it and adds the product. */
export const ADD_TO_CART_EVENT = "bench:cart:add";

/** The name of the browser event that asks the card page to open a product's detail popup. */
export const OPEN_PRODUCT_EVENT = "bench:product:open";

export function openProduct(code: string, product: PublicProduct): void {
  window.dispatchEvent(new CustomEvent<AddToCartDetail>(OPEN_PRODUCT_EVENT, { detail: { code, product } }));
}

/** The address part that makes a product's popup a link of its own: card address + #product=<id>. */
export const productHash = (id: string) => `#product=${id}`;

/** Covers a product's card: a tap or Enter opens the detail popup. An address ending in #product=<id> opens it when the page loads. */
export function ProductOpen({ code, product, label }: { code: string; product: PublicProduct; label: string }) {
  useEffect(() => {
    if (window.location.hash !== productHash(product.id)) return;
    const timer = window.setTimeout(() => openProduct(code, product), 0);
    return () => window.clearTimeout(timer);
  }, [code, product]);
  return <button type="button" className={s.open} aria-label={label} data-open-product={product.id} onClick={() => openProduct(code, product)} />;
}

export interface AddToCartDetail {
  code: string;
  product: PublicProduct;
}

/** The button on a product. It only announces the wish to buy; the cart (a separate client part) keeps the basket. */
export function ProductBuy({ code, product, label, small, soldOut, left }: { code: string; product: PublicProduct; label: string; small?: boolean; soldOut?: string; left?: string }) {
  const out = product.sold_out === true || (product.stock !== null && product.stock !== undefined && product.stock <= 0);
  if (out) return <span className={s.soldout}>{soldOut}</span>;
  return (
    <>
    {left && <span className={s.low} data-low-stock>{left}</span>}
    <button
      type="button"
      className={`${s.btn}${small ? ` ${s.sm}` : ""}`}
      data-product={product.id}
      onClick={() => (needsChoice(product) ? openProduct(code, product) : window.dispatchEvent(new CustomEvent<AddToCartDetail>(ADD_TO_CART_EVENT, { detail: { code, product } })))}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 7h12l1 13H5zM9 10V6a3 3 0 0 1 6 0v4" /></svg>
      {label}
    </button>
    </>
  );
}
