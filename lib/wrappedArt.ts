import { normalizeName } from '@/lib/aggregate';

export const WRAPPED_ART_PRESETS = [
  'rh',
  'bj',
  'ti',
  'ma',
  'bh',
  'wf',
  'jo',
  'tl',
  'te',
  'ss',
] as const;

export type WrappedArtPreset = (typeof WRAPPED_ART_PRESETS)[number];

const ROW_ACCENTS = ['#f06848', '#c084fc', '#5b9dff', '#7ed08a', '#e7c27a'] as const;

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic geometric tile preset matching the prototype's CSS art tiles. */
export function getWrappedArtPreset(name: string): WrappedArtPreset {
  const normalized = normalizeName(name) || 'sound-capsule';
  const index = hashString(normalized) % WRAPPED_ART_PRESETS.length;
  return WRAPPED_ART_PRESETS[index];
}

export function getWrappedRankAccent(index: number): string {
  return ROW_ACCENTS[index % ROW_ACCENTS.length];
}
