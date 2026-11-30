"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { followMessageScroll } from "@/lib/message-scroll";

export function useMessageScroll(box: RefObject<HTMLDivElement | null>, thread: string | null, lastId: string | null, mine: boolean, initialAnchor?: string | null) {
  const active = useRef<{ el: HTMLElement; thread: string | null; follow: ReturnType<typeof followMessageScroll> } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || active.current?.el !== el || active.current?.thread !== thread) {
      active.current?.follow.dispose();
      active.current = el ? { el, thread, follow: followMessageScroll(el) } : null;
    }
    active.current?.follow.update(lastId, mine, initialAnchor);
  });
  useLayoutEffect(() => () => { active.current?.follow.dispose(); active.current = null; }, []);
}
