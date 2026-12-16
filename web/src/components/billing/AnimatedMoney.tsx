"use client";

import { useI18n } from "@/lib/i18n/client";
import { useTween } from "@/lib/useTween";

/** A price that glides to its new value when the amount changes (a switch, a tick box). `minor` is in minor units. */
export function AnimatedMoney({ minor, currency, className }: { minor: number; currency: string; className?: string }) {
  const { money } = useI18n();
  const v = useTween(minor);
  return <span className={className} data-money={minor}>{money(v, currency)}</span>;
}
