import { failureAt, orderedPlanSets, repsLabel } from '@/domain/plan/failure-reps';
import type { PlanDay, PlanExercise, PlanSet, SetLog } from '@/api/domains';
import { coachNoteWithoutDropHint, decodePrescription, intensityText } from '@/domain/plan/prescription';
import { dayCode, recommendedDate } from '@/domain/plan/sequence';
import { historyTempoLine } from '@/domain/plan/presentation';
import { gymDayToday } from '@/domain/plan/workout-date-policy';
import { summarizeExercise } from '@/features/training/exercise-summary';
import { t } from '@/i18n';
import type { GrowthLoaded } from '../types';

export type TrainingStatus = 'complete' | 'active' | 'pending';
export type CalendarSet = {
  log?: SetLog;
  stableId: string;
  status: 'complete' | 'missed' | 'pending' | 'filled' | 'imported';
  weight: string;
  target?: string;
  pendingLoad?: string;
  reps: string;
  effort: string;
  originalRpe?: string;
  extra: boolean;
  failure?: boolean;
  volume: number;
  plannedVolume: number;
  plannedReps: number;
};
export type CalendarExercise = {
  id: string;
  name: string;
  added: boolean;
  notes: string[];
  sets: CalendarSet[];
  summary: { reps: string; weight: string }[];
};
export type Session = {
  id: string;
  date: string;
  planned: string;
  code: string;
  status: TrainingStatus;
  exercises: CalendarExercise[];
  completedSets: number;
  setCount: number;
  volume: number;
  plannedVolume: number;
  plannedReps: number;
  minutes: number | null;
  firstTime?: number;
  lastTime?: number;
};
export type CalendarDay = { sessions: Session[]; moved: Session[] };
export type CalendarModel = { sessions: Session[]; days: Map<string, CalendarDay>; excludedEstimateLogs: ReadonlySet<string> };

function decimal(raw: string | null, max: number) {
  const value = Number(raw);
  return raw?.trim() && Number.isFinite(value) && value >= 0 && value <= max ? raw : null;
}

type SetOrigin = 'added' | 'planned' | 'standalone';

function summaryLabels() {
  return { bodyweight: t('loadTypes.bodyweight'), freeWeight: t('loadTypes.freeWeight'),
    topSet: t('training.allDay.topSet'), unrecorded: '—' };
}

function setRow(id: string, index: number, origin: SetOrigin, plan?: PlanSet, log?: SetLog, failure = log?.to_failure ?? false): CalendarSet {
  const prescription = plan && decodePrescription(plan);
  const kg = prescription?.weightKg;
  const intensity = intensityText(prescription?.intensity);
  const target = prescription?.loadMode === 'bodyweight' ? t('loadTypes.bodyweight') + (kg ? '+' + kg : '')
    : prescription?.loadMode === 'free_weight' ? t('loadTypes.freeWeight')
    : kg != null ? String(kg) : intensity || undefined;
  // Imports and hold/silent completions are both assumed. Only the latter have a fill source.
  const filled = log ? log.filled_by : plan?.filled_by;
  const imported = log?.assumed && !filled;
  const recorded = log && !filled;
  const short = !failure && recorded && !imported && plan && log.reps < plan.target_reps;
  const success = recorded && log.completed && !log.failed;
  const reps = failure ? repsLabel(true, log?.reps ?? 0) : recorded ? String(log.reps) + (short ? '/' + plan.target_reps : '')
    : plan ? String(plan.target_reps) + (plan.set_type === 'amrap' ? '+' : plan.target_reps_max ? '–' + plan.target_reps_max : '') : '—';
  return {
    stableId: plan?.id ?? (origin === 'standalone' ? 'history:' + log?.id : (origin === 'added' ? 'added:' : 'extra:') + id + ':' + index),
    log, failure, extra: origin === 'planned' && !plan, target,
    // The grid and list need individual loads before compressing adjacent equal sets.
    pendingLoad: plan && !log && !filled ? summarizeExercise([plan], [], [], { labels: summaryLabels() })[0].load : undefined,
    status: filled ? 'filled' : !recorded ? 'pending' : imported ? 'imported' : success && !short ? 'complete' : 'missed',
    weight: recorded ? log.weight_kg == null ? '—' : String(Number(log.weight_kg)) : target ?? '—',
    reps, effort: recorded ? log.actual_rir != null ? 'RIR ' + log.actual_rir : log.rpe == null ? '—' : String(Number(log.rpe))
      : intensity.startsWith('RPE ') ? intensity.slice(4) : intensity.startsWith('RIR ') ? intensity : '—',
    originalRpe: recorded && log.actual_rir != null && log.rpe != null ? String(Number(log.rpe)) : undefined,
    volume: success && !imported ? Number(log.weight_kg) * log.reps : 0,
    plannedVolume: failure ? 0 : (kg ?? 0) * (plan?.target_reps ?? 0),
    plannedReps: failure ? 0 : plan?.target_reps ?? 0,
  };
}

function exerciseSets(id: string, plan: readonly PlanSet[], logs: SetLog[], origin: SetOrigin) {
  // Deleting plan exercises can leave unrelated records with the same set index. Keep each attachment's log ID.
  if (origin === 'standalone' && !logs[0]?.plan_exercise_id) {
    return logs.map(log => setRow(id, log.set_index, origin, undefined, log));
  }
  // Actual rows win over silent completion on refresh, even when the fill was written later.
  const actual = new Map<number, SetLog>();
  for (const log of logs) {
    const prior = actual.get(log.set_index);
    if (prior && !prior.filled_by && (log.filled_by || (log.assumed && !prior.assumed))) continue;
    actual.set(log.set_index, log);
  }
  const indices = [...new Set([...plan.keys(), ...actual.keys()])].sort((a, b) => a - b);
  return indices.filter(i => plan[i]?.set_type !== 'warmup').map(i => setRow(id, i, origin, plan[i], actual.get(i), failureAt(plan, i, false, actual.get(i)?.to_failure)));
}

function exerciseRows(day: PlanDay | undefined, logs: SetLog[], names: ReadonlyMap<string, string>): CalendarExercise[] {
  const groups = new Map<string, { exerciseId: string; plan?: PlanExercise; logs: SetLog[] }>();
  for (const plan of [...(day?.exercises ?? [])].sort((a, b) => a.sort_order - b.sort_order)) {
    groups.set(plan.id, { plan, exerciseId: plan.exercise_id, logs: [] });
  }
  for (const log of logs) {
    const id = log.plan_exercise_id ?? (log.adhoc ? 'added:' : 'history:') +
      (day?.id ?? log.plan_day_id ?? log.logged_date) + ':' + log.exercise_id;
    if (!groups.has(id)) groups.set(id, { exerciseId: log.exercise_id, logs: [] });
    groups.get(id)!.logs.push(log);
  }
  return [...groups].map(([id, group]) => {
    const plan = orderedPlanSets(group.plan?.sets ?? []);
    const added = !group.plan && group.logs.some(log => log.adhoc);
    const sets = exerciseSets(id, plan, group.logs, added ? 'added' : group.plan ? 'planned' : 'standalone');
    // A missed rep stays in its original block. Show the shortfall on the specific set, not as a new prescription.
    const summary = summarizeExercise(plan.filter(item => item.set_type !== 'warmup'),
      sets.flatMap((row, index) => row.log && (row.status !== 'filled' || row.failure) ? [{ ...row.log, set_index: index,
        reps: row.status === 'missed' && row.plannedReps ? row.plannedReps : row.log.reps }] : []), [], {
        labels: summaryLabels(),
      }).map(segment => ({ reps: segment.setsReps, weight: segment.intensityOnly && segment.load === '—' ? segment.effort : segment.load }));
    const notes = [historyTempoLine(group.plan), group.plan?.notes, ...plan.map(coachNoteWithoutDropHint)].filter((note): note is string =>
      Boolean(note),
    );
    return { id, name: names.get(group.exerciseId) ?? t('student.calendar.exercise'), added, sets, summary, notes: [...new Set(notes)] };
  });
}

function session(id: string, day: PlanDay | undefined, planned: string, code: string, logs: SetLog[], names: ReadonlyMap<string, string>): Session {
  const exercises = exerciseRows(day, logs, names);
  const sets = exercises.flatMap(item => item.sets);
  const records = sets.flatMap(row => row.log && row.status !== 'filled' ? [row.log] : [])
    .sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at));
  const real = records.filter(log => !log.assumed);
  const done = !day || day.completed_at || day.actual_completion_date;
  const date = day?.actual_completion_date ?? real.at(-1)?.logged_date ?? records.at(-1)?.logged_date ??
    (day?.completed_at ? gymDayToday(new Date(day.completed_at)) : day?.shifted_to_date ?? planned);
  const times = real.filter(log => !log.syntheticLoggedAt && log.logged_date === date)
    .map(log => Date.parse(log.logged_at)).filter(Number.isFinite).sort((a, b) => a - b);
  const firstTime = times[0], lastTime = times.at(-1);
  return {
    id, planned, date, code, exercises, status: done ? 'complete' : real.length ? 'active' : 'pending',
    completedSets: sets.filter(row => row.status === 'complete').length, setCount: sets.length,
    volume: sets.reduce((total, row) => total + row.volume, 0),
    plannedVolume: sets.reduce((total, row) => total + row.plannedVolume, 0),
    plannedReps: sets.reduce((total, row) => total + row.plannedReps, 0),
    firstTime, lastTime,
    minutes: lastTime && lastTime > firstTime ? Math.max(1, Math.round((lastTime - firstTime) / 60000)) : null,
  };
}

/** A single identity per scheduled day. Moved markers are references, never extra sessions. */
export function buildCalendar(source: Pick<GrowthLoaded, 'plans' | 'logs' | 'exerciseNames'>, today: string): CalendarModel {
  const plans = source.plans.filter(plan => plan.status !== 'draft');
  const owners = new Map<string, string>();
  const records = new Map<string, SetLog[]>();
  for (const plan of plans) {
    for (const day of plan.days) {
      records.set(day.id, []);
      for (const exercise of day.exercises) owners.set(exercise.id, day.id);
    }
  }
  const loose: SetLog[] = [];
  const unknownOwnerDates = new Set<string>();
  for (const log of [...source.logs].sort((a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at))) {
    if (log.is_warmup || log.set_index < 0 || log.reps < 0) continue;
    const actual = { ...log, weight_kg: decimal(log.weight_kg, 9999.99), rpe: decimal(log.rpe, 10) };
    const owner = owners.get(log.plan_exercise_id ?? '') ?? log.plan_session_id ?? log.plan_day_id;
    if (owner && records.has(owner)) records.get(owner)!.push(actual);
    else {
      loose.push(actual);
      if (!owner && (log.plan_week_number == null || log.plan_day_number == null)) unknownOwnerDates.add(log.logged_date);
    }
  }
  const sessions: Session[] = [];
  for (const plan of plans) {
    for (const day of plan.days) {
      const logs = records.get(day.id) ?? [];
      if (!logs.length && !day.exercises.length) continue;
      sessions.push(session(day.id, day, recommendedDate(plan, day), dayCode(day, plan.days), logs, source.exerciseNames));
    }
  }
  // Older servers only identify the day owner for added exercises.
  const history = new Map<string, { code: string; logs: SetLog[] }>();
  for (const log of loose) {
    const code = log.plan_week_number != null && log.plan_day_number != null
      ? 'W' + log.plan_week_number + 'D' + log.plan_day_number : '';
    const owner = log.plan_session_id ?? (code || (unknownOwnerDates.has(log.logged_date) ? '' : log.plan_day_id));
    const key = owner ? log.logged_date + ':' + owner : log.logged_date;
    const group = history.get(key) ?? { code, logs: [] };
    group.code ||= code;
    group.logs.push(log);
    history.set(key, group);
  }
  for (const [id, { code, logs }] of history) {
    sessions.push(session(id, undefined, logs[0].logged_date, code, logs, source.exerciseNames));
  }
  sessions.sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') ||
    Math.abs(Date.parse(a.date) - Date.parse(today)) - Math.abs(Date.parse(b.date) - Date.parse(today)));
  const days = new Map<string, CalendarDay>();
  const entry = (date: string) => {
    if (!days.has(date)) days.set(date, { sessions: [], moved: [] });
    return days.get(date)!;
  };
  // A saved estimate may predate corrections to the source row. Do not modify the shared history store.
  const excludedEstimateLogs = new Set(source.logs.map(log => log.id));
  for (const item of sessions) {
    for (const exercise of item.exercises) {
      for (const row of exercise.sets) {
        const log = row.log;
        if (!log) continue;
        const validImport = row.status === 'imported' && log.completed && !log.failed && Number(log.weight_kg) > 0 && log.reps > 0;
        if (row.volume > 0 || validImport) excludedEstimateLogs.delete(log.id);
      }
    }
    entry(item.date).sessions.push(item);
    if (item.date !== item.planned) entry(item.planned).moved.push(item);
  }
  return { sessions, days, excludedEstimateLogs };
}
