import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearTrackDurationCache,
  clearUserInfoCache,
  extractLastfmTrackImage,
  fetchWrapped,
  isLastfmError,
  type WrappedFetchProgress,
} from '@/lib/lastfmClient';

type Handler = (url: URL) => Response | Promise<Response>;

function makeFetcher(handler: Handler): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const raw =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(raw, 'http://localhost');
    return handler(url);
  }) as typeof fetch;
}

function json(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
  });
}

function userPayload(regUts: number) {
  return {
    user: {
      name: 'ranieri',
      realname: 'Ranieri',
      playcount: '4200',
      registered: { uts: String(regUts) },
    },
  };
}

function recentPage(page: number, totalPages: number, tracks: unknown[]) {
  return {
    recenttracks: {
      '@attr': {
        page: String(page),
        totalPages: String(totalPages),
        total: String(tracks.length),
      },
      track: tracks,
    },
  };
}

describe('fetchWrapped', () => {
  beforeEach(() => {
    clearUserInfoCache();
    clearTrackDurationCache();
  });

  it('fetches aggregated charts, monthly totals, samples, and tags via /api/lastfm/wrapped', async () => {
    const endpointsSeen: string[] = [];
    const methodsSeen = new Set<string>();
    const progressEvents: WrappedFetchProgress[] = [];

    const now = new Date(2026, 11, 18, 12, 0);
    const jan15 = Math.floor(new Date(2026, 0, 15, 18, 0).getTime() / 1000);
    const oct10 = Math.floor(new Date(2026, 9, 10, 21, 0).getTime() / 1000);

    const fetcher = makeFetcher((url) => {
      endpointsSeen.push(url.pathname);
      const method = url.searchParams.get('method') ?? '';
      methodsSeen.add(method);

      if (method === 'user.getInfo') {
        return json(userPayload(Math.floor(new Date(2020, 0, 1).getTime() / 1000)));
      }
      if (method === 'user.getWeeklyArtistChart') {
        const from = Number(url.searchParams.get('from') ?? '0');
        const to = Number(url.searchParams.get('to') ?? '0');
        if (to - from > 120 * 86_400) {
          return json({
            weeklyartistchart: {
              artist: [
                { name: 'First Artist', playcount: '15' },
                { name: 'Second Artist', playcount: '10' },
              ],
            },
          });
        }
        const month = new Date(from * 1000).getMonth();
        const artists =
          month < 3
            ? [{ name: 'First Artist', playcount: '15' }]
            : month >= 9
              ? [{ name: 'Second Artist', playcount: '10' }]
              : [];
        return json({ weeklyartistchart: { artist: artists } });
      }
      if (method === 'user.getWeeklyTrackChart') {
        return json({
          weeklytrackchart: {
            track: [
              { name: 'Early Song', artist: { '#text': 'First Artist' }, playcount: '15' },
              { name: 'Late Song', artist: { '#text': 'Second Artist' }, playcount: '10' },
            ],
          },
        });
      }
      if (method === 'user.getWeeklyAlbumChart') {
        return json({
          weeklyalbumchart: {
            album: [
              { name: 'Early Album', artist: { '#text': 'First Artist' }, playcount: '15' },
            ],
          },
        });
      }
      if (method === 'user.getTopTracks') {
        return json({
          toptracks: {
            '@attr': { total: '2' },
            track: [
              { name: 'Early Song', artist: { name: 'First Artist' }, duration: '180' },
            ],
          },
        });
      }
      if (method === 'user.getTopArtists') {
        return json({
          topartists: {
            artist: [{ name: 'First Artist', playcount: '15' }],
          },
        });
      }
      if (method === 'user.getRecentTracks') {
        const from = Number(url.searchParams.get('from') ?? '0');
        const month = new Date(from * 1000).getMonth();
        const total = month === 0 ? 15 : month === 9 ? 10 : 0;
        const tracks =
          month === 0
            ? [{ name: 'Early Song', artist: { '#text': 'First Artist' }, date: { uts: String(jan15) } }]
            : month === 9
              ? [{ name: 'Late Song', artist: { '#text': 'Second Artist' }, date: { uts: String(oct10) } }]
              : [];
        return json({
          recenttracks: {
            '@attr': { page: '1', totalPages: total > 0 ? '1' : '0', total: String(total) },
            track: tracks,
          },
        });
      }
      if (method === 'track.getInfo') {
        if (url.searchParams.get('artist') === 'First Artist') {
          return json({ track: { duration: '180000' } });
        }
        return json({ error: 'server_error', message: 'fail' }, 502);
      }
      throw new Error(`Unexpected method: ${method}`);
    });

    const result = await fetchWrapped({
      username: 'ranieri',
      now,
      fetcher,
      minRequestIntervalMs: 0,
      retryBaseDelayMs: 0,
      retryAfterScaleMs: 0,
      onProgress: (p) => progressEvents.push(p),
    });

    expect(endpointsSeen.every((p) => p === '/api/lastfm/wrapped')).toBe(true);
    expect(methodsSeen).toContain('user.getWeeklyArtistChart');
    expect(methodsSeen).toContain('user.getWeeklyTrackChart');
    expect(methodsSeen).toContain('user.getWeeklyAlbumChart');
    expect(methodsSeen).toContain('user.getTopTracks');
    expect(methodsSeen).toContain('user.getTopArtists');
    expect(methodsSeen).not.toContain('artist.getTopTags');
    expect(result.truncated).toBe(false);
    expect(result.summary.totalScrobbles).toBe(25);
    expect(result.summary.firstPlay?.track).toBe('Early Song');
    expect(result.summary.lastPlay?.track).toBe('Late Song');
    expect(result.summary.topAlbums[0]?.name).toBe('Early Album');
    expect(result.summary.discoveries.map((d) => d.artist)).toEqual(['First Artist']);
    expect(result.summary.minutes).toBeGreaterThan(0);

    expect(progressEvents.some((e) => e.phase === 'user')).toBe(true);
    expect(progressEvents.some((e) => e.phase === 'charts')).toBe(true);
    expect(progressEvents.some((e) => e.phase === 'months')).toBe(true);
    expect(progressEvents.some((e) => (e as { phase: string }).phase === 'sample')).toBe(false);
    expect(progressEvents.some((e) => (e as { phase: string }).phase === 'genres')).toBe(false);
    const monthEvents = progressEvents.filter((e) => e.phase === 'months');
    expect(monthEvents.every((e) => e.completed <= e.total && e.total <= 12)).toBe(true);
    expect(progressEvents.some((e) => e.phase === 'durations')).toBe(true);
  });

  it('waits on HTTP 429 Retry-After, notifies progress, and retries', async () => {
    let chartCalls = 0;
    const rateLimitEvents: WrappedFetchProgress[] = [];
    const dec10 = Math.floor(new Date(2026, 11, 10, 12, 0).getTime() / 1000);

    const fetcher = makeFetcher((url) => {
      const method = url.searchParams.get('method');
      if (method === 'user.getInfo') {
        return json(userPayload(Math.floor(new Date(2026, 10, 1).getTime() / 1000)));
      }
      if (method === 'user.getWeeklyArtistChart') {
        chartCalls += 1;
        if (chartCalls === 1) {
          return json({ error: 'rate_limit', message: 'Slow down' }, 429, { 'Retry-After': '7' });
        }
        return json({
          weeklyartistchart: {
            artist: [{ name: 'Artist', playcount: '1' }],
          },
        });
      }
      if (method === 'user.getWeeklyTrackChart') {
        return json({
          weeklytrackchart: {
            track: [{ name: 'Hit', artist: { '#text': 'Artist' }, playcount: '1' }],
          },
        });
      }
      if (method === 'user.getWeeklyAlbumChart') {
        return json({ weeklyalbumchart: { album: [] } });
      }
      if (method === 'user.getTopTracks') {
        return json({ toptracks: { track: [] } });
      }
      if (method === 'user.getRecentTracks') {
        const from = Number(url.searchParams.get('from') ?? '0');
        const month = new Date(from * 1000).getMonth();
        const isDec = month === 11;
        return json({
          recenttracks: {
            '@attr': { page: '1', totalPages: isDec ? '1' : '0', total: isDec ? '1' : '0' },
            track: isDec
              ? [{ name: 'Hit', artist: { '#text': 'Artist' }, date: { uts: String(dec10) } }]
              : [],
          },
        });
      }
      return json({ track: { duration: '210000' } });
    });

    const result = await fetchWrapped({
      username: 'ranieri',
      now: new Date(2026, 11, 18, 12, 0),
      fetcher,
      minRequestIntervalMs: 0,
      retryBaseDelayMs: 0,
      retryAfterScaleMs: 0,
      onProgress: (p) => {
        if (p.phase === 'rate_limit') rateLimitEvents.push(p);
      },
    });

    expect(chartCalls).toBeGreaterThanOrEqual(2);
    expect(rateLimitEvents).toEqual([
      expect.objectContaining({ phase: 'rate_limit', retryAfterSeconds: 7 }),
    ]);
    expect(result.summary.totalScrobbles).toBe(1);
  });


  it('surfaces Last.fm error 17 as private and empty years as no_scrobbles', async () => {
    const privateFetcher = makeFetcher((url) => {
      if (url.searchParams.get('method') === 'user.getInfo') {
        return json(userPayload(Math.floor(new Date(2026, 10, 1).getTime() / 1000)));
      }
      return json({ error: 17, message: 'Login required' });
    });

    await expect(
      fetchWrapped({
        username: 'ranieri',
        now: new Date(2026, 11, 18, 12, 0),
        fetcher: privateFetcher,
        minRequestIntervalMs: 0,
        retryBaseDelayMs: 0,
      }),
    ).rejects.toMatchObject({ code: 'private' });

    const emptyFetcher = makeFetcher((url) => {
      const method = url.searchParams.get('method');
      if (method === 'user.getInfo') {
        return json(userPayload(Math.floor(new Date(2026, 10, 1).getTime() / 1000)));
      }
      if (method === 'user.getWeeklyArtistChart') {
        return json({ weeklyartistchart: { artist: [] } });
      }
      if (method === 'user.getWeeklyTrackChart') {
        return json({ weeklytrackchart: { track: [] } });
      }
      if (method === 'user.getWeeklyAlbumChart') {
        return json({ weeklyalbumchart: { album: [] } });
      }
      if (method === 'user.getTopTracks') {
        return json({ toptracks: { track: [] } });
      }
      return json({
        recenttracks: {
          '@attr': { page: '1', totalPages: '0', total: '0' },
          track: [],
        },
      });
    });

    await expect(
      fetchWrapped({
        username: 'ranieri',
        now: new Date(2026, 11, 18, 12, 0),
        fetcher: emptyFetcher,
        minRequestIntervalMs: 0,
        retryBaseDelayMs: 0,
      }),
    ).rejects.toMatchObject({ code: 'no_scrobbles' });
  });

  it('aborts cleanly via AbortController', async () => {
    const controller = new AbortController();
    const fetcher = makeFetcher(() => {
      controller.abort();
      return json(userPayload(Math.floor(new Date(2020, 0, 1).getTime() / 1000)));
    });

    try {
      await fetchWrapped({
        username: 'ranieri',
        now: new Date(2026, 11, 18, 12, 0),
        signal: controller.signal,
        fetcher,
        minRequestIntervalMs: 0,
      });
      throw new Error('Expected abort');
    } catch (err) {
      expect(isLastfmError(err)).toBe(true);
      if (isLastfmError(err)) {
        expect(err.code).toBe('cancelled');
      }
    }
  });

  it('captures valid Last.fm track images and skips placeholder or untrusted hosts', async () => {
    const validCover = 'https://lastfm.freetls.fastly.net/i/u/300x300/abcdef123456.jpg';
    const placeholder = 'https://lastfm.freetls.fastly.net/i/u/300x300/2a96cbd8b46e442fc41c2b86b821562f.png';

    expect(
      extractLastfmTrackImage([
        { size: 'small', '#text': 'https://lastfm.freetls.fastly.net/i/u/34s/small.jpg' },
        { size: 'extralarge', '#text': validCover },
      ]),
    ).toBe(validCover);

    expect(
      extractLastfmTrackImage([{ size: 'extralarge', '#text': placeholder }]),
    ).toBeUndefined();

    expect(
      extractLastfmTrackImage([
        { size: 'extralarge', '#text': 'https://evil.example.com/cover.jpg' },
      ]),
    ).toBeUndefined();

    const dec10 = Math.floor(new Date(2026, 11, 10, 12, 0).getTime() / 1000);
    const fetcher = makeFetcher((url) => {
      const method = url.searchParams.get('method');
      if (method === 'user.getInfo') {
        return json(userPayload(Math.floor(new Date(2026, 10, 1).getTime() / 1000)));
      }
      if (method === 'user.getWeeklyArtistChart') {
        return json({
          weeklyartistchart: {
            artist: [
              { name: 'Red Velvet', playcount: '1' },
              { name: 'Someone', playcount: '1' },
            ],
          },
        });
      }
      if (method === 'user.getWeeklyTrackChart') {
        return json({
          weeklytrackchart: {
            track: [
              { name: 'Cosmic', artist: { '#text': 'Red Velvet' }, playcount: '1' },
              { name: 'Star Placeholder Track', artist: { '#text': 'Someone' }, playcount: '1' },
            ],
          },
        });
      }
      if (method === 'user.getWeeklyAlbumChart') {
        return json({ weeklyalbumchart: { album: [] } });
      }
      if (method === 'user.getTopTracks') {
        return json({ toptracks: { track: [] } });
      }
      if (method === 'user.getRecentTracks') {
        return json({
          recenttracks: {
            '@attr': { page: '1', totalPages: '1', total: '2' },
            track: [
              {
                name: 'Cosmic',
                artist: { '#text': 'Red Velvet' },
                date: { uts: String(dec10) },
                image: [
                  { size: 'medium', '#text': 'https://lastfm.freetls.fastly.net/i/u/64s/m.jpg' },
                  { size: 'extralarge', '#text': validCover },
                ],
              },
              {
                name: 'Star Placeholder Track',
                artist: { '#text': 'Someone' },
                date: { uts: String(dec10 - 60) },
                image: [{ size: 'extralarge', '#text': placeholder }],
              },
            ],
          },
        });
      }
      return json({ track: { duration: '210000' } });
    });

    const result = await fetchWrapped({
      username: 'ranieri',
      now: new Date(2026, 11, 18, 12, 0),
      fetcher,
      minRequestIntervalMs: 0,
      retryBaseDelayMs: 0,
      maxDurationLookups: 1,
    });

    expect(result.summary.trackImageUrls).toEqual({
      'red velvet\u0000cosmic': validCover,
    });
  });
});
