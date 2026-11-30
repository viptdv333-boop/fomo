/** Keep the newest message visible across media loads without interrupting history reading. */
export function followMessageScroll(el: HTMLElement) {
  let pinned = true;
  let lastId: string | null = null;
  const bottom = () => { el.scrollTop = el.scrollHeight; };
  const onScroll = () => { pinned = el.scrollHeight - el.clientHeight - el.scrollTop < 80; };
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
    dispose() { resize.disconnect(); mutation.disconnect(); el.removeEventListener("scroll", onScroll); },
  };
}
