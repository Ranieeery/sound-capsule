import {
  aggregateScrobbles,
  estimateListeningTime,
  normalizeName,
  topArtists,
  topTracks,
  trackKey,
  type ArtistCount,
  type ListeningEstimate,
  type Scrobble,
  type TrackCount,
} from '@/lib/aggregate';
import {
  DEFAULT_TRACK_DURATION_SECONDS,
  MAX_DURATION_LOOKUPS,
  bucketRollingToUnix,
} from '@/lib/periods';

import {
  aggregateWrappedFromCharts,
  buildWrappedBlocks,
  buildWrappedMonthWindows,
  resolveWrappedWindow,
  type WrappedChartAlbum,
  type WrappedChartArtist,
  type WrappedChartTrack,
  type WrappedPlayMoment,
  type WrappedQuarterArtists,
  type WrappedSummary,
} from '@/lib/wrapped';

const API_PROXY = '/api/lastfm';
const WRAPPED_API_PROXY = '/api/lastfm/wrapped';
export const WRAPPED_PACER_INTERVAL_MS = 200;
export const MAX_WRAPPED_DURATION_LOOKUPS = 1;
export const PAGE_SIZE = 200;
export const PAGE_CONCURRENCY = 3;
export const DURATION_CONCURRENCY = 3;
export const MAX_SCROBBLE_PAGES = 250;
export const MIN_PRIORITY_DURATION_LOOKUPS = 10;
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
  readonly retryAfterSeconds?: number;

  constructor(
    code: LastfmErrorCode,
    message: string,
    upstreamCode?: number,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'LastfmError';
    this.code = code;
    this.upstreamCode = upstreamCode;
    this.retryAfterSeconds = retryAfterSeconds;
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

export type WrappedFetchProgress =
  | { phase: 'user' }
  | { phase: 'charts'; completed: number; total: number }
  | { phase: 'months'; completed: number; total: number }
  | { phase: 'durations'; completed: number; total: number }
  | { phase: 'rate_limit'; retryAfterSeconds: number };

export interface WrappedFetchResult {
  user: LastfmUser;
  summary: WrappedSummary;
  estimate: ListeningEstimate;
  truncated: boolean;
}

export interface FetchWrappedOptions {
  username: string;
  now?: Date;
  signal?: AbortSignal;
  onProgress?: (progress: WrappedFetchProgress) => void;
  fetcher?: typeof fetch;
  endpoint?: string;
  retryBaseDelayMs?: number;
  minRequestIntervalMs?: number;
  pageConcurrency?: number;
  durationConcurrency?: number;
  fallbackDurationSeconds?: number;
  maxDurationLookups?: number;
  retryAfterScaleMs?: number;
}

interface UserInfoOptions {
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  endpoint?: string;
  retryBaseDelayMs?: number;
  pacer?: RequestPacer;
  respectRetryAfter?: boolean;
  retryAfterScaleMs?: number;
  onRateLimitWait?: (seconds: number) => void;
}

interface RawRecentTrackImage {
  '#text'?: unknown;
  size?: unknown;
}

interface RawRecentTrack {
  name?: unknown;
  artist?: unknown;
  image?: RawRecentTrackImage | RawRecentTrackImage[];
  '@attr'?: { nowplaying?: string | boolean };
  date?: { uts?: string | number };
}

const LASTFM_STAR_PLACEHOLDER = '2a96cbd8b46e442fc41c2b86b821562f';
const LASTFM_IMAGE_SIZE_ORDER = ['extralarge', 'large', 'medium', 'small'] as const;

export function extractLastfmTrackImage(
  rawImages: RawRecentTrack['image'],
): string | undefined {
  const entries = asArray(rawImages);
  if (entries.length === 0) return undefined;

  const ranked = [...entries].sort((a, b) => {
    const aSize = typeof a?.size === 'string' ? a.size.toLowerCase() : '';
    const bSize = typeof b?.size === 'string' ? b.size.toLowerCase() : '';
    const aIdx = LASTFM_IMAGE_SIZE_ORDER.indexOf(
      aSize as (typeof LASTFM_IMAGE_SIZE_ORDER)[number],
    );
    const bIdx = LASTFM_IMAGE_SIZE_ORDER.indexOf(
      bSize as (typeof LASTFM_IMAGE_SIZE_ORDER)[number],
    );
    return (aIdx === -1 ? 99 : aIdx) - (bIdx === -1 ? 99 : bIdx);
  });

  for (const entry of ranked) {
    const rawUrl = asText(entry?.['#text']).trim();
    if (!rawUrl || rawUrl.toLowerCase().includes(LASTFM_STAR_PLACEHOLDER)) continue;

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }

    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port !== '' ||
      parsed.hostname.toLowerCase() !== 'lastfm.freetls.fastly.net'
    ) {
      continue;
    }

    return parsed.toString();
  }

  return undefined;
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

interface WeeklyArtistChartPayload {
  weeklyartistchart?: {
    artist?: Array<{ name?: unknown; '#text'?: unknown; playcount?: unknown }> | { name?: unknown; '#text'?: unknown; playcount?: unknown };
  };
}

interface WeeklyTrackChartPayload {
  weeklytrackchart?: {
    track?: Array<{ name?: unknown; artist?: unknown; playcount?: unknown }> | { name?: unknown; artist?: unknown; playcount?: unknown };
  };
}

interface WeeklyAlbumChartPayload {
  weeklyalbumchart?: {
    album?: Array<{ name?: unknown; artist?: unknown; playcount?: unknown }> | { name?: unknown; artist?: unknown; playcount?: unknown };
  };
}

interface TopArtistsPayload {
  topartists?: {
    '@attr'?: { total?: string | number };
    artist?: Array<{ name?: unknown; playcount?: unknown }> | { name?: unknown; playcount?: unknown };
  };
}

interface TopTracksPayload {
  toptracks?: {
    '@attr'?: { total?: string | number };
    track?:
      | Array<{ name?: unknown; artist?: unknown; duration?: unknown }>
      | { name?: unknown; artist?: unknown; duration?: unknown };
  };
}

interface TopAlbumsPayload {
  topalbums?: {
    '@attr'?: { total?: string | number };
  };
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

function parseRetryAfterHeader(headerValue: string | null | undefined): number | undefined {
  if (!headerValue) return undefined;
  const numeric = Number(headerValue.trim());
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.ceil(numeric);
  }
  const timestamp = Date.parse(headerValue);
  if (Number.isFinite(timestamp)) {
    const diffSeconds = Math.ceil((timestamp - Date.now()) / 1000);
    return diffSeconds > 0 ? diffSeconds : 1;
  }
  return undefined;
}

async function withRetries<T>(
  task: () => Promise<T>,
  options: {
    signal?: AbortSignal;
    baseDelayMs?: number;
    attempts?: number;
    respectRetryAfter?: boolean;
    maxRateLimitWaits?: number;
    retryAfterScaleMs?: number;
    onRateLimitWait?: (seconds: number) => void;
  },
): Promise<T> {
  const attempts = options.attempts ?? MAX_ATTEMPTS;
  const baseDelayMs = options.baseDelayMs ?? RETRY_BASE_DELAY_MS;
  const maxRateLimitWaits = options.maxRateLimitWaits ?? 6;
  const retryAfterScaleMs = options.retryAfterScaleMs ?? 1000;
  let rateLimitWaits = 0;

  for (let attempt = 0; ; ) {
    if (options.signal?.aborted) throw cancelledError();

    try {
      return await task();
    } catch (error) {
      if (isAbortError(error) || options.signal?.aborted) throw cancelledError();

      if (
        options.respectRetryAfter &&
        error instanceof LastfmError &&
        error.code === 'rate_limit' &&
        rateLimitWaits < maxRateLimitWaits
      ) {
        rateLimitWaits += 1;
        const waitSeconds = Math.min(Math.max(error.retryAfterSeconds ?? 5, 1), 65);
        options.onRateLimitWait?.(waitSeconds);
        await abortableDelay(waitSeconds * retryAfterScaleMs, options.signal);
        continue;
      }

      if (!isRetryable(error) || attempt >= attempts - 1) throw normalizeError(error);

      const delay = Math.min(baseDelayMs * 2 ** attempt, 8_000);
      attempt += 1;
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
  options: { signal?: AbortSignal; fetcher?: typeof fetch; pacer?: RequestPacer; endpoint?: string },
): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    search.set(key, String(value));
  }

  await options.pacer?.wait(options.signal);

  const fetcher = options.fetcher ?? fetch;
  const endpoint = options.endpoint ?? API_PROXY;
  let response: Response;

  try {
    response = await fetcher(`${endpoint}?${search.toString()}`, {
      signal: options.signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    if (isAbortError(error) || options.signal?.aborted) throw cancelledError();
    throw error;
  }

  if (response.status === 429) {
    const retryAfterSeconds = parseRetryAfterHeader(response.headers?.get('retry-after'));
    throw new LastfmError('rate_limit', 'Last.fm rate limit reached.', 29, retryAfterSeconds);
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
        {
          signal: options.signal,
          fetcher: options.fetcher,
          pacer: options.pacer,
          endpoint: options.endpoint,
        },
      ),
    {
      signal: options.signal,
      baseDelayMs: options.retryBaseDelayMs,
      attempts: MAX_ATTEMPTS,
      respectRetryAfter: options.respectRetryAfter,
      retryAfterScaleMs: options.retryAfterScaleMs,
      onRateLimitWait: options.onRateLimitWait,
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

    const rawUts = asNumber(track.date?.uts);
    const imageUrl = extractLastfmTrackImage(track.image);
    const item: Scrobble = { name, artist };
    if (rawUts > 0) item.uts = rawUts;
    if (imageUrl) item.imageUrl = imageUrl;
    scrobbles.push(item);
  }

  return scrobbles;
}

interface RecentTracksPage {
  scrobbles: Scrobble[];
  totalPages: number;
  totalScrobbles: number;
}

interface ScrobbleRangeOptions {
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  endpoint?: string;
  retryBaseDelayMs?: number;
  pacer?: RequestPacer;
  respectRetryAfter?: boolean;
  retryAfterScaleMs?: number;
  onRateLimitWait?: (seconds: number) => void;
}

async function fetchRecentTracksPage(
  username: string,
  page: number,
  from: number,
  to: number,
  options: ScrobbleRangeOptions,
  limit = PAGE_SIZE,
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
          limit,
        },
        {
          signal: options.signal,
          fetcher: options.fetcher,
          pacer: options.pacer,
          endpoint: options.endpoint,
        },
      ),
    {
      signal: options.signal,
      baseDelayMs: options.retryBaseDelayMs,
      respectRetryAfter: options.respectRetryAfter,
      retryAfterScaleMs: options.retryAfterScaleMs,
      onRateLimitWait: options.onRateLimitWait,
    },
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
  options: ScrobbleRangeOptions & {
    onProgress?: (progress: FetchProgress) => void;
    concurrency?: number;
  },
): Promise<{ scrobbles: Scrobble[]; truncated: boolean }> {
  const concurrency = options.concurrency ?? PAGE_CONCURRENCY;
  const firstPage = await fetchRecentTracksPage(username, 1, from, to, options);

  const allScrobbles: Scrobble[] = [...firstPage.scrobbles];
  const truncated = firstPage.totalPages > MAX_SCROBBLE_PAGES;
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

  return { scrobbles: allScrobbles, truncated };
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
    endpoint?: string;
    onProgress?: (progress: FetchProgress) => void;
    retryBaseDelayMs?: number;
    concurrency?: number;
    maxLookups: number;
    pacer?: RequestPacer;
    respectRetryAfter?: boolean;
    retryAfterScaleMs?: number;
    onRateLimitWait?: (seconds: number) => void;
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
            {
              signal: options.signal,
              fetcher: options.fetcher,
              pacer: options.pacer,
              endpoint: options.endpoint,
            },
          ),
        {
          signal: options.signal,
          baseDelayMs: options.retryBaseDelayMs,
          attempts: 3,
          respectRetryAfter: options.respectRetryAfter,
          retryAfterScaleMs: options.retryAfterScaleMs,
          onRateLimitWait: options.onRateLimitWait,
        },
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

  const { scrobbles } = await fetchAllScrobbles(username, from, to, {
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

async function callWrappedProxy<T>(
  query: Record<string, string | number>,
  options: ScrobbleRangeOptions,
): Promise<T> {
  return withRetries(
    () =>
      callProxy<T>(query, {
        signal: options.signal,
        fetcher: options.fetcher,
        pacer: options.pacer,
        endpoint: options.endpoint ?? WRAPPED_API_PROXY,
      }),
    {
      signal: options.signal,
      baseDelayMs: options.retryBaseDelayMs,
      respectRetryAfter: options.respectRetryAfter,
      retryAfterScaleMs: options.retryAfterScaleMs,
      onRateLimitWait: options.onRateLimitWait,
    },
  );
}

async function fetchWeeklyArtistChart(
  username: string,
  from: number,
  to: number,
  options: ScrobbleRangeOptions,
): Promise<WrappedChartArtist[]> {
  const payload = await callWrappedProxy<WeeklyArtistChartPayload>(
    { method: 'user.getWeeklyArtistChart', user: username, from, to },
    options,
  );
  const items = asArray(payload.weeklyartistchart?.artist);
  return items
    .map((item) => ({
      name: asText(item?.name ?? item?.['#text']).trim(),
      count: asNumber(item?.playcount),
    }))
    .filter((item) => item.name.length > 0 && item.count > 0);
}

async function fetchWeeklyTrackChart(
  username: string,
  from: number,
  to: number,
  options: ScrobbleRangeOptions,
): Promise<WrappedChartTrack[]> {
  const payload = await callWrappedProxy<WeeklyTrackChartPayload>(
    { method: 'user.getWeeklyTrackChart', user: username, from, to },
    options,
  );
  const items = asArray(payload.weeklytrackchart?.track);
  return items
    .map((item) => ({
      name: asText(item?.name).trim(),
      artist: asText(item?.artist).trim(),
      count: asNumber(item?.playcount),
    }))
    .filter((item) => item.name.length > 0 && item.artist.length > 0 && item.count > 0);
}

async function fetchWeeklyAlbumChart(
  username: string,
  from: number,
  to: number,
  options: ScrobbleRangeOptions,
): Promise<WrappedChartAlbum[]> {
  const payload = await callWrappedProxy<WeeklyAlbumChartPayload>(
    { method: 'user.getWeeklyAlbumChart', user: username, from, to },
    options,
  );
  const items = asArray(payload.weeklyalbumchart?.album);
  return items
    .map((item) => ({
      name: asText(item?.name).trim(),
      artist: asText(item?.artist).trim(),
      count: asNumber(item?.playcount),
    }))
    .filter((item) => item.name.length > 0 && item.artist.length > 0 && item.count > 0);
}

async function fetchOverallTopArtists(
  username: string,
  options: ScrobbleRangeOptions,
): Promise<WrappedChartArtist[]> {
  const payload = await callWrappedProxy<TopArtistsPayload>(
    { method: 'user.getTopArtists', user: username, period: 'overall', limit: 100, page: 1 },
    options,
  );
  const items = asArray(payload.topartists?.artist);
  return items
    .map((item) => ({
      name: asText(item?.name).trim(),
      count: asNumber(item?.playcount),
    }))
    .filter((item) => item.name.length > 0 && item.count > 0);
}

async function fetchTopTracksDurations(
  username: string,
  options: ScrobbleRangeOptions,
): Promise<{ durations: Map<string, number>; totalTracks: number }> {
  const payload = await callWrappedProxy<TopTracksPayload>(
    { method: 'user.getTopTracks', user: username, period: '12month', limit: 100, page: 1 },
    options,
  );
  const durations = new Map<string, number>();
  const items = asArray(payload.toptracks?.track);
  for (const item of items) {
    const name = asText(item?.name).trim();
    const artist = asText(item?.artist).trim();
    const durationSec = asNumber(item?.duration);
    if (!name || !artist || !Number.isFinite(durationSec) || durationSec <= 0 || durationSec >= 36_000) {
      continue;
    }
    const key = trackKey(artist, name);
    if (!durations.has(key)) {
      durations.set(key, Math.round(durationSec * 1000));
    }
  }
  const totalTracks = asNumber(payload.toptracks?.['@attr']?.total);
  return { durations, totalTracks };
}

async function fetchTopCount(
  method: 'user.getTopArtists' | 'user.getTopAlbums',
  username: string,
  options: ScrobbleRangeOptions,
): Promise<number> {
  try {
    if (method === 'user.getTopArtists') {
      const payload = await callWrappedProxy<TopArtistsPayload>(
        { method, user: username, period: '12month', limit: 1, page: 1 },
        options,
      );
      return asNumber(payload.topartists?.['@attr']?.total);
    }
    const payload = await callWrappedProxy<TopAlbumsPayload>(
      { method, user: username, period: '12month', limit: 1, page: 1 },
      options,
    );
    return asNumber(payload.topalbums?.['@attr']?.total);
  } catch (error) {
    if (isLastfmError(error) && (error.code === 'cancelled' || error.code === 'private')) {
      throw error;
    }
    return 0;
  }
}

function toPlayMoment(scrobble: Scrobble | undefined): WrappedPlayMoment | null {
  if (!scrobble || typeof scrobble.uts !== 'number' || scrobble.uts <= 0) return null;
  return {
    uts: scrobble.uts,
    date: new Date(scrobble.uts * 1000),
    track: scrobble.name,
    artist: scrobble.artist,
  };
}

/**
 * Fetches the annual Sound Wrapped using Last.fm's server-aggregated chart
 * endpoints, bulk top-track durations, and 12 monthly recentTracks pages that
 * double as a stratified 2,400-scrobble sample (~25 calls total).
 */
export async function fetchWrapped(options: FetchWrappedOptions): Promise<WrappedFetchResult> {
  const {
    username,
    now = new Date(),
    signal,
    onProgress,
    fetcher,
    endpoint = WRAPPED_API_PROXY,
    retryAfterScaleMs = 1000,
    maxDurationLookups = MAX_WRAPPED_DURATION_LOOKUPS,
  } = options;

  onProgress?.({ phase: 'user' });
  const pacer = new RequestPacer(options.minRequestIntervalMs ?? WRAPPED_PACER_INTERVAL_MS);

  const reqOpts: ScrobbleRangeOptions = {
    signal,
    fetcher,
    endpoint,
    retryBaseDelayMs: options.retryBaseDelayMs,
    pacer,
    respectRetryAfter: true,
    retryAfterScaleMs,
    onRateLimitWait: (seconds) =>
      onProgress?.({ phase: 'rate_limit', retryAfterSeconds: seconds }),
  };

  const user = await fetchUserInfo(username, reqOpts);
  const window = resolveWrappedWindow(now, user.registered);
  const blocks = buildWrappedBlocks(window, now);
  const monthWindows = buildWrappedMonthWindows(window, now);

  if (blocks.length === 0 || monthWindows.length === 0) {
    throw new LastfmError('no_scrobbles', 'No scrobbles found for the wrapped period.');
  }

  const windowFromUnix = Math.floor(window.start.getTime() / 1000);
  const windowToUnix = window.isClosedYear
    ? Math.floor(window.end.getTime() / 1000)
    : bucketRollingToUnix(window.end);

  // 1. Server-aggregated charts (yearly + bulk top tracks durations + quarterly + optional overall)
  const includeOverall = !window.startedAfterJan1;
  const totalCharts = 4 + (includeOverall ? 1 : 0) + blocks.length;
  let chartsCompleted = 0;
  const bumpChart = () => {
    chartsCompleted += 1;
    onProgress?.({ phase: 'charts', completed: chartsCompleted, total: totalCharts });
  };

  onProgress?.({ phase: 'charts', completed: 0, total: totalCharts });

  const yearlyArtists = await fetchWeeklyArtistChart(user.username, windowFromUnix, windowToUnix, reqOpts);
  bumpChart();
  const yearlyTracks = await fetchWeeklyTrackChart(user.username, windowFromUnix, windowToUnix, reqOpts);
  bumpChart();
  const yearlyAlbums = await fetchWeeklyAlbumChart(user.username, windowFromUnix, windowToUnix, reqOpts);
  bumpChart();

  let topTrackDurations = new Map<string, number>();
  let reportedUniqueTracks = 0;
  try {
    const topTracksResult = await fetchTopTracksDurations(user.username, reqOpts);
    topTrackDurations = topTracksResult.durations;
    reportedUniqueTracks = topTracksResult.totalTracks;
  } catch (error) {
    if (isLastfmError(error) && (error.code === 'cancelled' || error.code === 'private')) {
      throw error;
    }
    topTrackDurations = new Map<string, number>();
  }
  bumpChart();

  // Only query exact 12-month unique totals when weekly*Chart hits Last.fm's 1,000-item cap.
  const reportedUniqueArtists =
    yearlyArtists.length >= 990
      ? await fetchTopCount('user.getTopArtists', user.username, reqOpts)
      : 0;
  const reportedUniqueAlbums =
    yearlyAlbums.length >= 990
      ? await fetchTopCount('user.getTopAlbums', user.username, reqOpts)
      : 0;

  let overallArtists: WrappedChartArtist[] = [];
  if (includeOverall) {
    try {
      overallArtists = await fetchOverallTopArtists(user.username, reqOpts);
    } catch (error) {
      if (isLastfmError(error) && (error.code === 'cancelled' || error.code === 'private')) {
        throw error;
      }
      overallArtists = [];
    }
    bumpChart();
  }

  const quarterlyArtists: WrappedQuarterArtists[] = [];
  for (const block of blocks) {
    const qArtists = await fetchWeeklyArtistChart(user.username, block.fromUnix, block.toUnix, reqOpts);
    quarterlyArtists.push({ quarter: block.quarter, artists: qArtists });
    bumpChart();
  }

  // 2. Exact monthly totals + stratified sample (up to 200 scrobbles per month)
  const totalMonthCalls = monthWindows.length;
  let monthsCompleted = 0;
  const monthlyTotals = new Array<number>(12).fill(0);
  const sampledScrobbles: Scrobble[] = [];
  let lastPlay: WrappedPlayMoment | null = null;
  let firstPlay: WrappedPlayMoment | null = null;
  let firstActiveMonthIndex = -1;

  onProgress?.({ phase: 'months', completed: 0, total: totalMonthCalls });

  for (const mw of monthWindows) {
    const res = await fetchRecentTracksPage(
      user.username,
      1,
      mw.fromUnix,
      mw.toUnix,
      reqOpts,
      PAGE_SIZE,
    );
    monthlyTotals[mw.monthIndex] = res.totalScrobbles;
    sampledScrobbles.push(...res.scrobbles);

    if (res.totalScrobbles > 0) {
      const isFirstActive = firstActiveMonthIndex === -1;
      if (isFirstActive) firstActiveMonthIndex = mw.monthIndex;

      if (res.scrobbles.length > 0) {
        const candidate = toPlayMoment(res.scrobbles[0]);
        if (candidate && (!lastPlay || candidate.uts > lastPlay.uts)) {
          lastPlay = candidate;
        }
        if (isFirstActive && res.totalScrobbles <= PAGE_SIZE) {
          for (const s of res.scrobbles) {
            const m = toPlayMoment(s);
            if (m && (!firstPlay || m.uts < firstPlay.uts)) {
              firstPlay = m;
            }
          }
        }
      }
    }
    monthsCompleted += 1;
    onProgress?.({ phase: 'months', completed: monthsCompleted, total: totalMonthCalls });
  }

  const monthlySum = monthlyTotals.reduce((a, b) => a + b, 0);
  if (monthlySum === 0 && yearlyArtists.length === 0 && yearlyTracks.length === 0) {
    throw new LastfmError('no_scrobbles', 'No scrobbles found for the wrapped period.');
  }

  if (firstActiveMonthIndex !== -1 && !firstPlay) {
    const firstMonthWindow = monthWindows.find((mw) => mw.monthIndex === firstActiveMonthIndex);
    if (firstMonthWindow) {
      const count = monthlyTotals[firstMonthWindow.monthIndex];
      const lastPageNum = Math.max(1, Math.min(MAX_SCROBBLE_PAGES, Math.ceil(count / PAGE_SIZE)));
      const firstPageRes = await fetchRecentTracksPage(
        user.username,
        lastPageNum,
        firstMonthWindow.fromUnix,
        firstMonthWindow.toUnix,
        reqOpts,
        PAGE_SIZE,
      );
      for (const s of firstPageRes.scrobbles) {
        const m = toPlayMoment(s);
        if (m && (!firstPlay || m.uts < firstPlay.uts)) {
          firstPlay = m;
        }
      }
    }
  }

  // 3. Bulk durations from user.getTopTracks + selective track.getInfo fallback
  const tracksForEstimate: TrackCount[] = yearlyTracks.map((t) => ({
    key: trackKey(t.artist, t.name),
    name: t.name,
    artist: t.artist,
    count: t.count,
  }));
  const estimateTotal = Math.max(
    monthlySum,
    yearlyTracks.reduce((sum, t) => sum + t.count, 0),
  );

  const durations = new Map<string, number | null>(topTrackDurations);
  const missingCandidates = tracksForEstimate
    .slice(0, Math.max(0, maxDurationLookups))
    .filter((track) => {
      const existing = durations.get(track.key);
      return !(typeof existing === 'number' && existing > 0);
    });

  if (missingCandidates.length > 0) {
    const lookedUp = await fetchTrackDurations(missingCandidates, {
      signal,
      fetcher,
      endpoint,
      retryBaseDelayMs: options.retryBaseDelayMs,
      concurrency: options.durationConcurrency,
      maxLookups: missingCandidates.length,
      pacer,
      respectRetryAfter: true,
      retryAfterScaleMs,
      onRateLimitWait: (seconds) =>
        onProgress?.({ phase: 'rate_limit', retryAfterSeconds: seconds }),
      onProgress: (progress) => {
        if (progress.phase === 'durations') onProgress?.(progress);
      },
    });
    for (const [key, value] of lookedUp.entries()) {
      durations.set(key, value);
    }
  } else {
    onProgress?.({ phase: 'durations', completed: 0, total: 0 });
  }

  const estimate = estimateListeningTime(
    tracksForEstimate,
    durations,
    estimateTotal,
    {
      fallbackSeconds: options.fallbackDurationSeconds ?? DEFAULT_TRACK_DURATION_SECONDS,
      maxDurationLookups: Math.max(maxDurationLookups, tracksForEstimate.length),
    },
  );

  const summary = aggregateWrappedFromCharts({
    window,
    yearlyArtists,
    yearlyTracks,
    yearlyAlbums,
    reportedUniqueArtists,
    reportedUniqueTracks,
    reportedUniqueAlbums,
    quarterlyArtists,
    overallArtists,
    monthlyTotals,
    firstPlay,
    lastPlay,
    sampledScrobbles,
    estimate,
    durationsMs: durations,
  });

  return {
    user,
    summary,
    estimate,
    truncated: false,
  };
}
