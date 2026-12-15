import type { OnboardingProfile, OnboardingUpsertInput } from '@/api/domains/onboarding';
import type { OnboardingDraft } from './model';

type InjuryProfile = Pick<OnboardingProfile, 'injury_areas' | 'injury_notes' | 'injury_consent'>;

function hasInjuryContent(profile: InjuryProfile | null | undefined) {
  return Boolean(profile?.injury_areas?.length || profile?.injury_notes?.trim());
}

// null is the repository's 404 result. An unavailable read has no authority to delete.
export function injuryConsent(profile: InjuryProfile | null | undefined) {
  if (profile === undefined) return { status: 'unknown', explicit: false } as const;
  if (profile === null) return { status: 'none', explicit: true } as const;
  if (profile.injury_consent) return { status: profile.injury_consent.status, explicit: true } as const;
  return { status: hasInjuryContent(profile) ? 'granted' : 'none', explicit: false } as const;
}

export function resumeConsent(profile: InjuryProfile | null | undefined,
  draft: Pick<OnboardingDraft, 'injuryGrantCreated' | 'injuryChecked'> | null) {
  const { explicit, status } = injuryConsent(profile);
  const granted = explicit && status === 'granted';
  const owned = !!draft?.injuryGrantCreated && (granted || status === 'unknown');
  return {
    checked: granted && (owned || !!draft?.injuryChecked),
    owned,
    startedWithNone: explicit && status === 'none',
  };
}

export type WizardConsent = ReturnType<typeof resumeConsent>;

export function afterGrant(state: WizardConsent) {
  return { ...state, owned: state.owned || state.startedWithNone };
}

export function finishConsentAction(state: WizardConsent) {
  return state.checked ? 'grant' : state.owned ? 'withdraw' : null;
}

export function withoutInjuries(patch: OnboardingUpsertInput) {
  const { injury_notes, injury_areas, ...rest } = patch;
  return rest;
}

export function injuryEditorState(profile: InjuryProfile | null | undefined, checked: boolean, unsaved: boolean) {
  const { status } = injuryConsent(profile);
  const grantFirst = status === 'none' && checked;
  return {
    status,
    grantFirst,
    canSave: status === 'granted' || grantFirst,
    visible: status === 'granted' && !unsaved && hasInjuryContent(profile),
  };
}

export function shouldPrompt(status: ReturnType<typeof injuryConsent>['status'], seen: boolean, blocked: boolean) {
  return status === 'pending' && !seen && !blocked;
}

export function isSameStudent(studentId: string, activeId: string | undefined) {
  return !!studentId && studentId === activeId;
}

export function clearDraftInjuries(draft: OnboardingDraft): OnboardingDraft {
  return {
    ...draft, injuryGrantCreated: false, injuryChecked: false,
    form: { ...draft.form, injuryNotes: '', injuryAreas: [] },
  };
}

// Policy v2.4 (Chinese only) carries the injury-consent section; elsewhere open the policy top.
export function injuryPolicyUrl(track: 'china' | 'global', policyUrl: string) {
  return track === 'china' ? 'https://meetpr.cn/privacy/#injury-consent' : policyUrl;
}
