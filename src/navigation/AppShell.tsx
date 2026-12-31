import { PhoneConfigProvider } from '@/features/auth/PhoneConfig';
import { updateLaunch, useUpdateCheck } from '@/features/update-notes/use-update-notes';
import { SelfSession } from '@/features/self-train/Session';
import { bindKeys } from '@/api/domains/bind';
import { loadTrainingBinding } from '@/features/onboarding/offline-binding';
import { CoachQueuesPaused, useSelfRoute } from '@/features/self-train/context';
import { PermissionNoticeHost } from '@/features/permissions/PermissionNotice';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { WebPageModal } from '@/navigation/WebPageModal';
import { BindGate } from '@/navigation/BindGate';
import { firstMeetRun } from '@/features/meet-results/reminder-storage';
import { BadgeCaptureHost } from '@/features/video-player/BadgeCaptureHost';
import { useChatVideoSession } from '@/features/chat/chat-videos';
import { weekDatesFor } from '@/features/training/week-dates';
import { startExerciseNoteOutbox } from '@/features/chat/exercise-note-outbox';
import { RestTimerNotificationSession } from '@/features/training/RestTimerNotificationSession';
import { trainingVideoTrim } from '@/features/training/video-upload/training-video-module';
import { VideoUploadNotificationSession } from '@/features/training/video-upload/VideoUploadNotificationSession';
import { MinimumVersionGate } from '@/features/updates/MinimumVersionGate';
import { DarkTheme, DefaultTheme, Stack, useRouter, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { Archivo_800ExtraBold } from '@expo-google-fonts/archivo/800ExtraBold';
import { Archivo_900Black } from '@expo-google-fonts/archivo/900Black';
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import { IBMPlexSans_700Bold } from '@expo-google-fonts/ibm-plex-sans/700Bold';
import { IBMPlexMono_400Regular } from '@expo-google-fonts/ibm-plex-mono/400Regular';
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium';
import { IBMPlexMono_600SemiBold } from '@expo-google-fonts/ibm-plex-mono/600SemiBold';
import { IBMPlexMono_700Bold } from '@expo-google-fonts/ibm-plex-mono/700Bold';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useLayoutEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { t } from '@/i18n';
import { isDemoMode } from '@/demo/mode';
import { authTypography } from '@/features/auth/auth-typography';
import { BUILD_TRACK } from '@/config/build-track';
import { Toast } from '@/design/Toast';

import { credentialScope } from '@/api/token-store';
import { AnalyticsEvent, configure, flushNow, isPrivacyNoticeConfirmed, PrivacyNoticeSheet, track } from '@/analytics';
import { shouldShowPrivacyNotice } from '@/analytics/legal';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import { PlanNotificationSession } from '@/features/notifications/PlanNotificationSession';
import { TrainingReminderSession } from '@/features/settings/TrainingReminderSession';
import { AndroidUpdateSession } from '@/features/updates/AndroidUpdateSession';
import { LaunchSplash } from '@/features/launch/LaunchSplash';
import { useLaunchReady, useReportBindGateLaunchState } from '@/features/launch/launch-ready';
import { QueryProvider } from '@/api/query';
import { canUseCoachApp, isStudentRole } from '@/api/auth';
import { useSessionStore } from '@/api/session';
import { useChatRealtimeLifecycle } from '@/features/chat/realtime';
import { fontNames, ThemeProvider, useColors, useTheme } from '@/design';


const fontAssets = {
  [fontNames.display.extraBold]: Archivo_800ExtraBold,
  [fontNames.display.black]: Archivo_900Black,
  [fontNames.body.regular]: IBMPlexSans_400Regular,
  [fontNames.body.medium]: IBMPlexSans_500Medium,
  [fontNames.body.semibold]: IBMPlexSans_600SemiBold,
  [fontNames.body.bold]: IBMPlexSans_700Bold,
  [fontNames.mono.regular]: IBMPlexMono_400Regular,
  [fontNames.mono.medium]: IBMPlexMono_500Medium,
  [fontNames.mono.semibold]: IBMPlexMono_600SemiBold,
  [fontNames.mono.bold]: IBMPlexMono_700Bold,
};

function useStudentOpened() {
  const route = useSelfRoute();
  const owner = useSessionStore(state => state.status === 'authenticated' && isStudentRole(state.user?.role) ? state.user?.id : null);
  const [opened, setOpened] = useState<string>();
  if (owner && route !== 'loading' && route !== 'self' && opened !== owner) setOpened(owner);
  if (!owner && opened) setOpened(undefined);
  return !!owner && (opened === owner || (route !== 'loading' && route !== 'self'));
}

export function RootNavigator() {
  const colors = useColors();
  const status = useSessionStore((state) => state.status);
  const user = useSessionStore((state) => state.user);
  const bootstrapped = useSessionStore((state) => state.bootstrapped);

  const route = useSelfRoute();
  const opened = useStudentOpened();
  const isCoach = status === 'authenticated' && canUseCoachApp(user?.role);
  const isStudent = bootstrapped && status === 'authenticated' && isStudentRole(user?.role);

  return (
    <Stack layout={renderNavigationLayout}
      screenOptions={{
        contentStyle: { backgroundColor: colors.bgBase },
        headerShown: false,
      }}>
      <Stack.Screen name="index" />
      <Stack.Protected guard={BUILD_TRACK === 'china'}>
        <Stack.Screen name="web" options={{ presentation: 'transparentModal', animation: 'none' }} />
      </Stack.Protected>
      <Stack.Protected guard={!bootstrapped}>
        <Stack.Screen name="validating" />
      </Stack.Protected>
      <Stack.Protected guard={bootstrapped && !isStudent && !isCoach}>
        <Stack.Screen name="login" />
        <Stack.Screen name="register" options={{ headerShown: true, title: t('auth.createAccount'), headerTitleStyle: authTypography() }} />
        <Stack.Screen name="forgot-password" options={{ headerShown: true, title: t('auth.forgotHeader'), headerTitleStyle: authTypography() }} />
      </Stack.Protected>
      <Stack.Protected guard={isCoach}>
        <Stack.Screen name="(coach)" />
      </Stack.Protected>
      <Stack.Protected guard={isStudent}>
        <Stack.Protected guard={route === 'self'}>
          <Stack.Screen name="(self-train)" options={{ animation: 'none', gestureEnabled: false }} />
        </Stack.Protected>
        <Stack.Protected guard={opened}>
          <Stack.Screen name="(student)" />
        </Stack.Protected>
        <Stack.Screen name="training-history" />
        <Stack.Screen name="profile/about" />
        <Stack.Screen name="profile/health" />
        <Stack.Screen name="profile/settings" />
        <Stack.Screen name="profile/about-meetpr" />
        <Stack.Screen name="profile/help" />
        <Stack.Screen name="profile/feedback" />
        <Stack.Screen name="profile/permissions" />
        <Stack.Screen name="progress/calculator" />
        <Stack.Screen name="progress/rpe-table" />
        <Stack.Screen name="progress/e1rm" />
        <Stack.Screen name="progress/meets" />
        <Stack.Screen name="progress/meet-entry" />
        <Stack.Screen name="progress/meet" />
        <Stack.Screen name="progress/intensity" />
        <Stack.Screen name="progress/body-weight" />
      </Stack.Protected>
    </Stack>
  );
}

function LiveSessions({ ready }: { ready: (owner?: string) => void }) {
  const user = useSessionStore(state => state.user);
  useChatRealtimeLifecycle();
  useChatVideoSession();
  useEffect(() => {
    if (
      user?.role !== 'coached_student' &&
      user?.role !== 'self_train_student'
    ) {
      return;
    }
    const stopOutbox = startExerciseNoteOutbox(user.id);
    let disposed = false;
    let stopSets: (() => void) | undefined;
    let stop: (() => void) | undefined;
    void import('@/features/training/set-sync/runtime').then(({ accountSetSync }) => { if (!disposed) stopSets = accountSetSync(user.id).stop; }).catch(() => undefined);
    void import('@/features/training/video-upload/manager')
      .then(({ videoUploadManager }) => disposed ? undefined : videoUploadManager.start(user.id, () => ready(user.id)))
      .then(cleanup => { if (disposed) cleanup?.(); else stop = cleanup; })
      .catch(() => undefined);
    return () => { disposed = true; ready(undefined); stopOutbox(); stop?.(); stopSets?.(); };
  }, [user?.id, user?.role, ready]);

  return null;
}

function SelfLaunch() {
  useReportBindGateLaunchState(false);
  return null;
}

function StudentNavigation({ children, owner, covered }: PropsWithChildren<{ owner: string | null; covered: boolean }>) {
  useUpdateCheck();
  const client = useQueryClient();
  const self = useSelfRoute() === 'self';
  const opened = useStudentOpened();
  const router = useRouter();
  const [gate, setGate] = useState<boolean>();
  const [ready, setReady] = useState<string>();
  const { data, isFetchedAfterMount, isSuccess } = useQuery({
    queryKey: bindKeys.mine, enabled: self && !!owner, refetchOnMount: 'always',
    queryFn: () => loadTrainingBinding(owner!, () => useSessionStore.getState().user?.id === owner),
  });
  const binding = data?.bind_request;
  const [verified, setVerified] = useState(false);
  const accepted = !!owner && binding?.student_id === owner && binding.status === 'accepted' && !binding.ended_at;
  // A failed refetch is not a revocation. A cached result alone cannot start a cold session.
  const bound = accepted && (isFetchedAfterMount && isSuccess || verified || gate === true);
  if (verified !== bound) setVerified(bound);
  const live = self ? bound : !owner || (gate ?? bound);
  useEffect(() => {
    if (self && covered) router.navigate('/(self-train)/self');
  }, [self, covered, router]);
  return <CoachQueuesPaused.Provider value={!live}>
    {live && <LiveSessions ready={setReady} />}
    <PlanNotificationSession />
    <VideoUploadNotificationSession readyOwner={live ? ready : undefined} />
    <RestTimerNotificationSession />
    {self && <SelfLaunch />}
    {opened && owner ? <BindGate studentId={owner} client={client} hidden={self} onBound={setGate}>{children}</BindGate> : children}
  </CoachQueuesPaused.Provider>;
}

function NavigationLayout({ children, covered }: PropsWithChildren<{ covered: boolean }>) {
  const route = useSelfRoute();
  const client = useQueryClient();
  const user = useSessionStore(state => state.user);
  const authenticated = useSessionStore(state => state.bootstrapped && state.status === 'authenticated');
  const owner = authenticated && user?.role === 'coached_student' ? user.id : null;
  useEffect(() => {
    if (!owner) return;
    const session = weekDatesFor(owner, client);
    void session.restore();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') void session.background();
    });
    return () => listener.remove();
  }, [client, owner]);
  if (!authenticated || !user) return children;
  if (route === 'loading') return null;
  return <StudentNavigation key={user.id} owner={owner} covered={covered}>{children}</StudentNavigation>;
}

function renderNavigationLayout({ children, state }: PropsWithChildren<{
  state: { index: number; routes: readonly { name: string }[] };
}>) {
  // BindGate can withhold the stack while the privacy notice is already visible.
  return <>
    <NavigationLayout covered={state.routes.some(r => r.name === '(student)') && !state.routes.some(r => r.name === '(self-train)')}>{children}</NavigationLayout>
    {state.routes[state.index]?.name === 'web' && <WebPageModal />}
  </>;
}

function PermissionNotices() {
  const userId = useSessionStore(state => state.user?.id);
  return userId ? <PermissionNoticeHost key={userId} /> : null;
}

type LaunchProps = { privacyUpdated?: boolean; reportLaunch: boolean; skipSplash: boolean };

function ThemedRoot({ reportLaunch, skipSplash }: LaunchProps) {
  const { colors, scheme } = useTheme();
  const baseTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      primary: colors.gold500,
      background: colors.bgBase,
      card: colors.surfaceCard,
      text: colors.textPrimary,
      border: colors.borderDefault,
    },
  };
  const bootstrap = useSessionStore((state) => state.bootstrap);
  const authenticated = useSessionStore(state => state.status === 'authenticated');
  const [noticeRequired, setNoticeRequired] = useState<boolean | null>(BUILD_TRACK === 'china' ? false : null);
  const privacyChecked = noticeRequired !== null;
  const privacyNoticeVisible = authenticated && noticeRequired === true;
  const [updateBlocked, setUpdateBlocked] = useState(true);
  const bootstrapped = useSessionStore((state) => state.bootstrapped);
  // Cold-start splash (spec 099): app-shell sheets wait until it has left.
  const [splashGone, setSplashGone] = useState(skipSplash);
  const launchReady = useLaunchReady();

  useEffect(() => {
    void bootstrap();
    if (BUILD_TRACK !== 'global') return;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void useSessionStore.getState().reportTimezone();
    });
    return () => subscription.remove();
  }, [bootstrap]);

  useEffect(() => {
    if (!bootstrapped || BUILD_TRACK === 'china') return;
    let mounted = true;
    void isPrivacyNoticeConfirmed().catch(() => false).then(acceptedCurrentVersion => {
      if (mounted) {
        setNoticeRequired(shouldShowPrivacyNotice({
          authenticated, acceptedCurrentVersion, demo: isDemoMode(),
        }));
      }
    });
    return () => { mounted = false; };
  }, [bootstrapped, authenticated]);

  useEffect(() => {
    if (!bootstrapped) return;
    let mounted = true;
    const owner = () => {
      const session = useSessionStore.getState();
      return session.status === 'authenticated' && session.user ? session.user.id + ':' + credentialScope() : null;
    };
    const startupOwner = owner();
    void configure({ owner })
      .then(async config => {
        if (!reportLaunch || !mounted || !config.enabled || !config.privacyNoticeConfirmed || owner() !== startupOwner) return;
        await track(AnalyticsEvent.AppOpen, { cold: true });
        await flushNow();
      })
      .catch(() => undefined);
    return () => { mounted = false; };
  }, [bootstrapped, reportLaunch]);

  return (
    <NavigationThemeProvider value={navigationTheme}>
      <AndroidUpdateSession enabled={splashGone && bootstrapped && privacyChecked && !privacyNoticeVisible} onBlockingChange={setUpdateBlocked} />
      <QueryProvider>
        <StatusBar style={scheme === 'light' ? 'dark' : 'light'} />
        <StartupOverlayContext.Provider value={!splashGone || !privacyChecked || privacyNoticeVisible || updateBlocked}>
          <SelfSession><BadgeCaptureHost><RootNavigator /></BadgeCaptureHost><PermissionNotices /></SelfSession>
        </StartupOverlayContext.Provider>
        <TrainingReminderSession />
        <Toast />
        {BUILD_TRACK === 'global' && <PrivacyNoticeSheet
          onConfirmed={() => setNoticeRequired(false)}
          visible={splashGone && privacyNoticeVisible}
        />}
        {splashGone ? null : <LaunchSplash onGone={() => setSplashGone(true)} ready={launchReady} />}
      </QueryProvider>
    </NavigationThemeProvider>
  );
}

let gallerySweepStarted = false;

export default function AppShell(props: LaunchProps) {
  useLayoutEffect(() => {
    if (BUILD_TRACK !== 'china') return;
    if (props.privacyUpdated) {
      updateLaunch.used = true;
      updateLaunch.suppressPlan = true;
    }
    const subscription = AppState.addEventListener('change', state => {
      const user = useSessionStore.getState().user;
      if (state === 'background' && user) updateLaunch.deferredPhone.add(user);
    });
    return () => subscription.remove();
  }, [props.privacyUpdated]);
  useEffect(() => {
    // The CN native module can exist before consent. Sweep once after the gate opens.
    if (BUILD_TRACK === 'china' && !isDemoMode() && !gallerySweepStarted) {
      gallerySweepStarted = true;
      void Promise.resolve().then(() => trainingVideoTrim().cleanGalleryOrphans()).catch(() => undefined);
    }
    void firstMeetRun().catch(() => undefined);
  }, []);
  const [loaded, error] = useFonts(fontAssets);
  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync();
  }, [loaded, error]);
  // A failed font load falls back to the platform font instead of stranding startup.
  if (!loaded && !error) return null;
  return <ThemeProvider><PhoneConfigProvider><MinimumVersionGate><ThemedRoot {...props} /></MinimumVersionGate></PhoneConfigProvider></ThemeProvider>;
}
