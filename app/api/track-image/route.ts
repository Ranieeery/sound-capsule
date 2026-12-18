import { NextResponse } from 'next/server';
import { createRateLimiter, getClientIp, isCrossSiteRequest } from '@/lib/apiSecurity';
import { cdnCacheHeaders, NO_STORE_HEADERS } from '@/lib/httpCache';
import { APP_USER_AGENT } from '@/lib/site';
import { pickBestTrackMatch, type DeezerTrackLike } from '@/lib/trackMatch';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CACHE_HEADERS = cdnCacheHeaders(86_400, 604_800, 86_400);
const DEEZER_TIMEOUT_MS = 8_000;
const MAX_PARAM_LENGTH = 256;

const rateLimiter = createRateLimiter({ maxRequests: 60, windowMs: 60_000 });

interface DeezerTrack extends DeezerTrackLike {
  id?: number;
}

interface DeezerTrackSearchResponse {
  data?: DeezerTrack[];
  error?: { message?: string; type?: string; code?: number } | string;
}

class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamError';
  }
}

function fail(
  code: string,
  message: string,
  status: number,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(
    { error: code, message },
    { status, headers: { ...NO_STORE_HEADERS, ...extraHeaders } },
  );
}

function isValidQueryParam(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_PARAM_LENGTH &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

async function searchDeezerTracks(query: string): Promise<DeezerTrack[]> {
  const searchUrl = new URL('https://api.deezer.com/search/track');
  searchUrl.searchParams.set('q', query);
  searchUrl.searchParams.set('limit', '10');

  const upstream = await fetch(searchUrl, {
    headers: {
      Accept: 'application/json',
      'User-Agent': APP_USER_AGENT,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(DEEZER_TIMEOUT_MS),
  });

  if (!upstream.ok) {
    throw new UpstreamError(`Deezer responded with ${upstream.status}.`);
  }

  let payload: DeezerTrackSearchResponse;
  try {
    payload = (await upstream.json()) as DeezerTrackSearchResponse;
  } catch {
    throw new UpstreamError('Deezer returned an invalid response.');
  }

  if (payload.error) {
    throw new UpstreamError('Deezer search failed.');
  }

  return Array.isArray(payload.data) ? payload.data : [];
}

export async function GET(request: Request): Promise<NextResponse> {
  if (isCrossSiteRequest(request)) {
    return fail('forbidden', 'Cross-site requests are not allowed.', 403);
  }

  const clientIp = getClientIp(request);
  if (clientIp) {
    const rate = rateLimiter.check(clientIp);
    if (!rate.allowed) {
      return fail('rate_limit', 'Too many requests. Please try again shortly.', 429, {
        'Retry-After': String(rate.retryAfterSeconds),
      });
    }
  }

  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return fail('invalid_request', 'Malformed request URL.', 400);
  }

  const artist = (requestUrl.searchParams.get('artist') ?? '').trim();
  const track = (requestUrl.searchParams.get('track') ?? '').trim();

  if (!isValidQueryParam(artist) || !isValidQueryParam(track)) {
    return fail('invalid_request', 'Valid artist and track names are required.', 400);
  }

  try {
    const safeArtist = artist.replace(/"/g, '');
    const safeTrack = track.replace(/"/g, '');
    const strictCandidates = await searchDeezerTracks(
      `artist:"${safeArtist}" track:"${safeTrack}"`,
    );
    let best = pickBestTrackMatch(artist, track, strictCandidates);

    if (!best) {
      const fallbackCandidates = await searchDeezerTracks(`${artist} ${track}`);
      best = pickBestTrackMatch(artist, track, fallbackCandidates);
    }

    if (!best) {
      return fail('not_found', 'No matching Deezer track with an album cover.', 404);
    }

    return NextResponse.json(
      {
        imageUrl: best.imageUrl,
        albumTitle: best.track.album?.title ?? null,
        matchScore: Number(best.score.toFixed(3)),
        source: 'deezer',
      },
      { headers: CACHE_HEADERS },
    );
  } catch (error) {
    const isTimeout =
      error instanceof DOMException &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    return fail(
      isTimeout ? 'upstream_timeout' : 'upstream_error',
      isTimeout
        ? 'Deezer timed out.'
        : error instanceof UpstreamError
          ? error.message
          : 'Could not reach Deezer.',
      isTimeout ? 504 : 502,
    );
  }
}
