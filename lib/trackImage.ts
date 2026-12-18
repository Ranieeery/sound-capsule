import { trackKey } from '@/lib/aggregate';
import { fetchProxiedImageAsDataUrl } from '@/lib/artistImage';

const MAX_TRACK_IMAGE_CACHE = 30;
const trackImageCache = new Map<string, string>();
const albumImageCache = new Map<string, string>();

/** Test helper: clears cached track album cover data URLs. */
export function clearTrackImageCache(): void {
  trackImageCache.clear();
}

/** Test helper: clears cached album cover data URLs. */
export function clearAlbumImageCache(): void {
  albumImageCache.clear();
}

function storeCached(cache: Map<string, string>, key: string, dataUrl: string): void {
  if (cache.size >= MAX_TRACK_IMAGE_CACHE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, dataUrl);
}

export interface ResolveTrackImageOptions {
  artist: string;
  track: string;
  lastfmImageUrl?: string;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}

/**
 * 3-tier album artwork resolution for tracks:
 * 1. Last.fm `track.image` captured during history fetch (zero extra API calls);
 * 2. Deezer `/api/track-image` album cover fallback;
 * 3. `null`, letting the UI render the deterministic geometric tile.
 */
export async function resolveTrackImage({
  artist,
  track,
  lastfmImageUrl,
  signal,
  fetcher = fetch,
}: ResolveTrackImageOptions): Promise<string | null> {
  const cleanArtist = artist.trim();
  const cleanTrack = track.trim();
  if (!cleanArtist || !cleanTrack || signal?.aborted) return null;

  const cacheKey = trackKey(cleanArtist, cleanTrack);
  const cached = trackImageCache.get(cacheKey);
  if (cached) return cached;

  if (lastfmImageUrl) {
    const lastfmDataUrl = await fetchProxiedImageAsDataUrl(lastfmImageUrl, signal, fetcher);
    if (lastfmDataUrl) {
      storeCached(trackImageCache, cacheKey, lastfmDataUrl);
      return lastfmDataUrl;
    }
    if (signal?.aborted) return null;
  }

  try {
    const params = new URLSearchParams({ artist: cleanArtist, track: cleanTrack });
    const response = await fetcher(`/api/track-image?${params.toString()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) return null;

    const payload = (await response.json()) as { imageUrl?: unknown };
    if (typeof payload.imageUrl !== 'string' || !payload.imageUrl) return null;

    const deezerDataUrl = await fetchProxiedImageAsDataUrl(payload.imageUrl, signal, fetcher);
    if (!deezerDataUrl) return null;

    storeCached(trackImageCache, cacheKey, deezerDataUrl);
    return deezerDataUrl;
  } catch {
    return null;
  }
}

export interface ResolveAlbumImageOptions {
  artist: string;
  album: string;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}

/** Resolves an album cover via `/api/album-image` + `/api/image-proxy` as a `data:` URL. */
export async function resolveAlbumImage({
  artist,
  album,
  signal,
  fetcher = fetch,
}: ResolveAlbumImageOptions): Promise<string | null> {
  const cleanArtist = artist.trim();
  const cleanAlbum = album.trim();
  if (!cleanArtist || !cleanAlbum || signal?.aborted) return null;

  const cacheKey = trackKey(cleanArtist, cleanAlbum);
  const cached = albumImageCache.get(cacheKey);
  if (cached) return cached;

  try {
    const params = new URLSearchParams({ artist: cleanArtist, album: cleanAlbum });
    const response = await fetcher(`/api/album-image?${params.toString()}`, {
      signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) return null;

    const payload = (await response.json()) as { imageUrl?: unknown };
    if (typeof payload.imageUrl !== 'string' || !payload.imageUrl) return null;

    const dataUrl = await fetchProxiedImageAsDataUrl(payload.imageUrl, signal, fetcher);
    if (!dataUrl) return null;

    storeCached(albumImageCache, cacheKey, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}
