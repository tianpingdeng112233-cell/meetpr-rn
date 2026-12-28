import { afterEach, beforeEach, jest, expect, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient } from '@tanstack/react-query';
import { selfApi } from '@/api/domains/self-train';
import { setsRepository } from '@/api/domains/sets';
import { hasPriorTraining } from '../history';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const prior = (self: Parameters<typeof hasPriorTraining>[3] = null) =>
  hasPriorTraining('owner', new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }), () => true, self);
beforeEach(() => {
  jest.spyOn(setsRepository, 'range').mockResolvedValue({ logs: [] });
  jest.spyOn(selfApi, 'workouts').mockResolvedValue({ workouts: [], has_more: false, next: 0 });
});
afterEach(() => {
  jest.restoreAllMocks();
});
test('past self-training on another page counts even without coached logs', async () => {
  jest
    .mocked(selfApi.workouts)
    .mockResolvedValueOnce({ workouts: [{ deleted: true, id: 'old', revision: 1, sync_seq: 1 }], next: 1, has_more: true })
    .mockResolvedValueOnce({
      workouts: [{ workout_date: '2020-01-01', exercises: [{ sets: [{ completed_at: '2020-01-01T12:00:00Z' }] }] } as never],
      next: 2,
      has_more: false,
    });
  expect(await prior()).toBe(true);
});
test('a partial self history cannot classify a new student', async () => {
  jest.mocked(selfApi.workouts).mockRejectedValue(Error('offline'));
  await expect(prior()).rejects.toThrow();
});
test('empty or deleted sessions do not count, but older coached records do', async () => {
  jest
    .mocked(selfApi.workouts)
    .mockResolvedValueOnce({ workouts: [{ workout_date: '2020-01-01', exercises: [] } as never], has_more: false, next: 1 });
  expect(await prior()).toBe(false);
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [{ student_id: 'owner', logged_date: '2020-01-01' } as never] });
  expect(await prior()).toBe(true);
});

test('local blank sets are not history and unreadable local storage is not a new account', async () => {
  const self = {
    snapshot: () => ({ active: { workout_date: '2020-01-01', exercises: [{ sets: [{ completed_at: null }] }] }, workouts: {} }),
    readFailed: false,
  };
  expect(await prior(self as never)).toBe(false);
  self.readFailed = true;
  await expect(prior(self as never)).rejects.toThrow();
});

const key = 'training.set-sync.v1.owner';
const priorSet = {
  stableSetId: 'squat',
  loggedDate: '2020-01-01',
  log: { id: 'local:squat', student_id: 'owner', logged_date: '2020-01-01', plan_exercise_id: 'squat', set_index: 0 },
  remove: false,
};
test('only the last offline operation per set counts, even while the server still returns the deleted set', async () => {
  const deleted = { ...priorSet, remove: true };
  const another = { ...priorSet, stableSetId: 'bench', log: { ...priorSet.log, id: 'local:bench', plan_exercise_id: 'bench' } };
  const save = (pending: (typeof priorSet)[]) => AsyncStorage.setItem(key, JSON.stringify({ pending, confirmed: {} }));
  try {
    await save([priorSet, deleted]);
    expect(await prior()).toBe(false);
    jest.mocked(setsRepository.range).mockResolvedValue({ logs: [{ ...priorSet.log, id: 'server' } as never] });
    expect(await prior()).toBe(false);
    await save([priorSet, another, deleted]);
    expect(await prior()).toBe(true);
    await save([priorSet, deleted, priorSet]);
    expect(await prior()).toBe(true);
  } finally {
    await AsyncStorage.removeItem(key);
  }
});

test('startup sync draining a pending set during the query cannot erase yesterday’s training', async () => {
  await AsyncStorage.setItem(key, JSON.stringify({ pending: [priorSet], confirmed: {} }));
  jest.mocked(setsRepository.range).mockImplementationOnce(async () => {
    await AsyncStorage.removeItem(key);
    return { logs: [] };
  });
  try {
    expect(await prior()).toBe(true);
  } finally {
    await AsyncStorage.removeItem(key);
  }
});
