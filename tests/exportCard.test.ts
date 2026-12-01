import { describe, expect, it } from 'vitest';
import { computeCoverCrop, truncateText, wrapText } from '@/lib/exportCard';

const fixedWidth = (text: string) => Array.from(text).length * 10;

describe('computeCoverCrop', () => {
  it('crops horizontally when the source image is wider than the target box', () => {
    // 1000×500 (2:1) into 432×230.4 (15:8 = 1.875) -> sw = 500 * 1.875 = 937.5
    const crop = computeCoverCrop(1000, 500, 432, 230.4);
    expect(crop.sy).toBe(0);
    expect(crop.sh).toBe(500);
    expect(crop.sw).toBeCloseTo(937.5, 4);
    expect(crop.sx).toBeCloseTo((1000 - 937.5) / 2, 4);
  });

  it('crops vertically when the source image is taller than the target box', () => {
    // 1000×1000 (1:1) into 432×230.4 (1.875) -> sh = 1000 / 1.875 = 533.333...
    const crop = computeCoverCrop(1000, 1000, 432, 230.4);
    expect(crop.sx).toBe(0);
    expect(crop.sw).toBe(1000);
    expect(crop.sh).toBeCloseTo(533.3333, 3);
    expect(crop.sy).toBeCloseTo((1000 - crop.sh) / 2, 3);
  });

  it('returns the full image when aspect ratios match', () => {
    expect(computeCoverCrop(864, 460.8, 432, 230.4)).toEqual({
      sx: 0,
      sy: 0,
      sw: 864,
      sh: 460.8,
    });
  });
});

describe('truncateText', () => {
  it('keeps text unchanged when it fits within maxWidth', () => {
    expect(truncateText(fixedWidth, 'Milo j', 100)).toBe('Milo j');
  });

  it('truncates overflowing text with an ellipsis', () => {
    expect(truncateText(fixedWidth, 'last.fm/user/peedro0hz_', 100)).toBe('last.fm/u…');
  });

  it('does not split surrogate pairs for emojis or astral characters', () => {
    const value = '🎵🎶🎧🎸🎹';
    const truncated = truncateText(fixedWidth, value, 30);
    expect(truncated).toBe('🎵🎶…');
    expect(Array.from(truncated)).toHaveLength(3);
  });
});

describe('wrapText', () => {
  it('wraps Latin text along word boundaries', () => {
    expect(
      wrapText(fixedWidth, 'My sound capsule for Nov 24 – Dec 1, 2026', 180, 3),
    ).toEqual([
      'My sound capsule',
      'for Nov 24 – Dec',
      '1, 2026',
    ]);
  });

  it('wraps unspaced CJK strings by character', () => {
    expect(wrapText(fixedWidth, '坂本龍一のサウンドカプセル', 50, 3)).toEqual([
      '坂本龍一の',
      'サウンドカ',
      'プセル',
    ]);
  });

  it('clamps to maxLines and appends an ellipsis on overflow', () => {
    expect(
      wrapText(fixedWidth, 'One Two Three Four Five Six Seven', 90, 2),
    ).toEqual(['One Two', 'Three Fo…']);
  });
});
