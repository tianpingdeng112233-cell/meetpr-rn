import { BUILD_TRACK } from '@/config/build-track';
import { latestUpdate } from '@/features/update-notes/catalog';
import { memoryStorage } from './memory-storage';
import { isDaySkipDemo, isPhoneBindDemo, isUpdateNotesDemo } from './mode';
import { createUUID } from '@/analytics/uuid';
import { seedDemoVideos, demoVideoUrl, demoVideos, resetDemoUploads, uploadRoute } from './uploads';
import { BodyWeightRecordSchema } from '@/api/domains/body-weights';
import { z } from 'zod';
import { ReadinessSubmitRequestSchema, type ReadinessCheckin } from '@/api/domains/readiness';
import { toSetRefWire, ChatSetRefFromWireSchema } from '@/api/domains/chat';
import type { ApiRequestOptions } from '@/api/client';
import type { CompletionBody, PlanDay } from '@/api/domains/plans';
import { decodePrescription } from '@/domain/plan/prescription';
import { recommendedDate, scheduledDate } from '@/domain/plan/sequence';
import { gymDayToday } from '@/domain/plan/workout-date-policy';
import { buildDemoSeed, demoId, type DemoMessage } from './seed';
import { SetLogUpsertRequestSchema, type SetLog } from '@/api/domains/sets';
import { OnboardingUpsertRequestSchema } from '@/api/domains/onboarding';

export { uploadDemoParts } from './uploads';

const intros = new Set<string>();
let checkins: ReadinessCheckin[] = [];
let serial = 100000;
function seed(today: string) {
  const data = buildDemoSeed(today, { coachedHistoryDemo: true });
  const { notice, user, plan, binding } = data;
  if (BUILD_TRACK === 'china' && isPhoneBindDemo()) user.name = null;
  if (!isUpdateNotesDemo()) intros.add('student_update_' + latestUpdate);
  else if (data.failureReps) intros.add('student_update_1');
  if (data.coachedHistory) {
    seedDemoVideos(data.logs);
  }
  if (data.finishLater || data.coachedHistory || data.failureReps || isDaySkipDemo()) {
    void memoryStorage.setItem('meetpr.rest-ring.intro.v1.' + user.id, '{"settingsSeen":true}');
    void memoryStorage.setItem('meetpr.finish-reminder.v2.' + user.id, 'true');
    const received = { [plan.id]: data.coachedHistory || data.failureReps || isDaySkipDemo() ? [plan.plan_weeks, 7, 3] : [5, 6, 3] };
    void memoryStorage.setItem('training.plan-notice.v1.' + user.id + '.' + binding.id,
      JSON.stringify({ received, known: received, trainedBefore: false }));
  } else if (notice) {
    void memoryStorage.setItem('meetpr.rest-ring.intro.v1.' + user.id, '{"settingsSeen":true}');
    if (notice !== 'first') {
      const last = notice === 'half' ? [5, 3, 1] : [4, 6, 3];
      const received = { [plan.id]: last };
      void memoryStorage.setItem('training.plan-notice.v1.' + user.id + '.' + binding.id,
        JSON.stringify({ received, known: received, trainedBefore: false }));
    }
  }
  return data;
}
let state = seed(gymDayToday());
export function resetDemoBackend(today = gymDayToday()): void {
  serial = 100000;
  intros.clear();
  checkins = [];
  resetDemoUploads();
  state = seed(today);
}

export function decideDemoSkip(dayId: string, status: 'declined' | 'approved') {
  if (!isDaySkipDemo()) return;
  const day = state.plan.days.find(item => item.id === dayId);
  if (day?.skip?.status === 'pending') day.skip = { ...day.skip, status, decided_at: new Date().toISOString() };
}

function messageWire(message: DemoMessage) {
  return { ...message, video_url: message.video_id ? demoVideoUrl(message.video_id) : null, video_expires_in: null };
}

function belongsToDay(log: SetLog, day: PlanDay) {
  return log.plan_day_id === day.id || day.exercises.some(exercise => exercise.id === log.plan_exercise_id);
}

function finishDemoDay(day: PlanDay, source: 'auto' | 'hold' | 'silent', at: string, body?: CompletionBody) {
  if (day.completed_at) return;
  if (day.skip) day.skip = null;
  day.completed_at = at;
  day.actual_completion_date = body?.actual_completion_date ?? gymDayToday(new Date(at));
  day.completion_source = source === 'hold' ? 'manual' : source;
  if (source === 'silent' && state.finishLater) return;
  for (const exercise of day.exercises) {
    exercise.sets.forEach((set, index) => {
      const existing = state.logs.find(log => log.plan_exercise_id === exercise.id && log.set_index === index);
      if (existing?.completed || existing?.failed) return;
      const fill = body?.fill?.find(item => item.plan_exercise_id === exercise.id && item.set_index === index);
      if (source === 'auto' || (source === 'hold' && !fill && !body?.fill_remaining)) return;
      const target = decodePrescription(set);
      const weight = target.weightKg;
      const row = { id: existing?.id ?? createUUID(), student_id: state.user.id, exercise_id: exercise.exercise_id,
        plan_exercise_id: exercise.id, plan_day_id: day.id, set_index: index,
        weight_kg: fill ? fill.weight_kg : weight == null ? null : String(weight), reps: fill?.reps ?? target.reps,
        rpe: fill ? fill.rpe ?? null : target.intensity?.kind === 'rpe' ? String(target.intensity.value) : null,
        completed: true, failed: false, assumed: true, filled_by: source, adhoc: false,
        logged_date: day.actual_completion_date!, logged_at: at };
      if (existing) Object.assign(existing, row); else state.logs.push(row);
      set.filled_by = source;
    });
  }
}

/** Only the fetch response surface consumed by apiRequest; decoding stays in the client. */
export async function demoResponse(path: string, options: ApiRequestOptions<unknown> = {}) {
  if (options.signal?.aborted) throw new Error('Request aborted');
  const url = new URL(path, 'https://demo.example.test');
  const route = url.pathname;
  const method = options.method ?? 'GET';
  const now = new Date().toISOString();
  const student = `/students/${state.user.id}`;
  const hasInjuries = !!(state.profile.injury_notes || state.profile.injury_areas?.length);
  const plans = state.coachedHistory ? (state.plan.days.length ? [state.plan] : []) :
    state.failureReps || isDaySkipDemo() || state.finishLater || state.weekDates || (state.notice && state.notice !== 'next') ? [state.plan] : [state.plan, state.upcoming];
  const nextRecorded = state.upcoming.days.some(day => state.logs.some(log => !log.filled_by && belongsToDay(log, day)));
  const current = plans.length > 1 && (nextRecorded || state.plan.days.every(day => day.completed_at || day.skip?.status === 'approved')) ? state.upcoming : state.plan;
  let status = 200;
  let payload: unknown;
  const phoneResult = BUILD_TRACK === 'china' ? phoneRoute(route, method, options.body) : undefined;
  if (phoneResult) {
    status = phoneResult.status;
    payload = phoneResult.payload;
  } else if (method === 'POST' && ['/auth/email/login', '/auth/email/register', '/auth/login', '/auth/refresh'].includes(route)) {
    payload = { user: state.user, access_token: 'demo-access', refresh_token: 'demo-refresh' };
  } else if ((method === 'PATCH' && route === '/me/timezone') ||
    (method === 'PUT' && route === '/me/password') || (method === 'DELETE' && route === '/me') ||
    (method === 'POST' && ['/auth/email/forgot', '/auth/email/reset', '/events'].includes(route))) payload = {};
  else if (method === 'POST' && route === '/students/me/onboarding/complete') {
    state.profile.completed_at = now; payload = state.profile;
  } else if (method === 'POST' && route === '/bind-requests') {
    state.binding = { ...state.binding, id: demoId(serial++), status: 'accepted', ended_at: null };
    payload = state.binding;
  } else if (method === 'POST' && route === '/student/unbind') {
    const { expected_binding_id } = z.object({ expected_binding_id: z.string() }).parse(options.body);
    if (state.binding.status !== 'accepted' || state.binding.ended_at || expected_binding_id !== state.binding.id) {
      status = 409; payload = { error: 'BINDING_CHANGED' };
    } else { state.binding.status = 'cancelled'; state.binding.ended_at = now; payload = {}; }
  } else if (method === 'POST' && route === `/conversations/${state.conversation.id}/reports`) {
    status = state.binding.status === 'accepted' ? 201 : 403;
    payload = {};
  } else if (method === 'DELETE' && route === `/bind-requests/${state.binding.id}`) {
    state.binding.status = 'cancelled'; payload = {};
  }
  else if (method === 'GET' && route === `${student}/plan-handoff`) payload = !plans.length || state.binding.status !== 'accepted' ? { current_plan_id: null, plans: [] } : {
    current_plan_id: current.id, plans: plans.map(plan => ({ ...plan, completed_training_days: plan.days.filter(day => day.completed_at).length, total_training_days: plan.days.filter(day => day.skip?.status !== 'approved').length, handoff_status: plan.id === current.id ? 'current' : plan.id === state.upcoming.id ? 'upcoming' : 'past' })),
  };
  else if (method === 'GET' && route === '/me/intros') payload = { seen: [...intros] };
  else if (method === 'PUT' && /^\/me\/intros\/student_update_[1-9]\d*$/.test(route)) {
    intros.add(route.split('/').at(-1)!);
    status = 204;
  } else if (isDaySkipDemo() && ['POST', 'DELETE'].includes(method) && /^\/plans\/days\/[^/]+\/skip-request$/.test(route)) {
    const day = state.plan.days.find(item => item.id === route.split('/')[3]);
    if (!day) { status = 404; payload = { error: 'PLAN_NOT_FOUND' }; }
    else if (method === 'DELETE') { day.skip = null; status = 204; }
    else if (day.completed_at || day.skip?.status === 'approved' || state.logs.some(log => belongsToDay(log, day))) {
      status = 409;
      payload = { error: day.completed_at ? 'DAY_COMPLETED' : day.skip?.status === 'approved' ? 'DAY_ALREADY_SKIPPED' : 'DAY_HAS_RECORDS' };
    } else {
      const { reason } = z.object({ client_id: z.uuid(), reason: z.string().trim().min(1).refine(s => Array.from(s).length <= 200) }).parse(options.body);
      if (day.skip?.status !== 'pending') {
        status = 201;
        day.skip = { id: demoId(serial++), status: 'pending', reason, requested_at: now, decided_at: null };
      }
      payload = { skip: day.skip };
    }
  } else if (method === 'PUT' && route === `/plans/${state.plan.id}/training-dates`) {
    const plan = state.plan;
    const window = plan.date_window;
    const { days } = z.object({ days: z.array(z.object({
      day_id: z.string(), from_date: z.iso.date(), to_date: z.iso.date(),
    })) }).parse(options.body);
    const changes = days.map(change => ({ ...change, day: plan.days.find(day => day.id === change.day_id) }));
    const repeated = changes.every(({ day, to_date }) => day && recommendedDate(plan, day) === to_date);
    let conflict: string | undefined;
    if (current !== plan) conflict = 'PLAN_NOT_ACTIVE';
    else if (!window) conflict = 'STUDENT_WEEK_DATES_DISABLED';
    else if (changes.some(({ day }) => day?.completed_at)) conflict = 'DAY_COMPLETED';
    else if (!repeated && changes.some(({ day, from_date }) => !day || recommendedDate(plan, day) !== from_date)) conflict = 'WEEK_DATES_CHANGED';
    else if (changes.some(({ to_date }) => to_date < window.from || (window.to && to_date > window.to))) conflict = 'DATE_NOT_ALLOWED';
    if (conflict) {
      status = 409;
      payload = { error: conflict };
    } else {
      for (const { day, to_date } of changes) {
        if (!day || repeated) continue;
        const original = day.coach_date ?? recommendedDate(plan, day);
        day.coach_date = original === to_date ? null : original;
        day.shifted_to_date = scheduledDate(plan, day) === to_date ? null : to_date;
      }
      payload = { date_window: window, week_date_options: [],
        days: plan.days.map(day => ({ day_id: day.id, date: recommendedDate(plan, day), coach_date: day.coach_date ?? null })) };
    }
  }
  else if (method === 'GET' && route === `${student}/plans`) payload = { plans: !plans.length || url.searchParams.get('include_all') === 'true' || current.id === state.upcoming.id ? plans : [state.plan] };
  else if (method === 'GET' && plans.some(plan => route === `/plans/${plan.id}`)) payload = { ...plans.find(plan => route === `/plans/${plan.id}`), actual_completion_date_enabled: true };
  else if (method === 'GET' && route === `${student}/sets`) {
    const logs = state.logs.filter(log => log.logged_date >= (url.searchParams.get('from') ?? '') && log.logged_date < (url.searchParams.get('to') ?? '9999'));
    payload = { logs: !state.coachedHistory ? logs : logs.map(log => {
      const { plan_week_number, plan_day_number, ...rest } = log;
      if (url.searchParams.get('scope') !== 'all') return rest;
      if (plan_week_number && plan_day_number) return log;
      const day = state.plan.days.find(day => belongsToDay(log, day));
      return day ? { ...log, plan_week_number: day.week_number, plan_day_number: day.sort_order + 1 } : log;
    }) };
  }
  else if (method === 'POST' && route === '/student/feedback') payload = { ok: true };
  else if (method === 'GET' && route === '/students/me/body-weights') payload = { records: state.bodyWeights };
  else if (['PUT', 'DELETE'].includes(method) && /^\/students\/me\/body-weights\/[^/]+$/.test(route)) {
    const date = z.iso.date().parse(route.split('/').at(-1));
    const record = method === 'PUT' ? BodyWeightRecordSchema.parse({ ...z.object({ weight_kg: z.string() }).parse(options.body), recorded_on: date }) : null;
    state.bodyWeights = state.bodyWeights.filter(item => item.recorded_on !== date);
    if (record) state.bodyWeights.push(record);
    state.bodyWeights.sort((a, b) => a.recorded_on.localeCompare(b.recorded_on));
    state.profile.weight_kg = state.bodyWeights.at(-1)?.weight_kg ?? null;
    state.profile.updated_at = now;
    payload = { ...(record ? { record } : {}), current_weight_kg: state.profile.weight_kg };
  }
  else if (method === 'GET' && route === `${student}/onboarding`) {
    const { profile, grant } = state;
    payload = { ...profile, injury_consent: grant
      ? { status: 'granted', ...grant }
      : { status: hasInjuries ? 'pending' : 'none', granted_at: null, notice_version: null } };
  }
  else if (method === 'POST' && route === '/student/feedback') payload = { ok: true };
  else if (method === 'GET' && route === '/exercises') payload = { exercises: state.exercises };
  else if (method === 'GET' && route === '/bind-requests/mine') payload = { bind_request: state.binding };
  else if (method === 'GET' && route === `${student}/feedback`) payload = { items: state.feedback };
  else if (method === 'GET' && route === '/conversations') payload = { conversations: [state.conversation] };
  else if (method === 'GET' && route === `/conversations/${state.conversation.id}/messages`) {
    const candidates = state.messages.filter(message => message.seq > Number(url.searchParams.get('since_seq') ?? 0) && message.seq < Number(url.searchParams.get('before_seq') ?? Infinity));
    const limit = Math.max(1, Number(url.searchParams.get('limit') ?? 50));
    const messages = url.searchParams.has('since_seq') ? candidates.slice(0, limit) : candidates.slice(-limit);
    payload = { messages: messages.map(messageWire), meta: { has_more: candidates.length > messages.length, other_last_read: state.conversation.other_last_read } };
  }
  else if (method === 'GET' && route === `${student}/readiness`) payload = { checkin: checkins.find(checkin => checkin.checkin_date === url.searchParams.get('date')) ?? null };
  else if (method === 'GET' && route === `${student}/videos`) payload = { videos: demoVideos(state.logs, state.exercises) };
  else if (method === 'POST' && route === '/sets/log') {
    const body = SetLogUpsertRequestSchema.parse(options.body);
    const exercise = 'plan_exercise_id' in body ? plans.flatMap(plan => plan.days).flatMap(day => day.exercises).find(exercise => exercise.id === body.plan_exercise_id) : undefined;
    const date = body.logged_date ?? gymDayToday();
    const exerciseId = exercise?.exercise_id ?? ('exercise_id' in body ? body.exercise_id : null);
    if (!exerciseId) { status = 404; payload = { error: 'SETS_EXERCISE_NOT_FOUND' }; }
    else {
      const existing = state.logs.find(log => log.set_index === body.set_index &&
        (exercise ? log.plan_exercise_id === exercise.id : log.adhoc && log.logged_date === date && log.exercise_id === exerciseId));
      const row = { ...body, id: existing?.id ?? createUUID(), student_id: state.user.id,
        exercise_id: exerciseId, plan_exercise_id: exercise?.id ?? null, logged_date: date, logged_at: now,
        assumed: false, filled_by: null, adhoc: !exercise, rpe: body.rpe ?? null, coach_rpe: null };
      const days = plans.flatMap(plan => plan.days);
      const dayIndex = days.findIndex(day => day.id === (exercise?.plan_day_id ?? ('plan_day_id' in body ? body.plan_day_id : null)));
      const day = days[dayIndex];
      if (day?.skip) day.skip = null;
      const firstLog = day && !day.completed_at && !state.logs.some(log => belongsToDay(log, day));
      if (existing) Object.assign(existing, row); else state.logs.push(row);
      if (exercise?.sets[body.set_index]) exercise.sets[body.set_index].filled_by = null;
      if (firstLog) {
        for (const earlier of days.slice(0, dayIndex)) {
          const last = state.logs.filter(log => belongsToDay(log, earlier))
            .sort((a, b) => b.logged_at.localeCompare(a.logged_at))[0];
          if (last) finishDemoDay(earlier, 'silent', last.logged_at);
        }
      }
      if (day) {
        const results = day.exercises.flatMap(ex => ex.sets.map((_, i) => state.logs.some(log =>
          log.plan_exercise_id === ex.id && log.set_index === i && (log.completed || log.failed))));
        if (results.length && results.every(Boolean)) finishDemoDay(day, 'auto', now);
      }
      payload = { id: row.id, logged_at: row.logged_at };
    }
  } else if (method === 'POST' && /^\/plans\/days\/[^/]+\/warmup\/complete$/.test(route)) {
    const dayId = route.split('/')[3];
    const plan = plans.find(plan => plan.days.some(day => day.id === dayId));
    const day = plan?.days.find(day => day.id === dayId);
    if (!day) { status = 404; payload = { error: 'PLAN_NOT_FOUND' }; }
    else if (!day.warmup) { status = 409; payload = { error: 'WARMUP_NOT_AVAILABLE' }; }
    else {
      day.warmup.done_at ??= now;
      payload = { warmup: day.warmup, warmup_contents: Object.fromEntries(
        day.warmup.keys.map(key => [key, plan?.warmup_contents?.[key]])) };
    }
  } else if (['POST', 'DELETE'].includes(method) && /^\/plans\/days\/[^/]+\/complete$/.test(route)) {
    const day = plans.flatMap(plan => plan.days).find(day => day.id === route.split('/')[3]);
    if (!day) { status = 404; payload = { error: 'PLAN_NOT_FOUND' }; }
    else {
      if (method === 'POST') {
        finishDemoDay(day, 'hold', now, options.body as CompletionBody | undefined);
        payload = { id: demoId(serial++), plan_day_id: day.id, student_id: state.user.id,
          source: day.completion_source, completed_at: day.completed_at, actual_completion_date: day.actual_completion_date };
      } else {
        day.completed_at = day.actual_completion_date = day.completion_source = null;
        const exercises = new Set(day.exercises.map(ex => ex.id));
        state.logs = state.logs.filter(log => !log.filled_by || !exercises.has(log.plan_exercise_id ?? ''));
        day.exercises.forEach(ex => ex.sets.forEach(set => { set.filled_by = null; }));
        payload = {};
      }
    }
  } else if (method === 'PUT' && route === '/students/me/injury-consent') {
    const body = z.strictObject({
      notice_version: z.string().trim().min(1).max(100), platform: z.enum(['ios', 'android']),
    }).safeParse(options.body);
    if (!body.success) { status = 400; payload = { error: 'VALIDATION_ERROR' }; }
    else {
      if (!state.grant) {
        state.grant = { granted_at: now, notice_version: body.data.notice_version };
        state.profile.updated_at = now;
      }
      status = 204;
    }
  } else if (method === 'DELETE' && route === '/students/me/injury-consent') {
    const reason = url.searchParams.get('reason');
    if ((reason !== 'withdraw' && reason !== 'reject') || Array.from(url.searchParams.keys()).length !== 1) {
      status = 400; payload = { error: 'VALIDATION_ERROR' };
    } else {
      if (state.grant || hasInjuries) {
        state.grant = null;
        Object.assign(state.profile, { injury_areas: [], injury_notes: null, updated_at: now });
      }
      status = 204;
    }
  } else if (method === 'PUT' && route === '/students/me/onboarding') {
    Object.assign(state.profile, OnboardingUpsertRequestSchema.parse(options.body), { updated_at: now });
    payload = state.profile;
  }
  else if (method === 'POST' && route === '/students/me/readiness') {
    const body = ReadinessSubmitRequestSchema.parse(options.body);
    const previous = checkins.find(checkin => checkin.checkin_date === body.checkin_date);
    const row = { ...body, id: previous?.id ?? demoId(serial++), student_id: state.user.id, submitted_at: previous?.submitted_at ?? now, updated_at: now };
    if (previous) Object.assign(previous, row); else checkins.push(row);
    payload = row;
  } else if (method === 'PATCH' && /^\/feedback\/[^/]+\/read$/.test(route)) {
    const item = state.feedback.find(item => item.id === route.split('/')[2]);
    if (!item) { status = 404; payload = { error: 'FEEDBACK_NOT_FOUND' }; }
    else { item.read_at ??= now; payload = {}; }
  } else if (method === 'POST' && route === '/conversations') payload = { conversation: state.conversation };
  else if (method === 'POST' && route === `/conversations/${state.conversation.id}/messages`) {
    const body = z.object({ body: z.string(), client_id: z.string(), set_ref: ChatSetRefFromWireSchema.optional(), video_id: z.string().optional() }).parse(options.body);
    let message = state.messages.find(message => message.client_id === body.client_id);
    if (!message) {
      message = { id: demoId(serial++), conversation_id: state.conversation.id, seq: state.messages.length + 1, sender_id: state.user.id,
        kind: 'text', body: body.body, client_id: body.client_id, created_at: now, video_id: body.video_id, ...(body.set_ref ? { set_ref: toSetRefWire(body.set_ref) } : {}) };
      state.messages.push(message);
      state.conversation.last_message = { id: message.id, seq: message.seq, kind: message.kind, preview: message.body,
        preview_kind: body.set_ref ? body.set_ref.source === 'planned' ? 'training_plan' : 'training_share' : 'text', created_at: now, sender_id: message.sender_id };
      state.conversation.last_message_at = now;
    }
    payload = { message: messageWire(message) };
  } else if (method === 'POST' && route === `/conversations/${state.conversation.id}/read`) {
    const body = z.object({ message_id: z.string() }).parse(options.body);
    const message = state.messages.find(message => message.id === body.message_id);
    if (!message) { status = 404; payload = { error: 'DEMO_MESSAGE_NOT_FOUND' }; }
    else {
      if (message.seq > (state.conversation.my_last_read?.seq ?? 0)) state.conversation.my_last_read = { message_id: message.id, seq: message.seq };
      state.conversation.unread_count = state.messages.filter(item => item.sender_id !== state.user.id && item.seq > state.conversation.my_last_read!.seq).length;
      payload = { my_last_read: state.conversation.my_last_read, unread_count: state.conversation.unread_count };
    }
  } else {
    const upload = await uploadRoute(route, method, options.body, state.user.id, state.coach.id, () => demoId(serial++));
    status = upload?.status ?? 404;
    payload = upload?.payload ?? { error: 'DEMO_ROUTE_NOT_FOUND' };
  }
  const text = status === 204 ? '' : JSON.stringify(payload);
  return { status, ok: status >= 200 && status < 300, text: async () => text };
}

// One in-memory student fixture. Never retain the submitted password or OTP.
function phoneRoute(route: string, method: string, input: unknown): { status: number; payload?: unknown } | undefined {
  const user = state.user;
  if (method === 'GET' && route === '/app/config') return { status: 200, payload: { studentPhoneAuth: true } };
  if (method === 'GET' && route === '/me') return { status: 200, payload: { user } };
  if (method === 'POST' && route === '/auth/email/register/code') return { status: 204 };
  if (method === 'POST' && route === '/me/password') {
    user.hasPassword = true;
    return { status: 204 };
  }
  if (!route.startsWith('/auth/student/') && route !== '/auth/login' && !route.startsWith('/me/phone')) return;
  const body = z.object({
    phone: z.string().optional(), purpose: z.string().optional(), code: z.string().optional(),
    currentCode: z.string().optional(), password: z.string().optional(),
  }).parse(input);
  const { phone, purpose, code } = body;
  const error = (status: number, reason: string) => ({ status, payload: { error: reason } });
  const session = { user, access_token: 'demo-access', refresh_token: 'demo-refresh' };
  if (purpose === 'current') return { status: 204 };
  if (!phone) return error(422, 'VALIDATION_ERROR');
  const signup = purpose === 'register' || route === '/auth/student/register';
  const link = route.startsWith('/me/phone');
  if ((link || signup) && (phone === '+8613800138002' || phone === user.phone)) return error(409, 'STUDENT_PHONE_TAKEN');
  if (!link && !signup && phone === '+8613800138001' && phone !== user.phone) return error(404, 'STUDENT_NOT_FOUND');
  if (route.endsWith('/sms')) return { status: 204 };
  if (route !== '/auth/login' && !/^\d{6}$/.test(code ?? '')) return error(422, 'INVALID_OTP');
  if (link) {
    if (method === 'PUT' && user.hasPassword === false && !/^\d{6}$/.test(body.currentCode ?? '')) return error(422, 'INVALID_CURRENT_OTP');
    if (method === 'PUT' && user.hasPassword !== false && !body.password) return error(403, 'PASSWORD_MISMATCH');
    user.phone = phone;
    return { status: 200, payload: { phone } };
  }
  if (route === '/auth/student/reset-password') {
    user.phone = phone;
    user.hasPassword = true;
    return { status: 204 };
  }
  if (signup || route === '/auth/student/sms-login' || route === '/auth/login') {
    if (signup || phone !== user.phone) Object.assign(user, { name: null, email: null, phone, hasPassword: !signup });
    return { status: signup ? 201 : 200, payload: session };
  }
}
