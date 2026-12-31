import type { Exercise } from '@/api/domains/exercises';
import type { PlanDetail, PlanExercise } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import { EMPTY_VIDEO_UPLOAD } from '@/features/training/video-upload/model';
import { memoryStorage } from './memory-storage';
import { BUILD_TRACK } from '@/config/build-track';
import { isPhoneBindDemo, isUpdateNotesDemo } from './mode';
import sample from './coached-sample.json';
import catalog from './coached-exercises.json';

const scenes = ['normal', 'active', 'moved', 'double', 'later', 'new', 'noplan', 'unbound'];
type Block = [count: number, weight: number | null, reps: number, rpe?: number];
type Lift = [name: string, blocks: Block[], note?: string];
const round = (kg: number) => Math.round(kg / 2.5) * 2.5;
const cycle = (k: number): Lift[][] => [
  [[sample.squat, [[1, 150 + k * 2.5, 3, 8], [3, 130 + k * 2.5, 5, 7.5]], sample.squatNote],
    [sample.legPress, [[3, 170 + k * 5, 10, 8]]], [sample.curl, [[3, 40, 12, 8]]]],
  [[sample.bench, [[5, round(90 + k * 1.25), 5, 8]], sample.benchNote],
    [sample.close, [[3, round(75 + k * 1.25), 8, 7]]], [sample.pushdown, [[3, 25, 12]]]],
  [[sample.deadlift, [[1, 180 + k * 2.5, 2, 8], [3, 155 + k * 2.5, 4, 7.5]], sample.deadliftNote],
    [sample.row, [[3, 70, 8, 8]]], [sample.extension, [[3, null, 12]]]],
  [[sample.pause, [[4, round(80 + k * 1.25), 4, 7.5]]], [sample.incline, [[3, 28, 10, 8]]], [sample.lat, [[3, null, 10, 8]]]],
];
const older = (k: number): Lift[][] => [
  [[sample.squat, [[4, round(122.5 + k), 5]]], [sample.legPress, [[3, 160, 10]]]],
  [[sample.bench, [[4, round(85 + k * .8), 5]]], [sample.row, [[3, 65, 8]]]],
  [[sample.deadlift, [[3, round(150 + k), 5]]], [sample.curl, [[3, 37.5, 12]]]],
];

// Day 27 in the approved prototype follows the local gym day.
export function seedCoachedHistory(plan: PlanDetail, logs: SetLog[], exercises: Exercise[], id: () => string, date: (d: number) => string) {
  const scene = isUpdateNotesDemo() || (BUILD_TRACK === 'china' && isPhoneBindDemo()) ? 'normal' : process.env.EXPO_PUBLIC_DEMO_COACHED_HISTORY;
  if (!scene || !scenes.includes(scene)) return;
  exercises.length = logs.length = plan.days.length = 0;
  for (const { name, name_en, category, equipment, pattern, competition } of catalog) {
    const family = category === 'squat' || category === 'bench' || category === 'deadlift' ? category : null;
    exercises.push({ id: id(), name, name_en, equipment, main_lift_family: family, is_competition_lift: competition,
      exercise_type: competition ? 'main_lift' : family ? 'main_lift_variation' : 'accessory',
      competition_stance: competition && family === 'deadlift' ? name === sample.sumo ? 'sumo' : 'conventional' : null,
      muscle_groups: family ? [] : [category], movement_pattern: [pattern], created_by_coach_id: null, created_at: plan.created_at });
  }
  if (scene === 'noplan') return scene;
  const start = scene === 'new' ? 28 : 0;
  plan.plan_weeks = start ? 4 : 6;
  plan.start_date = date(start);
  plan.end_date = date(start + plan.plan_weeks * 7 - 1);
  plan.anchor_weekday = null;
  const library = new Map(exercises.map(item => [item.name, item.id]));
  function week(first: number, number: number, schedule: Lift[][], current: boolean) {
    schedule.forEach((lifts, slot) => {
      const d = first + slot * 2;
      const double = scene === 'double' && (d === 25 || d === 27);
      const moved = scene === 'moved';
      const done = double || (d < 27 && !(moved && d === 25));
      const active = d === 27 && scene === 'active';
      const actual = date(double ? 26 : d === 9 || d === 14 || (moved && [23, 27, 28].includes(d)) ? d + 1 : d);
      const dayId = id();
      const rows: PlanExercise[] = [];
      const recorded: SetLog[] = [];
      const imported = !current && schedule.length === 3 && number <= 3;
      if (d === 9) lifts.push([sample.lateral, [[3, 10, 15, 8]]]);
      lifts.forEach(([name, blocks, note], order) => {
        const added = d === 9 && order === 3;
        const row: PlanExercise = { id: id(), exercise_id: library.get(name)!, plan_day_id: dayId,
          is_main_lift: !order, sort_order: order, notes: note ?? null, sets: [] };
        if (!added) rows.push(row);
        for (const [count, kg, reps, effort] of blocks) for (let i = 0; i < count; i++) {
          const index = row.sets.length;
          const setId = id();
          const weight = kg == null ? null : String(kg);
          const rpe = effort ? String(effort) : null;
          row.sets.push({ id: setId, plan_exercise_id: row.id, set_number: index + 1, target_reps: reps, target_reps_max: null,
            load_mode: weight ? 'fixed_weight' : rpe ? 'rpe' : 'bodyweight', target_weight: weight, target_rpe: rpe,
            intensity_mode: rpe ? 'rpe' : 'weight', target_value: rpe ?? weight ?? '0', set_type: 'working', rest_seconds: 180,
            coach_note: null, created_at: plan.created_at });
          if (!(done || (active && !order && index < 3)) || (scene === 'later' && d === 25 && order)) continue;
          const missed = d === 18 && !order && index === 3;
          const video = !order && schedule.length === 4 && ((slot === 0 || active) && !index ||
            (slot < 3 || double) && index === blocks.reduce((sum, block) => sum + block[0], 0) - 1);
          const log: SetLog = { id: id(), student_id: plan.trainee_id, plan_day_id: dayId, plan_exercise_id: added ? null : row.id,
            plan_week_number: number, plan_day_number: slot + 1, exercise_id: row.exercise_id, set_index: index,
            weight_kg: weight, reps: missed ? 3 : reps, rpe, completed: true, failed: false, assumed: imported, adhoc: added,
            logged_date: actual, logged_at: '', ready_video_id: video ? id() : null };
          recorded.push(log);
          if (scene !== 'unbound' && d === 25 && !order && index === 2) {
            const failure = { ...EMPTY_VIDEO_UPLOAD, status: 'failed', setLogId: log.id, createdAt: Date.now() };
            void memoryStorage.setItem('training.videoUploads.v1', JSON.stringify({ version: 2, records: { [plan.trainee_id + ':' + setId]: failure } }));
          }
        }
      });
      const minutes = 48 + (d * 7 + 400) % 23;
      const at = new Date(actual + (double && slot === 3 ? 'T17:00:00' : 'T12:00:00')).getTime();
      recorded.forEach((log, i) => { log.logged_at = new Date(at + minutes * 60000 * i / (recorded.length - 1)).toISOString(); });
      logs.push(...recorded);
      if (current && scene !== 'unbound') plan.days.push({ id: dayId, plan_id: plan.id, week_number: number, sort_order: slot,
        day_of_week: slot * 2 + 1, exercises: rows, completed_at: done ? recorded.at(-1)!.logged_at : null,
        actual_completion_date: done ? actual : null, completion_source: done ? 'manual' : null,
        shifted_to_date: !done && actual !== date(d) ? actual : null });
    });
  }
  if (!start) {
    for (let w = 0; w < 12; w++) week(-119 + 7 * w, w + 1, older(w), false);
    for (let w = 0; w < 4; w++) week(-28 + 7 * w, w + 1, cycle(w - 3), false);
  }
  for (let w = 0; w < plan.plan_weeks; w++) week(start + 7 * w, w + 1, cycle(w + (start ? 0 : 1)), true);
  return scene;
}
