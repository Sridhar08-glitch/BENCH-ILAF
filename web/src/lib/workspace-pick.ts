// Which workspace the app opens: remembered in this browser. Sign-up of a Company or Enterprise account sets it to the new company.
export const WORKSPACE_STORE = "bench.workspace";

export function rememberWorkspace(id: string | null | undefined, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  if (!id) return;
  try {
    storage?.setItem(WORKSPACE_STORE, id);
  } catch {
    /* storage unavailable: the app opens the first workspace instead */
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
