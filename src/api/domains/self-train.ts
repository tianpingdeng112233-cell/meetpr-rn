import { z } from 'zod';
import { authenticatedRequest } from '../session';
import { setsRepository } from './sets';
import { ExerciseSchema, exercisesRepository } from './exercises';
import { DateTextSchema, TimestampSchema, UuidSchema } from './shared';

const mode = z.enum(['self', 'coached']);
const day = z.object({
  id: UuidSchema,
  name: z.string(),
  position: z.number(),
  exercise_ids: z.array(UuidSchema),
});
const pr = z.object({
  id: UuidSchema,
  lift: z.enum(['squat', 'bench', 'deadlift']),
  entry_date: DateTextSchema,
  recorded_at: TimestampSchema,
  weight_kg: z.number(),
});
export const SelfStateSchema = z.object({
  training_mode: mode,
  needs_choice: z.boolean(),
  days: z.array(day),
  pr_entries: z.array(pr),
  exercises: z.array(ExerciseSchema),
});
const note = z.string().nullable();
const set = z.object({
  is_warmup: z.boolean(),
  weight_kg: z.number().nullable(),
  reps: z.number().int(),
  rpe: z.number().nullable(),
  failed: z.boolean(),
  completed_at: TimestampSchema,
});
const identity = { id: UuidSchema, revision: z.number().int(), sync_seq: z.number().int() };
export const WorkoutSchema = z.object({
  ...identity,
  workout_date: DateTextSchema,
  name: note,
  started_at: TimestampSchema,
  finished_at: TimestampSchema.nullable(),
  ended_at: TimestampSchema.nullable(),
  paused_seconds: z.number(),
  backfilled: z.boolean(),
  reflection: z.object({ goal: note, achieved: note, improve: note }).nullable(),
  exercises: z.array(z.object({ exercise_id: UuidSchema, note, sets: z.array(set) })),
});
export const ChangeSchema = z.union([WorkoutSchema, z.object({ ...identity, deleted: z.literal(true) })]);
export const PageSchema = z.object({ workouts: z.array(ChangeSchema), next: z.number(), has_more: z.boolean() });
export type WireWorkout = z.infer<typeof WorkoutSchema>;
export type Profile = z.infer<typeof SelfStateSchema>;
export type Mode = Profile['training_mode'];
export type Day = Profile['days'][number];
export type PrEntry = Profile['pr_entries'][number];
export type Change = z.infer<typeof ChangeSchema>;
const base = '/self-train';
export const selfApi = {
  catalog: exercisesRepository.list,
  logs: (owner: string) => setsRepository.range(owner, { from: '1970-01-01', to: '9999-12-31', scope: 'all' }),
  state: () => authenticatedRequest(base + '/state', { schema: SelfStateSchema }),
  mode: (training_mode: Mode) =>
    authenticatedRequest(base + '/mode', { method: 'PUT', body: { training_mode }, schema: SelfStateSchema }),
  workouts: (after: number) =>
    authenticatedRequest(base + '/workouts?after=' + after + '&limit=200', { schema: PageSchema }),
  put: (id: string, body: Omit<WireWorkout, 'id' | 'sync_seq'>) =>
    authenticatedRequest(base + '/workouts/' + id, { method: 'PUT', body, schema: WorkoutSchema }),
  remove: (id: string, revision: number) =>
    authenticatedRequest(base + '/workouts/' + id + '?revision=' + revision, { method: 'DELETE' }),
  day: ({ id, ...body }: Day) => authenticatedRequest(base + '/days/' + id, { method: 'PUT', body, schema: day }),
  removeDay: (id: string) => authenticatedRequest(base + '/days/' + id, { method: 'DELETE' }),
  pr: ({ id, ...body }: PrEntry) =>
    authenticatedRequest(base + '/pr-entries/' + id, { method: 'PUT', body, schema: pr }),
};
