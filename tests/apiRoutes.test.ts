import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as artistImageRoute } from '@/app/api/artist-image/route';
import { GET as imageProxyRoute } from '@/app/api/image-proxy/route';
import { GET as lastfmRoute } from '@/app/api/lastfm/route';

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

