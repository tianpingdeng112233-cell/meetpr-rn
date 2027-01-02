import { failureAt, orderedPlanSets, recordedReps, repsLabel } from '@/domain/plan/failure-reps';
import { t } from '@/i18n';
import { emptyEffortKind, type EffortKind } from './actual-effort';
import type { PlanSet } from '@/api/domains/plans';
import type { SetLog } from '@/api/domains/sets';
import { decodePrescription, effectiveLoadMode, hasCoachWeight, targetIntensityText } from '@/domain/plan/prescription';
import { metricDisplay, POUNDS_PER_KG } from '@/domain/measurement';
import { prescriptionDifferences } from '@/domain/plan/prescription-result';

type SummaryPart = { text: string; changed: boolean };
export type ExerciseSummarySegment = {
  setsReps: string; failureCount?: number; load: string; effort: string; repsChanged: boolean; short: boolean;
  loadChanged: boolean; effortChanged: boolean; intensityOnly: boolean; loadParts: SummaryPart[];
};
export type ExerciseSummaryActual = Pick<SetLog, 'set_index' | 'weight_kg' | 'reps'> &
  Partial<Pick<SetLog, 'rpe' | 'actual_rir' | 'completed' | 'failed' | 'to_failure'>>;
export type ExerciseSummaryOptions = {
  unit?: 'kg' | 'lb';
  alignRangeSets?: boolean;
  effortKinds?: Readonly<Record<number, EffortKind>>;
  labels?: { bodyweight: string; freeWeight: string; topSet: string; unrecorded: string };
};
type Suggestion = { plan_set_id: string; weight_kg: string };

/** Extra sets inherit only the last prescribed working set's load display. */
export function extraSetsUseBodyweight(sets: readonly PlanSet[]) {
  let last: PlanSet | undefined;
  for (const set of sets) {
    if (set.set_type !== 'warmup' && (!last || set.set_number > last.set_number)) last = set;
  }
  return last != null && effectiveLoadMode(last) === 'bodyweight';
}

function compress(values: string[], changed: boolean[]): SummaryPart[] {
  const runs: { text: string; count: number; changed: boolean }[] = [];
  values.forEach((text, index) => {
    const last = runs.at(-1);
    if (last?.text === text) { last.count++; last.changed ||= changed[index]; }
    else runs.push({ text, count: 1, changed: changed[index] });
  });
  return runs.flatMap((run, index) => [
    ...(index ? [{ text: ' / ', changed: false }] : []),
    { text: `${run.text}${runs.length > 1 && run.count > 1 ? `×${run.count}` : ''}`, changed: run.changed },
  ]);
}

// Keep the full label for accessibility. Allow line breaks between numeric loads.
export function wrapSummaryLoad(text: string) {
  const label = t('loadTypes.bodyweight');
  return text.includes(label) ? text.replaceAll(label, t('loadTypes.bodyweightShort')).replaceAll('/', '/\u200b') : text;
}

function bodyweightLoad(label: string, weights: string[]) {
  const added = new Set(weights.filter(value => value !== '0'));
  if (!added.size) return label;
  return `${label}+${added.size === 1 ? [...added][0] : weights.join('/')}`;
}

/** Ordered segments keep different rep prescriptions paired with their own loads. */
export function summarizeExercise(sets: readonly PlanSet[], logs: readonly ExerciseSummaryActual[], suggestions: readonly Suggestion[], options: ExerciseSummaryOptions = {}): ExerciseSummarySegment[] {
  const labels = options.labels ?? { bodyweight: 'BW', freeWeight: 'Choose', topSet: 'top set', unrecorded: 'Not recorded' };
  const weight = (value: number | string) => options.unit === 'lb' && Number(value) !== 0 ? metricDisplay(String(value), POUNDS_PER_KG) : String(Number(value));
  const ordered = orderedPlanSets(sets);
  const indices = [...new Set([...ordered.map((_, index) => index), ...logs.map(log => log.set_index)])].sort((a, b) => a - b);
  if (!indices.length) return [{ setsReps: '—', load: labels.unrecorded, effort: `${(options.effortKinds?.[0] ?? 'rpe').toUpperCase()} —`, effortChanged: false, repsChanged: false, short: false, loadChanged: false, intensityOnly: false, loadParts: [{ text: labels.unrecorded, changed: false }] }];
  const bodyweightExtras = extraSetsUseBodyweight(ordered);
  const onlyBodyweight = ordered.length > 0 &&
    ordered.every(set => set.set_type !== 'warmup' && effectiveLoadMode(set) === 'bodyweight');
  // Keep the legacy compression for plans without an in-exercise top-set reference.
  const segmented =
    ordered.some((set) => set.top_set_drop_kg != null || set.ref_row_key != null) ||
    (ordered.some((set) => set.pct_anchor === 'top_set') && ordered.some((set) => set.pct_anchor !== 'top_set'));
  const groups: {
    section: string;
    drops: (number | undefined)[];
    align: boolean;
    reps: string; unfilled: boolean;
    loads: string[];
    weightChanges: boolean[];
    efforts: string[];
    effortChanges: boolean[];
    intensityOnly: boolean;
    repsChanged: boolean;
    short: boolean;
    loadChanged: boolean;
  }[] = [];
  for (const index of indices) {
    const set = ordered[index];
    const actual = logs.find(log => log.set_index === index);
    const p = set ? decodePrescription(set) : { reps: actual!.reps };
    // Varying drops share one row when every other prescription field matches.
    const section = segmented ? JSON.stringify({ ...p, topSetDropKg: p.topSetDropKg != null }) : '';
    let reps = `${p.reps}${set?.set_type === 'amrap' ? '+' : p.repsMax == null ? '' : `–${p.repsMax}`}`;
    let effort = p.intensity?.kind === 'pct' && !hasCoachWeight(p) ? '' : targetIntensityText(p);
    let load = p.loadMode === 'free_weight' && p.weightKg == null ? labels.freeWeight
      : p.weightRange ? `${weight(p.weightRange.low)}–${weight(p.weightRange.high)}` : p.weightKg == null ? '' : weight(p.weightKg);
    let intensityOnly = !load || (p.loadMode === 'free_weight' && p.weightKg == null);
    const pendingCalculation =
      (p.topSetDropKg != null || (p.reference && !hasCoachWeight(p))) &&
      actual?.completed === false && !actual.failed && actual.weight_kg == null;
    const drop = p.reference && p.topSetDropKg != null ? Number(weight(p.topSetDropKg)) : p.topSetDropKg;
    if (p.topSetDropKg != null) {
      const resolved = suggestions.find(suggestion => suggestion.plan_set_id === set.id)?.weight_kg;
      load = resolved != null ? weight(resolved)
        : p.reference ? `−${drop}` : t('training.allDay.topSetDrop', [p.topSetDropKg]);
      intensityOnly = resolved == null;
    } else if (p.intensity?.kind === 'pct' && !hasCoachWeight(p)) {
      const resolved = suggestions.find(suggestion => suggestion.plan_set_id === set?.id)?.weight_kg;
      const percentage = `${p.intensity.value}%`;
      load = resolved != null ? weight(resolved)
        : `${percentage}${!p.reference && p.percentageAnchor === 'top_set' ? ` ${labels.topSet}` : ''}`;
      intensityOnly = resolved == null;
    }
    const differences = actual && set ? prescriptionDifferences(actual, set) : null;
    const failure = failureAt(ordered, index, false, actual?.to_failure);
    const short = Boolean(!failure && actual && set && actual.reps < p.reps);
    const repsChanged = differences?.reps != null;
    const bodyweight = set ? p.loadMode === 'bodyweight' && set.set_type !== 'warmup' : bodyweightExtras;
    const weightChanged = !bodyweight && differences?.weight != null;
    const loadChanged = weightChanged || differences?.effort != null;
    if (actual) {
      reps = short ? `${actual.reps}/${p.reps}` : String(actual.reps);
      if (!pendingCalculation) {
        load = actual.weight_kg == null ? '—' : weight(actual.weight_kg);
        intensityOnly = false;
      }
      effort = actual.actual_rir != null ? `RIR ${actual.actual_rir}` : actual.rpe == null ? '' : `RPE ${Number(actual.rpe)}`;
    }
    if (failure) reps = repsLabel(true, actual?.reps ?? 0);
    if (bodyweight || (p.loadMode === 'bodyweight' && (!actual || actual.weight_kg != null))) {
      const kg = Number(actual ? actual.weight_kg : p.weightKg);
      const added = kg > 0 ? weight(kg) : '0';
      load = onlyBodyweight ? added : bodyweightLoad(labels.bodyweight, [added]);
      intensityOnly = false;
    }
    if (!effort) effort = `${emptyEffortKind(set, options.effortKinds?.[index]).toUpperCase()} —`;
    const align = Boolean(options.alignRangeSets && !actual && p.weightRange && p.intensity);
    const last = groups.at(-1);
    if (last?.reps === reps && last.section === section) {
      last.drops.push(drop);
      last.align ||= align;
      last.loads.push(load || '—');
      last.intensityOnly &&= intensityOnly;
      last.weightChanges.push(weightChanged);
      last.efforts.push(effort);
      last.effortChanges.push(differences?.effort != null);
      last.loadChanged ||= loadChanged;
      last.repsChanged ||= repsChanged;
    } else
      groups.push({
        section,
        drops: [drop],
        align,
        reps, unfilled: failure && recordedReps(true, actual?.reps ?? 0) == null,
        loads: [load || '—'],
        weightChanges: [weightChanged],
        efforts: [effort],
        effortChanges: [differences?.effort != null],
        intensityOnly,
        repsChanged,
        short,
        loadChanged,
      });
  }
  return groups.flatMap(group => {
    const varyingDrops = new Set(group.drops).size > 1;
    const parts = onlyBodyweight
      ? [{ text: bodyweightLoad(labels.bodyweight, group.loads), changed: false }]
      : varyingDrops
      ? group.loads.flatMap((load, i) => {
          const drop = group.drops[i];
          // When every load is unresolved, only the first one needs the top-set label.
          const text = group.intensityOnly && i > 0 && drop != null ? `−${drop}` : load;
          return [...(i ? [{ text: '/', changed: false }] : []), { text, changed: group.weightChanges[i] }];
        })
      : compress(group.loads, group.weightChanges).filter((part) => part.text);
    const efforts = group.efforts.map(value => value || '—');
    const uniformEffort = efforts.every(value => value === efforts[0]);
    // Stack the two columns together so independent line wrapping cannot pair different sets.
    if (group.align && (parts.length > 1 || !uniformEffort)) {
      return group.loads.map((load, index) => ({
        ...(index === 0 && group.unfilled ? { failureCount: group.loads.length } : {}),
        setsReps: index === 0 ? `${group.loads.length}×${group.reps}` : '',
        load, loadParts: [{ text: load, changed: group.weightChanges[index] }], effort: efforts[index],
        repsChanged: group.repsChanged, short: group.short, intensityOnly: group.intensityOnly,
        loadChanged: group.weightChanges[index] || group.effortChanges[index],
        effortChanged: group.effortChanges[index],
      }));
    }
    const prefix = ['RPE ', 'RIR '].find(label => efforts.some(value => value.startsWith(label)) && efforts.every(value => value === '—' || value.startsWith(label)));
    const displayedEffort = uniformEffort ? efforts[0] : prefix
      ? prefix + efforts.map(value => value.replace(prefix, '')).join('/')
      : compress(efforts, group.effortChanges).map(part => part.text).join('');
    if (!parts.length) parts.push({ text: '—', changed: false });
    return { ...(group.unfilled ? { failureCount: group.loads.length } : {}), setsReps: `${group.loads.length}×${group.reps}`, load: parts.map(part => part.text).join(''), effort: displayedEffort, loadParts: parts,
      repsChanged: group.repsChanged, short: group.short, loadChanged: group.loadChanged, effortChanged: group.efforts.some(value => !value.endsWith('—')) && group.effortChanges.some(Boolean), intensityOnly: group.intensityOnly };
  });
}
