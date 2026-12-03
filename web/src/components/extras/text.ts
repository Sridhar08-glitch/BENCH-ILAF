"use client";

// Small text helpers of the extras screens: the name of a limit unit and the sentence of a limit.
import type { Extra } from "@/lib/extras/api";
import { tk, type MessageKey, type TFunction } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/client";

const UNIT: Record<string, MessageKey> = {
  buttons: tk("extras.unit.buttons"), videos: tk("extras.unit.videos"), products: tk("extras.unit.products"), bookings: tk("extras.unit.bookings"),
  photos: tk("extras.unit.photos"), events: tk("extras.unit.events"), people: tk("extras.unit.people"), domains: tk("extras.unit.domains"),
};

/** The name of a unit ("products") in the screen's language; an unknown unit is shown as the API sent it. */
export function unitLabel(t: TFunction, unit: string): string {
  const key = UNIT[unit];
  return key ? t(key) : unit;
}

const ONE: Record<string, MessageKey> = {
  buttons: tk("extras.unitOne.buttons"), videos: tk("extras.unitOne.videos"), products: tk("extras.unitOne.products"), bookings: tk("extras.unitOne.bookings"),
  photos: tk("extras.unitOne.photos"), events: tk("extras.unitOne.events"), people: tk("extras.unitOne.people"), domains: tk("extras.unitOne.domains"),
};

/** The unit next to a number: singular for one ("1 video"), plural otherwise ("5 products"). */
export function countedUnit(t: TFunction, n: number, unit: string): string {
  const one = n === 1 ? ONE[unit] : undefined;
  return one ? t(one) : unitLabel(t, unit);
}

export function useUnitName(): (unit: string) => string {
  const { t } = useI18n();
  return (unit) => unitLabel(t, unit);
}

/** "Up to 5 products" for a section or the base, "+20 products" for a pack. */
export function limitText(t: TFunction, e: Pick<Extra, "kind" | "limit_value" | "limit_unit">, _unitName: (u: string) => string, number: (n: number) => string): string {
  if (e.limit_value === null) return "";
  const n = number(e.limit_value);
  const unit = countedUnit(t, e.limit_value, e.limit_unit);
  return e.kind === "limit_pack" ? t("extras.limitPlus", { n, unit }) : t("extras.limitUpTo", { n, unit });
}
