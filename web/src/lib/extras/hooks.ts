"use client";

import { useQuery } from "@tanstack/react-query";
import { extrasApi, extrasKeys, type Catalogue, type Entitlements, type Purchase } from "./api";

/** The extras for sale (public). Cached for a few minutes: staff change prices rarely. */
export function useCatalogue(enabled = true) {
  return useQuery<Catalogue>({ queryKey: extrasKeys.catalogue, queryFn: extrasApi.catalogue, enabled, staleTime: 120_000 });
}

/** Every card bought in a personal workspace. */
export function usePurchases(ws: string, enabled = true) {
  return useQuery<Purchase[]>({ queryKey: extrasKeys.purchases(ws), queryFn: () => extrasApi.purchases(ws), enabled: enabled && !!ws });
}

/** What a card may use. An API without the endpoint (or an error) reads as "unknown", which never locks anything. */
export function useEntitlements(card: string, enabled = true) {
  return useQuery<Entitlements | null>({
    queryKey: extrasKeys.entitlements(card),
    queryFn: () => extrasApi.entitlements(card).catch(() => null),
    enabled: enabled && !!card,
    staleTime: 15_000,
  });
}
