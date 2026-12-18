import { createLastfmProxyHandler } from '@/lib/lastfmProxy';

/**
 * Dedicated Last.fm proxy route for the annual Sound Wrapped scan, with a
 * higher per-IP rate-limit budget suited for 4 quarterly blocks (~900 req/min).
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = createLastfmProxyHandler({
  maxRequests: 900,
  windowMs: 60_000,
  allowWrappedMethods: true,
});
