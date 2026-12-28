import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { MEET_EVENTS } from '@/domain/meet/event';
import { MEET_FEDERATIONS } from '@/domain/meet/weight-class';
import { ApiError } from '../client';
import { authenticatedRequest } from '../session';
import { onboardingKeys } from './onboarding';
import { DateTextSchema, DecimalStringSchema, UuidSchema } from './shared';

export const lifts = ['squat', 'bench', 'deadlift'] as const;
export type Lift = typeof lifts[number];
const decimal = DecimalStringSchema.nullable();
const attemptSchema = z.object({
  lift: z.enum(lifts), attempt_no: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  weight_kg: decimal, lights: z.string().regex(/^[wr]{3}$/).nullable(), good: z.boolean().nullable(),
});
const summarySchema = z.object({
  event: z.enum(MEET_EVENTS).optional(), result_kg: decimal.optional(), result_gl: decimal.optional(),
  id: UuidSchema, name: z.string(), meet_date: DateTextSchema, federation: z.enum(MEET_FEDERATIONS),
  weight_class: z.string(), equipment: z.enum(['raw', 'equipped']), place: z.number().int().positive().nullable(),
  entry_mode: z.enum(['best', 'attempts']), squat_best_kg: decimal, bench_best_kg: decimal,
  deadlift_best_kg: decimal, total_kg: decimal, gl_points: decimal, is_total_pr: z.boolean(),
});
const detailSchema = summarySchema.extend({
  result_record: z.boolean().optional(), previous_result_delta_kg: decimal.optional(),
  bodyweight_kg: DecimalStringSchema, lights_recorded: z.boolean(), from_target: z.boolean(),
  attempts: z.array(attemptSchema), records: z.object({
    total: z.boolean(), squat: z.boolean(), bench: z.boolean(), deadlift: z.boolean(),
  }), previous_total_delta_kg: decimal,
});
const listSchema = z.object({
  events: z.array(z.enum(MEET_EVENTS)).optional(),
  items: z.array(summarySchema), target: z.object({
    event: z.enum(MEET_EVENTS).optional(),
    competition_date: DateTextSchema, target_weight_class: z.string().nullable(), recorded: z.boolean(),
  }).nullable(),
});
export type MeetSummary = z.infer<typeof summarySchema>;
export type MeetDetail = z.infer<typeof detailSchema>;
export type MeetList = z.infer<typeof listSchema>;
export type Attempt = z.infer<typeof attemptSchema>;
export type MeetInput = Pick<MeetDetail, 'name' | 'meet_date' | 'federation' | 'weight_class' | 'bodyweight_kg' |
  'equipment' | 'place' | 'entry_mode' | 'lights_recorded' | 'from_target' | 'event'> & {
  gender: 'male' | 'female' | null;
  best: Record<Lift, string | null> | null;
  attempts: (Omit<Attempt, 'good' | 'lights'> & ({ good: boolean } | { lights: string }))[];
};

const path = '/students/me/meet-results';
export const meetRepository = {
  async list() {
    try { return await authenticatedRequest(path, { schema: listSchema }); }
    catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  detail: (id: string) => authenticatedRequest(path + '/' + UuidSchema.parse(id), { schema: detailSchema }),
  save: (body: MeetInput, id?: string) => authenticatedRequest(id ? path + '/' + UuidSchema.parse(id) : path,
    { method: id ? 'PUT' : 'POST', body, schema: detailSchema }),
};
export const meetListKey = (student: string) => ['meet-results', student, 'list'] as const;
const detailKey = (student: string, id: string) => ['meet-results', student, 'detail', id] as const;
// A legacy server silently drops event on write. Only the list advertises support.
function normalizeList(list: MeetList | null): MeetList | null {
  if (!list || list.events) return list;
  return {
    items: list.items.map(item => ({ ...item, event: 'three_lift' })),
    target: list.target && { ...list.target, event: 'three_lift' },
  };
}
export function useMeetList(student: string) {
  return useQuery({ queryKey: meetListKey(student), enabled: !!student, queryFn: meetRepository.list, select: normalizeList });
}
export function useMeetDetail(student: string, id: string) {
  // Observe the list's capability without fetching the entire history for a receipt.
  const { data: legacy } = useQuery({ queryKey: meetListKey(student), queryFn: meetRepository.list,
    enabled: false, select: list => !!list && !list.events });
  return useQuery({ queryKey: detailKey(student, id), enabled: !!student && !!id, queryFn: () => meetRepository.detail(id),
    select: detail => legacy ? { ...detail, event: 'three_lift' as const } : detail });
}
export function useSaveMeet(student: string, id?: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: MeetInput) => meetRepository.save(body, id),
    onSuccess: result => {
      // Earlier backfills can change records and deltas on every later detail.
      void client.invalidateQueries({ queryKey: ['meet-results', student] });
      client.setQueryData(detailKey(student, result.id), result);
      void client.invalidateQueries({ queryKey: onboardingKeys.profile(student) });
    },
  });
}
