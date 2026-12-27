import { expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { t } from '@/i18n';
import { strength } from '../metrics';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import samples from '../../../../specs/140-self-train/contract-samples.json';
import { PageSchema, SelfStateSchema, selfApi } from '@/api/domains/self-train';
import { SelfStore, history } from '../store';
import { fromWire, start, historyFor } from '../engine';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
let mockDir: string;
beforeEach(async () => {
  mockDir = await fs.mkdtemp(tmpdir() + '/self140-');
});
afterEach(async () => {
  await fs.rm(mockDir, { recursive: true, force: true });
});
const disk = {
  async getItem(key: string) {
    return fs.readFile(mockDir + '/' + key, 'utf8').catch(() => null);
  },
  async multiSet(pairs: [string, string][]) {
    for (const [k, v] of pairs) await fs.writeFile(mockDir + '/' + k, v);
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

test('P1 keeps the local draft and lists a newer remote workout alongside it', async () => {
  const remote = api();
  const store = new SelfStore('local', disk, remote);
  await store.ready;
  await store.replace(w);
  await store.act({ type: 'pause' });
  remote.put.mockResolvedValue(samples.evening.response);
  await store.flush();
  const before = store.snapshot().active;
  const other = { ...samples.evening.response, id: 'other', started_at: new Date().toISOString() };
  remote.workouts.mockResolvedValue({ workouts: [other], next: 4, has_more: false });
  await store.pull();
  store.stop();
  expect(store.snapshot().active).toEqual(before);
  expect(store.snapshot().workouts.other.exercises).toEqual(fromWire(other).exercises);
});

test('P2 a stale page cannot resurrect a discarded workout even after restart', async () => {
  const remote = api();
  const store = new SelfStore('discard', disk, remote);
  await store.ready;
  await store.replace(w);
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  const page = { workouts: [samples.evening.response], next: 2, has_more: false };
  remote.workouts.mockImplementation(async () => {
    await wait;
    return page;
  });
  const pull = store.pull();
  await store.discard();
  await store.flush();
  release();
  await pull;
  store.stop();
  expect(store.snapshot().active).toBeNull();
  const restarted = new SelfStore('discard', disk, remote);
  await restarted.ready;
  await restarted.pull();
  restarted.stop();
  expect(restarted.snapshot().active).toBeNull();
});

test('P3 late state preserves acknowledged local days, deletions and PRs while merging unrelated changes', async () => {
  const remote = {
    ...api(),
    day: jest.fn<typeof selfApi.day>().mockImplementation(async (d) => d),
    removeDay: jest.fn<typeof selfApi.removeDay>().mockResolvedValue(undefined),
    pr: jest.fn<typeof selfApi.pr>().mockImplementation(async (p) => p),
  };
  const store = new SelfStore('state', disk, remote);
  await store.ready;
  const p = SelfStateSchema.parse(samples.mode.response);
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  remote.state.mockImplementation(async () => {
    await gate;
    return p;
  });
  const pull = store.refreshMode();
  const day = { ...p.days[0], id: 'new' };
  await store.setDay(day.id, day);
  await store.setDay(p.days[0].id, null);
  await store.setPR('bench', 110);
  await store.flush();
  release();
  await pull;
  store.stop();
  expect(store.snapshot().entries).toHaveLength(1);
  expect(
    store
      .snapshot()
      .days.map((d) => d.id)
      .sort(),
  ).toEqual([day.id, p.days[1].id].sort());
});

test('P4 SELF_DAY_LIMIT parks only the rejected day and does not block delete or PR', async () => {
  const remote = {
    ...api(),
    day: jest.fn<typeof selfApi.day>().mockRejectedValue({ status: 409, code: 'SELF_DAY_LIMIT' }),
    removeDay: jest.fn<typeof selfApi.removeDay>().mockResolvedValue(undefined),
    pr: jest.fn<typeof selfApi.pr>().mockImplementation(async (p) => p),
  };
  const store = new SelfStore('limit', disk, remote);
  await store.ready;
  const day = SelfStateSchema.parse(samples.mode.response).days[0];
  await store.setDay(day.id, day);
  await store.setDay('old', null);
  await store.setPR('bench', 100);
  await store.flush();
  await store.flush();
  store.stop();
  expect(remote.day).toHaveBeenCalledTimes(1);
  expect(remote.removeDay).toHaveBeenCalledWith('old');
  expect(remote.pr).toHaveBeenCalledTimes(1);
});

test('P5 pull and network refresh keep the overnight editor until foreground', async () => {
  const remote = api();
  const store = new SelfStore('overnight', disk, remote);
  await store.ready;
  await store.replace(w);
  await store.refresh();
  await store.refresh('network');
  expect(store.snapshot().active?.id).toBe(w.id);
  await store.refresh('foreground');
  store.stop();
  expect(store.snapshot().active).toBeNull();
  expect(store.snapshot().workouts[w.id]).toBeDefined();
});

test('P16 refresh retries a failed catalog and reuses success', async () => {
  const remote = api();
  remote.catalog.mockRejectedValueOnce(Error('offline'));
  const store = new SelfStore('catalog', disk, remote);
  await store.ready;
  await store.refreshData();
  await store.refreshData();
  await store.refreshData();
  store.stop();
  expect(remote.catalog).toHaveBeenCalledTimes(2);
});

test('P14 only checked moves enter history, same-day continuation recovers blanks until rollover', async () => {
  const remote = api();
  const store = new SelfStore('draft', disk, remote);
  await store.ready;
  const now = Date.now();
  await store.replace(start('one', ['squat', 'bench'], now, []));
  await store.act({ type: 'set', i: 1, j: 0, values: { reps: 5 } });
  await store.complete(now);
  await store.flush();
  store.stop();
  const restored = new SelfStore('draft', disk, remote);
  await restored.ready;
  expect(restored.snapshot().workouts.one.exercises.map((e) => e.exercise_id)).toEqual(['bench']);
  expect(await restored.continue('one', now + 1000)).toBe(true);
  expect(restored.snapshot().active?.exercises).toHaveLength(2);
  await restored.discard();
  expect(restored.snapshot().workouts.one.exercises).toHaveLength(1);
  await restored.reconcile(now + 86400000);
  restored.stop();
  expect(restored.snapshot().drafts).toEqual({});
});

test('S1 cold data uses separate account files and a failed commit alerts without publishing', async () => {
  const remote = api();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const hot = { ...disk, multiSet: jest.fn(disk.multiSet) };
  const store = new SelfStore('files', hot, remote);
  try {
    await store.ready;
    await store.pull();
    await store.refreshMode();
    const id = samples.morning.response.id;
    const hotWrites = hot.multiSet.mock.calls.flatMap(([pairs]) => pairs);
    expect(hotWrites.every(([key]) => key === 'self.140.v2.files')).toBe(true);
    expect(JSON.stringify(hotWrites)).not.toContain('稳定');
    hot.multiSet.mockRejectedValueOnce(Error('full'));
    await store.reflect(id, 'goal', 'lost').catch(() => {});
    expect(alert).toHaveBeenCalledWith(t('training.restRing.saveError'));
    expect(store.snapshot().workouts[id].reflection?.goal).toBe('稳定');
    store.stop();
    const restart = new SelfStore('files', disk, remote);
    await restart.ready;
    restart.stop();
    expect(restart.snapshot().workouts[id].reflection?.goal).toBe('稳定');
  } finally {
    store.stop();
    alert.mockRestore();
  }
});

jest.mock('expo-file-system', () => {
  const io = jest.requireActual<typeof import('node:fs')>('node:fs');
  return {
    Paths: { document: '' },
    Directory: class {
      path: string;
      constructor(_: string, name: string) {
        this.path = mockDir + '/' + name;
      }
      get exists() {
        return io.existsSync(this.path);
      }
      create() {
        io.mkdirSync(this.path, { recursive: true });
      }
      list() {
        return io.readdirSync(this.path).map((name) => ({ name }));
      }
    },
    File: class {
      parent: { path: string };
      name: string;
      constructor(parent: { path: string }, name: string) {
        this.parent = parent;
        this.name = name;
      }
      get path() {
        return this.parent.path + '/' + this.name;
      }
      text() {
        return io.promises.readFile(this.path, 'utf8');
      }
      write(value: string) {
        io.writeFileSync(this.path, value);
      }
      rename(name: string) {
        io.renameSync(this.path, this.parent.path + '/' + name);
      }
      delete() {
        io.unlinkSync(this.path);
      }
    },
  };
});

test('S2 typing reuses history, last sets and strength, reflection writes one workout', async () => {
  const remote = api();
  const store = new SelfStore('cache', disk, remote);
  await store.ready;
  await store.pull();
  const before = store.snapshot();
  const list = history(before);
  const lift = list[0].exercises[0].exercise_id;
  const last = historyFor(list, lift);
  const pr = strength(list, before.catalog, before.entries, true);
  const estimate = strength(list, before.catalog, before.entries, false);
  const files = () => fs.readdir(mockDir + '/self.140.v2.cache.data');
  const names = await files();
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } });
  const after = store.snapshot();
  expect(await files()).toEqual(names);
  expect(history(after)).toBe(list);
  expect(historyFor(history(after), lift)).toBe(last);
  expect(strength(history(after), after.catalog, after.entries, true)).toBe(pr);
  expect(strength(history(after), after.catalog, after.entries, false)).toBe(estimate);
  await store.reflect(list[0].id, 'goal', 'a');
  store.stop();
  const changed = (await files()).filter((file) => !names.includes(file));
  expect(changed).toHaveLength(1);
  expect(changed[0]).toContain(list[0].id);
});

test('S1 failed completion stays editable and never reports success', async () => {
  const remote = api();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const store = new SelfStore('full', disk, remote);
  try {
    await store.ready;
    await store.replace(w);
    const file = jest.requireMock<typeof import('expo-file-system')>('expo-file-system');
    const rename = jest.spyOn(file.File.prototype, 'rename').mockImplementationOnce(() => {
      throw Error('full');
    });
    const result = await store.complete();
    expect(result).toBeUndefined();
    expect(store.snapshot().active?.id).toBe(w.id);
    expect(alert).toHaveBeenCalledWith(t('training.restRing.saveError'));
    rename.mockRestore();
    expect(await store.complete()).toHaveProperty('workout');
  } finally {
    store.stop();
    alert.mockRestore();
  }
});

test('P3 stopped session cannot overwrite a later login with a stale response', async () => {
  const api1 = api();
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  api1.state.mockImplementation(async () => {
    await gate;
    return SelfStateSchema.parse(samples.mode.response);
  });
  const prior = new SelfStore('account', disk, api1);
  await prior.ready;
  const pull = prior.refreshMode();
  prior.stop();
  const fresh = new SelfStore('account', disk, api());
  await fresh.ready;
  await fresh.replace(w);
  fresh.stop();
  release();
  await pull;
  const restart = new SelfStore('account', disk, api());
  await restart.ready;
  restart.stop();
  expect(restart.snapshot().active?.id).toBe(w.id);
});

test('P14 undoing completion then abandoning continuation restores the original draft', async () => {
  const store = new SelfStore('redo', disk, api());
  await store.ready;
  const now = Date.now();
  await store.replace(start('one', ['a', 'b'], now, []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 3 } });
  await store.complete(now);
  await store.continue('one', now);
  await store.act({ type: 'set', i: 1, j: 0, values: { reps: 2 } });
  const result = await store.complete(now);
  await result!.undo();
  await store.discard();
  await store.continue('one', now);
  store.stop();
  expect(store.snapshot().active?.exercises[1]?.sets[0].reps).toBeNull();
});

test('S1 unpublished chunk cache does not disable the new store', async () => {
  await disk.multiSet([['self.140.legacy', JSON.stringify({ ready: true, sizes: {} })]]);
  const store = new SelfStore('legacy', disk, api());
  await store.ready;
  await store.replace(w);
  store.stop();
  expect(store.snapshot().active?.id).toBe(w.id);
});
