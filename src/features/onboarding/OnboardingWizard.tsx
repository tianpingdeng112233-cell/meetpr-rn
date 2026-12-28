import { coachFeedback } from '@/navigation/student-feedback';
import { t } from '@/i18n';

import { useEffect, useState, useMemo, useRef } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AnalyticsEvent, AnalyticsScreen, screen, track } from '@/analytics';
import { ApiError } from '@/api/client';
import {
  onboardingRepository,
  profileAfterWrite,
  type InjuryConsentChange,
  type OnboardingProfile,
} from '@/api/domains/onboarding';
import { AppButton, useColors, type Colors, spacing, typography } from '@/design';

import {
  canAdvance,
  completionValidationResult,
  createEmptyOnboardingForm,
  fullOnboardingPatch,
  invalidFieldsForStep,
  mergeServerAndDraft,
  usesOnboardingDraft,
  ONBOARDING_STEP_COUNT,
  getOnboardingStepTitles,
  onboardingPatchForStep,
  resumeStep,
  type OnboardingErrorField,
  type OnboardingForm,
  type OnboardingStep,
} from './model';
import { OnboardingStepContent } from './OnboardingSteps';
import { afterGrant, clearDraftInjuries, finishConsentAction, resumeConsent, withoutInjuries } from './injury-consent';
import { useActiveStudent } from './useActiveStudent';
import { onboardingDraftStorage } from './storage';

const STEP_ANALYTICS_NAMES = [
  'basics',
  'background',
  'lifts',
  'supplement',
] as const;

type Props = {
  onCompleted: (profile: OnboardingProfile) => void;
  onExit: () => void;
  profile: OnboardingProfile | null;
  studentId: string;
  visible: boolean;
};

export function OnboardingWizard({
  onCompleted,
  onExit,
  profile,
  studentId,
  visible,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [form, setForm] = useState<OnboardingForm>(() => createEmptyOnboardingForm());
  const [usedDraft, setUsedDraft] = useState(false);
  const { current } = useActiveStudent(studentId, visible);
  const [consent, setConsent] = useState(() => resumeConsent(undefined, null));
  // A successful grant or withdrawal survives retries and subsequent checkbox changes.
  const confirmedConsent = useRef<OnboardingProfile['injury_consent'] | InjuryConsentChange>(undefined);
  const [step, setStep] = useState<OnboardingStep>(1);
  const [loadState, setLoadState] = useState<'loading' | 'failed' | 'ready'>('loading');
  const [readAttempt, setReadAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [completionError, setCompletionError] = useState<string | null>(null);
  const [errorFields, setErrorFields] = useState<Set<OnboardingErrorField>>(new Set());

  // Reset before committing a reopened modal so the old form never flashes.
  const [previousVisible, setPreviousVisible] = useState(visible);
  if (visible !== previousVisible) {
    setPreviousVisible(visible);
    if (visible) setLoadState('loading');
  }

  useEffect(() => {
    if (!visible) return;
    let active = true;
    // BindGate's snapshot can predate a grant, a withdrawal or a previous wizard visit.
    void Promise.all([
      onboardingDraftStorage.read(studentId),
      onboardingRepository.get(studentId).catch(() => undefined),
    ]).then(([draft, latest]) => {
      if (!active || !current()) return;
      confirmedConsent.current = latest?.injury_consent;
      const restored = resumeConsent(latest, draft);
      const discardGrant = draft?.injuryGrantCreated && !restored.owned;
      const local = !discardGrant ? draft : restored.startedWithNone
        ? clearDraftInjuries(draft)
        : { ...draft, injuryGrantCreated: false, injuryChecked: false };
      const source = latest === undefined ? profile : latest;
      const merged = mergeServerAndDraft(source, local);
      setUsedDraft(usesOnboardingDraft(source, local));
      if (discardGrant && local) {
        void onboardingDraftStorage.write(studentId, local)
          .catch(() => setSaveBanner(t('student.onboardingWizardViewModel.copy004')));
      }
      setConsent(restored);
      setForm(merged);
      setStep(resumeStep(merged));
      setSaveBanner(null);
      setCompletionError(null);
      setErrorFields(new Set());
      setLoadState('ready');
      void screen(AnalyticsScreen.OnboardingWizard);
    }, () => {
      // A failed read may hide a grant we still need to withdraw.
      if (active && current()) setLoadState('failed');
    });
    return () => {
      active = false;
    };
  }, [current, profile, readAttempt, studentId, visible]);

  useEffect(() => {
    if (!visible || loadState !== 'ready' || !current()) return;
    void track(AnalyticsEvent.OnboardingStep, {
      step_name: STEP_ANALYTICS_NAMES[step - 1],
      step_index: step,
    });
  }, [current, loadState, step, visible]);

  const update = (patch: Partial<OnboardingForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setErrorFields((current) => {
      const next = new Set(current);
      Object.keys(patch).forEach((field) => next.delete(field as keyof OnboardingForm));
      return next;
    });
    setCompletionError(null);
  };

  const persistDraft = (next = consent, values = form) =>
    onboardingDraftStorage.write(studentId, {
      form: values, injuryGrantCreated: next.owned, injuryChecked: next.checked,
      savedAt: new Date().toISOString(),
    });

  const clearInjuries = async () => {
    if (consent.owned) await onboardingRepository.deleteInjuryConsent('withdraw');
    if (!current()) return;
    if (consent.owned) confirmedConsent.current = 'withdraw';
    const next = consent.owned
      ? { checked: false, owned: false, startedWithNone: true }
      : { ...consent, checked: false };
    const empty = { injuryAreas: [], injuryNotes: '' };
    setConsent(next);
    update(empty);
    await persistDraft(next, { ...form, ...empty });
  };

  const toggleConsent = async () => {
    if (editing || !current()) return;
    if (!consent.checked) {
      setConsent({ ...consent, checked: true });
      setCompletionError(null);
      return;
    }
    setEditing(true);
    try {
      await clearInjuries();
      if (current()) coachFeedback.android(t('injury.cleared'), ToastAndroid.SHORT);
    } catch {
      if (current()) setCompletionError(t('injury.error'));
    } finally {
      if (current()) setEditing(false);
    }
  };

  const bestEffortPatch = async (currentStep: OnboardingStep) => {
    try {
      if (!current()) return;
      const saved = await onboardingRepository.upsert(withoutInjuries(onboardingPatchForStep(form, currentStep)));
      // A new account may not have had a profile before its first step was saved.
      if (current() && saved.competition_event !== undefined && !form.competitionEvent) {
        update({ competitionEvent: saved.competition_event ?? 'three_lift' });
      }
      setSaveBanner(null);
    } catch {
      setSaveBanner(t('student.onboardingWizardViewModel.copy004'));
    }
  };

  const saveAndExit = async () => {
    if (editing || loadState !== 'ready' || !current()) return;
    setEditing(true);
    try {
      await persistDraft();
      await bestEffortPatch(step);
      if (!current()) return;
      void track(AnalyticsEvent.FlowCancel, { flow: 'onboarding', from_screen: AnalyticsScreen.OnboardingWizard });
      onExit();
    } catch {
      if (current()) setCompletionError(t('student.onboardingWizardViewModel.copy002'));
    } finally {
      setEditing(false);
    }
  };

  const finish = async () => {
    setCompletionError(null);
    try {
      if (!current()) return;
      const action = finishConsentAction(consent);
      if (action === 'grant') {
        await onboardingRepository.grantInjuryConsent();
        if (!current()) return;
        confirmedConsent.current = 'grant';
        const next = afterGrant(consent);
        setConsent(next);
        await persistDraft(next);
      } else if (action === 'withdraw') await clearInjuries();
    } catch {
      if (current()) setCompletionError(t('injury.error'));
      return;
    }

    try {
      if (!current()) return;
      const patch = fullOnboardingPatch(form);
      await onboardingRepository.upsert(consent.checked ? patch : withoutInjuries(patch));
    } catch (error) {
      setCompletionError(
        error instanceof ApiError && error.code === 'ONE_RM_LOCKED'
          ? t('student.onboardingWizardViewModel.copy001')
          : t('student.onboardingWizardViewModel.copy002'),
      );
      return;
    }

    try {
      if (!current()) return;
      const completed = await onboardingRepository.complete();
      if (!current()) return;
      await onboardingDraftStorage.clear(studentId);
      if (!current()) return;
      void track(AnalyticsEvent.OnboardingComplete, {
        n_steps_filled: ONBOARDING_STEP_COUNT, used_draft_resume: usedDraft,
      });
      coachFeedback.android(t(consent.checked ? 'injury.finished' : 'injury.skipped'), ToastAndroid.SHORT);
      onCompleted(profileAfterWrite(completed, confirmedConsent.current));
    } catch (error) {
      const validation = completionValidationResult(error);
      if (validation) {
        setErrorFields(validation.errorFields);
        setStep(validation.step);
        setCompletionError(t('student.rn.onboarding.completeRequired'));
      } else {
        setCompletionError(t('student.onboardingWizardViewModel.copy002'));
      }
    }
  };

  const advance = async () => {
    if (editing || !current()) return;
    const invalid = invalidFieldsForStep(form, step);
    if (invalid.length > 0) {
      setErrorFields(new Set(invalid));
      return;
    }
    setEditing(true);
    try {
      await persistDraft();
      if (step === ONBOARDING_STEP_COUNT) await finish();
      else {
        await bestEffortPatch(step);
        if (current()) setStep((step + 1) as OnboardingStep);
      }
    } catch {
      if (current()) setCompletionError(t('student.onboardingWizardViewModel.copy002'));
    } finally {
      setEditing(false);
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={loadState === 'failed' ? onExit : () => void saveAndExit()} visible={visible}>
      <SafeAreaView style={styles.root}>
        {loadState === 'failed' ? (
          <View style={styles.loading}>
            <Text accessibilityRole="alert" style={styles.error}>{t('student.trainingHistoryView.copy022')}</Text>
            <AppButton label={t('student.trainingHistoryView.copy023')} style={styles.retry} onPress={() => {
              setLoadState('loading');
              setReadAttempt(attempt => attempt + 1);
            }} />
          </View>
        ) : loadState === 'loading' ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.gold500} size="large" />
          </View>
        ) : (
          // Without a behavior the view never moves on Android, so the keyboard covered lower fields.
          <KeyboardAvoidingView behavior="padding" style={styles.root}>
            <View style={styles.nav}>
              <Pressable disabled={editing} onPress={() => void saveAndExit()}>
                <Text style={[styles.exit, editing && styles.disabled]}>{t('student.onboardingWizardView.copy011')}</Text>
              </Pressable>
              <Text style={styles.stepLabel}>{t('student.rn.onboarding.stepProgress', [step, ONBOARDING_STEP_COUNT])}</Text>
              <View style={styles.navSpacer} />
            </View>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${(step / ONBOARDING_STEP_COUNT) * 100}%` }]} />
            </View>
            <ScrollView
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}>
              <Text style={styles.title}>{getOnboardingStepTitles()[step - 1]}</Text>
              <OnboardingStepContent
                consent={{ checked: consent.checked, busy: editing, onToggle: () => void toggleConsent() }}
                errorFields={errorFields}
                form={form}
                step={step}
                update={update}
              />
              {saveBanner ? <Text style={styles.saveBanner}>{saveBanner}</Text> : null}
            </ScrollView>
            {completionError ? <Text accessibilityRole="alert" style={styles.error}>{completionError}</Text> : null}
            <View style={styles.footer}>
              <AppButton haptic="none"
                disabled={editing || step === 1}
                label={t('student.onboardingWizardView.copy012')}
                onPress={() => setStep((step - 1) as OnboardingStep)}
                style={styles.back}
                variant="secondary"
              />
              <AppButton
                disabled={editing || !canAdvance(form, step)}
                label={
                  editing
                    ? t('student.progression.saving')
                    : step === ONBOARDING_STEP_COUNT
                      ? t('student.onboardingWizardView.copy013')
                      : t('student.onboardingWizardView.copy014')
                }
                onPress={() => void advance()}
                style={styles.next}
              />
            </View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  root: { backgroundColor: colors.bgBase, flex: 1 },
  loading: { alignItems: 'center', flex: 1, justifyContent: 'center' },
  retry: { alignSelf: 'center' },
  nav: { alignItems: 'center', flexDirection: 'row', minHeight: 52, paddingHorizontal: spacing.base },
  exit: { color: colors.textPrimary, width: 112, ...typography.body },
  disabled: { opacity: 0.35 },
  stepLabel: { color: colors.textSecondary, flex: 1, textAlign: 'center', ...typography.bodyEmphasis },
  navSpacer: { width: 112 },
  progressTrack: { backgroundColor: colors.bgStack, height: 3 },
  progressFill: { backgroundColor: colors.gold500, height: 3 },
  content: { gap: spacing.lg, padding: spacing.base, paddingBottom: spacing.xl },
  title: { color: colors.textPrimary, ...typography.title1 },
  saveBanner: { backgroundColor: colors.bgInset, color: colors.textSecondary, padding: spacing.md, ...typography.footnote },
  error: { color: colors.danger, textAlign: 'center', ...typography.footnote },
  footer: { borderTopColor: colors.borderDefault, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: spacing.md, padding: spacing.base },
  back: { flex: 1 },
  next: { flex: 2 },
});
