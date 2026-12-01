import { describe, expect, it } from 'vitest';
import { createRateLimiter, getClientIp, isCrossSiteRequest } from '@/lib/apiSecurity';

describe('isCrossSiteRequest', () => {
  it('blocks explicit sec-fetch-site: cross-site headers', () => {
    const request = new Request('https://sound-capsule.app/api/lastfm', {
      headers: { 'sec-fetch-site': 'cross-site' },
    });
    expect(isCrossSiteRequest(request)).toBe(true);
  });

  it('blocks mismatched or null Origin headers and external Referers', () => {
    expect(
      isCrossSiteRequest(
        new Request('https://sound-capsule.app/api/lastfm', {
          headers: { origin: 'https://evil.example.com' },
        }),
      ),
    ).toBe(true);

    expect(
      isCrossSiteRequest(
        new Request('https://sound-capsule.app/api/lastfm', {
          headers: { origin: 'null' },
        }),
      ),
    ).toBe(true);

    expect(
      isCrossSiteRequest(
        new Request('https://sound-capsule.app/api/lastfm', {
          headers: { referer: 'https://evil.example.com/embed' },
        }),
      ),
    ).toBe(true);
  });

  it('allows same-origin, forwarded preview hosts, and requests without browser headers', () => {
    expect(
      isCrossSiteRequest(
        new Request('https://sound-capsule.app/api/lastfm', {
          headers: { origin: 'https://sound-capsule.app', 'sec-fetch-site': 'same-origin' },
        }),
      ),
    ).toBe(false);

    expect(
      isCrossSiteRequest(
        new Request('http://127.0.0.1:3000/api/lastfm', {
          headers: {
            'x-forwarded-host': 'sound-capsule-git-development-raniery.vercel.app',
            'x-forwarded-proto': 'https',
            origin: 'https://sound-capsule-git-development-raniery.vercel.app',
          },
        }),
      ),
    ).toBe(false);

    expect(isCrossSiteRequest(new Request('https://sound-capsule.app/api/lastfm'))).toBe(false);
  });
});

describe('getClientIp', () => {
  it('prefers Vercel and proxy IP headers in order and extracts the first IP', () => {
    expect(
      getClientIp(
        new Request('https://sound-capsule.app/api/lastfm', {
          headers: {
            'x-vercel-forwarded-for': '203.0.113.10, 10.0.0.1',
            'x-forwarded-for': '198.51.100.2',
          },
        }),
      ),
    ).toBe('203.0.113.10');

    expect(
      getClientIp(
        new Request('https://sound-capsule.app/api/lastfm', {
          headers: { 'x-forwarded-for': '198.51.100.2, 10.0.0.2' },
        }),
      ),
    ).toBe('198.51.100.2');

    expect(
      getClientIp(
        new Request('https://sound-capsule.app/api/lastfm', {
          headers: { 'x-real-ip': '192.0.2.5' },
        }),
      ),
    ).toBe('192.0.2.5');

    expect(getClientIp(new Request('https://sound-capsule.app/api/lastfm'))).toBeNull();
  });
});

describe('createRateLimiter', () => {
  it('allows up to maxRequests per window and resets after windowMs', () => {
    const limiter = createRateLimiter({ maxRequests: 2, windowMs: 10_000 });

    expect(limiter.check('1.2.3.4', 1_000)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(limiter.check('1.2.3.4', 2_000)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(limiter.check('1.2.3.4', 3_000)).toEqual({ allowed: false, retryAfterSeconds: 8 });

    expect(limiter.check('1.2.3.4', 11_000)).toEqual({ allowed: true, retryAfterSeconds: 0 });
  });

  it('evicts expired or oldest keys when maxTrackedIps is reached', () => {
    const limiter = createRateLimiter({ maxRequests: 1, windowMs: 1_000, maxTrackedIps: 2 });

    expect(limiter.check('ip-1', 0).allowed).toBe(true);
    expect(limiter.check('ip-2', 500).allowed).toBe(true);
    // At t=1200, ip-1 has expired, so inserting ip-3 clears expired entries.
    expect(limiter.check('ip-3', 1_200).allowed).toBe(true);
    // At t=1300, neither ip-2 nor ip-3 expired; inserting ip-4 evicts oldest (ip-2).
    expect(limiter.check('ip-4', 1_300).allowed).toBe(true);
    // ip-2 was evicted, so it gets a fresh slot.
    expect(limiter.check('ip-2', 1_400).allowed).toBe(true);
  });
});
