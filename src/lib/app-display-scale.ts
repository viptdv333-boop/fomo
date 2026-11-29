/** Browser event coordinates are in viewport pixels, even when app layout uses CSS zoom. */
export function appDisplayScale(): number {
  if (typeof document === "undefined") return 1;
  const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom);
  return zoom > 0 ? zoom : 1;
}
