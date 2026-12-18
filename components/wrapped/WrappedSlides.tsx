'use client';

import { type CSSProperties, type ReactNode, memo, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { CapsuleCard } from '@/components/CapsuleCard';
import { CARD_THEMES, type CardTheme, type CardThemeId } from '@/lib/cardThemes';
import { getSupportLink } from '@/lib/support';
import type { WrappedSummary, WrappedTopArtist } from '@/lib/wrapped';
import { getWrappedArtPreset, getWrappedRankAccent } from '@/lib/wrappedArt';

export type WrappedSlideSound = 'sparkle' | 'finale' | null;

export interface WrappedSlideDef {
  id: string;
  label: string;
  durationMs: number | null;
  sound: WrappedSlideSound;
  className: string;
  style: CSSProperties;
  render: () => ReactNode;
}

interface CountUpValueProps {
  value: number;
  display: string;
  className?: string;
}

const CountUpValue = memo(function CountUpValue({
  value,
  display,
  className,
}: CountUpValueProps) {
  return (
    <span className={className} data-count={value}>
      {display}
    </span>
  );
});

const COVER_WAVE_HEIGHTS = [
  24, 42, 66, 36, 82, 54, 96, 48, 72, 92, 60, 38, 86, 68, 44, 98, 56, 76, 34, 64, 88, 50, 74, 40,
];

const TOTAL_WAVE_HEIGHTS = [
  26, 48, 72, 34, 86, 58, 96, 42, 68, 90, 52, 30, 82, 64, 40, 100, 56, 78, 36, 62, 88, 46, 74, 38,
  92, 50, 70, 32, 84, 60, 94, 44, 66, 38,
];

const SLEEVE_EQ_HEIGHTS = [42, 74, 96, 54, 84, 62, 92, 46, 78, 58, 86, 40];

const HEATMAP_LEVEL_COLORS = [
  '#242429',
  'rgba(240, 104, 72, 0.25)',
  'rgba(240, 104, 72, 0.48)',
  'rgba(240, 104, 72, 0.74)',
  '#f06848',
] as const;

const QUARTERS = [1, 2, 3, 4] as const;

function getHeatmapColor(count: number, maxCount: number): string {
  if (count <= 0 || maxCount <= 0) return HEATMAP_LEVEL_COLORS[0];
  const ratio = count / maxCount;
  if (ratio < 0.25) return HEATMAP_LEVEL_COLORS[1];
  if (ratio < 0.5) return HEATMAP_LEVEL_COLORS[2];
  if (ratio < 0.75) return HEATMAP_LEVEL_COLORS[3];
  return HEATMAP_LEVEL_COLORS[4];
}

function slideVars(accent: string, accent2: string, extra?: CSSProperties): CSSProperties {
  return {
    '--slide-accent': accent,
    '--slide-accent-2': accent2,
    ...extra,
  } as CSSProperties;
}

function revealDelay(ms: number): CSSProperties {
  return { '--d': `${ms}ms` } as CSSProperties;
}

function formatDayMonth(date: Date, intlLocale: string): string {
  return new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: 'short',
  }).format(date);
}

function formatTimeHm(date: Date, intlLocale: string): string {
  return new Intl.DateTimeFormat(intlLocale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatDateSpan(start: Date, end: Date, intlLocale: string): string {
  const fmt = new Intl.DateTimeFormat(intlLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${fmt.format(start)} – ${fmt.format(end)}`;
}

function getArtistInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'SC';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function formatDurationCompact(totalMinutes: number, nf: Intl.NumberFormat): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  if (rounded < 60) {
    return `${nf.format(rounded)} min`;
  }
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${nf.format(h)}h` : `${nf.format(h)}h ${m}min`;
}

interface UseWrappedSlidesParams {
  summary: WrappedSummary;
  artistImages: Record<string, string | null>;
  trackImages: Record<string, string | null>;
  albumImages: Record<string, string | null>;
  username: string;
  locale: string;
  intlLocale: string;
  truncated: boolean;
  theme: CardTheme;
  showUsername: boolean;
  exportingAction: 'download' | 'share' | null;
  onThemeChange: (themeId: CardThemeId) => void;
  onShowUsernameChange: (show: boolean) => void;
  onDownload: () => void;
  onShare: () => void;
  onReplay: () => void;
}

export function useWrappedSlides({
  summary,
  artistImages,
  trackImages,
  albumImages,
  username,
  locale,
  intlLocale,
  truncated,
  theme,
  showUsername,
  exportingAction,
  onThemeChange,
  onShowUsernameChange,
  onDownload,
  onShare,
  onReplay,
}: UseWrappedSlidesParams): WrappedSlideDef[] {
  const t = useTranslations('Wrapped');
  const tCard = useTranslations('Card');
  const tActions = useTranslations('Home.actions');

  return useMemo(() => {
    const support = getSupportLink(locale);
    const nf = new Intl.NumberFormat(intlLocale);
    const longMonthFmt = new Intl.DateTimeFormat(intlLocale, { month: 'long' });
    const shortMonthFmt = new Intl.DateTimeFormat(intlLocale, { month: 'short' });
    const narrowMonthFmt = new Intl.DateTimeFormat(intlLocale, { month: 'narrow' });
    const shortDayFmt = new Intl.DateTimeFormat(intlLocale, { weekday: 'short' });
    const longDayFmt = new Intl.DateTimeFormat(intlLocale, { weekday: 'long' });

    const monthLong = (m: number) => longMonthFmt.format(new Date(summary.year, m, 1));
    const monthShort = (m: number) => {
      const raw = shortMonthFmt.format(new Date(summary.year, m, 1)).replace(/\.$/, '');
      return raw.length > 0 ? raw[0].toUpperCase() + raw.slice(1) : raw;
    };
    const quarterSpan = (q: 1 | 2 | 3 | 4) => {
      const startMonth = (q - 1) * 3;
      return `${monthShort(startMonth)}–${monthShort(startMonth + 2)}`;
    };
    const monthNarrow = (m: number) =>
      narrowMonthFmt.format(new Date(summary.year, m, 1)).slice(0, 1).toUpperCase();

    // 0 = Monday .. 6 = Sunday; 2024-01-01 was a Monday
    const dayShort = (d: number) =>
      shortDayFmt.format(new Date(2024, 0, 1 + d)).replace(/\.$/, '');
    const dayLong = (d: number) => longDayFmt.format(new Date(2024, 0, 1 + d));

    const rangeSpan = formatDateSpan(summary.start, summary.end, intlLocale);
    const yearLabel = String(summary.year);
    const top1Artist = summary.topArtists[0] ?? null;
    const top1Track = summary.topTracks[0] ?? null;

    const topArtistImage = top1Artist ? (artistImages[top1Artist.name] ?? null) : null;
    const topArtistPreset = getWrappedArtPreset(top1Artist?.name ?? '');

    const totalMonthsIndices = Array.from({ length: 12 }, (_, i) => i);
    const maxMonth = Math.max(1, ...summary.months);
    const topTrackRankMax = Math.max(1, ...summary.topTracks.map((tr) => tr.count));
    const topArtistRankMax = Math.max(1, ...summary.topArtists.map((a) => a.count));
    const topAlbumRankMax = Math.max(1, ...summary.topAlbums.map((al) => al.count));

    type FunKey = 'bookends' | 'onetime' | 'insomnia' | 'duo' | 'surto' | 'virada';
    const enabledFuns: FunKey[] = [];
    if (summary.firstPlay && summary.lastPlay) enabledFuns.push('bookends');
    if (summary.oneTimeArtists > 0) enabledFuns.push('onetime');
    if (summary.sampleSize > 0) enabledFuns.push('insomnia');
    if (top1Artist && summary.fling) enabledFuns.push('duo');
    if (summary.peakMonthCount > 0) enabledFuns.push('surto');
    if (summary.q1LeaderDrop) enabledFuns.push('virada');

    const funTotal = enabledFuns.length;

    const slides: WrappedSlideDef[] = [];

    // 1. Cover
    slides.push({
      id: 'cover',
      label: t('slides.cover.label'),
      durationMs: 6500,
      sound: null,
      className: 'slide cover',
      style: slideVars('#f06848', '#5b9dff'),
      render: () => (
        <>
          <div className="s-body">
            <div className="cover-top">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.cover.eyebrow', { year: summary.year })}
              </div>
              <div className="cover-year reveal" style={revealDelay(80)}>
                {Math.floor(summary.year / 100)}
                <em>{String(summary.year % 100).padStart(2, '0')}</em>
              </div>
              <h1 className="cover-title reveal" style={revealDelay(160)}>
                {t('slides.cover.title')}
              </h1>
              <p className="cover-sub reveal" style={revealDelay(220)}>
                {t('slides.cover.subtitle', { range: rangeSpan })}
              </p>
              {truncated ? (
                <div className="partial-badge reveal" style={revealDelay(260)}>
                  {t('partialBadge')}
                </div>
              ) : null}
            </div>
            <div className="cover-wave" aria-hidden="true">
              <div className="wave-bars">
                {COVER_WAVE_HEIGHTS.map((pct, i) => (
                  <i key={i} style={{ height: `${pct}%`, '--i': i } as CSSProperties} />
                ))}
              </div>
            </div>
          </div>
          <div className="slide-footer">
            <div className="cover-meta">
              <span className="cover-handle">
                @{username}
                {summary.startedAfterJan1
                  ? ` · ${t('startedAfterNote', { date: formatDayMonth(summary.start, intlLocale) })}`
                  : ''}
              </span>
            </div>
            <div className="cover-hint">{t('slides.cover.hint')}</div>
          </div>
        </>
      ),
    });

    // 2. Total
    slides.push({
      id: 'total',
      label: t('slides.total.label'),
      durationMs: 7000,
      sound: null,
      className: 'slide total',
      style: slideVars('#f06848', '#e7c27a'),
      render: () => (
        <>
          <div className="s-body">
            <div className="s-eyebrow reveal" style={revealDelay(0)}>
              {summary.isClosedYear ? t('slides.total.eyebrowClosed') : t('slides.total.eyebrowOngoing')}
            </div>
            <div className="total-number reveal" style={revealDelay(80)}>
              <CountUpValue value={summary.totalScrobbles} display={nf.format(summary.totalScrobbles)} />
            </div>
            <div className="total-label s-label reveal" style={revealDelay(140)}>
              {t('slides.total.unit', { year: summary.year })}
            </div>

            <div className="total-wave reveal" aria-hidden="true" style={revealDelay(170)}>
              <div className="wave-bars">
                {TOTAL_WAVE_HEIGHTS.map((pct, i) => (
                  <i key={i} style={{ height: `${pct}%`, '--i': i } as CSSProperties} />
                ))}
              </div>
            </div>

            <div className="stat-grid reveal" style={revealDelay(220)}>
              <div className="stat">
                <div className="v">
                  <CountUpValue value={summary.hours} display={nf.format(summary.hours)} />h
                </div>
                <div className="k">{t('slides.total.hours')}</div>
              </div>
              <div className="stat">
                <div className="v">{nf.format(summary.daysOfMusic)}d</div>
                <div className="k">{t('slides.total.fullDays')}</div>
              </div>
              <div className="stat">
                <div className="v">{nf.format(summary.avgScrobblesPerDay)}</div>
                <div className="k">{t('slides.total.perDay')}</div>
              </div>
              <div className="stat">
                <div className="v">{formatDurationCompact(summary.avgMinutesPerDay, nf)}</div>
                <div className="k">{t('slides.total.musicPerDay')}</div>
              </div>
            </div>

            <p className="s-sub reveal" style={revealDelay(280)}>
              {t('slides.total.sub', {
                uniqueArtists: nf.format(summary.uniqueArtists),
                uniqueTracks: nf.format(summary.uniqueTracks),
                year: summary.year,
              })}
            </p>
          </div>
          <div className="slide-footer">
            <span className="s-label">{rangeSpan}</span>
          </div>
        </>
      ),
    });

    // 3. Artist of the Year
    slides.push({
      id: 'artist',
      label: t('slides.artist.label'),
      durationMs: 7500,
      sound: 'sparkle',
      className: 'slide artist',
      style: slideVars('#5b9dff', '#7dd3fc'),
      render: () => {
        const artistName = top1Artist?.name ?? '—';
        const quartersCount = top1Artist?.quartersCount ?? 0;
        const marqueeText = t('slides.artist.marquee', {
          artist: artistName,
          totalArtists: nf.format(summary.uniqueArtists),
          quarters: quartersCount,
        });
        return (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.artist.eyebrow')}
              </div>
              <div className="artist-stage reveal" style={revealDelay(70)}>
                <div className="artist-poster">
                  <span className="poster-ring r3" aria-hidden="true" />
                  <span className="poster-ring r2" aria-hidden="true" />
                  <span className="poster-ring r1" aria-hidden="true" />
                  <span className="poster-orbit" aria-hidden="true">
                    <i />
                  </span>
                  <div className={`poster-core ${topArtistImage ? '' : `art--${topArtistPreset}`}`}>
                    {topArtistImage ? (
                      <img src={topArtistImage} alt={artistName} />
                    ) : (
                      <span>{getArtistInitials(artistName)}</span>
                    )}
                  </div>
                </div>
              </div>

              <h2 className="artist-name reveal" style={revealDelay(140)}>
                {artistName}
              </h2>

              <div className="artist-marquee reveal" aria-hidden="true" style={revealDelay(180)}>
                <div className="marquee-track">
                  <span>{marqueeText}</span>
                  <span>{marqueeText}</span>
                </div>
              </div>

              <div className="hero-stats reveal" style={revealDelay(220)}>
                <div>
                  <strong>
                    <CountUpValue
                      value={top1Artist?.count ?? 0}
                      display={nf.format(top1Artist?.count ?? 0)}
                    />
                  </strong>
                  <span>{t('slides.artist.plays')}</span>
                </div>
                <div>
                  <strong>{nf.format(top1Artist?.estimatedHours ?? 0)}h</strong>
                  <span>{t('slides.artist.listening')}</span>
                </div>
                <div>
                  <strong>{Math.round(top1Artist?.sharePct ?? 0)}%</strong>
                  <span>{t('slides.artist.share')}</span>
                </div>
              </div>

              <div className="artist-presence reveal" style={revealDelay(260)}>
                <div className="presence-head">
                  <span className="s-label">
                    {t('slides.artist.quartersTitle', { artist: artistName })}
                  </span>
                  <strong>
                    {t('slides.artist.quartersRatio', { quarters: quartersCount })}
                  </strong>
                </div>
                <div className="presence-ticks is-quarters" aria-hidden="true">
                  {QUARTERS.map((q, idx) => {
                    const active = top1Artist?.quartersActive[idx] ?? false;
                    return (
                      <span key={q} className={active ? undefined : 'off'}>
                        <i style={{ '--i': idx } as CSSProperties} />
                      </span>
                    );
                  })}
                </div>
                <div className="presence-months is-quarters" aria-hidden="true">
                  {QUARTERS.map((q) => (
                    <span key={q}>{quarterSpan(q)}</span>
                  ))}
                </div>
              </div>

              <p className="s-sub reveal" style={revealDelay(300)}>
                {t('slides.artist.sub', {
                  artist: artistName,
                  quarters: quartersCount,
                  year: summary.year,
                })}
              </p>
            </div>
            <div className="slide-footer">
              <span className="badge-top">
                {t('slides.artist.badge', { totalArtists: nf.format(summary.uniqueArtists) })}
              </span>
            </div>
          </>
        );
      },
    });

    // 4. Top 5 Artists
    slides.push({
      id: 'top-artists',
      label: t('slides.topArtists.label'),
      durationMs: 7500,
      sound: null,
      className: 'slide artists-rank',
      style: slideVars('#f06848', '#5b9dff'),
      render: () => (
        <>
          <div className="s-body">
            <div className="s-eyebrow reveal" style={revealDelay(0)}>
              {t('slides.topArtists.eyebrow')}
            </div>
            <h2 className="s-title reveal" style={revealDelay(70)}>
              {t('slides.topArtists.title')}
            </h2>
            <div className="artist-rank reveal" style={revealDelay(140)}>
              {summary.topArtists.slice(0, 5).map((artist: WrappedTopArtist, idx: number) => {
                const imgUrl = artistImages[artist.name] ?? null;
                const preset = getWrappedArtPreset(artist.name);
                const accent = getWrappedRankAccent(idx);
                const pct = Math.max(8, Math.round((artist.count / topArtistRankMax) * 100));
                return (
                  <div
                    key={artist.key}
                    className={`artist-row${idx === 0 ? ' is-first' : ''}`}
                    style={{ '--row-accent': accent } as CSSProperties}
                  >
                    <span className="rank-num">{idx + 1}</span>
                    <div className={`art-tile ${imgUrl ? '' : `art--${preset}`}`}>
                      {imgUrl ? <img src={imgUrl} alt={artist.name} /> : null}
                    </div>
                    <div className="artist-row-main">
                      <div className="row-top">
                        <strong>{artist.name}</strong>
                        <span className="plays">
                          {t('slides.topArtists.playsLabel', { count: nf.format(artist.count) })}
                        </span>
                      </div>
                      <div className="row-meta">
                        {t('slides.topArtists.rowMeta', {
                          share: Math.round(artist.sharePct),
                          quarters: artist.quartersCount,
                        })}
                      </div>
                      <div className="bar">
                        <i style={{ width: `${pct}%`, '--i': idx } as CSSProperties} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="slide-footer">
            <p className="s-sub" style={{ margin: 0 }}>
              {t('slides.topArtists.footer', {
                plays: nf.format(summary.top5ArtistsPlays),
                share: Math.round(summary.top5ArtistsSharePct),
              })}
            </p>
          </div>
        </>
      ),
    });

    // 5. Track of the Year
    slides.push({
      id: 'track',
      label: t('slides.track.label'),
      durationMs: 7500,
      sound: 'sparkle',
      className: 'slide track',
      style: slideVars('#c084fc', '#5b9dff'),
      render: () => {
        const topTrackImage = top1Track ? (trackImages[top1Track.key] ?? null) : null;
        return (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.track.eyebrow')}
              </div>
              <div className="track-stage reveal" style={revealDelay(70)}>
                <div className="track-vinyl" aria-hidden="true" />
                <div
                  className={`track-sleeve${topTrackImage ? ' has-cover' : ''}`}
                  aria-hidden="true"
                >
                  {topTrackImage ? (
                    <img
                      src={topTrackImage}
                      alt={top1Track?.name ?? ''}
                      className="sleeve-cover"
                    />
                  ) : (
                    <svg className="sleeve-waves" viewBox="0 0 200 200" preserveAspectRatio="none">
                      <path
                        d="M -10 56 C 45 20, 140 94, 210 42"
                        fill="none"
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="1.5"
                      />
                      <path
                        d="M -10 92 C 55 130, 130 50, 210 96"
                        fill="none"
                        stroke="rgba(255,255,255,0.2)"
                        strokeWidth="1.5"
                      />
                      <path
                        d="M -10 128 C 60 88, 138 156, 210 120"
                        fill="none"
                        stroke="rgba(255,255,255,0.16)"
                        strokeWidth="1.5"
                      />
                    </svg>
                  )}
                  <span className="sleeve-label">{t('slides.track.sideA', { year: summary.year })}</span>
                  <div className="sleeve-eq">
                    {SLEEVE_EQ_HEIGHTS.map((h, i) => (
                      <i key={i} style={{ height: `${h}%` }} />
                    ))}
                  </div>
                </div>
              </div>

              <div className="s-label reveal" style={revealDelay(120)}>
                {t('slides.track.mostPlayed')}
              </div>
              <h2 className="track-name reveal" style={revealDelay(150)}>
                {top1Track?.name ?? '—'}
              </h2>
              <p className="track-by reveal" style={revealDelay(180)}>
                <strong>{top1Track?.artist ?? '—'}</strong>
                <span className="dot" aria-hidden="true" />
                <span>{summary.year}</span>
              </p>

              <div className="hero-stats reveal" style={revealDelay(220)}>
                <div>
                  <strong>
                    <CountUpValue
                      value={top1Track?.count ?? 0}
                      display={nf.format(top1Track?.count ?? 0)}
                    />
                  </strong>
                  <span>{t('slides.track.plays')}</span>
                </div>
                <div>
                  <strong>{formatDurationCompact(summary.topTrackMinutes, nf)}</strong>
                  <span>{t('slides.track.withTrack')}</span>
                </div>
                <div>
                  <strong>{Math.round(summary.topTrackOfArtistSharePct)}%</strong>
                  <span>
                    {t('slides.track.ofArtist', { artist: top1Track?.artist ?? '—' })}
                  </span>
                </div>
              </div>

              <div className="routine reveal" style={revealDelay(270)}>
                <div className="routine-count">
                  ~{summary.playEveryDays.toFixed(1).replace('.', ',')}
                </div>
                <div className="routine-copy">
                  {t('slides.track.routineCopy')}{' '}
                  <strong>{t('slides.track.routineBold')}</strong>
                </div>
              </div>
            </div>
            <div className="slide-footer">
              <span className="badge-top">
                {t('slides.track.badge', { totalTracks: nf.format(summary.uniqueTracks) })}
              </span>
            </div>
          </>
        );
      },
    });

    // 6. Top 5 Tracks
    slides.push({
      id: 'top-tracks',
      label: t('slides.topTracks.label'),
      durationMs: 7500,
      sound: null,
      className: 'slide tracks-rank',
      style: slideVars('#c084fc', '#f06848'),
      render: () => (
        <>
          <div className="s-body">
            <div className="s-eyebrow reveal" style={revealDelay(0)}>
              {t('slides.topTracks.eyebrow')}
            </div>
            <h2 className="s-title reveal" style={revealDelay(70)}>
              {t('slides.topTracks.title')}
            </h2>
            <div className="track-rank reveal" style={revealDelay(140)}>
              {summary.topTracks.slice(0, 5).map((track, idx) => {
                const imgUrl = trackImages[track.key] ?? null;
                const preset = getWrappedArtPreset(track.artist);
                const accent = getWrappedRankAccent(idx);
                const pct = Math.max(8, Math.round((track.count / topTrackRankMax) * 100));
                return (
                  <div
                    key={`${track.artist}::${track.name}`}
                    className={`track-row${idx === 0 ? ' is-first' : ''}`}
                    style={{ '--row-accent': accent } as CSSProperties}
                  >
                    <span className="rank-num">{idx + 1}</span>
                    <div className={`art-tile ${imgUrl ? '' : `art--${preset}`}`}>
                      {imgUrl ? <img src={imgUrl} alt={track.name} /> : null}
                    </div>
                    <div className="track-row-main">
                      <div className="row-top">
                        <strong>{track.name}</strong>
                        <span className="plays">
                          {t('slides.topTracks.playsLabel', { count: nf.format(track.count) })}
                        </span>
                      </div>
                      <div className="track-meta">{track.artist}</div>
                      <div className="bar">
                        <i style={{ width: `${pct}%`, '--i': idx } as CSSProperties} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="slide-footer">
            <p className="s-sub" style={{ margin: 0 }}>
              {t('slides.topTracks.footer', {
                totalTracks: nf.format(summary.uniqueTracks),
                year: summary.year,
              })}
            </p>
          </div>
        </>
      ),
    });

    // 7. Top 5 Albums (new)
    if (summary.topAlbums.length > 0) {
      const styleKey =
        summary.albumListeningStyle === 'album'
          ? 'slides.topAlbums.styleAlbum'
          : summary.albumListeningStyle === 'single'
            ? 'slides.topAlbums.styleSingle'
            : 'slides.topAlbums.styleBalanced';

      slides.push({
        id: 'top-albums',
        label: t('slides.topAlbums.label'),
        durationMs: 7500,
        sound: null,
        className: 'slide albums-rank',
        style: slideVars('#e7c27a', '#f06848'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.topAlbums.eyebrow')}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.topAlbums.title')}
              </h2>
              <div className="style-chip reveal" style={revealDelay(110)}>
                {t(styleKey)}
              </div>
              <div className="track-rank reveal" style={revealDelay(150)}>
                {summary.topAlbums.slice(0, 5).map((album, idx) => {
                  const imgUrl = albumImages[album.key] ?? null;
                  const preset = getWrappedArtPreset(album.artist);
                  const accent = getWrappedRankAccent(idx);
                  const pct = Math.max(8, Math.round((album.count / topAlbumRankMax) * 100));
                  return (
                    <div
                      key={album.key}
                      className={`track-row${idx === 0 ? ' is-first' : ''}`}
                      style={{ '--row-accent': accent } as CSSProperties}
                    >
                      <span className="rank-num">{idx + 1}</span>
                      <div className={`art-tile ${imgUrl ? '' : `art--${preset}`}`}>
                        {imgUrl ? <img src={imgUrl} alt={album.name} /> : null}
                      </div>
                      <div className="track-row-main">
                        <div className="row-top">
                          <strong>{album.name}</strong>
                          <span className="plays">
                            {t('slides.topAlbums.playsLabel', { count: nf.format(album.count) })}
                          </span>
                        </div>
                        <div className="track-meta">{album.artist}</div>
                        <div className="bar">
                          <i style={{ width: `${pct}%`, '--i': idx } as CSSProperties} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="slide-footer">
              <p className="s-sub" style={{ margin: 0 }}>
                {t('slides.topAlbums.footer', {
                  totalAlbums: nf.format(summary.uniqueAlbums),
                  year: summary.year,
                })}
              </p>
            </div>
          </>
        ),
      });
    }

    // 8. 4 Seasons (Q1 -> Q4 leaders, new)
    if (summary.seasons.length >= 2) {
      slides.push({
        id: 'seasons',
        label: t('slides.seasons.label'),
        durationMs: 7500,
        sound: null,
        className: 'slide seasons',
        style: slideVars('#5b9dff', '#c084fc'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.seasons.eyebrow')}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.seasons.title', { year: summary.year })}
              </h2>

              <div className="seasons-grid reveal" style={revealDelay(140)}>
                {summary.seasons.map((season) => {
                  const imgUrl = artistImages[season.artist] ?? null;
                  const preset = getWrappedArtPreset(season.artist);
                  return (
                    <div key={season.quarter} className="season-card">
                      <div className={`season-bg ${imgUrl ? '' : `art--${preset}`}`}>
                        {imgUrl ? (
                          <img src={imgUrl} alt={season.artist} />
                        ) : (
                          <span>{getArtistInitials(season.artist)}</span>
                        )}
                      </div>
                      <div className="season-scrim" aria-hidden="true" />
                      <div className="season-content">
                        <span className="season-pill">{quarterSpan(season.quarter)}</span>
                        <div className="season-meta">
                          <div className="season-name">{season.artist}</div>
                          <div className="season-plays">
                            {t('slides.seasons.playsLabel', { count: nf.format(season.plays) })}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="s-sub reveal" style={revealDelay(240)}>
                {t('slides.seasons.sub')}
              </p>
            </div>
            <div className="slide-footer">
              <span className="s-label">{t('slides.seasons.footer', { year: summary.year })}</span>
            </div>
          </>
        ),
      });
    }

    // 9. Months
    const peakMonthLong = monthLong(summary.peakMonthIndex);
    slides.push({
      id: 'months',
      label: t('slides.months.label'),
      durationMs: 7500,
      sound: null,
      className: 'slide months',
      style: slideVars('#e7c27a', '#f06848'),
      render: () => (
        <>
          <div className="s-body">
            <div className="s-eyebrow reveal" style={revealDelay(0)}>
              {t('slides.months.eyebrow')}
            </div>
            <div className="peak-callout reveal" style={revealDelay(80)}>
              <div>
                <span className="s-label">{t('slides.months.peakLabel')}</span>
                <div className="peak-month">{peakMonthLong}</div>
              </div>
              <div className="peak-number">
                <strong>
                  <CountUpValue
                    value={summary.peakMonthCount}
                    display={nf.format(summary.peakMonthCount)}
                  />
                </strong>
                <span>{t('slides.months.scrobbles')}</span>
              </div>
            </div>

            <div
              className="month-chart reveal"
              role="img"
              aria-label={t('slides.months.chartAria', {
                year: summary.year,
                month: peakMonthLong,
                count: nf.format(summary.peakMonthCount),
              })}
              style={revealDelay(150)}
            >
              {summary.months.map((count, m) => {
                const isPeak = m === summary.peakMonthIndex;
                const heightPct = maxMonth > 0 ? Math.max(4, Math.round((count / maxMonth) * 100)) : 4;
                return (
                  <div key={m} className={`month${isPeak ? ' peak' : ''}`}>
                    <div className="mplot">
                      {isPeak ? (
                        <em className="mval" style={{ '--h': `${heightPct}%` } as CSSProperties}>
                          {nf.format(count)}
                        </em>
                      ) : null}
                      <i
                        className="mbar"
                        style={{ height: `${heightPct}%`, '--i': m } as CSSProperties}
                      />
                    </div>
                    <span>{monthNarrow(m)}</span>
                  </div>
                );
              })}
            </div>

            <p className="chart-note reveal" style={revealDelay(210)}>
              {t('slides.months.note')}
            </p>

            <div className="stat-grid reveal" style={revealDelay(250)}>
              <div className="stat">
                <div className="v">+{nf.format(Math.round(summary.peakAboveAvgPct))}%</div>
                <div className="k">{t('slides.months.aboveAvg')}</div>
              </div>
              <div className="stat">
                <div className="v">{Math.round(summary.peakMonthSharePct)}%</div>
                <div className="k">{t('slides.months.monthShare', { month: peakMonthLong })}</div>
              </div>
            </div>
          </div>
          <div className="slide-footer">
            <p className="s-sub" style={{ margin: 0 }}>
              {t('slides.months.footer', {
                month: peakMonthLong,
                count: nf.format(summary.peakMonthCount),
              })}
            </p>
          </div>
        </>
      ),
    });

    // 11. Listening Heatmap (sampled)
    const peakDayName = dayLong(summary.peakCell.day);
    const peakDayAbbrev = dayShort(summary.peakCell.day);
    const favDayName = dayLong(summary.peakDay);
    const nightShare =
      Math.round(summary.shifts.find((s) => s.id === 'night')?.sharePct ?? 0);

    if (summary.sampleSize > 0) {
      slides.push({
        id: 'heatmap',
        label: t('slides.heatmap.label'),
        durationMs: 8000,
        sound: null,
        className: 'slide heat',
        style: slideVars('#f06848', '#5b9dff'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.heatmap.eyebrow')}
              </div>
              <div className="golden-hour reveal" style={revealDelay(70)}>
                <div>
                  <div className="s-label">{t('slides.heatmap.goldenHour')}</div>
                  <div className="golden-time">
                    {peakDayAbbrev} <em>{t('slides.heatmap.hourSuffix', { hour: summary.peakCell.hour })}</em>
                  </div>
                </div>
                <div className="golden-copy">
                  <strong>{Math.round(summary.peakHourSharePct)}%</strong>
                  <span>{t('slides.heatmap.goldenCopy')}</span>
                </div>
              </div>

              <div
                className="heatmap-card reveal"
                role="img"
                aria-label={t('slides.heatmap.gridAria', {
                  day: peakDayName,
                  hour: summary.peakCell.hour,
                })}
                style={revealDelay(130)}
              >
                <div className="heatmap-body">
                  <div className="heatmap-days" aria-hidden="true">
                    {Array.from({ length: 7 }, (_, d) => (
                      <span key={d}>{dayShort(d)}</span>
                    ))}
                  </div>
                  <div className="heatmap-main">
                    <div className="heatmap-grid" aria-hidden="true">
                      {summary.heatmapCells.map((cell) => {
                        const isPeak =
                          cell.day === summary.peakCell.day && cell.hour === summary.peakCell.hour;
                        return (
                          <span
                            key={`${cell.day}-${cell.hour}`}
                            className={`hc${isPeak ? ' is-peak' : ''}`}
                            style={
                              {
                                '--c': getHeatmapColor(cell.count, summary.maxCellCount),
                                '--delay': `${cell.day * 18 + cell.hour * 9}ms`,
                              } as CSSProperties
                            }
                          />
                        );
                      })}
                    </div>
                    <div className="heatmap-hours" aria-hidden="true">
                      <span style={{ gridColumn: '1 / span 3' }}>0h</span>
                      <span style={{ gridColumn: '7 / span 3' }}>6h</span>
                      <span style={{ gridColumn: '13 / span 3' }}>12h</span>
                      <span style={{ gridColumn: '19 / span 3' }}>18h</span>
                      <span style={{ gridColumn: '22 / span 3', textAlign: 'right' }}>23h</span>
                    </div>
                  </div>
                </div>
                <div className="heatmap-legend" aria-hidden="true">
                  <span>{t('slides.heatmap.less')}</span>
                  {HEATMAP_LEVEL_COLORS.map((bg, i) => (
                    <i key={i} style={{ background: bg }} />
                  ))}
                  <span>{t('slides.heatmap.more')}</span>
                </div>
              </div>

              <div className="hour-grid reveal" style={revealDelay(190)}>
                <div className="hour-card">
                  <h4>{t('slides.heatmap.byShift')}</h4>
                  <div className="shift-rows">
                    {summary.shifts.map((shift, i) => (
                      <div key={shift.id} className="shift-row">
                        <span>{t(`slides.heatmap.shifts.${shift.id}`)}</span>
                        <div className="bar">
                          <i
                            style={
                              {
                                width: `${Math.max(4, Math.round(shift.sharePct))}%`,
                                '--row-accent': shift.color,
                                '--i': i,
                              } as CSSProperties
                            }
                          />
                        </div>
                        <b>{Math.round(shift.sharePct)}%</b>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="hour-card">
                  <h4>{t('slides.heatmap.peakHours')}</h4>
                  <div className="peak-rows">
                    {summary.topHours.map((entry, i) => {
                      const maxHr = Math.max(1, summary.topHours[0]?.count ?? 1);
                      const pct = Math.max(8, Math.round((entry.count / maxHr) * 100));
                      return (
                        <div key={entry.hour} className="peak-row">
                          <span>{t('slides.heatmap.hourSuffix', { hour: entry.hour })}</span>
                          <div className="bar">
                            <i
                              style={
                                {
                                  width: `${pct}%`,
                                  '--row-accent': i === 0 ? '#f06848' : '#5b9dff',
                                  '--i': i,
                                } as CSSProperties
                              }
                            />
                          </div>
                          <b>{Math.round(entry.sharePct)}%</b>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="insight-row reveal" style={revealDelay(240)}>
                <div className="insight">
                  <strong>{Math.round(summary.lateNightSharePct)}%</strong>
                  <span>{t('slides.heatmap.lateNight')}</span>
                </div>
                <div className="insight">
                  <strong>{favDayName}</strong>
                  <span>
                    {t('slides.heatmap.favoriteDay', { share: Math.round(summary.peakDaySharePct) })}
                  </span>
                </div>
              </div>

              <p className="s-sub reveal" style={revealDelay(280)}>
                {t('slides.heatmap.summary', {
                  day: favDayName,
                  hour: summary.peakCell.hour,
                  nightShare,
                })}
              </p>
            </div>
            <div className="slide-footer">
              <span className="s-label">
                {t('slides.heatmap.footer', { sample: nf.format(summary.sampleSize) })}
              </span>
            </div>
          </>
        ),
      });
    }

    // 12. Musical Monogamy (replaces streak/silent days bento)
    slides.push({
      id: 'curiosities',
      label: t('slides.curiosities.label'),
      durationMs: 7500,
      sound: null,
      className: 'slide curiosities',
      style: slideVars('#7ed08a', '#f06848'),
      render: () => (
        <>
          <div className="s-body">
            <div className="s-eyebrow reveal" style={revealDelay(0)}>
              {t('slides.curiosities.eyebrow')}
            </div>
            <h2 className="s-title reveal" style={revealDelay(70)}>
              {summary.year} {t('slides.curiosities.title')}{' '}
              <span className="s-accent">{t('slides.curiosities.accent')}</span>
            </h2>

            <div className="curio-grid reveal" style={revealDelay(140)}>
              <div className="curio is-wide is-hot">
                <div className="curio-k">{t('slides.curiosities.halfYearK')}</div>
                <strong>
                  <CountUpValue
                    value={summary.artistsForHalfYear}
                    display={nf.format(summary.artistsForHalfYear)}
                  />
                  <small> {t('slides.curiosities.halfYearUnit')}</small>
                </strong>
                <div className="curio-note">{t('slides.curiosities.halfYearNote')}</div>
              </div>

              <div className="curio">
                <div className="curio-k">{t('slides.curiosities.artistsK')}</div>
                <strong>
                  <CountUpValue
                    value={summary.uniqueArtists}
                    display={nf.format(summary.uniqueArtists)}
                  />
                </strong>
                <div className="curio-note">{t('slides.curiosities.artistsNote')}</div>
              </div>

              <div className="curio">
                <div className="curio-k">{t('slides.curiosities.tracksK')}</div>
                <strong>
                  <CountUpValue
                    value={summary.uniqueTracks}
                    display={nf.format(summary.uniqueTracks)}
                  />
                </strong>
                <div className="curio-note">{t('slides.curiosities.tracksNote')}</div>
              </div>

              <div className="curio">
                <div className="curio-k">{t('slides.curiosities.albumsK')}</div>
                <strong>
                  <CountUpValue
                    value={summary.uniqueAlbums}
                    display={nf.format(summary.uniqueAlbums)}
                  />
                </strong>
                <div className="curio-note">
                  {t('slides.curiosities.albumsNote', { year: summary.year })}
                </div>
              </div>

              <div className="curio">
                <div className="curio-k">{t('slides.curiosities.top5K')}</div>
                <strong>{Math.round(summary.top5ArtistsSharePct)}%</strong>
                <div className="curio-note">{t('slides.curiosities.top5Note')}</div>
              </div>
            </div>

            <p className="s-sub reveal" style={revealDelay(240)}>
              {t('slides.curiosities.sub')}
            </p>
          </div>
          <div className="slide-footer">
            <p className="s-sub" style={{ margin: 0 }}>
              <strong>{t('slides.curiosities.footerBold')}</strong>{' '}
              {t('slides.curiosities.footerText')}
            </p>
          </div>
        </>
      ),
    });

    // 13. Discoveries of the Year (new)
    if (summary.discoveries.length > 0) {
      slides.push({
        id: 'discoveries',
        label: t('slides.discoveries.label'),
        durationMs: 7000,
        sound: null,
        className: 'slide discoveries',
        style: slideVars('#7ed08a', '#e7c27a'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.discoveries.eyebrow')}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.discoveries.title', { year: summary.year })}
              </h2>

              <div className="discovery-list reveal" style={revealDelay(140)}>
                {summary.discoveries.map((disc) => {
                  const imgUrl = artistImages[disc.artist] ?? null;
                  const preset = getWrappedArtPreset(disc.artist);
                  return (
                    <div key={disc.artist} className="discovery-row">
                      <div className={`art-tile ${imgUrl ? '' : `art--${preset}`}`}>
                        {imgUrl ? <img src={imgUrl} alt={disc.artist} /> : null}
                      </div>
                      <div className="discovery-copy">
                        <strong>{disc.artist}</strong>
                        <span>
                          {t('slides.discoveries.playsLabel', { count: nf.format(disc.plays) })}
                        </span>
                      </div>
                      <span className="discovery-rank">
                        {t('slides.discoveries.rankBadge', { rank: disc.rank })}
                      </span>
                    </div>
                  );
                })}
              </div>

              <p className="s-sub reveal" style={revealDelay(240)}>
                {t('slides.discoveries.sub')}
              </p>
            </div>
            <div className="slide-footer">
              <span className="s-label">{t('slides.discoveries.footer')}</span>
            </div>
          </>
        ),
      });
    }

    // 14..19. Fun Fact slides (one per screen)
    const funCounter = (key: FunKey) => ({
      index: enabledFuns.indexOf(key) + 1,
      total: funTotal,
    });

    if (enabledFuns.includes('bookends') && summary.firstPlay && summary.lastPlay) {
      const firstPlay = summary.firstPlay;
      const lastPlay = summary.lastPlay;
      const firstDateStr = formatDayMonth(firstPlay.date, intlLocale);
      const lastDateStr = formatDayMonth(lastPlay.date, intlLocale);
      slides.push({
        id: 'fun-bookends',
        label: t('slides.fun.bookends.label'),
        durationMs: 6500,
        sound: null,
        className: 'slide funfact',
        style: slideVars('#f06848', '#e7c27a'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.fun.eyebrow', funCounter('bookends'))}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.fun.bookends.title')}
              </h2>
              <div className="fact-stage">
                <div className="bookends reveal" style={revealDelay(140)}>
                  <div className="bookend">
                    <div className="bookend-top">
                      <div className="bookend-tag">
                        <b>{firstDateStr}</b>
                        <br />
                        {t('slides.fun.bookends.firstTag')}
                      </div>
                      <div className="bookend-time">{formatTimeHm(firstPlay.date, intlLocale)}</div>
                    </div>
                    <div className="bookend-track">{firstPlay.track}</div>
                    <div className="bookend-artist">{firstPlay.artist}</div>
                  </div>

                  <div className="bookend-bridge">
                    <span>
                      <b>
                        {t('slides.fun.bookends.bridge', {
                          days: nf.format(summary.daysElapsed),
                          plays: nf.format(summary.totalScrobbles),
                        })}
                      </b>
                    </span>
                  </div>

                  <div className="bookend is-last">
                    <div className="bookend-top">
                      <div className="bookend-tag">
                        <b>{lastDateStr}</b>
                        <br />
                        {summary.isClosedYear
                          ? t('slides.fun.bookends.lastClosed')
                          : t('slides.fun.bookends.lastRecent')}
                      </div>
                      <div className="bookend-time">{formatTimeHm(lastPlay.date, intlLocale)}</div>
                    </div>
                    <div className="bookend-track">{lastPlay.track}</div>
                    <div className="bookend-artist">{lastPlay.artist}</div>
                  </div>
                </div>

                <p className="s-sub reveal" style={revealDelay(220)}>
                  {summary.isClosedYear
                    ? t('slides.fun.bookends.subClosed')
                    : t('slides.fun.bookends.subOngoing', {
                        firstDate: firstDateStr,
                        lastDate: lastDateStr,
                      })}
                </p>
              </div>
            </div>
            <div className="slide-footer">
              <span className="s-label">{t('slides.fun.bookends.footer', { range: rangeSpan })}</span>
            </div>
          </>
        ),
      });
    }

    if (enabledFuns.includes('onetime')) {
      const samples = summary.oneTimeArtistSamples.slice(0, 6);
      const remaining = Math.max(0, summary.oneTimeArtists - samples.length);
      slides.push({
        id: 'fun-onetime',
        label: t('slides.fun.onetime.label'),
        durationMs: 6000,
        sound: null,
        className: 'slide funfact',
        style: slideVars('#7ed08a', '#5b9dff'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.fun.eyebrow', funCounter('onetime'))}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.fun.onetime.title')}
              </h2>
              <div className="fact-stage">
                <div className="onetime-hero reveal" style={revealDelay(140)}>
                  <div className="onetime-number">
                    <CountUpValue
                      value={summary.oneTimeArtists}
                      display={nf.format(summary.oneTimeArtists)}
                    />
                  </div>
                  <div className="onetime-label">{t('slides.fun.onetime.unit')}</div>
                </div>

                {samples.length > 0 ? (
                  <div className="onetime-names reveal" style={revealDelay(200)}>
                    {samples.map((artistName) => (
                      <span key={artistName} className="onetime-chip">
                        {artistName}
                      </span>
                    ))}
                    {remaining > 0 ? (
                      <span className="onetime-chip is-more">+{nf.format(remaining)}</span>
                    ) : null}
                  </div>
                ) : null}

                <div className="onetime-row-label reveal" style={revealDelay(230)}>
                  <span>{t('slides.fun.onetime.left')}</span>
                  <span>{t('slides.fun.onetime.right')}</span>
                </div>

                <p className="s-sub reveal" style={revealDelay(260)}>
                  {t('slides.fun.onetime.sub', {
                    totalArtists: nf.format(summary.uniqueArtists),
                    pct: Math.round(summary.oneTimePct),
                  })}
                </p>
              </div>
            </div>
            <div className="slide-footer">
              <span className="s-label">{t('slides.fun.onetime.footer', { range: rangeSpan })}</span>
            </div>
          </>
        ),
      });
    }

    if (enabledFuns.includes('insomnia')) {
      const maxHourTotal = Math.max(1, ...summary.hourTotals);
      slides.push({
        id: 'fun-insomnia',
        label: t('slides.fun.insomnia.label'),
        durationMs: 6500,
        sound: null,
        className: 'slide funfact',
        style: slideVars('#5b9dff', '#c084fc'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.fun.eyebrow', funCounter('insomnia'))}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.fun.insomnia.title')}
              </h2>
              <div className="fact-stage">
                <div className="night-hero reveal" style={revealDelay(140)}>
                  <div className="night-number">
                    <strong>
                      <CountUpValue
                        value={Math.round(summary.madrugadaSharePct)}
                        display={String(Math.round(summary.madrugadaSharePct))}
                      />
                    </strong>
                    <small>%</small>
                  </div>
                  <div className="night-copy">
                    <div className="night-window">{t('slides.fun.insomnia.window')}</div>
                    <div className="night-peak">
                      {t('slides.fun.insomnia.peak', { hour: summary.madrugadaPeakHour })}
                    </div>
                  </div>
                </div>

                <div className="night-chart reveal" style={revealDelay(200)}>
                  <div className="night-chart-head">
                    <span className="fact-kicker">{t('slides.fun.insomnia.rhythm')}</span>
                    <span className="fact-kicker">{t('slides.fun.insomnia.highlight')}</span>
                  </div>
                  <div className="night-bars" aria-hidden="true">
                    {summary.hourTotals.map((val, hr) => {
                      const heightPct = Math.max(6, Math.round((val / maxHourTotal) * 100));
                      const isNight = hr >= 0 && hr <= 5;
                      const isPeak = hr === summary.madrugadaPeakHour && val > 0;
                      const cls = isPeak ? 'is-peak' : isNight ? 'is-night' : undefined;
                      return (
                        <i
                          key={hr}
                          className={cls}
                          style={{ height: `${heightPct}%`, '--i': hr } as CSSProperties}
                        />
                      );
                    })}
                  </div>
                  <div className="night-axis" aria-hidden="true">
                    <span>0h</span>
                    <span>6h</span>
                    <span>12h</span>
                    <span>18h</span>
                    <span>23h</span>
                  </div>
                </div>

                <p className="s-sub reveal" style={revealDelay(250)}>
                  {t('slides.fun.insomnia.sub')}
                </p>
              </div>
            </div>
            <div className="slide-footer">
              <span className="s-label">
                {t('slides.fun.insomnia.footer', { sample: nf.format(summary.sampleSize) })}
              </span>
            </div>
          </>
        ),
      });
    }

    if (enabledFuns.includes('duo') && top1Artist && summary.fling) {
      const fling = summary.fling;
      slides.push({
        id: 'fun-duo',
        label: t('slides.fun.duo.label'),
        durationMs: 7000,
        sound: null,
        className: 'slide funfact',
        style: slideVars('#7ed08a', '#f06848'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.fun.eyebrow', funCounter('duo'))}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.fun.duo.title')}
              </h2>
              <div className="fact-stage">
                <div className="duo-stack">
                  <div className="duo-card reveal" style={revealDelay(140)}>
                    <div className="duo-head">
                      <span className="fact-kicker">{t('slides.fun.duo.serious')}</span>
                      <span className="fact-kicker">{t('slides.fun.duo.loyalty')}</span>
                    </div>
                    <div className="duo-main">
                      <div className="duo-name">{top1Artist.name}</div>
                      <div className="duo-value">
                        <strong>
                          <CountUpValue
                            value={top1Artist.quartersCount}
                            display={String(top1Artist.quartersCount)}
                          />
                        </strong>
                        <small>{t('slides.fun.duo.quartersSlash')}</small>
                      </div>
                    </div>
                    <div className="duo-months is-quarters" aria-hidden="true">
                      {QUARTERS.map((q, idx) => (
                        <span key={q}>{top1Artist.quartersActive[idx] ? <i /> : null}</span>
                      ))}
                    </div>
                    <div className="duo-months-labels is-quarters" aria-hidden="true">
                      {QUARTERS.map((q) => (
                        <span key={q}>{quarterSpan(q)}</span>
                      ))}
                    </div>
                  </div>

                  <div className="duo-card is-fling reveal" style={revealDelay(210)}>
                    <div className="duo-head">
                      <span className="fact-kicker">{t('slides.fun.duo.fling')}</span>
                      <span className="fact-kicker">
                        {t('slides.fun.duo.onlyIn', { quarter: quarterSpan(fling.quarter) })}
                      </span>
                    </div>
                    <div className="duo-main">
                      <div className="duo-name">{fling.artist}</div>
                      <div className="duo-value">
                        <strong>
                          <CountUpValue value={fling.plays} display={nf.format(fling.plays)} />
                        </strong>
                        <small>{t('slides.fun.duo.plays')}</small>
                      </div>
                    </div>
                    <div className="duo-months is-quarters" aria-hidden="true">
                      {QUARTERS.map((q) => (
                        <span key={q}>{q === fling.quarter ? <i /> : null}</span>
                      ))}
                    </div>
                    <div className="duo-months-labels is-quarters" aria-hidden="true">
                      {QUARTERS.map((q) => (
                        <span key={q}>{quarterSpan(q)}</span>
                      ))}
                    </div>
                  </div>
                </div>

                <p className="s-sub reveal" style={revealDelay(270)}>
                  {t('slides.fun.duo.sub')}
                </p>
              </div>
            </div>
            <div className="slide-footer">
              <span className="s-label">{t('slides.fun.duo.footer', { range: rangeSpan })}</span>
            </div>
          </>
        ),
      });
    }

    if (enabledFuns.includes('surto')) {
      slides.push({
        id: 'fun-surto',
        label: t('slides.fun.surto.label'),
        durationMs: 6500,
        sound: null,
        className: 'slide funfact',
        style: slideVars('#f06848', '#e7c27a'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.fun.eyebrow', funCounter('surto'))}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.fun.surto.title', { month: peakMonthLong })}
              </h2>
              <div className="fact-stage">
                <div className="surto-hero reveal" style={revealDelay(140)}>
                  <div className="fact-kicker">{t('slides.fun.surto.aboveAvg')}</div>
                  <div className="surto-number">
                    <span>+</span>
                    <strong>
                      <CountUpValue
                        value={Math.round(summary.peakAboveAvgPct)}
                        display={nf.format(Math.round(summary.peakAboveAvgPct))}
                      />
                    </strong>
                    <small>%</small>
                  </div>
                  <div className="surto-bars" aria-hidden="true">
                    {summary.months.map((count, m) => {
                      const pct = maxMonth > 0 ? Math.max(8, Math.round((count / maxMonth) * 100)) : 8;
                      return (
                        <i
                          key={m}
                          className={m === summary.peakMonthIndex ? 'is-peak' : undefined}
                          style={{ height: `${pct}%`, '--i': m } as CSSProperties}
                        />
                      );
                    })}
                  </div>
                  <div className="surto-months" aria-hidden="true">
                    {totalMonthsIndices.map((m) => (
                      <span
                        key={m}
                        className={m === summary.peakMonthIndex ? 'is-peak' : undefined}
                      >
                        {monthNarrow(m)}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="surto-day reveal" style={revealDelay(210)}>
                  <div className="surto-day-copy">
                    <span className="fact-kicker">
                      {t('slides.fun.surto.peakTitle', { month: peakMonthLong })}
                    </span>
                    <strong>{peakMonthLong}</strong>
                    <span>
                      {t('slides.fun.surto.peakSubtitle', {
                        share: Math.round(summary.peakMonthSharePct),
                      })}
                    </span>
                  </div>
                  <div className="surto-day-count">
                    <strong>
                      <CountUpValue
                        value={summary.peakMonthCount}
                        display={nf.format(summary.peakMonthCount)}
                      />
                    </strong>
                    <small>{t('slides.fun.surto.scrobbles')}</small>
                  </div>
                </div>

                <p className="s-sub reveal" style={revealDelay(260)}>
                  {t('slides.fun.surto.sub', { month: peakMonthLong })}
                </p>
              </div>
            </div>
            <div className="slide-footer">
              <span className="s-label">{t('slides.fun.surto.footer')}</span>
            </div>
          </>
        ),
      });
    }

    if (enabledFuns.includes('virada') && summary.q1LeaderDrop) {
      const drop = summary.q1LeaderDrop;
      const dropImg = artistImages[drop.artist] ?? null;
      const dropPreset = getWrappedArtPreset(drop.artist);
      slides.push({
        id: 'fun-virada',
        label: t('slides.fun.virada.label'),
        durationMs: 6500,
        sound: null,
        className: 'slide funfact',
        style: slideVars('#e7c27a', '#7ed08a'),
        render: () => (
          <>
            <div className="s-body">
              <div className="s-eyebrow reveal" style={revealDelay(0)}>
                {t('slides.fun.eyebrow', funCounter('virada'))}
              </div>
              <h2 className="s-title reveal" style={revealDelay(70)}>
                {t('slides.fun.virada.title')}
              </h2>
              <div className="fact-stage">
                <div className="virada-card reveal" style={revealDelay(140)}>
                  <div className="virada-head">
                    <div className={`art-tile ${dropImg ? '' : `art--${dropPreset}`}`}>
                      {dropImg ? <img src={dropImg} alt={drop.artist} /> : null}
                    </div>
                    <div className="virada-artist-copy">
                      <div className="fact-kicker">
                        {t('slides.fun.virada.q1Leader').replace(/\s*·\s*$/, '')}
                      </div>
                      <div className="virada-artist-name">{drop.artist}</div>
                    </div>
                  </div>

                  <div className="virada-flow">
                    <div className="virada-side">
                      <span className="fact-kicker">{t('slides.fun.virada.q1')}</span>
                      <strong>
                        <CountUpValue value={drop.q1Plays} display={nf.format(drop.q1Plays)} />
                      </strong>
                      <small>{t('slides.fun.virada.plays')}</small>
                    </div>
                    <span className="virada-arrow" aria-hidden="true">
                      →
                    </span>
                    <div className="virada-side is-zero">
                      <span className="fact-kicker">{t('slides.fun.virada.q4')}</span>
                      <strong>0</strong>
                      <small>{t('slides.fun.virada.plays')}</small>
                    </div>
                  </div>

                  <div className="virada-quarters" aria-hidden="true">
                    <span className="vq is-on">{t('slides.fun.virada.q1Chip')}</span>
                    <span className="vq">{t('slides.fun.virada.q2Chip')}</span>
                    <span className="vq">{t('slides.fun.virada.q3Chip')}</span>
                    <span className="vq is-zero">{t('slides.fun.virada.q4Chip')}</span>
                  </div>
                </div>

                <p className="s-sub reveal" style={revealDelay(220)}>
                  {summary.isClosedYear
                    ? t('slides.fun.virada.subClosed', { artist: drop.artist })
                    : t('slides.fun.virada.subOngoing', { artist: drop.artist })}
                </p>
              </div>
            </div>
            <div className="slide-footer">
              <span className="s-label">{t('slides.fun.virada.footer')}</span>
            </div>
          </>
        ),
      });
    }

    // 20. Final Card Slide
    slides.push({
      id: 'final',
      label: t('slides.final.label'),
      durationMs: null,
      sound: 'finale',
      className: 'slide final',
      style: slideVars(theme.accent, '#e7c27a', {
        '--card-accent': theme.accent,
      } as CSSProperties),
      render: () => (
        <>
          <div className="s-body">
            <div className="s-eyebrow reveal" style={revealDelay(0)}>
              {t('slides.final.eyebrow')}
            </div>
            <h2 className="s-title reveal" style={revealDelay(70)}>
              {t('slides.final.title', { year: summary.year })}
            </h2>

            <div className="final-preview reveal" style={revealDelay(140)}>
              <div className="final-card-frame">
                <div className="final-card-scale">
                  <CapsuleCard
                    periodLabel={yearLabel}
                    topArtists={summary.topArtists}
                    topTracks={summary.topTracks}
                    minutes={summary.minutes}
                    heroImageUrl={topArtistImage}
                    coverArtist={summary.coverArtist}
                    username={username}
                    theme={theme}
                    showUsername={showUsername}
                    siteHost="sound-capsule-fm.vercel.app"
                  />
                </div>
              </div>
            </div>

            <div className="final-customize reveal" style={revealDelay(200)}>
              <div className="swatches" role="radiogroup" aria-label={tCard('title', { period: yearLabel })}>
                {CARD_THEMES.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={theme.id === option.id}
                    aria-label={option.name}
                    className={`swatch${theme.id === option.id ? ' is-active' : ''}`}
                    style={{ background: option.accent }}
                    onClick={() => onThemeChange(option.id)}
                  />
                ))}
              </div>

              <label className="final-user-toggle">
                <input
                  type="checkbox"
                  checked={showUsername}
                  onChange={(e) => onShowUsernameChange(e.target.checked)}
                />
                <span>{t('slides.final.showUsername')}</span>
              </label>
            </div>

            <div className="final-actions reveal" style={revealDelay(240)}>
              <button
                type="button"
                disabled={exportingAction !== null}
                onClick={onDownload}
              >
                {exportingAction === 'download' ? tActions('exporting') : tActions('download')}
              </button>
              <button
                type="button"
                disabled={exportingAction !== null}
                onClick={onShare}
              >
                {exportingAction === 'share' ? tActions('exporting') : tActions('share')}
              </button>
            </div>

            <p className="final-meta reveal" style={revealDelay(270)}>
              {t('slides.final.meta')}
            </p>
          </div>
          <div className="slide-footer final-footer">
            <a
              className="support-pill"
              href={support.href}
              target="_blank"
              rel="noreferrer"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" />
              </svg>
              <span>{support.label}</span>
            </a>
            <button type="button" className="replay-link" onClick={onReplay}>
              {t('slides.final.replay')}
            </button>
          </div>
        </>
      ),
    });

    return slides;
  }, [
    summary,
    artistImages,
    trackImages,
    albumImages,
    username,
    locale,
    intlLocale,
    truncated,
    theme,
    showUsername,
    exportingAction,
    t,
    tCard,
    tActions,
    onThemeChange,
    onShowUsernameChange,
    onDownload,
    onShare,
    onReplay,
  ]);
}
