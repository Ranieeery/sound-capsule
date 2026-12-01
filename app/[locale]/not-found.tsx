import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { BackgroundCanvas } from '@/components/BackgroundCanvas';
import { BrandMark } from '@/components/BrandMark';
import { SiteFooter } from '@/components/SiteFooter';
import { SiteHeader } from '@/components/SiteHeader';

export default async function NotFoundPage() {
  const t = await getTranslations('NotFound');

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-ink">
      <BackgroundCanvas />
      <div className="relative z-10 flex min-h-dvh flex-col">
        <SiteHeader />
        <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-16 sm:px-8">
          <div className="w-full max-w-md rounded-xl border border-line bg-surface p-7 text-center">
            <div className="mx-auto flex w-fit items-center justify-center">
              <BrandMark size={44} />
            </div>
            <p className="mt-4 font-mono text-xs uppercase tracking-widest text-accent">404</p>
            <h1 className="mt-2 text-xl font-semibold tracking-tight text-fg">{t('title')}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">{t('description')}</p>
            <Link
              href="/"
              className="mt-6 inline-flex min-h-11 touch-manipulation items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-[#111113] transition-colors hover:bg-[#f47a5e] active:scale-[0.98]"
            >
              {t('backHome')}
            </Link>
          </div>
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}
