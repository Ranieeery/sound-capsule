import type { ArtistCount, TrackCount } from '@/lib/aggregate';
import type { CardTheme } from '@/lib/cardThemes';
import { drawFallbackHero, FALLBACK_FONT_FAMILY } from '@/lib/fallbackHero';

const CARD_WIDTH = 432;
const CARD_HEIGHT = 768;
const CARD_HERO_HEIGHT = CARD_HEIGHT * 0.3;
const CARD_EXPORT_WIDTH = 1080;
const CARD_EXPORT_HEIGHT = 1920;
/** 432 × 2.5 = 1080 and 768 × 2.5 = 1920. */
const PIXEL_RATIO = CARD_EXPORT_WIDTH / CARD_WIDTH;

const MONO_FALLBACK_STACK = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export interface CardExportData {
  periodLabel: string;
  title: string;
  topArtistsHeading: string;
  topTracksHeading: string;
  timeListenedHeading: string;
  minutesText: string;
  topArtists: readonly ArtistCount[];
  topTracks: readonly TrackCount[];
  heroImageUrl: string | null;
  coverArtist: string;
  username: string;
  theme: CardTheme;
  showUsername: boolean;
  siteHost: string;
}

export interface CoverCrop {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Computes a centered `object-fit: cover` crop rectangle. */
export function computeCoverCrop(
  srcWidth: number,
  srcHeight: number,
  destWidth: number,
  destHeight: number,
): CoverCrop {
  if (srcWidth <= 0 || srcHeight <= 0 || destWidth <= 0 || destHeight <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(0, srcWidth), sh: Math.max(0, srcHeight) };
  }

  const srcRatio = srcWidth / srcHeight;
  const destRatio = destWidth / destHeight;

  if (srcRatio > destRatio) {
    const sw = srcHeight * destRatio;
    return { sx: (srcWidth - sw) / 2, sy: 0, sw, sh: srcHeight };
  }

  const sh = srcWidth / destRatio;
  return { sx: 0, sy: (srcHeight - sh) / 2, sw: srcWidth, sh };
}

/** Truncates `text` with `…` so its measured width fits within `maxWidth`. */
export function truncateText(
  measureWidth: (text: string) => number,
  text: string,
  maxWidth: number,
): string {
  if (!text) return '';
  if (maxWidth <= 0) return '…';
  if (measureWidth(text) <= maxWidth) return text;

  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  let best = 0;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${chars.slice(0, mid).join('')}…`;
    if (measureWidth(candidate) <= maxWidth) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return `${chars.slice(0, best).join('')}…`;
}

/**
 * Wraps `text` across up to `maxLines` lines, breaking long unspaced tokens
 * (such as CJK titles) by character and clamping overflow with `…`.
 */
export function wrapText(
  measureWidth: (text: string) => number,
  text: string,
  maxWidth: number,
  maxLines = 3,
): string[] {
  const normalized = text.trim();
  if (!normalized || maxLines <= 0) return [];
  if (maxWidth <= 0) return ['…'];

  const lines: string[] = [];
  let currentLine = '';

  const pushOversizedToken = (token: string) => {
    let chunk = '';
    for (const char of Array.from(token)) {
      const next = `${chunk}${char}`;
      if (chunk && measureWidth(next) > maxWidth) {
        lines.push(chunk);
        chunk = char;
      } else {
        chunk = next;
      }
    }
    currentLine = chunk;
  };

  for (const token of normalized.split(/\s+/)) {
    const candidate = currentLine ? `${currentLine} ${token}` : token;
    if (measureWidth(candidate) <= maxWidth) {
      currentLine = candidate;
      continue;
    }

    if (currentLine) {
      lines.push(currentLine);
      currentLine = '';
    }

    if (measureWidth(token) <= maxWidth) {
      currentLine = token;
    } else {
      pushOversizedToken(token);
    }
  }

  if (currentLine) {
    lines.push(currentLine);
  }

  if (lines.length <= maxLines) {
    return lines;
  }

  const clamped = lines.slice(0, maxLines);
  const overflow = lines.slice(maxLines - 1).join(' ');
  clamped[maxLines - 1] = truncateText(measureWidth, overflow, maxWidth);
  return clamped;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: string): void {
  const target = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in target) {
    target.letterSpacing = value;
  }
}

function resolveCardFonts(): { sansFont: string; monoFont: string } {
  const rootStyle = window.getComputedStyle(document.documentElement);
  const geistSans = rootStyle.getPropertyValue('--font-geist-sans').trim();
  const geistMono = rootStyle.getPropertyValue('--font-geist-mono').trim();

  const sansFont =
    geistSans && !geistSans.includes('var(')
      ? `${geistSans}, ${FALLBACK_FONT_FAMILY}`
      : FALLBACK_FONT_FAMILY;

  const monoFont =
    geistMono && !geistMono.includes('var(')
      ? `${geistMono}, ${MONO_FALLBACK_STACK}`
      : MONO_FALLBACK_STACK;

  return { sansFont, monoFont };
}

async function ensureFontsReady(sansFont: string, monoFont: string): Promise<void> {
  if (!document.fonts) return;

  await Promise.allSettled([
    document.fonts.load(`400 12.5px ${monoFont}`),
    document.fonts.load(`400 11px ${monoFont}`),
    document.fonts.load(`500 16px ${sansFont}`),
    document.fonts.load(`600 19px ${sansFont}`),
    document.fonts.load(`700 30px ${sansFont}`),
  ]);
  await document.fonts.ready;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load hero image.'));
    image.src = src;
  });
}

function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  accent: string,
): void {
  const scale = size / 28;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  roundRectPath(ctx, 1, 1, 26, 26, 8);
  ctx.fillStyle = '#171719';
  ctx.fill();
  ctx.strokeStyle = '#343438';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = accent;
  roundRectPath(ctx, 7, 10, 3, 8, 1.5);
  ctx.fill();
  roundRectPath(ctx, 12.5, 6.5, 3, 15, 1.5);
  ctx.fill();
  roundRectPath(ctx, 18, 11.5, 3, 6.5, 1.5);
  ctx.fill();

  ctx.restore();
}

function drawCardColumn(
  ctx: CanvasRenderingContext2D,
  options: {
    x: number;
    y: number;
    width: number;
    heading: string;
    items: readonly string[];
    sansFont: string;
    monoFont: string;
  },
): void {
  const { x, y, width, heading, items, sansFont, monoFont } = options;

  ctx.font = `600 12.5px ${sansFont}`;
  ctx.fillStyle = '#a1a1aa';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  setLetterSpacing(ctx, '1px');
  ctx.fillText(heading.toUpperCase(), x, y);
  setLetterSpacing(ctx, '0px');

  let rowY = y + 25;
  const labelX = x + 24;
  const maxLabelWidth = width - 24;

  items.slice(0, 5).forEach((label, index) => {
    ctx.font = `400 12.5px ${monoFont}`;
    ctx.fillStyle = '#a1a1aa';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(String(index + 1), x, rowY + 3);

    ctx.font = `500 16px ${sansFont}`;
    ctx.fillStyle = '#f4f4f5';
    const clamped = truncateText((value) => ctx.measureText(value).width, label, maxLabelWidth);
    ctx.fillText(clamped, labelX, rowY);

    rowY += 29.6;
  });
}

/**
 * Renders the 1080×1920 story card directly via Canvas 2D. Bypassing DOM-to-SVG
 * (`<foreignObject>`) eliminates Safari/iOS WebKit image drop-outs, font
 * substitution, and text wrapping collisions.
 */
export async function renderCardToBlob(data: CardExportData): Promise<Blob> {
  const { sansFont, monoFont } = resolveCardFonts();
  await ensureFontsReady(sansFont, monoFont);

  const heroImage = data.heroImageUrl ? await loadImage(data.heroImageUrl).catch(() => null) : null;

  const canvas = document.createElement('canvas');
  canvas.width = CARD_EXPORT_WIDTH;
  canvas.height = CARD_EXPORT_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize the export canvas.');
  }

  ctx.setTransform(PIXEL_RATIO, 0, 0, PIXEL_RATIO, 0, 0);

  // Full background
  ctx.fillStyle = '#212121';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Top 30% Hero
  ctx.fillStyle = '#19191b';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HERO_HEIGHT);

  if (heroImage && heroImage.naturalWidth > 0 && heroImage.naturalHeight > 0) {
    const { sx, sy, sw, sh } = computeCoverCrop(
      heroImage.naturalWidth,
      heroImage.naturalHeight,
      CARD_WIDTH,
      CARD_HERO_HEIGHT,
    );
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, CARD_WIDTH, CARD_HERO_HEIGHT);
    ctx.clip();
    ctx.drawImage(heroImage, sx, sy, sw, sh, 0, 0, CARD_WIDTH, CARD_HERO_HEIGHT);
    ctx.restore();
  } else {
    drawFallbackHero(ctx, CARD_WIDTH, CARD_HERO_HEIGHT, data.coverArtist, sansFont);
  }

  // Body layout metrics (matching CapsuleCard.tsx 432×768 proportions)
  const innerLeft = 26;
  const innerRight = CARD_WIDTH - 26;
  const innerWidth = innerRight - innerLeft; // 380
  const innerTop = CARD_HERO_HEIGHT + 22;
  const innerBottom = CARD_HEIGHT - 24;
  const innerHeight = innerBottom - innerTop;

  const measureWith = (font: string) => (value: string) => {
    ctx.font = font;
    return ctx.measureText(value).width;
  };

  const titleFont = `700 30px ${sansFont}`;
  const titleLineHeight = 35.4;
  const titleLines = wrapText(measureWith(titleFont), data.title, innerWidth, 3);

  const brandBlockHeight = 34;
  const titleBlockHeight = Math.max(1, titleLines.length) * titleLineHeight;
  const rowCount = Math.max(data.topArtists.length, data.topTracks.length, 1);
  const columnsBlockHeight = 25 + rowCount * 29.6 - 8;
  const footerBlockHeight = 99 + (data.showUsername ? 19.4 : 0);

  const totalBlocksHeight =
    brandBlockHeight + titleBlockHeight + columnsBlockHeight + footerBlockHeight;
  const blockGap = Math.max(8, (innerHeight - totalBlocksHeight) / 3);

  // 1. Brand + Period
  let cursorY = innerTop;
  drawBrandMark(ctx, innerLeft, cursorY, 34, data.theme.accent);

  ctx.font = `600 19px ${sansFont}`;
  ctx.fillStyle = '#f4f4f5';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const brandLabel = 'Sound Capsule';
  const brandLabelX = innerLeft + 34 + 10;
  const brandLabelWidth = ctx.measureText(brandLabel).width;
  ctx.fillText(brandLabel, brandLabelX, cursorY + 17);

  const maxPeriodWidth = Math.max(40, innerRight - (brandLabelX + brandLabelWidth + 12));
  ctx.font = `400 12.5px ${monoFont}`;
  ctx.fillStyle = '#a1a1aa';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  const clampedPeriod = truncateText(
    (value) => ctx.measureText(value).width,
    data.periodLabel,
    maxPeriodWidth,
  );
  ctx.fillText(clampedPeriod, innerRight, cursorY + 17);

  // 2. Title
  cursorY += brandBlockHeight + blockGap;
  ctx.font = titleFont;
  ctx.fillStyle = '#f4f4f5';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  titleLines.forEach((line, index) => {
    ctx.fillText(line, innerLeft, cursorY + index * titleLineHeight);
  });

  // 3. Two numbered columns
  cursorY += titleBlockHeight + blockGap;
  const columnGap = 18;
  const columnWidth = (innerWidth - columnGap) / 2;

  drawCardColumn(ctx, {
    x: innerLeft,
    y: cursorY,
    width: columnWidth,
    heading: data.topArtistsHeading,
    items: data.topArtists.map((artist) => artist.name),
    sansFont,
    monoFont,
  });

  drawCardColumn(ctx, {
    x: innerLeft + columnWidth + columnGap,
    y: cursorY,
    width: columnWidth,
    heading: data.topTracksHeading,
    items: data.topTracks.map((track) => track.name),
    sansFont,
    monoFont,
  });

  // 4. Listening time + Attribution footer
  const footerTop = Math.max(cursorY + columnsBlockHeight + blockGap, innerBottom - footerBlockHeight);
  ctx.fillStyle = '#2e2e2e';
  ctx.fillRect(innerLeft, footerTop, innerWidth, 1);

  let statY = footerTop + 14;
  ctx.font = `600 12.5px ${sansFont}`;
  ctx.fillStyle = '#a1a1aa';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  setLetterSpacing(ctx, '1px');
  ctx.fillText(data.timeListenedHeading.toUpperCase(), innerLeft, statY);
  setLetterSpacing(ctx, '0px');

  statY += 17;
  let minutesFontSize = 38;
  ctx.font = `700 ${minutesFontSize}px ${sansFont}`;
  const measuredMinutes = ctx.measureText(data.minutesText).width;
  if (measuredMinutes > innerWidth) {
    minutesFontSize = Math.max(22, Math.floor((38 * innerWidth) / measuredMinutes));
    ctx.font = `700 ${minutesFontSize}px ${sansFont}`;
  }
  ctx.fillStyle = data.theme.accent;
  ctx.fillText(data.minutesText, innerLeft, statY);

  const attributionY = statY + 42.56 + 10;
  ctx.font = `400 11px ${monoFont}`;
  ctx.fillStyle = '#a1a1aa';

  ctx.textAlign = 'left';
  ctx.fillText('Data from Last.fm', innerLeft, attributionY);

  ctx.textAlign = 'right';
  ctx.fillText(data.siteHost, innerRight, attributionY);

  if (data.showUsername) {
    ctx.textAlign = 'left';
    const userLabel = truncateText(
      (value) => ctx.measureText(value).width,
      `last.fm/user/${data.username}`,
      innerWidth,
    );
    ctx.fillText(userLabel, innerLeft, attributionY + 19.4);
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('The capsule image could not be rendered.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}
