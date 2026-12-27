import { CoachQueuesPaused, SelfContext, useSelfValue } from '@/features/self-train/context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useUnboundShell } from '@/navigation/unbound-shell';
import { weekDatesFor } from '../week-dates';
import { readPendingSets } from './queue';
import { useContext, useLayoutEffect, useEffect, useRef, useState, type ComponentType } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { ActivityIndicator, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useSessionStore } from '@/api/session';
import { AppButton, font, fontMetrics, radius, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import { pendingSetCount, useSetSync } from './runtime';

type SignOutActionProps = {
  Trigger?: ComponentType<{ request: () => void }>;
  onChecking?: (checking: boolean) => void;
  onDelete?: () => Promise<void>;
  onSignOut?: () => Promise<void>;
};

export function PendingSetsSignOut(props: SignOutActionProps) {
  const studentId = useSessionStore(state => state.user?.id ?? '');
  const paused = useContext(CoachQueuesPaused);
  return useUnboundShell() || paused ? <PausedSignOut studentId={studentId} {...props} /> : <LiveSignOut studentId={studentId} {...props} />;
}

function PausedSignOut({ studentId, ...props }: SignOutActionProps & { studentId: string }) {
  const [count, setCount] = useState(0);
  const checkPending = async () => {
    const stored = pendingSetCount(await readPendingSets(AsyncStorage, studentId));
    setCount(stored);
    return stored > 0;
  };
  return <SignOut {...props} studentId={studentId} count={count} checkPending={checkPending} />;
}

function LiveSignOut({ studentId, ...props }: SignOutActionProps & { studentId: string }) {
  const { queue, snapshot } = useSetSync(studentId);
  return <SignOut {...props} studentId={studentId} count={pendingSetCount(snapshot.pending)}
    checkPending={async () => { await queue.ready; return queue.pending().length > 0; }}
    upload={() => queue.sendNow(undefined, true)} />;
}

function SignOut({ studentId, count: coachedCount, checkPending, upload, Trigger, onSignOut, onDelete, onChecking }: SignOutActionProps & {
  studentId: string; count: number; checkPending: () => Promise<boolean>; upload?: () => void;
}) {
  const self = useContext(SelfContext);
  const selfCount = useSelfValue(s => Object.keys(s.pending).length) ?? 0;
  const count = coachedCount + selfCount;
  const client = useQueryClient();
  const [unknown, setUnknown] = useState(false);
  const [dialog, setDialog] = useState<symbol>();
  const currentIntent = useRef<symbol | null>(null);
  const checking = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      currentIntent.current = null;
      if (checking.current) onChecking?.(false);
      checking.current = false;
    };
  }, [studentId, self, onChecking]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const loggingOut = useRef(false);
  const logout = async (intent: symbol) => {
    if (currentIntent.current !== intent || loggingOut.current || useSessionStore.getState().user?.id !== studentId) return;
    currentIntent.current = null; loggingOut.current = true; setBusy(true); setDialog(undefined); setUploading(false);
    try {
      if (onDelete) return await onDelete();
      // The custom action withdraws consent and must close the network gate immediately.
      if (!onSignOut) {
        await weekDatesFor(studentId, client).beforeLogout();
        if (useSessionStore.getState().user?.id !== studentId) return;
      }
      client.clear();
      await (onSignOut ?? useSessionStore.getState().logout)();
    }
    finally { loggingOut.current = false; setBusy(false); }
  };
  useEffect(() => {
    if (dialog && uploading && count === 0 && !onDelete) void logout(dialog);
    // logout reads current session identity; only a pending count change can finish this intent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploading, count, dialog]);
  const cancel = () => {
    if (dialog !== currentIntent.current) return;
    currentIntent.current = null;
    setUploading(false);
    setDialog(undefined);
  };
  const request = () => {
    if (!mounted.current || checking.current || loggingOut.current || dialog) return;
    const intent = Symbol();
    currentIntent.current = intent;
    checking.current = true;
    setBusy(true);
    onChecking?.(true);
    void (async () => {
      let pending = true;
      let failed = false;
      try {
        pending = await checkPending();
        await self?.settled();
        failed = !!self?.readFailed;
      } catch { failed = true; }
      if (currentIntent.current !== intent) return;
      checking.current = false;
      setBusy(false);
      onChecking?.(false);
      setUnknown(failed);
      if (failed || pending || (self && Object.keys(self.snapshot().pending).length)) setDialog(intent);
      else await logout(intent);
    })();
  };
  return <>
    {Trigger ? <Trigger request={request} /> : <AppButton variant="secondary" icon="logout" label={t('student.myProfileView.copy013')} disabled={busy} onPress={request} />}
    {dialog ? <PendingSetsDialog unknown={unknown} count={count} uploading={uploading} cancel={cancel} body={t(onDelete ? 'student.accountSecuritySheets.copy005' : 'student.setSync.logoutBody')}
      skipLabel={onDelete && t('student.accountSecuritySheets.copy012')}
      uploadLabel={t(onDelete ? 'student.setSync.retry' : 'student.setSync.uploadLogout')}
      onUpload={!unknown && (upload || (!coachedCount && selfCount)) ? () => {
        if (dialog !== currentIntent.current) return;
        if (onDelete) cancel();
        else setUploading(true);
        void self?.flush();
        upload?.();
      } : undefined} skip={() => void logout(dialog)} /> : null}
  </>;
}

export function PendingSetsDialog({ unknown, count, uploading, cancel, body, uploadLabel, onUpload, skip, skipLabel }: {
  unknown?: boolean; count: number; uploading: boolean; cancel: () => void; body: string; uploadLabel: string; onUpload?: () => void; skip?: () => void; skipLabel?: string;
}) {
  const colors = useColors();
  return <Modal visible transparent animationType="none" onRequestClose={cancel}>
      <View style={{ flex: 1, justifyContent: 'center', padding: spacing.xl, backgroundColor: colors.numberPadScrim }}>
        <View accessibilityViewIsModal style={{ backgroundColor: colors.surfaceCard, borderRadius: radius.card, overflow: 'hidden' }}>
          <View style={{ padding: spacing.xl, gap: spacing.sm }}>
            <Text style={{ ...font.body(fontMetrics.size18, 'bold'), color: colors.textPrimary }}>{unknown ? t('student.setSync.unreadable') : t('student.setSync.logoutTitle', [count])}</Text>
            <Text style={{ ...font.body(fontMetrics.size14), color: colors.textSecondary }}>{body}</Text>
            {uploading ? <View accessibilityRole="progressbar" accessibilityLabel={t('student.setSync.logoutProgress', [count])} style={{ flexDirection: 'row', gap: spacing.sm }}>
              <ActivityIndicator color={colors.goldText} /><Text style={{ color: colors.goldText }}>{t('student.setSync.logoutProgress', [count])}</Text>
            </View> : null}
          </View>
          {onUpload && <SignOutAction label={uploadLabel} primary onPress={onUpload} />}
          {skip ? <SignOutAction label={skipLabel ?? t('student.setSync.logoutNow')} onPress={skip} /> : null}
          <SignOutAction label={t('student.added.cancel')} onPress={cancel} />
        </View>
      </View>
    </Modal>;
}

function SignOutAction({ label, primary, onPress }: { label: string; primary?: boolean; onPress: () => void }) {
  const colors = useColors();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    style={{ minHeight: spacing.minimumHitTarget, alignItems: 'center', justifyContent: 'center', padding: spacing.md, borderTopWidth: spacing.point1, borderTopColor: colors.borderDefault }}>
    <Text style={{ ...font.body(fontMetrics.size15, primary ? 'bold' : 'regular'), color: primary ? colors.goldText : colors.textPrimary }}>{label}</Text>
  </Pressable>;
}
