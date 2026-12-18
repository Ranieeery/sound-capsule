import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { WrappedExperience } from '@/components/WrappedExperience';
import { intlLocales, isLocale, locales, type Locale } from '@/lib/locales';
import { SITE_URL } from '@/lib/site';
import { getWrappedTargetYear } from '@/lib/wrapped';

const openGraphLocales: Record<Locale, string> = {
  pt: 'pt_BR',
  en: 'en_US',
  es: 'es_ES',
  fr: 'fr_FR',
  de: 'de_DE',
  it: 'it_IT',
  ja: 'ja_JP',
  ko: 'ko_KR',
  zh: 'zh_CN',
  ru: 'ru_RU',
  pl: 'pl_PL',
};

const wrappedLanguageAlternates = Object.fromEntries([
  ...locales.map((locale) => [intlLocales[locale], `/${locale}/wrapped`]),
  ['x-default', '/pt/wrapped'],
]);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};

  const t = await getTranslations({ locale, namespace: 'Metadata' });
  const year = getWrappedTargetYear();
  const wrappedTitle = t('wrappedTitle', { year });
  const wrappedDescription = t('wrappedDescription');
  const ogImage = {
    url: `/og/${locale}.png`,
    width: 1200,
    height: 630,
    alt: wrappedTitle,
  };

  return {
    title: wrappedTitle,
    description: wrappedDescription,
    alternates: {
      canonical: `/${locale}/wrapped`,
      languages: wrappedLanguageAlternates,
    },
    openGraph: {
      title: wrappedTitle,
      description: wrappedDescription,
      type: 'website',
      locale: openGraphLocales[locale],
      siteName: 'Sound Capsule',
      url: `${SITE_URL}/${locale}/wrapped`,
      images: [ogImage],
    },
    twitter: {
      card: 'summary_large_image',
      title: wrappedTitle,
      description: wrappedDescription,
      images: [ogImage.url],
    },
  };
}

export default async function WrappedPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);

  return <WrappedExperience />;
}
