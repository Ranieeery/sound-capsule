import { getLocale, getTranslations } from 'next-intl/server';
import { getSupportLink } from '@/lib/support';

export async function SiteFooter() {
  const t = await getTranslations('Footer');
  const locale = await getLocale();
  const support = getSupportLink(locale);

  return (
    <footer className="mt-4 border-t border-line/80">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] text-[13px] leading-relaxed text-muted sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-2">
          <p>{t('note')}</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p>
              {t('creditPrefix')}{' '}
              <a
                href="https://github.com/Ranieeery"
                target="_blank"
                rel="noreferrer"
                className="text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
              >
                Ranieeery
              </a>
            </p>
            <a
              href={support.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-10 touch-manipulation items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent sm:min-h-0 sm:px-2.5 sm:py-1"
            >
              <SupportIcon />
              {support.label}
            </a>
          </div>
          <p className="max-w-2xl text-[11px] leading-relaxed text-muted">
            {t('supportNote')}
          </p>
        </div>
        <div className="flex flex-col gap-1 sm:items-end">
          <a
            href="https://www.last.fm"
            target="_blank"
            rel="noreferrer"
            className="w-fit text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            {t('poweredBy')}
          </a>
          <p>{t('disclaimer')}</p>
        </div>
      </div>
    </footer>
  );
}

function SupportIcon() {
  return (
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
  );
}
