import { useStudentFeedback } from '@/navigation/student-feedback';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, ToastAndroid } from 'react-native';
import {
  cacheOnboardingWrite, onboardingKeys, onboardingRepository,
  type InjuryConsentChange, type OnboardingProfile, type OnboardingUpsertInput,
} from '@/api/domains/onboarding';
import { onboardingDraftStorage } from '@/features/onboarding/storage';
import { useActiveStudent } from '@/features/onboarding/useActiveStudent';
import { t } from '@/i18n';

type Action = { type: 'agree' | 'withdraw' | 'reject' }
  | { type: 'save'; grantFirst: boolean; patch: OnboardingUpsertInput };

export function useInjuryActions(studentId: string, onSuccess: () => void) {
  const feedback = useStudentFeedback();
  const client = useQueryClient();
  const { sameAccount, current } = useActiveStudent(studentId);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'injury.error' | 'injury.unsaved' | null>(null);

  const run = async (action: Action) => {
    if (sending.current || !current()) return;
    sending.current = true;
    setBusy(true);
    const queryKey = onboardingKeys.profile(studentId);
    let writingProfile = false;
    let change: InjuryConsentChange | undefined;
    try {
      // A wizard must never withdraw a later record-page grant, even after a crash.
      if (action.type === 'save' || action.type === 'agree') {
        await onboardingDraftStorage.releaseInjuryGrant(studentId);
        if (!sameAccount()) return;
      }
      if (action.type === 'agree' || (action.type === 'save' && action.grantFirst)) {
        await onboardingRepository.grantInjuryConsent();
        change = 'grant';
        if (!sameAccount()) return;
      }
      let saved: OnboardingProfile | undefined;
      if (action.type === 'save') {
        writingProfile = true;
        saved = await onboardingRepository.upsert(action.patch);
      } else if (action.type !== 'agree') {
        await onboardingRepository.deleteInjuryConsent(action.type);
        change = action.type;
      }
      // Never repeat a successful server mutation to retry local cleanup.
      const cleared = await onboardingDraftStorage.clearInjuries(studentId)
        .catch(() => onboardingDraftStorage.clearInjuries(studentId))
        .then(() => true, () => false);
      if (!sameAccount()) return;
      cacheOnboardingWrite(client, studentId, saved, change);
      if (!current()) return;
      setError(null);
      onSuccess();
      const receipt = action.type === 'save' ? 'injury.saved' : action.type === 'agree' ? 'injury.agreed' : 'injury.deleted';
      feedback.android(t(cleared ? receipt : 'injury.cleanupFailed'), cleared ? ToastAndroid.SHORT : ToastAndroid.LONG);
    } catch {
      if (!sameAccount()) return;
      if (current()) setError(writingProfile ? 'injury.unsaved' : 'injury.error');
      if (change) cacheOnboardingWrite(client, studentId, undefined, change);
      else if (writingProfile) await client.invalidateQueries({ queryKey });
    } finally {
      sending.current = false;
      if (current()) setBusy(false);
    }
  };

  const confirmDelete = (reason: 'withdraw' | 'reject') => {
    const withdraw = reason === 'withdraw';
    Alert.alert(t(withdraw ? 'injury.withdrawTitle' : 'injury.rejectTitle'),
      t(withdraw ? 'injury.withdrawBody' : 'injury.rejectBody'), [
        { text: t('student.accountSecuritySheets.copy013'), style: 'cancel' },
        { text: t(withdraw ? 'injury.withdrawConfirm' : 'student.videoAttachmentV3Controls.copy005'),
          style: 'destructive', onPress: () => void run({ type: reason }) },
      ]);
  };
  return { busy, error, run, confirmDelete };
}
