"use client";

// One place for "is this card in Discover, and may it be?": the listing, the reason it is locked (if any) and a save that keeps
// the cache, the toast and the lock reasons in step. Used by the Discover panel in More settings and by the prompt after publishing.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/app/ui";
import { useWs } from "@/components/app/WorkspaceContext";
import { ApiError } from "@/lib/api";
import { useFlags } from "@/lib/flags";
import { useWorkspaceDetail } from "@/lib/hooks";
import { apiErrorText } from "@/lib/i18n/api-error";
import { useI18n } from "@/lib/i18n/client";
import { netApi } from "@/lib/network/api";
import { cleanTags } from "@/lib/network/filters";
import { useListing } from "@/lib/network/hooks";
import type { Listing, LockReason } from "@/lib/network/types";
import type { Card } from "@/lib/types";

export const EMPTY_LISTING: Listing = { listed: false, industry: "", city: "", country: "", headline: "", tags: [] };
const REASONS: LockReason[] = ["not_published", "suspended", "company_disabled", "banned"];

/** The reason the server gives with a 403 network_not_allowed, when it is one we know. */
export function lockOf(e: unknown): LockReason | null {
  if (!(e instanceof ApiError) || e.code !== "network_not_allowed") return null;
  const r = e.data?.reason;
  return typeof r === "string" && (REASONS as string[]).includes(r) ? (r as LockReason) : null;
}

export function useDiscoverListing(card: Card) {
  const { t } = useI18n();
  const { isManager, isCompany } = useWs();
  const on = useFlags(card.workspace_id).network === true;
  const toast = useToast();
  const qc = useQueryClient();
  const detail = useWorkspaceDetail(isCompany ? card.workspace_id : "");
  // What we know before asking the server: a suspended card, or a company that keeps Discover off. A draft card is not a lock:
  // it can be listed now and appears in Discover once it is published.
  const known: LockReason | null =
    card.status === "suspended" ? "suspended" : isCompany && detail.data && detail.data.network_discover === false ? "company_disabled" : null;
  const query = useListing(card.id, on);
  const [draft, setDraft] = useState<Listing>(EMPTY_LISTING);
  const [busy, setBusy] = useState(false);
  const [serverLock, setServerLock] = useState<LockReason | null>(null);
  useEffect(() => { if (query.data) setDraft({ ...EMPTY_LISTING, ...query.data, tags: query.data.tags ?? [] }); }, [query.data]);
  const lock = known ?? serverLock ?? lockOf(query.error);
  const set = (patch: Partial<Listing>) => setDraft((d) => ({ ...d, ...patch }));

  /** Saves the listing; false when it was refused (the toast already says why). */
  const save = async (next: Listing): Promise<boolean> => {
    if (next.listed && !next.industry) { toast(t("network.industryNeeded")); return false; }
    setBusy(true);
    try {
      const saved = await netApi.saveListing(card.id, { ...next, headline: next.headline.trim(), city: next.city.trim(), tags: cleanTags(next.tags) });
      qc.setQueryData(["network", "listing", card.id], saved);
      setDraft({ ...EMPTY_LISTING, ...saved });
      toast(t("network.listingSaved"));
      return true;
    } catch (e) {
      const why = lockOf(e);
      if (why) setServerLock(why);
      toast(apiErrorText(e, t));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return {
    /** The Network feature is on for this workspace. */
    on,
    query,
    draft,
    set,
    save,
    busy,
    lock,
    isDraft: card.status !== "published" && card.status !== "suspended",
    isManager,
    isCompany,
    /** The company has said yes or has not said no: an employee may list a company card. */
    companyAllows: !isCompany || detail.data?.network_discover !== false,
  };
}
