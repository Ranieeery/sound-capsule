export interface SupportLink {
  href: string;
  label: string;
  kind: 'livepix' | 'kofi';
}

/** Brazilian Portuguese gets the Pix option; every other locale uses Ko-fi. */
export function getSupportLink(locale: string): SupportLink {
  if (locale === 'pt') {
    return {
      href: 'https://livepix.gg/ranieeery',
      label: 'Apoie com Pix',
      kind: 'livepix',
    };
  }

  return {
    href: 'https://ko-fi.com/raniery',
    label: 'Ko-fi',
    kind: 'kofi',
  };
}
