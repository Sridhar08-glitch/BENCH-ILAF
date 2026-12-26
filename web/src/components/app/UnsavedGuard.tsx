"use client";

// Warns before changes are lost: the browser's own prompt on close or reload (beforeunload), and the app's dialog when a link inside
// the app is followed while a form still has unsaved changes. The page says when it is dirty; this draws the dialog.
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { useI18n } from "@/lib/i18n/client";

/**
 * `dirty`: there are changes that would be lost. Returns the dialog to render (null while nothing is asked). Links that open a new tab,
 * downloads, other sites and the current page itself are never stopped.
 */
export function useUnsavedGuard(dirty: boolean): React.ReactNode {
  const { t } = useI18n();
  const router = useRouter();
  const [leaving, setLeaving] = useState<string | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const guard = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaving(url.pathname + url.search + url.hash);
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guard, true);
    };
  }, [dirty]);
  if (!leaving) return null;
  const go = () => {
    const href = leaving;
    setLeaving(null);
    router.push(href);
  };
  return (
    <Dialog
      title={t("common.unsavedTitle")}
      description={t("common.unsavedText")}
      icon="alert"
      onClose={() => setLeaving(null)}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={go} data-testid="unsaved-leave">{t("common.unsavedLeave")}</button>
          <button type="button" className="btn" onClick={() => setLeaving(null)} data-autofocus>{t("common.unsavedStay")}</button>
        </>
      }
    >
      <p className="hint">{t("common.unsavedHint")}</p>
    </Dialog>
  );
}
