import {expect,test} from '@jest/globals';
import { registerStudentTelemetry } from '@/analytics/student-action';
import type { AnalyticsProperties } from '@/analytics/types';
import { createTrimSelection,moveTrimEnd,moveTrimStart } from '../trim-selection';
import { TrimMetrics, beginDelivery, deliveryEvent } from '../telemetry';

test('a limit-induced second handle move is one gesture, and restoring the initial selection is explicit', () => {
  const events: AnalyticsProperties[] = [];
  registerStudentTelemetry({scope:()=> 'owner',emit:p=>events.push(p)});
  const initial = createTrimSelection(180,120);
  const metrics = new TrimMetrics('album');
  const moved = moveTrimEnd(initial,150);
  metrics.settle('end',initial,moved);
  metrics.settle('start',moved,moveTrimStart(moved,0));
  metrics.report('confirm',initial);
  expect(events).toMatchObject([{action:'trim',count:2,edge:'both',is_reverted:true,removed:'none'}]);
});
test('resume links the same send and a new login never receives the old operation', () => {
  const events: AnalyticsProperties[] = [];
  let owner:string|undefined;
  registerStudentTelemetry({scope:()=> owner,emit:p=>events.push(p)});
  expect(beginDelivery({})).toBeUndefined();
  owner='student:1';
  const delivery=beginDelivery({});
  const setLogId='10000000-0000-4000-8000-000000000001';
  const attachmentId='10000000-0000-4000-8000-000000000002';
  deliveryEvent({delivery,setLogId,attachmentId},'linked');
  owner='student:2';
  deliveryEvent({delivery,setLogId,attachmentId},'retry');
  expect(events.map(e=>[e.stage,e.send_id])).toEqual([['confirm',delivery?.id],['linked',delivery?.id]]);
  expect(events[1]).toMatchObject({attachment_id:attachmentId,set_log_id:setLogId});
});
