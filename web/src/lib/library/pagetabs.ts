// The two-tab pill of the Brand page styles (`<div class="pg-tb" aria-hidden="true"><span class="pg-on">Links</span><span>Menu</span></div>`).
// The engine draws it as plain decoration. In a live card page this file makes it real: the first tab is the card's links
// (scrolls back to the top of the card), the second is the extra sections under the card (scrolls to the first one).
// With no extra section the second tab would do nothing, so the whole pill is hidden. The first half of the file is pure
// logic (tested); the second half touches the DOM and is only called from CardBehaviour.

export const PILL = ".pg-tb[aria-hidden='true'],.pg-tb[role='tablist']";
/** The class the styles use for the selected tab. */
const ON = "pg-on";
/** The sections count as reached when their top is above this part of the view height. */
export const SECTIONS_LINE = 0.55;

// ---- pure logic

/** The pill only has a use when there is something under the card to go to. */
export function pillShown(sectionCount: number): boolean {
  return sectionCount > 0;
}

/**
 * The tab a key moves to (index 0 or 1 of `count`), or null when the key is not for tabs. Left and Right follow the
 * reading direction: in a right-to-left page Right goes to the previous tab.
 */
export function nextTabIndex(key: string, current: number, count: number, rtl = false): number | null {
  if (count < 1) return null;
  switch (key) {
    case "ArrowRight":
      return rtl ? (current - 1 + count) % count : (current + 1) % count;
    case "ArrowLeft":
      return rtl ? (current + 1) % count : (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export interface ScrollPos {
  /** Top and bottom of the sections area, and top and height of the visible area, all on the same screen scale. */
  sectionsTop: number;
  sectionsBottom: number;
  viewTop: number;
  viewHeight: number;
  /** The visible area is scrolled to the very end (and can scroll). */
  atEnd: boolean;
}

/** Which tab fits a scroll position: 1 once the sections have come up into the view (or the page ends with them in view), else 0. */
export function tabForScroll(p: ScrollPos): 0 | 1 {
  if (p.sectionsBottom <= p.viewTop) return 1;
  if (p.sectionsTop <= p.viewTop + p.viewHeight * SECTIONS_LINE) return 1;
  if (p.atEnd && p.sectionsTop < p.viewTop + p.viewHeight) return 1;
  return 0;
}

// ---- DOM

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The closest ancestor that scrolls on its own (the scrolling phone preview), null when the page itself scrolls, or false
 * when the card sits in a frame that shows the whole page scaled down (data-no-scroll): there is nothing to scroll.
 */
export function scrollParent(el: HTMLElement): HTMLElement | null | false {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    if (p.hasAttribute("data-no-scroll")) return false;
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll" || o === "overlay") && p.scrollHeight > p.clientHeight + 1) return p;
  }
  return null;
}

/** The marked block that holds the extra sections, when it has at least one. */
export function findSections(root: HTMLElement): HTMLElement | null {
  const host = root.parentElement ?? document.body;
  const box = host.querySelector<HTMLElement>("[data-card-sections]");
  return box && pillShown(box.childElementCount) ? box : null;
}

const tabsOf = (pill: HTMLElement) => Array.from(pill.children).filter((c): c is HTMLElement => c instanceof HTMLElement && c.tagName === "SPAN");

let uid = 0;
function idOf(el: HTMLElement, prefix: string) {
  if (!el.id) el.id = `${prefix}-${++uid}`;
  return el.id;
}

/** Mark which tab is selected: the style's own class, aria-selected and the roving tabindex. */
export function select(pill: HTMLElement, index: number) {
  tabsOf(pill).forEach((t, i) => {
    t.classList.toggle(ON, i === index);
    t.setAttribute("aria-selected", String(i === index));
    t.tabIndex = i === index ? 0 : -1;
  });
}

/** Scroll to the top of the card (tab 0) or to the first extra section (tab 1), inside the closest scrolling area. */
function scrollToTab(root: HTMLElement, index: number) {
  const sections = findSections(root);
  const target = index === 0 ? root.querySelector<HTMLElement>(".cfl") : sections?.firstElementChild instanceof HTMLElement ? sections.firstElementChild : sections;
  if (!target) return;
  const sc = scrollParent(target);
  if (sc === false) return;
  const top = target.getBoundingClientRect().top - (sc ? sc.getBoundingClientRect().top : 0) + (sc ? sc.scrollTop : window.scrollY) - (index === 0 ? 0 : 8);
  const behavior = reduced() ? "auto" : "smooth";
  if (sc) sc.scrollTo({ top: Math.max(0, top), behavior });
  else window.scrollTo({ top: Math.max(0, top), behavior });
}

/** A tab was chosen: select it and scroll. */
export function activate(root: HTMLElement, pill: HTMLElement, index: number, focus = false) {
  const tabs = tabsOf(pill);
  if (!tabs[index]) return;
  select(pill, index);
  if (focus) tabs[index].focus({ preventScroll: true });
  lockUntil = performance.now() + 900;
  scrollToTab(root, index);
}

/** While a tap scrolls the page, the scroll position does not change the selection (it would flicker on the way). */
let lockUntil = 0;

/** The tab (inside a pill) an event came from, with its pill and index. */
export function tabFromTarget(t: EventTarget | null): { pill: HTMLElement; index: number } | null {
  const tab = (t as HTMLElement | null)?.closest?.<HTMLElement>("[role='tab']");
  const pill = tab?.parentElement;
  if (!tab || !pill || !pill.matches(".pg-tb[role='tablist']")) return null;
  return { pill, index: tabsOf(pill).indexOf(tab) };
}

/** Left, Right, Home, End and Enter or Space on a tab. Returns true when the key was used. */
export function onTabKey(root: HTMLElement, e: { key: string; target: EventTarget | null; preventDefault(): void }): boolean {
  const hit = tabFromTarget(e.target);
  if (!hit) return false;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    activate(root, hit.pill, hit.index, true);
    return true;
  }
  const rtl = getComputedStyle(hit.pill).direction === "rtl";
  const next = nextTabIndex(e.key, hit.index, tabsOf(hit.pill).length, rtl);
  if (next === null) return false;
  e.preventDefault();
  activate(root, hit.pill, next, true);
  return true;
}

/**
 * Turn the pills of a card page into a tab control, or hide them when there is no extra section. Runs again when the
 * sections appear or go (the editor loads them late). Returns what to call when the page goes away.
 */
export function setupPageTabs(root: HTMLElement): () => void {
  const pills = () => Array.from(root.querySelectorAll<HTMLElement>(PILL)).filter((p) => tabsOf(p).length === 2);
  let frame = 0;

  const apply = () => {
    frame = 0;
    const sections = findSections(root);
    pills().forEach((pill) => {
      if (!sections) {
        pill.hidden = true;
        return;
      }
      pill.hidden = false;
      if (pill.getAttribute("role") !== "tablist") {
        pill.setAttribute("role", "tablist");
        pill.removeAttribute("aria-hidden");
        const [first] = tabsOf(pill);
        const card = root.querySelector<HTMLElement>(".pg-top") ?? root;
        first.setAttribute("aria-controls", idOf(card, "cf-top"));
        tabsOf(pill).forEach((t) => {
          t.setAttribute("role", "tab");
          t.style.cursor = "pointer";
        });
        select(pill, first.classList.contains(ON) ? 0 : 1);
      }
      tabsOf(pill)[1].setAttribute("aria-controls", idOf(sections, "cf-sections"));
    });
    follow();
  };
  const later = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };

  // The selected tab follows the scroll position.
  let pending = 0;
  const follow = () => {
    pending = 0;
    const sections = findSections(root);
    if (!sections || performance.now() < lockUntil) return;
    const sc = scrollParent(sections);
    if (sc === false) return;
    const sr = sections.getBoundingClientRect();
    const vr = sc ? sc.getBoundingClientRect() : null;
    const tab = tabForScroll({
      sectionsTop: sr.top,
      sectionsBottom: sr.bottom,
      viewTop: vr ? vr.top : 0,
      viewHeight: vr ? vr.height : window.innerHeight,
      atEnd: sc ? sc.scrollTop > 0 && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 2 : window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2,
    });
    pills().forEach((p) => p.getAttribute("role") === "tablist" && select(p, tab));
  };
  const onScroll = () => {
    if (!pending) pending = requestAnimationFrame(follow);
  };

  apply();
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  const host = root.parentElement;
  const mo = host ? new MutationObserver(later) : null;
  mo?.observe(host!, { childList: true, subtree: true });
  return () => {
    document.removeEventListener("scroll", onScroll, { capture: true });
    window.removeEventListener("resize", onScroll);
    mo?.disconnect();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(pending);
  };
}
