import { chatVideoOutbox } from '@/features/chat/chat-videos';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { bindKeys, useMineBindRequest, type BindRequest } from '@/api/domains/bind';
import { useSessionStore } from '@/api/session';
import { AppButton } from '@/design';
import { useStudentFeedback } from '@/navigation/student-feedback';
import { MyProfileDivider } from '@/features/profile/components';
import { ProfilePageRow } from '@/features/profile/ProfilePage';
import { pendingSetCount, useSetSync } from '@/features/training/set-sync/runtime';
import { PendingSetsDialog } from '@/features/training/set-sync/PendingSetsSignOut';
import { unbindTrainingCoach } from '@/features/onboarding/offline-binding';
import { t } from '@/i18n';
import { AccountDialog } from './AccountDialog';

export function UnbindCoachRow({ studentId }: { studentId: string }) {
  const binding = useMineBindRequest().data?.bind_request;
  if (!binding || binding.status !== 'accepted' || binding.ended_at || binding.student_id !== studentId) return null;
  return <BoundCoachRow key={binding.id} studentId={studentId} binding={binding} />;
}

function BoundCoachRow({ studentId, binding }: { studentId: string; binding: BindRequest }) {
  const client = useQueryClient();
  const feedback = useStudentFeedback();
  const { queue, snapshot } = useSetSync(studentId);
  const count = pendingSetCount(snapshot.pending);
  const [step, setStep] = useState<'idle' | 'confirm' | 'pending' | 'syncing'>('idle');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const name = binding.coach_display_name?.trim() || t('student.dashboardView.copy003');
  const confirm = useCallback(async () => {
    if (sending.current || useSessionStore.getState().user?.id !== studentId) return;
    sending.current = true;
    try {
      await queue.ready;
      setBusy(true);
      if (useSessionStore.getState().user?.id !== studentId) return;
      if (queue.pending().length) { setStep('pending'); return; }
      setStep('confirm');
      const response = await unbindTrainingCoach(studentId, binding.id, () => useSessionStore.getState().user?.id === studentId);
      if (!response || useSessionStore.getState().user?.id !== studentId) return;
      setStep('idle');
      if (response.bind_request?.status === 'accepted' && !response.bind_request.ended_at) {
        feedback.toast(t('account.unbind.failed'), true);
      } else {
        chatVideoOutbox.setContext(studentId, null);
      }
      await client.cancelQueries({ queryKey: bindKeys.mine });
      if (useSessionStore.getState().user?.id !== studentId) return;
      client.setQueryData(bindKeys.mine, response);
    } catch {
      setStep('idle'); feedback.toast(t('account.unbind.failed'), true);
    } finally { sending.current = false; setBusy(false); }
  }, [binding.id, client, feedback, queue, studentId]);
  useEffect(() => {
    if (step !== 'syncing') return;
    let waiting = true;
    const afterSync = () => {
      if (waiting && !queue.pending().length) { waiting = false; void confirm(); }
    };
    const stop = queue.subscribe(afterSync);
    void queue.ready.then(afterSync);
    return () => { waiting = false; stop(); };
  }, [step, queue, confirm]);
  const cancel = () => { if (!sending.current) setStep('idle'); };
  return <>
    <ProfilePageRow singleLine title={t('account.unbind')} value={name} onPress={() => setStep('confirm')} /><MyProfileDivider inset />
    {step === 'confirm' ? <AccountDialog title={t('account.unbind.title', [name])} message={t('account.unbind.body')} close={cancel}>
      <AppButton variant="secondary" label={t('chat.cancel')} onPress={cancel} disabled={busy} style={{ flex: 1 }} />
      <AppButton variant="danger" label={t('account.unbind.confirm')} onPress={confirm} disabled={busy} style={{ flex: 1, borderRadius: 26 }} />
    </AccountDialog> : null}
    {step === 'pending' || step === 'syncing' ? <PendingSetsDialog count={count} uploading={step === 'syncing'} cancel={cancel}
      body={t('account.unbind.pending', [count])} uploadLabel={t('account.unbind.sync')} onUpload={() => { setStep('syncing'); queue.sendNow(undefined, true); }} /> : null}
  </>;
}
