"use client";

// A country picker in one box: type to narrow the list that drops down, move with the arrow keys, pick with Enter or a click.
// The box shows the chosen country's name in the language of the screen; the value is the ISO code. Escape or leaving the box puts the name back.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { countryName, countryOptions, filterCountries } from "@/lib/countries";
import { useI18n } from "@/lib/i18n/client";
import s from "./CountrySelect.module.css";

export function CountrySelect({ value, onChange, label }: { value: string; onChange: (code: string) => void; label?: string }) {
  const { t, locale } = useI18n();
  const id = useId();
  const all = useMemo(() => countryOptions(locale), [locale]);
  const chosen = useMemo(() => countryName(value, locale), [value, locale]);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null); // null: the box shows the chosen name
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const shown = useMemo(() => filterCountries(all, typed ?? ""), [all, typed]);
  const text = typed ?? chosen;

  // keep the highlighted row in view
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const begin = () => {
    setOpen(true);
    setTyped((v) => v ?? "");
    setActive(Math.max(0, all.findIndex((o) => o.code === value)));
  };
  const close = () => {
    setOpen(false);
    setTyped(null);
  };
  const pick = (code: string) => {
    onChange(code);
    close();
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return begin();
      const n = shown.length;
      if (n) setActive((a) => (a + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter") {
      if (!open) return;
      e.preventDefault();
      const o = shown[active];
      if (o) pick(o.code);
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        close();
      }
    } else if (e.key === "Backspace" && typed === null && value) {
      // one Backspace on a chosen name clears the choice and starts a fresh search
      e.preventDefault();
      onChange("");
      setTyped("");
      setOpen(true);
    }
  };

  return (
    <div className={s.wrap}>
      <label htmlFor={`${id}-in`}>{label ?? t("common.country")}</label>
      <input
        id={`${id}-in`}
        className={s.input}
        type="text"
        dir="auto"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-o-${shown[active].code}` : undefined}
        autoComplete="off"
        placeholder={t("common.countrySearch")}
        value={text}
        onFocus={begin}
        onClick={begin}
        onChange={(e) => { setTyped(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={onKey}
        onBlur={close}
      />
      {open && (
        <ul id={`${id}-list`} ref={listRef} className={s.list} role="listbox" aria-label={label ?? t("common.country")}>
          {shown.length === 0 && <li className={s.empty} role="presentation">{t("common.countryNoMatch")}</li>}
          {value && !typed && (
            <li role="option" aria-selected={false} className={s.opt} onMouseDown={(e) => { e.preventDefault(); pick(""); }}>{t("common.countryNone")}</li>
          )}
          {shown.map((o, i) => (
            <li
              key={o.code}
              id={`${id}-o-${o.code}`}
              data-i={i}
              role="option"
              aria-selected={o.code === value}
              className={`${s.opt} ${i === active ? s.active : ""}`}
              onMouseDown={(e) => { e.preventDefault(); pick(o.code); }}
              onMouseEnter={() => setActive(i)}
            >
              <span>{o.name}</span>
              <small dir="ltr">{o.code}</small>
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only" role="status">{typed ? t("common.countryMatches", { n: shown.length }) : ""}</span>
    </div>
  );
}
