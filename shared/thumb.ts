// Small product pictures in lists load from a ~200 px JPEG (see server/http-cache.ts) instead of the full PNG;
// Walmart's image CDN resizes on request.
export function thumbUrl(url: string | null | undefined) {
  if (!url) return url ?? null;
  if (/^https:\/\/i5\.walmartimages\.com\/[^?]+$/.test(url)) return `${url}?odnHeight=96&odnWidth=96&odnBg=FFFFFF`;
  return /^\/(?:product-images|review-product-images)\//.test(url) ? `/thumb${url}` : url;
}
