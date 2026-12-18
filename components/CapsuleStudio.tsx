'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { resolveArtistImage } from '@/lib/artistImage';
import {
  getCardTheme,
  readStoredCardTheme,
  storeCardTheme,
  type CardThemeId,
} from '@/lib/cardThemes';
import { renderCardToBlob } from '@/lib/exportCard';
import {
  fetchCapsule,
  fetchUserInfo,
  isLastfmError,
  isValidLastfmUsername,
  type FetchProgress,
  type LastfmUser,
} from '@/lib/lastfmClient';
import { fileToCardPhoto, PhotoError, type PhotoErrorCode } from '@/lib/localPhoto';
import {
  MAX_CUSTOM_RANGE_MONTHS,
  addDays,
  formatDateInput,
  formatDateRange,
  formatFullDate,
  formatMonth,
  formatPeriodLabel,
  getLastMonthRange,
  getMonthRange,
  getWeekRange,
  parseDateInput,
  resolvePeriod,
  validateCustomRange,
  type PeriodKind,
  type ResolvedPeriod,
} from '@/lib/periods';
import { SITE_HOST, SITE_URL } from '@/lib/site';
import { getStudioSession, patchStudioSession, type StudioResultState } from '@/lib/studioSession';
import { getSupportLink } from '@/lib/support';
import { normalizeLastfmUsernameInput } from '@/lib/username';
import { getWrappedSession, patchWrappedSession } from '@/lib/wrappedSession';
import { CardCustomization } from './studio/CardCustomization';
import { CustomRangeFields } from './studio/CustomRangeFields';
import { PreviewPanel, type ExportState } from './studio/PreviewPanel';
import { ArrowIcon, Spinner } from './studio/StudioIcons';
import {
  copyAsyncText,
  escapeHtml,
  fileToDataUrl,
  triggerDownload,
} from './studio/exportHelpers';

type Status = 'idle' | 'loading' | 'ready' | 'error';
type UiPhase = FetchProgress | { phase: 'preparing' };
type ResultState = StudioResultState;

interface ErrorState {
  code: string;
  params?: Record<string, string | number>;
}

interface CachedExportEntry {
  result: ResultState;
  locale: string;
  themeId: CardThemeId;
  showUsername: boolean;
  heroImageUrl: string | null;
  file: File | null;
  pending: Promise<File> | null;
}

class ValidationUiError extends Error {
  readonly code: string;
  readonly params?: Record<string, string | number>;

  constructor(code: string, params?: Record<string, string | number>) {
    super(code);
    this.name = 'ValidationUiError';
    this.code = code;
    this.params = params;
  }
}

function mapLastfmError(error: unknown): ErrorState {
  if (isLastfmError(error)) {
    switch (error.code) {
      case 'invalid_user':
      case 'private':
      case 'no_scrobbles':
      case 'rate_limit':
      case 'network':
      case 'missing_api_key':
      case 'server_error':
        return { code: error.code };
      default:
        return { code: 'unknown' };
    }
  }

  return { code: 'unknown' };
}

export function CapsuleStudio() {
  const t = useTranslations('Home');
  const tCard = useTranslations('Card');
  const locale = useLocale();

  const initialSession = getStudioSession();

  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [username, setUsername] = useState(initialSession.username);
  const [periodKind, setPeriodKind] = useState<PeriodKind>(initialSession.periodKind);
  const [customStart, setCustomStart] = useState(initialSession.customStart);
  const [customEnd, setCustomEnd] = useState(initialSession.customEnd);
  const [status, setStatus] = useState<Status>(initialSession.result ? 'ready' : 'idle');
  const [phase, setPhase] = useState<UiPhase | null>(null);
  const [error, setError] = useState<ErrorState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [result, setResult] = useState<ResultState | null>(initialSession.result);
  const [exportState, setExportState] = useState<ExportState>('idle');
  const [userInfo, setUserInfo] = useState<LastfmUser | null>(null);
  const [themeId, setThemeId] = useState<CardThemeId>(initialSession.themeId);
  const [showUsername, setShowUsername] = useState(initialSession.showUsername);
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(
    initialSession.uploadedPhoto,
  );
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<PhotoErrorCode | null>(null);
  const [estimateOpen, setEstimateOpen] = useState(false);
  const [supportPromptVisible, setSupportPromptVisible] = useState(false);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const previewRef = useRef<HTMLElement>(null);
  const estimateRef = useRef<HTMLDetailsElement>(null);
  const cachedExportRef = useRef<CachedExportEntry | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const supportPromptShownRef = useRef(false);
  const support = getSupportLink(locale);

  // Dates must be calculated in the visitor's timezone, which only exists after
  // hydration. Rendering them on the server would also bake the build date into
  // the statically generated page.
  useEffect(() => {
    const current = new Date();
    setNow(current);
    setMounted(true);

    const session = getStudioSession();
    if (!session.customStart) setCustomStart(formatDateInput(addDays(current, -30)));
    if (!session.customEnd) setCustomEnd(formatDateInput(current));

    // localStorage only holds the chosen card accent.
    const storedTheme = readStoredCardTheme();
    if (storedTheme !== getStudioSession().themeId) setThemeId(storedTheme);
  }, []);

  // Keep the in-memory session in sync so a locale switch (which remounts this
  // component) can restore the card without any new Last.fm requests.
  useEffect(() => {
    patchStudioSession({
      username,
      periodKind,
      customStart,
      customEnd,
      result,
      themeId,
      showUsername,
      uploadedPhoto,
    });

    const wrapped = getWrappedSession();
    if (
      wrapped.result &&
      wrapped.username &&
      wrapped.username.toLowerCase() !== username.trim().toLowerCase()
    ) {
      patchWrappedSession({ result: null, username: '' });
    }
  }, [username, periodKind, customStart, customEnd, result, themeId, showUsername, uploadedPhoto]);

  // Abort any in-flight fetch if the component unmounts (e.g. locale change).
  useEffect(
    () => () => {
      abortRef.current?.abort();
      cachedExportRef.current = null;
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    },
    [],
  );

  // The estimate explanation is a <details> element; close it when the user
  // clicks elsewhere or presses Escape.
  useEffect(() => {
    if (!estimateOpen) return;

    function onPointerDown(event: PointerEvent) {
      if (!estimateRef.current?.contains(event.target as Node)) {
        setEstimateOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setEstimateOpen(false);
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [estimateOpen]);

  // While a custom range is selected, resolve the registration date so the UI
  // can validate and explain the minimum date before the user hits Generate.
  useEffect(() => {
    if (!mounted || periodKind !== 'custom' || result) return;

    const trimmed = normalizeLastfmUsernameInput(username);
    if (!isValidLastfmUsername(trimmed)) {
      setUserInfo(null);
      return;
    }

    if (userInfo?.username.toLowerCase() === trimmed.toLowerCase()) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchUserInfo(trimmed, { signal: controller.signal })
        .then((info) => {
          if (!controller.signal.aborted) setUserInfo(info);
        })
        .catch(() => {
          if (!controller.signal.aborted) setUserInfo(null);
        });
    }, 600);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mounted, periodKind, username, result, userInfo]);

  const translateError = useCallback(
    (state: ErrorState): string => {
      const key = `errors.${state.code}`;
      if (t.has(key as never)) {
        return t(key as never, (state.params ?? {}) as never);
      }
      return t('errors.unknown');
    },
    [t],
  );

  const weekLabel = now ? formatPeriodLabel('week', getWeekRange(now), locale) : '';
  const monthLabel = now ? formatMonth(getMonthRange(now).from, locale) : '';
  const lastMonthLabel = now ? formatMonth(getLastMonthRange(now).from, locale) : '';
  const parsedCustomStart = parseDateInput(customStart);
  const parsedCustomEnd = parseDateInput(customEnd);
  const customLabel =
    parsedCustomStart && parsedCustomEnd
      ? formatDateRange({ from: parsedCustomStart, to: parsedCustomEnd }, locale)
      : '';

  const liveIssue =
    parsedCustomStart && parsedCustomEnd && now
      ? validateCustomRange({
          start: parsedCustomStart,
          end: parsedCustomEnd,
          registered: userInfo?.registered ?? null,
          now,
        })
      : null;

  const liveIssueText = liveIssue
    ? translateError({
        code: liveIssue.code,
        params: {
          date: liveIssue.registered ? formatFullDate(liveIssue.registered, locale) : '',
          months: liveIssue.maxMonths ?? MAX_CUSTOM_RANGE_MONTHS,
        },
      })
    : null;

  const registeredLabel = userInfo ? formatFullDate(userInfo.registered, locale) : null;
  const sinceText = registeredLabel
    ? t('custom.since', { date: registeredLabel, months: MAX_CUSTOM_RANGE_MONTHS })
    : t('custom.maxOnly', { months: MAX_CUSTOM_RANGE_MONTHS });

  const resultPeriodLabel = result
    ? formatPeriodLabel(result.periodKind, result.range, locale)
    : '';
  const cardTheme = getCardTheme(themeId);
  const cardHeroImageUrl = uploadedPhoto ?? result?.heroImageUrl ?? null;
  const photoErrorText = photoError
    ? t.has(`photo.errors.${photoError}` as never)
      ? t(`photo.errors.${photoError}` as never)
      : t('photo.errors.unknown')
    : null;

  function resetErrorOnEdit() {
    if (status === 'error') {
      setError(null);
      setStatus(result ? 'ready' : 'idle');
    }
    setNotice(null);
    setActionError(null);
  }

  function onUsernameChange(event: React.ChangeEvent<HTMLInputElement>) {
    setUsername(event.target.value);
    setUserInfo(null);
    resetErrorOnEdit();
  }

  function onUsernamePaste(event: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text');
    const normalized = normalizeLastfmUsernameInput(pasted);

    // Pasting a profile URL should only fill the username, not duplicate the
    // static `last.fm/user/` prefix already shown in the field.
    if (normalized && normalized !== pasted.trim()) {
      event.preventDefault();
      setUsername(normalized);
      setUserInfo(null);
      resetErrorOnEdit();
    }
  }

  function onUsernameBlur() {
    const normalized = normalizeLastfmUsernameInput(username);
    if (normalized !== username) {
      setUsername(normalized);
      setUserInfo(null);
      resetErrorOnEdit();
    }
  }

  function onPeriodChange(kind: PeriodKind) {
    setPeriodKind(kind);
    resetErrorOnEdit();
  }

  function onThemeChange(nextTheme: CardThemeId) {
    setThemeId(nextTheme);
    storeCardTheme(nextTheme);
  }

  async function onPhotoSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Allow choosing the same file again later.
    event.target.value = '';
    if (!file) return;

    setPhotoBusy(true);
    setPhotoError(null);

    try {
      const dataUrl = await fileToCardPhoto(file);
      setUploadedPhoto(dataUrl);
    } catch (error) {
      setPhotoError(error instanceof PhotoError ? error.code : 'unknown');
    } finally {
      setPhotoBusy(false);
    }
  }

  function removeUploadedPhoto() {
    setUploadedPhoto(null);
    setPhotoError(null);

    if (result && !result.heroImageUrl) {
      const targetResult = result;
      resolveArtistImage(targetResult.data.coverArtist)
        .then((heroImageUrl) => {
          if (!heroImageUrl) return;
          setResult((prev) => (prev === targetResult ? { ...prev, heroImageUrl } : prev));
        })
        .catch(() => {});
    }
  }

  function onCancel() {
    abortRef.current?.abort();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === 'loading') return;

    setNotice(null);
    setActionError(null);
    setSupportPromptVisible(false);

    const trimmed = normalizeLastfmUsernameInput(username);
    if (trimmed !== username) {
      setUsername(trimmed);
    }

    if (!isValidLastfmUsername(trimmed)) {
      setResult(null);
      setStatus('error');
      setError({ code: 'invalid_username' });
      return;
    }

    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;

    setStatus('loading');
    setPhase({ phase: 'user' });
    setError(null);
    setResult(null);

    const currentNow = new Date();

    try {
      let resolved: ResolvedPeriod;

      if (periodKind === 'custom') {
        const start = parseDateInput(customStart);
        const end = parseDateInput(customEnd);
        if (!start || !end) {
          throw new ValidationUiError('invalid_range');
        }

        let info = userInfo;
        if (!info) {
          info = await fetchUserInfo(trimmed, { signal: controller.signal });
          setUserInfo(info);
        }

        const issue = validateCustomRange({
          start,
          end,
          registered: info.registered,
          now: currentNow,
        });

        if (issue) {
          throw new ValidationUiError(issue.code, {
            date: issue.registered ? formatFullDate(issue.registered, locale) : '',
            months: issue.maxMonths ?? MAX_CUSTOM_RANGE_MONTHS,
          });
        }

        resolved = resolvePeriod('custom', {
          now: currentNow,
          customStart: start,
          customEnd: end,
        });
      } else {
        resolved = resolvePeriod(periodKind, { now: currentNow });
      }

      const data = await fetchCapsule({
        username: trimmed,
        from: resolved.fromUnix,
        to: resolved.toUnix,
        signal: controller.signal,
        onProgress: setPhase,
        minRequestIntervalMs: 150,
      });

      setPhase({ phase: 'preparing' });
      const heroImageUrl = uploadedPhoto
        ? null
        : await resolveArtistImage(data.coverArtist, controller.signal);

      if (controller.signal.aborted) {
        throw new Error('aborted');
      }

      setResult({
        data,
        periodKind,
        range: { from: resolved.from, to: resolved.to },
        heroImageUrl,
      });
      setStatus('ready');
      setPhase(null);

      // On mobile the preview is below the form; bring it into view after the
      // card has painted instead of leaving the user at the form.
      if (window.matchMedia('(max-width: 1023px)').matches) {
        const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth';
        window.setTimeout(() => {
          previewRef.current?.scrollIntoView({ behavior, block: 'start' });
        }, 120);
      }
    } catch (caught) {
      if (controller.signal.aborted || (isLastfmError(caught) && caught.code === 'cancelled')) {
        setStatus('idle');
        setPhase(null);
        setNotice(t('progress.cancelled'));
        return;
      }

      if (caught instanceof ValidationUiError) {
        setStatus('error');
        setPhase(null);
        setError({ code: caught.code, params: caught.params });
        return;
      }

      setStatus('error');
      setPhase(null);
      setError(mapLastfmError(caught));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  const buildFile = useCallback(async (): Promise<File> => {
    if (!result) throw new Error('The capsule is not ready.');

    const blob = await renderCardToBlob({
      periodLabel: resultPeriodLabel,
      title: tCard('title', { period: resultPeriodLabel }),
      topArtistsHeading: tCard('topArtists'),
      topTracksHeading: tCard('topTracks'),
      timeListenedHeading: tCard('timeListened'),
      minutesText: tCard('minutes', { minutes: result.data.estimate.minutes }),
      topArtists: result.data.topArtists,
      topTracks: result.data.topTracks,
      heroImageUrl: cardHeroImageUrl,
      coverArtist: result.data.coverArtist,
      username: result.data.user.username,
      theme: cardTheme,
      showUsername,
      siteHost: SITE_HOST,
    });
    const slug =
      result.data.user.username
        .replace(/[^A-Za-z0-9_.-]+/g, '-')
        .replace(/^[-_.]+|[-_.]+$/g, '') || 'lastfm';

    return new File([blob], `sound-capsule-${slug}-${formatDateInput(new Date())}.png`, {
      type: 'image/png',
    });
  }, [result, resultPeriodLabel, tCard, cardHeroImageUrl, cardTheme, showUsername]);

  const matchesCurrentExport = useCallback(
    (entry: CachedExportEntry): boolean =>
      Boolean(result) &&
      entry.result === result &&
      entry.locale === locale &&
      entry.themeId === themeId &&
      entry.showUsername === showUsername &&
      entry.heroImageUrl === cardHeroImageUrl,
    [result, locale, themeId, showUsername, cardHeroImageUrl],
  );

  function getCachedExportFile(): File | null {
    const entry = cachedExportRef.current;
    if (!entry || !matchesCurrentExport(entry)) return null;
    return entry.file;
  }

  const getOrBuildFile = useCallback((): Promise<File> => {
    if (!result) return Promise.reject(new Error('The capsule is not ready.'));

    const existing = cachedExportRef.current;
    if (existing && matchesCurrentExport(existing)) {
      if (existing.file) return Promise.resolve(existing.file);
      if (existing.pending) return existing.pending;
    }

    const entry: CachedExportEntry = {
      result,
      locale,
      themeId,
      showUsername,
      heroImageUrl: cardHeroImageUrl,
      file: null,
      pending: null,
    };

    const promise = buildFile()
      .then((file) => {
        if (cachedExportRef.current === entry) {
          entry.file = file;
          entry.pending = null;
        }
        return file;
      })
      .catch((err) => {
        if (cachedExportRef.current === entry) {
          entry.pending = null;
        }
        throw err;
      });

    entry.pending = promise;
    cachedExportRef.current = entry;
    return promise;
  }, [result, locale, themeId, showUsername, cardHeroImageUrl, matchesCurrentExport, buildFile]);

  const setPreviewFromFile = useCallback((file: File | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }

    if (!file) {
      setPreviewImageUrl(null);
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    previewUrlRef.current = nextUrl;
    setPreviewImageUrl(nextUrl);
  }, []);

  // Pre-render the PNG in the background after the card is ready so Share on
  // iOS Safari can invoke `navigator.share()` synchronously within user activation
  // and mobile visitors can long-press the native <img> preview to save/copy.
  useEffect(() => {
    if (status !== 'ready' || !result) {
      cachedExportRef.current = null;
      setPreviewFromFile(null);
      return;
    }

    const existing = cachedExportRef.current;
    if (existing && matchesCurrentExport(existing)) {
      if (existing.file) {
        if (!previewUrlRef.current) setPreviewFromFile(existing.file);
        return;
      }
      if (existing.pending) {
        let cancelled = false;
        existing.pending
          .then((file) => {
            if (!cancelled) setPreviewFromFile(file);
          })
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      }
    }

    setPreviewFromFile(null);

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      getOrBuildFile()
        .then((file) => {
          if (!cancelled) setPreviewFromFile(file);
        })
        .catch(() => {});
    }, 50);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    status,
    result,
    locale,
    themeId,
    showUsername,
    cardHeroImageUrl,
    matchesCurrentExport,
    getOrBuildFile,
    setPreviewFromFile,
  ]);

  function offerSupport() {
    if (supportPromptShownRef.current) return;
    supportPromptShownRef.current = true;
    setSupportPromptVisible(true);
  }

  async function handleDownload() {
    if (!result || exportState !== 'idle') return;

    setExportState('downloading');
    setActionError(null);
    setNotice(null);

    try {
      const cached = getCachedExportFile();
      const file = cached ?? (await getOrBuildFile());
      triggerDownload(file);
      setNotice(t('actions.downloaded'));
      offerSupport();
    } catch {
      setActionError(t('actions.exportError'));
    } finally {
      setExportState('idle');
    }
  }

  async function handleShare() {
    if (!result || exportState !== 'idle') return;

    setExportState('sharing');
    setActionError(null);
    setNotice(null);

    try {
      const cached = getCachedExportFile();
      const file = cached ?? (await getOrBuildFile());
      const shareData: ShareData = { files: [file], title: 'Sound Capsule' };

      const canShare =
        typeof navigator.share === 'function' &&
        (typeof navigator.canShare !== 'function' || navigator.canShare(shareData));

      if (canShare) {
        try {
          await navigator.share(shareData);
          offerSupport();
          return;
        } catch (shareError) {
          if (shareError instanceof DOMException && shareError.name === 'AbortError') {
            return;
          }
        }
      }

      triggerDownload(file);
      setNotice(t('actions.shareFallback'));
      offerSupport();
    } catch {
      setActionError(t('actions.exportError'));
    } finally {
      setExportState('idle');
    }
  }

  async function handleEmbed() {
    if (!result || exportState !== 'idle') return;

    setExportState('embedding');
    setActionError(null);
    setNotice(null);

    try {
      await copyAsyncText(async () => {
        const cached = getCachedExportFile();
        const file = cached ?? (await getOrBuildFile());
        const dataUrl = await fileToDataUrl(file);
        const alt = escapeHtml(`Sound Capsule — ${resultPeriodLabel}`);
        return `<a href="${SITE_URL}/${locale}" target="_blank" rel="noopener"><img src="${dataUrl}" width="1080" height="1920" alt="${alt}" style="max-width:100%;height:auto" /></a>`;
      });

      setNotice(t('actions.embedCopied'));
    } catch {
      setActionError(t('actions.embedError'));
    } finally {
      setExportState('idle');
    }
  }

  const progress = phase ? describeProgress(phase, t) : null;
  const isBusy = status === 'loading';
  const canExport = Boolean(result) && status === 'ready' && exportState === 'idle';

  const periodOptions: Array<{ kind: PeriodKind; title: string; sub: string }> = [
    { kind: 'week', title: t('period.week'), sub: weekLabel },
    { kind: 'month', title: t('period.month'), sub: monthLabel },
    { kind: 'lastMonth', title: t('period.lastMonth'), sub: lastMonthLabel },
    { kind: 'custom', title: t('period.custom'), sub: customLabel || t('period.customHint') },
  ];

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
      <section className="lg:col-span-7" aria-labelledby="capsule-form-title">
        <form
          id="capsule-form"
          onSubmit={handleSubmit}
          noValidate
          aria-busy={isBusy}
          className="space-y-6 rounded-xl border border-line bg-surface p-6 sm:p-7"
        >
          <div>
            <h1
              id="capsule-form-title"
              className="text-xl font-semibold tracking-tight text-fg sm:text-2xl"
            >
              {t('title')}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{t('subtitle')}</p>
          </div>

          {/* Username */}
          <div>
            <label
              htmlFor="lastfm-username"
              className="block text-[11px] font-medium uppercase tracking-wider text-muted"
            >
              {t('usernameLabel')}
            </label>
            <div className="username-field mt-2 flex items-center overflow-hidden rounded-lg border border-line-strong bg-field transition-colors focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/40">
              <span className="shrink-0 select-none pl-3.5 pr-1 font-mono text-xs text-subtle">
                last.fm/user/
              </span>
              <input
                id="lastfm-username"
                name="username"
                type="text"
                inputMode="text"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={onUsernameChange}
                onPaste={onUsernamePaste}
                onBlur={onUsernameBlur}
                placeholder={t('usernamePlaceholder')}
                aria-describedby="username-hint"
                aria-invalid={error?.code === 'invalid_username' || undefined}
                className="min-w-0 flex-1 bg-transparent py-2.5 pr-3.5 text-base font-medium text-fg placeholder:text-subtle focus:outline-none focus-visible:outline-none sm:text-sm"
                disabled={isBusy}
              />
            </div>
            <p id="username-hint" className="mt-1.5 text-[11px] leading-relaxed text-subtle">
              {t('usernameHint')}
            </p>
          </div>

          {/* Period */}
          <fieldset>
            <legend className="block text-[11px] font-medium uppercase tracking-wider text-muted">
              {t('periodLabel')}
            </legend>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {periodOptions.map((option) => {
                const selected = periodKind === option.kind;
                return (
                  <label
                    key={option.kind}
                    className={`period-card block min-h-11 touch-manipulation cursor-pointer rounded-lg border p-3 transition-colors sm:min-h-0 ${
                      selected
                        ? 'border-accent bg-accent-soft'
                        : 'border-line-strong bg-field hover:border-subtle'
                    }`}
                  >
                    <input
                      type="radio"
                      name="period"
                      value={option.kind}
                      checked={selected}
                      onChange={() => onPeriodChange(option.kind)}
                      className="sr-only"
                      disabled={isBusy}
                    />
                    <span className="block text-xs font-semibold text-fg">{option.title}</span>
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-muted">
                      {option.sub || '—'}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Custom range */}
          {periodKind === 'custom' && (
            <CustomRangeFields
              customStart={customStart}
              customEnd={customEnd}
              minStartDate={userInfo ? formatDateInput(userInfo.registered) : undefined}
              maxDate={now ? formatDateInput(now) : undefined}
              hasLiveIssue={Boolean(liveIssue)}
              noteText={liveIssueText ?? sinceText}
              startLabel={t('custom.start')}
              endLabel={t('custom.end')}
              warningText={t('custom.warning')}
              disabled={isBusy}
              onStartChange={(value) => {
                setCustomStart(value);
                resetErrorOnEdit();
              }}
              onEndChange={(value) => {
                setCustomEnd(value);
                resetErrorOnEdit();
              }}
            />
          )}

          {/* Card customization */}
          <CardCustomization
            title={t('customizeTitle')}
            photoLabel={t('photo.label')}
            photoUploadLabel={t('photo.upload')}
            photoReplaceLabel={t('photo.replace')}
            photoRemoveLabel={t('photo.remove')}
            photoPrivacyLabel={t('photo.privacy')}
            photoErrorText={photoErrorText}
            uploadedPhoto={uploadedPhoto}
            photoBusy={photoBusy}
            isBusy={isBusy}
            themeLabel={t('themeLabel')}
            themeId={themeId}
            showUsernameLabel={t('showUsername')}
            showUsername={showUsername}
            onPhotoSelected={onPhotoSelected}
            onRemovePhoto={removeUploadedPhoto}
            onThemeChange={onThemeChange}
            onShowUsernameChange={setShowUsername}
          />

          {/* Submit + progress + feedback */}
          <div className="space-y-3">
            <button
              type="submit"
              disabled={isBusy}
              className="flex min-h-11 w-full touch-manipulation items-center justify-center gap-2 rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#f47a5e] active:scale-[0.99] active:opacity-90 disabled:cursor-wait disabled:opacity-70"
            >
              {isBusy ? (
                <>
                  <Spinner />
                  <span>{t('generating')}</span>
                </>
              ) : (
                <>
                  <span>{t('generate')}</span>
                  <ArrowIcon />
                </>
              )}
            </button>

            {isBusy && progress && (
              <div className="space-y-3 rounded-lg border border-line bg-field p-4">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                  <span className="font-medium text-fg">{progress.label}</span>
                  {progress.counter && (
                    <span className="font-mono text-[11px] text-muted">{progress.counter}</span>
                  )}
                </div>
                <div
                  role="progressbar"
                  aria-label={progress.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress.percent}
                  className="h-2 w-full overflow-hidden rounded-full bg-line"
                >
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-300"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-[11px] text-subtle">
                    {t('progress.concurrency')}
                  </span>
                  <button
                    type="button"
                    onClick={onCancel}
                    className="min-h-10 touch-manipulation rounded-md border border-line-strong bg-[#1f1f23] px-3 py-1.5 text-xs font-medium text-fg transition-colors hover:border-subtle active:scale-[0.98] sm:min-h-0"
                  >
                    {t('progress.cancel')}
                  </button>
                </div>
              </div>
            )}

            {error && !isBusy && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-warn-line bg-warn-bg px-3 py-2.5 text-xs leading-relaxed text-fg"
              >
                <span className="mt-px font-mono text-sm font-bold text-accent">!</span>
                <p>{translateError(error)}</p>
              </div>
            )}

            {notice && (
              <p role="status" className="text-xs text-muted">
                {notice}
              </p>
            )}
          </div>

          <p className="border-t border-line pt-4 font-mono text-[11px] leading-relaxed text-subtle">
            {t('privacy')}
          </p>
        </form>
      </section>

      <PreviewPanel
        previewRef={previewRef}
        isBusy={isBusy}
        canExport={canExport}
        exportState={exportState}
        result={result}
        previewImageUrl={previewImageUrl}
        resultPeriodLabel={resultPeriodLabel}
        cardHeroImageUrl={cardHeroImageUrl}
        cardTheme={cardTheme}
        showUsername={showUsername}
        actionError={actionError}
        supportPromptVisible={supportPromptVisible}
        support={support}
        estimateOpen={estimateOpen}
        estimateRef={estimateRef}
        copy={{
          previewTitle: t('preview.title'),
          dimensions: t('preview.dimensions'),
          emptyTitle: t('preview.emptyTitle'),
          emptyHint: t('preview.emptyHint'),
          download: t('actions.download'),
          exporting: t('actions.exporting'),
          share: t('actions.share'),
          embed: t('actions.embed'),
          embedding: t('actions.embedding'),
          embedHelp: t('actions.embedHelp'),
          supportPrompt: t('supportPrompt'),
          supportDismiss: t('supportDismiss'),
          estimateShort: t('estimate.short'),
          estimateLabel: t('estimate.label'),
          estimateTooltip: t('estimate.tooltip'),
          estimateDetails: result
            ? t('estimate.details', {
                known: result.data.estimate.knownTracks,
                fallback: result.data.estimate.fallbackTracks,
              })
            : null,
        }}
        onDownload={handleDownload}
        onShare={handleShare}
        onEmbed={handleEmbed}
        onDismissSupport={() => setSupportPromptVisible(false)}
        onEstimateToggle={setEstimateOpen}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Progress narration                                                         */
/* -------------------------------------------------------------------------- */

type Translator = ReturnType<typeof useTranslations>;

function describeProgress(
  phase: UiPhase,
  t: Translator,
): { label: string; counter: string; percent: number } {
  switch (phase.phase) {
    case 'user':
      return { label: t('progress.user'), counter: '', percent: 6 };
    case 'pages': {
      const ratio = phase.totalPages > 0 ? phase.completed / phase.totalPages : 0;
      const pageCounter = t('progress.pageCounter', {
        page: phase.completed,
        totalPages: phase.totalPages,
      });
      const tracksCounter = t('progress.tracksCounter', { count: phase.tracksFetched });
      return {
        label: t('progress.pages'),
        counter: `${pageCounter} · ${tracksCounter}`,
        percent: Math.round(8 + 58 * Math.min(1, ratio)),
      };
    }
    case 'durations': {
      const ratio = phase.total > 0 ? phase.completed / phase.total : 1;
      return {
        label: t('progress.durations'),
        counter: t('progress.durationsCounter', {
          done: phase.completed,
          total: phase.total,
        }),
        percent: Math.round(68 + 28 * Math.min(1, ratio)),
      };
    }
    case 'preparing':
      return { label: t('progress.preparing'), counter: '', percent: 97 };
  }
}
