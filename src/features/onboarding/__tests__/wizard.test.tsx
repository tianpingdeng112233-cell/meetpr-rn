import { setLocaleOverride, t } from '@/i18n';

import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { onboardingRepository, OnboardingProfileSchema, type OnboardingProfile } from '@/api/domains/onboarding';

import { AnalyticsEvent, AnalyticsScreen, screen, track } from '@/analytics';
import { useSessionStore } from '@/api/session';
import { UNIT_LABELS, INJURY_AREA_LABELS } from '../catalog';
import { DateWheel, DiscreteSlider, sliderValueAt } from '../controls';
import { createEmptyOnboardingForm, fullOnboardingPatch, type OnboardingForm } from '../model';
import { OnboardingStepContent } from '../OnboardingSteps';
import { OnboardingWizard } from '../OnboardingWizard';
import { onboardingDraftStorage } from '../storage';

jest.mock('@react-native-async-storage/async-storage', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-async-storage/async-storage/jest/async-storage-mock');
});
jest.mock('@react-native-community/netinfo', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-community/netinfo/jest/netinfo-mock');
});

jest.mock('@/analytics', () => ({
  ...jest.requireActual<typeof import('@/analytics')>('@/analytics'),
  screen: jest.fn(async () => {}),
  track: jest.fn(async () => {}),
}));

const STUDENT_ID = '10000000-0000-4000-8000-000000000000';
let renderer: ReactTestRenderer;

beforeEach(async () => {
  jest.mocked(screen).mockClear();
  jest.mocked(track).mockClear();
  await AsyncStorage.clear();
  useSessionStore.setState({ user: { id: STUDENT_ID, role: 'coached_student', email: '', phone: '', created_at: '2026-12-15T00:00:00Z' } });
  jest.spyOn(onboardingRepository, 'get').mockResolvedValue(null);
});
afterEach(() => {
  act(() => renderer?.unmount());
  jest.restoreAllMocks();
  useSessionStore.setState({ user: null });
  setLocaleOverride(null);
});

function press(label: string) {
  const button = renderer.root.findAll((node) => typeof node.props.onPress === 'function').find((node) =>
    node.findAllByType(Text).some((text) => text.props.children === label),
  );
  expect(button).toBeDefined();
  button!.props.onPress();
}

test('reopening the wizard hides the old form until the draft is loaded', async () => {
  const props = { onCompleted: jest.fn(), onExit: jest.fn(), profile: null, studentId: STUDENT_ID };
  await act(async () => {
    renderer = create(<OnboardingWizard {...props} visible />);
  });
  expect(renderer.root.findAllByType(TextInput).length).toBeGreaterThan(0);
  act(() => renderer.update(<OnboardingWizard {...props} visible={false} />));

  let finishRead!: (raw: string | null) => void;
  jest.mocked(AsyncStorage.getItem).mockImplementationOnce(() => new Promise((resolve) => {
    finishRead = resolve;
  }));
  await act(async () => renderer.update(<OnboardingWizard {...props} visible />));
  expect(renderer.root.findAllByType(TextInput)).toHaveLength(0);
  expect(renderer.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  await act(async () => finishRead(null));
  expect(renderer.root.findAllByType(TextInput).length).toBeGreaterThan(0);
});

test('Android wizard back saves the draft and exits only after the save completes', async () => {
  let finishSave!: () => void;
  jest.spyOn(onboardingRepository, 'upsert').mockImplementation(() => new Promise((resolve) => {
    finishSave = () => resolve({} as Awaited<ReturnType<typeof onboardingRepository.upsert>>);
  }));
  const onExit = jest.fn();
  await act(async () => {
    renderer = create(<OnboardingWizard onCompleted={jest.fn()} onExit={onExit} profile={null} studentId={STUDENT_ID} visible />);
  });
  act(() => renderer.root.findAllByType(TextInput)[0].props.onChangeText('181'));
  await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  expect((await onboardingDraftStorage.read(STUDENT_ID))?.form.heightCm).toBe('181');
  expect(onExit).not.toHaveBeenCalled();
  await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  expect(track).not.toHaveBeenCalledWith(AnalyticsEvent.FlowCancel, expect.anything());
  await act(async () => finishSave());
  expect(onExit).toHaveBeenCalledTimes(1);
  expect(jest.mocked(track).mock.calls.filter(([name]) => name === AnalyticsEvent.FlowCancel))
    .toEqual([[AnalyticsEvent.FlowCancel, { flow: 'onboarding', from_screen: AnalyticsScreen.OnboardingWizard }]]);
});

test('Android estimator back closes the estimator without changing the lift', () => {
  const update = jest.fn();
  act(() => {
    renderer = create(<OnboardingStepContent errorFields={new Set()} form={createEmptyOnboardingForm()} step={3} update={update} />);
  });
  act(() => press(t('student.step3StrengthSection.copy005', ['🧮'])));
  expect(renderer.root.findAllByType(Modal)).toHaveLength(1);
  act(() => renderer.root.findByType(Modal).props.onRequestClose());
  expect(renderer.root.findAllByType(Modal)).toHaveLength(0);
  expect(update).not.toHaveBeenCalled();
});




test('canonical drafts round-trip while obsolete units and gym tiers read as null', async () => {
  const draft = { form: createEmptyOnboardingForm(), savedAt: '2026-09-04T10:00:00Z' };
  await onboardingDraftStorage.write(STUDENT_ID, draft);
  expect(await onboardingDraftStorage.read(STUDENT_ID)).toEqual(draft);
  for (const invalid of [{ unitPreference: 'metric' }, { unitPreference: 'imperial' }, { gymTier: 'home' }, { gymTier: 'powerlifting' }]) {
    await AsyncStorage.setItem(`meetpr.onboarding.draft.v1.${STUDENT_ID}`, JSON.stringify({
      ...draft, form: { ...draft.form, ...invalid },
    }));
    expect(await onboardingDraftStorage.read(STUDENT_ID)).toBeNull();
  }
});


test('imperial height input preserves each keystroke while storing centimeters', () => {
  let selected: OnboardingForm;
  function Basic() {
    const [form, setForm] = useState<OnboardingForm>({ ...createEmptyOnboardingForm(), unitPreference: 'lb' });
    selected = form;
    return <OnboardingStepContent errorFields={new Set()} form={form} step={1} update={(patch) => setForm((current) => ({ ...current, ...patch }))} />;
  }
  act(() => { renderer = create(<Basic />); });
  for (const [text, centimeters] of [['1', '2.5'], ['1.', '2.5'], ['7', '17.8'], ['70', '177.8'], ['70.', '177.8'], ['70.5', '179.1']]) {
    act(() => renderer.root.findAllByType(TextInput)[0].props.onChangeText(text));
    expect(renderer.root.findAllByType(TextInput)[0].props.value).toBe(text);
    expect(selected!.heightCm).toBe(centimeters);
  }
  act(() => renderer.root.findAllByType(TextInput)[0].props.onChangeText('70.'));
  act(() => renderer.root.findAllByType(TextInput)[0].props.onBlur());
  expect(renderer.root.findAllByType(TextInput)[0].props.value).toBe('70');
  act(() => press(UNIT_LABELS.kg));
  expect(renderer.root.findAllByType(TextInput)[0].props.value).toBe('177.8');
  act(() => press(UNIT_LABELS.lb));
  expect(renderer.root.findAllByType(TextInput)[0].props.value).toBe('70');
});

test('imperial weight input preserves raw text until blur or a unit change', () => {
  let selected: OnboardingForm;
  function Basic() {
    const [form, setForm] = useState<OnboardingForm>({ ...createEmptyOnboardingForm(), unitPreference: 'lb' });
    selected = form;
    return <OnboardingStepContent errorFields={new Set()} form={form} step={1} update={(patch) => setForm((current) => ({ ...current, ...patch }))} />;
  }
  act(() => { renderer = create(<Basic />); });
  for (const [text, kilograms] of [['1', '0.45'], ['1.', '0.45'], ['70.5', '31.98']]) {
    act(() => renderer.root.findAllByType(TextInput)[1].props.onChangeText(text));
    expect(renderer.root.findAllByType(TextInput)[1].props.value).toBe(text);
    expect(selected!.weightKg).toBe(kilograms);
  }
  act(() => renderer.root.findAllByType(TextInput)[1].props.onChangeText('1.'));
  act(() => renderer.root.findAllByType(TextInput)[1].props.onBlur());
  expect(renderer.root.findAllByType(TextInput)[1].props.value).toBe('0.99');
  act(() => press(UNIT_LABELS.kg));
  expect(renderer.root.findAllByType(TextInput)[1].props.value).toBe('0.45');
  act(() => press(UNIT_LABELS.lb));
  expect(renderer.root.findAllByType(TextInput)[1].props.value).toBe('0.99');
});





test.each([
  ['2026-09-04', '2026-09-04', [4]],
  ['2026-09-04', '2026-09-06', [4, 5, 6]],
])('DateWheel clips same-month options from %s to %s', (minDate, maxDate, days) => {
  act(() => { renderer = create(<DateWheel minDate={minDate} maxDate={maxDate} value={minDate} onChange={jest.fn()} />); });
  const wheels = renderer.root.findAllByType(ScrollView);
  const options = wheels.map((wheel) => wheel.findAllByType(Text).map((text) => text.props.children));
  expect(options).toEqual([[2026], [9], days]);
});

test.each(['2026-09-03', '2026-09-07'])('DateWheel automatically clamps out-of-range value %s', (value) => {
  const onChange = jest.fn();
  act(() => { renderer = create(<DateWheel minDate="2026-09-04" maxDate="2026-09-06" value={value} onChange={onChange} />); });
  expect(onChange).toHaveBeenCalledWith(value === '2026-09-03' ? '2026-09-04' : '2026-09-06');
});

test('Wheel centers the initial value and selects options[k] at ROW_HEIGHT times k', () => {
  const onChange = jest.fn();
  // Exercise Wheel through DateWheel, including the layout that makes offset k the middle row.
  act(() => { renderer = create(<DateWheel value="2000-01-02" onChange={onChange} />); });
  const days = renderer.root.findAllByType(ScrollView)[2];
  expect(StyleSheet.flatten(days.props.contentContainerStyle)).toMatchObject({ paddingVertical: 42 });
  expect(days.props.contentOffset).toEqual({ x: 0, y: 42 });
  for (const [k, date] of [[0, '2000-01-01'], [2, '2000-01-03'], [30, '2000-01-31']] as const) {
    act(() => days.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { y: 42 * k } } }));
    expect(onChange).toHaveBeenLastCalledWith(date);
  }
});

test('the wizard moves its fields above the keyboard on Android as well as iOS', async () => {
  await act(async () => {
    renderer = create(<OnboardingWizard onCompleted={jest.fn()} onExit={jest.fn()} profile={null} studentId={STUDENT_ID} visible />);
  });
  expect(renderer.root.findByType(KeyboardAvoidingView).props.behavior).toBe('padding');
});

test('slider positions map to the nearest mark and clamp at both ends', () => {
  // 11 marks (0–10) across 220px: centres at 10, 30, … 210.
  expect(sliderValueAt(10, 220, 0, 10, 1)).toBe(0);
  expect(sliderValueAt(30, 220, 0, 10, 1)).toBe(1);
  expect(sliderValueAt(118, 220, 0, 10, 1)).toBe(5);
  expect(sliderValueAt(-40, 220, 0, 10, 1)).toBe(0);
  expect(sliderValueAt(400, 220, 0, 10, 1)).toBe(10);
  // 9 RPE marks (6–10 by 0.5) across 180px: centres 20px apart from 10.
  expect(sliderValueAt(90, 180, 6, 10, 0.5)).toBe(8);
  expect(sliderValueAt(100, 180, 6, 10, 0.5)).toBe(8.5);
});

test('tapping or dragging across the slider updates the value as the finger moves', () => {
  const onChange = jest.fn<(value: number) => void>();
  const Harness = () => {
    const [value, setValue] = useState(1);
    return <DiscreteSlider max={10} min={0} onChange={(next) => { onChange(next); setValue(next); }} value={value} />;
  };
  act(() => { renderer = create(<Harness />); });
  const track = () => renderer.root.findAll((node) => node.type === View && typeof node.props.onResponderMove === 'function')[0];
  // 220px wide: mark centres at 10, 30, … 210.
  act(() => track().props.onLayout({ nativeEvent: { layout: { width: 220 } } }));
  let time = 0;
  let previous = 0;
  // PanResponder sums each move's delta from the previous position and ignores a timestamp it has already seen.
  const touch = (locationX: number, dx: number) => ({
    nativeEvent: { locationX, touches: [], changedTouches: [] },
    touchHistory: { numberActiveTouches: 1, indexOfSingleActiveTouch: 0, mostRecentTimeStamp: ++time, touchBank: [{
      touchActive: true, startPageX: 0, startPageY: 0, startTimeStamp: 0, currentPageX: dx, currentPageY: 0,
      currentTimeStamp: time, previousPageX: [previous, previous = dx][0], previousPageY: 0, previousTimeStamp: time - 1,
    }] },
  });
  act(() => track().props.onResponderGrant(touch(70, 0)));
  act(() => track().props.onResponderMove(touch(70, 80)));
  act(() => track().props.onResponderMove(touch(70, 140)));
  expect(onChange.mock.calls.map(([value]) => value)).toEqual([3, 7, 10]);
});


const retainedForm = (): OnboardingForm => ({ ...createEmptyOnboardingForm(), gender: 'male', heightCm: '180', weightKg: '80',
  squatStance: 'high_bar', deadliftStyle: 'conventional', squat1RMKg: '180', bench1RMKg: '100', deadlift1RMKg: '220' });
const completedProfile = () => OnboardingProfileSchema.parse({
  ...Object.fromEntries(Object.keys(OnboardingProfileSchema.shape).map(key => [key, null])),
  user_id: STUDENT_ID, created_at: '2026-11-02T00:00:00Z', updated_at: '2026-11-02T00:00:00Z', upload_attachment_ids: [],
});
const copy = () => renderer.root.findAllByType(Text).map(node => node.props.children);
const fill = (patch: Partial<OnboardingForm>) => act(() => renderer.root.findByType(OnboardingStepContent).props.update(patch));

test('four-step wizard submits basics, background, lifts and extras with no removed screens', async () => {
  setLocaleOverride('en');
  const upsert = jest.spyOn(onboardingRepository, 'upsert').mockResolvedValue(completedProfile());
  const completed = { ...completedProfile(), completed_at: '2026-11-02T00:00:00Z' };
  jest.spyOn(onboardingRepository, 'complete').mockResolvedValue(completed);
  const onCompleted = jest.fn();
  await act(async () => { renderer = create(<OnboardingWizard onCompleted={onCompleted} onExit={jest.fn()} profile={null} studentId={STUDENT_ID} visible />); });
  for (const step of [1, 2, 3, 4]) {
    expect(copy()).toContain(`Step ${step} of 4`);
    expect(renderer.root.findByType(OnboardingStepContent).props.step).toBe(step);
    for (const key of ['007', '008', '009']) expect(copy()).not.toContain(t(`student.onboardingWizardView.copy${key}` as Parameters<typeof t>[0]));
    if (step === 1) fill({ gender: 'male', heightCm: '180', weightKg: '80' });
    if (step === 2) fill({ squatStance: 'high_bar', deadliftStyle: 'conventional' });
    if (step === 3) fill({ squat1RMKg: '180', bench1RMKg: '100', deadlift1RMKg: '220' });
    await act(async () => press(t(step === 4 ? 'student.onboardingWizardView.copy013' : 'student.onboardingWizardView.copy014')));
  }
  expect(onCompleted).toHaveBeenCalledWith(completed);
  expect(upsert).toHaveBeenCalledTimes(4);
  expect(upsert.mock.calls[3][0]).toMatchObject({ squat_1rm_kg: '180', is_competing: false });
  expect(await onboardingDraftStorage.read(STUDENT_ID)).toBeNull();
});

test.each([4, 5, 6, 7])('old draft at former step %s resumes at extras and preserves server history on submit', async oldStep => {
  const history = { training_days: ['mon', 'wed'], gym_tier: 'professional', equipment_overrides: ['heavy_dumbbells'],
    daily_life_intensity: 2, life_stress: 3, recovery_speed: 4, sleep_hours: 3, muscle_groups_to_strengthen: ['back'] };
  let stored: OnboardingProfile = { ...completedProfile(), ...history };
  const form = { ...retainedForm(), ...(oldStep > 4 ? { trainingDays: [1, 3], gymTier: 'commercial' as const, equipmentOverrides: ['barbell_dumbbell'] } : {}),
    ...(oldStep > 5 ? { dailyLifeIntensity: 1, lifeStress: 1, recoverySpeed: 1, sleepHours: 1 } : {}),
    ...(oldStep > 6 ? { muscleGroupsToStrengthen: ['quad' as const] } : {}), noteToCoach: 'Preserve my note' };
  // This is the shipped v1 shape: no persisted step number.
  await AsyncStorage.setItem(`meetpr.onboarding.draft.v1.${STUDENT_ID}`, JSON.stringify({ form, savedAt: '2026-11-02T00:01:00Z' }));
  const upsert = jest.spyOn(onboardingRepository, 'upsert').mockImplementation(async patch => { stored = { ...stored, ...patch }; return stored; });
  jest.spyOn(onboardingRepository, 'complete').mockImplementation(async () => ({ ...stored, completed_at: '2026-11-02T00:02:00Z' }));
  const onCompleted = jest.fn();
  await act(async () => { renderer = create(<OnboardingWizard onCompleted={onCompleted} onExit={jest.fn()} profile={stored} studentId={STUDENT_ID} visible />); });
  expect(renderer.root.findByType(OnboardingStepContent).props.step).toBe(4);
  expect(copy()).toContain(t('student.onboardingWizardView.copy010'));
  await act(async () => press(t('student.onboardingWizardView.copy013')));
  expect(onCompleted).toHaveBeenCalledTimes(1);
  expect(stored).toMatchObject({ ...history, note_to_coach: 'Preserve my note' });
  for (const key of Object.keys(history)) expect(upsert.mock.calls[0][0]).not.toHaveProperty(key);
});

const openExtras = async () => {
  const onCompleted = jest.fn<(profile: OnboardingProfile) => void>();
  await act(async () => {
    renderer = create(<OnboardingWizard visible profile={null} studentId={STUDENT_ID} onCompleted={onCompleted} onExit={jest.fn()} />);
  });
  return onCompleted;
};
test('a first-time student can choose a single-lift target once the saved profile advertises events', async () => {
  setLocaleOverride('en');
  const profile = { ...completedProfile(), competition_event: 'three_lift' as const };
  const upsert = jest.spyOn(onboardingRepository, 'upsert').mockResolvedValue(profile);
  await openExtras();
  fill(retainedForm());
  for (let step = 1; step <= 3; step++) await act(async () => press(t('student.onboardingWizardView.copy014')));
  fill({ isCompeting: true });
  act(() => press('Single-lift'));
  act(() => press('Deadlift only'));
  act(() => press('IPF'));
  act(() => press('83 kg'));
  await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
  expect(upsert.mock.lastCall?.[0]).toMatchObject({ competition_event: 'deadlift', target_weight_class: 'IPF · 83 kg' });
  expect((await onboardingDraftStorage.read(STUDENT_ID))?.form.competitionEvent).toBe('deadlift');
});

const consentLabel = 'I agree to MeetPR processing my injury information';
const toggleConsent = () => act(async () => press(consentLabel));
const finishWizard = () => act(async () => press(t('student.onboardingWizardView.copy013')));

test('injuries are locked by default, editable with consent and cleared locally when unchecked', async () => {
  setLocaleOverride('en');
  await onboardingDraftStorage.write(STUDENT_ID, { form: retainedForm(), savedAt: new Date().toISOString() });
  await openExtras();
  const notes = () => renderer.root.findAllByType(TextInput)[0];
  const shoulder = () => renderer.root.findAll(node => node.props.accessibilityRole === 'checkbox' &&
    node.findAllByType(Text).some(text => text.props.children === INJURY_AREA_LABELS.shoulder))[0];
  expect(notes().props.editable).toBe(false);
  expect(shoulder().props.disabled).toBe(true);
  await toggleConsent();
  expect(notes().props.editable).toBe(true);
  act(() => { notes().props.onChangeText('Left'); press(INJURY_AREA_LABELS.shoulder); });
  expect(notes().props.value).toBe('Left');
  expect(shoulder().props.accessibilityState.checked).toBe(true);
  await toggleConsent();
  expect(notes().props.editable).toBe(false);
  await toggleConsent();
  expect(notes().props.value).toBe('');
  expect(shoulder().props.accessibilityState.checked).toBe(false);
});

async function prepareExtras() {
  setLocaleOverride('en');
  await onboardingDraftStorage.write(STUDENT_ID, { form: retainedForm(), savedAt: new Date().toISOString() });
  const grant = jest.spyOn(onboardingRepository, 'grantInjuryConsent').mockResolvedValue(undefined);
  const remove = jest.spyOn(onboardingRepository, 'deleteInjuryConsent').mockResolvedValue(undefined);
  const save = jest.spyOn(onboardingRepository, 'upsert').mockResolvedValue(completedProfile());
  const complete = jest.spyOn(onboardingRepository, 'complete').mockResolvedValue(completedProfile());
  return { grant, remove, save, complete };
}

const grantedProfile = () => ({ ...completedProfile(), injury_consent: { status: 'granted' as const, granted_at: '2026-12-15T00:00:00Z', notice_version: 'v2.2' } });

test.each([
  ['grant', 'granted'], ['withdraw', 'none'], ['skip', 'pending'],
])('completion carries the last confirmed consent after %s', async (action, expected) => {
  const { complete, save, grant, remove } = await prepareExtras();
  const saved = completedProfile();
  delete saved.injury_consent;
  if (action === 'skip') saved.injury_notes = 'History';
  save.mockResolvedValue(saved);
  complete.mockResolvedValue({ ...saved, completed_at: '2026-12-15T12:00:00Z' });
  if (action === 'withdraw') {
    await onboardingDraftStorage.write(STUDENT_ID, { form: retainedForm(), savedAt: new Date().toISOString(), injuryGrantCreated: true });
  }
  jest.mocked(onboardingRepository.get).mockResolvedValue(action === 'withdraw' ? grantedProfile() : {
    ...saved, injury_consent: { status: 'pending', granted_at: null, notice_version: null }, injury_notes: 'History',
  });
  const onCompleted = await openExtras();
  if (action !== 'skip') await toggleConsent();
  await finishWizard();
  expect(grant).toHaveBeenCalledTimes(action === 'grant' ? 1 : 0);
  expect(remove).toHaveBeenCalledTimes(action === 'withdraw' ? 1 : 0);
  expect(onCompleted).toHaveBeenCalledWith(expect.objectContaining({
    injury_consent: expect.objectContaining({ status: expected }),
  }));
});

test('grant failure blocks profile and complete, retry grants before writing injuries and completing', async () => {
  const { grant, save, complete } = await prepareExtras();
  grant.mockRejectedValueOnce(new Error('offline'));
  await openExtras();
  await toggleConsent();
  fill({ injuryNotes: 'Left' });
  await finishWizard();
  expect(save).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect((await onboardingDraftStorage.read(STUDENT_ID))?.injuryGrantCreated).toBe(false);
  await finishWizard();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ injury_notes: 'Left' }));
  expect(grant.mock.invocationCallOrder[1]).toBeLessThan(save.mock.invocationCallOrder[0]);
  expect(save.mock.invocationCallOrder[0]).toBeLessThan(complete.mock.invocationCallOrder[0]);
});

test.each(['pending', 'granted'] as const)('existing %s is never deleted or overwritten after unchecking', async status => {
  const { remove, save } = await prepareExtras();
  jest.mocked(onboardingRepository.get).mockResolvedValue({ ...grantedProfile(), injury_notes: 'history',
    injury_consent: { ...grantedProfile().injury_consent, status } });
  save.mockRejectedValueOnce(new Error());
  await openExtras();
  await toggleConsent();
  await finishWizard();
  await toggleConsent();
  await finishWizard();
  expect(remove).not.toHaveBeenCalled();
  expect(save.mock.calls[1][0]).not.toHaveProperty('injury_notes');
  expect(save.mock.calls[1][0]).not.toHaveProperty('injury_areas');
});

test.each(['granted', 'unknown', 'legacy'])('new grant survives restart and is reconciled against %s', async state => {
  const { remove, save, complete } = await prepareExtras();
  save.mockRejectedValueOnce(new Error());
  await openExtras();
  await toggleConsent();
  fill({ injuryNotes: 'Left' });
  await finishWizard();
  expect((await onboardingDraftStorage.read(STUDENT_ID))?.injuryGrantCreated).toBe(true);
  expect(await onboardingDraftStorage.read('other')).toBeNull();
  act(() => renderer.unmount());
  if (state === 'unknown') jest.mocked(onboardingRepository.get).mockRejectedValue(new Error());
  else jest.mocked(onboardingRepository.get).mockResolvedValue(state === 'legacy' ? completedProfile() : grantedProfile());
  await openExtras();
  const field = () => renderer.root.findAllByType(TextInput)[0];
  expect(field().props.editable).toBe(state === 'granted');
  if (state === 'legacy') {
    expect(await onboardingDraftStorage.read(STUDENT_ID)).toMatchObject({ injuryGrantCreated: false, form: { injuryNotes: 'Left' } });
  }
  if (state === 'granted') {
    remove.mockRejectedValueOnce(new Error());
    await toggleConsent();
    expect(field().props.editable).toBe(true);
    expect(field().props.value).toBe('Left');
    expect(copy()).toContain(t('injury.error'));
    await toggleConsent();
    expect(field().props.editable).toBe(false);
    expect((await onboardingDraftStorage.read(STUDENT_ID))?.form.injuryNotes).toBe('');
  }
  await finishWizard();
  if (state === 'legacy') expect(remove).not.toHaveBeenCalled();
  else {
    expect(remove).toHaveBeenCalledWith('withdraw');
    expect(remove.mock.invocationCallOrder.at(-1)!).toBeLessThan(save.mock.invocationCallOrder[1]);
  }
  expect(save.mock.calls[1][0]).not.toHaveProperty('injury_notes');
  expect(complete).toHaveBeenCalledTimes(1);
});

test.each(['back', 'retry'])('failed draft read preserves the offline withdrawal obligation on %s', async action => {
  const { remove, save, complete } = await prepareExtras();
  const draft = { form: { ...retainedForm(), injuryNotes: 'Keep until withdrawn' },
    savedAt: '2026-12-15T10:00:00Z', injuryChecked: true, injuryGrantCreated: true };
  await onboardingDraftStorage.write(STUDENT_ID, draft);
  jest.mocked(onboardingRepository.get).mockRejectedValue(new Error('offline'));
  jest.mocked(AsyncStorage.getItem).mockRejectedValueOnce(new Error('storage unavailable'));
  const write = jest.spyOn(onboardingDraftStorage, 'write');
  const onExit = jest.fn();
  await act(async () => {
    renderer = create(<OnboardingWizard visible profile={null} studentId={STUDENT_ID} onCompleted={jest.fn()} onExit={onExit} />);
  });
  expect(renderer.root.findAllByType(OnboardingStepContent)).toHaveLength(0);
  expect(copy()).toContain('Failed to load');
  if (action === 'back') {
    await act(async () => renderer.root.findByType(Modal).props.onRequestClose());
    expect(onExit).toHaveBeenCalledTimes(1);
  }
  expect(write).not.toHaveBeenCalled();
  expect(await onboardingDraftStorage.read(STUDENT_ID)).toEqual(draft);
  expect(save).not.toHaveBeenCalled();
  if (action === 'back') return;

  await act(async () => press('Retry'));
  expect(copy()).toContain('Step 4 of 4');
  expect(renderer.root.findAllByType(TextInput)[0].props.editable).toBe(false);
  await finishWizard();
  expect(remove).toHaveBeenCalledWith('withdraw');
  expect(remove.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  expect(complete).toHaveBeenCalledTimes(1);
});

test('a restored grant can be withdrawn again after re-granting and failing complete', async () => {
  const { grant, remove, save, complete } = await prepareExtras();
  complete.mockRejectedValue(new Error('offline'));
  await openExtras();
  await toggleConsent();
  fill({ injuryNotes: 'First' });
  await finishWizard();
  act(() => renderer.unmount());

  jest.mocked(onboardingRepository.get).mockResolvedValue(grantedProfile());
  await openExtras();
  await toggleConsent();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(await onboardingDraftStorage.read(STUDENT_ID)).toMatchObject({ injuryChecked: false, injuryGrantCreated: false });
  await toggleConsent();
  fill({ injuryNotes: 'Second' });
  await finishWizard();
  expect(grant).toHaveBeenCalledTimes(2);
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ injury_notes: 'Second' }));
  expect(complete).toHaveBeenCalledTimes(2);
  const beforeWithdrawal = await onboardingDraftStorage.read(STUDENT_ID);
  await toggleConsent();
  expect(remove).toHaveBeenCalledTimes(2);
  expect(remove).toHaveBeenLastCalledWith('withdraw');
  expect(beforeWithdrawal?.injuryGrantCreated).toBe(true);
  expect(await onboardingDraftStorage.read(STUDENT_ID)).toMatchObject({ injuryChecked: false, injuryGrantCreated: false });
});

test.each(['switch', 'unmount'])('%s during grant stops further requests', async action => {
  const { grant, save, complete } = await prepareExtras();
  let done!: () => void;
  grant.mockImplementation(() => new Promise(resolve => { done = resolve; }));
  await openExtras();
  await toggleConsent();
  await finishWizard();
  if (action === 'switch') useSessionStore.setState({ user: { ...useSessionStore.getState().user!, id: 'another' } });
  else act(() => renderer.unmount());
  await act(async () => done());
  expect(save).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
});

test('save and exit keeps checked injury entries local until completion', async () => {
  const { grant, save } = await prepareExtras();
  await openExtras();
  await toggleConsent();
  fill({ injuryNotes: 'Draft', injuryAreas: ['shoulder'] });
  await act(async () => press(t('student.onboardingWizardView.copy011')));
  expect(grant).not.toHaveBeenCalled();
  expect(save.mock.calls[0][0]).not.toHaveProperty('injury_notes');
  expect(save.mock.calls[0][0]).not.toHaveProperty('injury_areas');
  expect((await onboardingDraftStorage.read(STUDENT_ID))?.form.injuryNotes).toBe('Draft');
});

test('switching students after the profile write stops complete', async () => {
  const { save, complete } = await prepareExtras();
  save.mockImplementation(async () => {
    useSessionStore.setState({ user: null });
    return completedProfile();
  });
  await openExtras();
  await finishWizard();
  expect(save).toHaveBeenCalledTimes(1);
  expect(complete).not.toHaveBeenCalled();
});

test.each([true, false])('wizard completion describes the draft actually restored (fresh=%s)', async fresh => {
  await prepareExtras();
  const latest = { ...completedProfile(), ...fullOnboardingPatch(retainedForm()), note_to_coach: 'server' };
  jest.mocked(onboardingRepository.get).mockResolvedValue(latest);
  await onboardingDraftStorage.write(STUDENT_ID, {
    form: { ...retainedForm(), noteToCoach: 'draft' },
    savedAt: new Date(Date.parse(latest.updated_at) - (fresh ? 0 : 120000)).toISOString(),
  });
  const onCompleted = await openExtras();
  expect(renderer.root.findByType(OnboardingStepContent).props.form.noteToCoach).toBe(fresh ? 'draft' : 'server');
  expect(track).toHaveBeenCalledWith(AnalyticsEvent.OnboardingStep, { step_index: 4, step_name: 'supplement' });
  await finishWizard();
  expect(onCompleted).toHaveBeenCalledTimes(1);
  expect(jest.mocked(track).mock.calls.filter(([name]) => name === AnalyticsEvent.OnboardingComplete))
    .toEqual([[AnalyticsEvent.OnboardingComplete, { n_steps_filled: 4, used_draft_resume: fresh }]]);
});

test('switching students while clearing the draft suppresses the old completion event', async () => {
  await prepareExtras();
  const onCompleted = await openExtras();
  const clear = jest.spyOn(onboardingDraftStorage, 'clear').mockImplementationOnce(async () => {
    useSessionStore.setState({ user: { ...useSessionStore.getState().user!, id: 'another' } });
  });
  await finishWizard();
  expect(clear).toHaveBeenCalledWith(STUDENT_ID);
  expect(onCompleted).not.toHaveBeenCalled();
  expect(track).not.toHaveBeenCalledWith(AnalyticsEvent.OnboardingComplete, expect.anything());
});

test('switching students while the profile loads suppresses the old wizard screen and step', async () => {
  let finishRead!: () => void;
  jest.mocked(onboardingRepository.get).mockImplementationOnce(() => new Promise(resolve => {
    finishRead = () => resolve(null);
  }));
  await openExtras();
  useSessionStore.setState({ user: { ...useSessionStore.getState().user!, id: 'another' } });
  await act(async () => finishRead());
  expect(screen).not.toHaveBeenCalled();
  expect(track).not.toHaveBeenCalled();
});
