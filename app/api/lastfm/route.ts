import { createLastfmProxyHandler } from '@/lib/lastfmProxy';

/**
 * Thin, stateless proxy for a strict whitelist of Last.fm API methods.
 * The API key never leaves the server and every parameter is validated before
 * it is forwarded, so the browser cannot use this route as an open proxy.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = createLastfmProxyHandler({ maxRequests: 180, windowMs: 60_000 });
