import { operationId, studentAction, studentScope, type StudentProps } from '@/analytics/student-action';
import type { NumberPadField } from '@/design/number-pad';
import { decodePrescription, hasCoachWeight } from '@/domain/plan/prescription';
import type { WorkoutSetDraft as Row } from './model';

export function rowContext(row: Row) {
  return { plan_day_id:row.exercise.plan_day_id, plan_exercise_id:row.exercise.id, exercise_id:row.exercise.exercise_id,
    set_id:row.planSet.id, set_log_id:row.sourceLog?.id, set_index:row.setIndex, offset_min:-new Date().getTimezoneOffset() };
}

function value(row:Row, field:NumberPadField) {
  const text = field === 'weight' ? row.weightText : field === 'reps' ? row.repsText : row.rpeText;
  return text.trim() === '' ? null : Number(text);
}
function origin(row:Row, field:NumberPadField):StudentProps<'field_edit'>['source'] {
  if (field === 'weight' && row.weightPrefilledFromHistory) return 'inherited';
  if (row.sourceLog) return 'restored';
  if (value(row,field) === null) return 'student';
  if (row.kind) return 'unknown';
  const prescription = decodePrescription(row.planSet);
  const { intensity } = prescription;
  if (field === 'weight') {
    if (hasCoachWeight(prescription)) return 'coach';
    if (intensity?.kind === 'pct' && !row.weightEdited) return 'calculated';
    return 'unknown';
  }
  if (field === 'reps' || intensity?.kind === 'rpe' || intensity?.kind === 'rpeRange' || intensity?.kind === 'rir') return 'coach';
  return 'unknown';
}
type Method = StudentProps<'completion'>['method'];
const priorMethod = (row:Row):Method | undefined => {
  const fill = row.sourceLog?.filled_by ?? row.planSet.filled_by;
  if (fill === 'silent') return 'silent';
  if (fill === 'hold') return 'all';
  if (row.sourceLog?.assumed) return 'backfill';
};
type Initial = { value:number|null; count:number; filled?:boolean; source:StudentProps<'field_edit'>['source'] };

/** Numeric comparisons stay in memory for the current editor. Only direction and counts leave it. */
export class TrainingActions {
  private owner = studentScope();
  private fields = new Map<string, Initial>();
  private origins = new Map<string, Method>();
  private started?: number;
  private saved = false;
  constructor(private readonly start?: () => void) {}
  begin() {
    const owner = studentScope();
    if (!owner) return false;
    if (this.owner !== owner) {
      this.owner = owner; this.started = undefined; this.fields.clear(); this.origins.clear(); this.saved = false;
    }
    if (this.started == null) { this.started = Date.now(); this.start?.(); }
    return true;
  }
  savedDuration() {
    if (this.saved || this.started == null || studentScope() !== this.owner) return;
    this.saved = true;
    return Math.max(0,Date.now()-this.started);
  }
  copied(row:Row) {
    if (!studentScope() || studentScope() !== this.owner) return;
    for (const field of ['weight','reps'] as const) {
      const initial = value(row,field);
      if (initial !== null) this.fields.set(row.stableSetId + ':' + field,{value:initial,count:0,source:'copied'});
    }
  }
  edit(before:Row, after:Row, field:NumberPadField, batch?:string) {
    if (before.stableSetId !== after.stableSetId || (field === 'rpe' || field === 'rir') && before.effortKind !== after.effortKind) return;
    const next = value(after,field);
    if (next === value(before,field) || !this.begin()) return;
    const key = before.stableSetId + ':' + field;
    const baseline = this.fields.get(key) ?? {value:value(before,field),count:0,source:origin(before,field)};
    ++baseline.count; this.fields.set(key,baseline);
    const method = this.origins.get(before.stableSetId) ?? priorMethod(before);
    studentAction('field_edit',{...rowContext(before), field, operation_id:batch ?? operationId(), source:baseline.source, count:baseline.count,
      is_corrected:method === 'all' || method === 'partial_all', is_reverted:(baseline.count>1 || Boolean(baseline.filled)) && next === baseline.value,
      direction: next===baseline.value?'same':next==null?'cleared':baseline.value==null?'filled':next>baseline.value?'up':'down'});
  }
  fill(source:Row,targets:Row[],field:NumberPadField,direction:'up'|'down') {
    if (!this.begin()) return;
    const changed = targets.filter(row=>value(row,field)!==value(source,field) ||
      ((field==='rpe'||field==='rir') && source.effortKind!==row.effortKind));
    const operation_id = operationId();
    for (const row of changed) {
      const update = field === 'weight' ? {weightText:source.weightText}
        : field === 'reps' ? {repsText:source.repsText}
        : {rpeText:source.rpeText,effortKind:source.effortKind};
      this.edit(row,{...row,...update},field,operation_id);
      const key = row.stableSetId + ':' + field;
      const initial = this.fields.get(key) ?? {value:value(row,field),count:0,source:origin(row,field)};
      this.fields.set(key,{...initial,filled:true});
    }
    studentAction('fill',{...rowContext(source),operation_id,field,direction,affected:changed.length});
  }
  // Bind the original consent and credential generation before awaiting business writes.
  prepareResult(method:'single'|'exercise'|'hold') {
    const owner = studentScope();
    if (owner && method !== 'hold') this.begin();
    return (rows:Row[]) => {
      if (!owner || owner !== studentScope()) return;
      if (method === 'hold') this.hold(rows);
      else this.complete(method,rows);
    };
  }
  hold(rows:readonly Row[]) {
    const planned = rows.filter(r=>!r.kind);
    const missing = planned.filter(row=>row.status==='pending');
    this.complete(missing.length<planned.length?'partial_all':'all',missing);
  }
  complete(method:Method, rows:Row[]) {
    if (!this.begin()) return;
    const operation_id=operationId();
    const context = rows[0] && rowContext(rows[0]);
    studentAction('completion',{operation_id,method,affected:rows.length,plan_day_id:context?.plan_day_id,
      plan_exercise_id:method==='exercise'?context?.plan_exercise_id:undefined,offset_min:-new Date().getTimezoneOffset()});
    for (const row of rows) {
      const original = this.origins.get(row.stableSetId) ?? priorMethod(row) ?? method;
      this.origins.set(row.stableSetId,original);
      studentAction('set_result',{...rowContext(row),operation_id,method:original,
        outcome:method!=='single'||row.status==='pending'?'completed':row.status==='complete'?'failed':'cleared',
        is_corrected:method==='single' && (original==='all'||original==='partial_all')});
    }
  }
}
