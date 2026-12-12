/* useActiveSection — scroll-spy for "On this page" (AC-9): the active entry is the last section
   whose top has passed a line just under the top of the scroll container (the card's
   scroll-margin), so after a jump the clicked section is the one highlighted. The page scrolls
   inside the app shell's container, not the window, so the line is measured from that container. */
"use client";

import { useCallback, useEffect, useState } from "react";

/** Matches the cards' `scrollMarginTop` (SectionCard/styles.ts) plus a little slack. */
const ACTIVATION_OFFSET = 72 + 16;

/** Nearest ancestor that scrolls vertically; `null` means the document itself scrolls. */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/** Pure pick: last id whose top is at or above `line`; the last id once scrolled to the bottom. */
export function pickActiveSection(
  ids: readonly string[],
  tops: readonly (number | null)[],
  line: number,
  atBottom: boolean,
): string | null {
  const last = ids[ids.length - 1];
  if (last === undefined) return null;
  if (atBottom) return last;
  let active: string | null = ids[0] ?? null;
  ids.forEach((id, i) => {
    const top = tops[i];
    if (top !== null && top !== undefined && top <= line) active = id;
  });
  return active;
}

/**
 * @param ids section element ids in page order (a stable reference)
 * @param enabled false while the sections are not rendered (loading, clone missing)
 * @returns the active id and `select`, which highlights a clicked entry at once
 */
export function useActiveSection(
  ids: readonly string[],
  enabled: boolean,
): { activeId: string | null; select: (id: string) => void } {
  const [activeId, setActiveId] = useState<string | null>(ids[0] ?? null);

  useEffect(() => {
    if (!enabled) return;
    const first = ids.map((id) => document.getElementById(id)).find(Boolean);
    if (!first) return;
    const container = scrollParentOf(first);
    let frame = 0;

    const update = () => {
      frame = 0;
      const rootTop = container ? container.getBoundingClientRect().top : 0;
      const scrollTop = container ? container.scrollTop : window.scrollY;
      const viewHeight = container ? container.clientHeight : window.innerHeight;
      const scrollHeight = container ? container.scrollHeight : document.documentElement.scrollHeight;
      const atBottom = scrollTop > 0 && scrollTop + viewHeight >= scrollHeight - 2;
      const tops = ids.map((id) => document.getElementById(id)?.getBoundingClientRect().top ?? null);
      setActiveId(pickActiveSection(ids, tops, rootTop + ACTIVATION_OFFSET, atBottom));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    const target: HTMLElement | Window = container ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();
    return () => {
      target.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ids, enabled]);

  const select = useCallback((id: string) => setActiveId(id), []);
  return { activeId, select };
}
