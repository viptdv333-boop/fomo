/** Visible viewport in unscaled browser pixels; CSS divides by the app's zoom. */
export function appViewportBounds(layoutHeight: number, visual?: { height: number; offsetTop: number; scale: number } | null) {
  const layout = Number.isFinite(layoutHeight) && layoutHeight > 0 ? layoutHeight : 1;
  // Pinch zoom changes the viewing window, not the application's layout.
  const end = visual && Math.abs(visual.scale - 1) < 0.02 && visual.height > 0 && Number.isFinite(visual.height + visual.offsetTop)
    ? Math.min(layout, Math.max(1, visual.height + Math.max(0, visual.offsetTop)))
    : layout;
  return { height: end, bottom: layout - end };
}
