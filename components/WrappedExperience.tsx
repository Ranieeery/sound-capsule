'use client';

import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { BrandMark } from '@/components/BrandMark';
import { LocaleSwitcher } from '@/components/LocaleSwitcher';
import { triggerDownload } from '@/components/studio/exportHelpers';
import { useWrappedSlides } from '@/components/wrapped/WrappedSlides';
import {
  WrappedErrorView,
  WrappedLoadingView,
  type WrappedLoadingProgress,
  WrappedPromptView,
} from '@/components/wrapped/WrappedStateViews';
import { useRouter } from '@/i18n/navigation';
import { resolveArtistImage } from '@/lib/artistImage';
import { getCardTheme, readStoredCardTheme, storeCardTheme, type CardThemeId } from '@/lib/cardThemes';
import { renderCardToBlob } from '@/lib/exportCard';
import {
  fetchWrapped,
  isLastfmError,
  isValidLastfmUsername,
  type WrappedFetchResult,
} from '@/lib/lastfmClient';
import { getIntlLocale, isLocale } from '@/lib/locales';
import { formatDateRange } from '@/lib/periods';
import { SITE_HOST } from '@/lib/site';
import { getStudioSession, patchStudioSession } from '@/lib/studioSession';
import { resolveAlbumImage, resolveTrackImage } from '@/lib/trackImage';
import { resolveWrappedWindow, type WrappedSummary } from '@/lib/wrapped';
import { WrappedAudioController } from '@/lib/wrappedAudio';
import { getWrappedSession, patchWrappedSession } from '@/lib/wrappedSession';
import './wrapped/wrapped.css';

type WrappedView = 'prompt' | 'loading' | 'error' | 'ready';

interface LoadedWrappedData {
  fetchResult: WrappedFetchResult;
  artistImages: Record<string, string | null>;
  trackImages: Record<string, string | null>;
  albumImages: Record<string, string | null>;
}

const SLIDE_ANIMATION_MS = 850;

export function WrappedExperience() {
  const locale = useLocale();
  const intlLocale = getIntlLocale(isLocale(locale) ? locale : 'pt');
  const router = useRouter();
  const t = useTranslations('Wrapped');
  const tCard = useTranslations('Card');
  const tActions = useTranslations('Home.actions');

  const defaultWindow = useMemo(() => resolveWrappedWindow(), []);
  const defaultRangeLabel = useMemo(
    () => formatDateRange({ from: defaultWindow.start, to: defaultWindow.end }, locale),
    [defaultWindow, locale]
  );

  const [view, setView] = useState<WrappedView>('prompt');
  const [username, setUsername] = useState('');
  const [wrappedData, setWrappedData] = useState<LoadedWrappedData | null>(null);
  const [loadingProgress, setLoadingProgress] = useState<WrappedLoadingProgress>({
    phase: 'user',
    pct: 2,
  });
  const [errorCode, setErrorCode] = useState<string>('unknown');

  const [currentIndex, setCurrentIndex] = useState(0);
  const [replayCount, setReplayCount] = useState(0);
  const [paused, setPaused] = useState(false);
  const [soundMuted, setSoundMuted] = useState(() => getWrappedSession().soundMuted);
  const [tabHidden, setTabHidden] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  const [themeId, setThemeId] = useState<CardThemeId>(() => getStudioSession().themeId);
  const [showUsername, setShowUsername] = useState(() => getStudioSession().showUsername);
  const [exportingAction, setExportingAction] = useState<'download' | 'share' | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const storyRef = useRef<HTMLDivElement | null>(null);
  const fillRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const abortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<WrappedAudioController | null>(null);
  const audioStartedRef = useRef(false);
  const elapsedRef = useRef(0);
  const slideKeyRef = useRef<string>('');
  const prevSlideIndexRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const theme = useMemo(() => getCardTheme(themeId), [themeId]);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  const ensureAudioStarted = useCallback(
    async (explicitToggle = false): Promise<boolean> => {
      const audio = audioRef.current;
      if (!audio) return false;
      if (audioStartedRef.current) return true;
      const result = await audio.start();
      if (result === 'started') {
        audioStartedRef.current = true;
        return true;
      }
      audioStartedRef.current = false;
      if (explicitToggle) {
        showToast(
          result === 'unsupported' ? t('nav.soundUnsupported') : t('nav.soundFailed')
        );
      }
      return false;
    },
    [showToast, t]
  );

  const loadWrapped = useCallback(
    async (targetUsername: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setUsername(targetUsername);
      setView('loading');
      setLoadingProgress({ phase: 'user', pct: 2 });
      patchWrappedSession({ username: targetUsername, result: null });
      patchStudioSession({ username: targetUsername });

      try {
        const fetchResult = await fetchWrapped({
          username: targetUsername,
          signal: controller.signal,
          onProgress: (event) => {
            if (controller.signal.aborted) return;
            if (event.phase === 'user') {
              setLoadingProgress({ phase: 'user', pct: 4 });
              return;
            }
            if (event.phase === 'charts') {
              const ratio = event.total > 0 ? event.completed / event.total : 1;
              setLoadingProgress({
                phase: 'charts',
                done: event.completed,
                total: event.total,
                pct: Math.round(6 + ratio * 34),
              });
              return;
            }
            if (event.phase === 'months') {
              const ratio = event.total > 0 ? event.completed / event.total : 1;
              setLoadingProgress({
                phase: 'months',
                done: event.completed,
                total: event.total,
                pct: Math.round(40 + ratio * 44),
              });
              return;
            }
            if (event.phase === 'rate_limit') {
              setLoadingProgress((prev) => ({
                ...prev,
                retryAfterSeconds: event.retryAfterSeconds,
              }));
              return;
            }
            if (event.phase === 'durations') {
              const ratio = event.total > 0 ? event.completed / event.total : 1;
              setLoadingProgress({
                phase: 'durations',
                done: event.completed,
                total: event.total,
                pct: Math.round(84 + ratio * 10),
              });
            }
          },
        });

        if (controller.signal.aborted) return;

        setLoadingProgress({ phase: 'images', pct: 95 });
        const artistNames = Array.from(
          new Set([
            ...fetchResult.summary.topArtists.slice(0, 5).map((a) => a.name),
            ...fetchResult.summary.seasons.map((s) => s.artist),
            ...fetchResult.summary.discoveries.map((d) => d.artist),
            ...(fetchResult.summary.q1LeaderDrop
              ? [fetchResult.summary.q1LeaderDrop.artist]
              : []),
          ])
        );
        const topTracks = fetchResult.summary.topTracks.slice(0, 5);
        const topAlbums = fetchResult.summary.topAlbums.slice(0, 5);

        const [imageEntries, trackImageEntries, albumImageEntries] = await Promise.all([
          Promise.all(
            artistNames.map(async (name) => {
              try {
                const url = await resolveArtistImage(name, controller.signal);
                return [name, url] as const;
              } catch {
                return [name, null] as const;
              }
            })
          ),
          Promise.all(
            topTracks.map(async (item) => {
              try {
                const url = await resolveTrackImage({
                  artist: item.artist,
                  track: item.name,
                  lastfmImageUrl: fetchResult.summary.trackImageUrls[item.key],
                  signal: controller.signal,
                });
                return [item.key, url] as const;
              } catch {
                return [item.key, null] as const;
              }
            })
          ),
          Promise.all(
            topAlbums.map(async (album) => {
              try {
                const url = await resolveAlbumImage({
                  artist: album.artist,
                  album: album.name,
                  signal: controller.signal,
                });
                return [album.key, url] as const;
              } catch {
                return [album.key, null] as const;
              }
            })
          ),
        ]);

        if (controller.signal.aborted) return;

        const artistImages: Record<string, string | null> = Object.fromEntries(imageEntries);
        const trackImages: Record<string, string | null> = Object.fromEntries(trackImageEntries);
        const albumImages: Record<string, string | null> = Object.fromEntries(albumImageEntries);
        const loaded: LoadedWrappedData = { fetchResult, artistImages, trackImages, albumImages };

        patchWrappedSession({
          username: targetUsername,
          result: loaded,
        });
        setWrappedData(loaded);
        setCurrentIndex(0);
        setReplayCount((c) => c + 1);
        setPaused(false);
        elapsedRef.current = 0;
        slideKeyRef.current = '';
        prevSlideIndexRef.current = null;
        setView('ready');
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorCode(isLastfmError(err) ? err.code : 'unknown');
        setView('error');
      }
    },
    []
  );

  // Initialize audio, reduced-motion watcher, stored card theme, and session lookup.
  useEffect(() => {
    const controller = new WrappedAudioController();
    audioRef.current = controller;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncMotion = () => {
      setReduceMotion(mq.matches);
      controller.setReduceMotion(mq.matches);
    };
    syncMotion();
    mq.addEventListener?.('change', syncMotion);

    const onVisibility = () => {
      setTabHidden(document.hidden);
      controller.handleVisibilityChange(document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Sync theme from localStorage if studio session still holds default.
    const storedTheme = readStoredCardTheme();
    const studioSession = getStudioSession();
    setThemeId(studioSession.themeId ?? storedTheme);
    setShowUsername(studioSession.showUsername);

    const wrappedSession = getWrappedSession();
    setSoundMuted(wrappedSession.soundMuted);

    const candidateUser = wrappedSession.username || studioSession.username;
    if (wrappedSession.result) {
      setUsername(candidateUser);
      setWrappedData(wrappedSession.result);
      setView('ready');
    } else if (isValidLastfmUsername(candidateUser)) {
      void loadWrapped(candidateUser);
    } else {
      setUsername(candidateUser);
      setView('prompt');
    }

    shellRef.current?.focus({ preventScroll: true });

    return () => {
      mq.removeEventListener?.('change', syncMotion);
      document.removeEventListener('visibilitychange', onVisibility);
      abortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      controller.stop();
      audioRef.current = null;
      audioStartedRef.current = false;
    };
  }, [loadWrapped]);

  // Attempt starting audio whenever ready and unmuted.
  useEffect(() => {
    if (view === 'ready' && !soundMuted) {
      void ensureAudioStarted(false);
    }
  }, [view, soundMuted, ensureAudioStarted]);

  const handleThemeChange = useCallback((nextId: CardThemeId) => {
    setThemeId(nextId);
    storeCardTheme(nextId);
    patchStudioSession({ themeId: nextId });
  }, []);

  const handleShowUsernameChange = useCallback((nextShow: boolean) => {
    setShowUsername(nextShow);
    patchStudioSession({ showUsername: nextShow });
  }, []);

  const buildCardPayload = useCallback(() => {
    if (!wrappedData) return null;
    const { summary } = wrappedData.fetchResult;
    const coverImg = wrappedData.artistImages[summary.coverArtist] ?? null;
    return {
      periodLabel: String(summary.year),
      title: tCard('title', { period: String(summary.year) }),
      topArtistsHeading: tCard('topArtists'),
      topTracksHeading: tCard('topTracks'),
      timeListenedHeading: tCard('timeListened'),
      minutesText: tCard('minutes', { minutes: summary.minutes }),
      topArtists: summary.topArtists,
      topTracks: summary.topTracks,
      heroImageUrl: coverImg,
      coverArtist: summary.coverArtist,
      username,
      theme,
      showUsername,
      siteHost: SITE_HOST,
    };
  }, [wrappedData, tCard, username, theme, showUsername]);

  const handleDownload = useCallback(async () => {
    const payload = buildCardPayload();
    if (!payload) return;
    setExportingAction('download');
    try {
      const blob = await renderCardToBlob(payload);
      const filename = `sound-wrapped-${wrappedData?.fetchResult.summary.year ?? defaultWindow.year}-${username || 'capsule'}.png`;
      const file = new File([blob], filename, { type: 'image/png' });
      triggerDownload(file);
      showToast(tActions('downloaded'));
    } catch {
      showToast(tActions('exportError'));
    } finally {
      setExportingAction(null);
    }
  }, [buildCardPayload, wrappedData, defaultWindow.year, username, showToast, tActions]);

  const handleShare = useCallback(async () => {
    const payload = buildCardPayload();
    if (!payload) return;
    setExportingAction('share');
    try {
      const blob = await renderCardToBlob(payload);
      const year = wrappedData?.fetchResult.summary.year ?? defaultWindow.year;
      const filename = `sound-wrapped-${year}-${username || 'capsule'}.png`;
      const file = new File([blob], filename, { type: 'image/png' });
      const canShareFiles =
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] });

      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: `Sound Wrapped ${year}`,
        });
      } else {
        triggerDownload(file);
        showToast(tActions('shareFallback'));
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      showToast(tActions('exportError'));
    } finally {
      setExportingAction(null);
    }
  }, [buildCardPayload, wrappedData, defaultWindow.year, username, showToast, tActions]);

  const handleReplay = useCallback(() => {
    if (!soundMuted) {
      void ensureAudioStarted(false);
    }
    elapsedRef.current = 0;
    prevSlideIndexRef.current = null;
    setPaused(false);
    setCurrentIndex(0);
    setReplayCount((c) => c + 1);
  }, [soundMuted, ensureAudioStarted]);

  const fallbackSummary: WrappedSummary = useMemo(
    () => ({
      year: defaultWindow.year,
      isClosedYear: defaultWindow.isClosedYear,
      startedAfterJan1: false,
      start: defaultWindow.start,
      end: defaultWindow.end,
      daysElapsed: 1,
      elapsedMonths: 1,
      totalScrobbles: 0,
      minutes: 0,
      hours: 0,
      daysOfMusic: 0,
      avgScrobblesPerDay: 0,
      avgMinutesPerDay: 0,
      uniqueArtists: 0,
      uniqueTracks: 0,
      uniqueAlbums: 0,
      oneTimeArtists: 0,
      oneTimePct: 0,
      oneTimeArtistSamples: [],
      topArtists: [],
      topTracks: [],
      topAlbums: [],
      albumListeningStyle: 'balanced',
      top5ArtistsPlays: 0,
      top5ArtistsSharePct: 0,
      topTrackMinutes: 0,
      topTrackOfArtistSharePct: 0,
      playEveryDays: 0,
      months: Array(12).fill(0),
      peakMonthIndex: 0,
      peakMonthCount: 0,
      peakAboveAvgPct: 0,
      peakMonthSharePct: 0,
      sampleSize: 0,
      heatmapCells: [],
      maxCellCount: 0,
      hourTotals: Array(24).fill(0),
      dayTotals: Array(7).fill(0),
      peakHour: 0,
      peakHourSharePct: 0,
      peakDay: 0,
      peakDaySharePct: 0,
      peakCell: { day: 0, hour: 0, count: 0 },
      shifts: [],
      topHours: [],
      lateNightSharePct: 0,
      madrugadaSharePct: 0,
      madrugadaPeakHour: 0,
      firstPlay: null,
      lastPlay: null,
      seasons: [],
      artistsForHalfYear: 0,
      discoveries: [],
      fling: null,
      q1LeaderDrop: null,
      trackImageUrls: {},
      coverArtist: '',
    }),
    [defaultWindow]
  );

  const slides = useWrappedSlides({
    summary: wrappedData?.fetchResult.summary ?? fallbackSummary,
    artistImages: wrappedData?.artistImages ?? {},
    trackImages: wrappedData?.trackImages ?? {},
    albumImages: wrappedData?.albumImages ?? {},
    username,
    locale,
    intlLocale,
    truncated: wrappedData?.fetchResult.truncated ?? false,
    theme,
    showUsername,
    exportingAction,
    onThemeChange: handleThemeChange,
    onShowUsernameChange: handleShowUsernameChange,
    onDownload: handleDownload,
    onShare: handleShare,
    onReplay: handleReplay,
  });

  const activeSlide = slides[currentIndex] ?? slides[0];
  const isFinalSlide = currentIndex === slides.length - 1;

  const goTo = useCallback(
    (nextIndex: number) => {
      if (view !== 'ready') return;
      const clamped = Math.max(0, Math.min(slides.length - 1, nextIndex));
      if (!soundMuted) {
        void ensureAudioStarted(false);
      }
      elapsedRef.current = 0;
      setCurrentIndex(clamped);
    },
    [view, slides.length, soundMuted, ensureAudioStarted]
  );

  const handleClose = useCallback(() => {
    abortRef.current?.abort();
    audioRef.current?.stop();
    audioStartedRef.current = false;
    router.push('/');
  }, [router]);

  const handleToggleSound = useCallback(async () => {
    if (soundMuted) {
      patchWrappedSession({ soundMuted: false });
      setSoundMuted(false);
      const ok = await ensureAudioStarted(true);
      if (ok) {
        showToast(t('nav.soundEnabledToast'));
      }
    } else {
      patchWrappedSession({ soundMuted: true });
      setSoundMuted(true);
      audioRef.current?.stop();
      audioStartedRef.current = false;
      showToast(t('nav.soundMutedToast'));
    }
  }, [soundMuted, ensureAudioStarted, showToast, t]);

  const handleTogglePauseOrReplay = useCallback(() => {
    if (view !== 'ready') return;
    if (isFinalSlide) {
      handleReplay();
      return;
    }
    if (!soundMuted) {
      void ensureAudioStarted(false);
    }
    setPaused((prev) => !prev);
  }, [view, isFinalSlide, handleReplay, soundMuted, ensureAudioStarted]);

  // Slide entrance SFX and animated count-up (`[data-count]`).
  useEffect(() => {
    if (view !== 'ready') return;

    const slideKey = `${currentIndex}:${replayCount}`;
    const isNewEntry = slideKeyRef.current !== slideKey;
    slideKeyRef.current = slideKey;

    if (isNewEntry) {
      if (
        prevSlideIndexRef.current !== null &&
        prevSlideIndexRef.current !== currentIndex &&
        !soundMuted &&
        audioStartedRef.current
      ) {
        audioRef.current?.playWhoosh();
      }
      prevSlideIndexRef.current = currentIndex;

      if (!soundMuted && audioStartedRef.current && activeSlide?.sound) {
        const sfxTimer = window.setTimeout(() => {
          if (activeSlide.sound === 'sparkle') {
            audioRef.current?.playSparkle();
          } else if (activeSlide.sound === 'finale') {
            audioRef.current?.playFinale();
          }
        }, 200);
        return () => window.clearTimeout(sfxTimer);
      }
    }
  }, [view, currentIndex, replayCount, activeSlide, soundMuted]);

  // Number count-up animation inside the currently active slide.
  useEffect(() => {
    if (view !== 'ready' || !storyRef.current) return;
    const activeEl = storyRef.current.querySelector<HTMLElement>('.slide.active');
    if (!activeEl) return;

    const nodes = Array.from(activeEl.querySelectorAll<HTMLElement>('[data-count]'));
    if (nodes.length === 0) return;

    const nf = new Intl.NumberFormat(intlLocale);
    const targets = nodes.map((node) => {
      const parsed = Number(node.dataset.count);
      return Number.isFinite(parsed) ? parsed : 0;
    });

    if (reduceMotion) {
      nodes.forEach((node, idx) => {
        node.textContent = nf.format(targets[idx]);
      });
      return;
    }

    nodes.forEach((node) => {
      node.textContent = nf.format(0);
    });

    let rafId = 0;
    let startTime = 0;
    let lastRenderTime = 0;
    let lastTickTime = 0;

    const step = (ts: number) => {
      if (!startTime) startTime = ts;
      const elapsed = ts - startTime;
      const progress = Math.min(1, elapsed / SLIDE_ANIMATION_MS);
      const eased = 1 - Math.pow(1 - progress, 3);

      if (progress === 1 || ts - lastRenderTime >= 32) {
        lastRenderTime = ts;
        nodes.forEach((node, idx) => {
          const val = Math.round(targets[idx] * eased);
          node.textContent = nf.format(val);
        });
      }

      if (!soundMuted && audioStartedRef.current && progress < 0.96 && ts - lastTickTime >= 90) {
        lastTickTime = ts;
        audioRef.current?.playCountIncrement(progress);
      }

      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        nodes.forEach((node, idx) => {
          node.textContent = nf.format(targets[idx]);
        });
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [view, currentIndex, replayCount, intlLocale, reduceMotion, soundMuted]);

  // 60fps story progress bar loop (mutates only active segment `.fill` transform).
  useEffect(() => {
    if (view !== 'ready') return;

    const duration = activeSlide?.durationMs ?? null;

    fillRefs.current.forEach((el, idx) => {
      if (!el) return;
      if (idx < currentIndex) {
        el.style.transform = 'scaleX(1)';
      } else if (idx === currentIndex) {
        const pct = duration ? Math.min(1, elapsedRef.current / duration) : 1;
        el.style.transform = `scaleX(${pct})`;
      } else {
        el.style.transform = 'scaleX(0)';
      }
    });

    if (paused || tabHidden || duration === null) {
      return;
    }

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(100, now - lastTs));
      lastTs = now;
      elapsedRef.current += dt;

      const ratio = Math.min(1, elapsedRef.current / duration);
      const fillEl = fillRefs.current[currentIndex];
      if (fillEl) {
        fillEl.style.transform = `scaleX(${ratio})`;
      }

      if (elapsedRef.current >= duration) {
        elapsedRef.current = 0;
        setCurrentIndex((prev) => Math.min(slides.length - 1, prev + 1));
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [view, currentIndex, replayCount, paused, tabHidden, activeSlide, slides.length]);

  // Global keyboard controls + modal focus trap.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isFormControl =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;

      if (event.key === 'Escape') {
        const hasOpenMenu = shellRef.current?.querySelector('button[aria-expanded="true"]');
        if (!hasOpenMenu) {
          event.preventDefault();
          handleClose();
        }
        return;
      }

      if (event.key === 'Tab' && shellRef.current) {
        const focusables = Array.from(
          shellRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
        return;
      }

      if (view !== 'ready' || isFormControl) return;

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(currentIndex + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(currentIndex - 1);
      } else if (event.key === ' ' && !(target instanceof HTMLButtonElement)) {
        event.preventDefault();
        handleTogglePauseOrReplay();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, currentIndex, goTo, handleClose, handleTogglePauseOrReplay]);

  // First-gesture audio fallback + swipe/tap story gesture inside `.story`.
  const handleShellPointerDown = () => {
    if (!soundMuted && !audioStartedRef.current) {
      void ensureAudioStarted(false);
    }
  };

  const handleStoryPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (view !== 'ready') return;
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, label, select')) return;
    pointerDownRef.current = { x: event.clientX, y: event.clientY, t: performance.now() };
  };

  const handleStoryPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (view !== 'ready' || !pointerDownRef.current) return;
    const down = pointerDownRef.current;
    pointerDownRef.current = null;

    const dx = event.clientX - down.x;
    const dy = event.clientY - down.y;
    const dt = performance.now() - down.t;

    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      goTo(dx < 0 ? currentIndex + 1 : currentIndex - 1);
      return;
    }

    if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && dt < 350 && storyRef.current) {
      const rect = storyRef.current.getBoundingClientRect();
      const relX = (event.clientX - rect.left) / Math.max(1, rect.width);
      if (relX < 0.28) {
        goTo(currentIndex - 1);
      } else if (relX > 0.72) {
        goTo(currentIndex + 1);
      } else {
        handleTogglePauseOrReplay();
      }
    }
  };

  const displayYear = wrappedData?.fetchResult.summary.year ?? defaultWindow.year;
  const displayRange = wrappedData
    ? formatDateRange(
        {
          from: wrappedData.fetchResult.summary.start,
          to: wrappedData.fetchResult.summary.end,
        },
        locale
      )
    : defaultRangeLabel;

  return (
    <div
      ref={shellRef}
      className={`wrapped-shell${view !== 'ready' ? ' is-state-view' : ''}${tabHidden ? ' tab-hidden' : ''}`}
      data-year={String(displayYear)}
      role="dialog"
      aria-modal="true"
      aria-label={t('nav.brand')}
      tabIndex={-1}
      onPointerDown={handleShellPointerDown}
    >
      <header className="wrapped-top">
        <div className="wrapped-brand">
          <BrandMark size={24} />
          <span className="name">{t('nav.brand')}</span>
        </div>

        <div className="wrapped-actions">
          <LocaleSwitcher />

          <button
            type="button"
            className={`icon-btn${!soundMuted ? ' is-on' : ''}`}
            onClick={handleToggleSound}
            title={!soundMuted ? t('nav.soundOnTitle') : t('nav.soundOffTitle')}
            aria-label={!soundMuted ? t('nav.soundOnTitle') : t('nav.soundOffTitle')}
            aria-pressed={!soundMuted}
          >
            <span className="eq-mini" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="icon-mobile-only icon-sound-muted" aria-hidden="true">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            </span>
            <span className="btn-label">{t('nav.soundOn')}</span>
          </button>

          {view === 'ready' ? (
            <button
              type="button"
              className="icon-btn"
              onClick={handleTogglePauseOrReplay}
              title={
                isFinalSlide
                  ? t('nav.replayTitle')
                  : paused
                    ? t('nav.resumeTitle')
                    : t('nav.pauseTitle')
              }
              aria-label={
                isFinalSlide
                  ? t('nav.replayTitle')
                  : paused
                    ? t('nav.resumeTitle')
                    : t('nav.pauseTitle')
              }
            >
              <span className="icon-mobile-only" aria-hidden="true">
                {isFinalSlide ? '↺' : paused ? '▶' : '❚❚'}
              </span>
              <span className="btn-label">
                {isFinalSlide ? t('nav.replay') : paused ? t('nav.resume') : t('nav.pause')}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            className="icon-btn wrapped-close"
            onClick={handleClose}
            aria-label={t('nav.closeAria')}
          >
            <span aria-hidden="true">×</span>
            <span className="btn-label">{t('nav.close')}</span>
          </button>
        </div>
      </header>

      <nav className="wrapped-progress" aria-label={t('nav.progressGroup')}>
        {slides.map((slide, idx) => {
          const cls =
            idx < currentIndex ? 'seg done' : idx === currentIndex ? 'seg active' : 'seg';
          return (
            <button
              key={slide.id}
              type="button"
              className={cls}
              onClick={() => goTo(idx)}
              aria-label={t('nav.goToSlide', { index: idx + 1, label: slide.label })}
            >
              <span
                ref={(el) => {
                  fillRefs.current[idx] = el;
                }}
                className="fill"
              />
            </button>
          );
        })}
      </nav>

      <main className="wrapped-stage">
        <button
          type="button"
          className="arrow-side"
          disabled={view !== 'ready' || currentIndex === 0}
          onClick={() => goTo(currentIndex - 1)}
          aria-label={t('nav.prevAria')}
        >
          ‹
        </button>

        <div
          ref={storyRef}
          className="story"
          onPointerDown={handleStoryPointerDown}
          onPointerUp={handleStoryPointerUp}
        >
          {view === 'prompt' ? (
            <WrappedPromptView
              year={defaultWindow.year}
              initialUsername={username}
              onSubmit={(submitted) => {
                if (!soundMuted) {
                  void ensureAudioStarted(false);
                }
                void loadWrapped(submitted);
              }}
            />
          ) : null}

          {view === 'loading' ? (
            <WrappedLoadingView
              year={defaultWindow.year}
              username={username}
              rangeLabel={displayRange}
              progress={loadingProgress}
              onCancel={() => {
                abortRef.current?.abort();
                setView('prompt');
              }}
            />
          ) : null}

          {view === 'error' ? (
            <WrappedErrorView
              code={errorCode}
              onRetry={() => {
                setView('prompt');
              }}
              onBackHome={handleClose}
            />
          ) : null}

          {view === 'ready'
            ? slides.map((slide, idx) => (
                <section
                  key={slide.id}
                  className={`${slide.className}${idx === currentIndex ? ' active' : ''}`}
                  style={slide.style}
                  aria-hidden={idx !== currentIndex}
                >
                  {slide.render()}
                  {slide.id !== 'final' ? (
                    <div className="slide-brand-url" aria-hidden="true">
                      {SITE_HOST}
                    </div>
                  ) : null}
                </section>
              ))
            : null}
        </div>

        <button
          type="button"
          className="arrow-side"
          disabled={view !== 'ready' || isFinalSlide}
          onClick={() => goTo(currentIndex + 1)}
          aria-label={t('nav.nextAria')}
        >
          ›
        </button>
      </main>

      <footer className="story-nav">
        <button
          type="button"
          disabled={view !== 'ready' || currentIndex === 0}
          onClick={() => goTo(currentIndex - 1)}
        >
          ← {t('nav.prev')}
        </button>

        <span className="count">
          {t('nav.counter', { current: currentIndex + 1, total: slides.length })}
        </span>

        <button
          type="button"
          disabled={view !== 'ready' || isFinalSlide}
          onClick={() => goTo(currentIndex + 1)}
        >
          {t('nav.next')} →
        </button>

        <span className="hint">{t('nav.hint')}</span>
      </footer>

      <span className="sr-only" id="storyAnnouncer" aria-live="polite">
        {view === 'ready' && activeSlide
          ? t('nav.slideAria', {
              index: currentIndex + 1,
              total: slides.length,
              label: activeSlide.label,
            })
          : ''}
      </span>

      <div
        className={`wrapped-toast${toastMessage ? ' show' : ''}`}
        role="status"
        aria-live="polite"
      >
        {toastMessage ?? ''}
      </div>
    </div>
  );
}
