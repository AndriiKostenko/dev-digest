/* useActiveSection — scroll-spy for "On this page" (AC-9): the active entry is the topmost section
   card that is inside the viewport. Synchronises with the DOM through IntersectionObserver. */
"use client";

import { useEffect, useState } from "react";

/** Treat the band under the sticky top bar as the "top" of the viewport. */
const ROOT_MARGIN = "-64px 0px -40% 0px";

/**
 * @param ids section element ids in page order (a stable reference)
 * @param enabled false while the sections are not rendered (loading, clone missing)
 */
export function useActiveSection(ids: readonly string[], enabled: boolean): string | null {
  const [active, setActive] = useState<string | null>(ids[0] ?? null);

  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target.id);
          else visible.delete(e.target.id);
        }
        const top = ids.find((id) => visible.has(id));
        if (top) setActive(top);
      },
      { rootMargin: ROOT_MARGIN },
    );
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [ids, enabled]);

  return active;
}
