"use client";

// The one popup of the app: a dialog in the middle of the screen, or a sheet that rises from the bottom on a phone.
// Escape and a click outside close it, Tab stays inside, the first field gets the focus and focus returns where it came from,
// and the page behind does not scroll. Every screen uses this one component (the old per-area Dialogs call it).
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/lib/i18n/client";

const FOCUSABLE = 'a[href], button:not([disabled]), textarea, input:not([type=hidden]), select, [tabindex]:not([tabindex="-1"])';
const FIRST_FIELD = "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea";

export interface DialogProps {
  /** The heading. Without one, pass `label` so the dialog still has a name. */
  title?: string;
  /** One quiet line under the title. */
  description?: string;
  /** An icon name (components/Icon) shown in a soft square before the title. */
  icon?: string;
  /** `danger` turns the icon red: for removing things only. */
  tone?: "danger";
  onClose: () => void;
  children: ReactNode;
  /** The buttons, on the right: the main action last. */
  footer?: ReactNode;
  /** A wider dialog (720 px) for lists and tables. */
  wide?: boolean;
  label?: string;
}

export function Dialog({ title, description, icon, tone, onClose, children, footer, wide, label }: DialogProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const headId = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const node = ref.current;
    const first = node?.querySelector<HTMLElement>("[data-autofocus]") ?? node?.querySelector<HTMLElement>(`.udlg-body :is(${FIRST_FIELD})`) ?? node?.querySelector<HTMLElement>(".udlg-foot button");
    (first ?? node)?.focus();
    const lock = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = lock;
      before?.focus?.();
    };
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const a = items[0];
    const z = items[items.length - 1];
    if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };
  return (
    <div className="udlg-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`udlg ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={title ? headId : undefined} aria-label={title ? undefined : label} tabIndex={-1} onKeyDown={onKey}>
        <span className="udlg-handle" aria-hidden="true" />
        <div className="udlg-head">
          {icon && <span className={`udlg-ic ${tone === "danger" ? "danger" : ""}`} aria-hidden="true"><Icon name={icon} /></span>}
          <div className="udlg-titles">
            {title && <h2 id={headId}>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          <button type="button" className="udlg-x" aria-label={t("common.close")} onClick={onClose}><Icon name="x2" size="s" /></button>
        </div>
        <div className="udlg-body">{children}</div>
        {footer && <div className="udlg-foot">{footer}</div>}
      </div>
    </div>
  );
}
