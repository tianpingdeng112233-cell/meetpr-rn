import { isFailureSet } from '@/domain/plan/failure-reps';
import type { PlanSet } from '@/api/domains/plans';
import type {
  PctAnchorInput,
  PctAnchorResolution,
  PercentageAnchor,
} from '@/domain/e1rm/pct-anchor';
import { t } from '@/i18n';
export type Intensity =
  | { kind: 'pct' | 'rpe' | 'rir'; value: number }
  | { kind: 'rpeRange'; low: number; high: number };
export type Prescription = {
  weightKg?: number;
  topSetDropKg?: number;
  reference?: PctAnchorInput['reference'];
  weightRange?: { low: number; high: number };
  intensity?: Intensity;
  percentageAnchor?: PercentageAnchor;
  loadMode?: NonNullable<PlanSet['load_mode']>;
  reps: number;
  repsMax?: number;
  failure?: boolean;
};
const numeric = (
  value: string | number | null | undefined,
): number | undefined =>
  value == null || value === '' || !Number.isFinite(Number(value))
    ? undefined
    : Number(value);
const bodyweightMarker = /(^|\s)(自重|bodyweight)(\s|$)/i;
/** The backend's legacy bodyweight projection has all four fields together. */
export function isLegacyBodyweightProjection(set: PlanSet): boolean {
  return set.load_mode == null && set.intensity_mode === 'rpe' &&
    Number(set.target_value) === 10 && bodyweightMarker.test(set.coach_note ?? '');
}

/** Explicit wire modes take precedence over the legacy projection. */
export function effectiveLoadMode(set: PlanSet): PlanSet['load_mode'] {
  return set.load_mode ?? (isLegacyBodyweightProjection(set) ? 'bodyweight' : undefined);
}

export function coachNoteWithoutDropHint(set: PlanSet): string | null {
  if (set.top_set_drop_kg == null) return set.coach_note;
  return set.coach_note?.replace(/(?:^|\r?\n)顶组 -\d+(?:\.5)? kg$/, '') || null;
}

export function prescriptionNote(set: PlanSet): string | null {
  return isLegacyBodyweightProjection(set)
    ? set.coach_note?.replace(bodyweightMarker, '$1$3').trim() || null
    : coachNoteWithoutDropHint(set);
}

export function decodePrescription(set: PlanSet): Prescription {
  const result: Prescription = {
    ...(isFailureSet(set) ? { failure: true } : {}),
    reps: set.target_reps,
    repsMax: set.target_reps_max ?? undefined,
  };
  const mode = effectiveLoadMode(set);
  if (set.ref_row_key && set.ref_set_number != null) {
    result.reference = {
      rowKey: set.ref_row_key,
      setNumber: set.ref_set_number,
      actualKg: numeric(set.ref_actual_kg) ?? null,
    };
    result.weightKg = numeric(set.target_weight);
  }
  if (mode === 'bodyweight' || mode === 'free_weight' || mode === 'weight_range') {
    result.loadMode = mode;
    if (set.top_set_drop_kg != null && (!result.reference || !hasCoachWeight(result)))
      result.topSetDropKg = numeric(set.top_set_drop_kg);
    if (mode === 'bodyweight') result.weightKg = numeric(set.target_weight);
    if (mode === 'weight_range') {
      const low = numeric(set.weight_low);
      const high = numeric(set.weight_high);
      if (low !== undefined && high !== undefined) result.weightRange = { low, high };
    }
    for (const [kind, raw] of [['rpe', set.target_rpe], ['rir', set.rir_target], ['pct', set.target_pct]] as const) {
      const value = numeric(raw);
      if (value !== undefined) { result.intensity = { kind, value }; break; }
    }
    // intensity_mode/target_value are old-client projections, never targets for these modes.
    const low = numeric(set.rpe_low);
    const high = numeric(set.rpe_high);
    if (!result.intensity && low !== undefined && high !== undefined)
      result.intensity = { kind: 'rpeRange', low, high };
    if (result.intensity?.kind === 'pct') result.percentageAnchor =
      set.pct_anchor === 'e1rm' || set.pct_anchor === 'top_set' ? set.pct_anchor : 'registered_1rm';
    return result;
  }
  if (set.load_mode == null) {
    const value = numeric(set.target_value);
    if (set.intensity_mode === 'weight') result.weightKg = value;
    else if (value !== undefined && value > 0)
      result.intensity = { kind: 'rpe', value };
    return result;
  }
  result.loadMode = set.load_mode;
  result.weightKg = numeric(set.target_weight);
  if (set.load_mode === 'pct')
    result.percentageAnchor =
      set.pct_anchor === 'e1rm' || set.pct_anchor === 'top_set'
        ? set.pct_anchor
        : 'registered_1rm';
  const single = {
    pct: set.target_pct,
    rpe: set.target_rpe,
    rir: set.rir_target,
  };
  if (
    set.load_mode === 'pct' ||
    set.load_mode === 'rpe' ||
    set.load_mode === 'rir'
  ) {
    const value = numeric(single[set.load_mode]);
    if (value !== undefined) result.intensity = { kind: set.load_mode, value };
  } else if (set.load_mode === 'rpe_range') {
    const low = numeric(set.rpe_low);
    const high = numeric(set.rpe_high);
    if (low !== undefined && high !== undefined)
      result.intensity = { kind: 'rpeRange', low, high };
  }
  if (set.load_mode === 'fixed_weight') {
    const rpe = numeric(set.target_rpe);
    const rir = numeric(set.rir_target);
    if (rpe !== undefined) result.intensity = { kind: 'rpe', value: rpe };
    else if (rir !== undefined) result.intensity = { kind: 'rir', value: rir };
  }
  return result;
}
export function intensityText(intensity?: Intensity, inline = false): string {
  if (!intensity) return '';
  switch (intensity.kind) {
    case 'pct':
      return `${intensity.value}%`;
    case 'rpe':
      return `${inline ? '' : 'RPE '}${intensity.value}`;
    case 'rir':
      return `RIR ${intensity.value}`;
    case 'rpeRange':
      return `${inline ? '' : 'RPE '}${intensity.low}–${intensity.high}`;
  }
}
export function hasCoachWeight(p: Prescription): boolean {
  return (
    p.topSetDropKg != null ||
    p.weightKg != null ||
    p.loadMode === 'weight_range' ||
    p.loadMode === 'bodyweight'
  );
}

export function targetIntensityText(p: Prescription, inline = false): string {
  return p.intensity?.kind === 'pct' && hasCoachWeight(p)
    ? percentageAnchorText(p)
    : intensityText(p.intensity, inline);
}

export function percentageAnchorText(
  p: Prescription,
  resolution?: PctAnchorResolution,
): string {
  if (p.intensity?.kind !== 'pct') return '';
  if (p.reference) return intensityText(p.intensity);
  const source =
    resolution?.source === 'unresolved'
      ? p.percentageAnchor
      : (resolution?.source ?? p.percentageAnchor);
  return t(
    source === 'e1rm'
      ? 'student.todayWorkoutTypes.copy015'
      : source === 'top_set'
        ? 'student.todayWorkoutTypes.copy016'
        : 'student.todayWorkoutTypes.copy014',
    [p.intensity.value],
  );
}
export function prescribed(
  p: Prescription,
  resolution?: PctAnchorResolution,
): string {
  const reps = p.failure ? t('loadTypes.failure') :
    p.repsMax == null
      ? `${p.reps}`
      : `${p.reps}${p.loadMode ? '–' : '-'}${p.repsMax}`;
  if (p.reference && p.topSetDropKg != null)
    return `${reps}${p.intensity ? ` · ${targetIntensityText(p)}` : ''} · −${p.topSetDropKg} kg`;
  if (p.topSetDropKg != null)
    return `${reps}${p.intensity ? ` · ${targetIntensityText(p)}` : ''} · ${t('training.allDay.topSetDrop', [p.topSetDropKg])}`;
  if (p.loadMode === 'free_weight' || p.loadMode === 'bodyweight')
    return `${reps}${p.intensity ? ` · ${targetIntensityText(p)}` : ''} · ${t(p.loadMode === 'bodyweight' ? 'loadTypes.bodyweight' : 'loadTypes.freeWeight')}`;
  if (!p.loadMode && p.weightKg !== undefined)
    return `${p.weightKg}kg x ${reps}`;
  if (p.weightRange || p.weightKg !== undefined) {
    const kg = p.weightRange ? `${p.weightRange.low}–${p.weightRange.high}` : p.weightKg;
    return `${kg}kg × ${reps}${p.intensity ? ` @${targetIntensityText(p, true)}` : ''}`;
  }
  if (p.intensity?.kind === 'pct' && resolution) {
    const anchor = percentageAnchorText(p, resolution);
    const display =
      resolution.resolvedKg != null
        ? t('student.todayWorkoutTypes.copy017', [
            resolution.resolvedKg,
            anchor,
          ])
        : resolution.reason === 'topSetNotCompleted' && !p.reference
          ? t('student.todayWorkoutTypes.copy018', [anchor])
          : resolution.reason === 'missingRegisteredOneRM'
            ? anchor
            : intensityText(p.intensity);
    return `${display} × ${reps}`;
  }
  return `${p.intensity ? `${intensityText(p.intensity)} ` : ''}× ${reps}`;
}
export function prescriptionRestRPE(set: PlanSet): number | null {
  const intensity = decodePrescription(set).intensity;
  return intensity?.kind === 'rpe'
    ? intensity.value
    : intensity?.kind === 'rpeRange'
      ? intensity.low
      : null;
}
/** A mixed exercise shows only its count, never its first set as the whole prescription. */
export function prescriptionSummary(
  sets: readonly {
    prescription: Prescription;
    resolution?: PctAnchorResolution;
  }[],
): string {
  const count = t('student.todayWorkoutScreen.copy019', [sets.length]);
  const renderings = new Set(
    sets.map((set) => prescribed(set.prescription, set.resolution)),
  );
  return renderings.size === 1 ? `${[...renderings][0]} · ${count}` : count;
}
