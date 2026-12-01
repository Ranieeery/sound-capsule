import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { Geist, Geist_Mono } from 'next/font/google';
import { notFound } from 'next/navigation';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { locales, type Locale } from '@/lib/locales';
import { SITE_URL } from '@/lib/site';
import '../globals.css';

const geistSans = Geist({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  display: 'swap',
  variable: '--font-geist-sans',
});

const geistMono = Geist_Mono({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  display: 'swap',
  variable: '--font-geist-mono',
});

// Load heavy CJK webfonts only on CJK locales so non-CJK visitors do not
// download ~300 KB of @font-face declarations in the render-blocking layout.css.
const cjkFontStylesheet: Partial<Record<Locale, string>> = {
  ja: 'https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;600;700&display=swap',
  ko: 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700&display=swap',
  zh: 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;600;700&display=swap',
};

const htmlLang: Record<Locale, string> = {
  pt: 'pt-BR',
  en: 'en',
  es: 'es',
  fr: 'fr',
  de: 'de',
  it: 'it',
  ja: 'ja',
  ko: 'ko',
  zh: 'zh-CN',
  ru: 'ru',
  pl: 'pl',
};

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

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};

  const t = await getTranslations({ locale, namespace: 'Metadata' });
  const ogImage = {
    url: `/og/${locale}.png`,
    width: 1200,
    height: 630,
    alt: t('ogTitle'),
  };

  return {
    metadataBase: new URL(SITE_URL),
    title: t('title'),
    description: t('description'),
    applicationName: 'Sound Capsule',
    openGraph: {
      title: t('ogTitle'),
      description: t('ogDescription'),
      type: 'website',
      locale: openGraphLocales[locale as Locale],
      siteName: 'Sound Capsule',
      url: `${SITE_URL}/${locale}`,
      images: [ogImage],
    },
    twitter: {
      card: 'summary_large_image',
      title: t('ogTitle'),
      description: t('ogDescription'),
      images: [ogImage.url],
    },
    alternates: {
      canonical: `/${locale}`,
      languages: {
        'pt-BR': '/pt',
        en: '/en',
        es: '/es',
        fr: '/fr',
        de: '/de',
        it: '/it',
        ja: '/ja',
        ko: '/ko',
        'zh-CN': '/zh',
        ru: '/ru',
        pl: '/pl',
        'x-default': '/pt',
      },
    },
  };
}

export const viewport: Viewport = {
  themeColor: '#0f0f10',
  colorScheme: 'dark',
  viewportFit: 'cover',
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  setRequestLocale(locale);
  const messages = await getMessages();
  // The /_vercel/* endpoints only exist on Vercel; keep local dev free of 404s.
  const observabilityEnabled = process.env.VERCEL === '1';
  const cjkHref = cjkFontStylesheet[locale as Locale];

  return (
    <html
      lang={htmlLang[locale as Locale]}
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      {cjkHref && (
        <head>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="stylesheet" href={cjkHref} />
        </head>
      )}
      <body className="min-h-dvh bg-ink font-sans text-fg antialiased">
        <NextIntlClientProvider messages={messages}>{children}</NextIntlClientProvider>
        {observabilityEnabled && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </body>
    </html>
  );
}
