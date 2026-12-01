'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { BrandMark } from '@/components/BrandMark';

export default function LocaleErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('ErrorPage');

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-ink px-5 py-16 sm:px-8">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-7 text-center">
        <div className="mx-auto flex w-fit items-center justify-center">
          <BrandMark size={44} />
        </div>
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-fg">{t('title')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t('description')}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex min-h-11 touch-manipulation items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#f47a5e] active:scale-[0.98]"
        >
          {t('retry')}
        </button>
      </div>
    </div>
  );
}
