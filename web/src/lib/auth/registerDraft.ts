"use client";

// What the person has typed on the sign-up page, shared with the live card preview next to the form (a tiny external store,
// so the server rendered page shell and the form can stay separate components). Nothing is sent anywhere.
import { useSyncExternalStore } from "react";

let name = "";
const subscribers = new Set<() => void>();

export function setDraftName(value: string): void {
  if (value === name) return;
  name = value;
  subscribers.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
};

export function useDraftName(): string {
  return useSyncExternalStore(subscribe, () => name, () => "");
}
