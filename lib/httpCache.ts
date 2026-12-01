/**
 * Cache headers that keep user-specific data out of the browser cache by default
 * (`browserMaxAgeSeconds = 0`), while allowing public catalog metadata/assets
 * to be cached by both the browser and the CDN.
 */
export function cdnCacheHeaders(
  sMaxAgeSeconds: number,
  staleWhileRevalidateSeconds = 60,
  browserMaxAgeSeconds = 0,
): Record<string, string> {
  const shared = `public, s-maxage=${sMaxAgeSeconds}, stale-while-revalidate=${staleWhileRevalidateSeconds}`;

  return {
    'Cache-Control':
      browserMaxAgeSeconds > 0
        ? `public, max-age=${browserMaxAgeSeconds}, stale-while-revalidate=${staleWhileRevalidateSeconds}`
        : 'public, max-age=0, must-revalidate',
    'CDN-Cache-Control': shared,
    'Vercel-CDN-Cache-Control': shared,
  };
}

export const NO_STORE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
};
