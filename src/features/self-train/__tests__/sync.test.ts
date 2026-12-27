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
    .mockRejectedValueOnce({
      status: 409,
      envelope: { current: { ...samples.evening.response, revision: 9 } },
    })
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

test.each(['discard', 'replace'])(
  'continue then %s restores the original after restart without deleting it',
  async (action) => {
    const remote = api();
    const original = fromWire(samples.morning.response);
    const now = Date.parse(original.finished_at!) + 60000;
    remote.workouts.mockResolvedValue({ workouts: [samples.morning.response], next: 1, has_more: false });
    remote.put.mockResolvedValue(samples.morning.response);
    const store = new SelfStore('resume', disk, remote);
    await store.ready;
    await store.pull();
    expect(await store.continue(original.id, now)).toBe(true);
    await store.act({ type: 'name', name: 'changed' }, now);
    await store.act({ type: 'remove', i: 0 }, now);
    await store.flush();
    const revision = store.snapshot().active!.revision;
    store.stop();
    const restored = new SelfStore('resume', disk, remote);
    await restored.ready;
    if (action === 'replace') await restored.replace(w);
    else await restored.discard();
    await restored.flush();
    expect(restored.snapshot().workouts[original.id]).toEqual({ ...original, revision: revision + 1 });
    expect(remote.remove).not.toHaveBeenCalled();
    expect(remote.put).toHaveBeenCalledWith(
      original.id,
      expect.objectContaining({ finished_at: original.finished_at, revision: revision + 1 }),
    );
    restored.stop();
  },
);

test('400/404/422 skip rejected mode, workout, day and PR until change or restart', async () => {
  const remote = {
    ...api(),
    day: jest.fn<typeof selfApi.day>().mockRejectedValue({ status: 404 }),
    pr: jest
      .fn<typeof selfApi.pr>()
      .mockRejectedValueOnce({ status: 422 })
      .mockImplementation(async (p) => p),
  };
  remote.mode.mockRejectedValue({ status: 400 });
  remote.put.mockRejectedValueOnce({ status: 422 }).mockResolvedValue(samples.evening.response);
  const store = new SelfStore('skip', disk, remote);
  await store.ready;
  const day = SelfStateSchema.parse(samples.mode.response).days[0];
  await store.replace(w);
  await store.setDay(day.id, day);
  await store.setPR('bench', 90);
  await store.setPR('squat', 100);
  await store.choose('coached');
  await store.flush();
  await store.flush();
  expect(remote.pr).toHaveBeenCalledTimes(2);
  expect(remote.day).toHaveBeenCalledTimes(1);
  expect(remote.mode).toHaveBeenCalledTimes(1);
  expect(remote.put).toHaveBeenCalledTimes(1);
  expect(Object.keys(store.snapshot().prPending)).toHaveLength(1);
  await store.act({ type: 'name', name: 'updated' });
  await store.flush();
  expect(remote.put).toHaveBeenCalledTimes(2);
  expect(store.snapshot().pending).toEqual({});
  store.stop();
  const restarted = new SelfStore('skip', disk, remote);
  await restarted.ready;
  await restarted.flush();
  expect(remote.mode).toHaveBeenCalledTimes(2);
  expect(remote.day).toHaveBeenCalledTimes(2);
  expect(remote.pr).toHaveBeenCalledTimes(3);
  restarted.stop();
});

test('foreground throttles logs for ten minutes, entry and pull refresh them, catalog once per launch', async () => {
  const remote = api();
  remote.state.mockResolvedValue(SelfStateSchema.parse(samples.mode.response));
  remote.workouts.mockResolvedValue({ workouts: [], next: 0, has_more: false });
  const store = new SelfStore('throttle', disk, remote);
  await store.ready;
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    await store.refresh('foreground');
    clock.mockReturnValue(now + 599999);
    await store.refresh('foreground');
    expect(remote.logs).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(now + 600000);
    await store.refresh('foreground');
    expect(remote.logs).toHaveBeenCalledTimes(2);
    await store.refresh();
    expect(remote.logs).toHaveBeenCalledTimes(3);
    await store.choose('self');
    await store.flush();
    expect(remote.logs).toHaveBeenCalledTimes(4);
    expect(remote.catalog).toHaveBeenCalledTimes(1);
    expect(remote.workouts).toHaveBeenCalledTimes(5);
  } finally {
    store.stop();
    clock.mockRestore();
  }
});

test.each([429, 503])(
  '%i backs off while 400 skips only one workout and delivers the next',
  async (status) => {
    const remote = api();
    remote.put
      .mockRejectedValueOnce({ status })
      .mockRejectedValueOnce({ status: 400 })
      .mockResolvedValue(samples.evening.response);
    const store = new SelfStore('two', disk, remote);
    await store.ready;
    await store.replace(fromWire(samples.morning.response));
    await store.replace(w);
    jest.useFakeTimers();
    try {
      await store.flush();
      await jest.advanceTimersByTimeAsync(999);
      expect(remote.put).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      await store.flush();
      expect(remote.put).toHaveBeenCalledTimes(3);
      expect(remote.put).toHaveBeenLastCalledWith(w.id, expect.anything());
      expect(Object.keys(store.snapshot().pending)).toEqual([samples.morning.response.id]);
    } finally {
      store.stop();
      jest.useRealTimers();
    }
  },
);
