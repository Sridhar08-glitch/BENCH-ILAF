"use client";

// The shell of the pay screen and the Manage extras drawer: a modal dialog with a title, a close button, a focus trap and Escape.
// Full screen on a phone, a centred dialog from 640 px.
import { useId, useRef, type ReactNode } from "react";
import { Icon } from "@/components/Icon";
import { useFocusTrap } from "@/components/guide/useFocusTrap";
import { useI18n } from "@/lib/i18n/client";
import x from "./extras.module.css";

export function ExtrasDialog({ title, sub, onClose, children, footer, name }: { title: string; sub?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; name: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useFocusTrap(ref, onClose, "[data-initial]");
  return (
    <div className={x.backdrop} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={x.dialog} role="dialog" aria-modal="true" aria-labelledby={id} data-extras-dialog={name}>
        <div className={x.head}>
          <div>
            <h2 id={id} dir="auto">{title}</h2>
            {sub && <p className="hint" style={{ margin: 0 }}>{sub}</p>}
          </div>
          <button type="button" className={x.close} data-initial aria-label={t("common.close")} onClick={onClose}><Icon name="x2" size="s" /></button>
        </div>
        <div className={x.body}>{children}</div>
        {footer && <div className={x.foot}>{footer}</div>}
      </div>
    </div>
  );
}
