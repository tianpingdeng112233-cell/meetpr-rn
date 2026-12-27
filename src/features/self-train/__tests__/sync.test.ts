import { expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import samples from '../../../../specs/140-self-train/contract-samples.json';
import { PageSchema, SelfStateSchema, selfApi } from '@/api/domains/self-train';
import { SelfStore } from '../store';
import { fromWire } from '../engine';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(tmpdir() + '/self140-');
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});
const disk = {
  async getItem(key: string) {
    return fs.readFile(dir + '/' + key, 'utf8').catch(() => null);
  },
  async multiSet(pairs: [string, string][]) {
    for (const [k, v] of pairs) await fs.writeFile(dir + '/' + k, v);
  },
};
const api = () => ({
  ...selfApi,
  catalog: jest.fn(async () => ({ exercises: [] })),
  logs: jest.fn(async () => ({ logs: [] })),
  state: jest.fn(async () => SelfStateSchema.parse(samples.newStudent.response)),
  mode: jest.fn(async () => SelfStateSchema.parse(samples.mode.response)),
  put: jest.fn<typeof selfApi.put>().mockRejectedValue(Error('offline')),
  remove: jest.fn<typeof selfApi.remove>().mockResolvedValue(undefined),
  workouts: jest.fn(async () => PageSchema.parse(samples.twoWorkouts.response)),
});
const w = fromWire(samples.evening.response);
test('offline mode and edits survive restart, coalesce per workout, account isolation', async () => {
  const remote = api();
  remote.mode.mockRejectedValueOnce(Error());
  const store = new SelfStore('a', disk, remote);
  await store.ready;
  remote.workouts.mockResolvedValue({ workouts: [samples.morning.response], next: 1, has_more: false });
  await store.choose('self');
  // The January contract example would auto-finish on today's foreground refresh.
  await store.replace({ ...w, started_at: new Date().toISOString() });
  await store.act({ type: 'pause' }, Date.now());
  await store.act({ type: 'name', name: 'test' });
  await store.flush();
  store.stop();
  const other = new SelfStore('b', disk, remote);
  await other.ready;
  expect(other.snapshot().active).toBeNull();
  other.stop();
  const restored = new SelfStore('a', disk, remote);
  await restored.ready;
  expect(restored.snapshot().mode).toBe('self');
  expect(restored.snapshot().active?.pausedAt).toBeTruthy();
  expect(restored.snapshot().workouts[samples.morning.response.id].name).toBe(samples.morning.response.name);
  remote.put.mockClear().mockResolvedValue(samples.evening.response);
  await restored.flush();
  expect(remote.put).toHaveBeenCalledTimes(1);
  expect(remote.put).toHaveBeenCalledWith(w.id, expect.objectContaining({ revision: 3, name: 'test' }));
  expect(restored.snapshot().days).toHaveLength(2);
  restored.stop();
});
test('incremental pages, active 409 rebases, finished 409 adopts server and tombstones remove', async () => {
  const remote = api();
  const store = new SelfStore('c', disk, remote);
  await store.ready;
  await store.pull();
  expect(store.snapshot().active?.id).toBe(w.id);
  await store.act({ type: 'name', name: 'new' });
  remote.put
    .mockRejectedValueOnce({ status: 409, envelope: { current: { ...samples.evening.response, revision: 9 } } })
    .mockResolvedValue(samples.evening.response);
  await store.flush();
  expect(remote.put).toHaveBeenLastCalledWith(w.id, expect.objectContaining({ revision: 10, name: 'new' }));
  const id = samples.morning.response.id;
  await store.reflect(id, 'goal', 'new');
  remote.put.mockRejectedValueOnce({ status: 409, envelope: samples.stale.response });
  await store.flush();
  expect(store.snapshot().workouts[id].reflection?.goal).toBe('稳定');
  remote.workouts.mockResolvedValue(PageSchema.parse(samples.tombstone.response));
  await store.pull();
  expect(remote.workouts).toHaveBeenLastCalledWith(2);
  expect(store.snapshot().workouts[id]).toBeUndefined();
  store.stop();
});
test('switch and undo before any check, lock after warmup, choice and legacy fallback', async () => {
  const remote = api();
  const store = new SelfStore('d', disk, remote);
  await store.ready;
  await store.refreshMode();
  expect(store.snapshot().choice).toBe(true);
  remote.workouts.mockResolvedValue({ workouts: [], next: 0, has_more: false });
  await store.choose('self');
  expect(remote.workouts).toHaveBeenCalledWith(0);
  expect(remote.logs).toHaveBeenCalledWith('d');
  expect(remote.catalog).toHaveBeenCalled();
  const empty = { ...w, exercises: [], id: 'empty' };
  await store.replace(empty);
  await store.replace(w);
  expect(await store.replace(empty)).toBe(false);
  remote.state.mockRejectedValueOnce({ status: 404 });
  await store.refreshMode();
  expect(store.snapshot()).toMatchObject({ available: false, mode: 'coached', choice: false });
  store.stop();
});
test('unreadable local cache falls back to coach without overwriting files', async () => {
  const writes = jest.fn(async () => {});
  const store = new SelfStore('e', { getItem: async () => '{', multiSet: writes }, api());
  await store.ready;
  await store.refresh();
  expect(store.snapshot()).toMatchObject({ ready: true, mode: 'coached', choice: false });
  expect(writes).not.toHaveBeenCalled();
  store.stop();
});
test('undo removal retains later checks and numbers', async () => {
  const store = new SelfStore('f', disk, api());
  await store.ready;
  await store.replace(w);
  await store.act({ type: 'addSet', i: 0 });
  const before = store.snapshot().active!;
  await store.act({ type: 'removeSet', i: 0, j: 0 });
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 9 } });
  await store.act({ type: 'check', i: 0, j: 0, seconds: 60 });
  await store.undoRemoval(before, 0, 0);
  const sets = store.snapshot().active!.exercises[0].sets;
  expect(sets.map((s) => s.reps)).toEqual([8, 9]);
  expect(sets.every((s) => s.completed_at)).toBe(true);
  store.stop();
});
test('retry replays latest revision after one second without overlapping saves', async () => {
  const remote = api();
  const store = new SelfStore('g', disk, remote);
  await store.ready;
  jest.useFakeTimers();
  try {
    remote.put.mockRejectedValueOnce(Error()).mockResolvedValue(samples.evening.response);
    await store.replace(w);
    await store.act({ type: 'name', name: 'one' });
    await jest.advanceTimersByTimeAsync(999);
    expect(remote.put).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(remote.put).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1000);
    await store.flush();
    expect(remote.put).toHaveBeenCalledTimes(2);
    expect(store.snapshot().pending).toEqual({});
  } finally {
    store.stop();
    jest.useRealTimers();
  }
});
test('checks are invisible before durable write and restart recovers the deadline and latest check', async () => {
  const remote = api();
  const delayed = { ...disk, multiSet: jest.fn(disk.multiSet) };
  const store = new SelfStore('h', delayed, remote);
  await store.ready;
  await store.replace(w);
  await store.act({ type: 'check', i: 0, j: 0, seconds: 60 });
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  delayed.multiSet.mockImplementationOnce(async (pairs) => {
    await gate;
    await disk.multiSet(pairs);
  });
  const now = Date.now();
  const check = store.act({ type: 'check', i: 0, j: 0, seconds: 90 }, now);
  await Promise.resolve();
  expect(store.snapshot().active?.exercises[0].sets[0].completed_at).toBeNull();
  release();
  await check;
  store.stop();
  const restored = new SelfStore('h', disk, remote);
  await restored.ready;
  expect(restored.snapshot().active?.rest?.end).toBe(now + 90000);
  expect(restored.snapshot().active?.exercises[0].sets[0].completed_at).toBe(new Date(now).toISOString());
  remote.put.mockResolvedValue(samples.evening.response);
  await restored.flush();
  expect(remote.put).toHaveBeenCalledTimes(1);
  expect(remote.put).toHaveBeenCalledWith(w.id, expect.objectContaining({ revision: 3 }));
  restored.stop();
});
