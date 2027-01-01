import { expect, jest, test, beforeEach } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { setLocaleOverride } from '@/i18n';
import { day, set } from '@/domain/plan/test-fixtures';
import { PlanDetailSchema, type PlanSet } from '@/api/domains/plans';
import { buildDemoSeed } from '@/demo/seed';
import { scheduledDate } from '@/domain/plan/sequence';
import { failureAt, recordedReps } from '@/domain/plan/failure-reps';
import { workoutCompletionPresentation } from '../completion-presentation';
import { summarizeExercise } from '../exercise-summary';
import { LoadTypeSummary } from '../LoadTypeSummary';
import { allDayLogRequest, completionWrites, emptyFailureExtra, holdCompletionBody, isUnrecordedExtra } from '../all-day-sheet';
import { synthesizeDrafts, addExtraDraft, addWarmupDraft, restoreExtraDraft } from '../drafts';
import { buildCandidates } from '@/features/chat/set-ref';
import { trainingLogCSV } from '@/features/account/csv';
import { buildCalendar } from '@/features/history/calendar/calendar-model';
import { SetLogSchema, type SetLog } from '@/api/domains/sets';
import { suggestedWeightRange } from '@/domain/e1rm/suggested-weight-range';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
beforeEach(() => setLocaleOverride('zh'));
// exactly what plan-web reconcile.ts writes for a 力竭 row
const failure = (o: Partial<PlanSet> = {}) => [1, 2, 3].map(n => set({ id: `s${n}`, set_number: n, target_reps: 1, set_type: 'failed', intensity_mode: null, target_value: null, ...o }));

test('summary row', () => {
  const r = summarizeExercise(failure({ load_mode: 'fixed_weight', target_weight: '60' }), [], [])[0].setsReps;
  expect(r).toBe('3×力竭');
});
test('load type header', () => {
  let r!: ReactTestRenderer; act(() => { r = create(<LoadTypeSummary sets={failure({ load_mode: 'bodyweight' })} />); });
  const t = r.root.findAllByType(Text).map(n => n.props.children).join(' | ');
  act(() => r.unmount());
  expect(t).toContain('力竭');
});
test('prefilled reps', () => {
  const d = synthesizeDrafts(day('day', { exercises: [{ id: 'exercise', exercise_id: 'row', plan_day_id: 'day', is_main_lift: false, sort_order: 0, notes: null, sets: failure({ load_mode: 'bodyweight' }) }] }), []);
  expect(d[0].repsText).toBe('');
});
test('weight range, bench 1RM 100', () => {
  const range = suggestedWeightRange({ family: 'bench', daySets: [], history: [], registeredKg: 100, now: new Date('2027-01-01T12:00:00Z'), unit: 'kg' });
  const out = Object.fromEntries(['8', '9', '10'].map(rpe => [rpe, range(failure({ load_mode: 'rpe', target_rpe: rpe })[0])]));
  expect(out['9']).toBeNull();
});

test('untouched sets explicitly fill zero and extra sets inherit only the last type', () => {
  const exercise = { id: 'exercise', exercise_id: 'row', plan_day_id: 'day', is_main_lift: false, sort_order: 0,
    notes: null, sets: failure({ load_mode: 'bodyweight' }).reverse() };
  const today = day('day', { exercises: [exercise] });
  const pending = synthesizeDrafts(today, []);
  expect(holdCompletionBody(pending).fill?.map(row => row.reps)).toEqual([0, 0, 0]);
  expect(allDayLogRequest(pending[0])).toMatchObject({ reps: 0, completed: true });
  const logs = [0, 1, 12, 1].map((reps, set_index) => ({
    plan_exercise_id: exercise.id, set_index, reps, completed: true, logged_at: '2027-01-01T10:00:00Z',
  } as SetLog));
  const restored = synthesizeDrafts(today, logs);
  expect(restored.map(row => row.repsText)).toEqual(['', '', '12', '']);
  expect(summarizeExercise(exercise.sets, logs, []).map(segment => segment.setsReps))
    .toEqual(['2×力竭', '1×12', '1×力竭']);
  expect(addExtraDraft(exercise, restored)).toMatchObject({ repsText: '', planSet: { set_type: 'failed' } });
  expect(addWarmupDraft(exercise, restored)?.planSet.set_type).not.toBe('failed');
  const mixed = { ...exercise, sets: [set({ set_number: 5, set_type: 'amrap', target_reps: 1 }), ...exercise.sets] };
  expect(synthesizeDrafts({ ...today, exercises: [mixed] }, [])[3].repsText).toBe('1');
  expect(addExtraDraft(mixed, [])?.planSet.set_type).not.toBe('failed');
});

test('150 demo drafts skip untouched bodyweight extras during an exercise check and a day hold', () => {
  const flags = ['EXPO_PUBLIC_DEMO_MODE', 'EXPO_PUBLIC_DEMO_FAILURE_REPS'];
  const previous = flags.map(name => process.env[name]);
  flags.forEach(name => { process.env[name] = '1'; });
  try {
    const seed = buildDemoSeed('2027-01-01');
    const plan = PlanDetailSchema.parse(seed.plan);
    const [yesterday, today] = plan.days;
    expect(plan.days.map(day => scheduledDate(plan, day))).toEqual(['2026-12-31', '2027-01-01']);
    expect(synthesizeDrafts(yesterday, seed.logs).map(d => [d.sourceLog?.reps, d.repsText])).toEqual([[1, ''], [0, '']]);
    const rows = synthesizeDrafts(today, seed.logs);
    expect(rows.filter(d => d.status === 'complete')).toHaveLength(3);
    expect(rows.slice(3).map(d => d.repsText)).toEqual(Array(6).fill(''));
    expect(rows.slice(6).map(d => d.weightText)).toEqual(['45', '45', '45']);
    const extra = addExtraDraft(today.exercises[1], rows)!;
    expect(isUnrecordedExtra(extra)).toBe(false);
    for (const id of [undefined, extra.exercise.id]) {
      expect(completionWrites([extra], id)).toEqual([]);
      expect(completionWrites([{ ...extra, repsText: '8' }], id)[0].request.reps).toBe(8);
    }
  } finally {
    flags.forEach((name, i) => {
      if (previous[i] == null) delete process.env[name];
      else process.env[name] = previous[i];
    });
  }
});

test('150 only failure ordinals hide zero and singles, excluding warmups', () => {
  const sets = [set({ set_type: 'working', set_number: 1 }), set({ set_type: 'failed', set_number: 4 })].reverse();
  expect([0, 1, 2].map(i => failureAt(sets, i))).toEqual([false, true, true]);
  expect(failureAt(sets, 2, true)).toBe(false);
  expect([0, 1, 2].map(n => recordedReps(true, n))).toEqual([null, null, 2]);
  expect([0, 1, 2].map(n => recordedReps(false, n))).toEqual([0, 1, 2]);
});

test('150 CSV and standalone history preserve the wire flag', () => {
  const id = '10000000-0000-4000-8000-000000000000';
  const log = SetLogSchema.parse({ id, exercise_id: id, student_id: id, plan_exercise_id: id, set_index: 0, weight_kg: '80',
    reps: 1, completed: true, failed: false, assumed: false, adhoc: false, rpe: null, logged_date: '2027-01-01',
    logged_at: '2027-01-01T10:00:00Z', to_failure: true });
  expect(log.to_failure).toBe(true);
  expect(SetLogSchema.parse({ ...log, to_failure: false }).to_failure).toBe(false);
  const field = (row: SetLog) => trainingLogCSV([row], new Map()).split('\n')[1].split(',')[5];
  expect(field(log)).toBe('');
  expect(field({ ...log, to_failure: false })).toBe('1');
  expect(field({ ...log, to_failure: undefined })).toBe('1');
  expect(field({ ...log, reps: 12 })).toBe('12');
  const exercise = buildCalendar({ plans: [], logs: [log], exerciseNames: new Map() }, log.logged_date).sessions[0].exercises[0];
  expect(exercise.sets[0].reps).toBe('力竭');
  expect(exercise.summary[0].reps).toBe('1×力竭');
});

test.each([0, 1])('150 a failure log of %i keeps its actual volume and PR eligibility', reps => {
  const exercise = { id: 'ex', plan_day_id: 'day', exercise_id: 'bench', sort_order: 0,
    is_main_lift: true, notes: null, sets: failure().slice(0, 1) };
  const planDay = day('day', { exercises: [exercise] });
  const log = { id: 'log', exercise_id: 'bench', plan_exercise_id: 'ex', set_index: 0, weight_kg: '100',
    reps, completed: true, to_failure: true, logged_date: '2027-01-01', logged_at: '2027-01-01T10:00:00Z' } as SetLog;
  const calendar = buildCalendar({ plans: [], logs: [log], exerciseNames: new Map() }, log.logged_date);
  expect(calendar.sessions[0].volume).toBe(reps ? 100 : 0);
  expect(calendar.excludedEstimateLogs.has(log.id)).toBe(!reps);
  const summary = workoutCompletionPresentation({ planDay, drafts: synthesizeDrafts(planDay, [log]),
    references: new Map([['bench', { weightKg: 90, reps: 5 }]]), exerciseNames: new Map(), weekCode: 'W1D1',
    date: log.logged_date, coachName: null, previousVolumeChangePercent: null });
  expect(summary.exercises[0].bestSetText).toContain('× 力竭');
  expect(summary.totalVolumeText).toBe(reps ? '100' : '0');
  expect(summary.hasPersonalRecord).toBe(!!reps);
});

test('150 a heavier blank cannot displace a legacy single as the best set', () => {
  const exercise = { id: 'ex', plan_day_id: 'day', exercise_id: 'bench', sort_order: 0,
    is_main_lift: true, notes: null, sets: failure().slice(0, 2) };
  const planDay = day('day', { exercises: [exercise] });
  const logs = [1, 0].map((reps, set_index) => ({ plan_exercise_id: 'ex', set_index, reps,
    completed: true, weight_kg: reps ? '100' : '110', logged_at: '2027-01-01T10:00:00Z' } as SetLog));
  const summary = workoutCompletionPresentation({ planDay, drafts: synthesizeDrafts(planDay, logs),
    references: new Map(), exerciseNames: new Map(), weekCode: 'W1D1', date: '2027-01-01',
    coachName: null, previousVolumeChangePercent: null });
  expect(summary.exercises[0].bestSetText).toContain('100kg × 力竭');
});

const pullUps = (sets = failure({ load_mode: 'bodyweight' })) => ({ id: 'exercise', exercise_id: 'row', plan_day_id: 'day',
  is_main_lift: false, sort_order: 0, notes: null, sets });
const record = (fields: Partial<SetLog>) => ({ id: 'log', plan_exercise_id: 'exercise', set_index: 0, weight_kg: null,
  completed: true, failed: false, logged_at: '2027-01-01T10:00:00Z', ...fields }) as SetLog;

test('150 a first check-off writes zero over an unfinished placeholder but keeps a recorded single', () => {
  const today = day('day', { exercises: [pullUps()] });
  const request = (completed: boolean) => allDayLogRequest(synthesizeDrafts(today, [record({ reps: 1, completed })])[0]);
  expect(request(false).reps).toBe(0);
  expect(request(true).reps).toBe(1);
});

test('150 an extra set drops copied reps when the last set becomes a set to failure', () => {
  const ordinary = pullUps([set({ id: 's1', set_number: 1, target_reps: 5 })]);
  const extra = addExtraDraft(ordinary, synthesizeDrafts(day('day', { exercises: [ordinary] }), []))!;
  expect(extra.repsText).toBe('5');
  const restored = restoreExtraDraft(extra, day('day', { exercises: [pullUps()] }));
  expect(restored).toMatchObject({ repsText: '', planSet: { set_type: 'failed' } });
  expect(emptyFailureExtra(restored)).toBe(true);
});

test('150 a set to failure that is not done is shared without its typed reps', () => {
  const planDay = day('day', { exercises: [pullUps()] });
  const shared = (completed: boolean) => buildCandidates({ planDay, dayDate: '2027-01-01', exerciseNames: new Map(), videos: {},
    drafts: synthesizeDrafts(planDay, [record({ reps: 12, completed })]) })[0].source.reps;
  expect(shared(false)).toBeNull();
  expect(shared(true)).toBe(12);
});
