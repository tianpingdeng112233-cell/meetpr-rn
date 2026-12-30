import { requireNativeModule } from 'expo-modules-core';
import { BUILD_TRACK } from '@/config/build-track';
import { fpsBucket } from './fps';
import { operationId, studentAction, studentScope, type StudentContext, type StudentProps } from '@/analytics/student-action';
import type { TrimSelection } from './trim-selection';
import type { VideoUploadRecord } from './model';

export type Delivery = { id:string; owner:string };
type Source = 'camera' | 'album';

// Only the current source is needed. A late read can update its own entry, never a newer selection.
type SourceRate = { owner: string; uri: string; fps: ReturnType<typeof fpsBucket> };
let latestSource: SourceRate | undefined;

export async function preloadDeliveryFps(uri: string) {
  if (BUILD_TRACK !== 'china') return;
  latestSource = undefined;
  try {
    const owner = studentScope();
    if (!owner) return;
    const source: SourceRate = { owner, uri, fps: 'unknown' };
    latestSource = source;
    const video = requireNativeModule<{ sampleFrameRate(uri: string): Promise<number | null> }>('TrainingVideo');
    source.fps = fpsBucket(await video.sampleFrameRate(uri));
  } catch { /* Missing or unreadable metadata leaves the rate unknown. */ }
}

export function beginDelivery(context: StudentContext, source: Source, uri?: string): Delivery | undefined {
  try {
    const id = operationId();
    const owner = studentScope();
    if (!id || !owner) return;
    const fps = latestSource?.owner === owner && latestSource.uri === uri ? latestSource.fps : 'unknown';
    studentAction('delivery', {
      ...context, stage: 'confirm', send_id: id,
      ...(BUILD_TRACK === 'china' ? { source, fps } : {}),
    }, owner);
    return { id, owner };
  } catch { return undefined; }
}

export function deliveryEvent(record: Pick<VideoUploadRecord,'delivery'|'setLogId'|'attachmentId'>,
  stage: Exclude<StudentProps<'delivery'>['stage'], 'confirm'>) {
  if (!record.delivery) return;
  const {id,owner}=record.delivery;
  try {
    studentAction('delivery',{stage,send_id:id,attachment_id:record.attachmentId ?? undefined,set_log_id:record.setLogId ?? undefined},owner);
  } catch { /* Ignore scope failures during recovery as well. */ }
}

const key = (s:TrimSelection) => Math.round(s.startSeconds*1000)+':'+Math.round(s.endSeconds*1000);
export class TrimMetrics {
  private edits = 0;
  private edges = new Set<'start'|'end'>();
  private initial?:TrimSelection;
  private owner=studentScope();
  private id=operationId();
  constructor(private source:'album'|'camera',private context:StudentContext={}) {}
  settle(edge:'start'|'end',start:TrimSelection,end:TrimSelection) {
    if (!this.owner || this.owner !== studentScope() || key(start)===key(end)) return;
    this.initial ??= start;
    this.edges.add(edge);
    this.edits++;
  }
  report(stage:'confirm'|'failed'|'exit', final:TrimSelection) {
    if (!this.owner) return;
    const initial = this.initial ?? final;
    const removed = Math.max(0,Math.round(1000*(initial.endSeconds-initial.startSeconds-final.endSeconds+final.startSeconds)));
    studentAction('trim',{...this.context,operation_id:this.id,source:this.source,stage,count:this.edits,
      edge:this.edges.size===2?'both':this.edges.has('start')?'start':this.edges.has('end')?'end':'none',
      is_reverted:this.edits>0 && key(initial)===key(final),
      removed:removed===0?'none':removed<5000?'lt5':removed<15000?'5_15':removed<30000?'15_30':'gte30'},this.owner);
  }
}
