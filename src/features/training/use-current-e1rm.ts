import { useQuery } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSetLogs, type SetLog } from '@/api/domains/sets';
import { OUTLOOK_FAMILIES } from '@/domain/plan/cycle-outlook';
import { buildE1RMSeries, E1RM_POLICY, type E1RMHistorySnapshot, type LiftFamily } from '@/domain/e1rm';
import { historyOffline, useHistoryCache } from '@/features/history/history-cache';
import { historySetRange, replayE1RMHistoryPoints } from '@/features/history/summary-model';
import type { ExerciseMetadataResolver } from './exercise-metadata';
import { sameSet } from './set-sync/overlay';
import { readSetSyncSnapshot } from './set-sync/queue';
import { trainingE1RMRepository } from './storage';

/** Only Growth persists replayed points. Training may have partial logs or a pending stance profile. */
export async function loadTrainingHistory(
  studentId: string, logs: readonly SetLog[] | undefined, resolve: ExerciseMetadataResolver,
): Promise<E1RMHistorySnapshot> {
  const snapshot = await trainingE1RMRepository.historySnapshot(studentId);
  const { points } = snapshot;
  if (!logs?.length) return snapshot;
  const known = new Set(points.map(point => point.setLogId));
  const limit = E1RM_POLICY.maximumEligibleDeadliftReps;
  if (!logs.some(log => log.student_id === studentId && log.reps === limit && !known.has(log.id) &&
    resolve(log.exercise_id)?.competitionFamily === 'deadlift')) return snapshot;

  // A stale GET must not restore a cleared or deleted set, or race a live recording.
  const sync = await readSetSyncSnapshot(AsyncStorage, studentId).catch(() => null);
  if (!sync) return snapshot;
  const receipts = Object.values(sync.confirmed);
  const families = new Map<string, LiftFamily>();
  const canonical = logs.filter(log => log.student_id === studentId && !log.filled_by &&
    !sync.pending.some(entry => sameSet(log, entry)) &&
    !receipts.some(entry => sameSet(log, entry) &&
      (entry.remove || Date.parse(entry.log.logged_at) > Date.parse(log.logged_at))));
  for (const id of new Set(canonical.map(log => log.exercise_id))) {
    if (resolve(id)?.competitionFamily === 'deadlift') families.set(id, 'deadlift');
  }
  // Earlier sets still inform the anomaly verdict. Keep every saved point authoritative.
  const additions = replayE1RMHistoryPoints(canonical, families, 'deadlift')
    .filter(point => point.sourceReps === limit && !known.has(point.setLogId));
  return { ...snapshot, points: [...points, ...additions] };
}

/** Training can read local history offline, including lifts not programmed today. */
export function useCurrentE1RM(
  studentId: string,
  exerciseIds: readonly string[],
  resolve: ExerciseMetadataResolver,
  networkMode?: 'always' | 'online',
) {
  const families = exerciseIds.map(id => [id, resolve(id)?.competitionFamily ?? null] as const);
  const needsDeadlift = families.some(([, family]) => family === 'deadlift');
  const history = useSetLogs(studentId, historySetRange(new Date()), needsDeadlift);
  const cached = useHistoryCache(needsDeadlift ? studentId : '', history.data?.logs, historyOffline(history));
  return useQuery({
    queryKey: ['current-lift-estimates', studentId, families, needsDeadlift ? history.dataUpdatedAt : 0, Boolean(cached)],
    // A log refresh must not briefly prefill from the registered 1RM.
    placeholderData: (previous, query) => query?.queryKey[1] === studentId &&
      JSON.stringify(query.queryKey[2]) === JSON.stringify(families) ? previous : undefined,
    queryFn: async () => {
      const { points } = await loadTrainingHistory(studentId, needsDeadlift ? history.data?.logs ?? cached : undefined, resolve);
      const histories = new Map(exerciseIds.map(id => [id, points.filter(point => point.exerciseId === id)]));
      const byExercise = Object.fromEntries(families.map(([id, family]) => [id, family ? buildE1RMSeries(histories.get(id) ?? [], family).currentKg : null]));
      const byFamily = Object.fromEntries(OUTLOOK_FAMILIES.map(family => [family,
        buildE1RMSeries(families.filter(([, f]) => f === family).flatMap(([id]) => histories.get(id) ?? []), family).currentKg,
      ]));
      return { byExercise, byFamily };
    },
    enabled: Boolean(studentId),
    networkMode,
    staleTime: 0,
  });
}
