import contract from '../__fixtures__/107-contract-provisional.json';
import { SetLogSchema, SetLogUpsertRequestSchema, WeightSuggestionsSchema } from '@/api/domains/sets';
import { isAsPrescribed } from '@/features/coach/student-detail/presentation';
import { expect, test } from '@jest/globals';
import { day, set } from '@/domain/plan/test-fixtures';
import type { SetLog } from '@/api/domains/sets';
import { addExtraDraft, addStudentExercise } from '../drafts';
import { indexAccessoryWeights } from '../accessory-history-weight';
import { buildAllDaySheet, completionWrites, nextUnfinishedExercise } from '../all-day-sheet';

const exercise = { id: 'exercise', plan_day_id: 'day', exercise_id: 'squat', sort_order: 0, is_main_lift: true, notes: null,
  sets: [set({ id: 'one', target_value: '100' }), set({ id: 'two', set_number: 2, intensity_mode: 'rpe', target_value: '8' }), set({ id: 'three', set_number: 3, intensity_mode: 'rpe', target_value: '7' })] };
const selected = day('day', { exercises: [exercise] });
const log: SetLog = { id: 'log', student_id: 'student', plan_exercise_id: 'exercise', exercise_id: 'squat', set_index: 0, weight_kg: '92.5', reps: 4, rpe: null, completed: true, failed: false, assumed: false, adhoc: false, logged_date: '2026-11-10', logged_at: '2026-11-10T12:00:00Z' };

test('all-day sheet preserves old actuals and prefills only RPE-only weights from the server suggestion', () => {
  const sheet = buildAllDaySheet(selected, [log], [{ plan_set_id: 'two', weight_kg: '110', source_set_log_id: 'prior', source_logged_date: '2026-11-03' }]);
  expect(sheet.exercises[0].rows.map(row => [row.weightText, row.repsText, row.rpeText])).toEqual([
    ['92.5', '4', ''], ['110', '5', '8'], ['', '5', '7'],
  ]);
  expect(sheet.exercises[0]).toMatchObject({ collapsed: true, node: 'current' });
});


test('day holds leave prescribed sets to the completion transaction and explicit checks use displayed values', () => {
  const sheet = buildAllDaySheet(selected, [log], []);
  expect(completionWrites(sheet)).toEqual([]);
  expect(completionWrites(sheet, 'exercise')[0].request).toMatchObject({ weight_kg: '92.5', reps: 4, rpe: null });
  const checked = buildAllDaySheet(selected, [log], [], { exerciseChecks: { exercise: true } });
  expect(checked.exercises[0]).toMatchObject({ collapsed: true, node: 'complete', lastSet: { stableSetId: 'three' } });
});

test('121 only system-filled assumed rows show a result, including fills supplied in plan detail', () => {
  const logs = ([null, 'hold', 'silent'] as const).map((filled_by, set_index) => ({ ...log, set_index, filled_by, assumed: true }));
  const rows = buildAllDaySheet(selected, logs, []).exercises[0].rows;
  expect(rows.map(row => row.status)).toEqual(['pending', 'complete', 'complete']);
  const filledPlan = day('day', { exercises: [{ ...exercise, sets: exercise.sets.map(set => ({ ...set, filled_by: 'silent' })) }] });
  expect(buildAllDaySheet(filledPlan, [], [], { exerciseChecks: { another: false } }).exercises[0].node).toBe('complete');
});

test('a deliberately empty recorded weight stays empty instead of restoring the prescription on upgrade', () => {
  const sheet = buildAllDaySheet(selected, [{ ...log, weight_kg: null }], []);
  expect(sheet.exercises[0].rows[0].weightText).toBe('');
});

test('coach as-prescribed matching accepts ranges and distinguishes empty weight from zero', () => {
  const ranged = set({ load_mode: 'weight_range', target_value: '0', weight_low: '90', weight_high: '100', target_reps: 4, target_reps_max: 6 });
  expect(isAsPrescribed(log, ranged)).toBe(true);
  expect(isAsPrescribed({ ...log, weight_kg: null }, ranged)).toBe(false);
  expect(isAsPrescribed({ ...log, weight_kg: null, reps: 5, rpe: '8' }, set({ intensity_mode: 'rpe', target_value: '8' }))).toBe(true);
});

test('107 provisional backend fixture preserves nullable logs and the suggestion wire shape', () => {
  const actual = SetLogSchema.parse(contract.nullLog);
  expect(actual.weight_kg).toBeNull();
  const suggestions = WeightSuggestionsSchema.parse(contract.suggestionsResponse).suggestions;
  const planned = day(contract.exerciseRef.plan_day_id, { exercises: [{ ...exercise, id: contract.exerciseRef.plan_exercise_id,
    sets: [set({ id: suggestions[0].plan_set_id, intensity_mode: 'rpe', target_value: '8' })] }] });
  expect(buildAllDaySheet(planned, [], suggestions).exercises[0].rows[0].weightText).toBe('92.5');
  expect(buildAllDaySheet(planned, [actual], suggestions).exercises[0].rows[0].weightText).toBe('');
  expect(SetLogUpsertRequestSchema.parse(completionWrites(buildAllDaySheet(planned, [], []), contract.exerciseRef.plan_exercise_id)[0].request).weight_kg).toBeNull();
});


test('upgrade and exercise completion retain precise saved weight and effort', () => {
  const sheet = buildAllDaySheet(selected, [{ ...log, weight_kg: '92.25', rpe: '8.25' }], []);
  expect(completionWrites(sheet, 'exercise')[0].request).toMatchObject({ weight_kg: '92.25', rpe: '8.25' });
});

test('all exercises start collapsed while the first unfinished remains current, independent of viewing', () => {
  const second = { ...exercise, id: 'second', sort_order: 1 };
  const third = { ...exercise, id: 'third', exercise_id: 'bench', sort_order: 2 };
  const planned = day('day', { exercises: [exercise, second, third] });
  expect(buildAllDaySheet(planned, [], []).exercises.map(block => [block.collapsed, block.node, block.repeatName]))
    .toEqual([[true, 'current', false], [true, 'pending', true], [true, 'pending', false]]);
  const checked = { exercise: true };
  expect(buildAllDaySheet(planned, [], [], { exerciseChecks: checked }).exercises.map(block => [block.collapsed, block.node]))
    .toEqual([[true, 'complete'], [true, 'current'], [true, 'pending']]);
  expect(buildAllDaySheet(planned, [], [], { exerciseChecks: checked, expandedExerciseId: 'exercise' }).exercises.map(block => [block.collapsed, block.node]))
    .toEqual([[false, 'complete'], [true, 'current'], [true, 'pending']]);
  expect(buildAllDaySheet(planned, [], [], { expandedExerciseId: null }).exercises.every(block => block.collapsed)).toBe(true);
});


test('zero required fields: null planned weights are saved, wholly empty added and extra rows are skipped', () => {
  const planned = day('day', { exercises: [{ ...exercise, sets: [set({ id: 'free', load_mode: 'free_weight' }), set({ id: 'rpe', set_number: 2, load_mode: 'rpe', target_rpe: '8' })] }] });
  const base = buildAllDaySheet(planned, [], []).exercises[0].rows;
  const added = addStudentExercise(planned, 'other', base)!;
  const extra = { ...addExtraDraft(planned.exercises[0], base)!, weightText: '', repsText: '', rpeText: '' };
  const sheet = buildAllDaySheet(planned, [], [], { drafts: [...base, added, extra] });
  expect(completionWrites(sheet)).toEqual([]);
  expect(completionWrites(sheet, added.exercise.id)).toEqual([]);
  expect(completionWrites(sheet, exercise.id)).toHaveLength(2);
  expect(completionWrites(buildAllDaySheet(day('empty'), [], []))).toEqual([]);
});

test('a completed day stays complete even if its local optional checks were never selected', () => {
  const sheet = buildAllDaySheet({ ...selected, completed_at: '2026-11-10T13:00:00Z' }, [], [], { exerciseChecks: {} });
  expect(sheet.exercises[0]).toMatchObject({ node: 'complete', collapsed: true });
  expect(buildAllDaySheet({ ...selected, completed_at: '2026-11-10T13:00:00Z' }, [], [], { expandedExerciseId: exercise.id }).exercises[0])
    .toMatchObject({ node: 'complete', collapsed: false });
});

test('empty effort follows coach then remembered exercise type, while actual values keep their type', () => {
  const withCoach = day('day', { exercises: [{ ...exercise, sets: [set({ id: 'one', load_mode: 'rir', rir_target: 2 }), set({ id: 'two', set_number: 2, target_value: '100' })] }] });
  const options = { effortPreferences: { squat: 'rir' as const } };
  const empty = buildAllDaySheet(withCoach, [log], [], options).exercises[0].rows;
  expect(empty.map(row => row.effortKind)).toEqual(['rir', 'rir']);
  const recorded = buildAllDaySheet(withCoach, [{ ...log, rpe: '8' }], [], options).exercises[0].rows[0];
  expect([recorded.effortKind, recorded.rpeText]).toEqual(['rpe', '8']);
  const coachRPE = day('day', { exercises: [{ ...exercise, sets: [set({ id: 'one', intensity_mode: 'rpe', target_value: '7' })] }] });
  expect(buildAllDaySheet(coachRPE, [log], [], options).exercises[0].rows[0].effortKind).toBe('rpe');
});

const accessoryHistory = (logs: SetLog[], planDay = accessoryDay) => ({
  weights: indexAccessoryWeights(planDay, logs, 'student', '2026-11-13'),
  isAccessory: (id: string) => id === 'row',
});
const accessoryDay = day('current-day', { exercises: [{ ...exercise, id: 'current-exercise',
  plan_day_id: 'current-day', exercise_id: 'row', sets: [0, 1, 2, 3].map(index => set({
    id: `accessory-${index}`, set_number: index + 1, intensity_mode: 'rpe', target_value: '8', target_reps: 12,
  })),
}] });
const previousLog = (index: number, weight: string | null): SetLog => ({ ...log, id: `history-${index}`,
  exercise_id: 'row', plan_exercise_id: 'other-plan-exercise', plan_day_id: 'other-plan-day',
  logged_date: '2026-11-09', logged_at: '2026-11-09T12:00:00Z', set_index: index,
  weight_kg: weight, reps: 10, rpe: '7',
});

test('109 accessory history fills corresponding weights across plans without matching reps or RPE', () => {
  const history = [previousLog(0, '20'), previousLog(1, '20'), previousLog(2, '17.5')];
  const rows = buildAllDaySheet(accessoryDay, [], [], { accessoryHistory: accessoryHistory(history) }).exercises[0].rows;
  expect(rows.map(row => [row.weightText, row.repsText, row.rpeText])).toEqual([
    ['20', '12', '8'], ['20', '12', '8'], ['17.5', '12', '8'], ['', '12', '8'],
  ]);
  expect(rows.map(row => row.weightPrefilledFromHistory)).toEqual([true, true, true, false]);
  expect(rows.map(row => row.sourceLog)).toEqual([null, null, null, null]);
});

test('109 selects a session before matching groups, preserves null and zero, and excludes invalid history', () => {
  const latest = { logged_date: '2026-11-13', logged_at: '2026-11-13T09:00:00Z', plan_exercise_id: 'today-earlier' };
  const invalid = [
    { failed: true }, { assumed: true }, { completed: false }, { student_id: 'someone-else' },
    { exercise_id: 'different' }, { logged_date: '2026-11-14' },
    { plan_exercise_id: 'current-exercise' }, { plan_day_id: 'current-day' },
  ].map(overrides => ({ ...previousLog(0, '99'), ...latest, logged_at: '2026-11-13T15:00:00Z', ...overrides }));
  const history = [previousLog(0, '20'), previousLog(1, '20'), previousLog(2, '17.5'),
    { ...previousLog(0, null), ...latest }, { ...previousLog(1, '0'), ...latest }, ...invalid];
  const rows = buildAllDaySheet(accessoryDay, [], [], { accessoryHistory: accessoryHistory(history) }).exercises[0].rows;
  expect(rows.map(row => row.weightText)).toEqual(['', '0', '', '']);
  expect(rows.map(row => row.previousWeightKg)).toEqual([null, 0, null, null]);
});

test('109 coach, recorded null, edited blank and excluded classifications retain their weight semantics', () => {
  const history = accessoryHistory([previousLog(0, '20')]);
  const configured = (patch: Parameters<typeof set>[0]) => ({ ...accessoryDay,
    exercises: [{ ...accessoryDay.exercises[0], sets: [set({ ...accessoryDay.exercises[0].sets[0], ...patch })] }] });
  expect(buildAllDaySheet(configured({ intensity_mode: 'weight', target_value: '22.5' }), [], [], { accessoryHistory: history })
    .exercises[0].rows[0].weightText).toBe('22.5');
  const actual = { ...previousLog(0, null), plan_exercise_id: 'current-exercise', plan_day_id: 'current-day' };
  expect(buildAllDaySheet(accessoryDay, [actual], [], { accessoryHistory: history }).exercises[0].rows[0].weightText).toBe('');
  expect(buildAllDaySheet(accessoryDay, [{ ...actual, weight_kg: '19' }], [], { accessoryHistory: history }).exercises[0].rows[0].weightText).toBe('19');
  for (const patch of [
    { load_mode: 'bodyweight' as const },
    { load_mode: 'pct' as const, target_pct: '70' },
    { load_mode: 'weight_range' as const, weight_low: '22.5', weight_high: '25' },
  ]) {
    const baseline = buildAllDaySheet(configured(patch), [], []).exercises[0].rows[0];
    const withHistory = buildAllDaySheet(configured(patch), [], [], { accessoryHistory: history }).exercises[0].rows[0];
    expect(withHistory.weightText).toBe(baseline.weightText);
    expect(withHistory.previousWeightKg).toBeUndefined();
    expect(withHistory.weightPrefilledFromHistory).toBeUndefined();
  }
  const baseline = buildAllDaySheet(accessoryDay, [], []).exercises[0].rows;
  for (const weightText of ['', '0', '22.5']) {
    const drafts = [{ ...baseline[0], weightText, weightEdited: true }, ...baseline.slice(1)];
    expect(buildAllDaySheet(accessoryDay, [], [], { drafts, accessoryHistory: history }).exercises[0].rows[0].weightText).toBe(weightText);
  }
  expect(buildAllDaySheet(accessoryDay, [], [], { accessoryHistory: { ...history, isAccessory: () => false } }).exercises[0].rows[0])
    .toMatchObject({ weightText: '' });
  // Legacy cache drafts have no provenance fields and still gain eligible history.
  expect(buildAllDaySheet(accessoryDay, [], [], { drafts: JSON.parse(JSON.stringify(baseline)), accessoryHistory: history })
    .exercises[0].rows[0].weightText).toBe('20');
});

test('109 excludes every current-day exercise slot even when planned logs omit plan_day_id', () => {
  const sameExerciseTwice = { ...accessoryDay, exercises: [accessoryDay.exercises[0],
    { ...accessoryDay.exercises[0], id: 'current-sibling', sort_order: 1 }] };
  for (const plan_day_id of [null, undefined]) {
    const siblingLog = { ...previousLog(0, '99'), plan_exercise_id: 'current-sibling', plan_day_id,
      logged_date: '2026-11-13', logged_at: '2026-11-13T12:00:00Z' };
    const sheet = buildAllDaySheet(sameExerciseTwice, [], [], {
      accessoryHistory: accessoryHistory([previousLog(0, '20'), siblingLog], sameExerciseTwice),
    });
    expect(sheet.exercises.map(block => block.rows[0].weightText)).toEqual(['20', '20']);
  }
});

test.each([1000, 10000, 50000])('109 twelve accessory rows read %i historical logs at most once for the day', count => {
  let reads = 0;
  const history = Array.from({ length: count }, (_, i) => Object.defineProperty({
    ...previousLog(i % 3, '55'), exercise_id: i % 30 < 3 ? 'row' : 'unrelated',
  }, 'student_id', { get() { reads++; return 'student'; } }));
  const slot = accessoryDay.exercises[0];
  const training = { ...accessoryDay, exercises: [slot, { ...slot, id: 'second' }, { ...slot, id: 'third' }] };
  const sheet = buildAllDaySheet(training, [], [], { accessoryHistory: accessoryHistory(history, training) });
  expect(sheet.exercises.map(block => block.rows.map(row => row.weightText))).toEqual([
    ['55', '55', '55', ''], ['55', '55', '55', ''], ['55', '55', '55', ''],
  ]);
  expect(reads).toBeLessThanOrEqual(count);
});

test.each([{ target_rpe: '9' }, { rir_target: 0 }, { rpe_low: '8', rpe_high: '9' }, { target_pct: '80' }])(
  '128 explicit ranges beat suggestions without recording %j as actual effort', effort => {
    const planned = day('day', { exercises: [{ ...exercise, sets: [set({
      id: 'one', load_mode: 'weight_range', weight_low: '190', weight_high: '195', ...effort,
    })] }] });
    const suggestion = { plan_set_id: 'one', weight_kg: '200', source_set_log_id: 'prior', source_logged_date: '2026-11-03' };
    const sheet = buildAllDaySheet(planned, [], [suggestion]);
    expect(sheet.exercises[0].rows[0]).toMatchObject({ weightText: '190', rpeText: '' });
    expect(completionWrites(sheet, 'exercise')[0].request).toMatchObject({ weight_kg: '190', rpe: null });
    const recorded = buildAllDaySheet(planned, [{ ...log, weight_kg: '192.5', rpe: '7' }], [suggestion]);
    expect(recorded.exercises[0].rows[0]).toMatchObject({ weightText: '192.5', rpeText: '7' });
  },
);

test.each([{ target_rpe: '9' }, { rir_target: 0 }, { rpe_low: '8', rpe_high: '9' }])(
  '128 bodyweight shows the target and leaves actual effort empty %j', effort => {
    const planned = day('day', { exercises: [{ ...exercise, sets: [set({ id: 'one', load_mode: 'bodyweight', ...effort })] }] });
    const sheet = buildAllDaySheet(planned, [], [{ plan_set_id: 'one', weight_kg: '200', source_set_log_id: 'prior', source_logged_date: '2026-11-03' }]);
    expect(sheet.exercises[0].rows[0]).toMatchObject({ weightText: '', rpeText: '' });
    expect(completionWrites(sheet, 'exercise')[0].request).toMatchObject({ weight_kg: null, rpe: null, actual_rir: null });
  },
);

test('130 each 92% link waits for a completed set and follows only its own reference', () => {
  const first = { ...exercise, row_key: 'a', sets: [set({ id: 'top', target_reps: 2, set_number: 4 })] };
  const pct = set({ id: 'second', load_mode: 'pct', pct_anchor: 'top_set', target_pct: '92',
    ref_row_key: 'a', ref_set_number: 4 });
  const second = { ...exercise, id: 'second', row_key: 'b', sets: [pct] };
  const third = { ...exercise, id: 'third', exercise_id: 'custom', is_main_lift: false, sets: [1, 2].map(n =>
    ({ ...pct, id: 'third' + n, set_number: n, target_reps: 6, ref_row_key: 'b', ref_set_number: 1 })) };
  const today = day('day', { exercises: [first, second, third] });
  const rows = (...logs: SetLog[]) => buildAllDaySheet(today, logs, [], {
    exerciseName: id => id === 'squat' ? 'Sumo' : 'Beltless',
  }).exercises.flatMap(block => block.rows);
  const a = { ...log, weight_kg: '190', assumed: true, filled_by: 'hold' as const };
  const b = { ...log, plan_exercise_id: 'second', weight_kg: '172.5' };
  expect(rows(a).map(row => row.weightText)).toEqual(['190', '172.5', '', '']);
  expect(rows(a)[1].dropHint).toBe('From Sumo 1×2, 190 kg');
  expect(rows(a)[2].dropHint).toBe('Finish Sumo 1×5 first');
  expect(rows(a, b).map(row => row.weightText)).toEqual(['190', '172.5', '157.5', '157.5']);
  expect(rows({ ...a, weight_kg: '200' })[1].weightText).toBe('182.5');
  expect(rows({ ...a, weight_kg: '200' }, b)[1].weightText).toBe('172.5');
  expect(rows({ ...a, completed: false, assumed: false, filled_by: null })[1].weightText).toBe('');
  expect(rows(a, { ...b, completed: false, weight_kg: '188' })[1].weightText).toBe('188');
  expect(rows(a, { ...b, completed: false, weight_kg: null })[1].weightText).toBe('172.5');
});

test('134D0 a stale negative check cannot hide four recorded results', () => {
  const four = day('day', { exercises: [{ ...exercise, sets: [...exercise.sets, set({ id: 'four', set_number: 4 })] }] });
  const logs = [0, 1, 2, 3].map(set_index => ({ ...log, set_index, completed: set_index !== 2, failed: set_index === 2 }));
  const status = (records: SetLog[]) => buildAllDaySheet(four, records, [], { exerciseChecks: { exercise: false } }).exercises[0].node;
  expect(status(logs)).toBe('complete');
  expect(status(logs.slice(1))).toBe('current');
});

test('134D0 advance skips completed exercises, wraps to the first unfinished and stops when all done', () => {
  const entries = ['a', 'b', 'c', 'd'].map((id, sort_order) => ({ ...exercise, id, sort_order }));
  const blocks = buildAllDaySheet(day('day', { exercises: entries }), [], []).exercises;
  const finish = (index: number) => { blocks[index].node = 'complete'; };
  finish(1);
  finish(2);
  expect(nextUnfinishedExercise(blocks, 'b')).toBe('d');
  finish(3);
  expect(nextUnfinishedExercise(blocks, 'b')).toBe('a');
  finish(0);
  expect(nextUnfinishedExercise(blocks, 'a')).toBeNull();
  expect(nextUnfinishedExercise(blocks, 'missing')).toBeNull();
});

test('134D0 only an unrecorded extra with content keeps a prescribed exercise unfinished', () => {
  const base = buildAllDaySheet(selected, [0, 1, 2].map(set_index => ({ ...log, set_index })), []).exercises[0].rows;
  const extra = { ...addExtraDraft(exercise, base)!, weightText: '', repsText: '', rpeText: '' };
  const status = (row: typeof extra, logsFresh = true) => buildAllDaySheet(selected, [], [], { logsFresh, drafts: [...base, row] }).exercises[0].node;
  expect(status(extra)).toBe('complete');
  expect(status({ ...extra, kind: 'warmup', weightText: '50' })).toBe('complete');
  expect(status({ ...extra, status: 'complete', weightText: '50' })).toBe('complete');
  expect(status({ ...extra, status: 'failed', weightText: '50' })).toBe('complete');
  for (const key of ['weightText', 'repsText', 'rpeText']) {
    expect(status({ ...extra, [key]: '5' })).toBe('current');
    // Until the logs are back, the new set may sit on a slot that already has a record. A check must not offer to save it.
    expect(status({ ...extra, [key]: '5' }, false)).toBe('complete');
  }
});
