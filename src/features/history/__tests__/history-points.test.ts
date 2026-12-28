import { beforeEach, expect, jest, test } from '@jest/globals';
import { InMemoryE1RMRepository, type E1RMHistoryPoint } from '@/domain/e1rm';
import { replayE1RMHistoryPoints } from '@/features/history/summary-model';
import { loadGrowthHistory } from '../history-points';
import { buildGrowthCurves, growthSnapshot, historyStats, chartBuckets } from '../model';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AsyncStorageE1RMRepository } from '@/features/training/storage';
import { STORAGE_KEYS } from '@/features/training/constants';
import type { SetLog } from '@/api/domains';

test('growth displays stored points even when their source logs are missing, retaining equal-valued days', async () => {
  const points: E1RMHistoryPoint[] = ['2026-09-10', '2026-09-12', '2026-09-14'].map((date, index) => ({
    id: `saved-${index}`, studentId: 'student', exerciseId: 'squat', setLogId: `missing-${index}`,
    computedAt: new Date(`${date}T12:00:00Z`), e1RMKg: index === 2 ? 195 : 190,
    sourceWeightKg: index === 2 ? 156 : 152, sourceReps: 5, sourceRPE: 8, confidence: 'normal', origin: 'imported',
  }));
  const repository = new InMemoryE1RMRepository(points);
  const families = new Map([['squat', 'squat' as const]]);
  const saved = await loadGrowthHistory(repository, 'student', [], families);
  const curves = buildGrowthCurves([], families, new Date('2026-09-21'), saved);
  const snapshot = growthSnapshot(curves.squat, 'all');
  expect(snapshot.samples.map(sample => sample.winnerPointId)).toEqual(['saved-0', 'saved-1', 'saved-2']);
  expect(snapshot.samples.map(sample => sample.valueKg)).toEqual([190, 190, 195]);
  expect(snapshot.currentKg).toBe(195);
});

test('replayed server calibration retains both RPE sources and an existing saved point is never recalculated', async () => {
  const log: SetLog = { id: 'log', student_id: 'student', plan_exercise_id: null, exercise_id: 'squat', set_index: 0,
    weight_kg: '152', reps: 5, rpe: '9', coach_rpe: '8', completed: true, failed: false, assumed: false, adhoc: true,
    logged_date: '2026-09-14', logged_at: '2026-09-14T12:00:00Z' };
  const repository = new InMemoryE1RMRepository();
  const families = new Map([['squat', 'squat' as const]]);
  const points = await loadGrowthHistory(repository, 'student', [log], families);
  expect(points[0].e1RMKg).toBeCloseTo(187.423, 3);
  expect(points[0].origin).toBe('logged');
  expect(points[0].sourceRPE).toBe(9);
  expect(points[0].sourceCoachRPE).toBe(8);
  const reloaded = await loadGrowthHistory(repository, 'student', [{ ...log, weight_kg: '200' }], families);
  expect(reloaded[0]).toEqual(points[0]);
});

test('a coach-calibrated stored point participates using its effective RPE without rewriting the saved value', () => {
  const point: E1RMHistoryPoint = {
    id: 'calibrated', studentId: 'student', exerciseId: 'squat', setLogId: 'log',
    computedAt: new Date('2026-09-14T12:00:00Z'), e1RMKg: 190,
    sourceWeightKg: 152, sourceReps: 5, sourceRPE: 6, sourceCoachRPE: 8, confidence: 'normal', origin: 'logged',
  };
  const curves = buildGrowthCurves([], new Map([['squat', 'squat']]), new Date('2026-09-21'), [point]);
  expect(growthSnapshot(curves.squat, 'all').currentKg).toBe(190);
});

test('replay admits only eligible real logs and breaks equal timestamps by set identity', () => {
  const log: SetLog = { id: 'a', student_id: 'student', plan_exercise_id: null, exercise_id: 'deadlift', set_index: 0,
    weight_kg: '100', reps: 1, rpe: '10', coach_rpe: null, completed: true, failed: false, assumed: false, adhoc: false,
    logged_date: '2026-09-14', logged_at: '2026-09-14T12:00:00Z' };
  const points = replayE1RMHistoryPoints([
    { ...log, id: 'b', weight_kg: '150' }, log,
    { ...log, id: 'assumed', assumed: true },
    { ...log, id: 'high-reps', reps: 10 },
  ], new Map([['deadlift', 'deadlift']]), 'deadlift');
  expect(points.map(point => [point.setLogId, point.origin, point.confidence]))
    .toEqual([['a', 'logged', 'normal'], ['b', 'logged', 'low']]);
});

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
});

test('upgrade backfills six-rep deadlifts once, without rewriting the old point or celebrating a PR', async () => {
  const repository = new AsyncStorageE1RMRepository();
  const families = new Map([['deadlift', 'deadlift' as const], ['squat', 'squat' as const]]);
  const set = (date: string, reps: number, weight: number, exercise = 'deadlift'): SetLog => ({
    id: date, student_id: 'student', exercise_id: exercise, plan_exercise_id: null, set_index: 0,
    weight_kg: String(weight), reps, rpe: '8', completed: true, failed: false, assumed: false, adhoc: true,
    logged_date: date, logged_at: `${date}T12:00:00Z`,
  });
  const logs = [
    set('2026-11-14', 5, 150), set('2026-11-16', 6, 150), set('2026-11-23', 6, 155),
    set('2026-11-24', 7, 155), set('2026-11-25', 8, 155), set('2026-11-26', 10, 100, 'squat'),
  ];
  // The previous app already migrated the RPE table. Its stored estimate is authoritative.
  await repository.historySnapshot('student');
  const original: E1RMHistoryPoint = {
    id: 'live', studentId: 'student', exerciseId: 'deadlift', setLogId: logs[0].id,
    computedAt: new Date(logs[0].logged_at), e1RMKg: 185, sourceWeightKg: 150, sourceReps: 5,
    sourceRPE: 8, sourceCoachRPE: null, confidence: 'normal', origin: 'logged',
  };
  await repository.recordPoint(original);
  const pr = {
    id: 'pr', studentId: 'student', exerciseId: 'deadlift', pointId: original.id,
    breakthroughE1RMKg: 185, previousMaxE1RMKg: 175, occurredAt: original.computedAt,
    acknowledgedAt: original.computedAt,
  };
  await repository.recordPR(pr);

  const saved = await loadGrowthHistory(repository, 'student', logs, families);
  const now = new Date('2026-12-28T12:00:00Z');
  const curves = buildGrowthCurves(logs, families, now, saved);
  const deadlift = growthSnapshot(curves.deadlift, 'all', now);
  expect(deadlift.samples.map(sample => sample.date.toISOString().slice(0, 10)))
    .toEqual(['2026-11-14', '2026-11-16', '2026-11-23']);
  expect(deadlift.chartCurrentPoint?.valueKg).toBeCloseTo(197.20, 2);
  expect(curves.squat.series.last?.valueKg).toBeCloseTo(147.06, 2);
  expect(saved.find(point => point.id === original.id)).toStrictEqual(original);

  const snapshot = await repository.historySnapshot('student');
  expect(snapshot.points).toStrictEqual(saved);
  expect(saved).toHaveLength(4);
  const reopened = new AsyncStorageE1RMRepository();
  expect(await loadGrowthHistory(reopened, 'student', logs, families)).toStrictEqual(saved);
  expect(await reopened.historySnapshot('student')).toStrictEqual(snapshot);
  expect(await reopened.unacknowledgedPRs('student')).toEqual([]);
  expect(JSON.parse((await AsyncStorage.getItem(STORAGE_KEYS.e1rm))!).prs).toEqual([JSON.parse(JSON.stringify(pr))]);
});

test.each(['not-json', '{"points":null,"prs":[]}', '{"points":[],"prs":[],"rpeTableVersions":null}'])(
  'unreadable storage is never overwritten by migration (%s)', async raw => {
    await AsyncStorage.setItem(STORAGE_KEYS.e1rm, raw);
    const log: SetLog = { id: 'server', student_id: 'student', plan_exercise_id: null, exercise_id: 'squat', set_index: 0,
      weight_kg: '100', reps: 5, rpe: '8', coach_rpe: null, completed: true, failed: false, assumed: false, adhoc: true,
      logged_date: '2026-09-14', logged_at: '2026-09-14T12:00:00Z' };
    const saved = await loadGrowthHistory(new AsyncStorageE1RMRepository(), 'student', [log], new Map([['squat', 'squat']]));
    expect(saved).toHaveLength(1);
    expect(saved[0].e1RMKg).toBe(100 / 0.811);
    expect(await AsyncStorage.getItem(STORAGE_KEYS.e1rm)).toBe(raw);
  },
);

test('107 a server-confirmed null weight retires only that set estimate, retaining orphaned history', async () => {
  const log: SetLog = { id: 'cleared', student_id: 'student', plan_exercise_id: null, exercise_id: 'squat', set_index: 0, weight_kg: '100', reps: 5, rpe: '8', completed: true, failed: false, assumed: false, adhoc: true, logged_date: '2026-11-10', logged_at: '2026-11-10T12:00:00Z' };
  const repository = new InMemoryE1RMRepository();
  const families = new Map([['squat', 'squat' as const]]);
  await loadGrowthHistory(repository, 'student', [log, { ...log, id: 'orphan' }], families);
  const points = await loadGrowthHistory(repository, 'student', [{ ...log, weight_kg: null }], families);
  expect(points.map(point => point.setLogId)).toEqual(['orphan']);
  expect((await repository.historySnapshot('student')).points.map(point => point.setLogId)).toEqual(['orphan']);
});

test('112 warm-ups do not change growth e1RM, records, volume or session counts', async () => {
  const log: SetLog = { id: 'work', student_id: 'student', plan_exercise_id: 'exercise', exercise_id: 'squat', set_index: 0,
    weight_kg: '100', reps: 1, rpe: '10', completed: true, failed: false, assumed: false, adhoc: false, logged_date: '2026-09-14', logged_at: '2026-09-14T12:00:00Z' };
  const warmup = { ...log, id: 'warmup', set_index: 1, is_warmup: true, weight_kg: '200', logged_date: '2026-09-15', logged_at: '2026-09-15T12:00:00Z' };
  const families = new Map([['squat', 'squat' as const]]);
  const baseline = await loadGrowthHistory(new InMemoryE1RMRepository(), 'student', [log], families);
  const actual = await loadGrowthHistory(new InMemoryE1RMRepository(), 'student', [log, warmup], families);
  expect(actual).toEqual(baseline);
  expect(historyStats([log, warmup])).toEqual(historyStats([log]));
  expect(chartBuckets([log, warmup])).toEqual(chartBuckets([log]));
});
