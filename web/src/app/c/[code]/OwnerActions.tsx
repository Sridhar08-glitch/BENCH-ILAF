"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { api } from "@/lib/api";
import { useApiErrorText } from "@/lib/i18n/use-api-error";
import s from "./state.module.css";

/** The buttons of the owner's note: publish now (then the real card appears), preview and edit. */
export function OwnerActions({ id, canPublish, labels }: {
  id: string;
  canPublish: boolean;
  labels: { publish: string; publishing: string; preview: string; edit: string };
}) {
  const router = useRouter();
  const errorText = useApiErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function publish() {
    setBusy(true);
    setError(null);
    try {
      await api.publishCard(id);
      router.refresh();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <>
      <div className={s.actions}>
        {canPublish && (
          <button type="button" className="btn" disabled={busy} aria-busy={busy} onClick={() => void publish()} data-owner-publish>
            <Icon name="check" size="s" />{busy ? labels.publishing : labels.publish}
          </button>
        )}
        <Link className="btn ghost" href={`/app/preview/${id}`}><Icon name="eye" size="s" />{labels.preview}</Link>
        <Link className="btn ghost" href={`/app/cards/${id}`}><Icon name="card" size="s" />{labels.edit}</Link>
      </div>
      {error && <p className={s.error} role="alert">{error}</p>}
    </>
  );
}
