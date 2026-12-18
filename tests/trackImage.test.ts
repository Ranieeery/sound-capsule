import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAlbumImageCache,
  clearTrackImageCache,
  resolveAlbumImage,
  resolveTrackImage,
} from '@/lib/trackImage';
import {
  pickBestAlbumMatch,
  pickBestTrackMatch,
  type DeezerAlbumLike,
  type DeezerTrackLike,
} from '@/lib/trackMatch';

class StubFileReader {
  result: string | ArrayBuffer | null = null;
  error: DOMException | null = null;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  readAsDataURL(blob: Blob): void {
    blob
      .arrayBuffer()
      .then((buffer) => {
        const base64 = Buffer.from(buffer).toString('base64');
        const mime = blob.type || 'image/jpeg';
        this.result = `data:${mime};base64,${base64}`;
        this.onload?.();
      })
      .catch((error) => {
        this.error = error as DOMException;
        this.onerror?.();
      });
  }
}

class StubImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private _src = '';

  set src(value: string) {
    this._src = value;
    if (!value) return;
    queueMicrotask(() => {
      if (this._src.startsWith('data:image/')) {
        this.onload?.();
      } else {
        this.onerror?.();
      }
    });
  }

  get src(): string {
    return this._src;
  }
}

beforeEach(() => {
  clearTrackImageCache();
  clearAlbumImageCache();
  vi.stubGlobal('FileReader', StubFileReader);
  vi.stubGlobal('Image', StubImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('pickBestTrackMatch', () => {
  it('picks the best matching artist + title with an album cover', () => {
    const candidates: DeezerTrackLike[] = [
      {
        title: 'Cosmic (Remix)',
        title_short: 'Cosmic',
        rank: 200_000,
        artist: { name: 'Someone Else' },
        album: { cover_xl: 'https://cdn-images.dzcdn.net/wrong.jpg' },
      },
      {
        title: 'Cosmic',
        title_short: 'Cosmic',
        rank: 900_000,
        artist: { name: 'Red Velvet' },
        album: {
          title: 'Cosmic',
          cover_xl: 'https://cdn-images.dzcdn.net/cosmic-1000.jpg',
        },
      },
    ];

    const match = pickBestTrackMatch('Red Velvet', 'Cosmic', candidates);
    expect(match?.imageUrl).toBe('https://cdn-images.dzcdn.net/cosmic-1000.jpg');
    expect(match?.track.album?.title).toBe('Cosmic');
  });

  it('ignores candidates without album covers and rejects mismatches', () => {
    const candidates: DeezerTrackLike[] = [
      {
        title: 'Cosmic',
        artist: { name: 'Red Velvet' },
        album: {},
      },
      {
        title: 'Completely Different Song',
        artist: { name: 'Other Artist' },
        album: { cover_xl: 'https://cdn-images.dzcdn.net/other.jpg' },
      },
    ];

    expect(pickBestTrackMatch('Red Velvet', 'Cosmic', candidates)).toBeNull();
  });
});

describe('resolveTrackImage', () => {
  it('uses Last.fm track image first and skips /api/track-image', async () => {
    const lastfmUrl = 'https://lastfm.freetls.fastly.net/i/u/300x300/real-cover.jpg';
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      expect(url.startsWith('/api/image-proxy')).toBe(true);
      expect(url).toContain(encodeURIComponent(lastfmUrl));
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    });

    const dataUrl = await resolveTrackImage({
      artist: 'Red Velvet',
      track: 'Cosmic',
      lastfmImageUrl: lastfmUrl,
      fetcher: fetcher as typeof fetch,
    });

    expect(dataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Subsequent call uses the in-memory cache
    const cached = await resolveTrackImage({
      artist: 'Red Velvet',
      track: 'Cosmic',
      lastfmImageUrl: lastfmUrl,
      fetcher: fetcher as typeof fetch,
    });
    expect(cached).toBe(dataUrl);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('falls back to Deezer /api/track-image when Last.fm image fails or is absent', async () => {
    const lastfmUrl = 'https://lastfm.freetls.fastly.net/i/u/300x300/broken.jpg';
    const deezerCover = 'https://cdn-images.dzcdn.net/images/cover/abc/1000x1000.jpg';

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/image-proxy')) {
        if (url.includes(encodeURIComponent(lastfmUrl))) {
          return new Response('missing', { status: 404 });
        }
        return new Response(new Uint8Array([4, 5, 6]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        });
      }
      if (url.startsWith('/api/track-image')) {
        return new Response(JSON.stringify({ imageUrl: deezerCover }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const dataUrl = await resolveTrackImage({
      artist: 'PinkPantheress',
      track: 'Stateside',
      lastfmImageUrl: lastfmUrl,
      fetcher: fetcher as typeof fetch,
    });

    expect(dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('returns null when both Last.fm and Deezer fail so UI falls back to geometric tile', async () => {
    const fetcher = vi.fn(async () => new Response('not found', { status: 404 }));

    const result = await resolveTrackImage({
      artist: 'Unknown Artist',
      track: 'Rare Track',
      fetcher: fetcher as typeof fetch,
    });

    expect(result).toBeNull();
  });

  it('returns null cleanly when aborted before starting', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn();

    const result = await resolveTrackImage({
      artist: 'Red Velvet',
      track: 'Cosmic',
      lastfmImageUrl: 'https://lastfm.freetls.fastly.net/i/u/300x300/real-cover.jpg',
      signal: controller.signal,
      fetcher: fetcher as typeof fetch,
    });

    expect(result).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('pickBestAlbumMatch', () => {
  it('picks the best matching artist + album cover', () => {
    const candidates: DeezerAlbumLike[] = [
      {
        title: 'Cosmic (Remix)',
        artist: { name: 'Another Artist' },
        cover_xl: 'https://cdn-images.dzcdn.net/wrong.jpg',
      },
      {
        title: 'Cosmic',
        artist: { name: 'Red Velvet' },
        cover_xl: 'https://cdn-images.dzcdn.net/album-cosmic-1000.jpg',
      },
    ];

    const match = pickBestAlbumMatch('Red Velvet', 'Cosmic', candidates);
    expect(match?.imageUrl).toBe('https://cdn-images.dzcdn.net/album-cosmic-1000.jpg');
    expect(match?.album.title).toBe('Cosmic');
  });

  it('rejects candidates without covers or mismatched album/artist', () => {
    const candidates: DeezerAlbumLike[] = [
      {
        title: 'Cosmic',
        artist: { name: 'Red Velvet' },
      },
      {
        title: 'Completely Different Album',
        artist: { name: 'Other Artist' },
        cover_xl: 'https://cdn-images.dzcdn.net/other.jpg',
      },
    ];

    expect(pickBestAlbumMatch('Red Velvet', 'Cosmic', candidates)).toBeNull();
  });
});

describe('resolveAlbumImage', () => {
  it('resolves album cover via /api/album-image + /api/image-proxy and caches in memory', async () => {
    const deezerCover = 'https://cdn-images.dzcdn.net/images/cover/album/1000x1000.jpg';
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/album-image')) {
        return new Response(JSON.stringify({ imageUrl: deezerCover }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/image-proxy')) {
        expect(url).toContain(encodeURIComponent(deezerCover));
        return new Response(new Uint8Array([7, 8, 9]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const first = await resolveAlbumImage({
      artist: 'Red Velvet',
      album: 'Cosmic',
      fetcher: fetcher as typeof fetch,
    });

    expect(first).toMatch(/^data:image\/jpeg;base64,/);
    expect(fetcher).toHaveBeenCalledTimes(2);

    const cached = await resolveAlbumImage({
      artist: 'Red Velvet',
      album: 'Cosmic',
      fetcher: fetcher as typeof fetch,
    });

    expect(cached).toBe(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('returns null on 404 from /api/album-image', async () => {
    const fetcher = vi.fn(async () => new Response('not found', { status: 404 }));

    const result = await resolveAlbumImage({
      artist: 'Unknown',
      album: 'Missing LP',
      fetcher: fetcher as typeof fetch,
    });

    expect(result).toBeNull();
  });
});
