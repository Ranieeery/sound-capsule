import type { MetadataRoute } from 'next';
import { intlLocales, locales } from '@/lib/locales';
import { SITE_URL } from '@/lib/site';

const languageAlternates = Object.fromEntries([
  ...locales.map((locale) => [intlLocales[locale], `${SITE_URL}/${locale}`]),
  ['x-default', `${SITE_URL}/pt`],
]);

const wrappedLanguageAlternates = Object.fromEntries([
  ...locales.map((locale) => [intlLocales[locale], `${SITE_URL}/${locale}/wrapped`]),
  ['x-default', `${SITE_URL}/pt/wrapped`],
]);

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  return [
    ...locales.map((locale) => ({
      url: `${SITE_URL}/${locale}`,
      lastModified,
      changeFrequency: 'monthly' as const,
      priority: locale === 'pt' ? 1 : 0.8,
      alternates: { languages: languageAlternates },
    })),
    ...locales.map((locale) => ({
      url: `${SITE_URL}/${locale}/wrapped`,
      lastModified,
      changeFrequency: 'yearly' as const,
      priority: locale === 'pt' ? 0.7 : 0.6,
      alternates: { languages: wrappedLanguageAlternates },
    })),
  ];
}
