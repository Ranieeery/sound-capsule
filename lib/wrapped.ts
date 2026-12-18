import {
  normalizeName,
  trackKey,
  type ArtistCount,
  type ListeningEstimate,
  type Scrobble,
  type TrackCount,
} from '@/lib/aggregate';
import {
  DEFAULT_TRACK_DURATION_SECONDS,
  bucketRollingToUnix,
  daysBetweenInclusive,
  startOfDay,
} from '@/lib/periods';

export interface WrappedWindow {
  year: number;
  isClosedYear: boolean;
  startedAfterJan1: boolean;
  start: Date;
  end: Date;
  daysElapsed: number;
  elapsedMonths: number;
  empty: boolean;
}

export interface WrappedBlock {
  quarter: 1 | 2 | 3 | 4;
  from: Date;
  to: Date;
  fromUnix: number;
  toUnix: number;
  isClosed: boolean;
}

export interface WrappedMonthWindow {
  monthIndex: number;
  from: Date;
  to: Date;
  fromUnix: number;
  toUnix: number;
  isClosed: boolean;
}

export interface WrappedTopArtist extends ArtistCount {
  sharePct: number;
  quartersActive: boolean[];
  quartersCount: number;
  estimatedHours: number;
}

export interface WrappedTopAlbum {
  key: string;
  name: string;
  artist: string;
  count: number;
  sharePct: number;
}

export interface WrappedSeasonLeader {
  quarter: 1 | 2 | 3 | 4;
  artist: string;
  plays: number;
}

export interface WrappedDiscovery {
  artist: string;
  plays: number;
  rank: number;
}

export interface WrappedPlayMoment {
  uts: number;
  date: Date;
  track: string;
  artist: string;
}

export interface WrappedFling {
  artist: string;
  plays: number;
  quarter: 1 | 2 | 3 | 4;
}

export interface WrappedQ1Drop {
  artist: string;
  q1Plays: number;
}

export type WrappedShiftId = 'dawn' | 'morning' | 'afternoon' | 'night';

export interface WrappedShiftStat {
  id: WrappedShiftId;
  count: number;
  sharePct: number;
  color: string;
}

export interface WrappedPeakHourStat {
  hour: number;
  count: number;
  sharePct: number;
}

export interface WrappedHeatmapCell {
  /** 0 = Monday .. 6 = Sunday */
  day: number;
  hour: number;
  count: number;
}

export interface WrappedChartArtist {
  name: string;
  count: number;
}

export interface WrappedChartTrack {
  name: string;
  artist: string;
  count: number;
}

export interface WrappedChartAlbum {
  name: string;
  artist: string;
  count: number;
}

export interface WrappedQuarterArtists {
  quarter: 1 | 2 | 3 | 4;
  artists: WrappedChartArtist[];
}

export interface WrappedChartInput {
  window: WrappedWindow;
  yearlyArtists: readonly WrappedChartArtist[];
  yearlyTracks: readonly WrappedChartTrack[];
  yearlyAlbums: readonly WrappedChartAlbum[];
  reportedUniqueArtists?: number;
  reportedUniqueTracks?: number;
  reportedUniqueAlbums?: number;
  quarterlyArtists: readonly WrappedQuarterArtists[];
  overallArtists: readonly WrappedChartArtist[];
  monthlyTotals: readonly number[];
  firstPlay: WrappedPlayMoment | null;
  lastPlay: WrappedPlayMoment | null;
  sampledScrobbles: readonly Scrobble[];
  estimate: ListeningEstimate;
  durationsMs: ReadonlyMap<string, number | null | undefined>;
}

export interface WrappedSummary {
  year: number;
  isClosedYear: boolean;
  startedAfterJan1: boolean;
  start: Date;
  end: Date;
  daysElapsed: number;
  elapsedMonths: number;
  totalScrobbles: number;
  minutes: number;
  hours: number;
  daysOfMusic: number;
  avgScrobblesPerDay: number;
  avgMinutesPerDay: number;
  uniqueArtists: number;
  uniqueTracks: number;
  uniqueAlbums: number;
  oneTimeArtists: number;
  oneTimePct: number;
  oneTimeArtistSamples: string[];
  topArtists: WrappedTopArtist[];
  topTracks: TrackCount[];
  topAlbums: WrappedTopAlbum[];
  albumListeningStyle: 'album' | 'single' | 'balanced';
  top5ArtistsPlays: number;
  top5ArtistsSharePct: number;
  topTrackMinutes: number;
  topTrackOfArtistSharePct: number;
  playEveryDays: number;
  months: number[];
  peakMonthIndex: number;
  peakMonthCount: number;
  peakAboveAvgPct: number;
  peakMonthSharePct: number;
  sampleSize: number;
  heatmapCells: WrappedHeatmapCell[];
  maxCellCount: number;
  hourTotals: number[];
  dayTotals: number[];
  peakHour: number;
  peakHourSharePct: number;
  peakDay: number;
  peakDaySharePct: number;
  peakCell: { day: number; hour: number; count: number };
  shifts: WrappedShiftStat[];
  topHours: WrappedPeakHourStat[];
  lateNightSharePct: number;
  madrugadaSharePct: number;
  madrugadaPeakHour: number;
  firstPlay: WrappedPlayMoment | null;
  lastPlay: WrappedPlayMoment | null;
  seasons: WrappedSeasonLeader[];
  artistsForHalfYear: number;
  discoveries: WrappedDiscovery[];
  fling: WrappedFling | null;
  q1LeaderDrop: WrappedQ1Drop | null;
  trackImageUrls: Record<string, string>;
  coverArtist: string;
}

/**
 * Sound Wrapped is seasonal: visible late in the year through January 15.
 * Between January 1 and January 15 it recaps the completed previous year.
 */
export function isWrappedSeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  const day = now.getDate();
  return month === 11 || (month === 0 && day <= 15);
}

export function getWrappedTargetYear(now: Date = new Date()): number {
  const month = now.getMonth();
  const day = now.getDate();
  return month === 0 && day <= 15 ? now.getFullYear() - 1 : now.getFullYear();
}

function computeElapsedMonths(
  year: number,
  start: Date,
  end: Date,
  isClosedYear: boolean,
): number {
  if (start.getTime() > end.getTime()) return 0;
  if (
    isClosedYear &&
    start.getMonth() === 0 &&
    start.getDate() === 1 &&
    end.getMonth() === 11 &&
    end.getDate() === 31
  ) {
    return 12;
  }

  let total = 0;
  const startMonth = start.getMonth();
  const endMonth = end.getMonth();
  for (let m = startMonth; m <= endMonth; m += 1) {
    const daysInMonth = new Date(year, m + 1, 0).getDate();
    const firstDay = m === startMonth ? start.getDate() : 1;
    const lastDay = m === endMonth ? end.getDate() : daysInMonth;
    total += Math.max(0, lastDay - firstDay + 1) / daysInMonth;
  }
  return Math.max(total, 1 / 31);
}

export function resolveWrappedWindow(
  now: Date = new Date(),
  registered?: Date | null,
): WrappedWindow {
  const year = getWrappedTargetYear(now);
  const isClosedYear = now.getMonth() === 0 && now.getDate() <= 15;
  const jan1 = new Date(year, 0, 1, 0, 0, 0, 0);
  const end = isClosedYear
    ? new Date(year, 11, 31, 23, 59, 59, 999)
    : new Date(now);

  let start = jan1;
  let startedAfterJan1 = false;

  if (registered && Number.isFinite(registered.getTime()) && registered.getTime() > 0) {
    const regDay = startOfDay(registered);
    if (regDay.getTime() > jan1.getTime()) {
      start = regDay;
      startedAfterJan1 = true;
    }
  }

  const empty = start.getTime() > end.getTime();
  const daysElapsed = empty ? 0 : daysBetweenInclusive(start, end);
  const elapsedMonths = empty ? 0 : computeElapsedMonths(year, start, end, isClosedYear);

  return {
    year,
    isClosedYear,
    startedAfterJan1,
    start,
    end,
    daysElapsed,
    elapsedMonths,
    empty,
  };
}

/**
 * Splits the Wrapped year into 4 quarterly blocks (max 92 days even in leap
 * years) so every request stays within the proxy's 95-day and 250-page caps.
 */
export function buildWrappedBlocks(
  window: WrappedWindow,
  now: Date = new Date(),
): WrappedBlock[] {
  if (window.empty) return [];

  const quarterSpecs: Array<{
    quarter: 1 | 2 | 3 | 4;
    startMonth: number;
    endMonth: number;
  }> = [
    { quarter: 1, startMonth: 0, endMonth: 2 },
    { quarter: 2, startMonth: 3, endMonth: 5 },
    { quarter: 3, startMonth: 6, endMonth: 8 },
    { quarter: 4, startMonth: 9, endMonth: 11 },
  ];

  const closedCutoffMs = now.getTime() - 3_600_000;
  const blocks: WrappedBlock[] = [];

  for (const spec of quarterSpecs) {
    const qStart = new Date(window.year, spec.startMonth, 1, 0, 0, 0, 0);
    const qEnd = new Date(window.year, spec.endMonth + 1, 0, 23, 59, 59, 999);

    const from = qStart.getTime() > window.start.getTime() ? qStart : window.start;
    const to = qEnd.getTime() < window.end.getTime() ? qEnd : window.end;

    if (from.getTime() > to.getTime()) continue;

    const isClosed = to.getTime() < closedCutoffMs;
    const fromUnix = Math.floor(from.getTime() / 1000);
    const toUnix = isClosed ? Math.floor(to.getTime() / 1000) : bucketRollingToUnix(to);

    blocks.push({
      quarter: spec.quarter,
      from,
      to,
      fromUnix,
      toUnix,
      isClosed,
    });
  }

  return blocks;
}

/**
 * Splits the active Wrapped window into individual calendar months for
 * fast 1-scrobble (`limit=1`) monthly total queries.
 */
export function buildWrappedMonthWindows(
  window: WrappedWindow,
  now: Date = new Date(),
): WrappedMonthWindow[] {
  if (window.empty) return [];

  const closedCutoffMs = now.getTime() - 3_600_000;
  const startMonth = window.start.getMonth();
  const endMonth = window.end.getMonth();
  const windows: WrappedMonthWindow[] = [];

  for (let m = startMonth; m <= endMonth; m += 1) {
    const mStart = new Date(window.year, m, 1, 0, 0, 0, 0);
    const mEnd = new Date(window.year, m + 1, 0, 23, 59, 59, 999);
    const from = mStart.getTime() > window.start.getTime() ? mStart : window.start;
    const to = mEnd.getTime() < window.end.getTime() ? mEnd : window.end;
    if (from.getTime() > to.getTime()) continue;

    const isClosed = to.getTime() < closedCutoffMs;
    const fromUnix = Math.floor(from.getTime() / 1000);
    const toUnix = isClosed ? Math.floor(to.getTime() / 1000) : bucketRollingToUnix(to);

    windows.push({
      monthIndex: m,
      from,
      to,
      fromUnix,
      toUnix,
      isClosed,
    });
  }

  return windows;
}

function cleanDisplay(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

function mergeArtists(list: readonly WrappedChartArtist[]): ArtistCount[] {
  const map = new Map<string, ArtistCount>();
  for (const item of list) {
    const name = cleanDisplay(item.name);
    if (!name || !Number.isFinite(item.count) || item.count <= 0) continue;
    const key = normalizeName(name);
    const existing = map.get(key);
    if (existing) {
      existing.count += item.count;
    } else {
      map.set(key, { key, name, count: item.count });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

function mergeTracks(list: readonly WrappedChartTrack[]): TrackCount[] {
  const map = new Map<string, TrackCount>();
  for (const item of list) {
    const name = cleanDisplay(item.name);
    const artist = cleanDisplay(item.artist);
    if (!name || !artist || !Number.isFinite(item.count) || item.count <= 0) continue;
    const key = trackKey(artist, name);
    const existing = map.get(key);
    if (existing) {
      existing.count += item.count;
    } else {
      map.set(key, { key, name, artist, count: item.count });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

function mergeAlbums(list: readonly WrappedChartAlbum[]): WrappedTopAlbum[] {
  const map = new Map<string, { key: string; name: string; artist: string; count: number }>();
  for (const item of list) {
    const name = cleanDisplay(item.name);
    const artist = cleanDisplay(item.artist);
    if (!name || !artist || !Number.isFinite(item.count) || item.count <= 0) continue;
    const key = trackKey(artist, name);
    const existing = map.get(key);
    if (existing) {
      existing.count += item.count;
    } else {
      map.set(key, { key, name, artist, count: item.count });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count)
    .map((entry) => ({ ...entry, sharePct: 0 }));
}

export function aggregateWrappedFromCharts(input: WrappedChartInput): WrappedSummary {
  const { window, estimate, durationsMs } = input;
  const mergedArtists = mergeArtists(input.yearlyArtists);
  const mergedTracks = mergeTracks(input.yearlyTracks);
  const mergedAlbums = mergeAlbums(input.yearlyAlbums);

  const months = Array.from({ length: 12 }, (_, idx) => Math.max(0, Math.round(input.monthlyTotals[idx] ?? 0)));
  const monthlySum = months.reduce((sum, c) => sum + c, 0);
  const trackSum = mergedTracks.reduce((sum, t) => sum + t.count, 0);
  const artistSum = mergedArtists.reduce((sum, a) => sum + a.count, 0);
  const totalScrobbles = monthlySum > 0 ? monthlySum : Math.max(trackSum, artistSum);

  const minutes = estimate.minutes;
  const hours = Math.round(estimate.rawMinutes / 60);
  const daysOfMusic = Math.round(estimate.rawMinutes / 1440);
  const safeDays = Math.max(1, window.daysElapsed);
  const avgScrobblesPerDay = Math.round(totalScrobbles / safeDays);
  const avgMinutesPerDay = Math.round(estimate.rawMinutes / safeDays);

  // Quarterly activity per artist
  const sortedQuarters = [...input.quarterlyArtists].sort((a, b) => a.quarter - b.quarter);
  const artistQuarterCounts = new Map<string, { name: string; quarters: [number, number, number, number] }>();

  for (const qBlock of sortedQuarters) {
    const qIdx = qBlock.quarter - 1;
    const mergedQ = mergeArtists(qBlock.artists);
    for (const entry of mergedQ) {
      let record = artistQuarterCounts.get(entry.key);
      if (!record) {
        record = { name: entry.name, quarters: [0, 0, 0, 0] };
        artistQuarterCounts.set(entry.key, record);
      }
      record.quarters[qIdx] += entry.count;
    }
  }

  const top5ArtistsRaw = mergedArtists.slice(0, 5);
  const enrichedTopArtists: WrappedTopArtist[] = top5ArtistsRaw.map((artist) => {
    const qRecord = artistQuarterCounts.get(artist.key);
    const quartersActive = qRecord
      ? qRecord.quarters.map((c) => c > 0)
      : [false, false, false, false];
    const quartersCount = quartersActive.filter(Boolean).length;
    const sharePct = totalScrobbles > 0 ? (artist.count / totalScrobbles) * 100 : 0;
    const estimatedHours =
      totalScrobbles > 0
        ? Math.round((estimate.rawMinutes * (artist.count / totalScrobbles)) / 60)
        : 0;
    return {
      ...artist,
      sharePct,
      quartersActive,
      quartersCount,
      estimatedHours,
    };
  });

  const topArtist = enrichedTopArtists[0];
  const top5Tracks = mergedTracks.slice(0, 5);
  const topTrack = top5Tracks[0];
  const top5ArtistsPlays = enrichedTopArtists.reduce((sum, a) => sum + a.count, 0);
  const top5ArtistsSharePct = totalScrobbles > 0 ? (top5ArtistsPlays / totalScrobbles) * 100 : 0;

  const top5Albums: WrappedTopAlbum[] = mergedAlbums.slice(0, 5).map((album) => ({
    ...album,
    sharePct: totalScrobbles > 0 ? (album.count / totalScrobbles) * 100 : 0,
  }));
  const albumListeningStyle: 'album' | 'single' | 'balanced' = (() => {
    if (top5Albums.length === 0 || !topTrack || topTrack.count <= 0) return 'balanced';
    const ratio = top5Albums[0].count / topTrack.count;
    if (ratio >= 2.2) return 'album';
    if (ratio <= 1.3) return 'single';
    return 'balanced';
  })();

  let topTrackMinutes = 0;
  if (topTrack) {
    const rawDurationMs = durationsMs.get(topTrack.key);
    const durationSec =
      typeof rawDurationMs === 'number' && Number.isFinite(rawDurationMs) && rawDurationMs > 0
        ? rawDurationMs / 1000
        : DEFAULT_TRACK_DURATION_SECONDS;
    topTrackMinutes = Math.round((topTrack.count * durationSec) / 60);
  }
  const topTrackOfArtistSharePct =
    topArtist && topTrack && topArtist.count > 0 ? (topTrack.count / topArtist.count) * 100 : 0;
  const playEveryDays = topTrack && topTrack.count > 0 ? window.daysElapsed / topTrack.count : 0;

  // Last.fm weekly*Chart endpoints hard-cap responses at 1,000 items without @attr.total.
  const uniqueArtists =
    mergedArtists.length >= 990 && (input.reportedUniqueArtists ?? 0) > mergedArtists.length
      ? Math.round(input.reportedUniqueArtists!)
      : mergedArtists.length;
  const uniqueTracks =
    mergedTracks.length >= 990 && (input.reportedUniqueTracks ?? 0) > mergedTracks.length
      ? Math.round(input.reportedUniqueTracks!)
      : mergedTracks.length;
  const uniqueAlbums =
    mergedAlbums.length >= 990 && (input.reportedUniqueAlbums ?? 0) > mergedAlbums.length
      ? Math.round(input.reportedUniqueAlbums!)
      : mergedAlbums.length;

  // One-time artists from yearly chart (recovering truncated single-play tail when capped at 1,000)
  const oneTimeList = mergedArtists.filter((a) => a.count === 1);
  const truncatedArtists = Math.max(0, uniqueArtists - mergedArtists.length);
  const tailIsSinglePlay =
    mergedArtists.length > 0 && mergedArtists[mergedArtists.length - 1].count === 1;
  const oneTimeArtists = oneTimeList.length + (tailIsSinglePlay ? truncatedArtists : 0);
  const oneTimePct = uniqueArtists > 0 ? (oneTimeArtists / uniqueArtists) * 100 : 0;
  const oneTimeArtistSamples: string[] =
    oneTimeList.length <= 6
      ? oneTimeList.map((a) => a.name)
      : Array.from(
          { length: 6 },
          (_, i) => oneTimeList[Math.floor((i * oneTimeList.length) / 6)].name,
        );

  // Concentration ("Monogamia musical": how many artists needed for 50% of yearly plays)
  let artistsForHalfYear = 0;
  const concentrationTotal = Math.max(totalScrobbles, artistSum);
  if (concentrationTotal > 0) {
    const target = concentrationTotal * 0.5;
    let running = 0;
    for (const artist of mergedArtists) {
      running += artist.count;
      artistsForHalfYear += 1;
      if (running >= target) break;
    }
  }

  // Monthly distribution
  let peakMonthIndex = 0;
  for (let i = 1; i < 12; i += 1) {
    if (months[i] > months[peakMonthIndex]) peakMonthIndex = i;
  }
  const yearMonthTotal = months.reduce((sum, count) => sum + count, 0);
  const peakMonthCount = months[peakMonthIndex];
  const monthlyAvg = window.elapsedMonths > 0 ? yearMonthTotal / window.elapsedMonths : 0;
  const peakAboveAvgPct = monthlyAvg > 0 ? ((peakMonthCount / monthlyAvg) - 1) * 100 : 0;
  const peakMonthSharePct = yearMonthTotal > 0 ? (peakMonthCount / yearMonthTotal) * 100 : 0;

  // 4 Seasons (Q1..Q4 leader)
  const seasons: WrappedSeasonLeader[] = [];
  for (const qBlock of sortedQuarters) {
    const mergedQ = mergeArtists(qBlock.artists);
    const leader = mergedQ[0];
    if (leader && leader.count > 0) {
      seasons.push({
        quarter: qBlock.quarter,
        artist: leader.name,
        plays: leader.count,
      });
    }
  }

  // Discoveries of the year (artist's lifetime plays match this year's plays)
  const discoveries: WrappedDiscovery[] = [];
  if (!window.startedAfterJan1 && input.overallArtists.length > 0) {
    const overallMap = new Map<string, number>();
    for (const entry of input.overallArtists) {
      const key = normalizeName(entry.name);
      if (key && entry.count > 0) {
        overallMap.set(key, Math.max(overallMap.get(key) ?? 0, entry.count));
      }
    }
    const candidates = mergedArtists.slice(0, 25);
    candidates.forEach((artist, idx) => {
      if (discoveries.length >= 4 || artist.count < 5) return;
      const overallCount = overallMap.get(artist.key);
      if (overallCount !== undefined && overallCount <= artist.count * 1.05) {
        discoveries.push({
          artist: artist.name,
          plays: artist.count,
          rank: idx + 1,
        });
      }
    });
  }

  // Quarterly Fling & Q1->Q4 Drop
  const topArtistKey = topArtist?.key;
  let fling: WrappedFling | null = null;
  for (const [key, entry] of artistQuarterCounts.entries()) {
    if (key === topArtistKey) continue;
    const active = entry.quarters
      .map((count, idx) => ({ count, quarter: (idx + 1) as 1 | 2 | 3 | 4 }))
      .filter((item) => item.count > 0);
    if (active.length !== 1) continue;
    const only = active[0];
    if (only.count < 5) continue;
    if (!fling || only.count > fling.plays) {
      fling = { artist: entry.name, plays: only.count, quarter: only.quarter };
    }
  }
  if (!fling) {
    for (const [key, entry] of artistQuarterCounts.entries()) {
      if (key === topArtistKey) continue;
      const totalQ = entry.quarters.reduce((sum, c) => sum + c, 0);
      const maxQ = Math.max(...entry.quarters);
      const maxIdx = entry.quarters.indexOf(maxQ);
      if (totalQ < 5 || maxQ / totalQ < 0.85) continue;
      if (!fling || maxQ > fling.plays) {
        fling = {
          artist: entry.name,
          plays: maxQ,
          quarter: (maxIdx + 1) as 1 | 2 | 3 | 4,
        };
      }
    }
  }

  let q1LeaderDrop: WrappedQ1Drop | null = null;
  if (window.start.getMonth() <= 2 && window.end.getMonth() >= 9) {
    for (const entry of artistQuarterCounts.values()) {
      const q1 = entry.quarters[0];
      const q4 = entry.quarters[3];
      if (q1 < 5 || q4 > 0) continue;
      if (!q1LeaderDrop || q1 > q1LeaderDrop.q1Plays) {
        q1LeaderDrop = { artist: entry.name, q1Plays: q1 };
      }
    }
  }

  // Heatmap 7x24 & insomnia from sampled scrobbles + track images lookup
  const matrix = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const hourTotals = new Array<number>(24).fill(0);
  const dayTotals = new Array<number>(7).fill(0);
  const sampledTrackImages = new Map<string, string>();
  let sampleSize = 0;

  for (const scrobble of input.sampledScrobbles) {
    const sName = cleanDisplay(scrobble.name);
    const sArtist = cleanDisplay(scrobble.artist);
    if (sName && sArtist && scrobble.imageUrl) {
      const tKey = trackKey(sArtist, sName);
      if (!sampledTrackImages.has(tKey)) {
        sampledTrackImages.set(tKey, scrobble.imageUrl);
      }
    }
    const uts =
      typeof scrobble.uts === 'number' && Number.isFinite(scrobble.uts) && scrobble.uts > 0
        ? scrobble.uts
        : null;
    if (uts === null) continue;

    const date = new Date(uts * 1000);
    const weekday = (date.getDay() + 6) % 7;
    const hour = date.getHours();
    matrix[weekday][hour] += 1;
    hourTotals[hour] += 1;
    dayTotals[weekday] += 1;
    sampleSize += 1;
  }

  const trackImageUrls: Record<string, string> = {};
  for (const track of top5Tracks) {
    const img = sampledTrackImages.get(track.key);
    if (img) trackImageUrls[track.key] = img;
  }

  const heatmapCells: WrappedHeatmapCell[] = [];
  let maxCellCount = 0;
  let peakCell = { day: 0, hour: 0, count: 0 };

  for (let day = 0; day < 7; day += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      const count = matrix[day][hour];
      heatmapCells.push({ day, hour, count });
      if (count > maxCellCount) maxCellCount = count;
      if (count > peakCell.count) peakCell = { day, hour, count };
    }
  }

  const timedTotal = Math.max(1, sampleSize);
  let peakHour = 0;
  for (let h = 1; h < 24; h += 1) {
    if (hourTotals[h] > hourTotals[peakHour]) peakHour = h;
  }
  let peakDay = 0;
  for (let d = 1; d < 7; d += 1) {
    if (dayTotals[d] > dayTotals[peakDay]) peakDay = d;
  }

  const shiftDefs: Array<{ id: WrappedShiftId; start: number; end: number; color: string }> = [
    { id: 'dawn', start: 0, end: 5, color: '#6c7bd9' },
    { id: 'morning', start: 6, end: 11, color: '#7ed08a' },
    { id: 'afternoon', start: 12, end: 17, color: '#e7c27a' },
    { id: 'night', start: 18, end: 23, color: '#f06848' },
  ];

  const shifts: WrappedShiftStat[] = shiftDefs.map((def) => {
    let count = 0;
    for (let h = def.start; h <= def.end; h += 1) count += hourTotals[h];
    return {
      id: def.id,
      count,
      sharePct: (count / timedTotal) * 100,
      color: def.color,
    };
  });

  const topHours: WrappedPeakHourStat[] = hourTotals
    .map((count, hour) => ({ hour, count, sharePct: (count / timedTotal) * 100 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  const lateNightSharePct = ((hourTotals[22] + hourTotals[23]) / timedTotal) * 100;
  const madrugadaSharePct = shifts[0].sharePct;
  let madrugadaPeakHour = 0;
  for (let h = 1; h <= 5; h += 1) {
    if (hourTotals[h] > hourTotals[madrugadaPeakHour]) madrugadaPeakHour = h;
  }

  return {
    year: window.year,
    isClosedYear: window.isClosedYear,
    startedAfterJan1: window.startedAfterJan1,
    start: window.start,
    end: window.end,
    daysElapsed: window.daysElapsed,
    elapsedMonths: window.elapsedMonths,
    totalScrobbles,
    minutes,
    hours,
    daysOfMusic,
    avgScrobblesPerDay,
    avgMinutesPerDay,
    uniqueArtists,
    uniqueTracks,
    uniqueAlbums,
    oneTimeArtists,
    oneTimePct,
    oneTimeArtistSamples,
    topArtists: enrichedTopArtists,
    topTracks: top5Tracks,
    topAlbums: top5Albums,
    albumListeningStyle,
    top5ArtistsPlays,
    top5ArtistsSharePct,
    topTrackMinutes,
    topTrackOfArtistSharePct,
    playEveryDays,
    months,
    peakMonthIndex,
    peakMonthCount,
    peakAboveAvgPct,
    peakMonthSharePct,
    sampleSize,
    heatmapCells,
    maxCellCount,
    hourTotals,
    dayTotals,
    peakHour,
    peakHourSharePct: (hourTotals[peakHour] / timedTotal) * 100,
    peakDay,
    peakDaySharePct: (dayTotals[peakDay] / timedTotal) * 100,
    peakCell,
    shifts,
    topHours,
    lateNightSharePct,
    madrugadaSharePct,
    madrugadaPeakHour,
    firstPlay: input.firstPlay,
    lastPlay: input.lastPlay,
    seasons,
    artistsForHalfYear,
    discoveries,
    fling,
    q1LeaderDrop,
    trackImageUrls,
    coverArtist: topArtist?.name ?? '',
  };
}
