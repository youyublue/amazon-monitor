// Small product pictures in lists load from a ~200 px JPEG (see server/http-cache.ts) instead of the full PNG.
export function thumbUrl(url: string | null | undefined) {
  if (!url) return url ?? null;
  return /^\/(?:product-images|review-product-images)\//.test(url) ? `/thumb${url}` : url;
}
