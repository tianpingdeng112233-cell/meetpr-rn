import { setLocaleOverride, type Locale } from '@/i18n';
import { test, expect, beforeEach, afterEach } from '@jest/globals';
import {
  weightSuggestionOutcome,
  entryPrefill,
  pendingEditWeight,
  cycleDropResult,
  prefillTopSetDrop,
} from '../suggestion-gating';
import { synthesizeDrafts } from '../drafts';
import { day, plan, set } from '@/domain/plan/test-fixtures';
beforeEach(() => setLocaleOverride('en'));
afterEach(() => setLocaleOverride(null));
const input = {
  exercise: {
    id: 'ex',
    plan_day_id: 'day',
    exercise_id: 'squat',
    is_main_lift: true,
    sort_order: 2,
    notes: null,
    sets: [],
  },
  priorDrafts: [],
  sameDayLogs: [],
  historyLogs: [],
  e1RMKg: 200,
  registeredOneRMKg: 200,
  family: 'squat' as const,
};
test('pct resolves its anchor, ignoring legacy projection', () =>
  expect(
    weightSuggestionOutcome({
      ...input,
      planSet: set({ load_mode: 'pct', target_pct: '75' }),
    }).suggestion?.weightKg,
  ).toBe(150));
test.each(['rir', 'rpe_range', 'weight_range'] as const)(
  '%s quietly disables suggestions',
  (load_mode) =>
    expect(
      weightSuggestionOutcome({
        ...input,
        planSet: set({ load_mode, intensity_mode: 'rpe', target_value: '8' }),
      }),
    ).toMatchObject({ suggestion: null, reason: null }),
);
test.each([
  set({ load_mode: 'rpe', target_rpe: '8' }),
  set({ intensity_mode: 'rpe', target_value: '8' }),
])('rpe and legacy retain RTS path', (planSet) =>
  expect(
    weightSuggestionOutcome({ ...input, planSet }).suggestion?.weightKg,
  ).toBeGreaterThan(0),
);
test('target weight blocks any suggestion', () =>
  expect(
    weightSuggestionOutcome({
      ...input,
      planSet: set({
        load_mode: 'pct',
        target_pct: '75',
        target_weight: '170',
      }),
    }).suggestion,
  ).toBeNull());
test('new intensity-only prefill is empty except resolved percentage; explicit zero is faithful', () => {
  expect(
    entryPrefill(set({ load_mode: 'rpe', target_rpe: '8' }), null, {
      weightKg: 150,
      label: 'RTS',
    }),
  ).toBe('');
  expect(
    entryPrefill(set({ load_mode: 'pct', target_pct: '75' }), null, {
      weightKg: 150,
      label: '%',
    }),
  ).toBe('150');
  expect(
    entryPrefill(
      set({ load_mode: 'fixed_weight', target_weight: '0' }),
      null,
      null,
    ),
  ).toBe('0');
});
test('legacy prefill retains the main-lift empty-bar floor and accessory zero', () => {
  expect(
    entryPrefill(
      set({ intensity_mode: 'rpe', target_value: '8' }),
      null,
      null,
      true,
    ),
  ).toBe('20');
  expect(
    entryPrefill(
      set({ intensity_mode: 'rpe', target_value: '8' }),
      null,
      null,
      false,
    ),
  ).toBe('0');
  expect(
    entryPrefill(
      set({ intensity_mode: 'weight', target_value: '10' }),
      '15',
      null,
      true,
    ),
  ).toBe('20');
});
test('missing RPE and invalid reps have their own reasons; sub-6 RPE never estimates', () => {
  expect(
    weightSuggestionOutcome({ ...input, planSet: set({ load_mode: 'rpe' }) })
      .reason,
  ).toBe('This prescription has no RPE');
  expect(
    weightSuggestionOutcome({
      ...input,
      planSet: set({ load_mode: 'rpe', target_rpe: '8', target_reps: 13 }),
    }).reason,
  ).toBe('Prescription reps must be between 1 and 12');
  expect(
    weightSuggestionOutcome({
      ...input,
      planSet: set({ load_mode: 'rpe', target_rpe: '5.5' }),
    }).suggestion,
  ).toBeNull();
});

test('128 a coach range disables a calculated weight even when handed an existing suggestion', () => {
  const planSet = set({ load_mode: 'weight_range', weight_low: '190', weight_high: '195', target_pct: '80' });
  expect(weightSuggestionOutcome({ ...input, registeredOneRMKg: 250, planSet })).toEqual({ suggestion: null, reason: null });
  expect(entryPrefill(planSet, null, { weightKg: 200, label: '1RM' })).not.toBe('200');
  expect(entryPrefill(planSet, '192.5', null)).toBe('192.5');
});

const drop = set({
  id: 'drop',
  load_mode: 'free_weight',
  set_number: 4,
  top_set_drop_kg: '10.0',
  target_rpe: '7',
});
const percent = set({
  id: 'percent',
  load_mode: 'pct',
  pct_anchor: 'top_set',
  target_pct: '90',
  set_number: 3,
});
const exercise = {
  ...input.exercise,
  sets: [set({ id: 'top' }), { ...drop, id: 'first', set_number: 2 }, percent, drop],
};
const rows = synthesizeDrafts(day('day', { exercises: [exercise] }), []);
const top = { ...rows[0], status: 'complete' as const, weightText: '200' };

test('129 the same top set drives drops and percentages, ignoring warmups, extras and both reference types', () => {
  const heavier = { ...top, weightText: '300' };
  const priorDrafts = [
    top,
    { ...heavier, kind: 'extra' as const },
    { ...heavier, kind: 'warmup' as const },
    { ...heavier, planSet: set({ set_type: 'warmup' }) },
    { ...heavier, planSet: rows[1].planSet },
    { ...heavier, planSet: percent },
  ];
  const outcome = (planSet = drop) => weightSuggestionOutcome({ ...input, exercise, planSet, priorDrafts });
  expect(weightSuggestionOutcome({ ...input, exercise, planSet: drop })).toEqual({
    suggestion: null,
    reason: 'Finish the top set first',
  });
  expect(outcome().suggestion).toMatchObject({ weightKg: 190, label: 'From top set 200 kg' });
  expect(entryPrefill(drop, null, outcome().suggestion)).toBe('190');
  expect(entryPrefill(drop, '188', outcome().suggestion)).toBe('188');
  expect(outcome(percent).suggestion?.weightKg).toBe(180);
  expect(
    weightSuggestionOutcome({ ...input, exercise, planSet: drop, family: null, priorDrafts }).suggestion
      ?.weightKg,
  ).toBe(190);
});

test('129 pending drop rows follow edits and undo, while checked or manually edited loads stay put', () => {
  const pending = rows[3];
  const first = prefillTopSetDrop(pending, [top]);
  expect(first).toMatchObject({ weightText: '190', dropHint: 'From top set 200 kg', rpeText: '7' });
  const changed = [{ ...top, weightText: '205' }];
  expect(prefillTopSetDrop(first, changed).weightText).toBe('195');
  expect(prefillTopSetDrop({ ...first, status: 'complete' }, changed).weightText).toBe('190');
  expect(prefillTopSetDrop({ ...first, weightText: '188', weightEdited: true }, changed).weightText).toBe(
    '188',
  );
  setLocaleOverride('zh');
  expect(prefillTopSetDrop(first, [{ ...top, status: 'pending' }])).toMatchObject({
    weightText: '',
    dropHint: '先完成顶组',
  });
  expect(prefillTopSetDrop(first, [{ ...top, weightText: '5' }])).toMatchObject({
    weightText: '',
    dropHint: '先完成顶组',
  });
  setLocaleOverride('zh-Hant');
  expect(prefillTopSetDrop(first, changed).dropHint).toBe('按頂組 205 kg 換算');
});

test('129 an effort-only edit leaves pending weight live across save and reload', () => {
  const log = {
    id: 'edit',
    student_id: 'student',
    plan_exercise_id: exercise.id,
    exercise_id: 'squat',
    set_index: 3,
    reps: 4,
    weight_kg: null,
    rpe: '8',
    completed: false,
    failed: false,
    assumed: false,
    adhoc: false,
    logged_at: '2026-12-21T12:00:00Z',
    logged_date: '2026-12-21',
  };
  const pending = synthesizeDrafts(day('day', { exercises: [exercise] }), [log])[3];
  const first = prefillTopSetDrop(pending, [top]);
  expect(first).toMatchObject({
    weightText: '190',
    repsText: '4',
    rpeText: '8',
    dropHint: 'From top set 200 kg',
  });
  expect(pendingEditWeight(first)).toBe('');
  expect(pendingEditWeight({ ...first, weightText: '188', weightEdited: true })).toBe('188');
  expect(prefillTopSetDrop(first, [{ ...top, weightText: '205' }]).weightText).toBe('195');
  expect(prefillTopSetDrop(first, [])).toMatchObject({
    weightText: '',
    dropHint: 'Finish the top set first',
  });
  const manual = { ...pending, weightText: '188', sourceLog: { ...log, weight_kg: '188' } };
  expect(prefillTopSetDrop(manual, [top]).weightText).toBe('188');
});

test('129 clearing a checked drop restores live suggestions without clearing a manual weight', () => {
  const first = prefillTopSetDrop(rows[3], [top]);
  const pending = { completed: false, failed: false };
  expect(cycleDropResult(first, pending).originalWeightText).toBeUndefined();
  const checked = cycleDropResult(first, { completed: true });
  expect(checked.weightText).toBe('190');
  const failed = cycleDropResult({ ...checked, status: 'complete' }, { completed: false, failed: true });
  expect(failed.weightText).toBe('190');
  const red = { ...failed, status: 'failed' as const };
  expect(cycleDropResult(red, { completed: false, failed: true }).weightText).toBe('190');
  const cleared = cycleDropResult(red, pending);
  expect(cleared.weightText).toBe('');
  expect(
    prefillTopSetDrop({ ...cleared, status: 'pending' }, [{ ...top, weightText: '205' }]).weightText,
  ).toBe('195');
  expect(cycleDropResult({ ...red, weightText: '188' }, pending).weightText).toBe('188');
});

const ref = { ref_row_key: 'sumo', ref_set_number: 1, ref_actual_kg: '300' };
const referenced = { ...percent, ...ref, target_pct: '92' };
const sumo = { ...top, exercise: { ...exercise, row_key: 'sumo', exercise_id: 'custom' }, weightText: '190' };

test('130 explicit references accept system fills, but never override a coach load or borrow another set', () => {
  const filled = { ...sumo, planSet: { ...sumo.planSet, filled_by: 'silent' as const } };
  const resolve = (planSet: typeof percent = referenced, target: (typeof rows)[number] = filled) =>
    weightSuggestionOutcome({ ...input, family: null, planSet, priorDrafts: [target] }).suggestion?.weightKg;
  expect(resolve()).toBe(172.5);
  expect(resolve({ ...drop, ...ref })).toBe(180);
  expect(resolve(drop)).toBeUndefined();
  expect(resolve(referenced, { ...filled, status: 'failed' })).toBeUndefined();
  expect(resolve(referenced, { ...filled, status: 'pending' })).toBeUndefined();
  expect(resolve({ ...referenced, target_weight: '100' })).toBeUndefined();
  expect(resolve({ ...referenced, load_mode: 'weight_range', weight_low: '50', weight_high: '60' })).toBeUndefined();
  expect(resolve({ ...referenced, load_mode: 'bodyweight' })).toBeUndefined();
  expect(resolve({ ...drop, ...ref, target_weight: '100' })).toBeUndefined();
});

test('130 names a previous day, an exact local set or no target, and converts the anchor only for display', () => {
  const source = { ...sumo.exercise, id: 'other', plan_day_id: 'last', sets: [sumo.planSet, percent] };
  const display = { planDays: [day('last', { exercises: [source] })], exerciseName: () => '相扑硬拉' };
  const pending = { ...rows[2], planSet: { ...referenced, ref_actual_kg: null } };
  setLocaleOverride('zh');
  expect(prefillTopSetDrop(pending, [], display)).toMatchObject({
    weightText: '', dropHint: '先完成 W1 周一 相扑硬拉 第 1 组',
  });
  const previous = { ...pending, planSet: { ...referenced, ref_actual_kg: '190' } };
  expect(prefillTopSetDrop(previous, [], { ...display, unit: 'lb' })).toMatchObject({
    weightText: '172.5', dropHint: '按 W1 周一 相扑硬拉 第 1 组 418.9 lb 换算',
  });
  expect(prefillTopSetDrop(pending, [], { planDays: [] }).dropHint).toBeNull();
  setLocaleOverride('zh-Hant');
  const local = { planDays: [day('day', { exercises: [sumo.exercise] })] };
  const auto = prefillTopSetDrop(pending, [sumo], local);
  expect(auto.dropHint).toBe('按 第 1 組 190 kg 換算');
  expect(pendingEditWeight(auto)).toBe('');
  expect(prefillTopSetDrop(auto, [{ ...sumo, status: 'pending' }], local)).toMatchObject({
    weightText: '', dropHint: '先完成 第 1 組',
  });
  const checked = cycleDropResult(auto, { completed: true });
  expect(cycleDropResult({ ...checked, status: 'failed' }, { completed: false }).weightText).toBe('');
  const manual = { ...auto, weightEdited: true, weightText: '180' };
  expect(prefillTopSetDrop(manual, [], local).weightText).toBe('180');
});

test.each<[Locale, string, string, string, string]>([
  ['zh', '周一', '周二', '先完成 W1 {day} 相扑硬拉 第 2 组', '按 W1 {day} 相扑硬拉 第 2 组 170 kg 换算'],
  ['zh-Hant', '週一', '週二', '先完成 W1 {day} 相撲硬拉 第 2 組', '按 W1 {day} 相撲硬拉 第 2 組 170 kg 換算'],
  ['en', 'Mon', 'Tue', 'Finish W1 {day} Sumo set 2 first', 'From W1 {day} Sumo set 2, 170 kg'],
])('130 cross-day reference follows the shifted weekday in %s', (locale, monday, tuesday, waiting, from) => {
  setLocaleOverride(locale);
  const source = { ...sumo.exercise, id: 'other', plan_day_id: 'last', sets: [sumo.planSet, set({ set_number: 2 })] };
  const exerciseName = () => ({ zh: '相扑硬拉', 'zh-Hant': '相撲硬拉', en: 'Sumo' })[locale];
  for (const [shifted_to_date, weekday] of [[null, monday], ['2026-09-08', tuesday]] as const) {
    const target = day('last', { day_of_week: 1, shifted_to_date, exercises: [source] });
    const schedule = plan([target]);
    const display = { plan: schedule, planDays: schedule.days, exerciseName };
    const row = (ref_actual_kg: string | null) => prefillTopSetDrop({
      ...rows[2], planSet: { ...referenced, ref_set_number: 2, ref_actual_kg },
    }, [], display);
    expect(row(null)).toMatchObject({ weightText: '', dropHint: waiting.replace('{day}', weekday) });
    expect(row('170')).toMatchObject({ weightText: '155', dropHint: from.replace('{day}', weekday) });
  }
});

test('130 a named 1RM with free weight and a percentage still gives a load in the selected unit', () => {
  const planSet = set({ load_mode: 'free_weight', target_pct: '75', pct_lift: 'deadlift' });
  const { suggestion } = weightSuggestionOutcome({ ...input, family: null, planSet, unit: 'lb' });
  expect(suggestion?.label).toBe('From Deadlift 1RM of 440.9 lb');
  expect(entryPrefill(planSet, null, suggestion)).toBe('150');
  expect(weightSuggestionOutcome({ ...input, planSet: { ...planSet, pct_lift: null } }).suggestion).toBeNull();
});

test('130 a named e1RM label rounds only for display, never before plate rounding', () => {
  const planSet = set({ load_mode: 'pct', target_pct: '75', pct_lift: 'bench', pct_anchor: 'e1rm' });
  const { suggestion } = weightSuggestionOutcome({ ...input, planSet, e1RMKg: 199.987654 });
  expect(suggestion).toMatchObject({ label: 'From Bench e1RM of 200 kg', weightKg: 147.5 });
});
