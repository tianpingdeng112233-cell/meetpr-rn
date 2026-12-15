import { expect, test } from '@jest/globals';
import { OnboardingProfileSchema } from '@/api/domains/onboarding';
import { isSameStudent, withoutInjuries, shouldPrompt, injuryConsent, injuryEditorState, resumeConsent, afterGrant, finishConsentAction } from '../injury-consent';

const history = { injury_areas: ['knee'], injury_notes: null };
const consent = (status: 'none' | 'granted' | 'pending') => ({
  status, granted_at: status === 'granted' ? '2026-12-15T08:00:00Z' : null, notice_version: status === 'granted' ? 'v2.2' : null,
});

test('explicit injury consent wins over content, 404 is none, failed reads and legacy data never imply explicit none', () => {
  for (const status of ['none', 'pending', 'granted'] as const) {
    const wire = { ...history, injury_consent: consent(status) };
    const parsed = OnboardingProfileSchema.pick({ injury_consent: true, injury_notes: true, injury_areas: true }).parse(wire);
    expect(parsed).toEqual(wire);
    expect(injuryConsent(parsed)).toEqual({ status, explicit: true });
  }
  expect(injuryConsent(null)).toEqual({ status: 'none', explicit: true });
  expect(injuryConsent(undefined)).toEqual({ status: 'unknown', explicit: false });
  expect(injuryConsent(history)).toEqual({ status: 'granted', explicit: false });
  expect(injuryConsent({ injury_areas: [], injury_notes: 'pain' })).toEqual({ status: 'granted', explicit: false });
  expect(injuryConsent({ injury_areas: [], injury_notes: ' ' })).toEqual({ status: 'none', explicit: false });
});

test('only a successful grant from explicit none creates a withdrawal obligation', () => {
  for (const initial of [null, { ...history, injury_consent: consent('none') }]) {
    const start = resumeConsent(initial, null);
    expect(start).toMatchObject({ checked: false, owned: false });
    expect(afterGrant(start).owned).toBe(true);
  }
  for (const initial of [undefined, { ...history, injury_consent: consent('pending') },
    { ...history, injury_consent: consent('granted') }, { injury_areas: [], injury_notes: null }]) {
    expect(afterGrant(resumeConsent(initial, null)).owned).toBe(false);
  }
});

test('restore only an explicit grant, keep the obligation offline and discard it for legacy or pending', () => {
  const draft = { injuryGrantCreated: true, injuryChecked: true };
  expect(resumeConsent({ ...history, injury_consent: consent('granted') }, draft)).toMatchObject({ checked: true, owned: true });
  const offline = resumeConsent(undefined, draft);
  expect(offline).toMatchObject({ checked: false, owned: true });
  expect(finishConsentAction(offline)).toBe('withdraw');
  for (const initial of [null, history, { ...history, injury_consent: consent('pending') }]) {
    const state = resumeConsent(initial, draft);
    expect(state).toMatchObject({ checked: false, owned: false });
    expect(finishConsentAction(state)).toBeNull();
  }
});

test('only a saved grant can show visibility and pending records remain read-only', () => {
  const granted = { ...history, injury_consent: consent('granted') };
  const pending = { ...history, injury_consent: consent('pending') };
  expect(injuryEditorState({ ...granted, injury_areas: [], injury_notes: '  ' }, false, false).visible).toBe(false);
  expect(injuryEditorState({ ...granted, injury_areas: [], injury_notes: 'Pain' }, false, false).visible).toBe(true);
  expect(injuryEditorState(null, false, false)).toMatchObject({ canSave: false, visible: false });
  expect(injuryEditorState(null, true, false)).toMatchObject({ canSave: true, grantFirst: true, visible: false });
  expect(injuryEditorState(pending, true, false)).toMatchObject({ canSave: false, visible: false });
  expect(injuryEditorState(granted, true, true)).toMatchObject({ canSave: true, grantFirst: false, visible: false });
  expect(injuryEditorState(granted, false, false)).toMatchObject({ canSave: true, visible: true });
});

test('only pending students without a previous prompt see the sheet after startup overlays', () => {
  expect(shouldPrompt('pending', false, false)).toBe(true);
  expect(shouldPrompt('pending', false, true)).toBe(false);
  expect(shouldPrompt('pending', true, false)).toBe(false);
  for (const status of ['none', 'unknown', 'granted'] as const) expect(shouldPrompt(status, false, false)).toBe(false);
});

test('account checks require the same signed-in student', () => {
  expect(isSameStudent('A', 'A')).toBe(true);
  expect(isSameStudent('A', 'B')).toBe(false);
  expect(isSameStudent('A', undefined)).toBe(false);
  expect(isSameStudent('', '')).toBe(false);
});

test('checked completion requires a grant, unchecked completion omits even null injury keys', () => {
  const state = resumeConsent(null, null);
  expect(finishConsentAction({ ...state, checked: true })).toBe('grant');
  expect(finishConsentAction(state)).toBeNull();
  expect(withoutInjuries({ injury_areas: null, injury_notes: null, note_to_coach: 'Keep' })).toEqual({ note_to_coach: 'Keep' });
});
