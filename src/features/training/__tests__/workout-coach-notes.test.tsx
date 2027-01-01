import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { Card } from '@/design';
import { setLocaleOverride } from '@/i18n';
import { prescriptionNote } from '@/domain/plan/prescription';
import { day, set } from '@/domain/plan/test-fixtures';
import { synthesizeDrafts } from '../drafts';
import { WorkoutBody } from '../WorkoutBody';
import type { SetLog } from '@/api/domains/sets';
import type { PlanDay, PlanSet } from '@/api/domains/plans';
import type { WorkoutSetDraft } from '../model';

jest.mock('react-native-compressor', () => ({}));
jest.mock('expo-media-library', () => ({}));
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

let renderer: ReactTestRenderer | undefined;
beforeEach(() => { renderer = undefined; setLocaleOverride('en'); });
afterEach(() => { act(() => renderer?.unmount()); setLocaleOverride(null); });

async function renderNotes(exerciseNote: string | null, setNote: string | null, editable = true, prescription: Partial<PlanSet> = {}) {
  const planDay = day('day', { exercises: [{ id: 'exercise', plan_day_id: 'day', exercise_id: 'squat', sort_order: 0, is_main_lift: true, notes: exerciseNote, sets: [set({ coach_note: setNote, target_value: '80', ...prescription })] }] });
  await renderWorkout(planDay, synthesizeDrafts(planDay, []), editable);
}
async function renderWorkout(planDay: PlanDay, drafts: WorkoutSetDraft[], editable = true, historyLogs: SetLog[] = []) {
  const body = <WorkoutBody exercises={planDay.exercises} drafts={drafts}
    editable={editable} recording startLoading={false} onStart={() => {}}
    suggestionForDraft={() => ({ suggestion: null, reason: null })} historyLogs={historyLogs}
    studentId="student" onVideo={() => {}} onRecord={() => {}} onToggleComplete={() => {}}
    resolveExerciseMetadata={() => null} />;
  await act(async () => { if (renderer) renderer.update(body); else renderer = create(body); });
}
const heroCopy = () => renderer!.root.findAllByType(Card)[0].findAllByType(Text).map(node => [node.props.children].flat().join(''));

test.each<['en' | 'zh', string]>([['en', 'Coach note'], ['zh', '教练备注']])('the %s hero has one unsuffixed exercise note above the weight with full text', async (locale, title) => {
  setLocaleOverride(locale);
  const longNote = 'Keep the movement controlled. '.repeat(8).trim();
  await renderNotes(longNote, null);
  const copy = heroCopy();
  expect(copy).toContain(title);
  expect(copy).toContain(longNote);
  expect(copy.filter(text => text.includes(title))).toEqual([title]);
  expect(copy.indexOf(title)).toBeLessThan(copy.indexOf(longNote));
  expect(copy.indexOf(longNote)).toBeLessThan(copy.indexOf('80'));
});

test.each([true, false])('set text stays below the prescription; only read-only heroes fall back to exercise notes (editable=%s)', async editable => {
  await renderNotes('Pause on every rep.', ' Tempo 3-1-1 ', editable);
  let copy = heroCopy();
  expect(copy).toContain('Tempo 3-1-1');
  expect(copy.indexOf('Tempo 3-1-1')).toBeGreaterThan(copy.indexOf('80kg x 5'));
  expect(copy.includes('Pause on every rep.')).toBe(editable);
  if (editable) expect(copy.indexOf('Tempo 3-1-1')).toBeLessThan(copy.indexOf('Log this set'));

  for (const empty of [null, '', ' \n\t ']) {
    await renderNotes(' Pause on every rep. \n', empty, editable);
    copy = heroCopy();
    expect(copy).not.toContain('Tempo 3-1-1');
    expect(copy.filter(text => text === 'Coach note')).toHaveLength(1);
    expect(copy).toContain('Pause on every rep.');
    if (!editable) {
      expect(copy.indexOf('Coach note')).toBeGreaterThan(copy.indexOf('80kg x 5'));
      expect(copy.indexOf('Pause on every rep.')).toBeGreaterThan(copy.indexOf('Coach note'));
    }
  }
  if (!editable) {
    for (const empty of [null, '', ' \n\t ']) {
      await renderNotes(empty, empty, false);
      expect(heroCopy()).not.toContain('Coach note');
    }
  }
});

test.each([null, '', ' \n\t '])('without an exercise note (%p), only the lower set note is shown', async exerciseNote => {
  await renderNotes(exerciseNote, 'Tempo 3-1-1');
  const copy = heroCopy();
  expect(copy.filter(text => text === 'Coach note')).toHaveLength(1);
  expect(copy.indexOf('Coach note')).toBeGreaterThan(copy.indexOf('80kg x 5'));
  expect(copy).toContain('Tempo 3-1-1');
  await renderNotes(exerciseNote, null);
  expect(heroCopy()).not.toContain('Coach note');
});

test('advancing sets keeps the exercise note until the next exercise and changes the lower set note independently', async () => {
  const planDay = day('day', { exercises: [
    { id: 'squat', plan_day_id: 'day', exercise_id: 'squat', sort_order: 0, is_main_lift: true, notes: 'Pause in the hole.',
      sets: [set({ id: 'first', coach_note: 'First system note' }), set({ id: 'second', coach_note: 'Second system note', set_number: 2 })] },
    { id: 'bench', plan_day_id: 'day', exercise_id: 'bench', sort_order: 1, is_main_lift: true, notes: 'Pause on the chest.',
      sets: [set({ id: 'third', coach_note: null })] },
  ] });
  const drafts = synthesizeDrafts(planDay, []);
  await renderWorkout(planDay, drafts);
  expect(heroCopy()).toContain('Pause in the hole.');
  expect(heroCopy()).toContain('First system note');
  await renderWorkout(planDay, drafts.map((draft, index) => index === 0 ? { ...draft, status: 'complete' } : draft));
  expect(heroCopy()).toContain('Pause in the hole.');
  expect(heroCopy()).toContain('Second system note');
  expect(heroCopy()).not.toContain('First system note');
  await renderWorkout(planDay, drafts.map((draft, index) => index < 2 ? { ...draft, status: 'complete' } : draft));
  expect(heroCopy()).toContain('Pause on the chest.');
  expect(heroCopy()).not.toContain('Pause in the hole.');
  expect(heroCopy()).not.toContain('Second system note');
  expect(heroCopy().filter(text => text === 'Coach note')).toHaveLength(1);
});


test.each([true, false])('056 old bodyweight marker is a mode, never a visible coach note (editable=%s)', async editable => {
  await renderNotes(null, 'Bodyweight Keep control', editable, { intensity_mode: 'rpe', target_value: '10.00' });
  const copy = heroCopy();
  expect(copy).not.toContain('Bodyweight Keep control');
  expect(copy).toContain('Keep control');
  expect(copy.join(' ')).toContain('Bodyweight');
});

test('128 formal bodyweight keeps a real coach note intact', async () => {
  await renderNotes(null, 'Bodyweight Keep control', true, { load_mode: 'bodyweight', target_rpe: '8' });
  expect(heroCopy()).toContain('Bodyweight Keep control');
});

test('129 strips only the exact final compatibility line for a drop, preserving original notes', () => {
  const note = (coach_note: string, top_set_drop_kg: string | null = '10.0') =>
    prescriptionNote(set({ load_mode: 'free_weight', top_set_drop_kg, coach_note }));
  expect(note('慢下放\n顶组 -10 kg')).toBe('慢下放');
  expect(note('  慢下放  \r\n顶组 -7.5 kg', '7.5')).toBe('  慢下放  ');
  expect(note('顶组 -10 kg')).toBeNull();
  expect(note('顶组 -10 kg', null)).toBe('顶组 -10 kg');
  for (const text of ['顶组 -10 kg\n慢下放', '慢下放 顶组 -10 kg', '顶组 -10.0 kg', '顶组 -10 kg '])
    expect(note(text)).toBe(text);
});

test('129 a drop keeps the normal exercise card, real note and effort target', async () => {
  await renderNotes(null, '慢下放\n顶组 -10 kg', true, {
    load_mode: 'free_weight',
    top_set_drop_kg: '10.0',
    target_rpe: '7',
  });
  const copy = heroCopy();
  expect(copy).toContain('Log this set');
  expect(copy).toContain('慢下放');
  expect(copy.join(' ')).toContain('Top set −10');
  expect(copy.join(' ')).toContain('RPE 7');
  expect(copy.join(' ')).not.toContain('顶组 -10 kg');
});

test('150 a blank failure set cannot replace a recorded single as the best reference', async () => {
  const planDay = day('day', { exercises: [{ id: 'exercise', plan_day_id: 'day', exercise_id: 'squat',
    sort_order: 0, is_main_lift: true, notes: null, sets: [set()] }] });
  const logs = [1, 0].map(reps => ({ exercise_id: 'squat', reps, to_failure: true, completed: true,
    weight_kg: reps ? '100' : '110', logged_at: '2027-01-01T10:00:00Z' } as SetLog));
  await renderWorkout(planDay, synthesizeDrafts(planDay, []), true, logs);
  expect(heroCopy().join(' ')).toContain('Best: 100 kg × Failure');
});
