import { afterEach, expect, test } from '@jest/globals';
import { ChatSetRefFromWireSchema, toSetRefWire, type ChatSetRef } from '@/api/domains/chat';
import { setLocaleOverride } from '@/i18n';
import {
  buildCandidates,
  SetRefPickerPresentation,
  canonicalFirstLine,
  canonicalBody,
  displayFirstLine,
  normalizeSetRef,
  setRefBodyAllowed,
  ChatSetCardPresentation,
} from '../set-ref';
import { feedbackVideoBadge } from '../conversation-model';
import { presentBadge } from '@/features/video-player/badge-presentation';
import { day, set } from '@/domain/plan/test-fixtures';
import type { SetLog } from '@/api/domains/sets';
import { synthesizeDrafts } from '@/features/training/drafts';
import { EMPTY_VIDEO_UPLOAD } from '@/features/training/video-upload/model';

const id = '10000000-0000-4000-8000-000000000000';
const logged: ChatSetRef = { v: 1, source: 'logged', exerciseName: 'Squat', setNumber: 2, setTotal: 3, weightKg: '100', reps: 5, rpe: '8', dayDate: '2026-09-05', setLogId: id };
afterEach(() => setLocaleOverride(null));
test('canonical wire lines match the frozen iOS Chinese literals', () => {
  expect(canonicalFirstLine(logged)).toBe('[训练分享] Squat 第2组/3 100kg×5 @RPE8 (2026-09-05)');
  expect(canonicalFirstLine({ ...logged, source: 'planned', repsMax: 8 })).toBe('[训练计划] Squat 第2组/3 计划 100kg×5-8 @RPE8 (2026-09-05)');
  expect(canonicalFirstLine({ ...logged, weightKg: null, rpe: null, setTotal: null })).toBe('[训练分享] Squat 第2组 -kg×5 (2026-09-05)');
});

test('body preserves the optional note and display uses the active locale', () => {
  expect(canonicalBody(logged, '')).toBe(canonicalFirstLine(logged));
  expect(canonicalBody(logged, '  Why?\nNext')).toBe('[训练分享] Squat 第2组/3 100kg×5 @RPE8 (2026-09-05)\n  Why?\nNext');
  setLocaleOverride('en');
  expect(displayFirstLine(logged)).toBe('[Training share] Squat Set 2 of 3 100kg×5 @RPE8 (2026-09-05)');
  setLocaleOverride('zh');
  expect(displayFirstLine(logged)).toBe('[训练分享] Squat 第2组/3 100kg×5 @RPE8 (2026-09-05)');
});
test('normalization validates snapshots and removes only allowed decimal trailing zeros', () => {
  expect(normalizeSetRef({ ...logged, weightKg: '100.00', rpe: '8.0' })).toEqual(logged);
  for (const invalid of [{ setNumber: 0 }, { setTotal: 1 }, { dayDate: '2026-02-30' }, { dayDate: '2026-9-05' }, { weightKg: '0100' }, { weightKg: '100.000' }, { rpe: '8.2' }, { repsMax: 5 }, { reps: -1 }]) {
    expect(() => normalizeSetRef({ ...logged, ...invalid })).toThrow();
  }
});
test('body limit counts UTF-16 code units', () => {
  expect(setRefBodyAllowed('😀'.repeat(2000))).toBe(true);
  expect(setRefBodyAllowed('😀'.repeat(2000) + 'a')).toBe(false);
});
test('card notes distinguish absent, explicitly empty, and nonempty; mismatches fall back to text', () => {
  const message = { kind: 'text' as const, set_ref: logged, body: canonicalFirstLine(logged) };
  expect(ChatSetCardPresentation(message)?.note).toBeNull();
  expect(ChatSetCardPresentation({ ...message, body: message.body + '\n' })?.note).toBe('');
  expect(ChatSetCardPresentation({ ...message, body: message.body + '\nWhy?\nAgain' })?.note).toBe('Why?\nAgain');
  expect(ChatSetCardPresentation({ ...message, body: '[Wrong] Squat (2026-09-05)\nWhy?' })).toBeNull();
});

test('candidates order recent logs before unrecorded prescriptions and preserve upload identity', () => {
  const exercise = { id: 'exercise', exercise_id: 'squat', plan_day_id: 'day', sort_order: 0, is_main_lift: true, notes: null,
    sets: [set({ id, set_number: 1 }), set({ id: id2, set_number: 2 }), set({ id: id3, set_number: 3 })] };
  const planDay = day('day', { exercises: [exercise] });
  const makeLog = (logId: string, index: number, hour: number): SetLog => ({ id: logId, student_id: 'student', plan_exercise_id: exercise.id, exercise_id: 'squat', set_index: index, weight_kg: '100.00', reps: 5, rpe: '8.0', completed: true, failed: false, assumed: false, adhoc: false, logged_date: '2026-09-05', logged_at: `2026-09-05T${hour}:00:00Z` });
  const drafts = synthesizeDrafts(planDay, [makeLog(id, 0, 10), makeLog(id2, 1, 11)]);
  const candidates = buildCandidates({ planDay, drafts, dayDate: '2026-09-05', exerciseNames: new Map([['squat', 'Squat']]), videos: {
    a: { ...EMPTY_VIDEO_UPLOAD, status: 'uploaded', setLogId: id, attachmentId: id3 },
    b: { ...EMPTY_VIDEO_UPLOAD, status: 'pending', setLogId: id2, createdAt: 20 },
  } });
  expect(candidates.map(c => c.id)).toEqual([id2, id, id3]);
  const race = buildCandidates({ planDay, drafts, dayDate: '2026-09-05', exerciseNames:new Map(), videos: {
    ['student:'+id3]: { ...EMPTY_VIDEO_UPLOAD, status:'uploaded', setLogId:'new-log', attachmentId:id2 },
  } });
  expect(race.find(c=>c.id===id3)?.videoUnknown).toBe(true);
  expect(candidates.map(c => c.source.setTotal)).toEqual([3, 3, 3]);
  expect(candidates[0].video).toMatchObject({ state: 'uploading', recordKey: 'b', createdAt: 20 });
  expect(candidates[1].video).toMatchObject({ state: 'ready', videoId: id3 });
  expect(candidates[2]).toMatchObject({ source: { source: 'planned', planSetId: id3, weightKg: '0' } });
  const sparse = { ...exercise, sets: [exercise.sets[2],exercise.sets[0]] };
  const sparseDay = day('day',{exercises:[sparse]});
  const sparseDrafts = synthesizeDrafts(sparseDay,[makeLog(id2,1,11)]);
  const unlinked = buildCandidates({planDay:sparseDay,drafts:sparseDrafts,dayDate:'2026-09-05',exerciseNames:new Map(),videos:{
    ['student:'+id3]:{...EMPTY_VIDEO_UPLOAD,status:'pending',createdAt:42},
  }});
  expect(unlinked.find(c=>c.id===id2)?.video).toMatchObject({state:'uploading',recordKey:'student:'+id3,createdAt:42});
  const extra = { ...drafts[0], setIndex: 4, sourceLog: makeLog(id, 4, 12) };
  expect(buildCandidates({ planDay, drafts: [extra], dayDate: '2026-09-05', exerciseNames: new Map(), videos: { a: { ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: id } } })[0]).toMatchObject({ source: { setNumber: 5, setTotal: null }, video: { state: 'failed' } });
});

const id2 = '20000000-0000-4000-8000-000000000000';
const id3 = '30000000-0000-4000-8000-000000000000';
test('picker preselects only the requested set, groups exercises and allows one selection', () => {
  setLocaleOverride('en');
  const picker = new SetRefPickerPresentation();
  const candidates = [
    { id, exerciseId: 'squat', dayLabel: 'W2D1', source: logged },
    { id: id2, exerciseId: 'squat', dayLabel: 'W2D1', source: { ...logged, setNumber: 1, rpe: null }, video: { state: 'ready' as const, videoId: id } },
    { id: id3, exerciseId: 'bench', dayLabel: 'W2D1', source: { ...logged, exerciseName: 'Bench', source: 'planned' as const } },
  ];
  picker.load(candidates);
  expect(picker.canSend).toBe(false);
  expect(picker.sendSummary).toBe('');
  expect(picker.groups).toMatchObject([
    { exerciseName: 'Squat', dayLabel: 'W2D1', cells: [
      { id: id2, title: 'Set 1', metrics: '100kg × 5', status: 'Logged · video' },
      { id, title: 'Set 2', metrics: '100kg × 5', status: 'Logged · RPE 8' },
    ] },
    { exerciseName: 'Bench', cells: [{ id: id3, status: 'Planned' }] },
  ]);
  picker.load(candidates, id2);
  expect(picker.selectedCandidate?.id).toBe(id2);
  picker.select(id);
  picker.select('missing');
  expect(picker.selectedCandidate?.id).toBe(id);
  expect(picker.canSend).toBe(true);
  expect(picker.sendSummary).toBe('Sends Set 2 of Squat with your question');
  picker.load(candidates, 'missing');
  expect(picker.canSend).toBe(false);
});

test('planned candidates use prescription set numbers and preserve legacy zero RPE', () => {
  const exercise = { id: 'exercise', exercise_id: 'squat', plan_day_id: 'day', sort_order: 0, is_main_lift: true, notes: null,
    sets: [set({ id, set_number: 2, intensity_mode: 'rpe', target_value: '0.0' }), set({ id: id2, set_number: 3 })] };
  const candidates = buildCandidates({ planDay: day('day', { exercises: [exercise] }), drafts: [], dayDate: '2026-09-05', exerciseNames: new Map(), videos: {} });
  // Set 3 is invalid with only two prescribed sets; do not relabel it as Set 2.
  expect(candidates).toHaveLength(1);
  expect(candidates[0].source).toMatchObject({ setNumber: 2, setTotal: 2, rpe: '0.0' });
});

test('an invalid recorded snapshot cannot enable sending or crash picker presentation', () => {
  const picker = new SetRefPickerPresentation();
  picker.load([{ id, source: { ...logged, rpe: '8.2' } }], id);
  expect(picker.canSend).toBe(false);
  expect(picker.selectedReference).toBeNull();
});


test.each([
  { load_mode: 'bodyweight' as const },
  { load_mode: 'free_weight' as const },
  { coach_note: '自重' },
  { load_mode: 'free_weight' as const, target_rpe: '8' },
])('056 planned sharing ignores projections and keeps independent RPE: %j', fields => {
  const planSet = set({ id, intensity_mode: 'rpe', target_value: '10.00', ...fields });
  const planDay = day('day', { exercises: [{ id: 'exercise', exercise_id: 'squat', plan_day_id: 'day', sort_order: 0, is_main_lift: true, notes: null, sets: [planSet] }] });
  const candidates = buildCandidates({ planDay, drafts: [], dayDate: '2026-09-05', exerciseNames: new Map(), videos: {} });
  expect(candidates).toHaveLength(1);
  expect(candidates[0].source.rpe).toBe('target_rpe' in fields ? '8' : null);
  expect(candidates[0].source.weightKg).toBeNull();
  const copy = displayFirstLine(normalizeSetRef(candidates[0].source));
  expect(copy).not.toContain('RPE10');
  if ('target_rpe' in fields) expect(copy).toContain('RPE8');
});


test('null weight uses a dash in display copy without rewriting the frozen historical protocol', () => {
  expect(displayFirstLine({ ...logged, weightKg: null })).toContain('—kg');
  expect(canonicalFirstLine({ ...logged, weightKg: null })).toContain('-kg');
});

test.each([undefined, 0, 1, 12])('150 failure reference with %s reps round trips without changing the canonical body', reps => {
  setLocaleOverride('zh');
  const exercise = { id: 'exercise', exercise_id: 'pull', plan_day_id: 'day', sort_order: 0, is_main_lift: false, notes: null,
    sets: [set({ id, set_type: 'failed', target_reps: 1, load_mode: 'bodyweight' })] };
  const planDay = day('day', { exercises: [exercise] });
  const drafts = synthesizeDrafts(planDay, reps == null ? [] : [
    { id: id2, plan_exercise_id: exercise.id, set_index: 0, reps, completed: true, weight_kg: null, rpe: null } as SetLog,
  ]);
  const [candidate] = buildCandidates({ planDay, drafts, dayDate: '2027-01-01', exerciseNames: new Map([['pull','Pull-up']]), videos: {} });
  const wire = toSetRefWire(normalizeSetRef(candidate.source));
  expect(wire.reps).toBe(reps === 12 ? 12 : null);
  const ref = ChatSetRefFromWireSchema.parse(wire);
  const body = canonicalFirstLine(ref);
  expect(body).toContain(reps === 12 ? '×12' : '×-');
  expect(ChatSetCardPresentation({ kind: 'set_ref', set_ref: ref, body })).not.toBeNull();
  expect(displayFirstLine(ref)).toContain(reps === 12 ? '×12' : '×力竭');
});

test('150 shared video badge uses the null snapshot as Failure', () => {
  setLocaleOverride('en');
  expect(presentBadge(feedbackVideoBadge({ ...logged, reps: null })!, 'playback')?.reps).toBe('Failure');
});
