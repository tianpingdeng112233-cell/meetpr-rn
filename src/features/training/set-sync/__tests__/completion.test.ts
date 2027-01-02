import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { CompletionGate, SetCompletionCoordinator } from '../completion';
import { SetSyncQueue, type SyncStorage } from '../queue';

const flush = async () => { for (let i = 0; i < 80; i++) await Promise.resolve(); };
function setup() {
  const data = new Map<string, string>();
  const storage: SyncStorage = { getItem: async k => data.get(k) ?? null, setItem: async (k, v) => { data.set(k, v); } };
  let send = async () => ({ id: 'server', logged_at: '2026-11-05T12:00:00Z' });
  const queue = new SetSyncQueue('alice', { storage, network: { isOnline: () => true, subscribe: () => () => {} }, send: () => send() });
  const complete = jest.fn(async () => {}); const reward = jest.fn();
  const gate = new CompletionGate('alice', storage, complete);
  let videos = true;
  const flow = new SetCompletionCoordinator(queue, gate, { reward, videosDelivered: () => videos });
  const enqueue = () => queue.enqueue({ stableSetId: 'one', dayId: 'day', exerciseId: 'squat', loggedDate: '2026-11-05', request: { plan_exercise_id: '50000000-0000-4000-8000-000000000000', set_index: 0, weight_kg: '80', reps: 5, completed: true } });
  return { storage, queue, gate, flow, complete, reward, enqueue, send: (fn: typeof send) => { send = fn; }, videos: (value: boolean) => { videos = value; }, stop: () => { flow.reset(); queue.dispose(); } };
}
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

test('successful completion removes the persisted day and later wakes cannot complete it again', async () => {
  const s = setup();
  await s.gate.arm('waiting'); await s.gate.release('waiting');
  await s.flow.begin('day'); await flush();
  expect(JSON.parse((await s.storage.getItem('training.completion-gate.v1.alice'))!)).toEqual({
    waiting: { completed: false, released: true },
  });
  await s.gate.updateConditions('day', { setsSynchronized: true, videosDelivered: true });
  expect(s.complete).toHaveBeenCalledTimes(1);
  await s.gate.forget('day'); await s.gate.arm('day'); await s.gate.release('day');
  await s.gate.updateConditions('day', { setsSynchronized: true, videosDelivered: true });
  expect(s.complete).toHaveBeenCalledTimes(2); s.stop();
});

test('restoring the gate prunes legacy completed days without losing waiting days', async () => {
  const s = setup(); await s.gate.ready;
  await s.storage.setItem('training.completion-gate.v1.alice', JSON.stringify({
    done: { completed: true, released: true }, waiting: { completed: false, released: true },
  }));
  const restored = new CompletionGate('alice', s.storage, s.complete); await restored.ready;
  expect(JSON.parse((await s.storage.getItem('training.completion-gate.v1.alice'))!)).toEqual({
    waiting: { completed: false, released: true },
  });
  expect(restored.pendingDays()).toEqual(['waiting']);
  await restored.updateConditions('done', { setsSynchronized: true, videosDelivered: true });
  expect(s.complete).not.toHaveBeenCalled(); restored.dispose(); s.stop();
});

test('empty queue rewards directly without flashing syncing and completes once', async () => {
  const s = setup(); await s.queue.ready; const states: string[] = []; s.flow.subscribe(() => states.push(s.flow.snapshot()));
  await s.flow.begin('day'); await s.flow.begin('day'); await flush();
  expect(states).not.toContain('syncing'); expect(s.reward).toHaveBeenCalledTimes(1); expect(s.complete).toHaveBeenCalledTimes(1); s.stop();
});

test('pending sets finish before reward and completion', async () => {
  const s = setup(); let finish!: (value: { id: string; logged_at: string }) => void;
  s.send(() => new Promise(resolve => { finish = resolve; })); await s.enqueue();
  void s.flow.begin('day'); await flush(); expect(s.flow.snapshot()).toBe('syncing'); expect(s.reward).not.toHaveBeenCalled();
  finish({ id: 'server', logged_at: '2026-11-05T12:00:00Z' }); await flush();
  expect(s.reward).toHaveBeenCalledTimes(1); expect(s.complete).toHaveBeenCalledTimes(1); s.stop();
});

test('20 seconds fails without reward or completion; late success does not celebrate', async () => {
  const s = setup(); let finish!: (value: { id: string; logged_at: string }) => void;
  s.send(() => new Promise(resolve => { finish = resolve; })); await s.enqueue(); void s.flow.begin('day', false, undefined, { fill_remaining: true }); await flush();
  await jest.advanceTimersByTimeAsync(19_999); expect(s.flow.snapshot()).toBe('syncing');
  await jest.advanceTimersByTimeAsync(1); expect(s.flow.snapshot()).toBe('failed');
  finish({ id: 'server', logged_at: '2026-11-05T12:00:00Z' }); await flush();
  expect(s.reward).not.toHaveBeenCalled(); expect(s.complete).not.toHaveBeenCalled(); s.stop(); s.gate.dispose();
  const restored = new CompletionGate('alice', s.storage, s.complete);
  await restored.updateConditions('day', { setsSynchronized: true, videosDelivered: true });
  expect(s.complete).not.toHaveBeenCalled();
  await restored.release('day');
  await restored.updateConditions('day', { setsSynchronized: true, videosDelivered: true });
  expect(s.complete).toHaveBeenCalledWith('day', { fill_remaining: true });
  restored.dispose();
});

test('4xx fails immediately and retry starts a new 20-second interval', async () => {
  const s = setup(); s.send(async () => { throw { status: 422 }; }); await s.enqueue(); await flush();
  await s.flow.begin('day'); expect(s.flow.snapshot()).toBe('failed');
  s.send(() => new Promise(() => {})); await s.flow.begin('day', true); await flush();
  await jest.advanceTimersByTimeAsync(19_999); expect(s.flow.snapshot()).toBe('syncing');
  await jest.advanceTimersByTimeAsync(1); expect(s.flow.snapshot()).toBe('failed'); expect(s.complete).not.toHaveBeenCalled(); s.stop();
});

test('reset on leaving restores the hold state and suppresses late rewards', async () => {
  const s = setup(); s.send(() => new Promise(() => {})); await s.enqueue(); await s.flow.begin('day');
  s.flow.reset(); expect(s.flow.snapshot()).toBe('idle'); await jest.advanceTimersByTimeAsync(20_000); expect(s.reward).not.toHaveBeenCalled(); s.stop();
});

test('gate waits for both inputs and survives rebuilding; concurrent wakes complete once', async () => {
  const s = setup(); s.videos(false); await s.flow.begin('day'); await flush();
  expect(s.reward).toHaveBeenCalledTimes(1); expect(s.complete).not.toHaveBeenCalled();
  const restored = new CompletionGate('alice', s.storage, s.complete); await restored.ready;
  await restored.updateConditions('day', { setsSynchronized: false, videosDelivered: true }); expect(s.complete).not.toHaveBeenCalled();
  await Promise.all([restored.updateConditions('day', { setsSynchronized: true, videosDelivered: true }), restored.updateConditions('day', { setsSynchronized: true, videosDelivered: true })]);
  expect(s.complete).toHaveBeenCalledTimes(1);
  const again = new CompletionGate('alice', s.storage, s.complete); await again.ready;
  await again.updateConditions('day', { setsSynchronized: true, videosDelivered: true }); expect(s.complete).toHaveBeenCalledTimes(1); s.stop();
});

test('a completion response from a logged-out instance cannot erase new completion intents', async () => {
  const s = setup(); let finish!: () => void;
  const old = new CompletionGate('alice', s.storage, () => new Promise<void>(resolve => { finish = resolve; }));
  await old.arm('day-a'); await old.release('day-a');
  const request = old.updateConditions('day-a', { setsSynchronized: true, videosDelivered: true }); await flush(); old.dispose();
  const fresh = new CompletionGate('alice', s.storage, async () => {}); await fresh.arm('day-b'); await fresh.release('day-b');
  finish(); await request;
  const restored = new CompletionGate('alice', s.storage, async () => {}); await restored.ready;
  expect(restored.pendingDays()).toContain('day-b'); fresh.dispose(); restored.dispose(); s.stop();
});

test('video wait survives restart, stays silent, and completes once after both inputs arrive', async () => {
  const s = setup(); const timeout = jest.fn(async () => {}); const delivered = jest.fn(async () => {});
  let summary = { failed: 1, uploading: 1, done: 1, total: 3, undelivered: 2, delivered: false };
  const videos = { summary: () => summary, timeout, delivered };
  const context = { sets: [{ stableSetId: 'video' }], exerciseIds: ['exercise'], heldAt: Date.now() };
  const first = new CompletionGate('alice', s.storage, s.complete, videos);
  await first.arm('day', context); await first.release('day');
  await first.updateConditions('day', { setsSynchronized: true, videosDelivered: false });
  first.dispose();
  const restored = new CompletionGate('alice', s.storage, s.complete, videos); await restored.ready;
  await restored.updateConditions('day', { setsSynchronized: true, videosDelivered: false });
  await jest.advanceTimersByTimeAsync(30 * 60_000 - 1); expect(timeout).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1); expect(timeout).not.toHaveBeenCalled();
  expect(restored.pendingDays()).toEqual(['day']); expect(s.complete).not.toHaveBeenCalled();
  restored.dispose();
  const again = new CompletionGate('alice', s.storage, s.complete, videos); await again.ready;
  await again.updateConditions('day', { setsSynchronized: true, videosDelivered: false });
  await jest.advanceTimersByTimeAsync(30 * 60_000); expect(timeout).not.toHaveBeenCalled();
  summary = { failed: 0, uploading: 0, done: 3, total: 3, undelivered: 0, delivered: true };
  await again.updateConditions('day', { setsSynchronized: false, videosDelivered: true }); expect(s.complete).not.toHaveBeenCalled();
  await Promise.all([again.updateConditions('day', { setsSynchronized: true, videosDelivered: true }), again.updateConditions('day', { setsSynchronized: true, videosDelivered: true })]);
  expect(s.complete).toHaveBeenCalledTimes(1); expect(delivered).toHaveBeenCalledWith('day', 3);
  expect(again.pendingDays()).toEqual([]); again.dispose(); s.stop();
});

test('retrying a failed completion after adding a video persists the new delivery wait', async () => {
  const s = setup(); await s.gate.arm('day'); await s.gate.release('day');
  await s.gate.arm('day', { heldAt: Date.now(), sets: [{ stableSetId: 'new-video' }], exerciseIds: ['exercise'] });
  const restored = new CompletionGate('alice', s.storage, s.complete); await restored.ready;
  expect(restored.videoIntent('day')?.sets).toEqual([{ stableSetId: 'new-video' }]);
  restored.dispose(); s.stop();
});

test('offline completion after every set and video is in keeps the reward and completes once online (iPhone 12 walkthrough 2026-11-05)', async () => {
  const s = setup(); const delivered = jest.fn(async () => {});
  let online = false;
  const complete = jest.fn(async () => { if (!online) throw new TypeError('Network request failed'); });
  const gate = new CompletionGate('alice', s.storage, complete, { summary: () => undefined as never, delivered });
  const error = jest.fn(); const reward = jest.fn();
  const flow = new SetCompletionCoordinator(s.queue, gate, { reward, error, videosDelivered: () => true });
  await s.queue.ready; await flow.begin('day'); await flush();
  expect(reward).toHaveBeenCalledTimes(1); expect(error).not.toHaveBeenCalled();
  expect(flow.snapshot()).toBe('reward'); expect(gate.awaitingNetwork('day')).toBe(true);
  online = true;
  await gate.updateConditions('day', { setsSynchronized: true, videosDelivered: true });
  expect(complete).toHaveBeenCalledTimes(2); expect(gate.pendingDays()).toEqual([]);
  expect(delivered).toHaveBeenCalledWith('day', 0);
  flow.reset(); gate.dispose(); s.stop();
});

test('a normal online completion without videos sends no completion notice', async () => {
  const s = setup(); const delivered = jest.fn(async () => {});
  const gate = new CompletionGate('alice', s.storage, s.complete, { summary: () => undefined as never, delivered });
  const flow = new SetCompletionCoordinator(s.queue, gate, { reward: jest.fn(), videosDelivered: () => true });
  await s.queue.ready; await flow.begin('day'); await flush();
  expect(s.complete).toHaveBeenCalledTimes(1); expect(delivered).not.toHaveBeenCalled();
  flow.reset(); gate.dispose(); s.stop();
});

test('offline fill survives restart and waits for the queued group before sending its body once', async () => {
  const s = setup();
  jest.spyOn(s.queue, 'isOnline').mockReturnValue(false);
  s.send(async () => new Promise(() => {}));
  await s.enqueue();
  const body = { fill_remaining: true, fill: [{ plan_exercise_id: 'exercise', set_index: 1, weight_kg: '130', reps: 5 }] };
  await s.flow.begin('day', false, undefined, body);
  expect(s.reward).toHaveBeenCalledTimes(1);
  const reopened = new CompletionGate('alice', s.storage, s.complete);
  await reopened.updateConditions('day', { setsSynchronized: false, videosDelivered: true });
  expect(s.complete).not.toHaveBeenCalled();
  await reopened.updateConditions('day', { setsSynchronized: true, videosDelivered: true });
  expect(s.complete).toHaveBeenCalledWith('day', body);
  expect(reopened.pendingDays()).toEqual([]);
  reopened.dispose(); s.stop();
});

test('an explicit offline retry releases the previously unconfirmed hold and survives restart', async () => {
  const s = setup();
  const body = { fill_remaining: true } as const;
  await s.gate.arm('day', undefined, body);
  jest.spyOn(s.queue, 'isOnline').mockReturnValue(false);
  s.videos(false);
  await s.flow.begin('day', true, undefined, body);
  expect(s.reward).toHaveBeenCalledTimes(1);
  expect(s.complete).not.toHaveBeenCalled();
  s.stop(); s.gate.dispose();
  const restored = new CompletionGate('alice', s.storage, s.complete);
  await restored.updateConditions('day', { setsSynchronized: true, videosDelivered: true });
  expect(s.complete).toHaveBeenCalledWith('day', body);
  restored.dispose();
});

test('only a newly persisted completion attributes groups, never preparation failure or retry', async () => {
  const s=setup();
  await s.queue.ready;
  const mark=jest.fn();
  const flow=new SetCompletionCoordinator(s.queue,s.gate,{reward:()=>{},videosDelivered:()=>true,
    prepareVideos:async()=>{throw Error('not prepared');}});
  await flow.begin('day',false,undefined,undefined,false,mark);
  expect(mark).not.toHaveBeenCalled();
  s.send(()=>new Promise(()=>{}));
  await s.enqueue();
  await s.flow.begin('day',false,undefined,undefined,false,mark);
  expect(mark).toHaveBeenCalledTimes(1);
  s.flow.reset();
  await s.flow.begin('day',true,undefined,undefined,false,mark);
  expect(mark).toHaveBeenCalledTimes(1);
  s.stop();
});

test('failed completion storage leaves the next successful hold eligible for one observation',async()=>{
  const s=setup();
  await Promise.all([s.queue.ready,s.gate.ready]);
  const saved=jest.fn();
  const write=jest.spyOn(s.storage,'setItem').mockRejectedValueOnce(new Error('disk full'));
  try {
    await expect(s.flow.begin('day',false,undefined,undefined,false,saved)).rejects.toThrow('disk full');
    expect(saved).not.toHaveBeenCalled();
    await s.flow.begin('day',true,undefined,undefined,false,saved);
    expect(saved).toHaveBeenCalledTimes(1);
  } finally { write.mockRestore(); s.stop(); }
});

test('leaving while the first write is still saving never brings the syncing state back', async () => {
  const s = setup();
  s.send(() => new Promise(() => {}));
  await s.enqueue();
  await flush();
  // Leave the day while the finish itself is being written to disk.
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const write = s.storage.setItem;
  s.storage.setItem = async (key, value) => { if (key.includes('completion-gate')) await wait; return write(key, value); };
  const begun = s.flow.begin('day');
  await flush();
  s.flow.reset();
  const states: string[] = [];
  s.flow.subscribe(() => states.push(s.flow.snapshot()));
  release();
  await begun; await flush();
  expect(states).not.toContain('syncing');
  expect(s.flow.snapshot()).toBe('idle');
  s.stop();
});

test('135 a failed Do later hold survives offline retry, video delivery and a restart without a fill', async () => {
  const s = setup();
  s.send(async () => { throw { status: 422 }; });
  await s.enqueue(); await flush();
  await s.flow.begin('day', false, undefined, undefined, false, undefined, 'later');
  expect(s.flow.snapshot()).toBe('failed');
  expect(s.gate.intent('day')).toBeUndefined();
  expect(s.gate.retryMode('day')).toBe('later');
  jest.spyOn(s.queue, 'isOnline').mockReturnValue(false);
  s.videos(false);
  await s.flow.begin('day', true, { sets: [{ stableSetId: 'one' }], exerciseIds: ['squat'] });
  expect(s.reward).toHaveBeenCalledTimes(1);
  s.stop(); s.gate.dispose();
  const restored = new CompletionGate('alice', s.storage, s.complete);
  await restored.ready;
  expect(restored.intent('day')).toMatchObject({ mode: 'later', startedAt: expect.any(String) });
  expect(restored.videoIntent('day')?.sets).toEqual([{ stableSetId: 'one' }]);
  await restored.updateConditions('day', { setsSynchronized: true, videosDelivered: false });
  expect(s.complete).not.toHaveBeenCalled();
  await Promise.all([1, 2].map(() => restored.updateConditions('day', { setsSynchronized: true, videosDelivered: true })));
  expect(s.complete).toHaveBeenCalledTimes(1);
  expect(s.complete).toHaveBeenCalledWith('day');
  restored.dispose();
});

test('150 leaving during video preparation still sends an immediate finish without showing the reward', async () => {
  const s = setup();
  let release!: () => void;
  const preparing = new Promise<void>(resolve => { release = resolve; });
  const flow = new SetCompletionCoordinator(s.queue, s.gate, {
    prepareVideos: () => preparing, videosDelivered: () => true, reward: s.reward,
  });
  await s.queue.ready;
  const saving = flow.begin('day', false, undefined, undefined, true);
  await flush();
  flow.reset();
  release();
  await saving;
  expect(s.complete).toHaveBeenCalledTimes(1);
  expect(s.reward).not.toHaveBeenCalled();
  expect(flow.snapshot()).toBe('idle');
  s.stop();
});
