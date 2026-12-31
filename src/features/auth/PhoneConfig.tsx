import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import { z } from 'zod';
import { listenForNetwork } from '@/api/network';
import { isDemoMode } from '@/demo/mode';
import { isStudentRole } from '@/api/auth';
import { useSessionStore } from '@/api/session';
import { refreshAccount } from '@/api/domains/account';
import { apiRequest } from '@/api/client';
import { BUILD_TRACK } from '@/config/build-track';
import storage from '@/demo/storage';
import { updateLaunch } from '@/features/update-notes/launch';

const key = 'meetpr.studentPhoneAuth';
const config = z.object({ studentPhoneAuth: z.boolean().optional() });
const PhoneConfig = createContext({ enabled: true, settled: false, offline: false });

export function usePhoneConfig() {
  const value = useContext(PhoneConfig);
  return BUILD_TRACK === 'china' ? value : { enabled: false, settled: true, offline: false };
}

// Mounted only inside the root consent gate. Unauthenticated forms can render
// immediately, but automatic prompts must wait for the kill switch.
export function PhoneConfigProvider({ children }: PropsWithChildren) {
  const login = useSessionStore(s => s.status === 'authenticated' ? s.user : null);
  const [disconnected, setDisconnected] = useState<typeof login>(null);
  const offline = !!login && disconnected === login;
  useEffect(() => {
    if (BUILD_TRACK !== 'china' || !login || !isStudentRole(login.role)) return;
    let active = true;
    let pending = false;
    let retryPending = false;
    let wasOffline = false;
    const read = (retry: boolean) => {
      const current = useSessionStore.getState();
      if (!active || current.user !== login || current.account) return;
      if (retry) updateLaunch.deferredPhone.add(login);
      if (pending) {
        retryPending = true;
        return;
      }
      pending = true;
      retryPending = false;
      void refreshAccount(login).catch(() => {}).finally(() => {
        pending = false;
        // A reconnect can precede the in-flight request's network error.
        if (retryPending) read(true);
      });
    };
    read(false);
    const unsubscribe = isDemoMode() ? undefined : listenForNetwork(network => {
      if (network.isConnected == null && network.isInternetReachable == null) return;
      const down = network.isConnected === false || network.isInternetReachable === false;
      setDisconnected(down ? login : null);
      if (wasOffline && !down) read(true);
      wasOffline = down;
    });
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') read(true);
    });
    return () => {
      active = false;
      subscription.remove();
      unsubscribe?.();
    };
  }, [login]);
  const [state, setState] = useState({ enabled: true, settled: false });
  useEffect(() => {
    if (BUILD_TRACK !== 'china') return;
    let active = true;
    async function load() {
      const raw = await storage.getItem(key).catch(() => null);
      if (!active) return;
      const cached = raw === 'true' || raw === 'false' ? raw === 'true' : undefined;
      setState({ enabled: cached ?? true, settled: false });
      const response = await apiRequest('/app/config', { schema: config }).catch(() => null);
      if (!active) return;
      const flag = response?.studentPhoneAuth;
      setState({ enabled: flag ?? cached ?? (response === null), settled: true });
      if (flag !== undefined) void storage.setItem(key, String(flag)).catch(() => {});
    }
    void load();
    return () => { active = false; };
  }, []);
  return <PhoneConfig.Provider value={{ ...state, offline }}>{children}</PhoneConfig.Provider>;
}
