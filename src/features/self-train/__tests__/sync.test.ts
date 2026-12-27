import { expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { t } from '@/i18n';
import { demoState } from '../demo';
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
  expect(store.snapshot().active).toBeNull();
  expect(await store.continue(w.id, Date.parse(w.started_at) + 1200000)).toBe(true);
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
  await store.continue(w.id, Date.parse(w.started_at) + 1200000);
  const before = store.snapshot();
  const list = history(before);
  const lift = list[0].exercises[0].exercise_id;
  const last = historyFor(list, lift);
  const pr = strength(list, before.catalog, before.entries, true);
  const estimate = strength(list, before.catalog, before.entries, false);
  const files = async () =>
    (await fs.readdir(mockDir + '/self.140.v2.cache.data')).filter((n) => !n.startsWith('commit.'));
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

test('S1 missing marker recovers committed history and outbox without adopting failed writes', async () => {
  const remote = api();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const hot = { ...disk, multiSet: jest.fn(disk.multiSet) };
  const store = new SelfStore('lost', hot, remote);
  await store.ready;
  expect(alert).not.toHaveBeenCalled();
  await store.replace(w);
  await store.complete();
  hot.multiSet.mockRejectedValueOnce(Error('full'));
  await store.reflect(w.id, 'goal', 'uncommitted').catch(() => {});
  store.stop();
  await fs.unlink(mockDir + '/self.140.v2.lost');
  const restart = new SelfStore('lost', disk, remote);
  await restart.ready;
  restart.stop();
  alert.mockRestore();
  expect(restart.snapshot().workouts[w.id]).toEqual(store.snapshot().workouts[w.id]);
  expect(restart.snapshot().pending[w.id]).toBeTruthy();
  expect(await disk.getItem('self.140.v2.lost')).toBeTruthy();
});

test('S1 collect expired drafts and removed history only after commit', async () => {
  const store = new SelfStore('gc', disk, api());
  await store.ready;
  const now = Date.now();
  await store.replace(start('one', ['squat', 'bench'], now, []));
  await store.act({ type: 'set', i: 1, j: 0, values: { reps: 5 } });
  await store.complete(now);
  await store.continue('one', now);
  const during = await fs.readdir(mockDir + '/self.140.v2.gc.data');
  expect(during.filter((n) => n.startsWith('workouts-'))).toEqual([]);
  await store.reconcile(now + 86400000);
  store.stop();
  const files = await fs.readdir(mockDir + '/self.140.v2.gc.data');
  expect(files.filter((n) => n.startsWith('drafts-'))).toEqual([]);
  const restart = new SelfStore('gc', disk, api());
  await restart.ready;
  restart.stop();
  expect(restart.snapshot().workouts.one).toBeDefined();
});

test('S2 reflection does not read unrelated workouts or mutate previous snapshots', async () => {
  const store = new SelfStore('indexed', disk, api());
  await store.ready;
  await store.pull();
  const before = store.snapshot();
  const id = samples.morning.response.id;
  const other = { ...before.workouts[id], id: 'other' };
  const read = jest.fn(() => other);
  Object.defineProperty(before.workouts, 'other', { enumerable: true, get: read });
  history(before);
  read.mockClear();
  await store.reflect(id, 'goal', 'a');
  await store.reflect(id, 'goal', 'ab');
  store.stop();
  expect(read).not.toHaveBeenCalled();
  expect(before.workouts[id].reflection?.goal).toBe('稳定');
  expect(history(store.snapshot()).find((x) => x.id === id)?.reflection?.goal).toBe('ab');
});

test('P1 idle device follows remote edits and completion, explicit same-day takeover restores on discard', async () => {
  const remote = api();
  const store = new SelfStore('idle', disk, remote);
  await store.ready;
  const now = Date.parse(w.started_at) + 1200000;
  const unfinished = samples.evening.response;
  remote.workouts.mockResolvedValue({ workouts: [unfinished], next: 1, has_more: false });
  await store.pull();
  await store.reconcile(now + 86400000);
  expect(store.snapshot().active).toBeNull();
  expect(history(store.snapshot())[0].finished_at).toBeNull();
  expect(await store.continue(w.id, now + 86400000)).toBe(false);
  expect(await store.continue(w.id, now)).toBe(true);
  expect(store.snapshot().active?.paused_seconds).toBe(0);
  await store.discard();
  expect(store.snapshot().active).toBeNull();
  expect(store.snapshot().workouts[w.id].finished_at).toBeNull();
  remote.put.mockResolvedValue(unfinished);
  await store.flush();
  expect(remote.remove).not.toHaveBeenCalled();
  const edited = { ...unfinished, revision: 7, name: 'updated' };
  remote.workouts.mockResolvedValue({ workouts: [edited], next: 2, has_more: false });
  await store.pull();
  expect(store.snapshot().workouts[w.id].name).toBe('updated');
  const end = new Date(now).toISOString();
  remote.workouts.mockResolvedValue({
    workouts: [{ ...edited, revision: 8, finished_at: end, ended_at: end }],
    next: 3,
    has_more: false,
  });
  await store.pull();
  store.stop();
  expect(store.snapshot().workouts[w.id].finished_at).toBe(end);
});

test('P7 undo all keeps a queued report reflection and cannot undo a later completion', async () => {
  const store = new SelfStore('report', disk, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 4 } });
  const result = (await store.complete())!;
  const writing = store.reflect('one', 'goal', 'new');
  expect(await result.undo()).toBe(true);
  await writing;
  expect(store.snapshot().active?.reflection?.goal).toBe('new');
  await store.complete();
  expect(await result.undo()).toBe(false);
  store.stop();
  expect(store.snapshot().active).toBeNull();
});

test('P15 active checked sets separate manual PR entries on the same day', async () => {
  const store = new SelfStore('activepr', disk, api());
  await store.ready;
  const time = (h: number) => new Date(2026, 11, 26, h);
  await store.setPR('squat', 140, time(7));
  await store.replace(start('today', ['squat'], +time(8), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 1, weight_kg: 150 } }, +time(8));
  await store.act({ type: 'check', i: 0, j: 0, seconds: null }, +time(8));
  await store.setPR('squat', 90, time(9));
  await store.setPR('squat', 92, time(10));
  store.stop();
  expect(store.snapshot().entries.map((p) => p.weight_kg)).toEqual([140, 92]);
});

test('late 404 and older profile reads cannot revert the current mode', async () => {
  const remote = api();
  const store = new SelfStore('delayed-mode', disk, remote);
  await store.ready;
  let reject!: (error: unknown) => void;
  remote.state.mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  const late = store.refreshMode();
  await store.choose('self');
  await store.flush();
  reject({ status: 404 });
  await late;
  expect(store.snapshot().mode).toBe('self');
  let release!: () => void;
  remote.state.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return SelfStateSchema.parse(samples.newStudent.response);
  });
  const older = store.refreshMode();
  remote.state.mockResolvedValueOnce(SelfStateSchema.parse(samples.mode.response));
  await store.refreshMode();
  release();
  await older;
  store.stop();
  expect(store.snapshot().mode).toBe('self');
  expect(store.snapshot().choice).toBe(false);
});

test('S3 failed direct edit also protects same-turn tick and complete until corrected', async () => {
  const hot = { ...disk, multiSet: jest.fn(disk.multiSet) };
  const store = new SelfStore('direct', hot, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  const set = (reps: number) => store.act({ type: 'set', i: 0, j: 0, values: { reps } });
  await set(5);
  hot.multiSet.mockRejectedValueOnce(Error('full'));
  const edit = set(7).catch(() => {});
  const tick = store.act({ type: 'check', i: 0, j: 0, seconds: null });
  const result = await store.complete();
  await Promise.all([edit, tick]);
  expect(result).not.toHaveProperty('workout');
  expect(store.snapshot().active?.exercises[0].sets[0].completed_at).toBeNull();
  await set(7);
  expect(await store.complete()).toHaveProperty('workout');
  store.stop();
});

test('S1 first failed write does not lock out a fresh account on restart', async () => {
  const store = new SelfStore(
    'first-failed',
    {
      ...disk,
      multiSet: async () => {
        throw Error('full');
      },
    },
    api(),
  );
  await store.ready;
  expect(await store.replace(w)).toBe(false);
  store.stop();
  const restart = new SelfStore('first-failed', disk, api());
  await restart.ready;
  expect(restart.readFailed).toBe(false);
  expect(restart.snapshot().active).toBeNull();
  expect(await restart.replace(w)).toBe(true);
  restart.stop();
});

test('S3 failed bulk fill blocks completion until the same rows are saved', async () => {
  const hot = { ...disk, multiSet: jest.fn(disk.multiSet) };
  const store = new SelfStore('bulk', hot, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await store.act({ type: 'addSet', i: 0 });
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } });
  const fill = () => store.act({ type: 'fill', i: 0, j: 0, field: 'reps', direction: 1 });
  hot.multiSet.mockRejectedValueOnce(Error('full'));
  await fill().catch(() => {});
  expect(await store.complete()).toMatchObject({ missing: [0, 1] });
  await fill();
  await store.complete();
  store.stop();
  expect(store.snapshot().workouts.one.exercises[0].sets.map((s) => s.reps)).toEqual([7, 7]);
});

test('S1 stale hot marker cannot delete a newer published history', async () => {
  const store = new SelfStore('rollback', disk, api());
  await store.ready;
  await store.replace(w);
  const key = 'self.140.v2.rollback';
  const old = await disk.getItem(key);
  await store.complete();
  store.stop();
  await disk.multiSet([[key, old!]]);
  const restart = new SelfStore('rollback', disk, api());
  await restart.ready;
  restart.stop();
  expect(restart.snapshot().workouts[w.id]?.finished_at).toBeTruthy();
  const names = await fs.readdir(mockDir + '/' + key + '.data');
  expect(names.some((n) => n.startsWith('workouts-'))).toBe(true);
});

test('S3 adding a set cannot copy a failed number', async () => {
  const hot = { ...disk, multiSet: jest.fn(disk.multiSet) };
  const store = new SelfStore('addition', hot, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  hot.multiSet.mockRejectedValueOnce(Error('full'));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } }).catch(() => {});
  await store.act({ type: 'addSet', i: 0 });
  store.stop();
  expect(store.snapshot().active?.exercises[0].sets[1]?.reps).not.toBe(5);
});

test('S1 recovery backup survives an interrupted rename after a hot commit', async () => {
  const store = new SelfStore('publish', disk, api());
  await store.ready;
  await store.replace(w);
  const file = jest.requireMock<typeof import('expo-file-system')>('expo-file-system');
  const original = file.File.prototype.rename;
  let fail = true;
  const rename = jest.spyOn(file.File.prototype, 'rename').mockImplementation(function (
    this: InstanceType<typeof file.File>,
    name,
  ) {
    if (name.startsWith('commit.') && fail) {
      fail = false;
      throw Error('transient');
    }
    return original.call(this, name);
  });
  await store.complete();
  rename.mockRestore();
  store.stop();
  await fs.unlink(mockDir + '/self.140.v2.publish');
  const restart = new SelfStore('publish', disk, api());
  await restart.ready;
  restart.stop();
  expect(restart.snapshot().workouts[w.id]?.finished_at).toBeTruthy();
});

test('P13 a corrupt catalog leaves the pending workout intact and the store unreadable', async () => {
  const remote = api();
  remote.state.mockResolvedValue({
    ...SelfStateSchema.parse(samples.mode.response),
    exercises: Object.values(demoState('new').catalog),
  });
  const store = new SelfStore('corrupt', disk, remote);
  await store.ready;
  await store.replace(w);
  await store.refreshMode();
  store.stop();
  const path = mockDir + '/self.140.v2.corrupt.data/';
  const catalog = (await fs.readdir(path)).find((n) => n.startsWith('catalog.'));
  expect(catalog).toBeDefined();
  const old = await fs.readFile(path + catalog);
  await fs.writeFile(path + catalog, '{');
  const broken = new SelfStore('corrupt', disk, api());
  await broken.settled();
  broken.stop();
  expect(broken.readFailed).toBe(true);
  await fs.writeFile(path + catalog, old);
  const restored = new SelfStore('corrupt', disk, api());
  await restored.ready;
  restored.stop();
  expect(restored.snapshot().pending[w.id]).toBeTruthy();
});

test('S1 preserve files if both commit sources are older than an unresolved publication', async () => {
  const store = new SelfStore('ambiguous', disk, api());
  await store.ready;
  await store.replace(w);
  const key = 'self.140.v2.ambiguous';
  const old = await disk.getItem(key);
  const file = jest.requireMock<typeof import('expo-file-system')>('expo-file-system');
  const original = file.File.prototype.rename;
  const rename = jest.spyOn(file.File.prototype, 'rename').mockImplementation(function (
    this: InstanceType<typeof file.File>,
    name,
  ) {
    if (name.startsWith('commit.')) throw Error('cannot publish');
    return original.call(this, name);
  });
  await store.complete();
  rename.mockRestore();
  store.stop();
  await disk.multiSet([[key, old!]]);
  const dir = mockDir + '/' + key + '.data';
  const names = await fs.readdir(dir);
  const restart = new SelfStore('ambiguous', disk, api());
  await restart.ready;
  restart.stop();
  expect(await fs.readdir(dir)).toEqual(names);
  expect(restart.readFailed).toBe(true);
});

test('S3 undoing a switch restores failed input protection', async () => {
  const hot = { ...disk, multiSet: jest.fn(disk.multiSet) };
  const store = new SelfStore('switch-input', hot, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  hot.multiSet.mockRejectedValueOnce(Error('full'));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } }).catch(() => {});
  const switched = (await store.switchWorkout(start('two', ['b'], Date.now(), [])))!;
  await store.undoSwitch(switched.next, switched.previous!);
  expect(await store.complete()).toMatchObject({ missing: [0, 0] });
  store.stop();
});
