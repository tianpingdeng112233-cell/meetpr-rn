import { historyOffline, useHistorySnapshot } from './history-cache';
import { bindKeys, type MineBindRequestResponse } from '@/api/domains/bind';
import { useUnboundShell } from '@/navigation/unbound-shell';
import { gymDayToday } from '@/domain/plan/workout-date-policy';
import { useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  buildExerciseIndex,
  planKeys,
  plansRepository,
  useExerciseCatalog,
  useOnboardingProfile,
  usePlans,
  useSetLogs,
  type PlanDetail,
} from '@/api/domains';
import type { LiftFamily, PRBreakthroughEvent } from '@/domain/e1rm';
import {
  buildResolvedExerciseFamilies,
  historySetRange,
} from '@/features/history/summary-model';
import { useFeedbackInboxViewModel } from '@/features/feedback/feedback-inbox';
import { exerciseDisplayName, t } from '@/i18n';
import { useStudentTabsStore } from '@/features/student-tabs';
import { trainingE1RMRepository } from '@/features/training/storage';

import {
  buildGrowthCurves,
  buildGrowthStats,
  buildHistoryWeeks,
  chartBuckets,
} from './model';
import type { GrowthState } from './types';
import { loadGrowthHistory } from './history-points';

// Query results are a new array on every render. Keep only what the page reads, so the shared
// parts stay identical and the history is not computed again.
function combineDetails(results: UseQueryResult<PlanDetail>[]) {
  const failed = results.find(query => query.isError);
  return { plans: results.map(query => query.data), isPending: results.some(query => query.isPending),
    isError: Boolean(failed), error: failed?.error ?? null };
}

export type HistoryViewModel = {
  recordCount?: number;
  state: GrowthState;
  isRefreshing: boolean;
  refresh: () => Promise<void>;
  reload: () => Promise<void>;
  acknowledgePR: (eventId: string) => Promise<void>;
};

export function useHistoryViewModel(
  studentId: string,
  { includeWeeks = true }: { includeWeeks?: boolean } = {},
): HistoryViewModel {
  const queryClient = useQueryClient();
  const now = useMemo(() => new Date(), []);
  const today = gymDayToday(now);
  const importedHistoryRefreshToken = useStudentTabsStore(
    (state) => state.importedHistoryRefreshToken,
  );
  const shell = Boolean(useUnboundShell());
  // A disabled query can still contain pre-unbind data. Never subscribe to the previous coach's plan keys.
  const plansQuery = usePlans(shell ? '' : studentId, { includeAll: true });
  const planIds = useMemo(
    () => shell ? [] : (plansQuery.data?.plans ?? []).filter(plan => plan.trainee_id === studentId && plan.status !== 'draft').map(plan => plan.id),
    [plansQuery.data?.plans, shell, studentId],
  );
  const details = useQueries({
    queries: planIds.map((planId) => ({
      queryKey: planKeys.detail(planId),
      queryFn: () => plansRepository.detail(planId),
      enabled: Boolean(studentId),
    })),
    combine: combineDetails,
  });
  const logsQuery = useSetLogs(
    studentId,
    historySetRange(now),
    Boolean(studentId),
  );
  const exerciseQuery = useExerciseCatalog(Boolean(studentId));
  const profileQuery = useOnboardingProfile(studentId);
  const offline = !includeWeeks && historyOffline(logsQuery);
  const cached = useHistorySnapshot(studentId, logsQuery.data?.logs, offline);
  // BindGate seeds this account's live or offline binding before entering the tabs.
  const binding = queryClient.getQueryData<MineBindRequestResponse>(bindKeys.mine);
  const coach = binding?.bind_request;
  const sameCoach = !binding || (coach?.student_id === studentId && coach.status === 'accepted' &&
    !coach.ended_at && (!cached?.plan?.coach_id || coach.coach_id === cached.plan.coach_id));
  const legacy = !shell && offline && sameCoach ? cached : undefined;
  const logs = useMemo(() => logsQuery.data?.logs.filter(log => log.student_id === studentId) ?? cached?.logs ?? [],
    [logsQuery.data?.logs, studentId, cached]);
  const feedback = useFeedbackInboxViewModel(shell ? '' : studentId);
  const [prEvents, setPREvents] = useState<PRBreakthroughEvent[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const planDetails = useMemo(
    () => legacy?.plan && !plansQuery.data ? [legacy.plan] : details.plans.flatMap(plan => plan?.trainee_id === studentId ? [plan] : []),
    [details.plans, studentId, legacy, plansQuery.data],
  );
  const exerciseIndex = useMemo(
    () => buildExerciseIndex(exerciseQuery.data?.exercises ?? cached?.exercises ?? []),
    [exerciseQuery.data?.exercises, cached],
  );
  const familyByExerciseId = useMemo(
    () =>
      buildResolvedExerciseFamilies(exerciseIndex, profileQuery.data ?? null),
    [exerciseIndex, profileQuery.data],
  );

  const pointsQuery = useQuery({
    queryKey: ['growth-source-points', studentId, logsQuery.dataUpdatedAt, exerciseQuery.dataUpdatedAt, profileQuery.dataUpdatedAt],
    queryFn: () => loadGrowthHistory(trainingE1RMRepository, studentId, logs, familyByExerciseId),
    // Every refetch changes the key. Keep this student's last points instead of going back to loading.
    placeholderData: (previous, query) => query?.queryKey[1] === studentId ? previous : undefined,
    enabled: Boolean(studentId) && logsQuery.isSuccess && exerciseQuery.isSuccess && profileQuery.isSuccess,
  });

  const loadPRs = useCallback(async () => {
    if (!studentId) return;
    const events = await trainingE1RMRepository.unacknowledgedPRs(studentId).catch(() => []);
    setPREvents(previous => previous.length || events.length ? events : previous);
  }, [studentId]);

  useEffect(() => {
    if (!studentId) return;
    let active = true;
    void trainingE1RMRepository.unacknowledgedPRs(studentId).catch(() => []).then((events) => {
      if (active) setPREvents(previous => previous.length || events.length ? events : previous);
    });
    return () => {
      active = false;
    };
  }, [studentId]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [logsResult, exercisesResult, profileResult] = await Promise.all([
        logsQuery.refetch(),
        exerciseQuery.refetch(),
        profileQuery.refetch(),
        shell ? undefined : plansQuery.refetch(),
        shell ? undefined : feedback.reload(),
        ...planIds.map(id => queryClient.refetchQueries({ queryKey: planKeys.detail(id), exact: true })),
      ]);
      const freshExerciseIndex = buildExerciseIndex(
        exercisesResult.data?.exercises ?? exerciseQuery.data?.exercises ?? [],
      );
      const freshFamilies = buildResolvedExerciseFamilies(
        freshExerciseIndex,
        profileResult.data ?? profileQuery.data ?? null,
      );
      const points = await loadGrowthHistory(
        trainingE1RMRepository,
        studentId,
        logsResult.data?.logs ?? logsQuery.data?.logs ?? [],
        freshFamilies,
      );
      queryClient.setQueryData(
        ['growth-source-points', studentId, logsResult.dataUpdatedAt, exercisesResult.dataUpdatedAt, profileResult.dataUpdatedAt],
        points,
      );
      await loadPRs();
    } finally {
      setIsRefreshing(false);
    }
  }, [
    planIds,
    exerciseQuery,
    feedback,
    shell,
    loadPRs,
    logsQuery,
    plansQuery,
    profileQuery,
    queryClient,
    studentId,
  ]);

  const reload = refresh;

  const previousImportedToken = useRef(importedHistoryRefreshToken);
  useEffect(() => {
    if (previousImportedToken.current === importedHistoryRefreshToken) return;
    previousImportedToken.current = importedHistoryRefreshToken;
    void reload();
  }, [importedHistoryRefreshToken, reload]);

  const state = useMemo<GrowthState>(() => {
    if (!studentId) return { status: 'idle' };
    const loading =
      pointsQuery.isPending ||
      (!shell && plansQuery.isPending) ||
      logsQuery.isPending ||
      exerciseQuery.isPending ||
      profileQuery.isPending ||
      (!shell && feedback.isLoading) ||
      details.isPending;
    const offlineHistory = offline && (cached || logsQuery.data);
    const withoutPlan = !includeWeeks && logs.length > 0;
    if (!offlineHistory && (
      pointsQuery.isError ||
      (!shell && !withoutPlan && plansQuery.isError) ||
      logsQuery.isError ||
      exerciseQuery.isError ||
      profileQuery.isError ||
      (!shell && feedback.isError) ||
      (!withoutPlan && details.isError)
    )) {
      return {
        status: 'error',
        error:
          pointsQuery.error ??
          plansQuery.error ??
          logsQuery.error ??
          exerciseQuery.error ??
          profileQuery.error ??
          details.error ??
          new Error(t('student.trainingHistoryView.copy022')),
      };
    }
    if (!offlineHistory && loading) return { status: 'loading' };
    const curves = buildGrowthCurves(logs, familyByExerciseId, now, pointsQuery.data);
    const familyByPlanExerciseId = new Map<string, LiftFamily>();
    for (const plan of planDetails) {
      for (const day of plan.days) {
        for (const exercise of day.exercises) {
          const family = familyByExerciseId.get(exercise.exercise_id);
          if (family) familyByPlanExerciseId.set(exercise.id, family);
        }
      }
    }
    return {
      status: 'loaded',
      plans: planDetails,
      weeks: includeWeeks ? buildHistoryWeeks(planDetails, logs, exerciseIndex, today) : [],
      logs,
      feedback: shell ? [] : feedback.items,
      curves,
      sourcePoints: new Map((pointsQuery.data ?? []).map(point => [point.id, point])),
      stats: buildGrowthStats(logs, curves, profileQuery.data ?? null),
      volumeIntensity: chartBuckets(logs),
      familyByExerciseId,
      familyByPlanExerciseId,
      exerciseNames: new Map(
        [...exerciseIndex].map(([id, exercise]) => [id, exerciseDisplayName(exercise)]),
      ),
      prEvents,
    };
  }, [
    details,
    exerciseIndex,
    exerciseQuery.error,
    exerciseQuery.isError,
    exerciseQuery.isPending,
    familyByExerciseId,
    includeWeeks,
    feedback,
    shell,
    logs,
    offline, cached, logsQuery.data,
    logsQuery.error,
    logsQuery.isError,
    logsQuery.isPending,
    now,
    pointsQuery.data,
    pointsQuery.isPending,
    pointsQuery.isError,
    pointsQuery.error,
    planDetails,
    plansQuery.error,
    plansQuery.isError,
    plansQuery.isPending,
    prEvents,
    profileQuery.data,
    profileQuery.error,
    profileQuery.isError,
    profileQuery.isPending,
    studentId,
    today,
  ]);

  return {
    state,
    recordCount: logsQuery.data && logs.length,
    isRefreshing,
    refresh,
    reload,
    acknowledgePR: async (eventId) => {
      await trainingE1RMRepository.acknowledgePR(eventId);
      setPREvents((events) => events.filter((event) => event.id !== eventId));
    },
  };
}
