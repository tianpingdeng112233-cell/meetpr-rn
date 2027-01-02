import { z } from 'zod';
import { type AnalyticsProperties } from './types';
import { createUUID } from './uuid';

const id = z.uuid().optional().catch(undefined);
const count = z.number().int().nonnegative();
const field = z.enum(['weight','reps','rpe','rir','duration','sets','result','other']);
const method = z.enum(['single','exercise','all','partial_all','silent','backfill','unknown']);
const common = z.object({
  plan_day_id:id, plan_exercise_id:id, exercise_id:id, set_id:id, set_log_id:id, set_index:count.optional(),
  operation_id:id, offset_min:z.number().int().optional(),
});
const auth = z.object({ method: z.enum(['phone', 'email']) });
const shapes = {
  login: auth,
  register: auth,
  review: z.object({ plan_day_id: z.uuid(), stage: z.enum(['shown', 'open']), entry: z.enum(['reward', 'dock']) }),
  field_edit: common.extend({ field, source:z.enum(['coach','calculated','student','inherited','restored','copied','unknown']),
    direction:z.enum(['up','down','same','filled','cleared','changed','unknown']), count,
    is_reverted:z.boolean().optional(), is_corrected:z.boolean().optional() }),
  completion: common.extend({method, affected:count}),
  set_result: common.extend({method, outcome:z.enum(['completed','failed','cleared']).optional(), is_corrected:z.boolean().optional()}),
  fill: common.extend({direction:z.enum(['up','down']), affected:count, field:field.optional()}),
  timer: common.extend({stage:z.enum(['guide','open','start','add','subtract','elapsed','stop','workout_end','setting']),
    kind:z.enum(['main','accessory','unknown']).optional(), preset_sec:count.optional(), start_sec:count.optional(),
    delta_sec:count.optional(), setting:z.enum(['duration','sound','vibration']).optional(),is_enabled:z.boolean().optional()}),
  camera: common.extend({stage:z.enum(['open','ready','start','flip','flip_failed','permission','interrupted','failed','exit']),
    lens:z.enum(['front','back']).optional(), duration_ms:count.optional()}),
  trim: common.extend({stage:z.enum(['confirm','exit','failed']),source:z.enum(['camera','album']),
    edge:z.enum(['none','start','end','both']).optional(), count:count.optional(), is_reverted:z.boolean().optional(),
    removed:z.enum(['none','lt5','5_15','15_30','gte30']).optional()}),
  album: z.object({stage:z.enum(['saved','denied','failed'])}),
  delivery: z.discriminatedUnion('stage', [
    common.extend({stage:z.literal('confirm'), send_id:z.uuid(), attachment_id:id,
      source:z.enum(['camera','album']).optional(), fps:z.enum(['30','60','other','unknown']).optional()}),
    common.extend({stage:z.enum(['linked','retry','removed','replaced','failed']), send_id:z.uuid(), attachment_id:id}),
  ]),
  feedback: common.extend({stage:z.enum(['shown','click','opened','failed','visible_2s','marker','displayed','display_failed','dwell']),
    kind:z.enum(['text','video','marker','annotation']),entry:z.enum(['coach','replay']),feedback_id:id,marker_id:id,attachment_id:id,
    open_id:z.uuid(), duration_ms:count.optional()}),
  message: common.extend({stage:z.enum(['shown','open','exit','confirm','accepted','failed','retry','selected','coverage']),
    kind:z.enum(['note','chat','share']), phase:z.enum(['before','during','after','unknown']).optional(), message_id:id, client_id:id,
    visit_id:id,coverage:z.enum(['all','partial','none','no_records','load_failed']).optional(),
    attachment:z.enum(['none','included','pending','failed']).optional(), is_logged:z.boolean().optional(),
    total:count.optional(),visible:count.optional()}),
};

export type StudentContext = z.input<typeof common>;
export type StudentProps<K extends keyof typeof shapes> = z.input<(typeof shapes)[K]>;
type Sink = { scope: () => string | undefined; emit: (props: AnalyticsProperties, occurredAt?:number) => void };
let sink: Sink | undefined;
// Domain modules stay independent of React Native storage, auth and networking.
export function registerStudentTelemetry(next: Sink) { sink = next; }
export function studentScope() { return sink?.scope(); }
export function operationId() { return studentScope() ? createUUID() : undefined; }
export function studentAction<K extends keyof typeof shapes>(action: K, input: StudentProps<K>, ...captured: [] | [owner:string|undefined, occurredAt?:number]) {
  // Explicit undefined means the originating interaction lacked consent.
  const owner = captured.length ? captured[0] : studentScope();
  const occurredAt = captured[1];
  if (!owner || owner !== studentScope()) return;
  try {
    const parsed = shapes[action].safeParse(input);
    if (parsed.success) sink?.emit({action,...Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined))},occurredAt);
  } catch { /* Telemetry never controls a business operation. */ }
}

const shownReviews = new Set<string>();
export function recordReview(dayId: string, entry: 'reward' | 'dock', stage: 'shown' | 'open') {
  const owner = studentScope();
  if (!owner) return;
  if (stage === 'shown') {
    const key = `${owner}:${dayId}:${entry}`;
    if (shownReviews.has(key)) return;
    shownReviews.add(key);
  }
  studentAction('review', { plan_day_id: dayId, entry, stage }, owner);
}
