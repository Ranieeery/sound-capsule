import {
  aggregateScrobbles,
  estimateListeningTime,
  topArtists,
  topTracks,
  type ArtistCount,
  type ListeningEstimate,
  type Scrobble,
  type TrackCount,
} from '@/lib/aggregate';
import {
  DEFAULT_TRACK_DURATION_SECONDS,
  MAX_DURATION_LOOKUPS,
} from '@/lib/periods';

const API_PROXY = '/api/lastfm';
export const PAGE_SIZE = 200;
export const PAGE_CONCURRENCY = 3;
export const DURATION_CONCURRENCY = 3;
export const MAX_SCROBBLE_PAGES = 250;
export const MIN_PRIORITY_DURATION_LOOKUPS = 20;
const MAX_ATTEMPTS = 4;
const RETRY_BASE_DELAY_MS = 700;
const USER_INFO_TTL_MS = 5 * 60 * 1000;
const TRACK_DURATION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_DURATION_CACHE_ENTRIES = 2_000;

export type LastfmErrorCode =
  | 'invalid_user'
  | 'private'
  | 'no_scrobbles'
  | 'rate_limit'
  | 'network'
  | 'cancelled'
  | 'missing_api_key'
  | 'server_error'
  | 'unknown';

export class LastfmError extends Error {
  readonly code: LastfmErrorCode;
  readonly upstreamCode?: number;

  constructor(code: LastfmErrorCode, message: string, upstreamCode?: number) {
    super(message);
    this.name = 'LastfmError';
    this.code = code;
    this.upstreamCode = upstreamCode;
  }
}

export function isLastfmError(error: unknown): error is LastfmError {
  return error instanceof LastfmError;
}

export interface LastfmUser {
  username: string;
  realname?: string;
  registered: Date;
  playcount: number;
}

export type FetchProgress =
  | { phase: 'user' }
  | { phase: 'pages'; completed: number; totalPages: number; tracksFetched: number }
  | { phase: 'durations'; completed: number; total: number };

export interface CapsuleData {
  user: LastfmUser;
  totalScrobbles: number;
  topArtists: ArtistCount[];
  topTracks: TrackCount[];
  estimate: ListeningEstimate;
  /** Artist used for the hero image (top artist, or the username as a fallback). */
  coverArtist: string;
}

export interface FetchCapsuleOptions {
  username: string;
  /** Unix seconds. */
  from: number;
  /** Unix seconds. */
  to: number;
  signal?: AbortSignal;
  onProgress?: (progress: FetchProgress) => void;
  fetcher?: typeof fetch;
  retryBaseDelayMs?: number;
  /** Minimum gap between Last.fm proxy requests; 0 in tests. */
  minRequestIntervalMs?: number;
  pageConcurrency?: number;
  durationConcurrency?: number;
  fallbackDurationSeconds?: number;
  maxDurationLookups?: number;
}

interface UserInfoOptions {
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  retryBaseDelayMs?: number;
  pacer?: RequestPacer;
}

interface RawRecentTrack {
  name?: unknown;
  artist?: unknown;
  '@attr'?: { nowplaying?: string | boolean };
  date?: { uts?: string | number };
}

interface RecentTracksPayload {
  recenttracks?: {
    '@attr'?: {
      page?: string | number;
      totalPages?: string | number;
      total?: string | number;
    };
    track?: RawRecentTrack | RawRecentTrack[];
  };
  error?: number | string;
  message?: string;
}

interface UserInfoPayload {
  user?: {
    name?: string;
    realname?: string;
    playcount?: string | number;
    registered?: {
      uts?: string | number;
      unixtime?: string | number;
      '#text'?: string | number;
    };
  };
  error?: number | string;
  message?: string;
}

interface TrackInfoPayload {
  track?: { duration?: string | number };
  error?: number | string;
  message?: string;
}

const userInfoCache = new Map<string, { value: LastfmUser; expiresAt: number }>();
const trackDurationCache = new Map<string, { value: number | null; expiresAt: number }>();

/** Test helper: the cache is intentionally module-level (per browser session). */
export function clearUserInfoCache(): void {
  userInfoCache.clear();
}

/** Test helper: clears cached `track.getInfo` durations. */
export function clearTrackDurationCache(): void {
  trackDurationCache.clear();
}

function getCachedTrackDuration(key: string, now = Date.now()): { hit: boolean; value: number | null } {
  const cached = trackDurationCache.get(key);
  if (!cached) return { hit: false, value: null };
  if (cached.expiresAt <= now) {
    trackDurationCache.delete(key);
    return { hit: false, value: null };
  }
  return { hit: true, value: cached.value };
}

function setCachedTrackDuration(key: string, value: number | null, now = Date.now()): void {
  if (!trackDurationCache.has(key) && trackDurationCache.size >= MAX_DURATION_CACHE_ENTRIES) {
    const oldestKey = trackDurationCache.keys().next().value;
    if (oldestKey !== undefined) trackDurationCache.delete(oldestKey);
  }
  trackDurationCache.set(key, { value, expiresAt: now + TRACK_DURATION_TTL_MS });
}

/**
 * Keeps the top `minPriorityLookups` tracks unconditionally and only fetches
 * remaining tracks up to `maxLookups` when they were scrobbled at least twice,
 * avoiding dozens of `track.getInfo` requests for one-off plays.
 */
export function selectTracksForDurationLookup(
  tracks: readonly TrackCount[],
  maxLookups: number,
  minPriorityLookups = MIN_PRIORITY_DURATION_LOOKUPS,
): TrackCount[] {
  if (maxLookups <= 0) return [];
  const limit = Math.min(tracks.length, maxLookups);
  const priorityCount = Math.min(limit, Math.max(0, minPriorityLookups));
  return tracks.slice(0, limit).filter((track, index) => index < priorityCount || track.count >= 2);
}

export function isValidLastfmUsername(username: string): boolean {
  return /^[A-Za-z0-9_.-]{1,64}$/.test(username.trim());
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name?: string }).name === 'AbortError')
  );
}

function cancelledError(): LastfmError {
  return new LastfmError('cancelled', 'The request was cancelled.');
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (value && typeof value === 'object' && '#text' in value) {
    const text = (value as { '#text'?: unknown })['#text'];
    return typeof text === 'string' ? text : '';
  }
  return '';
}

function asNumber(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function lastfmErrorFromCode(code: number, message?: string): LastfmError {
  const fallback = message || `Last.fm error ${code}`;
  switch (code) {
    case 6:
      return new LastfmError('invalid_user', fallback, code);
    case 17:
      return new LastfmError('private', fallback, code);
    case 29:
      return new LastfmError('rate_limit', fallback, code);
    case 10:
    case 13:
      return new LastfmError('missing_api_key', fallback, code);
    case 26:
      return new LastfmError('server_error', fallback, code);
    default:
      return new LastfmError('unknown', fallback, code);
  }
}

function isRetryable(error: unknown): boolean {
  if (error instanceof LastfmError) {
    return error.code === 'rate_limit' || error.code === 'server_error';
  }
  // `fetch` rejects with a TypeError on network failures.
  return error instanceof TypeError;
}

function normalizeError(error: unknown): LastfmError {
  if (error instanceof LastfmError) return error;
  if (isAbortError(error)) return cancelledError();
  if (error instanceof TypeError) {
    return new LastfmError('network', error.message || 'Network request failed.');
  }
  return new LastfmError('unknown', error instanceof Error ? error.message : String(error));
}

function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(cancelledError());
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      reject(cancelledError());
    }

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function withRetries<T>(
  task: () => Promise<T>,
  options: { signal?: AbortSignal; baseDelayMs?: number; attempts?: number },
): Promise<T> {
  const attempts = options.attempts ?? MAX_ATTEMPTS;
  const baseDelayMs = options.baseDelayMs ?? RETRY_BASE_DELAY_MS;

  for (let attempt = 0; ; attempt += 1) {
    if (options.signal?.aborted) throw cancelledError();

    try {
      return await task();
    } catch (error) {
      if (isAbortError(error) || options.signal?.aborted) throw cancelledError();
      if (!isRetryable(error) || attempt >= attempts - 1) throw normalizeError(error);

      const delay = Math.min(baseDelayMs * 2 ** attempt, 8_000);
      await abortableDelay(delay, options.signal);
    }
  }
}

/**
 * Simple client-side pacer shared by all Last.fm calls of one capsule. The
 * Last.fm guidelines ask apps to avoid sustained bursts; concurrency alone does
 * not bound the request rate, so each worker reserves the next time slot.
 */
class RequestPacer {
  private nextAt = 0;

  constructor(private readonly intervalMs: number) {}

  async wait(signal?: AbortSignal): Promise<void> {
    if (this.intervalMs <= 0) return;
    if (signal?.aborted) throw cancelledError();

    const now = Date.now();
    const delay = Math.max(0, this.nextAt - now);
    this.nextAt = Math.max(now, this.nextAt) + this.intervalMs;

    if (delay > 0) await abortableDelay(delay, signal);
  }
}

async function callProxy<T>(
  params: Record<string, string | number>,
  options: { signal?: AbortSignal; fetcher?: typeof fetch; pacer?: RequestPacer },
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    search.set(key, String(value));
  }

  await options.pacer?.wait(options.signal);

  const fetcher = options.fetcher ?? fetch;
  let response: Response;

  try {
    response = await fetcher(`${API_PROXY}?${search.toString()}`, {
      signal: options.signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    if (isAbortError(error) || options.signal?.aborted) throw cancelledError();
    throw error;
  }

  if (response.status === 429) {
    throw new LastfmError('rate_limit', 'Last.fm rate limit reached.', 29);
  }

  let payload: ({ error?: unknown; message?: string } & Record<string, unknown>) | null = null;

  try {
    payload = (await response.json()) as { error?: unknown; message?: string } & Record<
      string,
      unknown
    >;
  } catch {
    payload = null;
  }

  if (payload?.error === 'missing_api_key') {
    throw new LastfmError(
      'missing_api_key',
      payload.message ?? 'LASTFM_API_KEY is not configured.',
    );
  }

  if (response.status >= 500) {
    throw new LastfmError('server_error', `Upstream responded with ${response.status}.`);
  }

  if (!payload) {
    throw new LastfmError('server_error', 'Upstream returned invalid JSON.');
  }

  if (payload.error === 'invalid_request') {
    throw new LastfmError('unknown', payload.message ?? 'Invalid API request.');
  }

  if (typeof payload.error === 'number') {
    throw lastfmErrorFromCode(payload.error, payload.message);
  }

  if (!response.ok) {
    throw new LastfmError('server_error', `Upstream responded with ${response.status}.`);
  }

  return payload as T;
}

export async function fetchUserInfo(
  username: string,
  options: UserInfoOptions = {},
): Promise<LastfmUser> {
  const trimmed = username.trim();
  const cacheKey = trimmed.toLowerCase();
  const cached = userInfoCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const payload = await withRetries(
    () =>
      callProxy<UserInfoPayload>(
        { method: 'user.getInfo', user: trimmed },
        { signal: options.signal, fetcher: options.fetcher, pacer: options.pacer },
      ),
    {
      signal: options.signal,
      baseDelayMs: options.retryBaseDelayMs,
      attempts: MAX_ATTEMPTS,
    },
  );

  const user = payload.user;
  if (!user) {
    throw new LastfmError('invalid_user', 'Last.fm did not return a user.');
  }

  // The REST API returns `registered.unixtime` (plus a `#text` duplicate),
  // while XML-RPC-style payloads use `registered.uts`.
  const registeredUnix = asNumber(
    user.registered?.unixtime ?? user.registered?.uts ?? user.registered?.['#text'],
  );
  const result: LastfmUser = {
    username: asText(user.name) || trimmed,
    realname: asText(user.realname) || undefined,
    registered: registeredUnix > 0 ? new Date(registeredUnix * 1000) : new Date(0),
    playcount: asNumber(user.playcount),
  };

  userInfoCache.set(cacheKey, { value: result, expiresAt: Date.now() + USER_INFO_TTL_MS });
  return result;
}

function parseScrobbles(tracks: readonly RawRecentTrack[]): Scrobble[] {
  const scrobbles: Scrobble[] = [];

  for (const track of tracks) {
    const nowPlaying =
      track['@attr']?.nowplaying === 'true' || track['@attr']?.nowplaying === true;
    // The "now playing" track has no scrobble date yet and must not count.
    if (nowPlaying) continue;

    const name = asText(track.name).trim();
    const artist = asText(track.artist).trim();
    if (!name || !artist) continue;

    scrobbles.push({ name, artist });
  }

  return scrobbles;
}

interface RecentTracksPage {
  scrobbles: Scrobble[];
  totalPages: number;
  totalScrobbles: number;
}

async function fetchRecentTracksPage(
  username: string,
  page: number,
  from: number,
  to: number,
  options: {
    signal?: AbortSignal;
    fetcher?: typeof fetch;
    retryBaseDelayMs?: number;
    pacer?: RequestPacer;
  },
): Promise<RecentTracksPage> {
  const payload = await withRetries(
    () =>
      callProxy<RecentTracksPayload>(
        {
          method: 'user.getRecentTracks',
          user: username,
          from,
          to,
          page,
          limit: PAGE_SIZE,
        },
        { signal: options.signal, fetcher: options.fetcher, pacer: options.pacer },
      ),
    { signal: options.signal, baseDelayMs: options.retryBaseDelayMs },
  );

  const recent = payload.recenttracks;
  if (!recent) {
    throw new LastfmError('no_scrobbles', 'Last.fm returned no recent tracks.');
  }

  const rawTracks = asArray(recent.track);
  const attr = recent['@attr'] ?? {};
  const totalPages = Math.max(1, asNumber(attr.totalPages));
  const totalScrobbles = asNumber(attr.total);

  return {
    scrobbles: parseScrobbles(rawTracks),
    totalPages,
    totalScrobbles,
  };
}

async function fetchAllScrobbles(
  username: string,
  from: number,
  to: number,
  options: {
    signal?: AbortSignal;
    fetcher?: typeof fetch;
    onProgress?: (progress: FetchProgress) => void;
    retryBaseDelayMs?: number;
    concurrency?: number;
    pacer?: RequestPacer;
  },
): Promise<Scrobble[]> {
  const concurrency = options.concurrency ?? PAGE_CONCURRENCY;
  const firstPage = await fetchRecentTracksPage(username, 1, from, to, options);

  const allScrobbles: Scrobble[] = [...firstPage.scrobbles];
  const totalPages = Math.min(firstPage.totalPages, MAX_SCROBBLE_PAGES);
  let completed = 1;
  let tracksFetched = firstPage.scrobbles.length;

  options.onProgress?.({ phase: 'pages', completed, totalPages, tracksFetched });

  if (totalPages > 1) {
    const pageNumbers: number[] = [];
    for (let page = 2; page <= totalPages; page += 1) pageNumbers.push(page);

    const tasks = pageNumbers.map((page) => async () => {
      const result = await fetchRecentTracksPage(username, page, from, to, options);
      completed += 1;
      tracksFetched += result.scrobbles.length;
      options.onProgress?.({ phase: 'pages', completed, totalPages, tracksFetched });
      return result.scrobbles;
    });

    const pages = await runPool(tasks, concurrency, options.signal);
    for (const scrobbles of pages) allScrobbles.push(...scrobbles);
  }

  return allScrobbles;
}

async function runPool<T>(
  tasks: ReadonlyArray<() => Promise<T>>,
  concurrency: number,
  signal?: AbortSignal,
): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let nextIndex = 0;
  let failure: unknown = null;

  const workerCount = Math.max(1, Math.min(concurrency, tasks.length));

  async function worker(): Promise<void> {
    for (;;) {
      if (failure) return;
      if (signal?.aborted) {
        failure = cancelledError();
        return;
      }

      const index = nextIndex;
      nextIndex += 1;
      if (index >= tasks.length) return;

      try {
        results[index] = await tasks[index]();
      } catch (error) {
        if (!failure) failure = error;
        return;
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (failure) {
    if (isAbortError(failure) || signal?.aborted) throw cancelledError();
    throw normalizeError(failure);
  }

  return results;
}

async function fetchTrackDurations(
  tracks: readonly TrackCount[],
  options: {
    signal?: AbortSignal;
    fetcher?: typeof fetch;
    onProgress?: (progress: FetchProgress) => void;
    retryBaseDelayMs?: number;
    concurrency?: number;
    maxLookups: number;
    pacer?: RequestPacer;
  },
): Promise<Map<string, number | null>> {
  const candidates = selectTracksForDurationLookup(tracks, options.maxLookups);
  const durations = new Map<string, number | null>();
  const uncached: TrackCount[] = [];
  const concurrency = options.concurrency ?? DURATION_CONCURRENCY;
  let completed = 0;

  for (const track of candidates) {
    const cached = getCachedTrackDuration(track.key);
    if (cached.hit) {
      durations.set(track.key, cached.value);
      completed += 1;
    } else {
      uncached.push(track);
    }
  }

  options.onProgress?.({ phase: 'durations', completed, total: candidates.length });

  if (uncached.length === 0) {
    return durations;
  }

  const tasks = uncached.map((track) => async () => {
    try {
      const payload = await withRetries(
        () =>
          callProxy<TrackInfoPayload>(
            {
              method: 'track.getInfo',
              artist: track.artist,
              track: track.name,
              autocorrect: 1,
            },
            { signal: options.signal, fetcher: options.fetcher, pacer: options.pacer },
          ),
        { signal: options.signal, baseDelayMs: options.retryBaseDelayMs, attempts: 3 },
      );

      const duration = asNumber(payload.track?.duration);
      const normalizedDuration = duration > 0 ? duration : null;
      durations.set(track.key, normalizedDuration);
      setCachedTrackDuration(track.key, normalizedDuration);
    } catch (error) {
      if (isLastfmError(error) && error.code === 'cancelled') throw error;
      if (isAbortError(error)) throw cancelledError();
      // A single missing/unavailable track must not fail the capsule; fall back
      // to the configured default duration for it (do not cache transient errors).
      durations.set(track.key, null);
    } finally {
      completed += 1;
      options.onProgress?.({ phase: 'durations', completed, total: candidates.length });
    }
  });

  await runPool(tasks, concurrency, options.signal);
  return durations;
}

/**
 * Fetches every scrobble page for the window, aggregates locally and estimates
 * listening time. Everything happens client-side; only thin stateless proxy
 * calls leave the browser.
 */
export async function fetchCapsule(options: FetchCapsuleOptions): Promise<CapsuleData> {
  const { username, from, to, signal, onProgress, fetcher } = options;

  if (from > to) {
    throw new LastfmError('unknown', 'The period start is after its end.');
  }

  onProgress?.({ phase: 'user' });
  const pacer = new RequestPacer(options.minRequestIntervalMs ?? 0);

  const user = await fetchUserInfo(username, {
    signal,
    fetcher,
    retryBaseDelayMs: options.retryBaseDelayMs,
    pacer,
  });

  const scrobbles = await fetchAllScrobbles(username, from, to, {
    signal,
    fetcher,
    onProgress,
    retryBaseDelayMs: options.retryBaseDelayMs,
    concurrency: options.pageConcurrency,
    pacer,
  });

  const aggregate = aggregateScrobbles(scrobbles);
  if (aggregate.totalScrobbles === 0) {
    throw new LastfmError('no_scrobbles', 'No scrobbles found for the selected period.');
  }

  const durations = await fetchTrackDurations(aggregate.tracks, {
    signal,
    fetcher,
    onProgress,
    retryBaseDelayMs: options.retryBaseDelayMs,
    concurrency: options.durationConcurrency,
    maxLookups: options.maxDurationLookups ?? MAX_DURATION_LOOKUPS,
    pacer,
  });

  const estimate = estimateListeningTime(
    aggregate.tracks,
    durations,
    aggregate.totalScrobbles,
    {
      fallbackSeconds: options.fallbackDurationSeconds ?? DEFAULT_TRACK_DURATION_SECONDS,
      maxDurationLookups: options.maxDurationLookups ?? MAX_DURATION_LOOKUPS,
    },
  );

  return {
    user,
    totalScrobbles: aggregate.totalScrobbles,
    topArtists: topArtists(aggregate.artists),
    topTracks: topTracks(aggregate.tracks),
    estimate,
    coverArtist: aggregate.artists[0]?.name ?? user.username,
  };
}
