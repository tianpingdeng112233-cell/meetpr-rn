import { setLocaleOverride } from '@/i18n';
import { afterEach, describe, expect, test } from '@jest/globals';
import { set } from '@/domain/plan/test-fixtures';
import type { PlanSet } from '@/api/domains/plans';
import { summarizeExercise as summarize, type ExerciseSummaryOptions } from '../exercise-summary';

const summarizeExercise = (sets: Parameters<typeof summarize>[0], logs: Parameters<typeof summarize>[1], suggestions: Parameters<typeof summarize>[2], options: ExerciseSummaryOptions = {}) => summarize(sets, logs, suggestions, { labels: { bodyweight: '自重', freeWeight: '自选', topSet: '顶组', unrecorded: '未记录' }, ...options });

const sets = (count: number, fields: Partial<PlanSet>) => Array.from({ length: count }, (_, index) => set({ ...fields, id: `set-${index}`, set_number: index + 1 }));

describe('107 one-line prescription table', () => {
  test('uniform weight: 4×8 130', () => {
    expect(summarizeExercise(sets(4, { target_reps: 8, target_value: '130' }), [], [])).toEqual([
      { setsReps: '4×8', load: '130', effort: 'RPE —', effortChanged: false, loadParts: [{ text: '130', changed: false }], repsChanged: false, short: false, loadChanged: false, intensityOnly: false },
    ]);
  });
});

test('per-set weights compress only consecutive equal weights', () => {
  const planned = sets(3, { target_reps: 3, target_value: '135' });
  planned[2].target_value = '120';
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '3×3', load: '135×2 / 120' }]);
});
test('different rep sections keep weights paired in prescription order', () => {
  const planned = [set({ target_reps: 1, target_value: '150' }), ...sets(3, { target_reps: 3, target_value: '135' }).map(s => ({ ...s, set_number: s.set_number + 1 }))];
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '1×1', load: '150' }, { setsReps: '3×3', load: '135' }]);
});

test.each([
  ['weight range', 4, { target_reps: 5, load_mode: 'weight_range', weight_low: '100', weight_high: '110' }, '4×5', '100–110'],
  ['rep range', 3, { target_reps: 8, target_reps_max: 10, target_value: '60' }, '3×8–10', '60'],
  ['AMRAP', 1, { target_reps: 5, set_type: 'amrap', target_value: '100' }, '1×5+', '100'],
  ['bodyweight', 3, { target_reps: 10, load_mode: 'bodyweight' }, '3×10', '自重'],
  ['bodyweight plus load', 3, { target_reps: 8, load_mode: 'bodyweight', target_weight: '10' }, '3×8', '自重+10'],
] satisfies [string, number, Partial<PlanSet>, string, string][])('%s preserves the written prescription', (_, count, fields, setsReps, load) => {
  expect(summarizeExercise(sets(count, fields), [], [])).toMatchObject([{ setsReps, load }]);
});

test.each([
  ['free weight and effort', 4, { target_reps: 12, load_mode: 'free_weight', target_rpe: '8' }, '4×12', '自选', 'RPE 8'],
  ['uniform RPE', 3, { target_reps: 5, load_mode: 'rpe', target_rpe: '8' }, '3×5', '—', 'RPE 8'],
  ['RPE range', 3, { target_reps: 5, load_mode: 'rpe_range', rpe_low: '7', rpe_high: '8' }, '3×5', '—', 'RPE 7–8'],
  ['RIR', 3, { target_reps: 10, load_mode: 'rir', rir_target: 2 }, '3×10', '—', 'RIR 2'],
] satisfies [string, number, Partial<PlanSet>, string, string, string][])('%s keeps load and effort in their own columns', (_, count, fields, setsReps, load, effort) => {
  expect(summarizeExercise(sets(count, fields), [], [])).toMatchObject([{ setsReps, load, effort }]);
});
test('2A varying RPE stays verbatim even when historical weight suggestions exist', () => {
  const planned = sets(4, { target_reps: 12, load_mode: 'rpe' }).map((s, i) => ({ ...s, target_rpe: ['6', '7', '8', '8'][i] }));
  expect(summarizeExercise(planned, [], planned.map(s => ({ plan_set_id: s.id, weight_kg: '100' }))))
    .toMatchObject([{ setsReps: '4×12', load: '—', effort: 'RPE 6/7/8/8' }]);
});
test('weight and both uniform and varying RPE retain their separate columns', () => {
  const planned = sets(4, { target_reps: 5, load_mode: 'fixed_weight', target_weight: '100', target_rpe: '7' });
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '4×5', load: '100', effort: 'RPE 7', intensityOnly: false }]);
  planned[1].target_rpe = '8';
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '4×5', load: '100', effort: 'RPE 7/8/7/7' }]);
});

test.each(['one_rm', 'e1rm'] as const)('percentage %s 107-6 shows only resolved weight, or percent if unresolved', anchor => {
  const planned = sets(5, { target_reps: 5, load_mode: 'pct', pct_anchor: anchor, target_pct: '75' });
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '5×5', load: '75%', intensityOnly: true }]);
  expect(summarizeExercise(planned, [], planned.map(s => ({ plan_set_id: s.id, weight_kg: '112.5' }))))
    .toMatchObject([{ setsReps: '5×5', load: '112.5', intensityOnly: false }]);
});
test('top-set percent waits for the top set and then shows its calculated weight', () => {
  const planned = sets(3, { target_reps: 5, load_mode: 'pct', pct_anchor: 'top_set', target_pct: '60' });
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '3×5', load: '60% 顶组' }]);
  expect(summarizeExercise(planned, [], planned.map(s => ({ plan_set_id: s.id, weight_kg: '90' }))))
    .toMatchObject([{ setsReps: '3×5', load: '90' }]);
});

const actual = (index: number, weight: string | null, reps: number, rpe: string | null = null) => ({ set_index: index, weight_kg: weight, reps, rpe });
test('student-added exercise shows unrecorded until entered, then its actual values', () => {
  expect(summarizeExercise([], [], [])).toMatchObject([{ setsReps: '—', load: '未记录', effort: 'RPE —' }]);
  expect(summarizeExercise([], [actual(0, '20', 10), actual(1, '20', 10)], []))
    .toMatchObject([{ setsReps: '2×10', load: '20' }]);
});
test('recorded values override prescription and suggestions, flag edits and short reps, and preserve explicit nulls', () => {
  const planned = sets(3, { target_reps: 6, target_value: '100' });
  expect(summarizeExercise(planned, [actual(0, '90', 4), actual(1, null, 6)], []))
    .toMatchObject([
      { setsReps: '1×4/6', load: '90', short: true, repsChanged: true, loadChanged: true },
      { setsReps: '2×6', load: '— / 100', loadChanged: true },
    ]);
});
test('recorded RPE-only groups show actual weights and effort instead of the untouched RPE summary', () => {
  const planned = sets(2, { load_mode: 'rpe', target_rpe: '8' });
  expect(summarizeExercise(planned, [actual(0, '92.5', 5, '8'), actual(1, '92.5', 5, '8')], []))
    .toMatchObject([{ setsReps: '2×5', load: '92.5', effort: 'RPE 8', intensityOnly: false }]);
});
test('warmups count as ordinary sets and advanced settings do not appear', () => {
  const planned = sets(2, { target_reps: 8, target_value: '60', rest_seconds: 120 });
  planned[0].set_type = 'warmup';
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '2×8', load: '60' }]);
});

test('weight unit follows the student preference while percent and RPE stay unchanged', () => {
  expect(summarizeExercise(sets(2, { target_reps: 5, target_value: '100' }), [], [], { unit: 'lb' }))
    .toMatchObject([{ setsReps: '2×5', load: '220.5' }]);
});

test('different rep sections retain their corresponding RPE', () => {
  const planned = [set({ set_number: 1, target_reps: 1, load_mode: 'fixed_weight', target_weight: '150', target_rpe: '8' }), set({ set_number: 2, target_reps: 3, load_mode: 'fixed_weight', target_weight: '135', target_rpe: '7' })];
  expect(summarizeExercise(planned, [], [])).toMatchObject([{ setsReps: '1×1', load: '150', effort: 'RPE 8' }, { setsReps: '1×3', load: '135', effort: 'RPE 7' }]);
});
test('only changed load tokens get emphasis when one set differs from the prescription', () => {
  expect(summarizeExercise(sets(3, { target_value: '100' }), [actual(1, '90', 5)], [])[0].loadParts).toEqual([
    { text: '100', changed: false }, { text: ' / ', changed: false },
    { text: '90', changed: true }, { text: ' / ', changed: false }, { text: '100', changed: false },
  ]);
});

test('fixed columns keep RPE in the effort column and reserve missing weight', () => {
  expect(summarizeExercise(sets(3, { target_reps: 5, load_mode: 'rpe', target_rpe: '8' }), [], []))
    .toMatchObject([{ setsReps: '3×5', load: '—', effort: 'RPE 8' }]);
});


test('same reps stay in one segment when only one RPE set has recorded weight', () => {
  const planned = sets(4, { target_reps: 5, load_mode: 'rpe', target_rpe: '8' });
  expect(summarizeExercise(planned, [actual(0, '90', 5, '8')], []))
    .toMatchObject([{ setsReps: '4×5', load: '90 / —×3', effort: 'RPE 8' }]);
});

test('partially recorded varying RPE keeps unrecorded effort values on the same row', () => {
  const planned = sets(4, { target_reps: 5, load_mode: 'rpe' }).map((s, i) => ({ ...s, target_rpe: ['6', '7', '8', '8'][i] }));
  expect(summarizeExercise(planned, [actual(0, '90', 5, '6')], []))
    .toMatchObject([{ setsReps: '4×5', load: '90 / —×3', effort: 'RPE 6/7/8/8' }]);
});

test('recorded weighted sets keep every RPE in the summary', () => {
  const planned = sets(4, { target_reps: 7, target_value: '100' });
  const logs = [6, 7, 8, 8].map((rpe, index) => actual(index, ['95', '100', '105', '110'][index], 7, String(rpe)));
  expect(summarizeExercise(planned, logs, []))
    .toMatchObject([{ setsReps: '4×7', load: '95 / 100 / 105 / 110', effort: 'RPE 6/7/8/8' }]);
});

test('weighted effort summaries preserve missing positions and varying RIR values', () => {
  const planned = sets(4, { target_reps: 7, target_value: '100' });
  expect(summarizeExercise(planned, [actual(0, '100', 7, '6'), actual(2, '100', 7, '8'), actual(3, '100', 7, '8')], []))
    .toMatchObject([{ effort: 'RPE 6/—/8/8' }]);
  expect(summarizeExercise(planned, [3, 2, 1, 1].map((rir, index) => ({ ...actual(index, '100', 7), actual_rir: rir })), []))
    .toMatchObject([{ effort: 'RIR 3/2/1/1' }]);
});

test('empty recorded effort keeps the coach type without restoring the target', () => {
  const planned = sets(2, { target_reps: 10, load_mode: 'rir', rir_target: 2 });
  expect(summarizeExercise(planned, [actual(0, '100', 10), actual(1, '100', 10)], []))
    .toMatchObject([{ effort: 'RIR —' }]);
  expect(summarizeExercise(planned, [actual(0, '100', 10, '8'), actual(1, '100', 10)], []))
    .toMatchObject([{ effort: 'RPE 8 / RIR —' }]);
});

test('an empty student-added exercise uses its remembered effort type in the summary', () => {
  expect(summarizeExercise([], [], [], { effortKinds: { 0: 'rir' } })).toMatchObject([{ effort: 'RIR —' }]);
});

test('128 pairs each set’s two ranges in order and compares their endpoints independently', () => {
  const planned = [[180, 6.5, 7.5], [185, 7.5, 8], [190, 8, 9]].map(([kg, low, high], index) => set({
    id: String(index), set_number: index + 1, load_mode: 'weight_range', weight_low: String(kg),
    weight_high: String(kg + 5), rpe_low: String(low), rpe_high: String(high),
  }));
  expect(summarizeExercise(planned, [], [])).toMatchObject([{
    load: '180–185 / 185–190 / 190–195', effort: 'RPE 6.5–7.5/7.5–8/8–9',
  }]);
  const logged = { set_index: 0, weight_kg: '185', rpe: '6.5', reps: 5 };
  expect(summarizeExercise(planned, [logged], [])).toMatchObject([{ loadChanged: false, effortChanged: false }]);
  expect(summarizeExercise(planned, [{ ...logged, rpe: '8' }], [])[0]).toMatchObject({
    effortChanged: true, loadParts: [expect.objectContaining({ changed: false }), {}, {}, {}, {}],
  });
});

test.each([
  [{ load_mode: 'bodyweight' }, '自重'],
  [{ load_mode: 'weight_range', weight_low: '190', weight_high: '195' }, '190–195'],
  [{ load_mode: 'pct', target_weight: '192.5' }, '192.5'],
] as [Partial<PlanSet>, string][])('128 prioritises %j over a resolved percentage', (fields, load) => {
  const planned = sets(1, { ...fields, target_pct: '80' });
  const result = summarizeExercise(planned, [], [{ plan_set_id: planned[0].id, weight_kg: '200' }])[0];
  expect(result.load).toBe(load);
  expect(result.effort).toMatch(/80%.*1RM/);
});

test('128 keeps varying ranges aligned by set when the summary columns are narrow', () => {
  const planned = [[180, 6.5, 7.5], [180, 7.5, 8], [190, 8, 9]].map(([kg, low, high], index) => set({
    id: String(index), set_number: index + 1, load_mode: 'weight_range', weight_low: String(kg),
    weight_high: String(kg + 5), rpe_low: String(low), rpe_high: String(high),
  }));
  expect(summarizeExercise(planned, [], [], { alignRangeSets: true })).toMatchObject([
    { setsReps: '3×5', load: '180–185', effort: 'RPE 6.5–7.5' },
    { setsReps: '', load: '180–185', effort: 'RPE 7.5–8' },
    { setsReps: '', load: '190–195', effort: 'RPE 8–9' },
  ]);
});

afterEach(() => setLocaleOverride(null));

test('129 groups adjacent prescriptions, shows the live top-set calculation and keeps checked loads', () => {
  setLocaleOverride('zh');
  const top = set({ id: 'top', target_reps: 3, load_mode: 'rpe', target_rpe: '8' });
  const drops = sets(3, { load_mode: 'free_weight', top_set_drop_kg: '10.0' }).map((s) => ({
    ...s,
    set_number: s.set_number + 1,
  }));
  const planned = [top, ...drops];
  expect(summarizeExercise(planned, [], [])).toMatchObject([
    { setsReps: '1×3', load: '—', effort: 'RPE 8' },
    { setsReps: '3×5', load: '顶组 −10', effort: 'RPE —' },
  ]);
  const suggestions = drops.map((s) => ({ plan_set_id: s.id, weight_kg: '195' }));
  expect(
    summarizeExercise(planned, [actual(0, '205', 3, '8'), actual(1, '190', 5)], suggestions),
  ).toMatchObject([{ load: '205' }, { setsReps: '3×5', load: '190 / 195×2' }]);
  const mixed = [
    { ...top, target_reps: 5 },
    ...drops.map((s, i) => ({ ...s, target_rpe: i === 1 ? '7' : null })),
  ];
  expect(summarizeExercise(mixed, [], []).map((s) => [s.setsReps, s.load, s.effort])).toEqual([
    ['1×5', '—', 'RPE 8'],
    ['1×5', '顶组 −10', 'RPE —'],
    ['1×5', '顶组 −10', 'RPE 7'],
    ['1×5', '顶组 −10', 'RPE —'],
  ]);
});

test('129 adjacent varying drops share one weight column and retain their RIR target', () => {
  const planned = sets(3, { load_mode: 'free_weight', rir_target: 2 }).map((s, i) => ({
    ...s,
    top_set_drop_kg: ['5.0', '7.5', '10.0'][i],
  }));
  setLocaleOverride('zh');
  expect(summarizeExercise(planned, [], [])).toMatchObject([
    { setsReps: '3×5', load: '顶组 −5/−7.5/−10', effort: 'RIR 2' },
  ]);
  const suggestions = planned.map((s, i) => ({ plan_set_id: s.id, weight_kg: ['95', '92.5', '90'][i] }));
  expect(summarizeExercise(planned, [], suggestions)).toMatchObject([
    { setsReps: '3×5', load: '95/92.5/90' },
  ]);
  setLocaleOverride('en');
  expect(summarizeExercise(planned, [], [])[0].load).toBe('Top set −5/−7.5/−10');
});

test('129 an unchecked effort-only log keeps the suggested load in the summary', () => {
  setLocaleOverride('en');
  const planned = [set({ load_mode: 'free_weight', top_set_drop_kg: '10.0' })];
  const edit = { ...actual(0, null, 5, '8'), completed: false, failed: false };
  const suggestions = [{ plan_set_id: 'set', weight_kg: '195' }];
  expect(summarizeExercise(planned, [edit], suggestions)).toMatchObject([{ load: '195', effort: 'RPE 8' }]);
  expect(summarizeExercise(planned, [edit], [])).toMatchObject([{ load: 'Top set −10' }]);
  expect(summarizeExercise(planned, [{ ...edit, completed: true }], suggestions)).toMatchObject([
    { load: '—' },
  ]);
});

test('130 the header shows reference expressions or computed loads even after a reps-only edit', () => {
  const ref = { ref_row_key: 'a', ref_set_number: 1 };
  const planned = [
    set({ ...ref, load_mode: 'pct', pct_anchor: 'top_set', target_pct: '92' }),
    set({ ...ref, id: 'drop', set_number: 2, load_mode: 'free_weight', top_set_drop_kg: '10' }),
    set({ ...ref, id: 'last', set_number: 3, load_mode: 'free_weight', top_set_drop_kg: '5' }),
  ];
  const pending = [{ ...actual(0, null, 5), completed: false }];
  expect(summarizeExercise(planned, pending, []).map(s => s.load)).toEqual(['92%', '−10/−5']);
  expect(summarizeExercise(planned, [], [], { unit: 'lb' }).map(s => s.load)).toEqual(['92%', '−22/−11']);
  const weights = planned.map((s, i) => ({ plan_set_id: s.id, weight_kg: ['172.5', '180', '185'][i] }));
  expect(summarizeExercise(planned, pending, weights).map(s => s.load)).toEqual(['172.5', '180/185']);
  expect(summarizeExercise(planned, [actual(0, '170', 5)], weights)[0].load).toBe('170');
});

test.each<[(string | null)[], string]>([
  [[null, '0', null], '自重'],
  [['10', '10', '10'], '自重+10'],
  [[null, '10', '10'], '自重+10'],
  [['5', '10'], '自重+5/10'],
  [['5', '10', '10'], '自重+5/10/10'],
  [[null, '5', '10'], '自重+0/5/10'],
])('137 actual bodyweight loads %j display as %s without highlighting added weight', (weights, expected) => {
  const planned = sets(weights.length, { load_mode: 'bodyweight', target_reps: 10, target_weight: '15' });
  const logs = weights.map((kg, index) => actual(index, kg, 10));
  expect(summarizeExercise(planned, logs.reverse(), [])).toMatchObject([{
    load: expected, loadChanged: false, loadParts: [{ text: expected, changed: false }],
    setsReps: `${weights.length}×10`, effort: 'RPE —',
  }]);
});

test('137 preview uses prescribed loads and converts the ordered values to lb', () => {
  const planned = sets(3, { load_mode: 'bodyweight', target_reps: 10, rir_target: 2 });
  planned[1].target_weight = '5';
  planned[2].target_weight = '10';
  expect(summarize(planned, [], [], { unit: 'lb' })).toMatchObject([{ load: 'BW+0/11/22', effort: 'RIR 2' }]);
});

test('137 mixed exercise keeps per-set labels for legacy and explicit bodyweight', () => {
  const planned = sets(3, { target_reps: 10, target_value: '80' });
  Object.assign(planned[0], { intensity_mode: 'rpe', target_value: '10', coach_note: '自重 慢放' });
  planned[2].load_mode = 'bodyweight';
  const logs = [actual(0, null, 10), actual(2, '10', 10)];
  expect(summarizeExercise(planned, logs, [])).toMatchObject([{ load: '自重 / 80 / 自重+10', loadChanged: false }]);
});

test('137 R1 extra loads join the bodyweight sequence, even with a gap for a warm-up', () => {
  const planned = sets(2, { load_mode: 'bodyweight', target_reps: 10 });
  const logs = [actual(0, '5', 10), actual(1, '10', 10), actual(3, null, 10)];
  expect(summarizeExercise(planned, logs, [])).toMatchObject([{ setsReps: '3×10', load: '自重+5/10/0' }]);
  expect(summarizeExercise(planned, [actual(0, '55', 10), actual(3, '55', 10)], []))
    .toMatchObject([{ load: '自重+55' }]);
  expect(summarizeExercise(planned, [actual(3, '55', 8)], []).map(segment => segment.load))
    .toEqual(['自重', '自重+55']);
});

test('137 R1 mixed exercise extras follow the last non-warmup prescription by set number only', () => {
  const [fixed, legacy, warmup] = sets(3, { target_reps: 10, target_value: '80' });
  Object.assign(legacy, { intensity_mode: 'rpe', target_value: '10', coach_note: 'Bodyweight' });
  warmup.set_type = 'warmup';
  const extras = [actual(3, '0', 10), actual(4, '5', 10)];
  expect(summarizeExercise([warmup, legacy, fixed], extras, [])[0].load).toBe('80 / 自重 / 80 / 自重 / 自重+5');
  fixed.set_number = 2;
  legacy.set_number = 1;
  expect(summarizeExercise([legacy, fixed], extras, [])[0].load).toBe('自重 / 80 / 0 / 5');
  expect(summarizeExercise([], extras, [])[0].load).toBe('0 / 5');
});
