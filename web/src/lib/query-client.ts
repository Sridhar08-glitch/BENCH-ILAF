"use client";

// The React Query client when the page has one (the signed-in app and the other pages under Providers), or null on a page without it
// (the public pages), so a shared widget such as the language switcher can update a cache when there is one and still work without it.
import { QueryClientContext, type QueryClient } from "@tanstack/react-query";
import { useContext } from "react";

export function useOptionalQueryClient(): QueryClient | null {
  return useContext(QueryClientContext) ?? null;
}
