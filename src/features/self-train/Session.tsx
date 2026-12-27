import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { isStudentRole } from '@/api/auth';
import { listenForNetwork } from '@/api/network';
import { useSessionStore } from '@/api/session';
import { isDemoMode, selfDemo } from '@/demo/mode';
import { memoryStorage } from '@/demo/memory-storage';
import { SelfStore } from './store';
import { demoState } from './demo';
import { SelfContext } from './context';
import { onInvitation } from './invitation';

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
function Account({ owner, children }: PropsWithChildren<{ owner: string }>) {
  const [store] = useState(() => {
    const persona = selfDemo();
    const disk = persona
      ? {
          getItem: (key: string) => memoryStorage.getItem(persona + key),
          multiSet: (pairs: [string, string][]) =>
            Promise.all(pairs.map(([k, v]) => memoryStorage.setItem(persona + k, v))),
        }
      : AsyncStorage;
    return new SelfStore(
      owner,
      disk,
      undefined,
      persona ? demoState(persona) : undefined,
      () => useSessionStore.getState().user?.id === owner,
    );
  });
  useEffect(() => {
    let active = true;
    const refresh = () => void store.refresh('foreground').catch(() => undefined);
    const unsubscribe = onInvitation(
      () =>
        void store.ready.then(() => {
          if (active) return store.choose('coached');
        }),
    );
    refresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
      else void store.flush();
    });
    let offline = false;
    const network = selfDemo()
      ? undefined
      : listenForNetwork((state) => {
          if (state.isConnected && offline) refresh();
          offline = state.isConnected === false || state.isInternetReachable === false;
        });
    return () => {
      active = false;
      unsubscribe();
      listener.remove();
      network?.();
      store.stop();
    };
  }, [store]);
  return <SelfContext.Provider value={store}>{children}</SelfContext.Provider>;
}
