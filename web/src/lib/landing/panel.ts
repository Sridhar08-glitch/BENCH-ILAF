// A tiny link between the buttons of the home page and the black sign-in panel: "Login" and "Claim yours" open the right tab and scroll to it.
export type PanelTab = "in" | "up";
export const OPEN_PANEL_EVENT = "home:open-panel";

export function openPanel(tab: PanelTab) {
  window.dispatchEvent(new CustomEvent<{ tab: PanelTab }>(OPEN_PANEL_EVENT, { detail: { tab } }));
  const node = document.getElementById("signin");
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  node?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
}
