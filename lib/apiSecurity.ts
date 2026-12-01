export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitResult;
  reset(): void;
}

export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  maxTrackedIps?: number;
}

function collectAllowedOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();
  let requestProtocol = 'https:';

  try {
    const parsedUrl = new URL(request.url);
    allowed.add(parsedUrl.origin);
    requestProtocol = parsedUrl.protocol;
  } catch {
    // Ignore malformed request URL; route handlers still validate it.
  }

  const forwardedProtoRaw = request.headers
    .get('x-forwarded-proto')
    ?.split(',')[0]
    ?.trim()
    .toLowerCase();
  const forwardedProto =
    forwardedProtoRaw === 'http' || forwardedProtoRaw === 'https'
      ? `${forwardedProtoRaw}:`
      : 'https:';

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwardedHost) {
    allowed.add(`https://${forwardedHost}`);
    allowed.add(`${forwardedProto}//${forwardedHost}`);
  }

  const host = request.headers.get('host')?.split(',')[0]?.trim();
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`${requestProtocol}//${host}`);
  }

  return allowed;
}

/**
 * Blocks cross-site browser calls to our API routes while still allowing
 * same-origin requests, Vercel preview hosts, localhost, and server/test calls
 * without browser origin headers.
 */
export function isCrossSiteRequest(request: Request): boolean {
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite === 'cross-site') {
    return true;
  }

  const allowedOrigins = collectAllowedOrigins(request);
  const originHeader = request.headers.get('origin')?.trim();

  if (originHeader !== undefined) {
    if (originHeader === 'null' || originHeader === '') {
      return true;
    }
    try {
      const origin = new URL(originHeader).origin;
      return !allowedOrigins.has(origin);
    } catch {
      return true;
    }
  }

  const refererHeader = request.headers.get('referer')?.trim();
  if (!secFetchSite && refererHeader) {
    try {
      const refererOrigin = new URL(refererHeader).origin;
      return !allowedOrigins.has(refererOrigin);
    } catch {
      return true;
    }
  }

  return false;
}

/** Extracts the client IP address from standard proxy headers. */
export function getClientIp(request: Request): string | null {
  for (const header of ['x-vercel-forwarded-for', 'x-forwarded-for', 'x-real-ip']) {
    const raw = request.headers.get(header);
    if (!raw) continue;
    const first = raw.split(',')[0]?.trim();
    if (first) return first;
  }
  return null;
}

/**
 * Bounded fixed-window in-memory rate limiter keyed by client IP.
 */
export function createRateLimiter(options: RateLimiterOptions): RateLimiter {
  const { maxRequests, windowMs, maxTrackedIps = 2_000 } = options;
  const entries = new Map<string, { count: number; resetAt: number }>();

  return {
    check(key: string, now = Date.now()): RateLimitResult {
      const existing = entries.get(key);

      if (existing && now < existing.resetAt) {
        if (existing.count >= maxRequests) {
          return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
          };
        }
        existing.count += 1;
        return { allowed: true, retryAfterSeconds: 0 };
      }

      if (!existing && entries.size >= maxTrackedIps) {
        for (const [trackedKey, entry] of entries) {
          if (entry.resetAt <= now) {
            entries.delete(trackedKey);
          }
        }
        if (entries.size >= maxTrackedIps) {
          const oldestKey = entries.keys().next().value;
          if (oldestKey !== undefined) {
            entries.delete(oldestKey);
          }
        }
      }

      entries.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    },

    reset(): void {
      entries.clear();
    },
  };
}
