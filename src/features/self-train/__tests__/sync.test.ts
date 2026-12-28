import { expect, test, beforeEach, afterEach, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { t } from '@/i18n';
import { strength } from '../metrics';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import samples from '../../../../specs/140-self-train/contract-samples.json';
import { PageSchema, SelfStateSchema, selfApi } from '@/api/domains/self-train';
import { SelfStore, history } from '../store';
import { accept, initial } from '../sync';
import { toWire, fromWire, start, historyFor } from '../engine';
import { trainingLogCSV } from '../../account/csv';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
let mockDir: string;
beforeEach(async () => {
  mockMove.mockClear();
  mockDir = await fs.mkdtemp(tmpdir() + '/self140-');
});
afterEach(async () => {
  await fs.rm(mockDir, { recursive: true, force: true });
});
const disk = undefined;
const root = (owner: string) => mockDir + '/self.140.' + owner;
const mockRead = jest.fn((path: string) => fs.readFile(path, 'utf8'));
const mockMove = jest.fn(async ({ from, to }: { from: string; to: string }) => fs.rename(from, to));
jest.mock('expo-file-system/legacy', () => {
  const fs = jest.requireActual<typeof import('node:fs/promises')>('node:fs/promises');
  return {
    get documentDirectory() {
      return mockDir + '/';
    },
    moveAsync: (paths: { from: string; to: string }) => mockMove(paths),
    makeDirectoryAsync: (path: string) => fs.mkdir(path, { recursive: true }),
    readDirectoryAsync: (path: string) => fs.readdir(path),
    readAsStringAsync: (path: string) => mockRead(path),
    writeAsStringAsync: (path: string, value: string) => fs.writeFile(path, value),
    deleteAsync: (path: string) => fs.rm(path, { force: true }),
  };
});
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
test('late album link follows a completed set through undo and a cold read, never a reused row key', async () => {
  const remote = api();
  const target = { workoutId: 'late', exerciseId: 'squat', key: 0 };
  const uri = 'content://media/external/video/media/123';
  const now = Date.now();
  let store = new SelfStore('late', disk, remote);
  try {
    await store.ready;
    await store.replace(start('late', ['squat'], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
    const source = store.snapshot().active!;
    const result = await store.complete(now);
    const revision = store.snapshot().workouts.late.revision;
    expect(await store.attachVideo(target, uri, source)).toBe(true);
    expect(store.snapshot().workouts.late.revision).toBe(revision);
    expect(await result!.undo()).toBe(true);
    expect(store.snapshot().active!.exercises[0].sets[0].videoUri).toBe(uri);
    await store.complete(now);
    await store.continue('late', now + 1000);
    await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'removeSet', i: 0, j: 0 });
    await store.complete(now + 2000);
    await store.continue('late', now + 3000);
    expect(await store.attachVideo(target, uri, source)).toBe(false);
    const current = store.snapshot().active!;
    await store.complete(now + 4000);
    await store.continue('late', now + 5000);
    expect(await store.attachVideo(target, uri, current)).toBe(true);
    await store.complete(now + 6000);
    expect(await store.attachVideo(target, uri + '4', current)).toBe(true);
    store.stop();
    store = new SelfStore('late', disk, remote);
    await store.ready;
    expect(store.snapshot().workouts.late.exercises[0].sets[0].videoUri).toBe(uri + '4');
  } finally {
    store.stop();
  }
});

test('late album link reaches an unchecked warm-up kept in the same-day draft, undo and a cold read', async () => {
  const uri = 'content://media/external/video/media/124';
  const now = Date.now();
  const target = { workoutId: 'draft', exerciseId: 'squat', key: 1 };
  let store = new SelfStore('late-draft', disk, api());
  const videos = () => store.snapshot().active!.exercises[0].sets.map(row => row.videoUri);
  try {
    await store.ready;
    await store.replace(start('draft', ['squat'], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
    await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'set', i: 0, j: 1, values: { is_warmup: true, reps: 5 } });
    await store.act({ type: 'check', i: 0, j: 0, seconds: null }, now);
    const source = store.snapshot().active!;
    const result = await store.complete(now);
    expect(store.snapshot().workouts.draft.exercises[0].sets).toHaveLength(1);
    const revision = store.snapshot().workouts.draft.revision;
    expect(await store.attachVideo(target, uri, source)).toBe(true);
    expect(store.snapshot().workouts.draft.revision).toBe(revision);
    expect(await result!.undo()).toBe(true);
    expect(videos()).toEqual([undefined, uri]);
    await store.complete(now);
    store.stop();
    store = new SelfStore('late-draft', disk, api());
    await store.ready;
    expect(await store.continue('draft', now + 1000)).toBe(true);
    expect(videos()).toEqual([undefined, uri]);
  } finally {
    store.stop();
  }
});

test('late album link from a discarded continue is refused even when the rows look the same', async () => {
  const first = 'content://media/external/video/media/126';
  const now = Date.now();
  const store = new SelfStore('late-same', disk, api());
  const target = { workoutId: 'same', exerciseId: 'squat', key: 0 };
  try {
    await store.ready;
    await store.replace(start('same', ['squat'], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { is_warmup: true, weight_kg: 20, reps: 5 } });
    await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'set', i: 0, j: 1, values: { weight_kg: 140, reps: 5 } });
    await store.act({ type: 'check', i: 0, j: 1, seconds: null }, now);
    await store.attachVideo(target, first);
    await store.complete(now);
    await store.continue('same', now + 1000);
    const source = store.snapshot().active!;
    await store.discard();
    expect(await store.attachVideo(target, first + '9', source)).toBe(false);
    expect(store.snapshot().drafts.same.exercises[0].sets[0].videoUri).toBe(first);
  } finally {
    store.stop();
  }
});

test('late album link from a discarded continue never replaces a completed set video', async () => {
  const [a, b, c] = ['1', '2', '3'].map(n => 'content://media/external/video/media/13' + n);
  const now = Date.now();
  const store = new SelfStore('late-done', disk, api());
  const target = { workoutId: 'done', exerciseId: 'squat', key: 0 };
  try {
    await store.ready;
    await store.replace(start('done', ['squat'], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 80, reps: 5, rpe: 7 } });
    await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'set', i: 0, j: 1, values: { weight_kg: 80, reps: 5, rpe: 8 } });
    await store.attachVideo(target, a);
    await store.attachVideo({ ...target, key: 1 }, b);
    await store.complete(now);
    await store.continue('done', now + 1000);
    await store.act({ type: 'set', i: 0, j: 0, values: { rpe: 8 } });
    const source = store.snapshot().active!;
    await store.discard();
    expect(await store.attachVideo(target, c, source)).toBe(false);
    expect(store.snapshot().workouts.done.exercises[0].sets.map(row => row.videoUri)).toEqual([a, b]);
    await store.continue('done', now + 2000);
    expect(await store.attachVideo(target, c, source)).toBe(false);
    expect(store.snapshot().active!.exercises[0].sets.map(row => row.videoUri)).toEqual([a, b]);
  } finally {
    store.stop();
  }
});

test('a rewind that failed on a full disk is saved before a new workout replaces the corrupt one', async () => {
  let store = new SelfStore('full-active', disk, api());
  await store.ready;
  await store.pull();
  await store.replace({ ...w, id: 'running' });
  store.stop();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await fs.writeFile(root('full-active') + '/active.json', '{');
  mockMove.mockImplementationOnce(async () => { throw Error('ENOSPC'); });
  store = new SelfStore('full-active', disk, api());
  await store.ready;
  await store.replace(start('next', ['squat'], Date.now(), []));
  store.stop();
  store = new SelfStore('full-active', disk, api());
  await store.ready;
  expect(store.snapshot().active?.id).toBe('next');
  expect(store.snapshot().cursor).toBe(0);
  store.stop();
});

test('late album link after discarding a continued workout never lands on another warm-up', async () => {
  const first = 'content://media/external/video/media/125';
  const now = Date.now();
  const store = new SelfStore('late-discard', disk, api());
  const target = { workoutId: 'discard', exerciseId: 'squat', key: 1 };
  try {
    await store.ready;
    await store.replace(start('discard', ['squat'], now, []));
    for (let j = 0; j < 3; j++) await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'removeSet', i: 0, j: 0 });
    await store.act({ type: 'set', i: 0, j: 0, values: { is_warmup: true, weight_kg: 20, reps: 5 } });
    await store.act({ type: 'set', i: 0, j: 1, values: { is_warmup: true, weight_kg: 30, reps: 5 } });
    await store.act({ type: 'set', i: 0, j: 2, values: { weight_kg: 140, reps: 5 } });
    await store.act({ type: 'check', i: 0, j: 2, seconds: null }, now);
    await store.attachVideo(target, first);
    await store.complete(now);
    await store.continue('discard', now + 1000);
    const source = store.snapshot().active!;
    const key = source.exercises[0].sets.find(row => row.weight_kg === 30)!.key;
    await store.discard();
    await store.attachVideo({ ...target, key }, first + '9', source);
    expect(store.snapshot().drafts.discard.exercises[0].sets.map(row => row.videoUri)).toEqual([first, undefined, undefined]);
  } finally {
    store.stop();
  }
});

test.each([false, true])('a corrupt active workout is refilled from the first server page after a restart, disk full=%s', async full => {
  const offline = api();
  let store = new SelfStore('bad-active', disk, offline);
  await store.ready;
  await store.pull();
  expect(store.snapshot().cursor).toBeGreaterThan(0);
  await store.replace({ ...w, id: 'running' });
  store.stop();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await fs.writeFile(root('bad-active') + '/active.json', '{');
  if (full) mockMove.mockImplementationOnce(async () => { throw Error('ENOSPC'); });
  for (let i = 0; i < 2; i++) {
    store = new SelfStore('bad-active', disk, offline);
    await store.ready;
    expect(store.snapshot().cursor).toBe(0);
    store.stop();
  }
});

test('gallery links survive cold reads, active and finished 409, undo and continue without crossing the wire', async () => {
  const remote = api();
  const { id } = w;
  const exerciseId = w.exercises[0].exercise_id;
  const target = { workoutId: id, exerciseId, key: 0 };
  const videoUri = 'content://media/external/video/media/88';
  const now = Date.now();
  let store = new SelfStore('video', disk, remote);
  const restart = async () => {
    store.stop();
    store = new SelfStore('video', disk, remote);
    await store.ready;
  };
  try {
    await store.ready;
    await store.replace(start(id, [exerciseId], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
    await store.attachVideo(target, videoUri);
    await restart();
    expect(store.snapshot().active!.exercises[0].sets[0].videoUri).toBe(videoUri);
    await store.act({ type: 'check', i: 0, j: 0, seconds: null }, now);
    await store.act({ type: 'addSet', i: 0 });
    remote.put.mockRejectedValueOnce({ status: 409, envelope: { current: { ...samples.evening.response, revision: 10 } } })
      .mockResolvedValue(samples.evening.response);
    await store.flush();
    expect(store.snapshot().active!.revision).toBe(11);
    const result = await store.complete(now + 1000);
    await store.flush();
    expect(await result!.undo()).toBe(true);
    expect(store.snapshot().active!.exercises[0].sets.map(r => r.videoUri)).toEqual([videoUri, undefined]);
    await store.complete(now + 2000);
    await store.flush();
    const finished = store.snapshot().workouts[id];
    expect(trainingLogCSV([], new Map(), [finished])).not.toContain('content://');
    const server = { ...toWire(finished), id, revision: 25, sync_seq: 5 };
    server.exercises[0].sets.reverse();
    server.exercises[0].sets[1].weight_kg = 135;
    remote.put.mockRejectedValueOnce({ status: 409, envelope: { current: server } });
    await store.reflect(id, 'goal', 'local');
    await store.flush();
    expect(store.snapshot().workouts[id].revision).toBe(25);
    await restart();
    expect(store.snapshot().workouts[id].exercises[0].sets.map(r => r.videoUri)).toEqual([undefined, videoUri]);
    expect(await store.continue(id, now + 3000)).toBe(true);
    await store.flush();
    await restart();
    expect(store.snapshot().active!.exercises[0].sets[1]).toMatchObject({ videoUri, weight_kg: 135 });
    expect(JSON.stringify(remote.put.mock.calls)).not.toMatch(/videoUri|content:\/\//);
  } finally {
    store.stop();
  }
});

test('pull preserves duplicate check slots and unfinished videos, never another exercise, check or workout', async () => {
  const remote = api();
  remote.put.mockResolvedValue(samples.morning.response);
  let store = new SelfStore('clips', disk, remote);
  const now = Date.now();
  const clip = 'content://media/external/video/media/13';
  const draft = 'content://media/external/video/media/14';
  try {
    await store.ready;
    await store.replace(start('day', ['sq', 'bp'], now, []));
    for (const i of [0, 1]) await store.act({ type: 'set', i, j: 0, values: { reps: 5 } });
    await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'set', i: 0, j: 2, values: { reps: null } });
    await store.flush();
    const target = { workoutId: 'day', exerciseId: 'sq', key: 2 };
    await store.attachVideo(target, clip);
    await store.attachVideo({ ...target, key: 3 }, draft);
    expect(store.snapshot().pending).toEqual({});
    const before = store.snapshot().active!;
    await store.act({ type: 'removeSet', i: 0, j: 1 });
    await store.undoRemoval(before, 0, 1);
    await store.complete(now);
    await store.flush();
    const wire = toWire(store.snapshot().workouts.day);
    wire.exercises.reverse();
    const sq = wire.exercises[1].sets;
    sq[1].completed_at = sq[1].completed_at.replace('Z', '+00:00');
    sq.push({ ...sq[1], completed_at: new Date(now + 2000).toISOString() });
    const current = { ...wire, id: 'day', revision: 51, sync_seq: 1 };
    remote.workouts.mockResolvedValue({
      workouts: [current, { ...current, id: 'other', sync_seq: 2 }], next: 2, has_more: false,
    });
    await store.pull();
    store.stop();
    store = new SelfStore('clips', disk, remote);
    await store.ready;
    expect(JSON.stringify(store.snapshot().workouts.other)).not.toContain('content://');
    const repeat = start('repeat', ['sq'], now, history(store.snapshot()));
    expect(repeat.exercises[0].sets.map(r => r.videoUri)).toEqual([undefined, undefined, undefined]);
    expect(await store.continue('day', now + 4000)).toBe(true);
    expect(store.snapshot().active!.exercises.map(e => e.sets.map(r => r.videoUri)))
      .toEqual([[undefined], [undefined, clip, draft, undefined]]);
  } finally {
    store.stop();
  }
});

test.each([0, 1])('late album result for row %i after pull removed a simultaneous warm-up', async key => {
  const remote = api();
  remote.put.mockResolvedValue(samples.morning.response);
  const store = new SelfStore('late-pull', disk, remote);
  const videoUri = 'content://media/external/video/media/17';
  const now = Date.now();
  const exerciseId = w.exercises[0].exercise_id;
  try {
    await store.ready;
    await store.replace(start(w.id, [exerciseId], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5, is_warmup: true, weight_kg: 60 } });
    await store.act({ type: 'addSet', i: 0 });
    await store.act({ type: 'set', i: 0, j: 1, values: { weight_kg: 140 } });
    const source = store.snapshot().active!;
    await store.complete(now);
    await store.flush();
    const finished = store.snapshot().workouts[w.id];
    const incoming = { ...toWire(finished), id: w.id, revision: finished.revision + 1, sync_seq: 20 };
    incoming.exercises[0].sets.shift();
    incoming.exercises[0].sets[0].weight_kg = 145;
    remote.workouts.mockResolvedValue({ workouts: [incoming], next: 20, has_more: false });
    await store.pull();
    const linked = await store.attachVideo({ workoutId: w.id, exerciseId, key }, videoUri, source);
    expect(linked).toBe(key === 1);
    expect(store.snapshot().workouts[w.id].exercises[0].sets[0].videoUri).toBe(key === 1 ? videoUri : undefined);
  } finally {
    store.stop();
  }
});

test.each([false, true])('removing a simultaneous warm-up keeps only the working set video, filmed warm-up=%s', filmedWarmup => {
  const previous = fromWire(samples.morning.response);
  const { id } = previous;
  const move = previous.exercises[0];
  const videoUri = 'content://media/external/video/media/15';
  const warmup = { ...move.sets[0], is_warmup: true, weight_kg: 60, videoUri: filmedWarmup ? videoUri : undefined };
  const working = { ...warmup, key: 1, is_warmup: false, weight_kg: 140, videoUri: filmedWarmup ? undefined : videoUri };
  move.sets = [warmup, working];
  const state = { ...initial(), workouts: { [id]: previous } };
  const incoming = { ...toWire(previous), id, revision: previous.revision + 1, sync_seq: 20 };
  incoming.exercises[0].sets.shift();
  const merged = accept(state, [incoming]);
  expect(merged.workouts[id].exercises[0].sets[0].videoUri).toBe(working.videoUri);
  incoming.exercises[0].sets[0].weight_kg = 145;
  const edited = accept(state, [incoming]);
  expect(edited.workouts[id].exercises[0].sets[0].videoUri).toBe(working.videoUri);
});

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
  const store = new SelfStore('h', disk, remote);
  await store.ready;
  await store.replace(w);
  await store.act({ type: 'check', i: 0, j: 0, seconds: 60 });
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  mockMove.mockImplementationOnce(async ({ from, to }) => {
    await gate;
    await fs.rename(from, to);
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
  expect(Object.values(store.snapshot().marks.entries).filter((row) => row.dirty)).toHaveLength(1);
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

test.each([429, 503])('%i backs off while 400 skips only one workout and delivers the next', async (status) => {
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
});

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
  const store = new SelfStore('files', disk, remote);
  try {
    await store.ready;
    await store.pull();
    await store.refreshMode();
    const id = samples.morning.response.id;
    mockMove.mockRejectedValueOnce(Error('full'));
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
  mockMove.mockClear();
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } });
  const after = store.snapshot();
  expect(mockMove.mock.calls.map(([p]) => p.to)).toEqual([root('cache') + '/active.json']);
  mockMove.mockClear();
  expect(history(after)).toBe(list);
  expect(historyFor(history(after), lift)).toBe(last);
  expect(strength(history(after), after.catalog, after.entries, true)).toBe(pr);
  expect(strength(history(after), after.catalog, after.entries, false)).toBe(estimate);
  await store.reflect(list[0].id, 'goal', 'a');
  store.stop();
  expect(mockMove.mock.calls.map(([p]) => p.to)).toEqual([root('cache') + '/workouts/' + list[0].id + '.json']);
});

test('S1 failed completion stays editable and never reports success', async () => {
  const remote = api();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const store = new SelfStore('full', disk, remote);
  try {
    await store.ready;
    await store.replace(w);
    mockMove.mockRejectedValueOnce(Error('full'));
    const result = await store.complete();
    expect(result).toBeUndefined();
    expect(store.snapshot().active?.id).toBe(w.id);
    expect(alert).toHaveBeenCalledWith(t('training.restRing.saveError'));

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

test('S1 collect expired drafts and removed history only after commit', async () => {
  const store = new SelfStore('gc', disk, api());
  await store.ready;
  const now = Date.now();
  await store.replace(start('one', ['squat', 'bench'], now, []));
  await store.act({ type: 'set', i: 1, j: 0, values: { reps: 5 } });
  await store.complete(now);
  await store.continue('one', now);
  expect(await fs.readdir(root('gc') + '/workouts')).toEqual(['one.json']);
  await store.reconcile(now + 86400000);
  store.stop();
  expect(await fs.readdir(root('gc') + '/drafts')).toEqual([]);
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
  const store = new SelfStore('direct', disk, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  const set = (reps: number) => store.act({ type: 'set', i: 0, j: 0, values: { reps } });
  await set(5);
  mockMove.mockRejectedValueOnce(Error('full'));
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
  const store = new SelfStore('first-failed', disk, api());
  mockMove.mockRejectedValueOnce(Error('full'));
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
  const store = new SelfStore('bulk', disk, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await store.act({ type: 'addSet', i: 0 });
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } });
  const fill = () => store.act({ type: 'fill', i: 0, j: 0, field: 'reps', direction: 1 });
  mockMove.mockRejectedValueOnce(Error('full'));
  await fill().catch(() => {});
  expect(await store.complete()).toMatchObject({ missing: [0, 1] });
  await fill();
  await store.complete();
  store.stop();
  expect(store.snapshot().workouts.one.exercises[0].sets.map((s) => s.reps)).toEqual([7, 7]);
});

test('S3 adding a set cannot copy a failed number', async () => {
  const store = new SelfStore('addition', disk, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  mockMove.mockRejectedValueOnce(Error('full'));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } }).catch(() => {});
  await store.act({ type: 'addSet', i: 0 });
  store.stop();
  expect(store.snapshot().active?.exercises[0].sets[1]?.reps).not.toBe(5);
});

test('S3 undoing a switch saves the last visible failed input', async () => {
  const store = new SelfStore('switch-input', disk, api());
  await store.ready;
  await store.replace(start('one', ['a'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  mockMove.mockRejectedValueOnce(Error('full'));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } }).catch(() => {});
  const switched = (await store.switchWorkout(start('two', ['b'], Date.now(), [])))!;
  await store.undoSwitch(switched.next.id);
  expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(7);
  store.stop();
});

test('P24 foreground checks expiry only before network I/O', async () => {
  const remote = api();
  const store = new SelfStore('once', disk, remote);
  await store.ready;
  const at = new Date(2026, 11, 27, 5).getTime();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(at);
  try {
    await store.replace(start('z', ['s'], at - 280 * 60000, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
    const check = { type: 'check', i: 0, j: 0, seconds: null } as const;
    await store.act(check, at - 120 * 60000);
    remote.state.mockImplementation(async () => {
      await store.act(check);
      await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } });
      return SelfStateSchema.parse(samples.mode.response);
    });
    await store.refresh('foreground');
    expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(7);
  } finally {
    clock.mockRestore();
    store.stop();
  }
});

test('P30 rapid extend and end apply to the same trigger, even before the first write finishes', async () => {
  const store = new SelfStore('rapid', disk, api());
  await store.ready;
  await store.replace(w);
  const check = { type: 'check', i: 0, j: 0, seconds: 60 } as const;
  await store.act(check);
  await store.act(check);
  const before = store.snapshot().active!;
  const extend = store.act({ type: 'rest', rest: { ...before.rest!, total: 75 } }, Date.now(), before);
  const stop = store.act({ type: 'rest', rest: null }, Date.now(), before);
  await Promise.all([extend, stop]);
  store.stop();
  const cold = new SelfStore('rapid', disk, api());
  await cold.ready;
  cold.stop();
  expect(cold.snapshot().active?.rest).toBeNull();
});

test('P25 a newer deletion survives the cursor and a restart before PUT acknowledgement', async () => {
  const remote = api();
  const id = samples.morning.response.id;
  const store = new SelfStore('late', disk, remote);
  await store.ready;
  await store.pull();
  await store.reflect(id, 'goal', 'edited');
  const revision = store.snapshot().workouts[id].revision;
  remote.workouts.mockResolvedValue({
    workouts: [{ id, revision: revision + 1, sync_seq: 6, deleted: true }],
    next: 6,
    has_more: false,
  });
  await store.pull();
  expect(store.snapshot().workouts[id].reflection?.goal).toBe('edited');
  store.stop();
  remote.put.mockResolvedValue(samples.morning.response);
  const cold = new SelfStore('late', disk, remote);
  await cold.ready;
  await cold.flush();
  cold.stop();
  expect(cold.snapshot().cursor).toBe(6);
  expect(cold.snapshot().workouts[id]).toBeUndefined();
});

test('S2 continue merges newer checked rows with local blanks and notes without duplicate keys', async () => {
  const remote = api();
  remote.put.mockResolvedValue(samples.morning.response);
  const store = new SelfStore('merge', disk, remote);
  await store.ready;
  const now = Date.now();
  await store.replace(start('one', ['sq', 'bp'], now, []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await store.act({ type: 'note', i: 1, note: 'local' });
  await store.complete(now);
  await store.flush();
  const saved = store.snapshot().workouts.one;
  const wire = toWire(saved);
  const sets = wire.exercises[0].sets;
  sets.push({ ...sets[0], reps: 9 });
  remote.workouts.mockResolvedValue({
    workouts: [{ ...wire, id: 'one', revision: 9, sync_seq: 9 }],
    next: 9,
    has_more: false,
  });
  await store.pull();
  await store.continue('one', now);
  await store.act({ type: 'addSet', i: 1 });
  store.stop();
  const moves = store.snapshot().active!.exercises;
  expect(moves[0].sets.map((r) => r.reps)).toEqual([5, 9]);
  expect(moves[1].note).toBe('local');
  expect(new Set(moves.flatMap((m) => m.sets.map((r) => r.key))).size).toBe(4);
});

test.each(['complete', 'background'])('%s forces another send after a busy PUT fails', async (reason) => {
  const remote = api();
  let fail!: () => void;
  const started = new Promise<void>((resolve) =>
    remote.put
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            fail = () => reject(Error('offline'));
            resolve();
          }),
      )
      .mockResolvedValue(samples.evening.response),
  );
  const store = new SelfStore('busy', disk, remote);
  await store.ready;
  await store.replace(w);
  const first = store.flush();
  await started;
  if (reason === 'complete') await store.complete();
  else await store.act({ type: 'name', name: 'latest' });
  const background = reason === 'background' && store.flush();
  fail();
  await Promise.all([first, background]);
  store.stop();
  expect(remote.put).toHaveBeenCalledTimes(2);
  expect(store.snapshot().pending).toEqual({});
});

test('entering self starts a pull while a previous state read is unresolved', async () => {
  const remote = api();
  let release!: () => void;
  remote.state.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(SelfStateSchema.parse(samples.newStudent.response));
      }),
  );
  const store = new SelfStore('entry', disk, remote);
  await store.ready;
  const old = store.refreshMode();
  await store.choose('self');
  expect(remote.workouts).toHaveBeenCalledWith(0);
  release();
  await old;
  await store.pull();
  await store.flush();
  store.stop();
  expect(store.snapshot().mode).toBe('self');
});

test.each(['before rename', 'after workout', 'after draft', 'after cleanup'])(
  'S1 interruption %s during completion',
  async (point) => {
    const owner = 'finish';
    const store = new SelfStore(owner, disk, api());
    await store.ready;
    const now = Date.now();
    await store.replace(start('one', ['a', 'b'], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } });
    await store.act({ type: 'note', i: 1, note: 'saved' });
    const dir = root(owner);
    const active = await fs.readFile(dir + '/active.json');
    await store.complete(now);
    await store.flush();
    store.stop();
    if (point !== 'after cleanup') await fs.writeFile(dir + '/active.json', active);
    if (point === 'before rename' || point === 'after workout')
      await fs.rename(dir + '/drafts/one.json', dir + '/drafts/one.json.tmp');
    if (point === 'before rename') await fs.rename(dir + '/workouts/one.json', dir + '/workouts/one.json.tmp');
    const cold = new SelfStore(owner, disk, api());
    await cold.ready;
    expect(cold.readFailed).toBe(false);
    expect(Object.keys(cold.snapshot().pending)).toEqual(['one']);
    if (point === 'before rename') {
      expect(cold.snapshot().active?.exercises[0].sets[0].reps).toBe(7);
      expect(cold.snapshot().workouts.one).toBeUndefined();
    } else {
      expect(cold.snapshot().active).toBeNull();
      expect(cold.snapshot().workouts.one.exercises).toHaveLength(1);
      await cold.continue('one', now);
      expect(cold.snapshot().active?.exercises[1].note).toBe('saved');
    }
    cold.stop();
  },
);

test.each(['before rename', 'after rename', 'after discard'])(
  'S1 continuation interruption %s retains the original',
  async (point) => {
    const store = new SelfStore('again', disk, api());
    await store.ready;
    const now = Date.now();
    await store.replace(start('one', ['a'], now, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 3 } });
    await store.complete(now);
    await store.flush();
    const original = await fs.readFile(root('again') + '/workouts/one.json', 'utf8');
    if (point === 'before rename') mockMove.mockRejectedValueOnce(Error('killed'));
    await store.continue('one', now);
    expect(await fs.readFile(root('again') + '/workouts/one.json', 'utf8')).toBe(original);
    if (point === 'after discard') {
      const path = root('again') + '/active.json';
      const active = await fs.readFile(path);
      await store.discard();
      await fs.writeFile(path, active);
    }
    store.stop();
    const cold = new SelfStore('again', disk, api());
    await cold.ready;
    cold.stop();
    if (point === 'after rename') {
      expect(cold.snapshot().active?.original?.id).toBe('one');
      expect(history(cold.snapshot())).toHaveLength(0);
    } else {
      expect(cold.snapshot().active).toBeNull();
      expect(cold.snapshot().workouts.one.exercises[0].sets[0].reps).toBe(3);
    }
  },
);

test.each(['active', 'workouts/one', 'drafts/one', 'days', 'entries', 'profile', 'catalog', 'coached/2026-12-27'])(
  'S1 isolates corrupt %s across restarts',
  async (name) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const store = new SelfStore('bad', disk, api());
    await store.ready;
    await store.pull();
    await store.replace({ ...w, id: 'good' });
    store.stop();
    const path = root('bad') + '/' + name + '.json';
    await fs.writeFile(path, '{');
    const critical = !name.startsWith('drafts') && !name.startsWith('coached') && name !== 'catalog';
    for (let i = 0; i < 2; i++) {
      const cold = new SelfStore('bad', disk, api());
      await cold.ready;
      expect(cold.readFailed).toBe(critical);
      expect(cold.snapshot().workouts[samples.morning.response.id]).toBeDefined();
      if (name !== 'active') expect(cold.snapshot().active?.id).toBe('good');
      await cold.setAlways(true);
      cold.stop();
      expect(await fs.readFile(path + '.bad', 'utf8')).toBe('{');
    }
    expect(alert.mock.calls.length > 0).toBe(critical);
    alert.mockRestore();
  },
);

test.each([0, 1, 2])('switch interrupted after %i renames never loses both workouts', async (n) => {
  const store = new SelfStore('change', disk, api());
  await store.ready;
  await store.replace(start('first', ['sq'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 8 } });
  for (let i = 0; i < n; i++) mockMove.mockImplementationOnce(({ from, to }) => fs.rename(from, to));
  if (n < 2) mockMove.mockRejectedValueOnce(Error('interrupted'));
  await store.replace(start('second', ['bp'], Date.now(), []));
  store.stop();
  const cold = new SelfStore('change', disk, api());
  await cold.ready;
  cold.stop();
  expect(cold.snapshot().active?.id).toBe(n ? 'second' : 'first');
  if (n) expect(cold.snapshot().deleted.first).toBe(3);
  else expect(cold.snapshot().active?.exercises[0].sets[0].reps).toBe(8);
});
test('a failed draft rename after saving history cannot leave a stale editable workout in memory', async () => {
  const store = new SelfStore('partial', disk, api());
  await store.ready;
  await store.replace(start('first', ['sq', 'bp'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 8 } });
  mockMove.mockImplementationOnce(({ from, to }) => fs.rename(from, to)).mockRejectedValueOnce(Error('full'));
  await store.complete();
  await store.flush();
  store.stop();
  expect(store.snapshot().active).toBeNull();
  const cold = new SelfStore('partial', disk, api());
  await cold.ready;
  cold.stop();
  expect(cold.snapshot().drafts.first.exercises).toHaveLength(2);
});

test('S2 temporarily empty remote workout does not erase the local draft on restart', async () => {
  const remote = api();
  remote.put.mockResolvedValue(samples.morning.response);
  const store = new SelfStore('empty', disk, remote);
  await store.ready;
  const now = Date.now();
  await store.replace(start('same', ['one', 'two'], now, []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await store.act({ type: 'note', i: 1, note: 'still here' });
  await store.complete();
  await store.flush();
  const wire = { ...toWire(store.snapshot().workouts.same), id: 'same', revision: 9, sync_seq: 9 };
  remote.workouts.mockResolvedValue({
    workouts: [{ ...wire, exercises: [], finished_at: null }],
    next: 9,
    has_more: false,
  });
  await store.pull();
  expect(history(store.snapshot())).toHaveLength(0);
  store.stop();
  const cold = new SelfStore('empty', disk, remote);
  await cold.ready;
  remote.workouts.mockResolvedValue({ workouts: [{ ...wire, revision: 10 }], next: 10, has_more: false });
  await cold.pull();
  await cold.continue('same', now);
  cold.stop();
  expect(cold.snapshot().active?.exercises[1]?.note).toBe('still here');
});

test('S1 isolation failure on a corrupt file keeps other files editable', async () => {
  const store = new SelfStore('isolate', disk, api());
  await store.ready;
  await store.replace(start('good', ['sq'], Date.now(), []));
  store.stop();
  const path = root('isolate') + '/workouts/bad.json';
  await fs.writeFile(path, '{');
  mockMove.mockRejectedValueOnce(Error('full'));
  const cold = new SelfStore('isolate', disk, api());
  await cold.ready;
  await cold.act({ type: 'name', name: 'editable' });
  cold.stop();
  expect(cold.readFailed).toBe(true);
  expect(cold.snapshot().active?.name).toBe('editable');
});

test('S1 re-fetches a quarantined workout even after a second offline restart', async () => {
  const remote = api();
  const id = samples.morning.response.id;
  const store = new SelfStore('missing', disk, remote);
  await store.ready;
  await store.pull();
  store.stop();
  await fs.writeFile(root('missing') + '/workouts/' + id + '.json', '{');
  const offline = new SelfStore('missing', disk, remote);
  await offline.ready;
  offline.stop();
  const cold = new SelfStore('missing', disk, remote);
  await cold.ready;
  await cold.pull();
  cold.stop();
  expect(remote.workouts).toHaveBeenLastCalledWith(0);
  expect(cold.snapshot().workouts[id]).toBeDefined();
});

test('switch interrupted before tombstone and followed by remote update still queues the deletion', async () => {
  const remote = api();
  const store = new SelfStore('next', disk, remote);
  await store.ready;
  await store.replace(start('first', ['sq'], Date.now(), []));
  mockMove.mockImplementationOnce(({ from, to }) => fs.rename(from, to)).mockRejectedValueOnce(Error('full'));
  await store.replace(start(w.id, ['bp'], Date.now(), []));
  await store.pull();
  store.stop();
  const cold = new SelfStore('next', disk, remote);
  await cold.ready;
  cold.stop();
  expect(cold.snapshot().pending.first?.revision).toBe(2);
});

test('S3 one 200-item page enumerates existing history only once', () => {
  const s = initial();
  const read = jest.fn(() => w);
  Object.defineProperty(s.workouts, w.id, { enumerable: true, get: read });
  const page = Array.from({ length: 200 }, (_, i) => ({ ...samples.morning.response, id: 'workout-' + i }));
  const next = accept(s, page);
  expect(Object.keys(next.workouts)).toHaveLength(201);
  expect(read).toHaveBeenCalledTimes(1);
  expect(Object.keys(s.workouts)).toEqual([w.id]);
});

test.each([0, 1, 2, 3])('S1 interrupted page after %i renames replays safely with the durable cursor', async n => {
  const remote = api();
  const store = new SelfStore('page', disk, remote);
  await store.ready;
  for (let i = 0; i < n; i++) mockMove.mockImplementationOnce(({ from, to }) => fs.rename(from, to));
  if (n < 3) mockMove.mockRejectedValueOnce(Error('interrupted'));
  await store.pull().catch(() => undefined);
  store.stop();
  const cold = new SelfStore('page', disk, remote);
  await cold.ready;
  expect(cold.snapshot().cursor).toBe(n < 3 ? 0 : 2);
  expect(history(cold.snapshot())).toHaveLength(Math.min(n, 2));
  await cold.pull();
  cold.stop();
  expect(history(cold.snapshot())).toHaveLength(2);
  expect(cold.snapshot().cursor).toBe(2);
});

test('P25 a delayed PUT response applies the higher revision pulled in flight', async () => {
  const remote = api();
  const store = new SelfStore('in-flight', disk, remote);
  await store.ready;
  await store.pull();
  const current = samples.morning.response;
  const id = current.id;
  await store.reflect(id, 'goal', 'device A');
  let release!: () => void;
  const started = new Promise<void>(resolve => {
    remote.put.mockImplementationOnce(() => new Promise(done => {
      release = () => done(current);
      resolve();
    }));
  });
  const sending = store.flush();
  await started;
  const revision = store.snapshot().workouts[id].revision + 1;
  remote.workouts.mockResolvedValue({ workouts: [{ ...current, name: 'device B', revision }], next: 6, has_more: false });
  await store.pull();
  expect(store.snapshot().workouts[id].reflection?.goal).toBe('device A');
  release();
  await sending;
  store.stop();
  expect(store.snapshot().workouts[id].name).toBe('device B');
  expect(store.snapshot().pending).toEqual({});
});

test('S1 transient read preserves the file and retry recovers unsent edits', async () => {
  const remote = api();
  const store = new SelfStore('retry', disk, remote);
  await store.ready;
  await store.replace(start('one', ['squat'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 99 } });
  store.stop();
  const path = root('retry') + '/active.json';
  const bytes = await fs.readFile(path);
  mockRead.mockRejectedValueOnce(Error('temporary'));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const cold = new SelfStore('retry', disk, remote);
  await cold.ready;
  expect(cold.readFailed).toBe(true);
  expect(await fs.readFile(path)).toEqual(bytes);
  expect(await cold.replace(start('two', [], Date.now(), []))).toBe(false);
  const retry = alert.mock.calls.at(-1)?.[2]?.find(b => b.text === t('student.setSync.retry'));
  expect(retry).toBeDefined();
  await retry?.onPress?.();
  await cold.settled();
  expect(cold.readFailed).toBe(false);
  expect(cold.snapshot().active?.exercises[0].sets[0].weight_kg).toBe(99);
  expect(cold.snapshot().pending.one.revision).toBe(2);
  cold.stop();
  alert.mockRestore();
});

test('S2 repeated profiles skip unchanged days and PR files', async () => {
  const remote = api();
  const store = new SelfStore('same-state', disk, remote);
  await store.ready;
  for (const sample of [samples.newStudent.response, samples.mode.response]) {
    remote.state.mockImplementation(async () => SelfStateSchema.parse(sample));
    await store.refreshMode();
    mockMove.mockClear();
    await store.refreshMode();
    expect(mockMove.mock.calls.map(([{ to }]) => to)).toEqual([]);
  }
  store.stop();
});

test('P36 continue sends server order and cleared notes while retaining unfinished slots', async () => {
  const remote = api();
  remote.put.mockResolvedValue(samples.morning.response);
  const store = new SelfStore('order', disk, remote);
  await store.ready;
  await store.replace(start('day', ['sq', 'bp', 'row'], Date.now(), []));
  for (const i of [0, 1]) await store.act({ type: 'set', i, j: 0, values: { reps: 5 } });
  await store.act({ type: 'note', i: 0, note: 'old' });
  await store.act({ type: 'note', i: 2, note: 'local' });
  await store.act({ type: 'addSet', i: 0 });
  await store.act({ type: 'set', i: 0, j: 1, values: { reps: null } });
  await store.complete();
  await store.flush();
  const wire = toWire(store.snapshot().workouts.day);
  wire.exercises[0].note = null;
  wire.exercises.reverse();
  remote.workouts.mockResolvedValue({ workouts: [{ ...wire, id: 'day', revision: 21, sync_seq: 9 }], next: 9, has_more: false });
  await store.pull();
  await store.continue('day');
  await store.flush();
  store.stop();
  expect(remote.put.mock.calls.at(-1)?.[1].exercises).toEqual(wire.exercises);
  const moves = store.snapshot().active!.exercises;
  expect(moves[1].sets.map(r => r.reps)).toEqual([5, null]);
  expect(moves[2].note).toBe('local');
});

test('P34 folding a continued workout still allows undo after restart, a new check expires it', async () => {
  let store = new SelfStore('fold', disk, api());
  await store.ready;
  await store.replace(start('b', ['sq'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 4 } });
  await store.complete();
  await store.flush();
  await store.replace(start('a', ['row'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 99 } });
  const change = (await store.switchWorkout('b'))!;
  await store.expand('b');
  store.stop();
  store = new SelfStore('fold', disk, api());
  await store.ready;
  expect(await store.undoSwitch(change.next.id)).toBe(true);
  expect(store.snapshot().active?.exercises[0].sets[0].weight_kg).toBe(99);
  expect(store.snapshot().deleted.a).toBeUndefined();
  await store.continue('b');
  const toggle = { type: 'check', i: 0, j: 0, seconds: null } as const;
  await store.act(toggle);
  await store.act(toggle);
  await store.act(toggle);
  expect(await store.undoSwitch('b')).toBe(false);
  expect(store.snapshot().active?.id).toBe('b');
  store.stop();
});

test.each([false, true])('P37 switching back after a 409 beats the highest revision on cold read, active write fails=%s', async fail => {
  const remote = api();
  const store = new SelfStore('rebase', disk, remote);
  await store.ready;
  await store.pull();
  await store.continue(w.id, Date.parse(w.started_at));
  await store.act({ type: 'check', i: 0, j: 0, seconds: null });
  await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 99 } });
  const change = (await store.switchWorkout(start('other', ['sq'], Date.now(), [])))!;
  remote.put.mockRejectedValueOnce({ status: 409, envelope: { current: { ...samples.evening.response, revision: 33 } } });
  if (fail) mockMove.mockImplementationOnce(({ from, to }) => fs.rename(from, to)).mockRejectedValueOnce(Error('full'));
  await store.flush();
  expect(store.snapshot().workouts[w.id].revision).toBe(33);
  await store.undoSwitch(change.next.id);
  store.stop();
  const cold = new SelfStore('rebase', disk, remote);
  await cold.ready;
  cold.stop();
  expect(cold.snapshot().active?.revision).toBe(34);
  expect(cold.snapshot().active?.exercises[0].sets[0].weight_kg).toBe(99);
  expect(cold.snapshot().pending[w.id].acked).toBe(33);
});

test('P35 interrupted undo carries the prior continuation draft through abandon and restart', async () => {
  const store = new SelfStore('restore', disk, api());
  await store.ready;
  await store.replace(start('day', ['sq', 'bp'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 4 } });
  await store.act({ type: 'note', i: 1, note: 'plan' });
  await store.complete();
  await store.continue('day');
  await store.act({ type: 'set', i: 1, j: 0, values: { reps: 2 } });
  const done = await store.complete();
  await store.flush();
  mockMove.mockImplementationOnce(({ from, to }) => fs.rename(from, to)).mockRejectedValueOnce(Error('full'));
  expect(await done!.undo()).toBe(true);
  store.stop();
  const cold = new SelfStore('restore', disk, api());
  await cold.ready;
  await cold.discard();
  cold.stop();
  const again = new SelfStore('restore', disk, api());
  await again.ready;
  await again.continue('day');
  again.stop();
  expect(again.snapshot().active?.exercises[1]?.note).toBe('plan');
});

test.each(['new check', 'reflection', 'another finish'])('completion undo observes %s without relying on object identity', async reason => {
  const remote = api();
  const store = new SelfStore('new-check', disk, remote);
  await store.ready;
  const latest: Awaited<ReturnType<typeof selfApi.put>> = { ...samples.evening.response, revision: 40 };
  if (reason === 'new check') latest.exercises = latest.exercises.map(e => ({ ...e, sets: [...e.sets, e.sets[0]] }));
  if (reason === 'reflection') latest.reflection = { goal: 'new', achieved: null, improve: null };
  remote.put.mockRejectedValueOnce({ status: 409, envelope: { current: latest } });
  await store.replace(w);
  const done = await store.complete();
  await store.flush();
  if (reason === 'another finish') {
    await store.continue(w.id, Date.parse(w.started_at));
    await store.complete();
    await store.flush();
  }
  expect(await done!.undo()).toBe(reason === 'reflection');
  if (reason === 'reflection') expect(store.snapshot().active?.reflection?.goal).toBe('new');
  else expect(store.snapshot().active).toBeNull();
  store.stop();
});

test('S1 retry runs missed foreground expiry and incremental refresh', async () => {
  const remote = api();
  remote.state.mockResolvedValue(SelfStateSchema.parse(samples.mode.response));
  const seed = initial();
  seed.mode = 'self';
  seed.active = start('old', ['squat'], Date.now() - 86400000, []);
  const read = jest.fn(async () => seed).mockRejectedValueOnce(Error('busy'));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const store = new SelfStore('expired', { read, write: async () => {} }, remote);
  await store.refresh('foreground');
  const retry = alert.mock.calls.at(-1)?.[2]?.find(b => b.text === t('student.setSync.retry'));
  await retry?.onPress?.();
  await store.settled();
  expect(store.snapshot().active).toBeNull();
  expect(remote.workouts).toHaveBeenCalledWith(0);
  store.stop();
  alert.mockRestore();
});

test('P37 a late 409 during switch contributes to undo even when the local request changed', async () => {
  const remote = api();
  const store = new SelfStore('delayed', disk, remote);
  await store.ready;
  await store.pull();
  await store.continue(w.id, Date.parse(w.started_at));
  await store.act({ type: 'check', i: 0, j: 0, seconds: null });
  let reject!: (reason: unknown) => void;
  const started = new Promise<void>(resolve => {
    remote.put.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; resolve(); }));
  });
  const sending = store.flush();
  await started;
  await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 99 } });
  await store.switchWorkout(start('other', [], Date.now(), []));
  reject({ status: 409, envelope: { current: { ...samples.evening.response, revision: 33 } } });
  await sending;
  await store.undoSwitch('other');
  store.stop();
  expect(store.snapshot().active?.revision).toBe(34);
  expect(store.snapshot().active?.exercises[0].sets[0].weight_kg).toBe(99);
});

test('P37 a failed cursor write cannot lower the revision already learned during a switch', async () => {
  const remote = api();
  remote.put.mockResolvedValue(samples.evening.response);
  const store = new SelfStore('cursor', disk, remote);
  await store.ready;
  await store.pull();
  await store.continue(w.id, Date.parse(w.started_at));
  await store.act({ type: 'check', i: 0, j: 0, seconds: null });
  await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 99 } });
  await store.switchWorkout(start('other', [], Date.now(), []));
  await store.flush();
  remote.workouts.mockResolvedValue({ workouts: [{ ...samples.evening.response, revision: 33 }], next: 9, has_more: false });
  mockMove.mockImplementation(async ({ from, to }) => {
    if (to.endsWith('profile.json')) throw Error('cursor');
    await fs.rename(from, to);
  });
  try {
    await expect(store.pull()).rejects.toThrow('cursor');
  } finally {
    mockMove.mockImplementation(({ from, to }) => fs.rename(from, to));
  }
  expect(await store.undoSwitch('other')).toBe(true);
  store.stop();
  const cold = new SelfStore('cursor', disk, remote);
  await cold.ready;
  cold.stop();
  expect(cold.snapshot().active?.revision).toBe(34);
  expect(cold.snapshot().active?.exercises[0].sets[0].weight_kg).toBe(99);
});
