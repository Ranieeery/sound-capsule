'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { isWrappedSeason, resolveWrappedWindow } from '@/lib/wrapped';
import {
  getWrappedSession,
  patchWrappedSession,
  subscribeToWrappedSession,
} from '@/lib/wrappedSession';
import './wrapped/wrapped.css';

const WAVE_HEIGHTS = ['38%', '72%', '100%', '54%', '88%', '64%', '42%'];

export function WrappedBanner() {
  const t = useTranslations('Wrapped.banner');
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(() => getWrappedSession().bannerDismissed);

  useEffect(() => {
    setMounted(true);
    setBannerDismissed(getWrappedSession().bannerDismissed);
    return subscribeToWrappedSession(() => {
      setBannerDismissed(getWrappedSession().bannerDismissed);
    });
  }, []);

  if (!mounted) return null;

  const now = new Date();
  if (!isWrappedSeason(now)) return null;

  const win = resolveWrappedWindow(now);
  const openWrapped = () => {
    router.push('/wrapped');
  };

  if (bannerDismissed) {
    return (
      <button type="button" className="wrapped-reopen" onClick={openWrapped}>
        <span className="dot" aria-hidden="true" />
        <span>{t('reopen', { year: win.year })}</span>
      </button>
    );
  }

  return (
    <section className="wrapped-banner" aria-label={t('eyebrow', { year: win.year })}>
      <button
        type="button"
        className="wrapped-banner-close"
        onClick={() => patchWrappedSession({ bannerDismissed: true })}
        aria-label={t('dismiss')}
        title={t('dismiss')}
      >
        ×
      </button>

      <div>
        <span className="wrapped-banner-eyebrow">
          <span className="dot" aria-hidden="true" />
          {t('eyebrow', { year: win.year })}
        </span>
        <h2 className="wrapped-banner-title">
          {win.isClosedYear ? t('titleClosed', { year: win.year }) : t('titleOngoing')}
        </h2>
        <p className="wrapped-banner-sub">{t('subtitle', { year: win.year })}</p>
        <div className="wrapped-banner-actions">
          <button type="button" className="wrapped-btn-primary" onClick={openWrapped}>
            <span>{t('cta')}</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      <div className="wrapped-banner-art" data-year={String(win.year)} aria-hidden="true">
        <div className="wrapped-art-card wrapped-art-back">
          <small>{t('cardArtist')}</small>
          <div>
            <div className="art-big">#1</div>
            <small style={{ marginTop: 4, display: 'block', color: '#f4f4f5' }}>
              {t('cardYearLabel')}
            </small>
          </div>
        </div>

        <div className="wrapped-art-card wrapped-art-mid">
          <small>{win.year}</small>
          <div className="art-mono">9:16</div>
        </div>

        <div className="wrapped-art-card wrapped-art-front">
          <small>{t('cardScrobbles', { year: win.year })}</small>
          <div>
            <div className="art-big">{win.year}</div>
            <div className="wrapped-art-wave">
              {WAVE_HEIGHTS.map((height, idx) => (
                <i key={idx} style={{ height }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
