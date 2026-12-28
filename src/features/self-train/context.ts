import { createContext, useContext, useSyncExternalStore } from 'react';
import type { SelfStore } from './store';
import type { State } from './sync';

export const CoachQueuesPaused = createContext(false);
export const SelfContext = createContext<SelfStore | null>(null);
const noop = () => () => {};
export function useSelfValue<T>(select: (s: State) => T) {
  const store = useContext(SelfContext);
  return useSyncExternalStore(store?.subscribe ?? noop, () => (store ? select(store.snapshot()) : undefined));
}
export function useSelfRoute() {
  return useSelfValue((s) => (!s.ready ? 'loading' : s.choice || s.mode === 'self' ? 'self' : 'coached'));
}
export function useSelf() {
  const store = useContext(SelfContext);
  const state = useSelfValue((s) => s);
  if (!store || !state) throw Error('Missing self-train session');
  return { store, state };
}
