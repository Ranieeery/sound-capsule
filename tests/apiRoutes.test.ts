import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as artistImageRoute } from '@/app/api/artist-image/route';
import { GET as imageProxyRoute } from '@/app/api/image-proxy/route';
import { GET as lastfmRoute } from '@/app/api/lastfm/route';
import { GET as lastfmWrappedRoute } from '@/app/api/lastfm/wrapped/route';
import { GET as trackImageRoute } from '@/app/api/track-image/route';
import { GET as albumImageRoute } from '@/app/api/album-image/route';

const originalFetch = globalThis.fetch;

function request(path: string, headers?: HeadersInit): Request {
  return new Request(`http://localhost${path}`, headers ? { headers } : undefined);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  vi.stubEnv('LASTFM_API_KEY', 'test-key');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

describe('GET /api/lastfm', () => {
  it('rejects methods outside the whitelist', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const response = await lastfmRoute(
      request('/api/lastfm?method=user.getTopArtists&user=ranieri'),
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await response.json()).error).toBe('invalid_request');
  });

  it('fails clearly when the server key is missing or whitespace', async () => {
    for (const value of ['', '   \n\t  ']) {
      vi.stubEnv('LASTFM_API_KEY', value);

      const response = await lastfmRoute(
        request('/api/lastfm?method=user.getInfo&user=ranieri'),
      );

      expect(response.status).toBe(500);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect((await response.json()).error).toBe('missing_api_key');
    }
  });

  it('trims surrounding whitespace from LASTFM_API_KEY before forwarding', async () => {
    vi.stubEnv('LASTFM_API_KEY', '  test-key\n');
    let upstreamUrl = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        upstreamUrl = String(input);
        return jsonResponse({ user: { name: 'ranieri' } });
      }),
    );

    const response = await lastfmRoute(
      request('/api/lastfm?method=user.getInfo&user=ranieri'),
    );

    expect(response.status).toBe(200);
    expect(new URL(upstreamUrl).searchParams.get('api_key')).toBe('test-key');
  });

  it('never lets callers override the api key or format', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    for (const path of [
      '/api/lastfm?method=user.getInfo&user=ranieri&api_key=hacked',
      '/api/lastfm?method=user.getInfo&user=ranieri&format=xml',
    ]) {
      const response = await lastfmRoute(request(path));
      expect(response.status).toBe(400);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects unexpected parameters and invalid usernames', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const extra = await lastfmRoute(
      request('/api/lastfm?method=user.getInfo&user=ranieri&secret=1'),
    );
    expect(extra.status).toBe(400);

    const badUser = await lastfmRoute(
      request('/api/lastfm?method=user.getInfo&user=not%20a%20user'),
    );
    expect(badUser.status).toBe(400);

    const badRange = await lastfmRoute(
      request('/api/lastfm?method=user.getRecentTracks&user=ranieri&from=20&to=10'),
    );
    expect(badRange.status).toBe(400);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('forwards valid requests with the server key and caches on the CDN', async () => {
    let upstreamUrl = '';
    let upstreamHeaders: HeadersInit | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        upstreamUrl = String(input);
        upstreamHeaders = init?.headers;
        return jsonResponse({ user: { name: 'ranieri' } });
      }),
    );

    const response = await lastfmRoute(
      request('/api/lastfm?method=user.getInfo&user=ranieri'),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('vercel-cdn-cache-control')).toContain('s-maxage=300');
    expect(response.headers.get('vercel-cdn-cache-control')).toContain('stale-while-revalidate');

    const url = new URL(upstreamUrl);
    expect(url.origin + url.pathname).toBe('https://ws.audioscrobbler.com/2.0/');
    expect(url.searchParams.get('method')).toBe('user.getInfo');
    expect(url.searchParams.get('user')).toBe('ranieri');
    expect(url.searchParams.get('api_key')).toBe('test-key');
    expect(url.searchParams.get('format')).toBe('json');
    expect(new Headers(upstreamHeaders).get('user-agent')).toContain('SoundCapsule/');
  });

  it('caches stable track metadata for 24 hours on the CDN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ track: { duration: '200000' } })),
    );

    const response = await lastfmRoute(
      request('/api/lastfm?method=track.getInfo&artist=Radiohead&track=Creep'),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('max-age=86400');
    expect(response.headers.get('vercel-cdn-cache-control')).toContain('s-maxage=86400');
  });

  it('caches closed historical recentTracks windows for 1 hour on the CDN', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ recenttracks: { track: [] } })),
    );

    const historicalTo = Math.floor(Date.now() / 1000) - 86_400;
    const response = await lastfmRoute(
      request(
        `/api/lastfm?method=user.getRecentTracks&user=ranieri&from=${historicalTo - 86_400}&to=${historicalTo}&page=1&limit=200`,
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('vercel-cdn-cache-control')).toContain('s-maxage=3600');
  });

  it('passes API errors through without caching them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 6, message: 'User not found' }, 200)),
    );

    const response = await lastfmRoute(
      request('/api/lastfm?method=user.getInfo&user=ghost'),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ error: 6 });
  });

  it('rejects page > 250 and date ranges exceeding 95 days', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const badPage = await lastfmRoute(
      request('/api/lastfm?method=user.getRecentTracks&user=ranieri&page=251'),
    );
    expect(badPage.status).toBe(400);

    const tooLong = await lastfmRoute(
      request('/api/lastfm?method=user.getRecentTracks&user=ranieri&from=1700000000&to=1708300000'),
    );
    expect(tooLong.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects cross-site requests and enforces per-IP rate limiting', async () => {
    const crossSite = await lastfmRoute(
      request('/api/lastfm?method=user.getInfo&user=ranieri', {
        'sec-fetch-site': 'cross-site',
      }),
    );
    expect(crossSite.status).toBe(403);

    const dedicatedIp = { 'x-forwarded-for': '198.51.100.77' };
    for (let i = 0; i < 180; i += 1) {
      const res = await lastfmRoute(request('/api/lastfm?method=invalid', dedicatedIp));
      expect(res.status).toBe(400);
    }

    const limited = await lastfmRoute(request('/api/lastfm?method=invalid', dedicatedIp));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
    expect((await limited.json()).error).toBe('rate_limit');
  });
});

describe('GET /api/artist-image', () => {
  it('returns the best normalized Deezer match', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: [
            {
              id: 1,
              name: 'Radiohead Tribute Band',
              picture_xl: 'https://cdn-images.dzcdn.net/tribute.jpg',
            },
            {
              id: 2,
              name: 'Radiohead',
              picture_xl: 'https://cdn-images.dzcdn.net/radiohead.jpg',
            },
          ],
        }),
      ),
    );

    const response = await artistImageRoute(request('/api/artist-image?name=Radiohead'));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.name).toBe('Radiohead');
    expect(payload.imageUrl).toBe('https://cdn-images.dzcdn.net/radiohead.jpg');
    expect(response.headers.get('cache-control')).toContain('max-age=86400');
    expect(response.headers.get('vercel-cdn-cache-control')).toContain('s-maxage=86400');
  });

  it('returns 404 when no candidate matches', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: [{ id: 3, name: 'Completely Different', picture_xl: 'https://cdn-images.dzcdn.net/x.jpg' }],
        }),
      ),
    );

    const response = await artistImageRoute(request('/api/artist-image?name=Radiohead'));
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('validates the artist name', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const response = await artistImageRoute(request('/api/artist-image?name='));
    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects cross-site requests', async () => {
    const response = await artistImageRoute(
      request('/api/artist-image?name=Radiohead', { 'sec-fetch-site': 'cross-site' }),
    );
    expect(response.status).toBe(403);
  });
});

describe('GET /api/image-proxy', () => {
  it('rejects cross-site requests', async () => {
    const response = await imageProxyRoute(
      request(
        `/api/image-proxy?url=${encodeURIComponent('https://cdn-images.dzcdn.net/x.jpg')}`,
        { 'sec-fetch-site': 'cross-site' },
      ),
    );
    expect(response.status).toBe(403);
  });

  it('rejects every host that is not *.dzcdn.net, custom ports, and embedded credentials', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    for (const target of [
      'https://evil.example.com/image.png',
      'https://dzcdn.net.evil.com/image.png',
      'https://lastfm.freetls.fastly.net.evil.com/image.png',
      'http://cdn-images.dzcdn.net/image.png',
      'https://cdn-images.dzcdn.net:8443/image.png',
      'https://user:pass@cdn-images.dzcdn.net/image.png',
    ]) {
      const response = await imageProxyRoute(
        request(`/api/image-proxy?url=${encodeURIComponent(target)}`),
      );
      expect(response.status).toBe(400);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('proxies Deezer CDN images with a cache header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const response = new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
        Object.defineProperty(response, 'url', {
          value: 'https://cdn-images.dzcdn.net/images/artist/x/1000x1000.jpg',
        });
        return response;
      }),
    );

    const response = await imageProxyRoute(
      request(
        `/api/image-proxy?url=${encodeURIComponent('https://cdn-images.dzcdn.net/images/artist/x/1000x1000.jpg')}`,
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response.headers.get('cache-control')).toContain('max-age=86400');
    expect(response.headers.get('vercel-cdn-cache-control')).toContain('s-maxage=86400');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await response.arrayBuffer()).byteLength).toBe(3);
  });

  it('proxies Last.fm album cover CDN images on lastfm.freetls.fastly.net', async () => {
    const coverUrl = 'https://lastfm.freetls.fastly.net/i/u/300x300/realcover.jpg';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const response = new Response(new Uint8Array([7, 8, 9]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
        Object.defineProperty(response, 'url', { value: coverUrl });
        return response;
      }),
    );

    const response = await imageProxyRoute(
      request(`/api/image-proxy?url=${encodeURIComponent(coverUrl)}`),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect((await response.arrayBuffer()).byteLength).toBe(3);
  });

  it('blocks a 302 redirect to an external host without making a second fetch', async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'https://evil.example.com/secret.jpg' },
      }),
    );
    vi.stubGlobal('fetch', fetchSpy);

    const response = await imageProxyRoute(
      request(
        `/api/image-proxy?url=${encodeURIComponent('https://cdn-images.dzcdn.net/x.jpg')}`,
      ),
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('follows a 302 redirect within *.dzcdn.net', async () => {
    let call = 0;
    const fetchSpy = vi.fn(async () => {
      call += 1;
      if (call === 1) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://e-cdns-images.dzcdn.net/final.webp' },
        });
      }
      return new Response(new Uint8Array([4, 5, 6, 7]), {
        status: 200,
        headers: { 'Content-Type': 'image/webp' },
      });
    });
    vi.stubGlobal('fetch', fetchSpy);

    const response = await imageProxyRoute(
      request(
        `/api/image-proxy?url=${encodeURIComponent('https://cdn-images.dzcdn.net/x.jpg')}`,
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect((await response.arrayBuffer()).byteLength).toBe(4);
  });

  it('rejects a redirect that leaves the allowed host', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const response = new Response(new Uint8Array([1]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
        Object.defineProperty(response, 'url', { value: 'https://evil.example.com/x.jpg' });
        return response;
      }),
    );

    const response = await imageProxyRoute(
      request(
        `/api/image-proxy?url=${encodeURIComponent('https://cdn-images.dzcdn.net/x.jpg')}`,
      ),
    );

    expect(response.status).toBe(400);
  });

  it('rejects non-image payloads and SVG images', async () => {
    for (const contentType of ['text/html', 'image/svg+xml']) {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response('<svg></svg>', {
              status: 200,
              headers: { 'Content-Type': contentType },
            }),
        ),
      );

      const response = await imageProxyRoute(
        request(
          `/api/image-proxy?url=${encodeURIComponent('https://cdn-images.dzcdn.net/x.jpg')}`,
        ),
      );

      expect(response.status).toBe(502);
    }
  });

  it('aborts chunked streams that exceed 12 MB without Content-Length', async () => {
    const chunk = new Uint8Array(5 * 1024 * 1024);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(stream, {
            status: 200,
            headers: { 'Content-Type': 'image/jpeg' },
          }),
      ),
    );

    const response = await imageProxyRoute(
      request(
        `/api/image-proxy?url=${encodeURIComponent('https://cdn-images.dzcdn.net/huge.jpg')}`,
      ),
    );

    expect(response.status).toBe(200);
    await expect(response.arrayBuffer()).rejects.toThrow();
  });
});

describe('GET /api/lastfm/wrapped', () => {
  it('allows wrapped chart/tag/topArtists methods and enforces the allowlist + validation', async () => {
    const fetchSpy = vi.fn(async () => jsonResponse({ weeklyartistchart: { artist: [] } }));
    vi.stubGlobal('fetch', fetchSpy);

    const chartOk = await lastfmWrappedRoute(
      request(
        '/api/lastfm/wrapped?method=user.getWeeklyArtistChart&user=ranieri&from=1735689600&to=1767225600',
      ),
    );
    expect(chartOk.status).toBe(200);

    const topArtistsOk = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getTopArtists&user=ranieri&period=overall&limit=100'),
    );
    expect(topArtistsOk.status).toBe(200);

    const topTracksOk = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getTopTracks&user=ranieri&period=12month&limit=100'),
    );
    expect(topTracksOk.status).toBe(200);

    const topAlbumsOk = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getTopAlbums&user=ranieri&period=12month&limit=1'),
    );
    expect(topAlbumsOk.status).toBe(200);

    fetchSpy.mockClear();

    const standardRejectsTopTracks = await lastfmRoute(
      request('/api/lastfm?method=user.getTopTracks&user=ranieri&period=12month&limit=100'),
    );
    expect(standardRejectsTopTracks.status).toBe(400);
    expect((await standardRejectsTopTracks.json()).error).toBe('invalid_request');

    const standardRejectsTopAlbums = await lastfmRoute(
      request('/api/lastfm?method=user.getTopAlbums&user=ranieri&period=12month&limit=1'),
    );
    expect(standardRejectsTopAlbums.status).toBe(400);
    expect((await standardRejectsTopAlbums.json()).error).toBe('invalid_request');

    const wrappedRejectsTopTags = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=artist.getTopTags&artist=Radiohead&autocorrect=1'),
    );
    expect(wrappedRejectsTopTags.status).toBe(400);
    expect((await wrappedRejectsTopTags.json()).error).toBe('invalid_request');

    const badMethod = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getFriends&user=ranieri'),
    );
    expect(badMethod.status).toBe(400);
    expect((await badMethod.json()).error).toBe('invalid_request');

    const badPeriod = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getTopArtists&user=ranieri&period=99years'),
    );
    expect(badPeriod.status).toBe(400);
    expect((await badPeriod.json()).error).toBe('invalid_request');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('propagates upstream HTTP 429 and Retry-After headers', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response(JSON.stringify({ error: 29, message: 'Rate limit' }), {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': '12',
          },
        });
      }),
    );

    const response = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getInfo&user=ranieri', {
        'x-forwarded-for': '203.0.113.55',
      }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('12');
    const body = await response.json();
    expect(body.error).toBe('rate_limit');
  });

  it('uses an independent 900 req/min budget without tripping at 180 requests', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ user: { name: 'ranieri' } })),
    );

    const ip = { 'x-forwarded-for': '203.0.113.88' };
    for (let i = 0; i < 185; i += 1) {
      const response = await lastfmWrappedRoute(
        request('/api/lastfm/wrapped?method=user.getInfo&user=ranieri', ip),
      );
      expect(response.status).toBe(200);
    }
  });

  it('filters artists configured in WRAPPED_EXCLUDE_RULES only on /api/lastfm/wrapped with no-store', async () => {
    vi.stubEnv('WRAPPED_EXCLUDE_RULES', 'friend:Hidden Band, Other Act; second:Solo');

    const payloads: Record<string, unknown> = {
      'user.getWeeklyArtistChart': {
        weeklyartistchart: {
          artist: [
            { name: 'Hidden Band', playcount: '100' },
            { name: 'Kept Band', playcount: '50' },
          ],
        },
      },
      'user.getWeeklyTrackChart': {
        weeklytrackchart: {
          track: [
            { name: 'T1', artist: { '#text': 'hidden band' }, playcount: '10' },
            { name: 'T2', artist: { '#text': 'Kept Band' }, playcount: '5' },
          ],
        },
      },
      'user.getWeeklyAlbumChart': {
        weeklyalbumchart: {
          album: [
            { name: 'A1', artist: { '#text': 'Other Act' }, playcount: '8' },
            { name: 'A2', artist: { '#text': 'Kept Band' }, playcount: '4' },
          ],
        },
      },
      'user.getTopArtists': {
        topartists: {
          artist: [
            { name: 'Hidden Band', playcount: '100' },
            { name: 'Kept Band', playcount: '50' },
          ],
        },
      },
      'user.getTopTracks': {
        toptracks: {
          track: [
            { name: 'T1', artist: { name: 'Other Act' }, duration: '180' },
            { name: 'T2', artist: { name: 'Kept Band' }, duration: '200' },
          ],
        },
      },
      'user.getRecentTracks': {
        recenttracks: {
          '@attr': { total: '2' },
          track: [
            { name: 'T1', artist: { '#text': 'Hidden Band' } },
            { name: 'T2', artist: { '#text': 'Kept Band' } },
          ],
        },
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const method = new URL(String(input)).searchParams.get('method') ?? '';
        return jsonResponse(payloads[method] ?? {});
      }),
    );

    const chartRes = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getWeeklyArtistChart&user=Friend&from=1735689600&to=1767225600'),
    );
    expect(chartRes.headers.get('cache-control')).toContain('no-store');
    expect((await chartRes.json()).weeklyartistchart.artist).toEqual([
      { name: 'Kept Band', playcount: '50' },
    ]);

    const trackChartRes = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getWeeklyTrackChart&user=Friend&from=1735689600&to=1767225600'),
    );
    expect((await trackChartRes.json()).weeklytrackchart.track).toEqual([
      { name: 'T2', artist: { '#text': 'Kept Band' }, playcount: '5' },
    ]);

    const albumChartRes = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getWeeklyAlbumChart&user=Friend&from=1735689600&to=1767225600'),
    );
    expect((await albumChartRes.json()).weeklyalbumchart.album).toEqual([
      { name: 'A2', artist: { '#text': 'Kept Band' }, playcount: '4' },
    ]);

    const topArtistsRes = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getTopArtists&user=Friend&period=overall&limit=100'),
    );
    expect((await topArtistsRes.json()).topartists.artist).toEqual([
      { name: 'Kept Band', playcount: '50' },
    ]);

    const topTracksRes = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getTopTracks&user=Friend&period=12month&limit=100'),
    );
    expect((await topTracksRes.json()).toptracks.track).toEqual([
      { name: 'T2', artist: { name: 'Kept Band' }, duration: '200' },
    ]);

    const recentWrappedRes = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getRecentTracks&user=Friend&from=1735689600&to=1738368000&limit=200'),
    );
    expect((await recentWrappedRes.json()).recenttracks.track).toEqual([
      { name: 'T2', artist: { '#text': 'Kept Band' } },
    ]);

    // Non-matching user receives full unfiltered data with standard caching
    const otherUserRes = await lastfmWrappedRoute(
      request('/api/lastfm/wrapped?method=user.getWeeklyArtistChart&user=ranieri&from=1735689600&to=1767225600'),
    );
    expect(otherUserRes.headers.get('cache-control')).not.toContain('no-store');
    expect((await otherUserRes.json()).weeklyartistchart.artist).toHaveLength(2);

    // Standard /api/lastfm endpoint is unaffected by WRAPPED_EXCLUDE_RULES
    const homeRes = await lastfmRoute(
      request('/api/lastfm?method=user.getRecentTracks&user=Friend&from=1735689600&to=1738368000&limit=200'),
    );
    expect((await homeRes.json()).recenttracks.track).toHaveLength(2);
  });
});

describe('GET /api/track-image', () => {
  it('returns the best Deezer track album cover match', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: [
            {
              title: 'Cosmic',
              title_short: 'Cosmic',
              rank: 950_000,
              artist: { name: 'Red Velvet' },
              album: {
                title: 'Cosmic',
                cover_xl: 'https://cdn-images.dzcdn.net/images/cover/cosmic/1000x1000.jpg',
              },
            },
          ],
        }),
      ),
    );

    const response = await trackImageRoute(
      request('/api/track-image?artist=Red%20Velvet&track=Cosmic'),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.imageUrl).toBe('https://cdn-images.dzcdn.net/images/cover/cosmic/1000x1000.jpg');
    expect(body.albumTitle).toBe('Cosmic');
  });

  it('falls back to an unquoted Deezer query when structured search returns no match', async () => {
    const urlsSeen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        urlsSeen.push(url);
        if (urlsSeen.length === 1) {
          return jsonResponse({ data: [] });
        }
        return jsonResponse({
          data: [
            {
              title: 'Ai ga Tomaranai',
              title_short: 'Ai ga Tomaranai',
              rank: 400_000,
              artist: { name: 'Wink' },
              album: {
                title: 'Especially For You',
                cover_xl: 'https://cdn-images.dzcdn.net/images/cover/wink/1000x1000.jpg',
              },
            },
          ],
        });
      }),
    );

    const response = await trackImageRoute(
      request('/api/track-image?artist=Wink&track=Ai%20ga%20Tomaranai'),
    );

    expect(response.status).toBe(200);
    expect(urlsSeen).toHaveLength(2);
    expect((await response.json()).imageUrl).toContain('wink/1000x1000.jpg');
  });

  it('returns 404 when no candidate has a matching cover and validates inputs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: [] })));

    const notFound = await trackImageRoute(
      request('/api/track-image?artist=Unknown&track=Nothing'),
    );
    expect(notFound.status).toBe(404);

    const invalid = await trackImageRoute(request('/api/track-image?artist=OnlyArtist'));
    expect(invalid.status).toBe(400);

    const crossSite = await trackImageRoute(
      request('/api/track-image?artist=Wink&track=Test', { 'sec-fetch-site': 'cross-site' }),
    );
    expect(crossSite.status).toBe(403);
  });
});

describe('GET /api/album-image', () => {
  it('returns the best Deezer album cover match', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: [
            {
              title: 'Cosmic',
              artist: { name: 'Red Velvet' },
              cover_xl: 'https://cdn-images.dzcdn.net/images/cover/cosmic-album/1000x1000.jpg',
            },
          ],
        }),
      ),
    );

    const response = await albumImageRoute(
      request('/api/album-image?artist=Red%20Velvet&album=Cosmic'),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.imageUrl).toBe(
      'https://cdn-images.dzcdn.net/images/cover/cosmic-album/1000x1000.jpg',
    );
    expect(body.albumTitle).toBe('Cosmic');
  });

  it('falls back to unquoted search when structured album search returns empty', async () => {
    const urlsSeen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        urlsSeen.push(String(input));
        if (urlsSeen.length === 1) {
          return jsonResponse({ data: [] });
        }
        return jsonResponse({
          data: [
            {
              title: 'Especially For You',
              artist: { name: 'Wink' },
              cover_xl: 'https://cdn-images.dzcdn.net/images/cover/wink-lp/1000x1000.jpg',
            },
          ],
        });
      }),
    );

    const response = await albumImageRoute(
      request('/api/album-image?artist=Wink&album=Especially%20For%20You'),
    );

    expect(response.status).toBe(200);
    expect(urlsSeen).toHaveLength(2);
    expect((await response.json()).imageUrl).toContain('wink-lp/1000x1000.jpg');
  });

  it('validates inputs, handles 404, and blocks cross-site requests', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ data: [] })));

    const notFound = await albumImageRoute(
      request('/api/album-image?artist=Unknown&album=Nothing'),
    );
    expect(notFound.status).toBe(404);

    const invalid = await albumImageRoute(request('/api/album-image?artist=OnlyArtist'));
    expect(invalid.status).toBe(400);

    const crossSite = await albumImageRoute(
      request('/api/album-image?artist=Wink&album=Test', { 'sec-fetch-site': 'cross-site' }),
    );
    expect(crossSite.status).toBe(403);
  });
});

