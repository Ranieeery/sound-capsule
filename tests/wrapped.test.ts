import { describe, expect, it } from 'vitest';
import { estimateListeningTime, trackKey, type Scrobble } from '@/lib/aggregate';
import {
  aggregateWrappedFromCharts,
  buildWrappedBlocks,
  buildWrappedMonthWindows,
  isWrappedSeason,
  resolveWrappedWindow,
  type WrappedChartInput,
} from '@/lib/wrapped';

function unixAt(year: number, month: number, day: number, hour = 12, minute = 0): number {
  return Math.floor(new Date(year, month, day, hour, minute, 0, 0).getTime() / 1000);
}

describe('isWrappedSeason', () => {
  it('is active throughout December and Jan 1–15, and inactive afterward', () => {
    expect(isWrappedSeason(new Date(2026, 10, 30, 23, 59))).toBe(false);
    expect(isWrappedSeason(new Date(2026, 11, 1, 0, 0))).toBe(true);
    expect(isWrappedSeason(new Date(2026, 11, 18, 15, 0))).toBe(true);
    expect(isWrappedSeason(new Date(2026, 11, 31, 23, 59))).toBe(true);
    expect(isWrappedSeason(new Date(2027, 0, 1, 0, 0))).toBe(true);
    expect(isWrappedSeason(new Date(2027, 0, 15, 23, 59))).toBe(true);
    expect(isWrappedSeason(new Date(2027, 0, 16, 0, 0))).toBe(false);
    expect(isWrappedSeason(new Date(2027, 1, 1, 12, 0))).toBe(false);
  });
});

describe('resolveWrappedWindow', () => {
  it('uses Jan 1 -> now as ongoing year in December', () => {
    const now = new Date(2026, 11, 18, 14, 30, 0, 0);
    const win = resolveWrappedWindow(now, new Date(2020, 4, 1));

    expect(win.year).toBe(2026);
    expect(win.isClosedYear).toBe(false);
    expect(win.startedAfterJan1).toBe(false);
    expect(win.start.getFullYear()).toBe(2026);
    expect(win.start.getMonth()).toBe(0);
    expect(win.start.getDate()).toBe(1);
    expect(win.end.getTime()).toBe(now.getTime());
    expect(win.empty).toBe(false);
  });

  it('uses Jan 1 -> Dec 31 of the previous year during Jan 1–15', () => {
    const now = new Date(2027, 0, 10, 10, 0, 0, 0);
    const win = resolveWrappedWindow(now, new Date(2022, 2, 15));

    expect(win.year).toBe(2026);
    expect(win.isClosedYear).toBe(true);
    expect(win.startedAfterJan1).toBe(false);
    expect(win.start.getFullYear()).toBe(2026);
    expect(win.start.getMonth()).toBe(0);
    expect(win.start.getDate()).toBe(1);
    expect(win.end.getFullYear()).toBe(2026);
    expect(win.end.getMonth()).toBe(11);
    expect(win.end.getDate()).toBe(31);
    expect(win.daysElapsed).toBe(365);
    expect(win.elapsedMonths).toBe(12);
    expect(win.empty).toBe(false);
  });

  it('clamps start to user registration day when created mid-year and marks empty after Dec 31', () => {
    const now = new Date(2026, 11, 18, 12, 0);
    const regMidYear = new Date(2026, 5, 10, 19, 20);
    const win = resolveWrappedWindow(now, regMidYear);

    expect(win.startedAfterJan1).toBe(true);
    expect(win.start.getMonth()).toBe(5);
    expect(win.start.getDate()).toBe(10);
    expect(win.empty).toBe(false);

    const janNow = new Date(2027, 0, 5, 12, 0);
    const regNextYear = new Date(2027, 0, 2, 8, 0);
    const emptyWin = resolveWrappedWindow(janNow, regNextYear);
    expect(emptyWin.empty).toBe(true);
    expect(emptyWin.daysElapsed).toBe(0);
  });
});

describe('buildWrappedBlocks', () => {
  it('splits a full leap year into 4 quarterly blocks of <= 92 days each', () => {
    const now = new Date(2025, 0, 10, 12, 0);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));
    expect(win.year).toBe(2024);

    const blocks = buildWrappedBlocks(win, now);
    expect(blocks).toHaveLength(4);

    for (const block of blocks) {
      const spanDays = (block.to.getTime() - block.from.getTime()) / 86_400_000;
      expect(spanDays).toBeLessThanOrEqual(92.001);
      expect(block.isClosed).toBe(true);
    }

    expect(blocks[0].quarter).toBe(1);
    expect(blocks[3].quarter).toBe(4);
  });

  it('buckets only the active ongoing quarter when mid-December', () => {
    const now = new Date(2026, 11, 18, 14, 17, 22);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));
    const blocks = buildWrappedBlocks(win, now);

    expect(blocks).toHaveLength(4);
    expect(blocks[0].isClosed).toBe(true);
    expect(blocks[1].isClosed).toBe(true);
    expect(blocks[2].isClosed).toBe(true);
    expect(blocks[3].isClosed).toBe(false);
    expect(blocks[3].toUnix % 300).toBe(0);
  });

  it('skips quarters before mid-year account registration', () => {
    const now = new Date(2026, 11, 18, 14, 0);
    const win = resolveWrappedWindow(now, new Date(2026, 6, 5, 10, 0));
    const blocks = buildWrappedBlocks(win, now);

    expect(blocks.map((b) => b.quarter)).toEqual([3, 4]);
    expect(blocks[0].from.getMonth()).toBe(6);
    expect(blocks[0].from.getDate()).toBe(5);
  });
});

describe('buildWrappedMonthWindows', () => {
  it('builds 12 closed monthly windows for a completed year', () => {
    const now = new Date(2025, 0, 10, 12, 0);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));
    const months = buildWrappedMonthWindows(win, now);

    expect(months).toHaveLength(12);
    expect(months.every((m) => m.isClosed)).toBe(true);
    expect(months[0].monthIndex).toBe(0);
    expect(months[11].monthIndex).toBe(11);
  });

  it('marks only the active December month as open with 5-minute rounded end', () => {
    const now = new Date(2026, 11, 18, 14, 17, 22);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));
    const months = buildWrappedMonthWindows(win, now);

    expect(months).toHaveLength(12);
    expect(months.slice(0, 11).every((m) => m.isClosed)).toBe(true);
    expect(months[11].isClosed).toBe(false);
    expect(months[11].toUnix % 300).toBe(0);
  });

  it('skips months before mid-year registration and clamps the first month start', () => {
    const now = new Date(2026, 11, 18, 14, 0);
    const win = resolveWrappedWindow(now, new Date(2026, 6, 5, 10, 0));
    const months = buildWrappedMonthWindows(win, now);

    expect(months.map((m) => m.monthIndex)).toEqual([6, 7, 8, 9, 10, 11]);
    expect(months[0].from.getMonth()).toBe(6);
    expect(months[0].from.getDate()).toBe(5);
  });
});

describe('aggregateWrappedFromCharts', () => {
  it('computes chart totals, albums, seasons, discoveries, monogamy, and sample rhythms', () => {
    const now = new Date(2026, 11, 18, 22, 0);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));

    const yearlyArtists = [
      { name: 'Main Band', count: 120 },
      { name: 'Summer Fling', count: 60 },
      { name: 'Indie Spark', count: 50 },
      { name: 'Lost Hero', count: 40 },
      { name: 'Band Five', count: 30 },
      { name: 'One Hit', count: 1 },
      { name: 'Another One', count: 1 },
    ];
    const yearlyTracks = [
      { name: 'Main Track', artist: 'Main Band', count: 80 },
      { name: 'Other Main', artist: 'Main Band', count: 40 },
      { name: 'Spark', artist: 'Summer Fling', count: 60 },
    ];
    const yearlyAlbums = [
      { name: 'Main LP', artist: 'Main Band', count: 180 },
      { name: 'Summer EP', artist: 'Summer Fling', count: 50 },
      { name: 'Hero LP', artist: 'Lost Hero', count: 40 },
    ];
    const totalScrobbles = yearlyArtists.reduce((sum, a) => sum + a.count, 0);
    const durations = new Map<string, number | null>([
      ['main band\u0000main track', 240_000],
    ]);
    const estimate = estimateListeningTime(
      yearlyTracks.map((t) => ({
        key: trackKey(t.artist, t.name),
        name: t.name,
        artist: t.artist,
        count: t.count,
      })),
      durations,
      totalScrobbles,
    );

    const sampledScrobbles: Scrobble[] = [
      { name: 'Main Track', artist: 'Main Band', uts: unixAt(2026, 0, 15, 1, 15) },
      { name: 'Main Track', artist: 'Main Band', uts: unixAt(2026, 2, 10, 1, 30) },
      { name: 'Main Track', artist: 'Main Band', uts: unixAt(2026, 4, 12, 2, 0) },
      { name: 'Spark', artist: 'Summer Fling', uts: unixAt(2026, 7, 20, 22, 30) },
      { name: 'Other Main', artist: 'Main Band', uts: unixAt(2026, 10, 5, 15, 0) },
    ];

    const input: WrappedChartInput = {
      window: win,
      yearlyArtists,
      yearlyTracks,
      yearlyAlbums,
      quarterlyArtists: [
        { quarter: 1, artists: [{ name: 'Lost Hero', count: 40 }, { name: 'Main Band', count: 25 }] },
        { quarter: 2, artists: [{ name: 'Indie Spark', count: 50 }, { name: 'Main Band', count: 30 }] },
        { quarter: 3, artists: [{ name: 'Summer Fling', count: 60 }, { name: 'Main Band', count: 30 }] },
        { quarter: 4, artists: [{ name: 'Main Band', count: 35 }, { name: 'Band Five', count: 30 }] },
      ],
      overallArtists: [
        { name: 'Main Band', count: 600 },
        { name: 'Summer Fling', count: 60 },
        { name: 'Indie Spark', count: 50 },
      ],
      monthlyTotals: [25, 20, 20, 20, 30, 30, 20, 72, 20, 15, 15, 15],
      firstPlay: {
        track: 'Intro',
        artist: 'Lost Hero',
        uts: unixAt(2026, 0, 1, 1, 15),
        date: new Date(unixAt(2026, 0, 1, 1, 15) * 1000),
      },
      lastPlay: {
        track: 'Closer',
        artist: 'Main Band',
        uts: unixAt(2026, 11, 18, 22, 40),
        date: new Date(unixAt(2026, 11, 18, 22, 40) * 1000),
      },
      sampledScrobbles,
      estimate,
      durationsMs: durations,
    };

    const summary = aggregateWrappedFromCharts(input);

    expect(summary.totalScrobbles).toBe(302);
    expect(summary.uniqueArtists).toBe(7);
    expect(summary.uniqueTracks).toBe(3);
    expect(summary.uniqueAlbums).toBe(3);
    expect(summary.oneTimeArtists).toBe(2);
    expect(summary.oneTimePct).toBeCloseTo((2 / 7) * 100);
    expect(summary.oneTimeArtistSamples).toEqual(['One Hit', 'Another One']);

    expect(summary.topArtists[0].name).toBe('Main Band');
    expect(summary.topArtists[0].count).toBe(120);
    expect(summary.topArtists[0].quartersActive).toEqual([true, true, true, true]);
    expect(summary.topArtists[0].quartersCount).toBe(4);
    expect(summary.topTracks[0].name).toBe('Main Track');
    expect(summary.topTracks[0].count).toBe(80);
    expect(summary.topTrackMinutes).toBe(320);

    expect(summary.topAlbums[0]).toMatchObject({ name: 'Main LP', artist: 'Main Band', count: 180 });
    expect(summary.albumListeningStyle).toBe('album');
    expect(summary.seasons.map((s) => s.artist)).toEqual([
      'Lost Hero',
      'Indie Spark',
      'Summer Fling',
      'Main Band',
    ]);
    expect(summary.artistsForHalfYear).toBe(2);
    expect(summary.discoveries.map((d) => d.artist)).toEqual(['Summer Fling', 'Indie Spark']);

    expect(summary.firstPlay?.track).toBe('Intro');
    expect(summary.lastPlay?.track).toBe('Closer');
    expect(summary.peakMonthIndex).toBe(7);
    expect(summary.peakMonthCount).toBe(72);
    expect(summary.peakAboveAvgPct).toBeGreaterThan(0);
    expect(summary.fling).toEqual({
      artist: 'Summer Fling',
      plays: 60,
      quarter: 3,
    });
    expect(summary.q1LeaderDrop).toEqual({
      artist: 'Lost Hero',
      q1Plays: 40,
    });
    expect(summary.sampleSize).toBe(5);
    expect(summary.heatmapCells).toHaveLength(168);
    expect(summary.shifts).toHaveLength(4);
    expect(summary.madrugadaPeakHour).toBe(1);
    expect(summary.lateNightSharePct).toBeGreaterThan(0);
    expect(summary.madrugadaSharePct).toBeGreaterThan(0);
  });

  it('returns null optional fun facts and empty collections when thresholds are not met', () => {
    const now = new Date(2026, 11, 18, 20, 0);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));
    const yearlyArtists = [{ name: 'Solo Artist', count: 2 }];
    const yearlyTracks = [
      { name: 'Solo Song', artist: 'Solo Artist', count: 1 },
      { name: 'Another Song', artist: 'Solo Artist', count: 1 },
    ];
    const estimate = estimateListeningTime(
      yearlyTracks.map((t) => ({
        key: trackKey(t.artist, t.name),
        name: t.name,
        artist: t.artist,
        count: t.count,
      })),
      new Map(),
      2,
    );

    const summary = aggregateWrappedFromCharts({
      window: win,
      yearlyArtists,
      yearlyTracks,
      yearlyAlbums: [],
      quarterlyArtists: [{ quarter: 2, artists: [{ name: 'Solo Artist', count: 2 }] }],
      overallArtists: [],
      monthlyTotals: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0],
      firstPlay: null,
      lastPlay: null,
      sampledScrobbles: [],
      estimate,
      durationsMs: new Map(),
    });

    expect(summary.fling).toBeNull();
    expect(summary.q1LeaderDrop).toBeNull();
    expect(summary.discoveries).toEqual([]);
    expect(summary.oneTimeArtists).toBe(0);
    expect(summary.oneTimeArtistSamples).toEqual([]);
    expect(summary.sampleSize).toBe(0);
  });

  it('caps oneTimeArtistSamples deterministically at 6 names', () => {
    const now = new Date(2026, 11, 18, 20, 0);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));
    const yearlyArtists = Array.from({ length: 12 }, (_, i) => ({
      name: `Artist ${i}`,
      count: 1,
    }));
    const yearlyTracks = Array.from({ length: 12 }, (_, i) => ({
      name: `Song ${i}`,
      artist: `Artist ${i}`,
      count: 1,
    }));
    const estimate = estimateListeningTime(
      yearlyTracks.map((t) => ({
        key: trackKey(t.artist, t.name),
        name: t.name,
        artist: t.artist,
        count: t.count,
      })),
      new Map(),
      12,
    );

    const summary = aggregateWrappedFromCharts({
      window: win,
      yearlyArtists,
      yearlyTracks,
      yearlyAlbums: [],
      quarterlyArtists: [{ quarter: 2, artists: yearlyArtists }],
      overallArtists: [],
      monthlyTotals: [0, 0, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0],
      firstPlay: null,
      lastPlay: null,
      sampledScrobbles: [],
      estimate,
      durationsMs: new Map(),
    });

    expect(summary.oneTimeArtists).toBe(12);
    expect(summary.oneTimeArtistSamples).toHaveLength(6);
    expect(new Set(summary.oneTimeArtistSamples).size).toBe(6);
  });

  it('uses reported 12-month unique totals and recovers single-play tail when charts hit the 1,000-item cap', () => {
    const now = new Date(2026, 11, 18, 20, 0);
    const win = resolveWrappedWindow(now, new Date(2020, 0, 1));
    const yearlyArtists = Array.from({ length: 1000 }, (_, i) => ({
      name: `Artist ${i}`,
      count: i < 800 ? 5 : 1,
    }));
    const yearlyTracks = Array.from({ length: 1000 }, (_, i) => ({
      name: `Track ${i}`,
      artist: `Artist ${i}`,
      count: 2,
    }));
    const yearlyAlbums = Array.from({ length: 1000 }, (_, i) => ({
      name: `Album ${i}`,
      artist: `Artist ${i}`,
      count: 3,
    }));
    const estimate = estimateListeningTime(
      yearlyTracks.slice(0, 10).map((t) => ({
        key: trackKey(t.artist, t.name),
        name: t.name,
        artist: t.artist,
        count: t.count,
      })),
      new Map(),
      4200,
    );

    const summary = aggregateWrappedFromCharts({
      window: win,
      yearlyArtists,
      yearlyTracks,
      yearlyAlbums,
      reportedUniqueArtists: 1336,
      reportedUniqueTracks: 5415,
      reportedUniqueAlbums: 1850,
      quarterlyArtists: [{ quarter: 1, artists: yearlyArtists.slice(0, 5) }],
      overallArtists: [],
      monthlyTotals: [350, 350, 350, 350, 350, 350, 350, 350, 350, 350, 350, 350],
      firstPlay: null,
      lastPlay: null,
      sampledScrobbles: [],
      estimate,
      durationsMs: new Map(),
    });

    expect(summary.uniqueArtists).toBe(1336);
    expect(summary.uniqueTracks).toBe(5415);
    expect(summary.uniqueAlbums).toBe(1850);
    expect(summary.oneTimeArtists).toBe(200 + 336);
    expect(summary.oneTimePct).toBeCloseTo((536 / 1336) * 100);
  });
});
