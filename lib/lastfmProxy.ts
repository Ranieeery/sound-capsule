import { NextResponse } from 'next/server';
import { createRateLimiter, getClientIp, isCrossSiteRequest } from '@/lib/apiSecurity';
import { cdnCacheHeaders, NO_STORE_HEADERS } from '@/lib/httpCache';
import { APP_USER_AGENT } from '@/lib/site';

const LASTFM_ENDPOINT = 'https://ws.audioscrobbler.com/2.0/';
const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
const UPSTREAM_TIMEOUT_MS = 10_000;
const MAX_RANGE_SECONDS = 95 * 86_400;
const MAX_CHART_RANGE_SECONDS = 370 * 86_400;

const ALLOWED_PARAMS: Record<string, readonly string[]> = {
  'user.getInfo': ['user'],
  'user.getRecentTracks': ['user', 'from', 'to', 'page', 'limit'],
  'track.getInfo': ['artist', 'track', 'autocorrect'],
};

const WRAPPED_ALLOWED_PARAMS: Record<string, readonly string[]> = {
  ...ALLOWED_PARAMS,
  'user.getWeeklyArtistChart': ['user', 'from', 'to'],
  'user.getWeeklyTrackChart': ['user', 'from', 'to'],
  'user.getWeeklyAlbumChart': ['user', 'from', 'to'],
  'user.getTopArtists': ['user', 'period', 'limit', 'page'],
  'user.getTopTracks': ['user', 'period', 'limit', 'page'],
  'user.getTopAlbums': ['user', 'period', 'limit', 'page'],
};

const WEEKLY_CHART_METHODS = new Set([
  'user.getWeeklyArtistChart',
  'user.getWeeklyTrackChart',
  'user.getWeeklyAlbumChart',
]);

const VALID_PERIODS = new Set(['overall', '7day', '1month', '3month', '6month', '12month']);

const INTEGER_BOUNDS: Record<string, readonly [number, number]> = {
  from: [0, 4_102_444_800],
  to: [0, 4_102_444_800],
  page: [1, 250],
  limit: [1, 200],
};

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

/** Stable metadata and closed historical windows can be cached much longer. */
function cacheHeadersFor(method: string, toSeconds?: number): Record<string, string> {
  if (method === 'track.getInfo') {
    return cdnCacheHeaders(86_400, 604_800, 86_400);
  }
  if (
    (method === 'user.getRecentTracks' || WEEKLY_CHART_METHODS.has(method)) &&
    typeof toSeconds === 'number' &&
    toSeconds < Math.floor(Date.now() / 1000) - 3_600
  ) {
    return cdnCacheHeaders(3_600, 86_400);
  }
  return cdnCacheHeaders(300, 60);
}

function sanitizeText(value: string, maxLength: number): string | null {
  if (value.length === 0 || value.length > maxLength) return null;
  // Control characters could break logs/upstream requests.
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

function parseUpstreamRetryAfter(headerValue: string | null): string {
  const numeric = Number(headerValue?.trim());
  if (Number.isFinite(numeric) && numeric >= 1 && numeric <= 120) {
    return String(Math.ceil(numeric));
  }
  return '5';
}

function normalizeExclusionKey(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function extractArtistName(entry: unknown, isArtistObject: boolean): string {
  if (typeof entry !== 'object' || entry === null) return '';
  const record = entry as Record<string, unknown>;
  if (isArtistObject) {
    if (typeof record.name === 'string') return record.name;
    if (typeof record['#text'] === 'string') return record['#text'];
    return '';
  }
  const artist = record.artist;
  if (typeof artist === 'string') return artist;
  if (typeof artist === 'object' && artist !== null) {
    const artistRecord = artist as Record<string, unknown>;
    if (typeof artistRecord['#text'] === 'string') return artistRecord['#text'];
    if (typeof artistRecord.name === 'string') return artistRecord.name;
  }
  return '';
}

function parseWrappedExclusionRules(raw: string | undefined): Map<string, Set<string>> {
  const rules = new Map<string, Set<string>>();
  if (!raw) return rules;
  for (const chunk of raw.split(/[;\r\n]+/)) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const userKey = normalizeExclusionKey(trimmed.slice(0, colonIdx).replace(/^@/, ''));
    if (!userKey) continue;
    const artistNames = trimmed
      .slice(colonIdx + 1)
      .split(',')
      .map((name) => normalizeExclusionKey(name))
      .filter(Boolean);
    if (artistNames.length === 0) continue;
    let bucket = rules.get(userKey);
    if (!bucket) {
      bucket = new Set<string>();
      rules.set(userKey, bucket);
    }
    for (const name of artistNames) {
      bucket.add(name);
    }
  }
  return rules;
}

function filterListByExcludedArtists(
  raw: unknown,
  excluded: ReadonlySet<string>,
  isArtistObject: boolean,
): unknown {
  if (raw === undefined || raw === null) return raw;
  const items = Array.isArray(raw) ? raw : [raw];
  return items.filter((entry) => {
    const artistName = normalizeExclusionKey(extractArtistName(entry, isArtistObject));
    return !artistName || !excluded.has(artistName);
  });
}

function applyWrappedExclusions(
  method: string,
  payload: unknown,
  excluded: ReadonlySet<string>,
): unknown {
  if (typeof payload !== 'object' || payload === null || excluded.size === 0) {
    return payload;
  }
  const root = payload as Record<string, unknown>;
  const targetMap: Record<string, { container: string; listKey: string; isArtistObject: boolean }> = {
    'user.getWeeklyArtistChart': { container: 'weeklyartistchart', listKey: 'artist', isArtistObject: true },
    'user.getWeeklyTrackChart': { container: 'weeklytrackchart', listKey: 'track', isArtistObject: false },
    'user.getWeeklyAlbumChart': { container: 'weeklyalbumchart', listKey: 'album', isArtistObject: false },
    'user.getTopArtists': { container: 'topartists', listKey: 'artist', isArtistObject: true },
    'user.getTopTracks': { container: 'toptracks', listKey: 'track', isArtistObject: false },
    'user.getRecentTracks': { container: 'recenttracks', listKey: 'track', isArtistObject: false },
  };
  const spec = targetMap[method];
  if (!spec) return payload;
  const container = root[spec.container];
  if (typeof container !== 'object' || container === null) return payload;
  const containerRecord = container as Record<string, unknown>;
  return {
    ...root,
    [spec.container]: {
      ...containerRecord,
      [spec.listKey]: filterListByExcludedArtists(
        containerRecord[spec.listKey],
        excluded,
        spec.isArtistObject,
      ),
    },
  };
}

export interface LastfmProxyOptions {
  maxRequests: number;
  windowMs: number;
  allowWrappedMethods?: boolean;
}

/**
 * Creates a stateless proxy handler for our strict whitelist of Last.fm API
 * methods, allowing routes with different rate-limit budgets to share the exact
 * same validation, security, and caching contract.
 */
export function createLastfmProxyHandler(
  options: LastfmProxyOptions,
): (request: Request) => Promise<NextResponse> {
  const rateLimiter = createRateLimiter({
    maxRequests: options.maxRequests,
    windowMs: options.windowMs,
  });

  return async function GET(request: Request): Promise<NextResponse> {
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

    const methodMap = options.allowWrappedMethods ? WRAPPED_ALLOWED_PARAMS : ALLOWED_PARAMS;
    const method = requestUrl.searchParams.get('method') ?? '';
    const allowedParams = methodMap[method];
    if (!allowedParams) {
      return fail('invalid_request', 'Unsupported Last.fm method.', 400);
    }

    const apiKey = process.env.LASTFM_API_KEY?.trim();
    if (!apiKey) {
      return fail('missing_api_key', 'LASTFM_API_KEY is not configured on the server.', 500);
    }

    const params = new URLSearchParams();

    for (const [key, value] of requestUrl.searchParams.entries()) {
      if (key === 'method') continue;

      // Never let callers override the key or the response format.
      if (key === 'api_key' || key === 'format') {
        return fail('invalid_request', `Parameter "${key}" is not allowed.`, 400);
      }

      if (!allowedParams.includes(key)) {
        return fail('invalid_request', `Unexpected parameter "${key}".`, 400);
      }

      const bounds = INTEGER_BOUNDS[key];
      if (bounds) {
        if (!/^\d+$/.test(value)) {
          return fail('invalid_request', `Parameter "${key}" must be an integer.`, 400);
        }
        const numeric = Number(value);
        if (numeric < bounds[0] || numeric > bounds[1]) {
          return fail('invalid_request', `Parameter "${key}" is out of range.`, 400);
        }
        params.set(key, String(numeric));
        continue;
      }

      if (key === 'autocorrect') {
        if (value !== '0' && value !== '1') {
          return fail('invalid_request', 'Parameter "autocorrect" must be 0 or 1.', 400);
        }
        params.set(key, value);
        continue;
      }

      if (key === 'period') {
        if (!VALID_PERIODS.has(value)) {
          return fail('invalid_request', 'Parameter "period" is invalid.', 400);
        }
        params.set(key, value);
        continue;
      }

      const sanitized = sanitizeText(value, key === 'user' ? 64 : 512);
      if (!sanitized) {
        return fail('invalid_request', `Parameter "${key}" is invalid.`, 400);
      }

      if (key === 'user' && !USERNAME_PATTERN.test(sanitized)) {
        return fail('invalid_request', `Parameter "${key}" is not a valid Last.fm username.`, 400);
      }

      params.set(key, sanitized);
    }

    const userOptionalMethod = method === 'track.getInfo';
    if (!userOptionalMethod && !params.has('user')) {
      return fail('invalid_request', 'Parameter "user" is required.', 400);
    }

    if (method === 'track.getInfo' && (!params.has('artist') || !params.has('track'))) {
      return fail('invalid_request', 'Parameters "artist" and "track" are required.', 400);
    }

    if (params.has('from') && params.has('to')) {
      const fromSeconds = Number(params.get('from'));
      const toSeconds = Number(params.get('to'));
      if (fromSeconds > toSeconds) {
        return fail('invalid_request', 'Parameter "from" must not be after "to".', 400);
      }
      const maxWindow = WEEKLY_CHART_METHODS.has(method)
        ? MAX_CHART_RANGE_SECONDS
        : MAX_RANGE_SECONDS;
      if (toSeconds - fromSeconds > maxWindow) {
        return fail(
          'invalid_request',
          'The requested date range exceeds the maximum allowed window.',
          400,
        );
      }
    }

    const upstreamUrl = new URL(LASTFM_ENDPOINT);
    upstreamUrl.searchParams.set('method', method);
    upstreamUrl.searchParams.set('api_key', apiKey);
    upstreamUrl.searchParams.set('format', 'json');
    params.forEach((value, key) => upstreamUrl.searchParams.set(key, value));

    try {
      const upstream = await fetch(upstreamUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': APP_USER_AGENT,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });

      if (upstream.status === 429) {
        return fail('rate_limit', 'Last.fm rate limit reached.', 429, {
          'Retry-After': parseUpstreamRetryAfter(upstream.headers.get('retry-after')),
        });
      }

      const text = await upstream.text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        return fail('upstream_error', 'Last.fm returned an invalid response.', 502);
      }

      const isErrorPayload =
        typeof payload === 'object' && payload !== null && Object.hasOwn(payload, 'error');

      if (isErrorPayload) {
        // Pass API errors through (the client maps error codes 6/17/29/...),
        // but never cache them on the CDN.
        return NextResponse.json(payload, {
          status: upstream.ok ? 400 : upstream.status,
          headers: NO_STORE_HEADERS,
        });
      }

      if (!upstream.ok) {
        return fail('upstream_error', `Last.fm responded with ${upstream.status}.`, 502);
      }

      const userParam = params.get('user');
      const excludedArtists =
        options.allowWrappedMethods && userParam
          ? parseWrappedExclusionRules(process.env.WRAPPED_EXCLUDE_RULES).get(
              normalizeExclusionKey(userParam),
            )
          : undefined;

      if (excludedArtists && excludedArtists.size > 0) {
        return NextResponse.json(applyWrappedExclusions(method, payload, excludedArtists), {
          headers: NO_STORE_HEADERS,
        });
      }

      return NextResponse.json(payload, {
        headers: cacheHeadersFor(method, params.has('to') ? Number(params.get('to')) : undefined),
      });
    } catch (error) {
      const isTimeout =
        error instanceof DOMException &&
        (error.name === 'TimeoutError' || error.name === 'AbortError');
      return fail(
        isTimeout ? 'upstream_timeout' : 'upstream_error',
        isTimeout ? 'Last.fm timed out.' : 'Could not reach Last.fm.',
        isTimeout ? 504 : 502,
      );
    }
  };
}
