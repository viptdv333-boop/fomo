/** Keep the newest message visible across media loads without interrupting history reading. */
export function followMessageScroll(el: HTMLElement) {
  let pinned = true;
  let lastId: string | null = null;
  let userScrollUntil = 0;
  let pointerDown = false;
  const bottom = () => { el.scrollTop = el.scrollHeight; };
  const userScroll = () => { userScrollUntil = performance.now() + 1500; };
  const onPointerDown = () => { pointerDown = true; userScroll(); };
  const onPointerUp = () => { pointerDown = false; };
  const onKey = (event: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) userScroll();
  };
  const onScroll = () => {
    const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
    // Scroll events also come from layout/scroll anchoring as cached pictures
    // expand on reopening a dialog. Only user input may release the bottom.
    if (pointerDown || performance.now() < userScrollUntil || !pinned) pinned = gap < 80;
    else if (gap > 1) bottom();
  };
  const resize = new ResizeObserver(() => { if (pinned) bottom(); });
  const observed = new Set<Element>();
  const observeChildren = () => {
    const children = new Set(el.children);
    for (const child of observed) if (!children.has(child)) { resize.unobserve(child); observed.delete(child); }
    for (const child of children) if (!observed.has(child)) { resize.observe(child); observed.add(child); }
  };
  // The scroll viewport stays the same size when a picture expands inside it.
  // Observe message rows too, including rows added after the initial fetch.
  resize.observe(el);
  observeChildren();
  const mutation = new MutationObserver(() => { observeChildren(); if (pinned) bottom(); });
  mutation.observe(el, { childList: true });
  el.addEventListener("scroll", onScroll, { passive: true });
  el.addEventListener("wheel", userScroll, { passive: true });
  el.addEventListener("touchmove", userScroll, { passive: true });
  el.addEventListener("pointerdown", onPointerDown, { passive: true });
  el.addEventListener("keydown", onKey);
  window.addEventListener("pointerup", onPointerUp, { passive: true });
  window.addEventListener("pointercancel", onPointerUp, { passive: true });
  return {
    update(id: string | null, mine: boolean, initialAnchor?: string | null) {
      if (!id) { lastId = null; pinned = true; return; }
      const first = lastId === null;
      if (id === lastId) return;
      lastId = id;
      const mark = first && initialAnchor ? el.querySelector<HTMLElement>(initialAnchor) : null;
      if (mark) {
        pinned = false;
        el.scrollTop += mark.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
      } else if (first || pinned || mine) {
        pinned = true;
        bottom();
      }
    },
    dispose() {
      resize.disconnect(); mutation.disconnect(); el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", userScroll); el.removeEventListener("touchmove", userScroll);
      el.removeEventListener("pointerdown", onPointerDown); el.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", onPointerUp); window.removeEventListener("pointercancel", onPointerUp);
    },
  };
}
