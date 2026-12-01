import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearArtistImageCache, resolveArtistImage } from '@/lib/artistImage';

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
  clearArtistImageCache();
  vi.stubGlobal('FileReader', StubFileReader);
  vi.stubGlobal('Image', StubImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('resolveArtistImage', () => {
  it('converts the proxied artist image into a data URL', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/artist-image')) {
        return new Response(
          JSON.stringify({ imageUrl: 'https://cdn-images.dzcdn.net/images/artist/1/1000x1000.jpg' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('/api/image-proxy')) {
        return new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    }) as unknown as typeof fetch;

    const result = await resolveArtistImage('Radiohead', undefined, fetcher);

    expect(result).toBe('data:image/jpeg;base64,AQID');
    expect(fetcher).toHaveBeenCalledTimes(2);

    const cachedResult = await resolveArtistImage(' radiohead ', undefined, fetcher);
    expect(cachedResult).toBe('data:image/jpeg;base64,AQID');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('returns null when /api/artist-image fails', async () => {
    const fetcher = vi.fn(async () => new Response('Not found', { status: 404 })) as unknown as typeof fetch;

    const result = await resolveArtistImage('Unknown Artist', undefined, fetcher);
    expect(result).toBeNull();
  });

  it('returns null when /api/image-proxy returns a non-image content type', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/artist-image')) {
        return new Response(
          JSON.stringify({ imageUrl: 'https://cdn-images.dzcdn.net/images/artist/1/1000x1000.jpg' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('<html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }) as unknown as typeof fetch;

    const result = await resolveArtistImage('Radiohead', undefined, fetcher);
    expect(result).toBeNull();
  });

  it('returns null when /api/image-proxy responds with an error status', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/artist-image')) {
        return new Response(
          JSON.stringify({ imageUrl: 'https://cdn-images.dzcdn.net/images/artist/1/1000x1000.jpg' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Bad gateway', { status: 502 });
    }) as unknown as typeof fetch;

    const result = await resolveArtistImage('Radiohead', undefined, fetcher);
    expect(result).toBeNull();
  });
});
