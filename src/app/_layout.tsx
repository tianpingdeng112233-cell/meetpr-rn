import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';

import { PrivacyNoticeSheet } from '@/analytics/PrivacyNoticeSheet';
import { isPrivacyNoticeConfirmed } from '@/analytics/storage';
import { canUseCoachApp, isStudentRole } from '@/api/auth';
import { getCachedUser, getRefreshToken } from '@/api/token-store';
import { BUILD_TRACK } from '@/config/build-track';
import { isDemoMode } from '@/demo/mode';
import { DeferMotionPreference } from '@/design/useReducedMotion';
import { PrivacyResetContext } from '@/navigation/privacy-reset';

void SplashScreen.preventAutoHideAsync();

type Startup = 'checking' | 'first' | 'update' | 'accepted' | 'updated' | 'returning';

async function checkConsent(): Promise<Startup> {
  if (await isPrivacyNoticeConfirmed()) return 'returning';
  // Never call bootstrap to detect a returning user. It can refresh tokens over HTTP.
  const [user, token] = await Promise.all([getCachedUser(), getRefreshToken()]);
  return token && user && (isStudentRole(user.role) || canUseCoachApp(user.role)) ? 'update' : 'first';
}

export default function RootLayout() {
  const [skipSplash, setSkipSplash] = useState(false);
  const [startup, setStartup] = useState<Startup>(BUILD_TRACK === 'china' && !isDemoMode() ? 'checking' : 'returning');
  useEffect(() => {
    if (startup !== 'checking') return;
    let active = true;
    void checkConsent().catch(() => 'first' as const).then(result => {
      if (active) setStartup(result);
    });
    return () => { active = false; };
  }, [startup]);
  useEffect(() => {
    if (startup === 'first' || startup === 'update') void SplashScreen.hideAsync();
  }, [startup]);

  if (startup === 'checking') return null;
  if (startup === 'first' || startup === 'update') {
    return <DeferMotionPreference.Provider value>
      <PrivacyNoticeSheet visible startup={startup} onConfirmed={() => setStartup(startup === 'update' ? 'updated' : 'accepted')} />
    </DeferMotionPreference.Provider>;
  }

  // Importing the notification and update modules can itself start native work.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const AppShell = (require('@/navigation/AppShell') as typeof import('@/navigation/AppShell')).default;
  const resetConsent = () => {
    if (BUILD_TRACK !== 'china' || isDemoMode()) return;
    setSkipSplash(true);
    setStartup('first');
  };
  return <PrivacyResetContext.Provider value={resetConsent}>
    <AppShell privacyUpdated={startup === 'updated'} reportLaunch={startup === 'returning'} skipSplash={skipSplash} />
  </PrivacyResetContext.Provider>;
}
