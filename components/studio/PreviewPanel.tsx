'use client';

import { useEffect, useRef, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import {
  CARD_EXPORT_HEIGHT,
  CARD_EXPORT_WIDTH,
  CARD_HEIGHT,
  CARD_WIDTH,
  CapsuleCard,
} from '@/components/CapsuleCard';
import type { CardTheme } from '@/lib/cardThemes';
import { SITE_HOST } from '@/lib/site';
import type { StudioResultState } from '@/lib/studioSession';
import type { SupportLink } from '@/lib/support';
import {
  ArrowIcon,
  CodeIcon,
  DownloadIcon,
  ShareIcon,
  Spinner,
  SupportIcon,
} from './StudioIcons';

export type ExportState = 'idle' | 'downloading' | 'sharing' | 'embedding';

interface PreviewPanelProps {
  previewRef: React.RefObject<HTMLElement | null>;
  isBusy: boolean;
  canExport: boolean;
  exportState: ExportState;
  result: StudioResultState | null;
  previewImageUrl: string | null;
  resultPeriodLabel: string;
  cardHeroImageUrl: string | null;
  cardTheme: CardTheme;
  showUsername: boolean;
  actionError: string | null;
  supportPromptVisible: boolean;
  support: SupportLink;
  estimateOpen: boolean;
  estimateRef: React.RefObject<HTMLDetailsElement | null>;
  copy: {
    previewTitle: string;
    dimensions: string;
    emptyTitle: string;
    emptyHint: string;
    download: string;
    exporting: string;
    share: string;
    embed: string;
    embedding: string;
    embedHelp: string;
    supportPrompt: string;
    supportDismiss: string;
    estimateShort: string;
    estimateLabel: string;
    estimateTooltip: string;
    estimateDetails: string | null;
  };
  onDownload: () => void;
  onShare: () => void;
  onEmbed: () => void;
  onDismissSupport: () => void;
  onEstimateToggle: (open: boolean) => void;
}

export function PreviewPanel({
  previewRef,
  isBusy,
  canExport,
  exportState,
  result,
  previewImageUrl,
  resultPeriodLabel,
  cardHeroImageUrl,
  cardTheme,
  showUsername,
  actionError,
  supportPromptVisible,
  support,
  estimateOpen,
  estimateRef,
  copy,
  onDownload,
  onShare,
  onEmbed,
  onDismissSupport,
  onEstimateToggle,
}: PreviewPanelProps) {
  return (
    <aside
      ref={previewRef}
      className="flex scroll-mt-6 flex-col items-center gap-4 lg:col-span-5"
      aria-label={copy.previewTitle}
    >
      <div className="flex w-full max-w-[320px] items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
          {copy.previewTitle}
        </span>
        <span className="font-mono text-[11px] text-subtle">{copy.dimensions}</span>
      </div>

      {result && !isBusy && (
        <p className="w-full max-w-[320px] truncate font-mono text-[11px] text-subtle">
          @{result.data.user.username} · {resultPeriodLabel}
        </p>
      )}

      <PreviewShell>
        {(scale) =>
          isBusy ? (
            <PreviewSkeleton />
          ) : result && previewImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- native <img> enables long-press Save/Copy on iOS & Android.
            <img
              src={previewImageUrl}
              alt={`Sound Capsule — ${resultPeriodLabel}`}
              className="block h-full w-full object-contain"
              style={{ WebkitTouchCallout: 'default' }}
            />
          ) : result ? (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: CARD_WIDTH,
                height: CARD_HEIGHT,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }}
            >
              <CapsuleCard
                periodLabel={resultPeriodLabel}
                topArtists={result.data.topArtists}
                topTracks={result.data.topTracks}
                minutes={result.data.estimate.minutes}
                heroImageUrl={cardHeroImageUrl}
                coverArtist={result.data.coverArtist}
                username={result.data.user.username}
                theme={cardTheme}
                showUsername={showUsername}
                siteHost={SITE_HOST}
              />
            </div>
          ) : (
            <EmptyPreview scale={scale} title={copy.emptyTitle} hint={copy.emptyHint} />
          )
        }
      </PreviewShell>

      <div className="grid w-full max-w-[320px] grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onDownload}
          disabled={!canExport}
          className="flex min-h-11 touch-manipulation items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2.5 text-xs font-semibold text-[#111113] transition-opacity hover:bg-[#f47a5e] active:scale-[0.98] active:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0"
        >
          {exportState === 'downloading' ? <Spinner /> : <DownloadIcon />}
          <span>{exportState === 'downloading' ? copy.exporting : copy.download}</span>
        </button>

        <button
          type="button"
          onClick={onShare}
          disabled={!canExport}
          className="flex min-h-11 touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-[#1f1f23] px-3 py-2.5 text-xs font-medium text-fg transition-colors hover:border-subtle active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0"
        >
          {exportState === 'sharing' ? <Spinner /> : <ShareIcon />}
          <span>{copy.share}</span>
        </button>
      </div>

      <button
        type="button"
        onClick={onEmbed}
        disabled={!canExport}
        className="flex min-h-11 w-full max-w-[320px] touch-manipulation items-center justify-center gap-1.5 rounded-lg border border-line bg-transparent px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-line-strong hover:text-fg active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0"
      >
        {exportState === 'embedding' ? <Spinner /> : <CodeIcon />}
        <span>{exportState === 'embedding' ? copy.embedding : copy.embed}</span>
      </button>
      <p className="w-full max-w-[320px] text-[11px] leading-relaxed text-subtle">
        {copy.embedHelp}
      </p>

      {actionError && (
        <p role="alert" className="w-full max-w-[320px] text-xs text-accent">
          {actionError}
        </p>
      )}

      {supportPromptVisible && (
        <div
          role="status"
          className="w-full max-w-[320px] rounded-lg border border-line bg-surface p-3 text-xs leading-relaxed text-muted"
        >
          <div className="flex items-start gap-2">
            <SupportIcon />
            <p className="flex-1">{copy.supportPrompt}</p>
            <button
              type="button"
              onClick={onDismissSupport}
              aria-label={copy.supportDismiss}
              className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 touch-manipulation cursor-pointer items-center justify-center rounded text-subtle transition-colors hover:text-fg sm:-mr-1 sm:-mt-1 sm:h-7 sm:w-7"
            >
              ×
            </button>
          </div>
          <a
            href={support.href}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex min-h-10 touch-manipulation items-center gap-1 font-medium text-accent underline-offset-2 transition-colors hover:text-fg hover:underline sm:min-h-0"
          >
            {support.label}
            <ArrowIcon />
          </a>
        </div>
      )}

      <details
        ref={estimateRef}
        open={estimateOpen}
        onToggle={(event) => onEstimateToggle(event.currentTarget.open)}
        className="group relative w-full max-w-[320px] text-[13px] text-muted"
      >
        <summary className="flex min-h-10 cursor-pointer touch-manipulation list-none items-start gap-2 rounded-md py-1 text-left transition-colors hover:text-fg sm:min-h-0 sm:py-0 [&::-webkit-details-marker]:hidden">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line-strong font-mono text-[11px] leading-none text-muted">
            i
          </span>
          <span>{copy.estimateShort}</span>
        </summary>
        <div className="absolute bottom-full left-0 z-20 mb-2 w-full rounded-lg border border-line-strong bg-field p-3 text-xs leading-relaxed text-muted">
          <p className="font-medium text-fg">{copy.estimateLabel}</p>
          <p className="mt-1">{copy.estimateTooltip}</p>
          {copy.estimateDetails && (
            <p className="mt-2 font-mono text-[11px] text-subtle">{copy.estimateDetails}</p>
          )}
        </div>
      </details>

      <p className="w-full max-w-[320px] font-mono text-[11px] text-subtle">
        {CARD_EXPORT_WIDTH}×{CARD_EXPORT_HEIGHT} px PNG
      </p>
    </aside>
  );
}

function PreviewShell({ children }: { children: (scale: number) => React.ReactNode }) {
  const shellRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.625);

  useEffect(() => {
    const element = shellRef.current;
    if (!element) return;

    const update = () => setScale(element.clientWidth / CARD_WIDTH);
    update();

    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={shellRef}
      className="relative w-full max-w-[320px] overflow-hidden rounded-xl border border-line bg-surface"
      style={{ position: 'relative', overflow: 'hidden', aspectRatio: '9 / 16' }}
    >
      {children(scale)}
    </div>
  );
}

function EmptyPreview({
  scale,
  title,
  hint,
}: {
  scale: number;
  title: string;
  hint: string;
}) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        transform: `scale(${scale})`,
        transformOrigin: 'top left',
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: '#18181b',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          padding: 48,
          textAlign: 'center',
        }}
      >
        <BrandMark size={76} surface="#212121" border="#343438" />
        <p style={{ fontSize: 22, fontWeight: 600, color: '#f4f4f5', margin: 0 }}>{title}</p>
        <p style={{ fontSize: 14, lineHeight: 1.5, color: '#a1a1aa', margin: 0, maxWidth: 260 }}>
          {hint}
        </p>
      </div>
    </div>
  );
}

function PreviewSkeleton() {
  return (
    <div className="absolute inset-0 flex flex-col bg-[#1b1b1d]" aria-hidden="true">
      <div className="skeleton-pulse h-[30%] w-full bg-line" />
      <div className="flex flex-1 flex-col justify-between bg-panel p-4">
        <div className="flex items-center justify-between">
          <div className="skeleton-pulse h-2.5 w-24 rounded bg-[#2c2c30]" />
          <div className="skeleton-pulse h-2.5 w-14 rounded bg-[#2c2c30]" />
        </div>
        <div className="space-y-2">
          <div className="skeleton-pulse h-4 w-40 rounded bg-[#2c2c30]" />
          <div className="skeleton-pulse h-4 w-28 rounded bg-[#2c2c30]" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          {[0, 1].map((column) => (
            <div key={column} className="space-y-2">
              <div className="skeleton-pulse h-2 w-14 rounded bg-[#2c2c30]" />
              {[0, 1, 2, 3, 4].map((row) => (
                <div
                  key={row}
                  className="skeleton-pulse h-2.5 rounded bg-[#2c2c30]"
                  style={{ width: `${[92, 78, 86, 68, 80][row]}%` }}
                />
              ))}
            </div>
          ))}
        </div>
        <div className="space-y-1.5 border-t border-line pt-3">
          <div className="skeleton-pulse h-2 w-16 rounded bg-[#2c2c30]" />
          <div className="skeleton-pulse h-5 w-32 rounded bg-[#2c2c30]" />
        </div>
      </div>
    </div>
  );
}
