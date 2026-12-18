'use client';

import { type FormEvent, useState } from 'react';
import { useTranslations } from 'next-intl';
import { isValidLastfmUsername } from '@/lib/lastfmClient';
import { normalizeLastfmUsernameInput } from '@/lib/username';

export interface WrappedLoadingProgress {
  phase: 'user' | 'charts' | 'months' | 'durations' | 'images';
  done?: number;
  total?: number;
  retryAfterSeconds?: number;
  pct: number;
}

interface WrappedPromptViewProps {
  year: number;
  initialUsername: string;
  onSubmit: (username: string) => void;
}

export function WrappedPromptView({ year, initialUsername, onSubmit }: WrappedPromptViewProps) {
  const t = useTranslations('Wrapped.prompt');
  const tHome = useTranslations('Home');
  const [input, setInput] = useState(initialUsername);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = normalizeLastfmUsernameInput(input);
    if (!isValidLastfmUsername(cleaned)) {
      setValidationError(tHome('errors.invalid_username'));
      return;
    }
    setValidationError(null);
    onSubmit(cleaned);
  };

  return (
    <div className="state-panel" data-state="prompt">
      <div className="s-eyebrow">{t('eyebrow', { year })}</div>

      <div className="state-main">
        <h1 className="s-title">{t('title')}</h1>
        <p className="s-sub">{t('subtitle', { year })}</p>

        <form className="state-form" onSubmit={handleSubmit} noValidate>
          <input
            type="text"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (validationError) setValidationError(null);
            }}
            placeholder={tHome('usernamePlaceholder')}
            aria-label={tHome('usernamePlaceholder')}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            className="min-h-[42px] w-full rounded-[9px] border border-[#2e2e32] bg-[#111113] px-3.5 font-mono text-sm text-[#f4f4f5] placeholder:text-[#8e8e98] focus:border-[#f06848] focus:outline-none"
          />
          {validationError ? (
            <p className="state-error-msg" role="alert">
              {validationError}
            </p>
          ) : null}
          <button type="submit" className="wrapped-btn-primary">
            {t('cta')}
          </button>
        </form>
      </div>

      <div className="slide-footer">
        <span className="s-label">{t('foot')}</span>
      </div>
    </div>
  );
}

interface WrappedLoadingViewProps {
  year: number;
  username: string;
  rangeLabel: string;
  progress: WrappedLoadingProgress;
  onCancel: () => void;
}

export function WrappedLoadingView({
  year,
  username,
  rangeLabel,
  progress,
  onCancel,
}: WrappedLoadingViewProps) {
  const t = useTranslations('Wrapped.loading');
  const clampedPct = Math.max(0, Math.min(100, Math.round(progress.pct)));

  let statusText = t('user');
  let detailText = t('userDetail');

  if (progress.retryAfterSeconds != null) {
    statusText = t('rateLimit', { seconds: progress.retryAfterSeconds });
    detailText = t('rateLimitWarn');
  } else if (progress.phase === 'charts') {
    statusText = t('charts');
    detailText = t('chartsDetail', { done: progress.done ?? 0, total: progress.total ?? 0 });
  } else if (progress.phase === 'months') {
    statusText = t('months');
    detailText = t('monthsDetail', { done: progress.done ?? 0, total: progress.total ?? 0 });
  } else if (progress.phase === 'durations') {
    statusText = t('durations');
    detailText = t('durationsDetail', {
      done: progress.done ?? 0,
      total: progress.total ?? 0,
    });
  } else if (progress.phase === 'images') {
    statusText = t('images');
    detailText = t('imagesDetail');
  }

  return (
    <div className="state-panel" data-state="loading">
      <div className="s-eyebrow">{t('eyebrow', { year })}</div>

      <div className="state-main">
        <div className="loading-rings" aria-hidden="true">
          <span />
          <span />
          <b>{clampedPct}%</b>
        </div>

        <h1 className="s-title" style={{ textAlign: 'center', marginTop: 0 }}>
          {t('title')}
        </h1>
        <p className="s-sub" style={{ textAlign: 'center', marginTop: 0 }}>
          {t('subtitle', { range: rangeLabel, username })}
        </p>

        <div
          className="loading-bar"
          role="progressbar"
          aria-valuenow={clampedPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <i style={{ width: `${Math.max(4, clampedPct)}%` }} />
        </div>

        <div className="loading-status" aria-live="polite">
          {statusText}
        </div>
        <div className="loading-detail">{detailText}</div>

        {progress.retryAfterSeconds != null ? (
          <div className="loading-warn">{t('rateLimitWarn')}</div>
        ) : null}

        <button type="button" className="state-btn-ghost" onClick={onCancel}>
          {t('cancel')}
        </button>
      </div>

      <div className="slide-footer">
        <span className="s-label">{t('foot')}</span>
      </div>
    </div>
  );
}

const KNOWN_ERROR_KEYS = new Set([
  'invalid_username',
  'invalid_user',
  'private',
  'no_scrobbles',
  'rate_limit',
  'network',
  'missing_api_key',
  'server_error',
]);

interface WrappedErrorViewProps {
  code: string;
  onRetry: () => void;
  onBackHome: () => void;
}

export function WrappedErrorView({ code, onRetry, onBackHome }: WrappedErrorViewProps) {
  const t = useTranslations('Wrapped.error');
  const tHomeErrors = useTranslations('Home.errors');

  const title =
    code === 'private'
      ? t('privateTitle')
      : code === 'no_scrobbles'
        ? t('emptyTitle')
        : code === 'rate_limit'
          ? t('rateLimitTitle')
          : t('genericTitle');

  const errorKey = KNOWN_ERROR_KEYS.has(code) ? code : 'unknown';
  const message = tHomeErrors(errorKey as 'unknown');

  return (
    <div className="state-panel" data-state="error">
      <div className="s-eyebrow">{t('eyebrow')}</div>

      <div className="state-main">
        <h1 className="s-title">{title}</h1>
        <div className="error-box" role="alert">
          {message}
        </div>
        <div className="state-form">
          <button type="button" className="wrapped-btn-primary" onClick={onRetry}>
            {t('retry')}
          </button>
          <button type="button" className="state-btn-ghost" onClick={onBackHome}>
            {t('back')}
          </button>
        </div>
      </div>

      <div className="slide-footer">
        <span className="s-label">{t('foot')}</span>
      </div>
    </div>
  );
}
