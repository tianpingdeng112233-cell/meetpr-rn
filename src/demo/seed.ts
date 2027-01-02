import type { BodyWeightRecord } from '@/api/domains/body-weights';
import type { User } from '@/api/auth';
import type { Exercise } from '@/api/domains/exercises';
import type { PlanDay, PlanDetail, PlanExercise, PlanSet } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import type { OnboardingProfile } from '@/api/domains/onboarding';
import type { BindRequest } from '@/api/domains/bind';
import type { FeedbackItem } from '@/api/domains/feedback';
import { toSetRefWire, type ChatSetRef, type Conversation, type SetRefWire } from '@/api/domains/chat';
import { mondayOf } from '@/domain/plan/week-strip';
import { recommendedDate } from '@/domain/plan/sequence';
import { getLocale, t } from '@/i18n';
import { canonicalBody } from '@/features/chat/set-ref';
import { isDaySkipDemo, isFailureRepsDemo, isUpdateNotesDemo } from './mode';
import warmups from './warmups.json';

export const demoId = (number: number) => `de000000-0000-4000-8000-${number.toString(16).padStart(12, '0')}`;
export function offsetDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export type DemoMessage = {
  id: string; conversation_id: string; seq: number; sender_id: string;
  kind: 'text' | 'set_ref'; body: string; client_id: string; created_at: string;
  set_ref?: SetRefWire; video_id?: string;
};

/** Synthetic wire DTOs. Every date except the athlete's birthday follows the supplied local day. */
export function buildDemoSeed(today: string, { coachedHistoryDemo = false } = {}) {
  let serial = 1;
  const id = () => demoId(serial++);
  const failureReps = isFailureRepsDemo();
  const daySkip = !failureReps && isDaySkipDemo();
  const choice = failureReps || daySkip ? null : process.env.EXPO_PUBLIC_DEMO_FINISH_LATER;
  const finishLater = choice === 'now' || choice === 'later' || choice === 'silent' || choice === 'zero' ? choice : null;
  const scene = failureReps || finishLater || daySkip ? null : process.env.EXPO_PUBLIC_DEMO_PLAN_NOTICE;
  const notice = scene === 'first' || scene === 'extended' || scene === 'half' || scene === 'next' ? scene : null;
  const rpeRange = !failureReps && !daySkip && !finishLater && !notice && process.env.EXPO_PUBLIC_DEMO_RPE_RANGE === '1';
  const weekDates = !failureReps && !daySkip && !finishLater && !notice && !rpeRange && process.env.EXPO_PUBLIC_DEMO_WEEK_DATES === '1';
  // The four notice scenes match the fixed Wednesday schedule in the signed-off prototype.
  const cutoff = notice ? '2026-12-25' : today;
  const start = daySkip ? offsetDate(today, -23) : finishLater ? offsetDate(mondayOf(today), -21) : notice ? (notice === 'first' ? '2026-12-30' : '2026-12-02') : offsetDate(cutoff, weekDates ? -19 : -21);
  const timestamp = `${start}T12:00:00Z`;
  const user: User = { id: id(), phone: null, email: 'alex@example.test', name: 'Alex Chen', role: 'coached_student', created_at: timestamp };
  const coach: User = { id: id(), phone: null, email: 'sam@example.test', name: notice || finishLater ? t('demo.planNotice.coach', [], 'zh') : 'Sam Carter', role: 'coach', created_at: timestamp };
  const mode = process.env.EXPO_PUBLIC_DEMO_INJURY;
  const wizard = mode === 'wizard';
  const grant = wizard || mode === 'none' || mode === 'pending'
    ? null : { granted_at: timestamp, notice_version: 'v2.4' };
  // A populated profile resumes at the last step even without completed_at.
  const profile: OnboardingProfile = wizard ? {
    user_id: user.id, unit_preference: null, gender: null, birth_date: null, height_cm: null, weight_kg: null, training_years: null,
    squat_stance: null, deadlift_style: null, bench_grip: null, squat_1rm_kg: null, bench_1rm_kg: null, deadlift_1rm_kg: null,
    training_days: null, gym_tier: null, equipment_overrides: null, daily_life_intensity: null, life_stress: null,
    recovery_speed: null, sleep_hours: null, muscle_groups_to_strengthen: null, injury_areas: [], injury_notes: null,
    is_competing: null, competition_date: null, target_weight_class: null, note_to_coach: null,
    completed_at: null, created_at: timestamp, updated_at: timestamp, upload_attachment_ids: [],
  } : {
    user_id: user.id, unit_preference: 'kg', gender: 'male', birth_date: '1996-05-14', height_cm: '178', weight_kg: '83.50', training_years: 5,
    squat_stance: 'low_bar', deadlift_style: 'conventional', bench_grip: 'standard', squat_1rm_kg: '190', bench_1rm_kg: '115', deadlift_1rm_kg: '225',
    training_days: ['mon', 'wed', 'fri', 'sun'], gym_tier: 'professional', equipment_overrides: [], daily_life_intensity: 2, life_stress: 2,
    recovery_speed: 3, sleep_hours: 8, muscle_groups_to_strengthen: ['back'], injury_areas: mode === 'none' ? [] : ['knee'],
    injury_notes: mode === 'none' ? null : 'Left knee gets sore after heavy squats, so I warm up longer', is_competing: true, competition_date: offsetDate(today, 37),
    target_weight_class: 'IPF · 83 kg', note_to_coach: 'I would like to build confidence with my squat before the meet.',
    completed_at: timestamp, created_at: timestamp, updated_at: timestamp, upload_attachment_ids: [],
  };
  const catalog: [string, Exercise['main_lift_family'], string | null][] = [
    ['Squat', 'squat', 'low_bar'], ['Bench Press', 'bench', null], ['Deadlift', 'deadlift', 'conventional'],
    ['Paused Squat', 'squat', null], ['Close-grip Bench Press', 'bench', null], ['Paused Deadlift', 'deadlift', null],
    ['Leg Press', null, null], ['Cable Row', null, null], ['Pull-up', null, null],
    ['Leg Curl', null, null], ['Triceps Extension', null, null], ['Plank', null, null],
  ];
  const exercises: Exercise[] = catalog.map(([name, family, stance], index) => ({
    id: id(), name, name_en: name, exercise_type: index < 3 ? 'main_lift' : index < 6 ? 'variation' : 'accessory',
    main_lift_family: family, is_competition_lift: index < 3, competition_stance: stance,
    muscle_groups: [], equipment: index < 6 ? ['barbell'] : [], movement_pattern: [], created_by_coach_id: null, created_at: timestamp,
  }));
  const plan: PlanDetail = {
    id: id(), coach_id: coach.id, trainee_id: user.id, name: notice || finishLater ? t('demo.planNotice.winter', [], 'zh') : 'Strength block', start_date: start, end_date: offsetDate(start, weekDates ? 27 : 41), plan_weeks: weekDates ? 4 : 6,
    source: 'coach', source_template_id: null, status: 'published', kind: 'regular', published_at: timestamp,
    anchor_weekday: new Date(`${start}T12:00:00Z`).getUTCDay() || 7,
    created_at: timestamp, updated_at: timestamp, total_shift_days: 0, latest_shift_created_at: null, days: [],
  };
  const logs: SetLog[] = [];
  const mainPairs = [[0, 1], [2, 1], [0, 2], [1, 2]];
  // Historical sessions include a lighter day and a repeat before progressing again.
  const mainHistoryIncreases = [0, 2.5, 0, 5, 7.5, 7.5, 10, 12.5, 15];
  const mainAppearances = [0, 0, 0];
  const mainEfforts = [[7.5, 8, 8.5], [8, 7.5, 9], [7.5, 8.5, 8], [8, 8.5, 7.5]];
  const accessoryEfforts = [6.5, 7.5, 8, 7, 8.5, 9];
  if (failureReps) {
    seedFailureReps(today, plan, logs, exercises, id);
  } else if (finishLater) {
    profile.bench_1rm_kg = '133.3';
    profile.is_competing = false;
    profile.competition_date = null;
    seedFinishLater(finishLater, today, plan, logs, exercises, id);
  } else for (let week = 1; week <= (notice === 'next' ? 8 : plan.plan_weeks); week++) {
    const slots = daySkip ? [1, 3, 5] : notice ? [1, 3, 4, 6] : weekDates ? [1, 3, 4] : [1, 3, 5, 7];
    for (const [slot, weekday] of slots.entries()) {
      const day: PlanDay = { id: id(), plan_id: plan.id, day_of_week: weekday, week_number: week, sort_order: slot,
        shifted_to_date: null, completed_at: null, completion_source: null, exercises: [] };
      if (weekDates && week === 1 && slot === 2) {
        day.coach_date = recommendedDate(plan, day);
        day.shifted_to_date = offsetDate(today, -1);
      }
      const date = recommendedDate(plan, day);
      const completed = weekDates ? week === 1 : date < cutoff && !(daySkip && week === 3 && slot === 1);
      if (completed) { day.completed_at = `${date}T15:00:00Z`; day.completion_source = 'manual'; }
      const indexes = [...mainPairs[slot], ...(slot % 2 === 0 ? [6, 7, 8] : [9, 10, 11])];
      indexes.forEach((index, order) => {
        const main = index < 3;
        const mode = main || order === 2 ? 'fixed_weight' : order === 3 ? 'rpe' : 'rir';
        const weight = main ? [130, 75, 160][index] + (week - 1) * 5 + slot * 2.5 : [170, 60, 0, 40, 25, 0][index - 6];
        const exercise: PlanExercise = {
          id: id(), plan_day_id: day.id, exercise_id: exercises[index].id, is_main_lift: main, sort_order: order,
          notes: index === 0 ? 'Brace before each rep. Keep your upper back tight throughout the set.' : order === 2 ? 'Control the lowering phase and keep every rep smooth.' : null, sets: [],
        };
        // The escaped coach-note token is fixture wire data matching the existing bodyweight parser.
        for (let setIndex = 0; setIndex < 3; setIndex++) {
          exercise.sets.push({ id: id(), plan_exercise_id: exercise.id, set_number: setIndex + 1, target_reps: main ? 5 : 10,
            target_reps_max: null, load_mode: mode, target_weight: mode === 'fixed_weight' ? String(weight) : null,
            target_rpe: mode === 'rpe' ? '8' : null, rir_target: mode === 'rir' ? 2 : null,
            intensity_mode: mode === 'fixed_weight' ? 'weight' : 'rpe', target_value: mode === 'fixed_weight' ? String(weight) : '8',
            set_type: 'working', rest_seconds: main ? 180 : null, coach_note: mode === 'rir' ? '\u81ea\u91cd' : null, created_at: timestamp });
          if (completed) logs.push({ id: id(), student_id: user.id, plan_exercise_id: exercise.id, exercise_id: exercise.exercise_id,
            set_index: setIndex, weight_kg: String(main ? [130, 75, 160][index] + (mainHistoryIncreases[mainAppearances[index]] ?? 0) : weight),
            reps: main ? 5 : 10 - (setIndex === 2 && (week + slot + order) % 7 === 0 ? 1 + (week + slot) % 2 : 0),
            rpe: String(main ? mainEfforts[mainAppearances[index] % mainEfforts.length][setIndex]
              : accessoryEfforts[(week + slot + order + setIndex) % accessoryEfforts.length]), coach_rpe: null,
            completed: true, failed: false, assumed: false, adhoc: false, logged_date: date, logged_at: `${date}T12:00:00Z` });
        }
        day.exercises.push(exercise);
        if (main && completed) mainAppearances[index]++;
      });
      plan.days.push(day);
    }
  }
  const binding: BindRequest = { id: id(), student_id: user.id, coach_id: coach.id, coach_display_name: coach.name!, invite_code_id: null,
    status: wizard ? 'cancelled' : 'accepted', submitted_at: timestamp, responded_at: timestamp, expired_at: `${offsetDate(today, 60)}T12:00:00Z`, skip_evaluation: true, skip_reason: null, ended_at: null };
  const feedback: FeedbackItem[] = ['Your squat depth looks consistent. Keep the same setup.', 'Good control on the bench press. Keep your feet steady.', 'Strong work this week. Take your time with the warm-up.'].map((text, index) => ({
    id: id(), coach_id: coach.id, student_id: user.id, day_date: offsetDate(today, -6 + index * 2), plan_exercise_id: null, video_id: null,
    text, posted_at: `${offsetDate(today, -6 + index * 2)}T16:00:00Z`, read_at: index < 2 ? `${offsetDate(today, -5 + index * 2)}T12:00:00Z` : null,
  }));
  const conversationId = id();
  const current = plan.days.find(day => !day.completed_at)!;
  // Reserve the original message IDs before cloning the upcoming plan.
  const messageIds = Array.from({ length: 5 }, id);
  const bodyWeights: BodyWeightRecord[] = [84.2, 84.0, 84.1, 83.8, 83.9, 83.6, 83.7, 83.4, 83.6, 83.5].map((weight, index) => ({
    recorded_on: offsetDate(today, -29 + index * 3), weight_kg: weight.toFixed(2),
  }));
  if (notice === 'next') {
    plan.plan_weeks = 4;
    plan.end_date = offsetDate(start, 27);
  }
  const upcoming: PlanDetail = { ...plan, id: id(), name: 'Next strength block', start_date: offsetDate(plan.end_date, 1), end_date: offsetDate(plan.end_date, 28), plan_weeks: 4, published_at: `${today}T12:00:00Z`, days: [] };
  if (notice === 'next') {
    upcoming.published_at = '2026-12-24T12:00:00Z';
    upcoming.name = t('demo.planNotice.peak', [], 'zh');
    upcoming.plan_weeks = 8;
    upcoming.end_date = offsetDate(plan.end_date, 56);
  }
  upcoming.days = plan.days.filter(day => day.week_number <= upcoming.plan_weeks).map(day => {
    const dayId = id();
    return { ...day, id: dayId, plan_id: upcoming.id, completed_at: null, completion_source: null, shifted_to_date: null,
      exercises: day.exercises.map(exercise => {
        const exerciseId = id();
        return { ...exercise, id: exerciseId, plan_day_id: dayId, sets: exercise.sets.map(set => ({ ...set, id: id(), plan_exercise_id: exerciseId })) };
      }) };
  });
  if (notice === 'next') plan.days = plan.days.filter(day => day.week_number <= 4);
  if (rpeRange) {
    profile.bench_1rm_kg = '133.3';
    profile.deadlift_1rm_kg = '212';
    profile.deadlift_style = 'conventional';
    const [squat, bench, deadlift] = exercises;
    // Growth replays past logs into local estimates. Leave these two histories without qualifying RPEs.
    for (const log of logs) {
      if (log.exercise_id === bench.id || log.exercise_id === deadlift.id) log.rpe = null;
    }
    // System catalog wire names, with the same English fallback as the normal demo.
    squat.name = '\u7ade\u6280\u6df1\u8e72';
    bench.name = '\u7ade\u6280\u5367\u63a8';
    deadlift.name = '\u4f20\u7edf\u786c\u62c9';
    const paused = { ...exercises[4], id: id(), name: '\u6682\u505c\u5367\u63a8', name_en: 'Paused Bench Press' };
    exercises.push(paused);

    // Reuse the squat's IDs so the demo chat reference still points to the same set.
    const [squatRow, benchRow] = current.exercises;
    const row = (lift: Exercise, order: number, count: number, target: Partial<PlanSet>, source?: PlanExercise): PlanExercise => {
      const exerciseId = source?.id ?? id();
      return {
        id: exerciseId, plan_day_id: current.id, exercise_id: lift.id, sort_order: order,
        is_main_lift: lift.is_competition_lift, notes: source?.notes ?? null,
        sets: Array.from({ length: count }, (_, index) => ({
          id: source?.sets[index]?.id ?? id(), plan_exercise_id: exerciseId, set_number: index + 1,
          target_reps: 3, target_reps_max: null, load_mode: 'rpe', target_weight: null, target_rpe: '8',
          intensity_mode: 'rpe', target_value: '8', set_type: 'working', rest_seconds: 180,
          coach_note: null, created_at: timestamp, ...target,
        })),
      };
    };
    current.exercises = [
      row(bench, 0, 4, {}, benchRow),
      row(deadlift, 1, 3, { load_mode: 'rpe_range', target_rpe: null, rpe_low: '7', rpe_high: '8', target_value: '7' }),
      row(squat, 2, 3, { target_reps: 5, load_mode: 'fixed_weight', target_weight: '140', intensity_mode: 'weight', target_value: '140' }, squatRow),
      row(paused, 3, 3, { target_reps: 5, target_rpe: '7', target_value: '7' }),
    ];
  }
  const sharedExercise = rpeRange ? current.exercises[2] : current.exercises[0];
  const set = sharedExercise.sets[0];
  const sharedSet: ChatSetRef = { v: 1, source: 'planned', exerciseName: exercises.find(item => item.id === sharedExercise.exercise_id)!.name, setNumber: set.set_number,
    setTotal: sharedExercise.sets.length, weightKg: set.target_weight, reps: set.target_reps,
    repsMax: set.target_reps_max, rpe: set.target_rpe ?? null, dayDate: recommendedDate(plan, current), setLogId: null, planSetId: set.id };
  const messages: DemoMessage[] = ['Your new training week is ready.', 'Thanks, the last session felt good.',
    canonicalBody(sharedSet, 'Should I keep this weight for today’s squat?'),
    'Yes. Focus on keeping your upper back tight.', 'Let me know how the warm-up feels.'].map((body, index) => ({
    id: messageIds[index], conversation_id: conversationId, seq: index + 1, sender_id: index === 1 || index === 2 ? user.id : coach.id,
    kind: 'text', body, client_id: `demo-seed-${index}`, created_at: `${today}T${String(7 + index).padStart(2, '0')}:00:00Z`,
    ...(index === 2 ? { set_ref: toSetRefWire(sharedSet) } : {}),
  }));
  const last = messages[4];
  const conversation: Conversation = { id: conversationId, other_party: { id: coach.id, display_name: coach.name! },
    last_message: { id: last.id, seq: last.seq, kind: last.kind, preview: last.body, preview_kind: 'text', created_at: last.created_at, sender_id: last.sender_id },
    last_message_at: last.created_at, unread_count: 1, my_last_read: { message_id: messages[3].id, seq: 4 }, other_last_read: { message_id: messages[3].id, seq: 4 } };
  if (daySkip) plan.day_skip_enabled = true;
  if (weekDates || daySkip) plan.date_window = { from: start, to: null };
  // The saved names are the coach's verbatim sample copy, independent of the picker catalog.
  const ids = new Map<string, string>();
  plan.warmup_contents = Object.fromEntries(Object.entries(warmups).map(([key, template]) => [key, {
    name: template.name,
    items: template.items.map(([name, volume, note]) => {
      if (!volume) return { kind: 'heading' as const, text: name };
      const exercise_id = ids.get(name) ?? id();
      ids.set(name, exercise_id);
      return { kind: 'exercise' as const, name, exercise_id, volume, note: note ?? null };
    }),
  }]));
  const index = finishLater === 'silent' ? 2 : plan.days.indexOf(current);
  for (const [i, day] of plan.days.entries()) {
    if (failureReps || daySkip || i < index - 1 || i > index + 1) continue;
    const squat = day.exercises.some(row => row.is_main_lift && row.exercise_id === exercises[0].id);
    day.warmup = { keys: ['general', squat ? 'squat' : 'bench'], done_at: i < index ? day.completed_at ?? timestamp : null };
  }
  // Expo folds this branch before Metro collects the history fixtures.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const history: typeof import('./coached-history') | undefined = process.env.EXPO_PUBLIC_DEMO_MODE === '1' ? require('./coached-history') : undefined;
  const coachedHistory = coachedHistoryDemo && !failureReps && !daySkip && !finishLater && !notice && !rpeRange && !weekDates
    ? history?.seedCoachedHistory(plan, logs, exercises, id, d => offsetDate(today, d - 27)) : undefined;
  if (coachedHistory === 'unbound') { binding.status = 'cancelled'; binding.ended_at = timestamp; }
  return { failureReps, coachedHistory, weekDates, user, coach, profile, grant, exercises, plan, upcoming, logs, binding, feedback, conversation, messages, bodyWeights, notice, finishLater };
}

// The prototype's W4 and W5. Keep actual training dates relative to the local 04:00 boundary.
function seedFinishLater(scene: 'now' | 'later' | 'silent' | 'zero', today: string, plan: PlanDetail,
  logs: SetLog[], catalog: Exercise[], id: () => string) {
  const names = { 0: 'demo.finish.squat', 1: 'demo.finish.bench', 4: 'demo.finish.pause',
    5: 'demo.finish.deadlift', 6: 'demo.finish.row', 7: 'demo.finish.facePull' } as const;
  const nameLocale = getLocale() === 'zh-Hant' ? 'zh-Hant' : 'zh';
  for (const key of Object.keys(names)) {
    const index = Number(key) as keyof typeof names;
    catalog[index].name = t(names[index], [], nameLocale);
    catalog[index].name_en = t(names[index], [], 'en');
  }
  const todayOffset = scene === 'later' ? 5 : scene === 'silent' ? 3 : 2;
  for (const week of [4, 5]) {
    for (const [slot, weekday] of [1, 3, 4, 6].entries()) {
      const dayId = id();
      const date = offsetDate(today, (week - 4) * 7 + weekday - 1 - todayOffset);
      const at = new Date(date + 'T12:00:00').toISOString();
      const half = week === 4 && slot === 1 && scene !== 'zero';
      const done = week === 4 && (slot === 0 || (scene === 'later' && slot <= 2));
      const bench = slot % 2 === 1;
      const exercises = (bench ? [1, 4, 6, 7] : [0, 4, 5, 7]).map((index, order): PlanExercise => {
        const exerciseId = id();
        const lift = catalog[index];
        const count = order === 0 || index === 6 ? 4 : 3;
        const sets = Array.from({ length: count }, (_, i): PlanSet => {
          const drop = index === 0 && i > 0;
          const weight = [bench ? '115' : drop ? '126' : '140', '82.5', bench ? '70' : '110', '12.5'][order];
          const reps = [drop ? 5 : 3, 5, 8, 15][order];
          const rpe = (order === 0 && !drop) || index === 6 || index === 7 ? '8' : '7';
          if (half ? order < 2 : done) logs.push({
            id: id(), student_id: plan.trainee_id, plan_day_id: dayId, plan_exercise_id: exerciseId,
            exercise_id: lift.id, set_index: i, weight_kg: weight, reps, rpe, completed: true, failed: false,
            assumed: false, adhoc: false, logged_date: date, logged_at: at,
          });
          return { id: id(), plan_exercise_id: exerciseId, set_number: i + 1, target_reps: reps, target_reps_max: null,
            load_mode: drop ? 'pct' : index === 1 ? 'rpe' : 'fixed_weight', target_weight: drop || index === 1 ? null : weight,
            ...(drop ? { pct_anchor: 'top_set', target_pct: '90' } : {}),
            target_rpe: rpe, intensity_mode: 'rpe', target_value: rpe, set_type: 'working',
            rest_seconds: 180, coach_note: null, created_at: plan.created_at };
        });
        return { id: exerciseId, plan_day_id: dayId, exercise_id: lift.id, is_main_lift: order === 0, sort_order: order,
          notes: order ? null : t(bench ? 'demo.finish.benchNote' : 'demo.finish.squatNote'), sets };
      });
      plan.days.push({ id: dayId, plan_id: plan.id, day_of_week: weekday, week_number: week, sort_order: slot,
        shifted_to_date: null, completed_at: done ? at : null, completion_source: done ? 'manual' : null, exercises });
    }
  }
}

function seedFailureReps(today: string, plan: PlanDetail, logs: SetLog[], exercises: Exercise[], id: () => string) {
  const locale = getLocale() === 'zh-Hant' ? 'zh-Hant' : 'zh';
  const lift = (index: number, key: 'demo.finish.pause' | 'shell.pullUp' | 'demo.failure.legExtension') =>
    ({ ...exercises[index], id: id(), name: t(key, [], locale), name_en: t(key, [], 'en') });
  const bench = lift(4, 'demo.finish.pause');
  const pull = lift(8, 'shell.pullUp');
  const leg = lift(9, 'demo.failure.legExtension');
  exercises.push(bench, pull, leg);
  for (const past of [true, false]) {
    const date = past ? offsetDate(today, -1) : today;
    const timestamp = date + 'T12:00:00Z';
    const day: PlanDay = { id: id(), plan_id: plan.id, week_number: past ? 3 : 4, day_of_week: past ? 7 : 1,
      sort_order: 0, shifted_to_date: null, completed_at: past ? timestamp : null, completion_source: past ? 'auto' : null, exercises: [] };
    for (const [order, lift] of (past ? [leg] : [bench, pull, leg]).entries()) {
      const exercise: PlanExercise = { id: id(), plan_day_id: day.id, exercise_id: lift.id, is_main_lift: lift === bench,
        sort_order: order, notes: null, sets: [] };
      const weight = lift === bench ? '82.5' : lift === leg ? '45' : null;
      for (let index = 0; index < (past ? 2 : 3); index++) {
        exercise.sets.push({ id: id(), plan_exercise_id: exercise.id, set_number: index + 1,
          target_reps: lift === bench ? 5 : 1, target_reps_max: null, set_type: lift === bench ? 'working' : 'failed',
          load_mode: weight ? 'fixed_weight' : 'bodyweight', target_weight: weight, target_rpe: lift === bench ? '7' : null,
          intensity_mode: null, target_value: null, rest_seconds: 120, coach_note: null, created_at: plan.created_at });
        if (past || (lift === bench && !isUpdateNotesDemo())) logs.push({ id: id(), student_id: plan.trainee_id, plan_exercise_id: exercise.id,
          plan_day_id: day.id, exercise_id: lift.id, set_index: index, weight_kg: weight, reps: past ? 1 - index : 5,
          rpe: past ? null : '7', completed: true, failed: false, assumed: false, adhoc: false, logged_date: date, logged_at: timestamp });
      }
      day.exercises.push(exercise);
    }
    plan.days.push(day);
  }
}
