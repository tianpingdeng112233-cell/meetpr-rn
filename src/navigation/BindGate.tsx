import { CoachQueuesPaused, SelfContext, useSelfValue } from '@/features/self-train/context';
import { PendingSetsSignOut } from '@/features/training/set-sync/PendingSetsSignOut';
import type { QueryClient } from '@tanstack/react-query';
import { bindKeys, type MineBindRequestResponse } from '@/api/domains/bind';
import { cacheOnboardingWrite, onboardingKeys } from '@/api/domains/onboarding';
import { ProgressPageHeader } from '@/features/history/ProgressPageHeader';
import { elapsedLabel, UnboundShellContext, useWaitingTime } from './unbound-shell';
import { t } from '@/i18n';

import { useRouter } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { useCallback, useContext, useEffect, useLayoutEffect, useState, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { AnalyticsEvent, AnalyticsScreen, screen, track } from '@/analytics';
import { ApiError } from '@/api/client';
import {
  bindRepository,
  onboardingRepository,
  type BindRequest,
  type OnboardingProfile,
} from '@/api/domains';
import { weekDatesFor } from '@/features/training/week-dates';
import { useSessionStore } from '@/api/session';
import {
  AppButton,
  Card,
  Screen,
  TextField,
  useColors, type Colors,
  radius,
  spacing,
  typography,
} from '@/design';
import {
  BIND_NOTICES,
  extractInviteCode,
  groupedInviteCode,
  inviteStashStorage,
  isValidInviteCode,
  normalizeInviteCode,
  onboardingDraftStorage,
  OnboardingWizard,
  resubmitInviteStash,
  resolveBindGateState,
  type BindGateViewState,
  type InviteStash,
} from '@/features/onboarding';

import { useReportBindGateLaunchState } from '@/features/launch/launch-ready';
import { loadTrainingBinding } from '@/features/onboarding/offline-binding';
import { firstRunStorage } from '@/features/onboarding/first-run-storage';
import { WelcomeScreen } from '@/features/onboarding/WelcomeScreen';

// 评估期继续封存；095 欢迎页结束后进入 tabs。
export const evaluationSealed = true;

type Snapshot = {
  profile: OnboardingProfile | null;
  request: BindRequest | null;
  stash: InviteStash | null;
};

type BindGateProps = PropsWithChildren<{
  studentId?: string;
  client?: QueryClient;
  hidden?: boolean;
  onBound?: (bound: boolean) => void;
}>;

export function BindGate({ children, client, studentId: explicitStudentId, hidden, onBound }: BindGateProps) {
  const colors = useColors();
  const user = useSessionStore((current) => current.user);
  const logout = useSessionStore((current) => current.logout);
  const studentId = explicitStudentId ?? user?.id ?? '';
  const router = useRouter();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const returnToTraining = useRef(false);
  const [state, setState] = useState<BindGateViewState>('loading');
  useReportBindGateLaunchState(!hidden && state === 'loading');
  useLayoutEffect(() => { if (state !== 'loading') onBound?.(state === 'bound'); }, [state, onBound]);
  const [notice, setNotice] = useState<string | null>(null);
  const [prefillDisplayName, setPrefillDisplayName] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot>({ profile: null, request: null, stash: null });
  const [detail, setDetail] = useState<'inviteShell' | 'waitingShell' | 'wizard' | null>(null);
  const [reload, setReload] = useState<{ binding?: MineBindRequestResponse; previous?: Snapshot }>({});

  const runHandoff = useCallback(
    async (stash: InviteStash) => {
      setState('handoffSubmitting');
      const result = await resubmitInviteStash(
        stash,
        async input => {
          const request = await bindRepository.create(input);
          void track(AnalyticsEvent.BindCoachAction, { stage: 'submitted' });
          return request;
        },
        () => inviteStashStorage.clear(studentId),
      );
      if (!mounted.current) return;
      if (result.kind === 'requestSent') {
        setSnapshot((current) => ({ ...current, request: result.request, stash: null }));
        client?.setQueryData(bindKeys.mine, { bind_request: result.request });
        setDetail(null);
        setState('waitingShell');
        return;
      }
      if (result.kind === 'invalidCode') {
        setPrefillDisplayName(stash.displayName);
        setSnapshot((current) => ({ ...current, stash: null }));
        setNotice(BIND_NOTICES.invalidCode);
        setState('inviteShell');
        return;
      }
      if (result.kind === 'needsReload') {
        setReload({});
        return;
      }
      setState('handoffFailed');
    },
    [client, studentId],
  );

  useEffect(() => {
    if (!studentId) return;
    let active = true;
    const binding = loadTrainingBinding(studentId, () => active, reload.binding);
    void Promise.all([
      binding,
      reload.previous ? reload.previous.profile : onboardingRepository.get(studentId).catch(async error => {
        if (error instanceof ApiError && error.kind === 'network' && error.status === undefined &&
          (await binding).bind_request?.status === 'accepted') return null;
        throw error;
      }),
      reload.previous ? reload.previous.stash : inviteStashStorage.read(studentId),
    ])
      .then(async ([mine, profile, stash]) => {
        if (!active) return;
        if (profile?.completed_at) await onboardingDraftStorage.clear(studentId);
        const request = mine.bind_request;
        let firstRun;
        if (request?.status === 'accepted') {
          try {
            let welcomeSeen = await firstRunStorage.read(studentId, request.id, 'welcomeSeen');
            if (!welcomeSeen && request.first_run?.has_settled_day === true) {
              await firstRunStorage.mark(studentId, request.id, 'welcomeSeen');
              welcomeSeen = true;
            }
            firstRun = { request, welcomeSeen };
          } catch {
            // First-run metadata must not revoke an already accepted student's access.
            firstRun = undefined;
          }
        }
        const resolution = resolveBindGateState(
          request,
          stash !== null,
          profile?.completed_at != null,
          firstRun,
        );
        if (!active) return;
        client?.setQueryData(bindKeys.mine, mine);
        if (profile && !reload.previous) client?.setQueryData(onboardingKeys.profile(studentId), profile);
        setSnapshot({ profile, request, stash });
        setNotice(resolution.notice);
        setState(resolution.state);
        setDetail(current => current === resolution.state ? current : null);
        if (resolution.state === 'handoffSubmitting' && stash) void runHandoff(stash);
      })
      .catch(() => {
        if (active) setState(current => current === 'waitingShell' ? current : 'failed');
      });
    return () => {
      active = false;
    };
  }, [client, reload, runHandoff, studentId]);

  // Reuse the bound screens' live binding reads, including revocations after returning to the app.
  useEffect(() => {
    if (!client || state !== 'bound') return;
    const cache = client.getQueryCache();
    const stop = cache.subscribe(event => {
      if (event.type !== 'updated' || event.action.type !== 'success' || event.query !== cache.find({ queryKey: bindKeys.mine, exact: true })) return;
      const response = event.query.state.data as MineBindRequestResponse | undefined;
      if (!response) return;
      const latest = response.bind_request;
      if (latest?.status === 'accepted' && latest.id === snapshot.request?.id) return;
      returnToTraining.current = true;
      setState('loading');
      setReload({ binding: response, previous: snapshot });
    });
    const foreground = AppState.addEventListener('change', next => {
      if (next === 'active') void client.invalidateQueries({ queryKey: bindKeys.mine });
    });
    return () => { stop(); foreground.remove(); };
  }, [client, state, snapshot]);

  useEffect(() => {
    if (state !== 'waitingShell') return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => { clearInterval(timer); timer = undefined; };
    const start = () => {
      stop();
      timer = setInterval(() => setReload({}), 30_000);
    };
    if (AppState.currentState === 'active') start();
    const subscription = AppState.addEventListener('change', next => {
      stop();
      if (next === 'active') {
        setReload({});
        start();
      }
    });
    return () => { stop(); subscription.remove(); };
  }, [state]);

  useEffect(() => {
    if (!hidden && returnToTraining.current && (state === 'bound' || state === 'inviteShell' || state === 'waitingShell')) {
      router.replace('/(student)/training');
      returnToTraining.current = false;
    }
  }, [router, state, hidden]);

  const retry = () => {
    setState('loading');
    setReload({});
  };

  if ((state === 'bound' && evaluationSealed) || (hidden && state !== 'inviteShell' && state !== 'waitingShell'))
    return <UnboundShellContext.Provider value={null}>{children}</UnboundShellContext.Provider>;
  if (state === 'welcome' && snapshot.request) return <WelcomeScreen
    key={`${studentId}.${snapshot.request.id}`}
    studentId={studentId} bindingId={snapshot.request.id}
    coachName={snapshot.request.coach_display_name}
    onContinue={() => { returnToTraining.current = true; setState('bound'); }}
  />;
  if (state === 'loading') {
    return (
      <GateFrame title={t('student.bindGateView.copy001')}>
        <ActivityIndicator color={colors.gold500} size="large" />
      </GateFrame>
    );
  }
  if (state === 'inviteShell' || state === 'waitingShell') {
    const close = () => setDetail(null);
    const pending = state === 'waitingShell' ? snapshot.request : null;
    return <UnboundShellContext.Provider value={{ pending, openDetails: () => setDetail(state) }}>
      {children}
      {!hidden && detail === state && <Modal visible animationType="none" onRequestClose={close}>
        {pending ? <PendingBindView onBack={close} onReload={() => setReload({})}
          onCancelled={() => { close(); retry(); }} profile={snapshot.profile} request={pending} studentId={studentId} />
          : <EnterCodeView
            notice={notice} prefillCode={snapshot.stash?.code ?? ''} prefillDisplayName={snapshot.stash?.displayName ?? prefillDisplayName}
            onNeedsOnboarding={stash => { setSnapshot(current => ({ ...current, stash })); setDetail('wizard'); }}
            onPending={request => {
              if (!mounted.current) return;
              client?.setQueryData(bindKeys.mine, { bind_request: request });
              setSnapshot(current => ({ ...current, request, stash: null }));
              close();
              setState('waitingShell');
            }}
            onReload={() => { close(); retry(); }} onboardingComplete={snapshot.profile?.completed_at != null}
            onBack={close} studentId={studentId} />}
      </Modal>}
      {!hidden && detail === 'wizard' && <OnboardingWizard visible onExit={close} profile={snapshot.profile} studentId={studentId}
        onCompleted={completed => {
          if (!mounted.current) return;
          const profile = client ? cacheOnboardingWrite(client, studentId, completed) ?? completed : completed;
          setSnapshot(current => ({ ...current, profile }));
          close();
          if (snapshot.stash) void runHandoff(snapshot.stash);
          else retry();
        }} />}
    </UnboundShellContext.Provider>;
  }
  if (state === 'handoffSubmitting' || state === 'handoffFailed') {
    return (
      <CompletionHandoffView
        failed={state === 'handoffFailed'}
        onRetry={() => {
          if (snapshot.stash) void runHandoff(snapshot.stash);
          else retry();
        }}
      />
    );
  }
  return (
    <GateFrame onLogout={async () => {
      if (client) await weekDatesFor(studentId, client).beforeLogout();
      if (useSessionStore.getState().user?.id === studentId) await logout();
    }} title={t('student.bindGateView.copy002')}>
      <AppButton label={t('student.bindGateView.copy003')} onPress={retry} />
      <ReturnToSelfTraining studentId={studentId} />
    </GateFrame>
  );
}

function ReturnToSelfTraining({ studentId }: { studentId: string }) {
  const store = useContext(SelfContext);
  // Students who never trained on their own keep this page exactly as it was.
  const used = useSelfValue(s => s.available &&
    !!(s.modePending || s.active || s.days.length || s.entries.length || Object.keys(s.workouts).length));
  if (!used || store?.owner !== studentId) return null;
  return <AppButton variant="secondary" label={t('self.mode.nameSelf')} onPress={() => void store.choose('self')} />;
}

function EnterCodeView({
  notice,
  prefillDisplayName,
  prefillCode,
  onBack,
  onNeedsOnboarding,
  onboardingComplete,
  onPending,
  onReload,
  studentId,
}: {
  notice: string | null;
  prefillDisplayName: string;
  prefillCode: string;
  onBack: () => void;
  onNeedsOnboarding: (stash: InviteStash) => void;
  onboardingComplete: boolean;
  onPending: (request: BindRequest) => void;
  onReload: () => void;
  studentId: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [code, setCode] = useState(prefillCode);
  const [displayName, setDisplayName] = useState(prefillDisplayName);
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const valid = isValidInviteCode(code) && displayName.trim().length > 0;

  useEffect(() => {
    void screen(AnalyticsScreen.BindEnterCode);
    void track(AnalyticsEvent.BindCoachAction, { stage: 'invite_open' });
  }, []);

  const submit = async () => {
    if (!valid || submitting) return;
    setSubmitting(true);
    setBanner(null);
    const stash: InviteStash = {
      code: normalizeInviteCode(code),
      displayName: displayName.trim(),
      savedAt: new Date().toISOString(),
    };
    if (!onboardingComplete) {
      try {
        await inviteStashStorage.write(studentId, stash);
        onNeedsOnboarding(stash);
      } catch {
        setCode('');
        setDisplayName(stash.displayName);
        setBanner(t('student.enterCodeView.copy004'));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    try {
      const request = await bindRepository.create({ code: stash.code, display_name: stash.displayName });
      void track(AnalyticsEvent.BindCoachAction, { stage: 'submitted' });
      await inviteStashStorage.clear(studentId);
      onPending(request);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'INVITE_CODE_INVALID') {
        await inviteStashStorage.clear(studentId);
        setCode('');
        setDisplayName(stash.displayName);
        setBanner(BIND_NOTICES.invalidCode);
      } else if (
        error instanceof ApiError &&
        (error.code === 'BIND_REQUEST_ALREADY_PENDING' || error.code === 'BIND_ALREADY_BOUND')
      ) {
        onReload();
      } else {
        setCode('');
        setDisplayName(stash.displayName);
        setBanner(t('student.enterCodeView.copy004'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <GateFrame onBack={onBack} title={t('student.bindEnterCodeSubviews.copy001')}>
      <Text style={styles.detail}>{t('student.bindEnterCodeSubviews.copy002')}</Text>
      {notice ? <Notice>{notice}</Notice> : null}
      <TextField
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={500}
        numberOfLines={1}
        onChangeText={(value) => {
          const nextCode = (value.length > 12 ? extractInviteCode(value) : null) ?? normalizeInviteCode(value);
          setCode(nextCode);
          if (isValidInviteCode(nextCode)) setBanner(null);
        }}
        placeholder="XXXXXXXXXX"
        label={t('student.inviteCodeEntry.copy001')}
        helper={t('student.enterCodeViewModel.copy002')}
        mono
        style={styles.codeInput}
        value={isValidInviteCode(code) ? groupedInviteCode(code) : code}
      />
      <TextField
        maxLength={100}
        onChangeText={setDisplayName}
        placeholder={t('student.enterCodeView.copy002')}
        label={t('student.enterCodeView.copy001')}
        helper={t('student.enterCodeView.copy003')}
        value={displayName}
      />
      {banner ? <Text style={styles.error}>{banner}</Text> : null}
      <AppButton
        disabled={!valid || submitting}
        label={submitting ? t('student.accountSecuritySheets.copy018') : t('student.bindEnterCodeSubviews.copy005')}
        onPress={() => void submit()}
      />
      <TrainWithoutCoach disabled={submitting} studentId={studentId} />
    </GateFrame>
  );
}

function TrainWithoutCoach({ disabled, studentId }: { disabled: boolean; studentId: string }) {
  const store = useContext(SelfContext);
  const available = useSelfValue(s => s.available);
  if (!available || store?.owner !== studentId) return null;
  return <AppButton variant="secondary" disabled={disabled} label={t('self.mode.noCoach')}
    onPress={() => void store.choose('self')} />;
}

function PendingBindView({
  onBack,
  onCancelled,
  onReload,
  profile,
  request,
  studentId,
}: {
  onBack: () => void;
  onCancelled: () => void;
  onReload: () => void;
  profile: OnboardingProfile | null;
  request: BindRequest | null;
  studentId: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const now = useWaitingTime(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void screen(AnalyticsScreen.PendingBind);
  }, []);

  const refresh = () => {
    setRefreshing(true);
    onReload();
    setTimeout(() => setRefreshing(false), 350);
  };
  const cancel = async () => {
    if (!request || cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      await bindRepository.cancel(request.id);
      await inviteStashStorage.clear(studentId);
      onCancelled();
    } catch (caught) {
      if (caught instanceof ApiError && (caught.status === 409 || caught.status === 404)) {
        onCancelled();
      } else setError(t('student.pendingBindViewModel.copy001'));
    } finally {
      setCancelling(false);
    }
  };

  const coachName = request?.coach_display_name?.trim() ?? '';
  const subtitle = !coachName
    ? t('student.rn.pendingBind.withoutName')
    : t(/教练|教練|\bcoach\b/i.test(coachName) ? 'student.rn.pendingBind.namedCoach' : 'student.pendingBindView.copy002', [coachName]);
  const uploads = profile?.upload_attachment_ids.length ?? 0;
  return (
    <Screen>
      <View testID="pending-bind-header" style={[styles.topBar, styles.pendingHeader]}>
        <ProgressPageHeader title="" onBack={onBack} />
      </View>
      <ScrollView
        contentContainerStyle={styles.pendingContent}
        refreshControl={<RefreshControl onRefresh={refresh} refreshing={refreshing} tintColor={colors.gold500} />}>
        <Text style={styles.gateTitle}>{t('student.pendingBindView.copy001')}</Text>
        <Text style={styles.detail}>{subtitle}</Text>
        {request ? (
          <Card style={styles.waitCard}>
            <Text style={styles.clock}>◷</Text>
            <Text style={styles.waitText}>{t('student.pendingBindView.copy009', [elapsedLabel(request.submitted_at, now)])}</Text>
          </Card>
        ) : null}
        {profile?.completed_at || uploads > 0 ? (
          <Card style={styles.profileCard}>
            <Text style={styles.fieldLabel}>{t('student.pendingBindView.copy010')}</Text>
            {profile?.completed_at ? <Text style={styles.detail}>{t('student.pendingBindView.copy011')}</Text> : null}
            {uploads > 0 ? <Text style={styles.detail}>{t(uploads === 1 ? 'student.pendingBindView.copy012.one' : 'student.pendingBindView.copy012', [uploads])}</Text> : null}
          </Card>
        ) : null}
        <Text style={styles.hint}>{t('student.pendingBindView.copy003')}</Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <AppButton
          disabled={!request || cancelling}
          label={cancelling ? t('student.rn.bind.cancelling') : t('student.pendingBindView.copy004')}
          onPress={() =>
            Alert.alert(t('student.pendingBindView.copy005'), t('student.pendingBindView.copy007'), [
              { text: t('student.pendingBindView.copy006'), style: 'cancel' },
              { text: t('student.pendingBindView.copy004'), onPress: () => void cancel() },
            ])
          }
          variant="secondary"
        />
      </ScrollView>
    </Screen>
  );
}

function CompletionHandoffView({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <GateFrame title={t('student.onboardingWizardView.copy015')}>
      {failed ? (
        <>
          <Text style={styles.error}>{t('student.onboardingWizardView.copy016')}</Text>
          <AppButton label={t('student.onboardingWizardView.copy017')} onPress={onRetry} />
        </>
      ) : (
        <>
          <ActivityIndicator color={colors.gold500} size="large" />
          <Text style={styles.detail}>{t('student.onboardingWizardView.copy018')}</Text>
        </>
      )}
    </GateFrame>
  );
}

function Notice({ children }: { children: string }) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.notice}>
      <Text style={styles.detail}>{children}</Text>
    </View>
  );
}

function GateFrame({
  children,
  onBack,
  onLogout,
  title,
}: PropsWithChildren<{ onBack?: () => void; onLogout?: () => void; title: string }>) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const self = useContext(SelfContext);
  const logoutButton = (request: () => void) =>
    <AppButton accessibilityLabel={t('student.bindGateView.copy007')} label={t('student.bindGateView.copy006')} onPress={request} variant="link" />;
  return (
    <Screen>
      {onBack && <ProgressPageHeader title="" onBack={onBack} />}
      {onLogout ? (
        <View style={styles.topBar}>
          <View style={styles.topSpacer} />
          {self ? <CoachQueuesPaused.Provider value={true}>
            <PendingSetsSignOut Trigger={({ request }) => logoutButton(request)} />
          </CoachQueuesPaused.Provider> : logoutButton(onLogout)}
        </View>
      ) : null}
      <View style={styles.content}>
        <Card style={styles.card}>
          <Text style={styles.gateTitle}>{title}</Text>
          {children}
        </Card>
      </View>
    </Screen>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  topBar: { alignItems: 'center', flexDirection: 'row', minHeight: 52, paddingHorizontal: spacing.base },
  topSpacer: { flex: 1 },
  pendingHeader: { flexShrink: 0 },
  content: { flex: 1, justifyContent: 'center', padding: spacing.base },
  pendingContent: { gap: spacing.base, padding: spacing.base, paddingBottom: spacing.xl },
  card: { gap: spacing.base, padding: spacing.lg },
  gateTitle: { color: colors.textPrimary, ...typography.title2 },
  detail: { color: colors.textSecondary, lineHeight: 23, ...typography.body },
  fieldLabel: { color: colors.textPrimary, ...typography.bodyEmphasis },
  hint: { color: colors.textTertiary, lineHeight: 18, ...typography.footnote },
  codeInput: { fontSize: 24, letterSpacing: 2, textAlign: 'center' },
  notice: { backgroundColor: colors.bgInset, borderRadius: radius.md, padding: spacing.md },
  error: { color: colors.danger, ...typography.footnote },
  waitCard: { alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  clock: { color: colors.textPrimary, fontSize: 36 },
  waitText: { color: colors.textPrimary, ...typography.bodyEmphasis },
  profileCard: { gap: spacing.sm, padding: spacing.base },
});
