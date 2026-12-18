import { NextResponse } from 'next/server';
import { createRateLimiter, getClientIp, isCrossSiteRequest } from '@/lib/apiSecurity';
import { cdnCacheHeaders, NO_STORE_HEADERS } from '@/lib/httpCache';
import { APP_USER_AGENT } from '@/lib/site';

/**
 * Same-origin image proxy for Deezer and Last.fm CDNs. Serving covers from our
 * origin keeps the Canvas 2D PNG export free of "tainted canvas" errors, while
 * the strict host whitelist, manual redirect validation, MIME allowlist, and
 * stream byte cap prevent this route from becoming an SSRF or XSS vector.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CACHE_HEADERS = cdnCacheHeaders(86_400, 604_800, 86_400);
const DEEZER_HOST_PATTERN = /(^|\.)dzcdn\.net$/i;
const LASTFM_IMAGE_HOST_PATTERN = /^lastfm\.freetls\.fastly\.net$/i;
const UPSTREAM_TIMEOUT_MS = 10_000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

const rateLimiter = createRateLimiter({ maxRequests: 60, windowMs: 60_000 });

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

function isAllowedImageUrl(value: URL): boolean {
  return (
    value.protocol === 'https:' &&
    !value.username &&
    !value.password &&
    value.port === '' &&
    (DEEZER_HOST_PATTERN.test(value.hostname) ||
      LASTFM_IMAGE_HOST_PATTERN.test(value.hostname))
  );
}

function enforceMaxBytes(maxBytes: number): TransformStream<Uint8Array, Uint8Array> {
  let totalBytes = 0;
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        controller.error(new Error('Image exceeded maximum size.'));
        return;
      }
      controller.enqueue(chunk);
    },
  });
}

export async function GET(request: Request): Promise<Response> {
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

  const rawUrl = requestUrl.searchParams.get('url');
  if (!rawUrl) {
    return fail('invalid_request', 'Parameter "url" is required.', 400);
  }

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return fail('invalid_request', 'Parameter "url" must be a valid URL.', 400);
  }

  if (!isAllowedImageUrl(target)) {
    return fail('invalid_request', 'Only https://*.dzcdn.net images are allowed.', 400);
  }

  try {
    let currentUrl = target;
    let upstream: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const response = await fetch(currentUrl, {
        headers: {
          Accept: 'image/*',
          'User-Agent': APP_USER_AGENT,
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'manual',
      });

      if (response.url && !isAllowedImageUrl(new URL(response.url))) {
        await response.body?.cancel().catch(() => {});
        return fail('invalid_request', 'Image redirect left the allowed host.', 400);
      }

      if (REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => {});

        if (!location || hop === MAX_REDIRECTS) {
          return fail('upstream_error', 'Too many or invalid redirects from image host.', 502);
        }

        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          return fail('invalid_request', 'Image redirect URL is invalid.', 400);
        }

        if (!isAllowedImageUrl(nextUrl)) {
          return fail('invalid_request', 'Image redirect left the allowed host.', 400);
        }

        currentUrl = nextUrl;
        continue;
      }

      upstream = response;
      break;
    }

    if (!upstream) {
      return fail('upstream_error', 'Too many redirects from image host.', 502);
    }

    if (!upstream.ok) {
      await upstream.body?.cancel().catch(() => {});
      return fail('upstream_error', `Image host responded with ${upstream.status}.`, 502);
    }

    const rawContentType = upstream.headers.get('content-type') ?? '';
    const mime = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!ALLOWED_IMAGE_MIMES.has(mime)) {
      await upstream.body?.cancel().catch(() => {});
      return fail('upstream_error', 'The upstream resource is not a supported image.', 502);
    }

    const declaredLength = Number(upstream.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
      await upstream.body?.cancel().catch(() => {});
      return fail('payload_too_large', 'The image is too large.', 413);
    }

    if (!upstream.body) {
      return fail('upstream_error', 'The image host returned an empty body.', 502);
    }

    // Stream through a byte-counter transform so chunked responses without a
    // Content-Length header cannot exceed MAX_IMAGE_BYTES.
    const headers: Record<string, string> = {
      ...CACHE_HEADERS,
      'Content-Type': mime,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
    };
    if (declaredLength > 0) {
      headers['Content-Length'] = String(declaredLength);
    }

    return new Response(upstream.body.pipeThrough(enforceMaxBytes(MAX_IMAGE_BYTES)), {
      status: 200,
      headers,
    });
  } catch (error) {
    const isTimeout =
      error instanceof DOMException &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    return fail(
      isTimeout ? 'upstream_timeout' : 'upstream_error',
      isTimeout ? 'Image host timed out.' : 'Could not download the image.',
      isTimeout ? 504 : 502,
    );
  }
}
