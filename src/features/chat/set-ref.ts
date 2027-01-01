import { failureAt, orderedPlanSets, recordedReps } from '@/domain/plan/failure-reps';
import { t } from '@/i18n';
import { ChatSetRefSchema, type ChatMessage, type ChatSetRef } from '@/api/domains/chat';
import { decodePrescription } from '@/domain/plan/prescription';

// Frozen cross-client message wire copy. Never translate this protocol constant.
const CANONICAL = { logged: '[训练分享]', planned: '[训练计划]', ordinal: '第', set: '组', plannedMarker: ' 计划' };
function repsText(ref: ChatSetRef, missing: string): string {
  return ref.repsMax != null ? `${ref.reps}-${ref.repsMax}` : String(ref.reps ?? missing);
}
function metrics(ref: ChatSetRef, emptyWeight = '-', emptyReps = '-'): string {
  return `${ref.weightKg ?? emptyWeight}kg×${repsText(ref, emptyReps)}${ref.rpe == null ? '' : ` @RPE${ref.rpe}`} (${ref.dayDate})`;
}
export function canonicalFirstLine(ref: ChatSetRef): string {
  return `${CANONICAL[ref.source]} ${ref.exerciseName} ${CANONICAL.ordinal}${ref.setNumber}${CANONICAL.set}${ref.setTotal == null ? '' : `/${ref.setTotal}`}${ref.source === 'planned' ? CANONICAL.plannedMarker : ''} ${metrics(ref)}`;
}

export function canonicalBody(ref: ChatSetRef, note?: string | null): string {
  return canonicalFirstLine(ref) + (note ? `\n${note}` : '');
}
export function displayFirstLine(ref: ChatSetRef, exerciseName = ref.exerciseName): string {
  const position = ref.setTotal == null ? t('chat.setPosition %@', [ref.setNumber]) : t('chat.setPosition %@ of %@', [ref.setNumber, ref.setTotal]);
  return `${t(ref.source === 'logged' ? 'chat.setReference.loggedTag' : 'chat.setReference.plannedTag')} ${exerciseName} ${position}${ref.source === 'planned' ? t('chat.setReference.plannedMarker') : ''} ${metrics(ref, '—', t('loadTypes.failure'))}`;
}
export type SetRefSource = Omit<ChatSetRef, 'v'> & { v?: 1 };
export function normalizeSetRef(source: SetRefSource): ChatSetRef {
  const decimal = (value: string | null | undefined, pattern: RegExp) => {
    if (value == null) return value;
    if (!pattern.test(value)) throw new Error('Invalid decimal source');
    return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
  };
  return ChatSetRefSchema.parse({ ...source, v: 1,
    weightKg: decimal(source.weightKg, /^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,2})?$/),
    rpe: decimal(source.rpe, /^(?:0|[1-9][0-9]?)(?:\.[0-9])?$/),
  });
}
export function setRefBodyAllowed(body: string): boolean { return body.length <= 4000; }
export function ChatSetCardPresentation(message: Pick<ChatMessage, 'kind' | 'set_ref' | 'body'>): { setRef: ChatSetRef; note: string | null } | null {
  const parsed = ChatSetRefSchema.safeParse(message.set_ref);
  if (message.kind === 'image' || !parsed.success || message.body == null) return null;
  const first = canonicalFirstLine(parsed.data);
  if (message.body === first) return { setRef: parsed.data, note: null };
  if (message.body.startsWith(`${first}\n`)) return { setRef: parsed.data, note: message.body.slice(first.length + 1) };
  return null;
}

export type SetRefVideo =
  | { state: 'ready'; videoId: string }
  | { state: 'uploading'; attachmentId: string | null; recordKey: string; createdAt: number }
  | { state: 'failed'; recordKey: string; createdAt: number };
export type SetRefCandidate = { id: string; videoUnknown?:boolean; context?: import('@/analytics/student-action').StudentContext; exerciseId?: string; dayLabel?: string; displayExerciseName?: string; source: SetRefSource; video?: SetRefVideo };
export function buildCandidates({ planDay, drafts, dayDate, exerciseNames, videos }: {
  planDay: import('@/api/domains/plans').PlanDay;
  drafts: readonly Pick<import('@/features/training/model').WorkoutSetDraft, 'exercise' | 'setIndex' | 'sourceLog'>[];
  dayDate: string;
  exerciseNames: ReadonlyMap<string, string>;
  videos: Readonly<Record<string, import('@/features/training/video-upload/model').VideoUploadRecord>>;
}): SetRefCandidate[] {
  const logged = drafts.filter(draft => draft.sourceLog && planDay.exercises.some(exercise => exercise.id === draft.exercise.id))
    .sort((a, b) => Date.parse(b.sourceLog!.logged_at) - Date.parse(a.sourceLog!.logged_at) || b.exercise.sort_order - a.exercise.sort_order || b.setIndex - a.setIndex);
  const recorded = new Set(logged.map(draft => `${draft.exercise.id}:${draft.setIndex}`));
  const uploads = Object.entries(videos).sort((a, b) => b[1].createdAt - a[1].createdAt);
  function localVideo(logId:string|null, planSetId?:string):SetRefVideo|undefined {
    const match = uploads.find(([key, record]) => record.status !== 'none' &&
      ((logId && record.setLogId === logId) || (planSetId && key.endsWith(':'+planSetId) && !record.setLogId)));
    if (!match) return;
    const [recordKey, record] = match;
    return record.status === 'uploaded' && record.attachmentId ? { state: 'ready', videoId: record.attachmentId }
      : record.status === 'failed' || record.status === 'uploaded' ? { state: 'failed', recordKey, createdAt: record.createdAt }
      : { state: 'uploading', attachmentId: record.attachmentId, recordKey, createdAt: record.createdAt };
  }
  const candidates: SetRefCandidate[] = logged.map(draft => {
    const log = draft.sourceLog!;
    // set_index is an ordinal in the sorted prescription, even when set_number has gaps.
    const planSet = orderedPlanSets(draft.exercise.sets)[draft.setIndex];
    const video = localVideo(log.id,planSet?.id);
    const toFailure = failureAt(draft.exercise.sets, draft.setIndex, log.is_warmup, log.to_failure);
    const reps = toFailure && !log.completed && !log.failed ? null : recordedReps(toFailure, log.reps);
    return { id: log.id, exerciseId: draft.exercise.id, video, source: { source: 'logged', exerciseName: exerciseNames.get(draft.exercise.exercise_id) ?? t('student.todayWorkoutView.copy011'),
      setNumber: draft.setIndex + 1, setTotal: draft.exercise.sets.length >= draft.setIndex + 1 ? draft.exercise.sets.length : null,
      weightKg: log.weight_kg, reps, repsMax: null, rpe: log.rpe, dayDate, setLogId: log.id, planSetId: null } };
  });
  for (const exercise of [...planDay.exercises].sort((a, b) => a.sort_order - b.sort_order)) {
    for (const set of orderedPlanSets(exercise.sets)) {
      if (recorded.has(`${exercise.id}:${set.set_number - 1}`)) continue;
      const prescription = decodePrescription(set);
      const independentLoad = prescription.loadMode === 'free_weight' || prescription.loadMode === 'bodyweight';
      const source: SetRefSource = { source: 'planned', exerciseName: exerciseNames.get(exercise.exercise_id) ?? t('student.todayWorkoutView.copy011'),
        setNumber: set.set_number, setTotal: exercise.sets.length,
        weightKg: independentLoad ? null : set.load_mode == null ? (set.intensity_mode === 'weight' ? set.target_value : null) : set.target_weight ?? null,
        rpe: independentLoad ? prescription.intensity?.kind === 'rpe' ? String(prescription.intensity.value) : null
          : set.load_mode == null ? (set.intensity_mode === 'rpe' ? set.target_value : null) : set.load_mode === 'rpe' ? set.target_rpe ?? null : null,
        reps: prescription.failure ? null : set.target_reps, repsMax: prescription.failure ? null : set.target_reps_max, dayDate, setLogId: null, planSetId: set.id };
      try { normalizeSetRef(source); candidates.push({ id: set.id, exerciseId: exercise.id, source, video:localVideo(null,set.id),
        videoUnknown: uploads.some(([key, row]) => key.endsWith(':'+set.id) && !!row.setLogId && row.status !== 'none') || undefined }); } catch { /* iOS excludes invalid prescriptions. */ }
    }
  }
  return candidates;
}
export class SetRefPickerPresentation {
  candidates: SetRefCandidate[] = [];
  selectedCandidateID?: string;
  get selectedCandidate() { return this.candidates.find(item => item.id === this.selectedCandidateID); }
  get selectedReference() {
    try { return this.selectedCandidate ? normalizeSetRef(this.selectedCandidate.source) : null; }
    catch { return null; }
  }
  get canSend() { return this.selectedReference !== null; }
  get sendSummary() {
    const source = this.selectedCandidate?.source;
    return source ? t('chat.sendsSetQuestion', [source.setNumber, this.selectedCandidate?.displayExerciseName ?? source.exerciseName]) : '';
  }
  get groups() {
    const groups = new Map<string, { id: string; exerciseName: string; dayLabel?: string; cells: { id: string; title: string; metrics: string; status: string }[] }>();
    for (const candidate of this.candidates) {
      const source = candidate.source;
      const id = candidate.exerciseId ?? source.exerciseName;
      const group = groups.get(id) ?? { id, exerciseName: candidate.displayExerciseName ?? source.exerciseName, dayLabel: candidate.dayLabel, cells: [] };
      group.cells.push({ id: candidate.id, title: t('chat.setPosition %@', [source.setNumber]),
        metrics: `${source.weightKg ?? '—'}kg × ${source.repsMax != null ? `${source.reps}–${source.repsMax}` : source.reps ?? t('loadTypes.failure')}`,
        status: source.source === 'planned' ? t('chat.pickerPlanned') : candidate.video
          ? t('chat.pickerLoggedVideo') : source.rpe != null ? t('chat.pickerLoggedRPE', [source.rpe]) : t('chat.pickerLogged'),
      });
      groups.set(id, group);
    }
    return [...groups.values()].map(group => ({ ...group, cells: group.cells.sort((a, b) =>
      this.candidates.find(item => item.id === a.id)!.source.setNumber - this.candidates.find(item => item.id === b.id)!.source.setNumber) }));
  }
  load(candidates: SetRefCandidate[], initialSetLogID?: string | null) {
    this.candidates = candidates;
    this.selectedCandidateID = candidates.find(item => item.id === initialSetLogID)?.id;
  }
  select(id: string) { if (this.candidates.some(item => item.id === id)) this.selectedCandidateID = id; }
}

export const SetRefEntryVisibility = {
  shouldShow: ({ isEditable, hasAvailableSet, hasActiveCoach, hasSharingContext, isDayCompleted }: {
    isEditable: boolean; hasAvailableSet: boolean; hasActiveCoach: boolean; hasSharingContext: boolean; isDayCompleted: boolean;
  }) => isEditable && !isDayCompleted && hasAvailableSet && hasActiveCoach && hasSharingContext,
};
