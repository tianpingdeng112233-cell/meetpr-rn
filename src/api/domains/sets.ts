import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { gymDayToday } from '@/domain/plan/workout-date-policy';

import { ApiError } from '../client';
import { authenticatedRequest } from '../session';
import { DateTextSchema, DecimalStringSchema, encodeQuery, TimestampSchema, UuidSchema } from './shared';

function decimalRequestInRange(minimum: number, maximum: number) {
  return DecimalStringSchema.refine((value) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= minimum && number <= maximum;
  }, `Expected a Decimal string from ${minimum} to ${maximum}`);
}

const SetLogFieldsSchema = z.object({
  is_warmup: z.boolean().optional(),
  set_index: z.number().int().min(0),
  /** Decimal request value; sent as a precision-preserving string. */
  weight_kg: decimalRequestInRange(0, 9999.99).nullable(),
  reps: z.number().int().min(0).max(99),
  /** Decimal request value; sent as a precision-preserving string. */
  rpe: decimalRequestInRange(0, 10).nullish(),
  actual_rir: z.number().int().min(0).max(9).nullish(),
  completed: z.boolean(),
  failed: z.boolean().optional().default(false),
});

export const CoachedSetLogRequestSchema = SetLogFieldsSchema.extend({
  plan_exercise_id: UuidSchema,
  /** Optional DATE-text column; server gym-day fallback applies when absent. */
  logged_date: DateTextSchema.optional(),
}).strict();

export const AdhocSetLogRequestSchema = SetLogFieldsSchema.extend({
  plan_day_id: UuidSchema.optional(),
  exercise_id: UuidSchema,
  /** Required DATE-text column for ad-hoc logs. */
  logged_date: DateTextSchema,
}).strict();

export const SetLogUpsertRequestSchema = z.union([
  CoachedSetLogRequestSchema,
  AdhocSetLogRequestSchema,
]);

export const SetLogUpsertResponseSchema = z.object({
  id: UuidSchema,
  logged_at: TimestampSchema,
});

export const SetLogSchema = z.object({
  plan_session_id: UuidSchema.nullish(),
  plan_week_number: z.number().int().nullish(),
  plan_day_number: z.number().int().nullish(),
  // Missing on old servers. Explicit null means the server found no ready attachment.
  ready_video_id: UuidSchema.nullable().optional().catch(undefined),
  is_warmup: z.boolean().optional().default(false),
  id: UuidSchema,
  student_id: UuidSchema,
  plan_exercise_id: UuidSchema.nullable(),
  /** Student-added exercise owner; older backends omit this field. */
  plan_day_id: UuidSchema.nullable().optional().default(null),
  exercise_id: UuidSchema,
  set_index: z.number().int(),
  /** Decimal wire value; kept as a string. */
  weight_kg: DecimalStringSchema.nullable(),
  to_failure: z.boolean().optional(),
  reps: z.number().int(),
  /** Nullable Decimal wire value; kept as a string when present. */
  rpe: DecimalStringSchema.nullable(),
  actual_rir: z.number().int().min(0).max(9).nullish(),
  coach_rpe: DecimalStringSchema.nullish(),
  completed: z.boolean(),
  failed: z.boolean(),
  assumed: z.boolean(),
  filled_by: z.enum(['hold', 'silent']).nullish(),
  adhoc: z.boolean(),
  /** DATE-text column. */
  logged_date: DateTextSchema,
  logged_at: TimestampSchema,
});

export const SetLogsResponseSchema = z.object({ logs: z.array(SetLogSchema) });

export const SetLogRangeSchema = z
  .object({
    /** DATE-text lower bound. */
    from: DateTextSchema,
    /** Exclusive DATE-text upper bound: [from, to). */
    to: DateTextSchema,
    scope: z.enum(['plan', 'all']).optional(),
  })
  .strict();

export type SetLogUpsertRequest = z.input<typeof SetLogUpsertRequestSchema>;
export type SetLogUpsertResponse = z.infer<typeof SetLogUpsertResponseSchema>;
export type SetLog = Omit<z.infer<typeof SetLogSchema>, 'plan_day_id' | 'is_warmup'> & { plan_day_id?: string | null; is_warmup?: boolean;
  /** Client-only. Backfill noon maintains chronology but is not evidence of time spent training. */
  syntheticLoggedAt?: boolean;
};
export type SetLogsResponse = { logs: SetLog[] };
export type SetLogRange = z.input<typeof SetLogRangeSchema>;

async function upsert(input: SetLogUpsertRequest): Promise<SetLogUpsertResponse> {
  const body = SetLogUpsertRequestSchema.parse(input);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      authenticatedRequest('/sets/log', {
        method: 'POST', body, schema: SetLogUpsertResponseSchema, signal: controller.signal,
      }),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new ApiError('network', 'Set save timed out', { status: 408 }));
          controller.abort();
        }, 30_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function range(
  studentId: string,
  input: SetLogRange,
): Promise<SetLogsResponse> {
  const id = UuidSchema.parse(studentId);
  const params = SetLogRangeSchema.parse(input);
  const response = await authenticatedRequest(
    `/students/${id}/sets${encodeQuery(params)}`,
    { schema: SetLogsResponseSchema },
  );
  return { logs: response.logs.map(log => {
    const time = resolvedLoggedAt(log.logged_at, log.logged_date);
    return time === log.logged_at ? log : { ...log, logged_at: time, syntheticLoggedAt: true };
  }) };

}

async function remove(setLogId: string): Promise<void> {
  const id = UuidSchema.parse(setLogId);
  try { await authenticatedRequest(`/sets/${id}`, { method: 'DELETE' }); }
  catch (error) {
    if (!(error instanceof ApiError && error.status === 404 && String(error.code) === 'SET_NOT_FOUND')) throw error;
  }
}

export const setsRepository = { range, upsert, remove };

export const setKeys = {
  all: ['set-logs'] as const,
  range: (studentId: string, input: SetLogRange) =>
    [
      'set-logs',
      studentId,
      input.from,
      input.to,
      input.scope ?? 'plan',
    ] as const,
};

export function useSetLogs(
  studentId: string,
  input: SetLogRange,
  enabled = true,
) {
  return useQuery({
    queryKey: setKeys.range(studentId, input),
    queryFn: () => setsRepository.range(studentId, input),
    enabled: enabled && Boolean(studentId),
  });
}

export function useUpsertSetLog() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setsRepository.upsert,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: setKeys.all }),
  });
}

/** Keep live instants exact; a DATE differing from its write gym-day is a backfill. */
export function resolvedLoggedAt(serverTimestamp: string, loggedDate: string): string {
  if (gymDayToday(new Date(serverTimestamp)) === loggedDate) return serverTimestamp;
  const [year, month, day] = loggedDate.split('-').map(Number);
  return new Date(year, month - 1, day, 12).toISOString();
}

export const WeightSuggestionsSchema = z.object({ suggestions: z.array(z.object({
  plan_set_id: UuidSchema, weight_kg: DecimalStringSchema,
  source_set_log_id: UuidSchema, source_logged_date: DateTextSchema,
})) });
export function useWeightSuggestions(studentId: string, planDayId: string, enabled = true) {
  return useQuery({ queryKey: ['weight-suggestions', studentId, planDayId], enabled: enabled && Boolean(studentId && planDayId),
    queryFn: () => authenticatedRequest(`/students/${UuidSchema.parse(studentId)}/plan-days/${UuidSchema.parse(planDayId)}/weight-suggestions`, { schema: WeightSuggestionsSchema }) });
}
