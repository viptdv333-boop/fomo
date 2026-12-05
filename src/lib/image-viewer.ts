/** Image-viewer geometry is measured in viewport pixels, independently of app CSS zoom. */
export interface ImageSize { width: number; height: number }
export interface ImageView { k: number; x: number; y: number }
export const IMAGE_PADDING = 16;
export const imageZoom = (k: number) => Math.min(8, Math.max(1, k));
export function fitImage(natural: ImageSize, viewport: ImageSize): ImageSize {
  if (natural.width <= 0 || natural.height <= 0) return { width: 0, height: 0 };
  const k = Math.min(1, Math.max(1, viewport.width - 2 * IMAGE_PADDING) / natural.width, Math.max(1, viewport.height - 2 * IMAGE_PADDING) / natural.height);
  return { width: natural.width * k, height: natural.height * k };
}
export function clampImageView(view: ImageView, image: ImageSize, viewport: ImageSize): ImageView {
  const k = imageZoom(view.k);
  const x = Math.max(0, (image.width * k - Math.max(1, viewport.width - 2 * IMAGE_PADDING)) / 2);
  const y = Math.max(0, (image.height * k - Math.max(1, viewport.height - 2 * IMAGE_PADDING)) / 2);
  return { k, x: Math.max(-x, Math.min(x, view.x)), y: Math.max(-y, Math.min(y, view.y)) };
}
export function zoomImageView(view: ImageView, k: number, anchor: { x: number; y: number }, image: ImageSize, viewport: ImageSize, pan = { x: 0, y: 0 }): ImageView {
  const next = imageZoom(k), ratio = next / view.k;
  return clampImageView({ k: next, x: anchor.x + (view.x - anchor.x) * ratio + pan.x, y: anchor.y + (view.y - anchor.y) * ratio + pan.y }, image, viewport);
}
