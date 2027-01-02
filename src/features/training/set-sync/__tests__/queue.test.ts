import { ApiError } from '@/api/client';
import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { SetSyncQueue, type PendingSet, type SyncStorage } from '../queue';
import { overlaySetLogs } from '../overlay';

const request = { plan_exercise_id: '50000000-0000-4000-8000-000000000000', set_index: 0, weight_kg: '80', reps: 5, rpe: '8', completed: true };
const input = (stableSetId = 'one', dayId = 'day') => ({ stableSetId, dayId, exerciseId: 'squat', request, loggedDate: '2026-11-05' });
const flush = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); };
function setup() {
  const data = new Map<string, string>();
  const storage: SyncStorage = { getItem: async key => data.get(key) ?? null, setItem: async (key, value) => { data.set(key, value); } };
  let online = true;
  const listeners = new Set<() => void>();
  const network = { isOnline: () => online, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
  const send = jest.fn(async (entry: PendingSet) => ({ id: `server-${entry.stableSetId}`, logged_at: '2026-11-05T12:00:00Z' }));
  const queues: SetSyncQueue[] = [];
  const create = (user = 'alice', onSaved?:(entry:PendingSet)=>void) => { const q = new SetSyncQueue(user, { storage, send, network, onSaved }); queues.push(q); return q; };
  return { storage, send, create, offline: () => { online = false; }, reconnect: () => { online = true; listeners.forEach(fn => fn()); }, stop: () => queues.forEach(q => q.dispose()) };
}
beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date('2026-11-05T12:00:00Z')); });
afterEach(() => { jest.useRealTimers(); });

test.each(['2026-11-05T12:00:00Z', '2026-11-05T13:00:00Z'])('server snapshot at %s retires its receipt durably without changing the overlay', async loggedAt => {
  const s = setup(); const q = s.create(); await q.ready;
  await q.enqueue(input()); await flush();
  const receipt = q.snapshot().confirmed.one;
  const server = [{ ...receipt.log, logged_at: loggedAt }];
  const before = overlaySetLogs(server, q.snapshot());
  await q.reconcileServerLogs(server);
  expect(q.snapshot().confirmed).toEqual({});
  expect(overlaySetLogs(server, q.snapshot())).toEqual(before);
  q.dispose(); const restored = s.create(); await restored.ready;
  expect(restored.snapshot().confirmed).toEqual({}); s.stop();
});

test('stale and unrelated snapshots retain receipts, including deletion protection', async () => {
  const s = setup(); const q = s.create(); await q.ready;
  await q.enqueue(input()); await flush();
  const log = q.snapshot().confirmed.one.log;
  await q.reconcileServerLogs([{ ...log, logged_at: '2026-11-05T11:00:00Z', weight_kg: '60' }]);
  await q.reconcileServerLogs([{ ...log, id: 'other', plan_exercise_id: 'other' }]);
  expect(overlaySetLogs([], q.snapshot())).toEqual([log]);
  await q.remove({ stableSetId: 'one', dayId: 'day', log }); await flush();
  await q.reconcileServerLogs([log]);
  expect(q.snapshot().confirmed.one.remove).toBe(true);
  expect(overlaySetLogs([log], q.snapshot())).toEqual([]); s.stop();
});

test.each(['restore', 'refresh', 'wake'])('receipts older than 14 calendar days are pruned on %s, retaining the boundary and pending writes', async trigger => {
  jest.setSystemTime(new Date('2026-11-04T12:00:00'));
  const s = setup(); let q = s.create(); await q.ready;
  await q.enqueue({ ...input('expired'), loggedDate: '2026-10-21' });
  await q.enqueue({ ...input('boundary'), loggedDate: '2026-10-22', request: { ...request, set_index: 1 } }); await flush();
  const server = Object.values(q.snapshot().confirmed).map(entry => entry.log);
  s.offline();
  await q.enqueue({ ...input('unsent'), loggedDate: '2026-10-01', request: { ...request, set_index: 2 } });
  const before = overlaySetLogs(server, q.snapshot()).sort((a, b) => a.set_index - b.set_index);
  // The records were retained while still within the window; time then advances.
  jest.setSystemTime(new Date('2026-11-05T12:00:00'));
  if (trigger === 'restore') { q.dispose(); q = s.create(); await q.ready; }
  if (trigger === 'refresh') await q.reconcileServerLogs([]);
  if (trigger === 'wake') { await q.sendNow(); await flush(); }
  expect(Object.keys(q.snapshot().confirmed)).toEqual(['boundary']);
  expect(q.pending()).toHaveLength(1);
  const after = overlaySetLogs(server, q.snapshot()).sort((a, b) => a.set_index - b.set_index);
  expect(after).toEqual(before);
  expect(Object.keys(JSON.parse((await s.storage.getItem('training.set-sync.v1.alice'))!).confirmed)).toEqual(['boundary']);
  q.dispose(); const restored = s.create(); await restored.ready;
  expect(Object.keys(restored.snapshot().confirmed)).toEqual(['boundary']); s.stop();
});

test('a snapshot arriving during confirmation storage cannot strand a video waiting for the server id', async () => {
  const s = setup();
  let finishSend!: (value: { id: string; logged_at: string }) => void;
  s.send.mockImplementationOnce(() => new Promise(resolve => { finishSend = resolve; }));
  const q = s.create(); await q.ready; await q.enqueue(input()); await flush();
  let received: string | undefined;
  const waiting = q.waitForSet('one').then(id => { received = id; }, () => {});
  const write = s.storage.setItem;
  let finishWrite!: () => void;
  let blocked = false;
  s.storage.setItem = async (key, value) => {
    if (!blocked && JSON.parse(value).confirmed.one) {
      blocked = true;
      await new Promise<void>(resolve => { finishWrite = resolve; });
    }
    await write(key, value);
  };
  finishSend({ id: 'server-one', logged_at: '2026-11-05T12:00:00Z' }); await flush();
  expect(blocked).toBe(true);
  const pruning = q.reconcileServerLogs([q.snapshot().confirmed.one.log]); await flush();
  finishWrite(); await pruning; await flush();
  const result = received;
  s.stop(); await waiting;
  expect(result).toBe('server-one');
});

test('sends in order and keeps other rows local while the first request hangs', async () => {
  const s = setup(); let finish!: (value: { id: string; logged_at: string }) => void;
  s.send.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const q = s.create(); await q.ready;
  await q.enqueue(input()); await q.enqueue(input('two')); await flush();
  expect(q.pending()).toHaveLength(2); expect(s.send).toHaveBeenCalledTimes(1);
  finish({ id: 'first', logged_at: '2026-11-05T12:00:00Z' }); await flush();
  expect(s.send.mock.calls.map(([entry]) => entry.stableSetId)).toEqual(['one', 'two']);
  expect(q.pending()).toHaveLength(0); s.stop();
});

test('retries transport errors without rolling back and network recovery bypasses backoff', async () => {
  const s = setup(); s.send.mockRejectedValueOnce(new Error('offline'));
  const q = s.create(); await q.ready; await q.enqueue(input()); await flush();
  expect(overlaySetLogs([], q.snapshot()).map(log => log.completed)).toEqual([true]);
  expect(s.send).toHaveBeenCalledTimes(1);
  s.reconnect(); await flush(); expect(s.send).toHaveBeenCalledTimes(2); expect(q.pending()).toHaveLength(0); s.stop();
});

test('same set finishes with the latest values after check, edit and uncheck', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready;
  await q.enqueue(input()); await q.enqueue({ ...input(), request: { ...request, weight_kg: '90' } });
  await q.enqueue({ ...input(), request: { ...request, weight_kg: '90', completed: false } });
  s.reconnect(); await flush();
  expect(s.send.mock.calls.at(-1)?.[0].request).toMatchObject({ weight_kg: '90', completed: false }); s.stop();
});

test('4xx stops retries, remains visible locally, and explicit retry resends', async () => {
  const s = setup(); s.send.mockRejectedValueOnce({ status: 422 }); const q = s.create(); await q.ready;
  await q.enqueue(input()); await flush(); expect(q.pending()[0].status).toBe('failed');
  await jest.advanceTimersByTimeAsync(120_000); s.reconnect(); await flush(); expect(s.send).toHaveBeenCalledTimes(1);
  q.sendNow('day', true); await flush(); expect(q.pending()).toHaveLength(0); s.stop();
});

test('sendNow prioritizes its day ahead of an older backed-off day', async () => {
  const s = setup(); s.send.mockRejectedValueOnce(new Error('timeout')); const q = s.create(); await q.ready;
  await q.enqueue(input('old', 'old-day')); await flush(); await q.enqueue(input('today')); await flush();
  q.sendNow('day'); await flush(); expect(s.send.mock.calls[1][0].stableSetId).toBe('today'); s.stop();
});

test('storage rebuild preserves pending edits and isolates accounts', async () => {
  const s = setup(); s.offline(); const first = s.create(); await first.ready; await first.enqueue(input()); first.dispose();
  const bob = s.create('bob'); await bob.ready; expect(bob.pending()).toEqual([]);
  const restored = s.create(); await restored.ready; expect(restored.pending()).toHaveLength(1);
  expect(overlaySetLogs([], restored.snapshot())[0]).toMatchObject({ completed: true, student_id: 'alice' });
  s.reconnect(); await flush(); expect(s.send).toHaveBeenCalledTimes(1); s.stop();
});

test('overlay keeps check, changed numbers and uncheck across stale refreshes; delete stays deleted', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready;
  await q.enqueue(input()); const stale = overlaySetLogs([], q.snapshot());
  await q.enqueue({ ...input(), request: { ...request, weight_kg: '95', reps: 3, completed: false } });
  expect(overlaySetLogs(stale, q.snapshot())).toMatchObject([{ weight_kg: '95', reps: 3, completed: false }]);
  await q.remove({ stableSetId: 'one', dayId: 'day', log: stale[0] });
  expect(overlaySetLogs(stale, q.snapshot())).toEqual([]);
  s.reconnect(); await flush(); expect(q.pending()).toHaveLength(0); s.stop();
});

test('408 and 5xx retry automatically with exponential backoff', async () => {
  const s = setup(); s.send.mockRejectedValueOnce({ status: 408 }).mockRejectedValueOnce({ status: 503 });
  const q = s.create(); await q.ready; await q.enqueue(input()); await flush();
  await jest.advanceTimersByTimeAsync(1000); expect(s.send).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(1999); expect(s.send).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(1); expect(s.send).toHaveBeenCalledTimes(3); s.stop();
});

test('new extra rows survive restart before their first completed entry and can be removed locally', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready;
  const draft = { stableSetId: 'extra', kind: 'extra', exercise: { plan_day_id: 'day' } } as import('../../model').WorkoutSetDraft;
  await q.saveDraft(draft); q.dispose();
  const restored = s.create(); await restored.ready; expect(restored.snapshot().drafts?.extra).toMatchObject({ stableSetId: 'extra' });
  await restored.discardDraft('extra'); expect(restored.snapshot().drafts?.extra).toBeUndefined(); s.stop();
});

test('recording an extra row retires its redundant draft durably without losing the pending set', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready;
  const draft = { stableSetId: 'extra', kind: 'extra', exercise: { plan_day_id: 'day' } } as import('../../model').WorkoutSetDraft;
  await q.saveDraft(draft);
  await q.enqueue(input('extra'));
  expect(q.snapshot().drafts?.extra).toBeUndefined();
  q.dispose(); const restored = s.create(); await restored.ready;
  expect(restored.snapshot().drafts?.extra).toBeUndefined();
  expect(overlaySetLogs([], restored.snapshot())).toMatchObject([{ completed: true }]);
  s.reconnect(); await flush();
  await restored.reconcileServerLogs([restored.snapshot().confirmed.extra.log]);
  expect(restored.snapshot().drafts?.extra).toBeUndefined(); s.stop();
});

test('restoring an older outbox removes recorded drafts but preserves unfilled rows', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready;
  await q.enqueue(input('recorded'));
  const draft = { stableSetId: 'recorded', kind: 'extra', exercise: { plan_day_id: 'day' } } as import('../../model').WorkoutSetDraft;
  await q.saveDraft(draft);
  await q.saveDraft({ ...draft, stableSetId: 'unfilled' });
  q.dispose(); const restored = s.create(); await restored.ready;
  expect(Object.keys(restored.snapshot().drafts ?? {})).toEqual(['unfilled']);
  expect(restored.pending()).toHaveLength(1); s.stop();
});

test('a new unfilled row reusing a deleted slot survives restart and stale server reconciliation', async () => {
  const s = setup(); const q = s.create(); await q.ready;
  await q.enqueue(input('extra')); await flush();
  const log = q.snapshot().confirmed.extra.log;
  await q.remove({ stableSetId: 'extra', dayId: 'day', log }); await flush();
  await q.discardDraft('extra');
  const draft = { stableSetId: 'extra', kind: 'extra', setIndex: 0, exercise: { id: request.plan_exercise_id, plan_day_id: 'day' } } as import('../../model').WorkoutSetDraft;
  await q.saveDraft(draft);
  q.dispose(); const restored = s.create(); await restored.ready;
  expect(restored.snapshot().drafts?.extra).toEqual(draft);
  await restored.reconcileServerLogs([log]);
  expect(restored.snapshot().drafts?.extra).toEqual(draft); s.stop();
});

test('a converted set keeps the allocated added index when an edit was already queued', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready;
  // Inject the sender boundary, including its durable identity rewrite.
  s.send.mockImplementationOnce(async (entry, ...args: unknown[]) => {
    const replace = args[0] as (request: typeof entry.request) => Promise<void>;
    await replace({ exercise_id: 'squat', plan_day_id: 'day', logged_date: '2026-11-05', set_index: 4, weight_kg: '80', reps: 5, completed: true });
    return { id: 'converted', logged_at: '2026-11-05T12:00:00Z' };
  });
  await q.enqueue(input()); await q.enqueue({ ...input(), request: { ...request, weight_kg: '90' } }); s.reconnect(); await flush();
  expect(s.send.mock.calls[1][0].request).toMatchObject({ exercise_id: 'squat', set_index: 4, weight_kg: '90' });
  expect(s.send.mock.calls[1][0].request).not.toHaveProperty('plan_exercise_id'); s.stop();
});

test('foreground sendNow during hydration cannot overwrite a stored outbox', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready; await q.enqueue(input()); q.dispose();
  let finish!: (value: string | null) => void;
  const key = 'training.set-sync.v1.alice'; const raw = await s.storage.getItem(key);
  const restored = new SetSyncQueue('alice', { storage: { ...s.storage, getItem: () => new Promise(resolve => { finish = resolve; }) }, send: s.send, network: { isOnline: () => false, subscribe: () => () => {} } });
  void restored.sendNow(); await flush(); expect(await s.storage.getItem(key)).toBe(raw);
  finish(raw); await restored.ready; await flush(); expect(restored.pending()).toHaveLength(1); restored.dispose(); s.stop();
});

test('leaving an account releases video waiters while retaining its pending set', async () => {
  const s = setup(); s.offline(); const q = s.create(); await q.ready; await q.enqueue(input());
  const waiting = q.waitForSet('one'); await flush();
  const outcome = expect(waiting).rejects.toThrow('Set sync stopped'); q.dispose(); await outcome;
  expect(q.pending()).toHaveLength(1); s.stop();
});

test('an old account response cannot overwrite a newly logged-in account outbox', async () => {
  const s = setup(); let finish!: (value: { id: string; logged_at: string }) => void;
  s.send.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const old = s.create(); await old.ready; await old.enqueue(input()); await flush(); old.dispose();
  s.offline(); const fresh = s.create(); await fresh.ready; await fresh.enqueue(input('new-set'));
  finish({ id: 'old-server', logged_at: '2026-11-05T12:00:00Z' }); await flush();
  fresh.dispose(); const restored = s.create(); await restored.ready;
  expect(restored.pending().map(entry => entry.stableSetId)).toEqual(['one', 'new-set']); s.stop();
});

test('112 offline warm-ups survive restart and reconnect with their marker and original identity', async () => {
  const s = setup(); s.offline(); let q = s.create(); await q.ready;
  await q.enqueue({ ...input('warmup'), request: { ...request, set_index: 3, is_warmup: true } });
  await q.enqueue({ ...input('extra'), request: { ...request, set_index: 4 } });
  q.dispose(); q = s.create(); await q.ready;
  expect(overlaySetLogs([], q.snapshot()).map(log => [log.set_index, log.is_warmup])).toEqual([[3, true], [4, false]]);
  s.reconnect(); await flush();
  expect(s.send.mock.calls.map(([entry]) => [entry.request?.set_index, entry.request?.is_warmup])).toEqual([[3, true], [4, undefined]]);
  expect(q.pending()).toHaveLength(0); s.stop();
});

test('112 repair 1: original weights remain account/date scoped and deletion clears their provenance', async () => {
  const s = setup(); const q = s.create(); await q.ready;
  await q.rememberOriginalWeight('one', '2026-11-05', '60');
  await q.rememberOriginalWeight('one', '2026-11-05', '70');
  const restored = s.create(); await restored.ready;
  expect(restored.snapshot().originalWeights?.one).toEqual({ weightText: '60', loggedDate: '2026-11-05' });
  const other = s.create('bob'); await other.ready;
  expect(other.snapshot().originalWeights?.one).toBeUndefined();
  await restored.rememberOriginalWeight('one', '2026-11-06', '80');
  expect(restored.snapshot().originalWeights?.one).toEqual({ weightText: '80', loggedDate: '2026-11-06' });
  await restored.discardDraft('one');
  const afterDelete = s.create(); await afterDelete.ready;
  expect(afterDelete.snapshot().originalWeights?.one).toBeUndefined();
  s.stop();
});

test.each(['SET_HAS_COACH_FEEDBACK', 'SET_HAS_ATTACHMENT', 'SET_NOT_STUDENT_ADDED'] as const)('a queued extra rejected with %s survives restart and accepts later edits', async code => {
  const s = setup(); const q = s.create();
  await q.enqueue(input('extra')); await flush();
  const log = q.snapshot().confirmed.extra.log;
  await q.reconcileServerLogs([log]);
  s.send.mockRejectedValueOnce(new ApiError('backend', code, { status: 409, code }));
  await q.remove({ stableSetId: 'extra', dayId: 'day', log }); await flush();
  expect(q.pending()).toEqual([]);
  q.dispose(); const restored = s.create(); await restored.ready;
  expect(overlaySetLogs([], restored.snapshot())).toEqual([log]);
  await restored.enqueue({ ...input('extra'), request: { ...request, weight_kg: '91' } }); await flush();
  expect(overlaySetLogs([log], restored.snapshot())).toMatchObject([{ weight_kg: '91' }]);
  s.stop();
});

test('an unknown failed delete stays queued until retry confirms the outcome', async () => {
  const s = setup(); const q = s.create();
  await q.enqueue(input('extra')); await flush();
  const log = q.snapshot().confirmed.extra.log;
  s.send.mockRejectedValueOnce({ status: 409 });
  await q.remove({ stableSetId: 'extra', dayId: 'day', log }); await flush(); q.dispose();
  const restored = s.create(); await restored.ready;
  expect(restored.pending()).toMatchObject([{ status: 'failed', remove: true }]);
  await restored.sendNow('day', true); await flush();
  expect(restored.pending()).toEqual([]);
  expect(overlaySetLogs([log], restored.snapshot())).toEqual([]); s.stop();
});

test('a newly mistyped weight cannot enter the outbox or displace the last valid edit', async () => {
  const s = setup(); s.offline(); const queue = s.create();
  await queue.enqueue(input());
  await expect(queue.enqueue({ ...input(), request: { ...request, weight_kg: '10000' } })).rejects.toThrow();
  expect(queue.pending().map(row => row.log.weight_kg)).toEqual(['80']);
  s.stop();
});

test.each([true, false])('upgrade isolates an invalid weight until corrected (edited before upgrade: %s)', async corrected => {
  const s = setup(); s.offline(); const old = s.create();
  await old.enqueue(input());
  if (corrected) await old.enqueue({ ...input(), request: { ...request, weight_kg: '100' } });
  await old.enqueue({ ...input('other'), request: { ...request, set_index: 1, weight_kg: '55' } });
  const [first, ...rest] = old.pending();
  old.dispose();
  const invalid = { ...first, request: { ...first.request, weight_kg: '10000' }, log: { ...first.log, weight_kg: '10000' } };
  await s.storage.setItem('training.set-sync.v1.alice', JSON.stringify({ pending: [invalid, ...rest], confirmed: {} }));
  const queue = s.create(); await queue.ready; s.reconnect(); await flush();
  await queue.sendNow('day', true); await flush();
  if (!corrected) {
    expect(s.send.mock.calls.map(([item]) => item.log.weight_kg)).toEqual(['55']);
    expect(queue.pending()).toMatchObject([{ status: 'failed', log: { weight_kg: '10000' } }]);
    await queue.enqueue({ ...input(), request: { ...request, weight_kg: '100' } }); await flush();
  }
  expect(s.send.mock.calls.map(([item]) => item.log.weight_kg)).toEqual(corrected ? ['100', '55'] : ['55', '100']);
  queue.dispose(); const reopened = s.create(); await reopened.ready;
  expect(reopened.pending()).toEqual([]);
  expect(reopened.snapshot().confirmed.one.log.weight_kg).toBe('100');
  s.stop();
});

test('500 offline edits each persist once, then each receipt persists once without rewriting the same snapshot', async () => {
  const s = setup(); s.offline(); const queue = s.create();
  let writes = 0;
  const write = s.storage.setItem;
  s.storage.setItem = async (key, value) => { writes++; await write(key, value); };
  for (let index = 0; index < 500; index++) {
    await queue.enqueue({ ...input('row-' + index), request: { ...request, set_index: index } });
  }
  expect(writes).toEqual(500);
  queue.dispose();
  const restored = s.create(); await restored.ready;
  expect(restored.pending()).toHaveLength(500);
  s.reconnect();
  for (let i = 0; i < 500 && restored.pending().length; i++) await flush();
  expect(restored.pending()).toEqual([]);
  expect(s.send.mock.calls[499][0].stableSetId).toBe('row-499');
  expect(writes).toEqual(1000);
  s.stop();
});

test.each([true, false])('a wake waits for the in-flight edit and retries a failed disk write (success: %s)', async success => {
  const s = setup(); const queue = s.create();
  const write = s.storage.setItem;
  let finish!: () => void;
  s.storage.setItem = (key, value) => new Promise<void>((resolve, reject) => {
    finish = () => success ? resolve(write(key, value)) : reject(new Error('write failed'));
  });
  const edit = queue.enqueue(input());
  await flush();
  await queue.sendNow(); await flush();
  expect(s.send).not.toHaveBeenCalled();
  s.storage.setItem = write; finish();
  if (!success) {
    await expect(edit).rejects.toThrow('write failed');
    await flush();
    expect(s.send).not.toHaveBeenCalled();
    await queue.sendNow();
  } else await edit;
  await flush();
  expect(s.send).toHaveBeenCalledTimes(1);
  expect(queue.pending()).toEqual([]);
  s.stop();
});

test.each(['new', 'old', 'corrected'])('a delete behind an invalid extra cannot hide it or destroy server attachments (%s)', async scenario => {
  const olderDelete = scenario !== 'new';
  const s = setup(); s.offline(); const old = s.create();
  await old.enqueue(input('extra'));
  const [first] = old.pending();
  const removal = { stableSetId: 'extra', dayId: 'day', log: { ...first.log, id: 'server-extra' } };
  if (olderDelete) await old.remove(removal);
  const corrected = { ...input('extra'), request: { ...request, weight_kg: '100' } };
  if (scenario === 'corrected') await old.enqueue(corrected);
  const invalid = { ...first, request: { ...first.request, weight_kg: '10000' }, log: { ...first.log, weight_kg: '10000' } };
  await s.storage.setItem('training.set-sync.v1.alice', JSON.stringify({ pending: [invalid, ...old.pending().slice(1)], confirmed: {} }));
  old.dispose();
  const migrated = s.create(); await migrated.ready; migrated.dispose();
  const queue = s.create(); await queue.ready;
  if (!olderDelete) expect(await queue.remove(removal)).toBe('syncing');
  if (scenario !== 'corrected') {
    expect(overlaySetLogs([], queue.snapshot())).toMatchObject([{ weight_kg: '10000' }]);
    expect(queue.pending().filter(row => row.remove)).toHaveLength(olderDelete ? 1 : 0);
    await queue.enqueue(corrected);
  }
  s.reconnect(); await flush();
  expect(s.send.mock.calls.map(([entry]) => entry.remove)).toEqual([false]);
  expect(queue.pending()).toEqual([]);
  expect(overlaySetLogs([], queue.snapshot())).toMatchObject([{ weight_kg: '100' }]);
  s.stop();
});

test('analytics runs only on durable result transitions and never invalidates a saved result',async()=>{
  const s=setup();
  const saved=jest.fn((_entry:PendingSet)=>{throw new Error('sink unavailable');});
  const q=s.create('alice',saved);
  await q.ready;
  s.offline();
  await q.enqueue(input()); await flush();
  expect(saved).not.toHaveBeenCalled();
  s.reconnect(); await flush();
  await q.enqueue({...input(),request:{...request,weight_kg:'102'}}); await flush();
  expect(saved).toHaveBeenCalledTimes(1);
  expect(q.snapshot().confirmed.one.log.id).toBe('server-one');
  await q.enqueue({...input(),request:{...request,completed:false,failed:true}}); await flush();
  expect(saved).toHaveBeenCalledTimes(2);
  expect(q.pending()).toHaveLength(0);
  s.stop();
});

test('141 batch is durable in one write or invisible, including after offline restart', async () => {
  const s = setup(); s.offline();
  const q = s.create(); await q.ready;
  const batch = ['c', 'b', 'a'].map(stableSetId => ({ stableSetId, kind: 'added', exercise: { plan_day_id: 'day', exercise_id: stableSetId } } as import('../../model').WorkoutSetDraft));
  const write = jest.spyOn(s.storage, 'setItem').mockRejectedValueOnce(new Error('full'));
  const published: string[][] = [];
  q.subscribe(() => published.push(Object.keys(q.snapshot().drafts ?? {})));
  await expect(q.saveDraftBatch(batch)).rejects.toThrow('full');
  expect(published).toEqual([]);
  expect(q.snapshot().drafts).toBeUndefined();
  await q.saveDraftBatch(batch);
  expect(write).toHaveBeenCalledTimes(2);
  expect(published).toEqual([['c', 'b', 'a']]);
  q.dispose();
  const restored = s.create(); await restored.ready;
  expect(Object.values(restored.snapshot().drafts!)).toEqual(batch);
  s.stop();
});

test('141 twelve added exercises keep selection order through reverse logging, restart and reconnect', async () => {
  const s = setup(); s.offline();
  const q = s.create(); await q.ready;
  const ids = Array.from({ length: 12 }, (_, i) => '90000000-0000-4000-8000-' + String(i).padStart(12, '0'));
  const dayId = '70000000-0000-4000-8000-000000000000';
  const batch = ids.map(id => ({ stableSetId: id, setIndex: 0, kind: 'added',
    exercise: { id: 'added:' + dayId + ':' + id, exercise_id: id, plan_day_id: dayId } } as import('../../model').WorkoutSetDraft));
  await q.saveDraftBatch(batch);
  for (const exerciseId of [...ids].reverse()) {
    const loggedDate = '2026-11-05';
    await q.enqueue({ exerciseId, dayId, stableSetId: exerciseId, loggedDate, request: {
      plan_day_id: dayId, exercise_id: exerciseId, logged_date: loggedDate, set_index: 0, weight_kg: '10', reps: 5, completed: true,
    } });
  }
  q.dispose();
  const restored = s.create(); await restored.ready;
  expect(restored.snapshot().addedOrder?.[dayId]).toEqual(ids);
  expect(Object.keys(restored.snapshot().drafts ?? {})).toHaveLength(0);
  s.reconnect();
  for (let i = 0; i < 12; i++) await flush();
  expect(s.send.mock.calls.map(([entry]) => entry.exerciseId)).toEqual([...ids].reverse());
  expect(restored.pending()).toHaveLength(0);
  s.stop();
});

function gate() {
  let open!: () => void;
  const reached = new Promise<void>(resolve => { open = resolve; });
  return { open, reached };
}

const added = { stableSetId: 'added', kind: 'added', exercise: { plan_day_id: 'day', exercise_id: 'curl' } } as import('../../model').WorkoutSetDraft;

test.each([true, false])('fix1 re-login retains a concurrent set when batch succeeds=%s', async success => {
  const s = setup(); s.offline();
  const q = s.create(); await q.ready;
  const started = gate(), release = gate(), edited = gate();
  const write = s.storage.setItem;
  jest.spyOn(s.storage, 'setItem').mockImplementationOnce(async (key, value) => {
    started.open(); await release.reached;
    if (!success) throw new Error('full');
    await write(key, value);
  });
  const batch = q.saveDraftBatch([added]);
  await started.reached;
  q.subscribe(() => { if (q.pending().length) edited.open(); });
  const edit = q.enqueue(input());
  await edited.reached;
  q.dispose();
  const fresh = s.create();
  release.open();
  if (success) await batch;
  else await expect(batch).rejects.toThrow('full');
  await Promise.all([fresh.ready, edit]);
  expect(fresh.pending().map(row => row.stableSetId)).toEqual(['one']);
  expect(fresh.snapshot().drafts?.added).toEqual(success ? added : undefined);
  s.stop();
});

test.each([false, true])('fix1 batch completion waits for durable video receipt, first write fails=%s', async fails => {
  const s = setup();
  const sending = gate(), reply = gate(), batchStarted = gate(), finishBatch = gate(), saving = gate(), finishReceipt = gate();
  s.send.mockImplementationOnce(async () => {
    sending.open(); await reply.reached;
    return { id: 'server-one', logged_at: '2026-11-05T12:00:00Z' };
  });
  const q = s.create(); await q.ready; await q.enqueue(input()); await sending.reached;
  const write = s.storage.setItem;
  let attempts = 0;
  s.storage.setItem = async (key, value) => {
    if (JSON.parse(value).confirmed.one) {
      if (++attempts === 1 && fails) throw new Error('full');
      saving.open(); await finishReceipt.reached;
    }
    else { batchStarted.open(); await finishBatch.reached; }
    await write(key, value);
  };
  const waiting = q.waitForSet('one').then(async id => {
    const disk = JSON.parse((await s.storage.getItem('training.set-sync.v1.alice'))!);
    return [id, disk.confirmed.one?.log.id];
  });
  const batch = q.saveDraftBatch([added]); await batchStarted.reached;
  reply.open();
  await s.send.mock.results[0].value;
  expect(q.snapshot().confirmed.one.log.id).toBe('server-one');
  finishBatch.open(); await batch; await saving.reached;
  finishReceipt.open();
  expect(await waiting).toEqual(['server-one', 'server-one']);
  expect(attempts).toBe(fails ? 2 : 1);
  s.stop();
});

test('145 VBT off: an empty legacy warm-up draft needs no write on ready or sendNow', async () => {
  const s = setup();
  const draft = { stableSetId: 'warm', kind: 'warmup', weightText: '', exercise: { plan_day_id: 'day' } };
  await s.storage.setItem('training.set-sync.v1.alice', JSON.stringify({ pending: [], confirmed: {}, drafts: { warm: draft } }));
  const write = jest.spyOn(s.storage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
  const queue = s.create();
  try {
    await queue.ready;
    await queue.sendNow();
    expect(queue.snapshot().drafts?.warm).toEqual(draft);
    expect(write).not.toHaveBeenCalled();
  } finally { s.stop(); }
});

test('150 restoring a legacy single sends the saved request unchanged', async () => {
  const sync = setup();
  sync.offline();
  const queue = sync.create();
  const legacy = { ...request, set_index: 4, reps: 1 };
  await queue.enqueue({ ...input('extra:bench:4'), request: legacy });
  queue.dispose();
  await sync.create().ready;
  sync.reconnect();
  await flush();
  expect(sync.send.mock.calls.map(([entry]) => entry.request)).toEqual([legacy]);
  sync.stop();
});
