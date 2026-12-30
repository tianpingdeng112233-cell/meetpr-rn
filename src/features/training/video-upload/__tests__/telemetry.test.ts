import {afterEach,expect,jest,test} from '@jest/globals';
import { registerStudentTelemetry } from '@/analytics/student-action';
import type { AnalyticsProperties } from '@/analytics/types';
import { createTrimSelection,moveTrimEnd,moveTrimStart } from '../trim-selection';
import { TrimMetrics, beginDelivery, preloadDeliveryFps, deliveryEvent } from '../telemetry';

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
  expect(beginDelivery({}, 'album')).toBeUndefined();
  owner='student:1';
  const delivery=beginDelivery({}, 'album');
  const setLogId='10000000-0000-4000-8000-000000000001';
  const attachmentId='10000000-0000-4000-8000-000000000002';
  deliveryEvent({delivery,setLogId,attachmentId},'linked');
  owner='student:2';
  deliveryEvent({delivery,setLogId,attachmentId},'retry');
  expect(events.map(e=>[e.stage,e.send_id])).toEqual([['confirm',delivery?.id],['linked',delivery?.id]]);
  expect(events[1]).toMatchObject({attachment_id:attachmentId,set_log_id:setLogId});
});

const mockRate = jest.fn<(uri: string) => Promise<number | null>>();
const mockTrack = { value: 'global' };
jest.mock('@/config/build-track', () => ({ get BUILD_TRACK() { return mockTrack.value; } }));
jest.mock('expo-modules-core', () => ({
  ...jest.requireActual<typeof import('expo-modules-core')>('expo-modules-core'),
  requireNativeModule: (name: string) => name === 'TrainingVideo' ? { sampleFrameRate: mockRate }
    : jest.requireActual<typeof import('expo-modules-core')>('expo-modules-core').requireNativeModule(name),
}));
afterEach(() => {
  mockRate.mockReset();
  mockTrack.value = 'global';
});

test.each([['camera', 59.94, '60'], ['album', 29.97, '30']] satisfies ['camera' | 'album', number, string][])(
  'CN reads the original %s track before the tap and only enriches confirm', async (source, rate, fps) => {
    mockTrack.value = 'china';
    const events: AnalyticsProperties[] = [];
    registerStudentTelemetry({ scope: () => 'owner', emit: p => events.push(p) });
    mockRate.mockResolvedValue(rate);
    const uri = 'file:///original.mp4';
    await preloadDeliveryFps(uri);
    expect(mockRate).toHaveBeenCalledWith(uri);
    expect(events).toEqual([]);
    const delivery = beginDelivery({ set_index: 2 }, source, uri)!;
    expect(delivery).toStrictEqual({ id: expect.any(String), owner: 'owner' });
    const send_id = delivery.id;
    expect(events).toStrictEqual([{ action: 'delivery', stage: 'confirm', set_index: 2, send_id, source, fps }]);
    for (const stage of ['linked', 'retry', 'failed', 'removed', 'replaced'] as const) {
      deliveryEvent({ delivery, setLogId: null, attachmentId: null }, stage);
      expect(events.at(-1)).toStrictEqual({ action: 'delivery', stage, send_id });
    }
  });

test('Global confirms immediately with the previous fields and never reads fps', async () => {
  const events: AnalyticsProperties[] = [];
  registerStudentTelemetry({ scope: () => 'owner', emit: p => events.push(p) });
  const uri = 'file:///camera.mp4';
  await preloadDeliveryFps(uri);
  beginDelivery({ set_index: 1, offset_min: -60 }, 'camera', uri);
  expect(events).toStrictEqual([{ action: 'delivery', stage: 'confirm', set_index: 1, offset_min: -60, send_id: expect.any(String) }]);
  expect(mockRate).not.toHaveBeenCalled();
});

test('CN confirms synchronously without a cached rate and never sends a late correction', async () => {
  mockTrack.value = 'china';
  const events: AnalyticsProperties[] = [];
  registerStudentTelemetry({ scope: () => 'owner', emit: p => events.push(p) });
  let resolve!: (rate: number) => void;
  mockRate.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const loading = preloadDeliveryFps('file:///slow.mp4');
  beginDelivery({}, 'camera', 'file:///slow.mp4');
  expect(events).toMatchObject([{ stage: 'confirm', source: 'camera', fps: 'unknown' }]);
  resolve(60);
  await loading;
  expect(events).toHaveLength(1);
  beginDelivery({}, 'album', 'file:///other.mp4');
  mockRate.mockRejectedValueOnce(new Error());
  await preloadDeliveryFps('file:///bad.mp4');
  beginDelivery({}, 'album', 'file:///bad.mp4');
  expect(events.map(e => e.fps)).toEqual(['unknown', 'unknown', 'unknown']);
});

test('CN skips unconsented reads, isolates accounts and tolerates telemetry exceptions', async () => {
  mockTrack.value = 'china';
  let owner: string | undefined;
  const emit = jest.fn(() => { throw new Error(); });
  registerStudentTelemetry({ scope: () => owner, emit });
  const uri = 'file:///picked.mp4';
  await preloadDeliveryFps(uri);
  expect(beginDelivery({}, 'camera')).toBeUndefined();
  expect(mockRate).not.toHaveBeenCalled();
  owner = 'one';
  mockRate.mockResolvedValue(60);
  await preloadDeliveryFps(uri);
  owner = 'two';
  expect(emit).not.toHaveBeenCalled();
  expect(beginDelivery({}, 'album', uri)).toMatchObject({ owner });
  expect(emit).toHaveBeenCalledWith(expect.objectContaining({ fps: 'unknown' }), undefined);
  registerStudentTelemetry({ scope: () => { throw new Error(); }, emit });
  await preloadDeliveryFps(uri);
  expect(beginDelivery({}, 'camera')).toBeUndefined();
});
