/**
 * Resolves the hero image for an artist:
 * 1. `/api/artist-image` finds a Deezer artist with a picture;
 * 2. `/api/image-proxy` downloads the image and converts it to a `data:` URL
 *    so it is never fetched again by `CardHero` or the Canvas 2D PNG export.
 *
 * Any failure resolves to `null`, which makes the card use the procedural
 * canvas fallback instead of showing a broken image.
 */
const IMAGE_TIMEOUT_MS = 8_000;
const MAX_ARTIST_IMAGE_CACHE = 20;

const artistImageCache = new Map<string, string>();

/** Test helper: clears cached artist cover data URLs. */
export function clearArtistImageCache(): void {
  artistImageCache.clear();
}

/** Downloads an allowed CDN image through `/api/image-proxy` as a `data:` URL. */
export async function fetchProxiedImageAsDataUrl(
  rawImageUrl: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  if (!rawImageUrl || signal?.aborted) return null;

  try {
    const proxiedUrl = `/api/image-proxy?url=${encodeURIComponent(rawImageUrl)}`;
    const dataUrl = await fetchImageAsDataUrl(proxiedUrl, signal, fetcher);

    if (typeof Image !== 'undefined') {
      await preloadImage(dataUrl, signal);
    }

    return dataUrl;
  } catch {
    return null;
  }
}

export async function resolveArtistImage(
  artist: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  const normalized = artist.trim();
  if (!normalized || signal?.aborted) return null;

  const cacheKey = normalized.toLowerCase();
  const cached = artistImageCache.get(cacheKey);
  if (cached) return cached;

  try {
    const response = await fetcher(`/api/artist-image?name=${encodeURIComponent(normalized)}`, {
      signal,
      headers: { Accept: 'application/json' },
    });

    if (!response.ok) return null;

    const payload = (await response.json()) as { imageUrl?: unknown };
    if (typeof payload.imageUrl !== 'string' || !payload.imageUrl) return null;

    const dataUrl = await fetchProxiedImageAsDataUrl(payload.imageUrl, signal, fetcher);
    if (!dataUrl) return null;

    if (artistImageCache.size >= MAX_ARTIST_IMAGE_CACHE) {
      const oldestKey = artistImageCache.keys().next().value;
      if (oldestKey !== undefined) artistImageCache.delete(oldestKey);
    }
    artistImageCache.set(cacheKey, dataUrl);

    return dataUrl;
  } catch {
    return null;
  }
}

async function fetchImageAsDataUrl(
  url: string,
  signal: AbortSignal | undefined,
  fetcher: typeof fetch,
): Promise<string> {
  if (signal?.aborted) {
    throw Object.assign(new Error('Image loading was cancelled.'), { name: 'AbortError' });
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);

  try {
    const response = await fetcher(url, {
      signal: controller.signal,
      headers: { Accept: 'image/*' },
    });

    if (!response.ok) {
      throw new Error(`Image proxy responded with ${response.status}.`);
    }

    const contentType = response.headers.get('content-type');
    if (contentType && !contentType.trim().toLowerCase().startsWith('image/')) {
      throw new Error('The proxied resource is not an image.');
    }

    const blob = await response.blob();
    if (signal?.aborted || controller.signal.aborted) {
      throw Object.assign(new Error('Image loading was cancelled.'), { name: 'AbortError' });
    }

    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (signal?.aborted || controller.signal.aborted) {
          reject(Object.assign(new Error('Image loading was cancelled.'), { name: 'AbortError' }));
          return;
        }
        resolve(String(reader.result));
      };
      reader.onerror = () => reject(reader.error ?? new Error('Could not read the image blob.'));
      reader.readAsDataURL(blob);
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function preloadImage(src: string, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    };

    const timer = setTimeout(() => finish(new Error('Image load timed out.')), IMAGE_TIMEOUT_MS);

    const onAbort = () => {
      image.src = '';
      finish(Object.assign(new Error('Image loading was cancelled.'), { name: 'AbortError' }));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }

    signal?.addEventListener('abort', onAbort, { once: true });
    image.onload = () => finish();
    image.onerror = () => finish(new Error('Could not load the artist image.'));
    image.src = src;
  });
}
