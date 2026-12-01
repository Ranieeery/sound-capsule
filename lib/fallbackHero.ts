import { getArtistInitials } from '@/lib/initials';

export const FALLBACK_FONT_FAMILY =
  'system-ui, -apple-system, "Hiragino Sans", "PingFang SC", "Apple SD Gothic Neo", "Yu Gothic UI", "Noto Sans JP", "Noto Sans KR", "Noto Sans SC", "Malgun Gothic", "Microsoft YaHei", sans-serif';

/**
 * Draws the procedural geometric hero canvas (waveform lines, concentric rings,
 * and centered artist initials) used when no artist photo is available.
 */
export function drawFallbackHero(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  artist: string,
  fontFamily: string = FALLBACK_FONT_FAMILY,
): void {
  // Solid dark background, no gradients or glow.
  context.fillStyle = '#18181b';
  context.fillRect(0, 0, width, height);

  const centerX = width * 0.5;
  const centerY = height * 0.52;

  // Fine horizontal acoustic waveform lines.
  for (let line = -3; line <= 3; line += 1) {
    context.beginPath();
    context.strokeStyle =
      line === 0 ? 'rgba(240,104,72,0.34)' : 'rgba(244,244,245,0.07)';
    context.lineWidth = line === 0 ? 1.5 : 1;

    for (let x = 0; x <= width; x += 4) {
      const envelope = Math.sin((x / width) * Math.PI);
      const y =
        centerY +
        line * 14 +
        Math.sin(x * 0.035 + line * 0.9) * (18 * envelope);

      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }

    context.stroke();
  }

  // Concentric geometric rings.
  const radii = [34, 58, 82, 106];
  radii.forEach((radius, index) => {
    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.strokeStyle =
      index === 1 ? 'rgba(240,104,72,0.4)' : 'rgba(244,244,245,0.08)';
    context.lineWidth = index === 1 ? 1.5 : 1;
    context.stroke();
  });

  // Center badge with the artist initials.
  context.beginPath();
  context.arc(centerX, centerY, 36, 0, Math.PI * 2);
  context.fillStyle = '#212121';
  context.fill();
  context.strokeStyle = '#3f3f46';
  context.lineWidth = 1.5;
  context.stroke();

  context.fillStyle = '#f4f4f5';
  context.font = `700 24px ${fontFamily}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(getArtistInitials(artist), centerX, centerY + 1);

  // Small corner ticks for a deliberate, geometric composition.
  context.strokeStyle = 'rgba(240,104,72,0.5)';
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(20, 28);
  context.lineTo(36, 28);
  context.moveTo(20, 28);
  context.lineTo(20, 44);
  context.stroke();
}
