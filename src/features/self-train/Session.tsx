import { useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { isStudentRole } from '@/api/auth';
import { listenForNetwork } from '@/api/network';
import { useSessionStore } from '@/api/session';
import { isDemoMode, selfDemo } from '@/demo/mode';
import { SelfStore } from './store';
import type { State } from './sync';
import { SelfContext } from './context';

export function SelfSession({ children }: PropsWithChildren) {
  const owner = useSessionStore((s) =>
    s.bootstrapped && s.status === 'authenticated' && isStudentRole(s.user?.role) ? s.user?.id : null,
  );
  return owner && (!isDemoMode() || selfDemo()) ? (
    <Account key={owner} owner={owner}>
      {children}
    </Account>
  ) : (
    children
  );
}
const demos = new Map<string, State>();
function Account({ owner, children }: PropsWithChildren<{ owner: string }>) {
  const [store] = useState(() => {
    const persona = selfDemo();
    // Keep the flags inline so Metro can drop the dependency before collecting modules.
    const seed = (__DEV__ || process.env.EXPO_PUBLIC_DEMO_MODE === '1') && persona
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        ? (require('./demo') as typeof import('./demo')).demoState(persona)
        : undefined;
    const key = owner + '/' + persona;
    return new SelfStore(
      owner,
      seed ? { read: async () => demos.get(key) ?? seed, write: async (_, state) => { demos.set(key, state); } } : undefined,
      undefined,
      seed,
      () => useSessionStore.getState().user?.id === owner,
    );
  });
  useEffect(() => {
    const refresh = () => void store.refresh('foreground').catch(() => undefined);
    refresh();
    let background = AppState.currentState === 'background';
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (background) refresh();
        background = false;
      } else {
        if (state === 'background') background = true;
        void store.flush();
      }
    });
    let offline = false;
    const network = selfDemo()
      ? undefined
      : listenForNetwork((state) => {
          if (state.isConnected && offline) void store.refresh('network').catch(() => undefined);
          offline = state.isConnected === false || state.isInternetReachable === false;
        });
    return () => {
      listener.remove();
      network?.();
      store.stop();
    };
  }, [store]);
  return <SelfContext.Provider value={store}>{children}</SelfContext.Provider>;
}
