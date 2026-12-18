import type { WrappedFetchResult } from '@/lib/lastfmClient';

export interface WrappedStoredResult {
  fetchResult: WrappedFetchResult;
  artistImages: Record<string, string | null>;
  trackImages: Record<string, string | null>;
  albumImages: Record<string, string | null>;
}

/**
 * In-memory session store for Sound Wrapped. Nothing is persisted to
 * localStorage or cookies; reloading the page resets the state cleanly.
 */
export interface WrappedSessionState {
  bannerDismissed: boolean;
  soundMuted: boolean;
  username: string;
  result: WrappedStoredResult | null;
}

export const initialWrappedSession: WrappedSessionState = {
  bannerDismissed: false,
  soundMuted: false,
  username: '',
  result: null,
};

let current: WrappedSessionState = { ...initialWrappedSession };
type Listener = () => void;
const listeners = new Set<Listener>();

export function getWrappedSession(): WrappedSessionState {
  return current;
}

export function subscribeToWrappedSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setWrappedSession(
  next:
    | WrappedSessionState
    | ((previous: WrappedSessionState) => WrappedSessionState),
): void {
  current = typeof next === 'function' ? next(current) : next;
  listeners.forEach((listener) => listener());
}

export function patchWrappedSession(patch: Partial<WrappedSessionState>): void {
  setWrappedSession((previous) => ({ ...previous, ...patch }));
}

export function resetWrappedSession(): void {
  setWrappedSession({ ...initialWrappedSession });
}
