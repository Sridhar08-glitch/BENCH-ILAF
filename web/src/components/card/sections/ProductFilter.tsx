"use client";

// The category chips and the search box of a products section. The products themselves are drawn on the server; this only
// hides the ones that do not match (no reload), by flipping `hidden` on the elements marked data-product and data-group.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { categoryList, filterProducts, showSearch } from "@/lib/commerce/catalog";
import s from "./sections.module.css";

export interface FilterItem {
  id: string;
  title: string;
  description: string;
  category: string;
}

export interface FilterLabels {
  search: string;
  all: string;
  none: string;
  categories: string;
}

export function ProductFilter({ items, labels }: { items: FilterItem[]; labels: FilterLabels }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const inputId = useId();
  const categories = useMemo(() => categoryList(items), [items]);
  const chips = categories.length >= 2;
  const search = showSearch(items.length);
  const visible = useMemo(() => new Set(filterProducts(items, { query, category }).map((p) => p.id)), [items, query, category]);

  useEffect(() => {
    const section = root.current?.closest("section");
    if (!section) return;
    section.querySelectorAll<HTMLElement>("[data-product]").forEach((el) => {
      el.hidden = !visible.has(el.dataset.product ?? "");
    });
    section.querySelectorAll<HTMLElement>("[data-group]").forEach((el) => {
      el.hidden = !el.querySelector("[data-product]:not([hidden])");
    });
  }, [visible]);

  if (!chips && !search) return null;
  return (
    <div ref={root} className={s.filter} data-product-filter>
      {search && (
        <label className={s.search} htmlFor={inputId}>
          <span className={s.srOnly}>{labels.search}</span>
          <input id={inputId} type="search" dir="auto" value={query} placeholder={labels.search} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      {chips && (
        <div className={s.chips} role="group" aria-label={labels.categories}>
          {["", ...categories].map((c) => (
            <button key={c || "_all"} type="button" className={s.chip} aria-pressed={category === c} onClick={() => setCategory(c)} dir="auto">{c || labels.all}</button>
          ))}
        </div>
      )}
      {visible.size === 0 && <p className={s.hint} role="status">{labels.none}</p>}
    </div>
  );
}
