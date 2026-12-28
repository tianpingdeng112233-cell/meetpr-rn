import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { MEET_EVENTS } from '@/domain/meet/event';

import {
  BENCH_GRIPS, DEADLIFT_STYLES, GENDERS, GYM_TIERS,
  INJURY_AREAS, MUSCLE_GROUPS, SQUAT_STANCES, TRAINING_DAYS, UNIT_PREFERENCES,
} from '@/features/onboarding/catalog';

import { ApiError } from '../client';
import { authenticatedRequest } from '../session';
import {
  DateTextSchema,
  DecimalStringSchema,
  TimestampSchema,
  UuidSchema,
} from './shared';

const OnboardingUpsertFieldsSchema = z.object({
  unit_preference: z.enum(UNIT_PREFERENCES).optional(),
  gender: z.enum(GENDERS).optional(),
  /** Optional DATE-text column. */
  birth_date: DateTextSchema.optional(),
  /** Optional Decimal wire value; kept as a string. */
  height_cm: DecimalStringSchema.optional(),
  /** Optional Decimal wire value; kept as a string. */
  weight_kg: DecimalStringSchema.optional(),
  training_years: z.number().optional(),
  squat_stance: z.enum(SQUAT_STANCES).optional(),
  deadlift_style: z.enum(DEADLIFT_STYLES).optional(),
  bench_grip: z.enum(BENCH_GRIPS).nullish(),
  /** Optional Decimal wire value; kept as a string. */
  squat_1rm_kg: DecimalStringSchema.optional(),
  /** Optional Decimal wire value; kept as a string. */
  bench_1rm_kg: DecimalStringSchema.optional(),
  /** Optional Decimal wire value; kept as a string. */
  deadlift_1rm_kg: DecimalStringSchema.optional(),
  training_days: z.array(z.enum(TRAINING_DAYS)).nullish(),
  gym_tier: z.enum(GYM_TIERS).optional(),
  /** Read/write tolerant: iOS writes legacy tokens back verbatim and the backend accepts any string. */
  equipment_overrides: z.array(z.string()).nullish(),
  daily_life_intensity: z.number().int().optional(),
  life_stress: z.number().int().optional(),
  recovery_speed: z.number().int().optional(),
  sleep_hours: z.number().optional(),
  muscle_groups_to_strengthen: z.array(z.enum(MUSCLE_GROUPS)).nullish(),
  injury_notes: z.string().nullish(),
  injury_areas: z.array(z.enum(INJURY_AREAS)).nullish(),
  is_competing: z.boolean().optional(),
  competition_event: z.enum(MEET_EVENTS).optional(),
  /** Optional DATE-text column. */
  competition_date: DateTextSchema.nullish(),
  target_weight_class: z.string().nullish(),
  note_to_coach: z.string().nullish(),
  upload_attachment_ids: z.array(UuidSchema).optional(),
});

export const OnboardingUpsertRequestSchema = OnboardingUpsertFieldsSchema.strict();

export const OnboardingProfileSchema = z.object({
  user_id: UuidSchema,
  unit_preference: z.string().nullable(),
  gender: z.string().nullable(),
  birth_date: DateTextSchema.nullable(),
  height_cm: DecimalStringSchema.nullable(),
  weight_kg: DecimalStringSchema.nullable(),
  training_years: z.number().nullable(),
  squat_stance: z.string().nullable(),
  deadlift_style: z.string().nullable(),
  bench_grip: z.string().nullable(),
  squat_1rm_kg: DecimalStringSchema.nullable(),
  bench_1rm_kg: DecimalStringSchema.nullable(),
  deadlift_1rm_kg: DecimalStringSchema.nullable(),
  training_days: z.array(z.string()).nullable(),
  gym_tier: z.string().nullable(),
  equipment_overrides: z.array(z.string()).nullable(),
  daily_life_intensity: z.number().int().nullable(),
  life_stress: z.number().int().nullable(),
  recovery_speed: z.number().int().nullable(),
  sleep_hours: z.number().nullable(),
  muscle_groups_to_strengthen: z.array(z.string()).nullable(),
  injury_notes: z.string().nullable(),
  injury_areas: z.array(z.string()).nullable(),
  injury_consent: z.object({
    status: z.enum(['none', 'granted', 'pending']),
    granted_at: TimestampSchema.nullable(),
    notice_version: z.string().nullable(),
  }).nullish(),
  is_competing: z.boolean().nullable(),
  competition_event: z.enum(MEET_EVENTS).nullish(),
  competition_date: DateTextSchema.nullable(),
  target_weight_class: z.string().nullable(),
  note_to_coach: z.string().nullable(),
  completed_at: TimestampSchema.nullable(),
  created_at: TimestampSchema,
  updated_at: TimestampSchema,
  upload_attachment_ids: z.array(UuidSchema),
});

export type OnboardingUpsertRequest = z.infer<
  typeof OnboardingUpsertRequestSchema
>;
export type OnboardingUpsertInput = OnboardingUpsertRequest;
export type OnboardingProfile = z.infer<typeof OnboardingProfileSchema>;

async function get(studentId: string): Promise<OnboardingProfile | null> {
  const id = UuidSchema.parse(studentId);
  try {
    return await authenticatedRequest(`/students/${id}/onboarding`, {
      schema: OnboardingProfileSchema,
    });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.code === 'ONBOARDING_NOT_FOUND')) {
      return null;
    }
    throw error;
  }
}

async function upsert(
  input: OnboardingUpsertInput,
): Promise<OnboardingProfile> {
  const body = OnboardingUpsertRequestSchema.parse(input);
  return authenticatedRequest('/students/me/onboarding', {
    method: 'PUT',
    body,
    schema: OnboardingProfileSchema,
  });
}

async function complete(): Promise<OnboardingProfile> {
  return authenticatedRequest('/students/me/onboarding/complete', {
    method: 'POST',
    schema: OnboardingProfileSchema,
  });
}

export const INJURY_NOTICE_VERSION = 'v2.4';
const injuryConsentPath = '/students/me/injury-consent';

async function grantInjuryConsent(): Promise<void> {
  await authenticatedRequest(injuryConsentPath, {
    method: 'PUT', body: { notice_version: INJURY_NOTICE_VERSION, platform: 'android' },
  });
}

async function deleteInjuryConsent(reason: 'withdraw' | 'reject'): Promise<void> {
  await authenticatedRequest(`${injuryConsentPath}?reason=${reason}`, { method: 'DELETE' });
}

export const onboardingRepository = { complete, get, upsert, grantInjuryConsent, deleteInjuryConsent };

export const onboardingKeys = {
  all: ['onboarding'] as const,
  profile: (studentId: string) => ['onboarding', studentId] as const,
};

export type InjuryConsentChange = 'grant' | 'withdraw' | 'reject';

// Only the student's GET includes consent. PUT and complete return the ordinary profile.
export function profileAfterWrite(profile: OnboardingProfile,
  known: OnboardingProfile['injury_consent'] | InjuryConsentChange): OnboardingProfile {
  if (known === 'grant') return { ...profile, injury_consent: {
    status: 'granted', granted_at: null, notice_version: INJURY_NOTICE_VERSION,
  } };
  if (known === 'withdraw' || known === 'reject') return { ...profile, injury_areas: [], injury_notes: null,
    injury_consent: { status: 'none', granted_at: null, notice_version: null } };
  return known ? { ...profile, injury_consent: known } : profile;
}

export function cacheOnboardingWrite(client: QueryClient, studentId: string, saved?: OnboardingProfile,
  change?: InjuryConsentChange) {
  const queryKey = onboardingKeys.profile(studentId);
  // Cancel a pre-write GET before publishing the result. Never wait for the next GET.
  void client.cancelQueries({ queryKey });
  const cached = client.setQueryData<OnboardingProfile | null>(queryKey, previous => {
    const profile = saved ?? previous;
    if (!profile) return profile;
    return profileAfterWrite(profile, change ?? saved?.injury_consent ?? previous?.injury_consent);
  });
  void client.invalidateQueries({ queryKey });
  return cached;
}

export function useOnboardingProfile(studentId: string) {
  return useQuery({
    queryKey: onboardingKeys.profile(studentId),
    queryFn: () => onboardingRepository.get(studentId),
    enabled: Boolean(studentId),
  });
}

/** Backward-compatible name for call sites that predate the profile reader. */
export const useOnboarding = useOnboardingProfile;

export function useUpsertOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onboardingRepository.upsert,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: onboardingKeys.all }),
  });
}

export function useCompleteOnboarding() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: onboardingRepository.complete,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: onboardingKeys.all }),
  });
}
