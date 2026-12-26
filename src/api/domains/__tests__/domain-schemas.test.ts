import { describe, expect, test } from '@jest/globals';

import { ChangePasswordRequestSchema } from '../account';
import {
  BindRequestSchema,
  MineBindRequestResponseSchema,
} from '../bind';
import { ExerciseSchema } from '../exercises';
import { FeedbackResponseSchema } from '../feedback';
import { UuidSchema } from '../shared';
import {
  OnboardingProfileSchema,
  OnboardingUpsertRequestSchema,
} from '../onboarding';
import {
  PlanDetailSchema,
  PlanSetSchema,
  PlansResponseSchema,
} from '../plans';
import {
  MuscleFatigueSchema,
  ReadinessCheckinSchema,
  ReadinessResponseSchema,
} from '../readiness';
import {
  SetLogsResponseSchema,
  SetLogUpsertRequestSchema,
  SetLogUpsertResponseSchema,
} from '../sets';
import {
  AttachmentSchema,
  UploadCompleteRequestSchema,
  UploadInitiateResponseSchema,
  UploadUrlResponseSchema,
} from '../uploads';
import { StudentVideosResponseSchema } from '../videos';

const STUDENT_ID = '10000000-0000-4000-8000-000000000000';
const COACH_ID = '20000000-0000-4000-8000-000000000000';
const PLAN_ID = '30000000-0000-4000-8000-000000000000';
const DAY_ID = '40000000-0000-4000-8000-000000000000';
const PLAN_EXERCISE_ID = '50000000-0000-4000-8000-000000000000';
const EXERCISE_ID = '60000000-0000-4000-8000-000000000000';
const SET_ID = '70000000-0000-4000-8000-000000000000';
const ATTACHMENT_ID = '80000000-0000-4000-8000-000000000000';
const NOW = '2026-07-19T12:00:00.123Z';

const planSummary = {
  id: PLAN_ID,
  coach_id: COACH_ID,
  trainee_id: STUDENT_ID,
  name: '力量周期',
  start_date: '2026-07-14',
  end_date: '2026-08-10',
  plan_weeks: 4,
  source: 'coach' as const,
  source_template_id: null,
  status: 'published' as const,
  kind: 'regular' as const,
  created_at: NOW,
  updated_at: NOW,
  total_shift_days: 0,
  latest_shift_created_at: null,
};

describe('plans snake_case schemas', () => {
  test('139 decodes warmup keys and snapshots, ignoring unknown kinds and legacy or broken fields', () => {
    const exercise = { kind: 'exercise', exercise_id: EXERCISE_ID, name: '死虫', name_en: 'Dead bug', volume: '4次', note: null };
    const heading = { kind: 'heading', text: '呼吸' };
    const day = { id: DAY_ID, plan_id: PLAN_ID, day_of_week: 1, week_number: 1, sort_order: 0, shifted_to_date: null, exercises: [] };
    const warmup = { keys: ['missing', 'a'], done_at: NOW };
    const detail = PlanDetailSchema.parse({ ...planSummary, warmup_contents: {
      a: { name: '通用', items: [heading, { kind: 'new' }, {}, null, exercise] }, bad: {},
    }, days: [{ ...day, warmup }, day, { ...day, warmup: null }, { ...day, warmup: { keys: 1 } }] });
    expect(detail.days.map(item => item.warmup ?? null)).toEqual([warmup, null, null, null]);
    expect(detail.warmup_contents?.a).toEqual({ name: '通用', items: [heading, exercise] });
    for (const warmup_contents of [null, undefined, []]) {
      expect(PlanDetailSchema.parse({ ...planSummary, days: [day], warmup_contents }).days[0].warmup).toBeFalsy();
    }
  });

  test('138 keeps tempo fields independent and accepts old or malformed exercises in one plan', () => {
    const tempo = [{ seconds: 3, phase: '控制下降' }, { seconds: 1, phase: null }, { seconds: 0, phase: '站起' }];
    const fields = { tempo, tempo_label: '3-1-0', tempo_text: '控制下降3秒，站起' };
    const empty = { tempo: null, tempo_label: null, tempo_text: null };
    const exercises = [fields, {}, empty, { ...fields, tempo: [...tempo, { seconds: 1.5, phase: null }] },
      { ...fields, tempo: 'unknown' }, { tempo, tempo_label: 3, tempo_text: {} }].map((data, index) => ({
      id: PLAN_EXERCISE_ID, plan_day_id: DAY_ID, exercise_id: EXERCISE_ID,
      is_main_lift: true, sort_order: index, notes: 'keep', sets: [], ...data,
    }));
    const detail = PlanDetailSchema.parse({ ...planSummary, days: [{
      id: DAY_ID, plan_id: PLAN_ID, day_of_week: 1, week_number: 1, sort_order: 0, shifted_to_date: null, exercises,
    }] });
    expect(detail.days[0].exercises).toMatchObject([
      fields, empty, empty, { ...fields, tempo: null, notes: 'keep' }, { ...fields, tempo: null }, { ...empty, tempo },
    ]);
  });

  test('parses list, detail, and the documented empty state', () => {
    expect(PlansResponseSchema.parse({ plans: [] })).toEqual({ plans: [] });
    expect(PlansResponseSchema.parse({ plans: [planSummary] }).plans[0].coach_id).toBe(
      COACH_ID,
    );

    const detail = PlanDetailSchema.parse({
      ...planSummary,
      days: [
        {
          id: DAY_ID,
          plan_id: PLAN_ID,
          day_of_week: 1,
          week_number: 1,
          sort_order: 0,
          shifted_to_date: null,
          exercises: [
            {
              id: PLAN_EXERCISE_ID,
              plan_day_id: DAY_ID,
              exercise_id: EXERCISE_ID,
              is_main_lift: true,
              sort_order: 0,
              notes: null,
              sets: [
                {
                  id: SET_ID,
                  plan_exercise_id: PLAN_EXERCISE_ID,
                  set_number: 1,
                  target_reps: 5,
                  target_reps_max: null,
                  intensity_mode: 'weight',
                  target_value: '120.00',
                  set_type: 'working',
                  rest_seconds: null,
                  coach_note: null,
                  created_at: NOW,
                },
              ],
            },
          ],
        },
      ],
    });
    expect(detail.days[0].exercises[0].sets[0].target_value).toBe('120.00');
    expect(detail.days[0].exercises[0]).toMatchObject({ notes: null });
    expect(detail.days[0].exercises[0].sets[0]).toMatchObject({
      target_reps_max: null,
      rest_seconds: null,
      coach_note: null,
    });


  });
});

describe('sets snake_case schemas', () => {
  test('keeps Decimal strings and accepts nullable plan_exercise_id', () => {
    expect(SetLogsResponseSchema.parse({ logs: [] })).toEqual({ logs: [] });
    const response = SetLogsResponseSchema.parse({
      logs: [
        {
          id: SET_ID,
          student_id: STUDENT_ID,
          plan_exercise_id: null,
          exercise_id: EXERCISE_ID,
          set_index: 0,
          weight_kg: '100.00',
          reps: 5,
          rpe: '8.5',
          completed: true,
          failed: false,
          assumed: false,
          adhoc: true,
          logged_date: '2026-07-19',
          logged_at: NOW,
        },
      ],
    });
    expect(response.logs[0]).toMatchObject({
      plan_exercise_id: null,
      weight_kg: '100.00',
      rpe: '8.5',
    });
    expect(
      SetLogUpsertResponseSchema.parse({ id: SET_ID, logged_at: NOW }),
    ).toEqual({ id: SET_ID, logged_at: NOW });
    expect(
      SetLogUpsertRequestSchema.parse({
        plan_exercise_id: PLAN_EXERCISE_ID,
        set_index: 0,
        weight_kg: '100.00',
        reps: 5,
        rpe: null,
        completed: true,
      }).rpe,
    ).toBeNull();
  });
});

describe('readiness snake_case schemas', () => {
  test('muscle fatigue accepts quad and rejects the old plural wire value', () => {
    expect(() => MuscleFatigueSchema.parse({ muscle_group: 'quads', severity: 1 })).toThrow();
    expect(MuscleFatigueSchema.parse({ muscle_group: 'quad', severity: 1 }))
      .toEqual({ muscle_group: 'quad', severity: 1 });
  });

  test('parses a checkin and the checkin:null empty state', () => {
    expect(ReadinessResponseSchema.parse({ checkin: null })).toEqual({
      checkin: null,
    });
    expect(
      ReadinessCheckinSchema.parse({
        id: SET_ID,
        student_id: STUDENT_ID,
        checkin_date: '2026-07-19',
        sleep_quality: 4,
        mood: 5,
        stress: 3,
        muscle_fatigue: [{ muscle_group: 'quad', severity: 2 }],
        submitted_at: NOW,
        updated_at: NOW,
      }).muscle_fatigue,
    ).toEqual([{ muscle_group: 'quad', severity: 2 }]);
  });
});

describe('feedback snake_case schemas', () => {
  test('parses unread feedback and the items:[] empty state', () => {
    expect(FeedbackResponseSchema.parse({ items: [] })).toEqual({ items: [] });
    const response = FeedbackResponseSchema.parse({
      items: [
        {
          id: SET_ID,
          coach_id: COACH_ID,
          student_id: STUDENT_ID,
          day_date: '2026-07-19',
          plan_exercise_id: null,
          text: '动作节奏很好',
          posted_at: NOW,
          read_at: null,
        },
      ],
    });
    expect(response.items[0].read_at).toBeNull();
    expect(response.items[0].plan_exercise_id).toBeNull();
  });
});

describe('uploads snake_case schemas', () => {
  test('parses initiate, ready attachment, and short-link responses', () => {
    expect(
      UploadInitiateResponseSchema.parse({
        attachment_id: ATTACHMENT_ID,
        upload_id: 'oss-upload-id',
        part_urls: [{ part_number: 1, url: 'https://oss.example/part/1' }],
      }).attachment_id,
    ).toBe(ATTACHMENT_ID);

    expect(
      AttachmentSchema.parse({
        id: ATTACHMENT_ID,
        owner_id: STUDENT_ID,
        kind: 'set_video',
        oss_key: 'student/video.mp4',
        content_type: 'video/mp4',
        size_bytes: 1024,
        filename: null,
        set_log_id: SET_ID,
        source_plan_id: PLAN_ID,
        source_coach_id: COACH_ID,
        is_unlinked_explicit: false,
        part_count: 1,
        actual_size_bytes: null,
        status: 'ready',
        created_at: NOW,
        updated_at: NOW,
      }),
    ).toMatchObject({
      filename: null,
      actual_size_bytes: null,
      status: 'ready',
    });
    expect(
      UploadUrlResponseSchema.parse({
        url: 'https://oss.example/video.mp4',
        expires_in: 900,
      }).expires_in,
    ).toBe(900);
  });

  test('validates complete multipart parts locally', () => {
    expect(
      UploadCompleteRequestSchema.parse({
        parts: [
          { part_number: 1, etag: 'etag-1' },
          { part_number: 200, etag: 'etag-200' },
        ],
      }).parts,
    ).toHaveLength(2);

    const invalidFixtures = [
      { parts: [] },
      { parts: [{ part_number: 1, etag: '' }] },
      { parts: [{ part_number: 0, etag: 'etag-0' }] },
      { parts: [{ part_number: 201, etag: 'etag-201' }] },
      {
        parts: [
          { part_number: 1, etag: 'etag-a' },
          { part_number: 1, etag: 'etag-b' },
        ],
      },
    ];

    invalidFixtures.forEach((fixture) => {
      expect(UploadCompleteRequestSchema.safeParse(fixture).success).toBe(false);
    });
  });
});

describe('videos snake_case schemas', () => {
  test('parses video metadata and the videos:[] empty state', () => {
    expect(StudentVideosResponseSchema.parse({ videos: [] })).toEqual({
      videos: [],
    });
    const response = StudentVideosResponseSchema.parse({
      videos: [
        {
          id: ATTACHMENT_ID,
          set_log_id: null,
          plan_exercise_id: null,
          exercise_name: null,
          set_index: null,
          weight_kg: null,
          reps: null,
          content_type: 'video/mp4',
          size_bytes: 1024,
          filename: null,
          created_at: NOW,
          logged_at: null,
        },
      ],
    });
    expect(response.videos[0]).toMatchObject({
      set_log_id: null,
      plan_exercise_id: null,
      exercise_name: null,
      set_index: null,
      weight_kg: null,
      reps: null,
      filename: null,
      logged_at: null,
    });
  });
});

describe('bind snake_case schemas', () => {
  test('defaults ended_at to null for an older backend response', () => {
    const parsed = BindRequestSchema.parse({
      id: SET_ID, student_id: STUDENT_ID, coach_id: COACH_ID,
      coach_display_name: null, invite_code_id: null, status: 'cancelled',
      submitted_at: NOW, responded_at: NOW, expired_at: NOW,
      skip_evaluation: true, skip_reason: null,
    });
    expect(parsed.ended_at).toBeNull();
  });

  test('preserves ended_at when a coach unlinks the student', () => {
    const parsed = BindRequestSchema.parse({
      id: SET_ID, student_id: STUDENT_ID, coach_id: COACH_ID,
      coach_display_name: 'Alex', invite_code_id: null, status: 'cancelled',
      submitted_at: NOW, responded_at: NOW, expired_at: NOW,
      skip_evaluation: true, skip_reason: null, ended_at: NOW,
    });
    expect(parsed).toMatchObject({ ended_at: NOW });
  });

  test.each([undefined, null, {
    binding_plan_count: 1, has_settled_day: true,
    first_plan: { id: PLAN_ID, published_at: NOW, plan_weeks: 4, day_count: 12, has_settled_day: true },
  }])('preserves optional nullable first_run metadata: %j', first_run => {
    const parsed = BindRequestSchema.parse({
      id: SET_ID, student_id: STUDENT_ID, coach_id: COACH_ID,
      coach_display_name: null, invite_code_id: null, status: 'accepted',
      submitted_at: NOW, responded_at: NOW, expired_at: NOW,
      skip_evaluation: true, skip_reason: null, first_run,
    });
    expect(parsed.first_run).toEqual(first_run);
  });
  test('parses a request and the bind_request:null empty state', () => {
    expect(
      MineBindRequestResponseSchema.parse({ bind_request: null }),
    ).toEqual({ bind_request: null });
    expect(
      BindRequestSchema.parse({
        id: SET_ID,
        student_id: STUDENT_ID,
        coach_id: COACH_ID,
        coach_display_name: null,
        invite_code_id: null,
        status: 'pending',
        submitted_at: NOW,
        responded_at: null,
        expired_at: '2026-07-26T12:00:00Z',
        skip_evaluation: true,
        skip_reason: null,
      }),
    ).toMatchObject({
      coach_display_name: null,
      invite_code_id: null,
      responded_at: null,
      skip_reason: null,
    });
  });
});

describe('onboarding snake_case schemas', () => {
  test('parses every constant nullable response key when explicitly null', () => {
    const profile = OnboardingProfileSchema.parse({
      user_id: STUDENT_ID,
      unit_preference: null,
      gender: null,
      birth_date: null,
      height_cm: null,
      weight_kg: null,
      training_years: null,
      squat_stance: null,
      deadlift_style: null,
      bench_grip: null,
      squat_1rm_kg: null,
      bench_1rm_kg: null,
      deadlift_1rm_kg: null,
      training_days: null,
      gym_tier: null,
      equipment_overrides: null,
      daily_life_intensity: null,
      life_stress: null,
      recovery_speed: null,
      sleep_hours: null,
      muscle_groups_to_strengthen: null,
      injury_notes: null,
      injury_areas: null,
      is_competing: null,
      competition_date: null,
      target_weight_class: null,
      note_to_coach: null,
      completed_at: null,
      created_at: NOW,
      updated_at: NOW,
      upload_attachment_ids: [ATTACHMENT_ID],
    });
    expect(profile).toMatchObject({
      unit_preference: null,
      equipment_overrides: null,
      completed_at: null,
    });
  });

  test('accepts explicit null clears and upload attachment ids in PUT bodies', () => {
    expect(
      OnboardingUpsertRequestSchema.parse({
        bench_grip: null,
        training_days: null,
        equipment_overrides: null,
        muscle_groups_to_strengthen: null,
        injury_notes: null,
        injury_areas: null,
        competition_date: null,
        target_weight_class: null,
        note_to_coach: null,
        upload_attachment_ids: [ATTACHMENT_ID],
      }),
    ).toEqual({
      bench_grip: null,
      training_days: null,
      equipment_overrides: null,
      muscle_groups_to_strengthen: null,
      injury_notes: null,
      injury_areas: null,
      competition_date: null,
      target_weight_class: null,
      note_to_coach: null,
      upload_attachment_ids: [ATTACHMENT_ID],
    });
  });
});

describe('account snake_case schemas', () => {
  test('accepts only old_password/new_password request keys', () => {
    expect(
      ChangePasswordRequestSchema.parse({
        old_password: 'old-password',
        new_password: 'new-password',
      }),
    ).toEqual({
      old_password: 'old-password',
      new_password: 'new-password',
    });
    expect(
      ChangePasswordRequestSchema.safeParse({
        oldPassword: 'old-password',
        newPassword: 'new-password',
      }).success,
    ).toBe(false);
  });
});

test('exercise catalog accepts movement_pattern as an array (staging 2026-08) or a legacy string', () => {
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    name: '深蹲',
    name_en: 'Squat',
    exercise_type: 'main_lift',
    main_lift_family: 'squat',
    is_competition_lift: true,
    competition_stance: null,
    muscle_groups: ['quad'],
    equipment: ['barbell'],
    created_by_coach_id: null,
    created_at: '2026-06-11T11:20:52.534Z',
  };
  expect(ExerciseSchema.safeParse({ ...base, movement_pattern: ['squat'] }).success).toBe(true);
  expect(ExerciseSchema.safeParse({ ...base, movement_pattern: 'squat' }).success).toBe(true);
  expect(ExerciseSchema.safeParse({ ...base, movement_pattern: null }).success).toBe(true);
});

test('wire ids accept synthetic non-RFC GUIDs used by the exercise catalog', () => {
  expect(UuidSchema.safeParse('00000000-0000-0000-ca70-0000000000c1').success).toBe(true);
  expect(UuidSchema.safeParse('28efff49-6273-4aea-8c1b-f9a570f1f732').success).toBe(true);
  expect(UuidSchema.safeParse('not-a-guid').success).toBe(false);
});


test.each(['free_weight', 'bodyweight'])('056 decodes %s with nullable legacy intensity fields', load_mode => {
  const parsed = PlanSetSchema.parse({
    id: SET_ID, plan_exercise_id: PLAN_EXERCISE_ID, set_number: 1,
    target_reps: 15, target_reps_max: null, load_mode,
    intensity_mode: null, target_value: null, target_rpe: '8',
    set_type: 'working', rest_seconds: null, coach_note: null, created_at: NOW,
  });
  expect(parsed).toMatchObject({ load_mode, intensity_mode: null, target_value: null, target_rpe: '8' });
});

test('129 keeps decimal top-set drops alongside effort and accepts null or legacy omissions', () => {
  const set = {
    id: SET_ID,
    plan_exercise_id: PLAN_EXERCISE_ID,
    set_number: 2,
    target_reps: 5,
    target_reps_max: null,
    load_mode: 'free_weight',
    intensity_mode: null,
    target_value: null,
    target_rpe: '7',
    set_type: 'backoff',
    rest_seconds: null,
    coach_note: null,
    created_at: NOW,
  };
  expect(PlanSetSchema.parse(set).top_set_drop_kg ?? null).toBeNull();
  expect(PlanSetSchema.parse({ ...set, top_set_drop_kg: null }).top_set_drop_kg).toBeNull();
  expect(PlanSetSchema.parse({ ...set, top_set_drop_kg: '7.5' })).toMatchObject({
    top_set_drop_kg: '7.5',
    load_mode: 'free_weight',
    target_rpe: '7',
  });
});
