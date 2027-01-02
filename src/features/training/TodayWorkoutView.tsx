import { isFailureSet, recordedReps, videoReps } from '@/domain/plan/failure-reps';
import { coachAlert, ModalActivityProvider } from '@/navigation/student-visibility';
import { historySetRange } from '@/features/history/summary-model';
import { historyOffline, useHistoryCache } from '@/features/history/history-cache';
import { studentScope, studentAction } from '@/analytics/student-action';
import { meetListKey } from '@/api/domains/meet-results';
import { MeetReminder } from '@/features/meet-results/MeetEntries';
import { CycleOutlookSheet } from './CycleOutlookSheet';
import { loadTrainingHistory, useCurrentE1RM } from './use-current-e1rm';
import { indexAccessoryWeights } from './accessory-history-weight';
import { useEffortChoices, historicalEffortChoices } from './effort-preferences';
import { decodePrescription } from '@/domain/plan/prescription';
import { cycleDropResult, pendingEditWeight, usesLiveWeight, weightSuggestionOutcome } from './suggestion-gating';
import { useMineBindRequest } from '@/api/domains/bind';
import { speedLift } from './vbt/entry';
import type { SpeedSet } from './vbt/storage';
import { useExerciseCatalog } from '@/api/domains/exercises';
import { useOnboardingProfile } from '@/api/domains/onboarding';
import type { SetLog, SetLogUpsertRequest } from '@/api/domains/sets';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useNoticeToastVisible } from '@/design/Toast';
import {
  canWriteTrainingDay,
  hasDaySkip,
  completedToday,
  cursorDay,
  dayCode,
  planLogRange,
  recommendedDate,
  sequenceDays,
  workoutDayState,
} from '@/domain/plan/sequence';
import { useStore } from 'zustand';
import { weekDatesFor, type WeekDateRollback, type WeekPosition } from './week-dates';
import { weekDateLabel } from './week-date-label';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import { welcomeCoachName } from '@/features/onboarding/WelcomeScreen';
import { DaySkip } from './DaySkip';
import { useSelfRoute } from '@/features/self-train/context';
import { PlanNoticeDialog } from './PlanNoticeDialog';
import { resumePlanNotices, usePlanNotice } from './use-plan-notice';
import { WeekDatePill } from './WeekDateControls';
import { PhoneDialog } from '@/features/account/PhoneDialog';
import { useLaunchFlags } from '@/features/update-notes/launch';
import { useUpdateNotes } from '@/features/update-notes/use-update-notes';
import { UpdateNotesDialog } from '@/features/update-notes/UpdateNotesDialog';
import { TrainingDateCalendar } from './TrainingDateCalendar';
import { mondayOf, trainingWeekStrip, type CalendarPage } from '@/domain/plan/week-strip';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { ExerciseNoteSheet } from '@/features/chat/ExerciseNoteSheet';
import { StudentEmptyState } from './StudentEmptyState';
import { studentEmptyState } from './student-empty-state';
import { MeetWeightStrip } from './MeetWeightStrip';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, AppState, RefreshControl, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import { isAccessoryExercise } from './accessory-quick-log';
import { effortFields, type EffortKind } from './actual-effort';
import { rangeIntensities } from '@/domain/e1rm/suggested-weight-range';
import { allDayLogRequest, allDayWeightRanges, buildAllDaySheet, completionWrites, holdCompletionBody, indexRangeHistory, incompleteWarmup, isUnrecordedExtra, nextUnfinishedExercise, prescribedWarmups, rangeLogSnapshot } from './all-day-sheet';
import type { AddedSetSwipeOffer } from './AddedSetSwipeRow';
import { AllDayBody, allDayVideoBadge, useAllDayEditor } from './AllDayBody';
import { completionError } from './completion-errors';
import { StudentTodayRefreshThrottle } from './refresh-throttle';
import { SetCompletionCoordinator, type FinishMode } from './set-sync/completion';
import { overlaySetLogs } from './set-sync/overlay';
import { isLocalSetId } from './set-sync/queue';
import { onSyncedDayCompletion, useSetSync } from './set-sync/runtime';
import { SetSyncCompletionControl } from './set-sync/SetSyncCompletionControl';
import { logsForPlan, saveWorkoutSnapshot, updateSnapshotPlan, useWorkoutSnapshot } from './set-sync/workout-snapshot';
import { AddExercises } from './AddExercises';
import { useReducedMotion } from '@/design/useReducedMotion';
import { useFinishReminder } from '@/features/settings/finish-reminder';
import { needsSetResult, setProgress } from './exercise-progress';
import { TrainingWeekStrip } from './TrainingWeekStrip';
import { WarmupEntry } from './WarmupEntry';
import { usePreTrainingWarmup } from './use-pre-training-warmup';
import { warmupOutboxFor } from './warmup-outbox';
import { completionVideoSummary } from './video-upload/completion-delivery';
import { hydrateRemoteVideoAttachments, hydrateVideoUploads, useVideoUploadStore, type VideoAttachmentSet } from './video-upload/store';
import { VideoAttachmentControls } from './video-upload/VideoAttachmentControls';
import { VideoCompletionControl } from './video-upload/VideoCompletionControl';

import { AnalyticsEvent, AnalyticsScreen, track } from '@/analytics';
import { plansRepository, planKeys, useDayCompletion, usePlan, usePlanHandoff, currentPlanSummary, type CompletionBody, type PlanHandoff, type PlanSummary, type PlanDetail, type PlanDay, type PlanExercise } from '@/api/domains/plans';
import { setKeys, useSetLogs, useUpsertSetLog, useWeightSuggestions } from '@/api/domains/sets';
import { useSessionStore } from '@/api/session';
import { Card, Screen, font, radius, spacing, typography, useColors, type Colors } from '@/design';
import { coachFeedback } from '@/navigation/student-feedback';
import { E1RMRecorder, buildE1RMSeries, type E1RMHistoryPoint, type LiftFamily } from '@/domain/e1rm';
import { useStudentTabsStore } from '@/features/student-tabs';
import { t } from '@/i18n';
import { localNoon } from './quick-log';

import { workoutCompletionPresentation, type CompletionReference } from './completion-presentation';
import { DayCompletionBanner, FinishConfirmation, WorkoutCompletionFlowView, type WorkoutCompletionFlowPhase } from './CompletionControls';
import { HISTORY_WEIGHT_PREFILL_ENABLED, TRAINING_LIMITS, VBT_ENABLED } from './constants';
import { addExtraDraft, addWarmupDraft, addStudentExercises, addStudentSet, restoreExtraDraft, studentAddedDrafts, synthesizeDrafts } from './drafts';
import { recordTrainingSetE1RM } from './e1rm-live';
import { createExerciseMetadataResolver, exerciseTitle } from './exercise-metadata';
import { LoadGeneration } from './load-generation';
import { hasNewSetResult, setResultStatus, type SessionReview, type TrainingLoadState, type WorkoutSetDraft } from './model';
import { RestTimer, RING, type RestTimerHandle } from './RestTimer';
import { currentRestExercise, gymDayText, parseFiniteDecimal, prescribedRestSeconds } from './policy';
import { saveErrorCopy } from './save-errors';
import { SerialTaskQueue } from './serial-task-queue';
import { readReview, trainingE1RMRepository, writeReview } from './storage';
import { TrainingActions, rowContext } from './training-actions';
import { trackTrainingTabVisit } from './training-analytics';

const setAccess = (row: WorkoutSetDraft) => ({
  kind: row.kind, sourceLog: row.sourceLog, needsResult: needsSetResult(row),
});

type FillHold = { body?: CompletionBody; startedAt?: string; fillSetIds?: string[] };
// A coach may add prescriptions while the completion is still in the outbox.
// Legacy holds have no set list and keep their original whole-day semantics.
function holdCoversRow(hold: FillHold | undefined, row: WorkoutSetDraft) {
  return hold?.startedAt && hold.body?.fill_remaining && !row.kind &&
    (!hold.fillSetIds || hold.fillSetIds.includes(row.stableSetId)) &&
    (!row.sourceLog || Date.parse(row.sourceLog.logged_at) <= Date.parse(hold.startedAt));
}

const EMPTY_E1RM_BY_EXERCISE: Record<string, number | null> = {};

const savedLogId = (row: WorkoutSetDraft | undefined) => row?.sourceLog && !isLocalSetId(row.sourceLog.id) ? row.sourceLog.id : undefined;

function replaySetMatches(plan: PlanDetail | undefined, row: WorkoutSetDraft) {
  const day = plan?.days.find(item => item.id === row.exercise.plan_day_id);
  if (!day) return false;
  // Student-added exercises have no prescription. Extra sets occupy slots after it.
  if (row.kind === 'added') return true;
  const exercise = day.exercises.find(item => item.id === row.exercise.id);
  if (!exercise || exercise.exercise_id !== row.exercise.exercise_id) return false;
  if (row.kind === 'extra') return row.setIndex >= exercise.sets.length;
  const slot = [...exercise.sets].sort((a, b) => a.set_number - b.set_number)[row.setIndex];
  return slot?.id === row.stableSetId && slot.set_number === row.planSet.set_number;
}

function useWorkoutHistory(day: PlanDay | null, logs: readonly SetLog[] | undefined, studentId: string, today: string) {
  const efforts = useMemo(() => historicalEffortChoices(logs ?? [], studentId, today), [logs, studentId, today]);
  const weights = useMemo(() => day && indexAccessoryWeights(day, logs ?? [], studentId, today), [day, logs, studentId, today]);
  return { efforts, weights };
}

export function TodayWorkoutView() {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const workoutScroll = useRef<ScrollView>(null);
  const [outlookOwner, setOutlookOwner] = useState<string | null>(null);
  const [restTop, setRestTop] = useState(160);
  const restTimer = useRef<RestTimerHandle>(null);
  const [lastCompletedSetId, setLastCompletedSetId] = useState<string | null>(null);
  const [restCompletionSignal, setRestCompletionSignal] = useState(0);
  const accessoryPad = useRef<{ row: View; top: number } | null>(null);
  const workoutContent = useRef<View>(null!);
  const userScrolling = useRef(false);
  const afterScroll = useRef<(() => void) | null>(null);
  const exerciseTitles = useRef(new Map<string, View>());
  const [completionDockHeight, setCompletionDockHeight] = useState(spacing.completionControlHeight + spacing.md * 2 + StyleSheet.hairlineWidth);
  const revealAccessoryRow = useCallback(() => {
    const target = accessoryPad.current;
    const scroll = workoutScroll.current;
    const content = workoutContent.current;
    const viewport = scroll?.getNativeScrollRef();
    if (!target || !scroll || !content || !viewport) return;
    const stillActive = () => accessoryPad.current === target;
    target.row.measureInWindow((_x, y, _width, height) => {
      if (!stillActive()) return;
      viewport.measureInWindow((_left, viewportTop, _width, viewportHeight) => {
        const visibleBottom = Math.min(target.top, viewportTop + viewportHeight);
        if (!stillActive() || (y >= viewportTop && y + height + spacing.lg <= visibleBottom)) return;
        target.row.measureLayout(content, (_rowX, contentY, _rowWidth, rowHeight) => {
          if (!stillActive()) return;
          const offset = y < viewportTop ? contentY - spacing.lg : viewportTop + contentY + rowHeight + spacing.lg - visibleBottom;
          scroll.scrollTo({ y: Math.max(0, offset), animated: false });
        });
      });
    });
  }, []);
  const onAccessoryPadLayout = useCallback((row: View | null, panel: { top: number; height: number } | null) => {
    accessoryPad.current = row && panel ? { row, top: panel.top } : null;
    if (row && panel) {
      // The native scroll range changes when the keypad takes its place below the list.
      requestAnimationFrame(revealAccessoryRow);
    }
  }, [revealAccessoryRow]);
  const studentId = useSessionStore((state) => state.user?.id ?? '');
  const savedWorkout = useWorkoutSnapshot(studentId);
  const catalogQuery = useExerciseCatalog(Boolean(studentId));
  const [clockNow, setClockNow] = useState(() => new Date());
  const today = gymDayText(clockNow);
  const handoff = useStudentTabsStore((state) => state.trainingHandoff);
  const [requestedDayID, requestDay] = useState<string | null>(() =>
    handoff?.plan.trainee_id === studentId ? handoff.dayID : null,
  );
  const [calendarPage, setCalendarPage] = useState<{ monday: string; clientID?: string; follow?: WeekPosition }>();
  const setRequestedDayID = useCallback((id: string | null) => {
    requestDay(id);
    setCalendarPage(undefined);
  }, []);
  const [entryDay, setEntryDay] = useState(() => gymDayText(new Date()));
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const notificationDay = useStudentTabsStore(store => store.videoNotificationDay);
  const throttle = useRef(new StudentTodayRefreshThrottle());
  const bumpCompletion = useStudentTabsStore(
    (state) => state.bumpCompletionRevision,
  );
  const profileQuery = useOnboardingProfile(studentId);
  const workoutProfile = profileQuery.data !== undefined ? profileQuery.data : savedWorkout.snapshot?.profile;
  const binding = useMineBindRequest();
  const bond = binding.data?.bind_request;
  const selfRoute = useSelfRoute();
  const coachBound = bond?.student_id === studentId && bond.status === 'accepted' && !bond.ended_at;
  const coachName =
    binding.data?.bind_request?.coach_display_name ??
    t('student.dashboardView.copy003');
  const [noteRow, setNoteRow] = useState<WorkoutSetDraft | null>(null);
  const [checkedExercises, setCheckedExercises] = useState<Record<string, Readonly<Record<string, boolean>>>>({});
  const [draftOverrides, setDraftOverrides] = useState<
    Record<string, WorkoutSetDraft>
  >({});
  const pinnedDates = useRef(new Map<string, string>());
  const [heldDay, setHeldDay] = useState<(FillHold & { owner: string; dayId: string }) | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [hasShownWorkoutForStudent, setHasShownWorkoutForStudent] = useState(false);
  const [rangeWaitExpired, setRangeWaitExpired] = useState(false);
  const [draftOwner, setDraftOwner] = useState(studentId);
  if (draftOwner !== studentId) {
    setHasShownWorkoutForStudent(false);
    setRangeWaitExpired(false);
    setDraftOwner(studentId); setRequestedDayID(null); setDraftOverrides({}); setPickerVisible(false);
    setLastCompletedSetId(null);
  }
  useEffect(() => { pinnedDates.current.clear(); }, [studentId]);
  const [editingPlan, setEditingPlan] = useState<PlanDetail | null>(handoff?.plan.trainee_id === studentId ? handoff.plan : null);
  const [trainingVisible, setTrainingVisible] = useState(true);
  const [reviewState, setReviewState] = useState<{
    key: string;
    status: 'loading' | 'loaded';
    value: SessionReview | null;
  }>(() => ({ key: '', status: 'loading', value: null }));
  // A reward can wait behind a replay, so it carries the day that earned it.
  const [completionFlow, setCompletionFlow] = useState<{ dayId: string; phase: WorkoutCompletionFlowPhase } | null>(null);
  const [rewardAfterPad, setRewardAfterPad] = useState<string>();
  const editedLogIds = useRef(new Map<string, string[]>());
  const completionPhase = rewardAfterPad === completionFlow?.dayId ? null : completionFlow?.phase ?? null;
  const [e1rmState, setE1rmState] = useState<{
    key: string;
    values: Record<string, number | null>;
  }>({ key: '', values: {} });
  // A day switch resets percentage estimates, but the athlete's local history stays usable.
  const [rangeHistory, setRangeHistory] = useState<{ studentId: string; points: readonly E1RMHistoryPoint[] } | null>(null);
  const rangePoints = rangeHistory?.studentId === studentId ? rangeHistory.points : undefined;
  const [videoRefresh, setVideoRefresh] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const saveQueue = useRef(new SerialTaskQueue());
  const savingSets = useRef(0);
  const [saving, setSaving] = useState(false);
  const [restBusy, setRestBusy] = useState(false);
  // The row can disappear on a receipt or auto-collapse. Own the replay above the day list.
  // logId pins the saved set. Another device can delete it and reuse its slot for a different set.
  const [selection, setSelection] = useState<{ row: WorkoutSetDraft; plan: PlanDetail; dayId: string; logId?: string } | null>(null);
  const replay = selection?.plan.trainee_id === studentId ? selection : null;
  if (selection && !replay) setSelection(null);
  const videoInteractions = useRef(new Set<string>());
  const weightEditing = useRef(false);
  const [weightActive, setWeightActive] = useState(false);
  const [videoActive, setVideoActive] = useState(false);
  const [openWarmup, setOpenWarmup] = useState<string>();
  const onWeightEditing = useCallback((active: boolean) => {
    weightEditing.current = active;
    setWeightActive(active);
  }, []);
  const onVideoActivity = useCallback((id: string, active: boolean) => {
    if (active) videoInteractions.current.add(id); else videoInteractions.current.delete(id);
    setVideoActive(videoInteractions.current.size > 0);
  }, []);
  const onReplayActivity = useCallback((id: string, active: boolean) => onVideoActivity('replay:' + id, active), [onVideoActivity]);
  const jumpToken = useStudentTabsStore((state) => state.trainingJumpToken);
  const planRevision = useStudentTabsStore((state) => state.planRevision);
  const previousJump = useRef(jumpToken);
  const previousRevision = useRef(planRevision);
  const loadGeneration = useRef(new LoadGeneration());
  const queryClient = useQueryClient();
  const resolveExerciseMetadata = useMemo(() => createExerciseMetadataResolver(
    catalogQuery.data?.exercises ?? savedWorkout.snapshot?.exercises, workoutProfile,
  ), [catalogQuery.data, savedWorkout.snapshot?.exercises, workoutProfile]);
  const resolveE1RMFamily = useCallback((exerciseId: string) =>
    resolveExerciseMetadata(exerciseId)?.competitionFamily ?? null, [resolveExerciseMetadata]);
  const { queue: setSyncQueue, gate: completionGate, restoredHistory, completionIntents, snapshot: syncSnapshot, setCompletionHandler, dayVideos } = useSetSync(studentId);
  const [syncReadyOwner, setSyncReadyOwner] = useState<string | null>(null);
  useEffect(() => { let active = true; void Promise.all([setSyncQueue.ready, completionGate.ready]).then(() => { if (active) setSyncReadyOwner(studentId); }); return () => { active = false; }; }, [studentId, setSyncQueue, completionGate]);
  const plansQuery = usePlanHandoff(studentId);
  const currentSummary = currentPlanSummary(plansQuery.data);
  const [retained, setRetained] = useState<{ owner: string; summary: PlanSummary | null } | null>(null);
  const pendingSync = syncSnapshot.pending.length > 0 || completionGate.pendingDays().length > 0;
  // A cycle the server has fully settled is over: leftover outbox or upload state must not keep it on screen.
  const settledCycle = (handoff: PlanHandoff | undefined, planId: string | undefined) => {
    const summary = handoff?.plans.find(item => item.id === planId);
    return Boolean(summary && handoff?.current_plan_id && handoff.current_plan_id !== planId &&
      summary.total_training_days > 0 && summary.completed_training_days === summary.total_training_days);
  };
  // A publication can arrive while the empty tab stays mounted. Never replace a retained cycle.
  if (retained?.owner === studentId && !retained.summary && currentSummary && plansQuery.data?.source === 'network') {
    setRetained({ owner: studentId, summary: currentSummary });
  }
  const activeSummary = retained?.owner === studentId ? retained.summary : pendingSync && savedWorkout.snapshot && !settledCycle(plansQuery.data, savedWorkout.snapshot.plan.id) ? savedWorkout.snapshot.plan : currentSummary ?? (!plansQuery.data ? savedWorkout.snapshot?.plan ?? null : null);
  if (syncReadyOwner === studentId && savedWorkout.ready && (plansQuery.data || activeSummary) && retained?.owner !== studentId) setRetained({ owner: studentId, summary: activeSummary });
  const selectionRevision = useRef(0);
  const enterPlan = useRef<() => void>(() => {});
  const reenterAfterGymDay = useRef<() => void>(() => {});
  const lastEntryDay = useRef(entryDay);
  useEffect(() => { lastEntryDay.current = entryDay; }, [entryDay]);
  const [browsing, setBrowsing] = useState<{ summary: PlanSummary; edge: 'first' | 'last' | 'default' } | null>(null);
  const selectedPlan = (browsing?.summary.trainee_id === studentId ? browsing.summary : null) ?? (editingPlan?.trainee_id === studentId ? editingPlan : activeSummary ?? (plansQuery.data ? null : savedWorkout.snapshot?.plan));
  const activeIndex = plansQuery.data?.plans.findIndex(item => item.id === activeSummary?.id) ?? -1;
  const selectedIndex = plansQuery.data?.plans.findIndex(item => item.id === selectedPlan?.id) ?? -1;
  const upcoming = Boolean(selectedPlan && selectedPlan.id !== activeSummary?.id && (selectedIndex > activeIndex || plansQuery.data?.plans[selectedIndex]?.handoff_status === 'upcoming'));
  const otherPlan = Boolean(selectedPlan && selectedPlan.id !== activeSummary?.id);
  // The first acknowledged set can silently finish earlier days and move the server's current plan.
  const refreshedDays = useRef(new Set<string>());
  useEffect(() => {
    const days = Object.values(syncSnapshot.confirmed).filter(entry => !entry.remove)
      .map(entry => `${studentId}:${entry.dayId}`).filter(key => !refreshedDays.current.has(key));
    if (!days.length) return;
    days.forEach(key => refreshedDays.current.add(key));
    void queryClient.invalidateQueries({ queryKey: planKeys.all });
    void queryClient.invalidateQueries({ queryKey: setKeys.all });
  }, [studentId, syncSnapshot.confirmed, queryClient]);
  if (upcoming && currentSummary && browsing?.summary.id === currentSummary.id) {
    setRetained({ owner: studentId, summary: currentSummary });
    setBrowsing(null);
  }
  const planQuery = usePlan(selectedPlan?.id ?? '');
  const warmupOutbox = warmupOutboxFor(studentId, queryClient);
  const savedPlan = savedWorkout.snapshot?.plan.id === selectedPlan?.id ? savedWorkout.snapshot : null;
  const dates = weekDatesFor(studentId, queryClient);
  const calendar = useStore(dates.state, state => state.calendar);
  useEffect(() => () => dates.closeCalendar(), [dates]);
  const sourcePlan = editingPlan && editingPlan.id === selectedPlan?.id ? editingPlan : planQuery.data ?? savedPlan?.plan;
  const pendingDates = useStore(dates.state, state => state.pending);
  const submittingDates = useStore(dates.state, state => state.pending.some(item => !item.saved && item !== state.undoable));
  const refreshedPlan = useMemo(() => dates.preview(sourcePlan, pendingDates), [dates, sourcePlan, pendingDates]);
  const uploadsIn = (statuses: readonly string[]) => Object.entries(useVideoUploadStore.getState().records).some(([key, record]) => key.startsWith(`${studentId}:`) && statuses.includes(record.status));
  const recordingDay = refreshedPlan?.days.find(day => day.id === requestedDayID);
  const recordingSet = videoActive || saving || (recordingDay && uploadsIn(['preparing', 'uploading']) &&
    dayVideos(recordingDay.id, {
      sets: recordingDay.exercises.flatMap(ex => ex.sets.map(set => ({ stableSetId: set.id }))),
      exerciseIds: recordingDay.exercises.map(ex => ex.id),
    }).some(({ upload }) => upload.status === 'preparing' || upload.status === 'uploading'));
  // Keep the live editor and its log range mounted until the first set can win the race.
  const [heldPlan, setHeldPlan] = useState<PlanDetail>();
  const deferredDay = recordingSet && requestedDayID && heldPlan && heldPlan.id === refreshedPlan?.id &&
    heldPlan.trainee_id === studentId && heldPlan.days.some(d => d.id === requestedDayID && d.skip?.status !== 'approved') &&
    recordingDay?.skip?.status === 'approved' ? requestedDayID : null;
  const plan = replay?.plan ?? (deferredDay ? heldPlan : refreshedPlan);
  const activeRecordingPlan = recordingSet ? plan : undefined;
  if (heldPlan !== activeRecordingPlan) setHeldPlan(activeRecordingPlan);
  const outlookKey = `${studentId}:${plan?.id}`;
  const outlookOpen = outlookOwner === outlookKey;
  const hasOutlook = !upcoming && plan?.status === 'published' && plan.days.some(day => day.week_number >= 1 && day.week_number <= plan.plan_weeks && day.exercises.some(exercise => resolveExerciseMetadata(exercise.exercise_id)?.competitionFamily && exercise.sets.some(set => set.set_type !== 'warmup')));
  // 109 reports zero both for empty plans and for cycles with only approved days.
  const zeroCycles = plansQuery.data?.plans.filter(item => item.total_training_days === 0 && item.id !== activeSummary?.id &&
    coachBound && item.coach_id === bond.coach_id && item.status === 'published' && plansQuery.data?.source !== 'legacy') ?? [];
  const zeroDetails = useQueries({ queries: zeroCycles.map(item => ({
    queryKey: planKeys.detail(item.id), queryFn: () => plansRepository.detail(item.id), retry: false,
  })) });
  const navigablePlans = plansQuery.data?.plans.filter(item => item.total_training_days > 0 || item.id === activeSummary?.id ||
    zeroDetails.some(({ data }) => data?.id === item.id && data.days.some(day => day.skip?.status === 'approved'))) ?? [];
  const planIndex = navigablePlans.findIndex(item => item.id === selectedPlan?.id);
  const nextPlan = planIndex >= 0 ? navigablePlans[planIndex + 1] : undefined;
  const previousPlan = planIndex > 0 ? navigablePlans[planIndex - 1] : undefined;
  const range = plan
    ? { ...planLogRange(plan), scope: 'all' as const }
    : { from: today, to: today, scope: 'all' as const };
  const logsQuery = useSetLogs(studentId, range, Boolean(plan));
  const skipTimes = useMemo(() => {
    const times = new Map<string, number>();
    for (const day of plan?.days ?? []) {
      if (!day.skip) continue;
      const time = Date.parse(day.skip.requested_at);
      times.set(day.id, time);
      for (const exercise of day.exercises) times.set(exercise.id, time);
    }
    return times;
  }, [plan?.days]);
  // A skip implies there were no records when it was requested. A cached GET may predate
  // a deletion on another device. Only pending writes and newer receipts can supersede it.
  const serverLogs = useMemo(() => {
    const rows = logsQuery.data?.logs ?? savedPlan?.logs;
    return skipTimes.size ? rows?.filter(log => !skipTimes.has(log.plan_day_id ?? log.plan_exercise_id ?? '')) : rows;
  }, [logsQuery.data, savedPlan, skipTimes]);
  const decisions = planQuery.data?.days.filter(d => d.skip).map(d => [d.id, d.skip?.status].join(':')).join(',');
  const previousDecisions = useRef<{ plan?: string; value?: string }>({});
  useEffect(() => {
    const previous = previousDecisions.current;
    previousDecisions.current = { plan: planQuery.data?.id, value: decisions };
    if (previous.plan === planQuery.data?.id && previous.value !== decisions && (decisions || previous.value)) {
      void queryClient.invalidateQueries({ queryKey: setKeys.range(studentId, { from: range.from, to: range.to, scope: 'all' }) });
    }
  }, [decisions, planQuery.data?.id, queryClient, studentId, range.from, range.to]);
  useEffect(() => {
    const detail = planQuery.data;
    if (!planQuery.isFetchedAfterMount || !planQuery.isSuccess || detail?.trainee_id !== studentId) return;
    const skips = new Map(detail.days.map(day => [day.id, day.skip]));
    void updateSnapshotPlan(studentId, detail.id, saved => ({
      ...saved, day_skip_enabled: detail.day_skip_enabled,
      days: saved.days.map(day => skips.has(day.id) ? { ...day, skip: skips.get(day.id) } : day),
    })).catch(() => {});
  }, [studentId, planQuery.data, planQuery.isFetchedAfterMount, planQuery.isSuccess]);
  useEffect(() => {
    if (plansQuery.data && !plansQuery.data.current_plan_id) void saveWorkoutSnapshot(studentId, null).catch(() => {});
    const detail = planQuery.data;
    if (deferredDay || !plansQuery.data || !detail || detail.trainee_id !== studentId || !logsQuery.data || !serverLogs) return;
    // Only the current plan has a snapshot. Sets of any other plan are not shown offline.
    if (detail.id !== plansQuery.data.current_plan_id) {
      void setSyncQueue.reconcileServerLogs(logsForPlan(detail, serverLogs)).catch(() => {});
    } else if (catalogQuery.data && profileQuery.isSuccess) {
      // Until the snapshot is durable, receipts may be the only offline copy of these sets.
      void saveWorkoutSnapshot(studentId, warmupOutbox.forSnapshot(detail), serverLogs, catalogQuery.data.exercises, profileQuery.data)
        .then(saved => saved && setSyncQueue.reconcileServerLogs(saved)).catch(() => {});
    }
  }, [studentId, deferredDay, planQuery.data, logsQuery.data, serverLogs, plansQuery.data, catalogQuery.data, profileQuery.data, profileQuery.isSuccess, setSyncQueue, warmupOutbox]);
  const logs = useMemo(
    () => {
      const rows = overlaySetLogs(serverLogs ?? [], syncSnapshot);
      return skipTimes.size ? rows.filter(log => {
        const request = skipTimes.get(log.plan_day_id ?? log.plan_exercise_id ?? '');
        return request === undefined || Date.parse(log.logged_at) > request || syncSnapshot.pending.some(entry => entry.log === log);
      }) : rows;
    }, [serverLogs, syncSnapshot, skipTimes],
  );
  // Include pending writes and confirmed receipts, even before the plan GET catches up.
  const recordedDays = useMemo(() => {
    const owners = new Map(plan?.days.flatMap(day => day.exercises.map(ex => [ex.id, day.id] as const)));
    return new Set(logs.map(log => log.plan_day_id ?? owners.get(log.plan_exercise_id ?? '')));
  }, [logs, plan?.days]);
  // Recheck the fresh GET at write time without reviving a request cancelled by a local set.
  const effectiveDay = useCallback((day: PlanDay) =>
    day.skip && (day.completed_at || recordedDays.has(day.id) || (day.id === deferredDay && day.skip.status === 'approved'))
      ? { ...day, skip: null } : day, [recordedDays, deferredDay]);
  const writePlan = (detail: PlanDetail) => ({ status: detail.status, days: detail.days.map(effectiveDay) });
  const orderedDays = useMemo(() => sequenceDays(plan?.days ?? []).map(day => {
    const queued = completionIntents[day.id];
    const completed = !day.completed_at && queued?.released && queued.startedAt ? { ...day, completed_at: queued.startedAt } : day;
    return effectiveDay(completed);
  }), [plan?.days, completionIntents, effectiveDay]);
  const cursor = cursorDay(orderedDays, logs, today);
  const defaultEntry = !browsing || browsing.edge === 'default';
  const initialDayID = defaultEntry ? cursor?.id ?? orderedDays.findLast(day => day.skip?.status !== 'approved')?.id ?? orderedDays.at(-1)?.id
    : browsing.edge === 'last' ? orderedDays.at(-1)?.id : orderedDays[0]?.id;
  if (!replay && trainingVisible && requestedDayID === null && serverLogs && plan && syncReadyOwner === studentId) {
    if (defaultEntry && !cursor && nextPlan && !pendingSync && !uploadsIn(['preparing', 'uploading'])) setBrowsing({ summary: nextPlan, edge: 'default' });
    else if (initialDayID && (!defaultEntry || orderedDays.some(day => !day.completed_at) || completedToday(orderedDays, clockNow))) setRequestedDayID(initialDayID);
  }
  // A blank week can differ from the selected workout's week. Only follow a changed date.
  let calendarMonday = calendarPage?.monday;
  const follow = calendarPage?.follow;
  if (plan && follow?.dayID) {
    const day = orderedDays.find(day => day.id === follow.dayID);
    const target = day ?? cursor ?? orderedDays.at(-1);
    if (target) {
      const date = recommendedDate(plan, target);
      if (!day || date !== follow.date) calendarMonday = mondayOf(date);
    }
  }
  const weekStrip = trainingWeekStrip(plan ? { ...plan, days: orderedDays } : undefined,
    requestedDayID ?? initialDayID, today, cursor, calendarMonday);
  const viewedWeek = weekStrip.week;
  const currentPlanId = plansQuery.data?.current_plan_id;
  const currentDetail = !otherPlan && (currentPlanId === undefined || currentPlanId === plan?.id);
  useEffect(() => {
    if (calendar) dates.refreshCalendar(trainingVisible && currentDetail ? planQuery.data ?? sourcePlan : undefined, orderedDays);
  }, [calendar, currentDetail, dates, orderedDays, planQuery.data, sourcePlan, trainingVisible]);
  useEffect(() => {
    const item = dates.state.getState().undoable;
    if (item && item.planId !== plan?.id) void dates.flush();
  }, [dates, plan?.id]);
  const planDay = weekStrip.selectedDay;
  const selectedDayID = planDay?.id ?? null;
  // A training handoff can pin exercise edits, but warmups follow each fresh detail.
  const warmup = usePreTrainingWarmup(warmupOutbox, studentId, planQuery.data ?? plan, selectedDayID, resolveExerciseMetadata);
  const warmupKey = warmup ? `${studentId}:${selectedDayID}` : undefined;
  if (openWarmup && openWarmup !== warmupKey) setOpenWarmup(undefined);
  const skipped = planDay?.skip?.status === 'approved';
  const pendingSkip = plan?.day_skip_enabled && planDay?.skip?.status === 'pending';
  const [skipDialog, setSkipDialog] = useState<{ plan: PlanDetail; day: PlanDay }>();
  const trainingModalVisible = !!skipDialog || videoActive || weightActive || !!openWarmup || !!calendar;
  if (completionFlow && completionFlow.dayId !== selectedDayID) setCompletionFlow(null);
  const dayState = planDay
    ? workoutDayState(orderedDays, planDay, clockNow)
    : null;
  const displayedPlan = plan && { status: plan.status, days: orderedDays };
  const editable = Boolean(displayedPlan && planDay && canWriteTrainingDay(displayedPlan, planDay.id, clockNow));
  const canEditRow = (row: WorkoutSetDraft) => Boolean(displayedPlan && planDay &&
    canWriteTrainingDay(displayedPlan, planDay.id, clockNow, setAccess(row)));
  const reviewKey = `${studentId}:${selectedDayID}`;
  const [advance, setAdvance] = useState<{
    key: string; id: string; stage: 'saving' | 'waiting' | 'ready'; taps: readonly number[];
  }>();
  const lastTap = useRef(0);
  useEffect(() => {
    if (advance?.stage !== 'waiting') return;
    const timer = setTimeout(() => {
      setAdvance(current => current === advance ? { ...current, stage: 'ready' } : current);
    }, 600);
    return () => clearTimeout(timer);
  }, [advance]);
  const [swipeOffer, setSwipeOffer] = useState<AddedSetSwipeOffer | null>(null);

  const reduced = useReducedMotion();
  // Undefined means the current visit is still loading. Null is an explicit collapse.
  const [expansion, setExpansion] = useState<{ key: string; id?: string | null; provisional?: boolean; reveal?: { inset: number; animated: boolean; alignTop?: boolean } }>({ key: reviewKey });
  if (expansion.key !== reviewKey) setExpansion({ key: reviewKey });
  const expand = (id: string | null, reveal: boolean | 'top' = false) => setExpansion(current => current.key === reviewKey
    ? { key: reviewKey, id, reveal: reveal ? { alignTop: reveal === 'top', inset: completionDockHeight, animated: !reduced } : undefined } : current);
  useEffect(() => {
    if (!expansion.reveal || !expansion.id) return;
    const { inset, animated, alignTop } = expansion.reveal;
    const title = exerciseTitles.current.get(expansion.id);
    const scroll = workoutScroll.current;
    const content = workoutContent.current;
    const viewport = scroll?.getNativeScrollRef?.();
    if (!scroll || !content || !viewport || !title) return;
    let active = true;
    // Measure after both blocks have laid out. The fixed completion dock covers the bottom of the scroll view.
    let frame: number;
    const reveal = () => {
      if (!active) return;
      if (userScrolling.current) { afterScroll.current = schedule; return; }
      title.measureInWindow((_x, y, _width, height) => {
        if (!active || !height) return;
        viewport.measureInWindow((_left, top, _w, h) => {
          if (!active || (!alignTop && y >= top && y + height <= top + h - inset)) return;
          title.measureLayout(content, (_x, contentY) => {
            if (!active) return;
            if (userScrolling.current) afterScroll.current = schedule;
            else scroll.scrollTo({ y: Math.max(0, contentY - spacing.base), animated });
          });
        });
      });
    };
    const schedule = () => { frame = requestAnimationFrame(reveal); };
    schedule();
    return () => { active = false; afterScroll.current = null; cancelAnimationFrame(frame); };
  }, [expansion]);
  const reminder = useFinishReminder(studentId);
  const [confirmDay, setConfirmDay] = useState<string>();
  const [fillingDay, setFillingDay] = useState<string>();
  const submitting = useRef<{ dayId: string; mode: FinishMode } | null>(null);
  const [preparingFinish, setPreparingFinish] = useState(false);
  // While a finish is being saved, sets cannot be added or removed. Edits still go through.
  const rowsLocked = useRef(false);
  const lockRows = (locked: boolean) => { rowsLocked.current = locked; setPreparingFinish(locked); };
  const filling = fillingDay === reviewKey && !reduced;
  const dayLocked = !!deferredDay || !!skipDialog || !!openWarmup || !!replay || preparingFinish || filling || !!completionPhase;
  const keepCompletionDay = useRef(false);
  useEffect(() => { keepCompletionDay.current = dayLocked; }, [dayLocked]);
  if (fillingDay && !filling) setFillingDay(undefined);
  useEffect(() => {
    if (!filling) return;
    const timer = setTimeout(() => setFillingDay(undefined), 500);
    return () => clearTimeout(timer);
  }, [filling, fillingDay]);
  const exerciseCheckVersions = useRef<Record<string, number>>({});
  const exerciseCheckOperations = useRef<Record<string, number>>({});
  const review =
    reviewState.key === reviewKey && reviewState.status === 'loaded'
      ? reviewState.value
      : null;
  const reviewLoaded =
    reviewState.key === reviewKey && reviewState.status === 'loaded';
  const historyQuery = useSetLogs(
    studentId,
    historySetRange(clockNow),
    Boolean(plan) || binding.data?.bind_request?.status === 'accepted',
  );
  const savedHistory = useHistoryCache(studentId, historyQuery.data?.logs, historyOffline(historyQuery));
  const estimateLogs = historyQuery.data?.logs ?? savedHistory ?? serverLogs;
  // The recorder and the displayed estimate must compare against the same history.
  // Only actual new records go through the repository's write methods.
  const estimatesRepository = useMemo(() => {
    const historySnapshot = (owner: string) => loadTrainingHistory(owner, estimateLogs, resolveExerciseMetadata);
    return {
      historySnapshot,
      fetchHistory: async (owner: string, exerciseId: string) => resolveE1RMFamily(exerciseId) === 'deadlift'
        ? (await historySnapshot(owner)).points.filter(point => point.exerciseId === exerciseId)
        : trainingE1RMRepository.fetchHistory(owner, exerciseId),
      upsertPoint: trainingE1RMRepository.upsertPoint.bind(trainingE1RMRepository),
      recordPR: trainingE1RMRepository.recordPR.bind(trainingE1RMRepository),
    };
  }, [estimateLogs, resolveExerciseMetadata, resolveE1RMFamily]);
  const pickerHistory = useMemo(() => pickerVisible
    ? overlaySetLogs(historyQuery.data?.logs ?? savedHistory ?? serverLogs ?? [], syncSnapshot) : [],
  [pickerVisible, historyQuery.data?.logs, savedHistory, serverLogs, syncSnapshot]);
  const upsert = useUpsertSetLog();
  const completion = useDayCompletion(plan?.id ?? '');
  const submitCompletion = completion.mutateAsync;
  const trainingActions = useMemo(() => new TrainingActions(() => {
    void track(AnalyticsEvent.WorkoutLogStart, {source:'training'});
  // One session per selected training day.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [reviewKey]);
  useEffect(() => {
    return setCompletionHandler((id, body) => plan?.days.some(day => day.id === id)
      ? submitCompletion(body ? { dayId: id, body } : id)
      : plansRepository.completeDay(id, undefined, body));
  }, [plan, setCompletionHandler, submitCompletion]);
  const undoCompletion = useDayCompletion(plan?.id ?? '', true);
  const e1rmKey = `${studentId}:${planDay?.id ?? ''}`;
  const e1rmByExercise =
    e1rmState.key === e1rmKey ? e1rmState.values : EMPTY_E1RM_BY_EXERCISE;
  // A variant can use a competition lift that isn't programmed today.
  const lifts = new Set(planDay?.exercises.flatMap(ex => ex.sets.flatMap(set =>
    set.pct_anchor === 'e1rm' && set.pct_lift ? [set.pct_lift] : [])));
  const catalog = catalogQuery.data?.exercises ?? savedWorkout.snapshot?.exercises ?? [];
  const estimateIds = lifts.size ? catalog
    .filter(ex => ex.main_lift_family && lifts.has(ex.main_lift_family) && resolveE1RMFamily(ex.id))
    .map(ex => ex.id) : [];
  const estimates = useCurrentE1RM(estimateIds.length ? studentId : '', estimateIds, resolveExerciseMetadata, 'always');
  const unit = workoutProfile?.unit_preference === 'lb' ? 'lb' : 'kg';
  // The queue owns optimistic removals and can restore a rejected DELETE.
  const availableLogs = logs;
  const removalRevision = Object.values(syncSnapshot.confirmed).filter(item => item.remove).map(item => item.id).join(',');
  const synthesizedDrafts = planDay ? [...synthesizeDrafts(planDay, availableLogs), ...studentAddedDrafts(planDay.id, availableLogs)] : [];
  const synthesizedIDs = new Set(synthesizedDrafts.map(draft => draft.stableSetId));
  synthesizedDrafts.push(...Object.values({ ...syncSnapshot.drafts, ...draftOverrides }).filter(draft => draft.kind && draft.exercise.plan_day_id === selectedDayID && !synthesizedIDs.has(draft.stableSetId) && (syncSnapshot.drafts?.[draft.stableSetId] || (!syncSnapshot.pending.some(entry => entry.stableSetId === draft.stableSetId && entry.remove) && !syncSnapshot.confirmed[draft.stableSetId]?.remove)) &&
    (draft.kind === 'added' || planDay?.exercises.some(exercise => exercise.id === draft.exercise.id))));
  const order = selectedDayID && syncSnapshot.addedOrder?.[selectedDayID];
  if (order) {
    const positions = new Map(order.map((id, index) => [id, index]));
    const position = (draft: WorkoutSetDraft) => draft.kind === 'added' ? positions.get(draft.exercise.exercise_id) ?? order.length : -1;
    synthesizedDrafts.sort((a, b) => position(a) - position(b));
  }
  const effortChoices = useEffortChoices(studentId, synthesizedDrafts.map(row => row.exercise.exercise_id));
  const rememberEffort = (row: WorkoutSetDraft) => effortChoices.remember(row.exercise.exercise_id, row.effortKind ?? 'rpe');
  const baseDrafts = synthesizedDrafts.map(draft => {
    const local = draftOverrides[draft.stableSetId];
    const original = syncSnapshot.originalWeights?.[draft.stableSetId];
    if (original?.loggedDate === (draft.sourceLog?.logged_date ?? today)) draft = { ...draft, originalWeightText: original.weightText };
    if (draft.kind === 'extra' && !draft.sourceLog) return restoreExtraDraft(draft, planDay);
    if (local && !local.sourceLog && !draft.sourceLog) return local;
    // Empty effort has no RPE/RIR discriminator on the wire; retain this session's choice.
    return local && !local.rpeText && !draft.rpeText
      ? { ...draft, effortKind: local.effortKind } : draft;
  });
  const canTrain = editable || baseDrafts.some(row => needsSetResult(row) && canEditRow(row));
  const history = useWorkoutHistory(canTrain ? planDay : null, historyQuery.data?.logs, studentId, today);
  const suggestionsQuery = useWeightSuggestions(studentId, selectedDayID ?? '', HISTORY_WEIGHT_PREFILL_ENABLED && canTrain);
  const prefilledDrafts = baseDrafts.map(draft => {
    const prescription = decodePrescription(draft.planSet);
    if (prescription.reference || draft.sourceLog || draft.kind || draft.weightText || prescription.intensity?.kind !== 'pct') return draft;
    const lift = draft.planSet.pct_lift;
    const family = lift ?? resolveE1RMFamily(draft.exercise.exercise_id);
    const registered = family ? workoutProfile?.[`${family}_1rm_kg`] : null;
    const outcome = weightSuggestionOutcome({ planSet: draft.planSet, exercise: draft.exercise,
      priorDrafts: baseDrafts.slice(0, baseDrafts.indexOf(draft)), sameDayLogs: availableLogs,
      historyLogs: historyQuery.data?.logs ?? [], unit,
      e1RMKg: (lift ? estimates.data?.byFamily[lift] : e1rmByExercise[draft.exercise.exercise_id]) ?? null,
      registeredOneRMKg: registered == null ? null : Number(registered), family });
    return outcome.suggestion ? { ...draft, weightText: String(outcome.suggestion.weightKg),
      ...(lift ? { dropHint: outcome.suggestion.label } : {}) } : draft;
  });
  const gateIntent = selectedDayID ? completionIntents[selectedDayID] : undefined;
  const localHold = planDay?.completed_at && heldDay?.owner === studentId && heldDay.dayId === selectedDayID ? heldDay : undefined;
  const hold = gateIntent ?? localHold;
  const visibleDrafts = prefilledDrafts.map(row => {
    const heldAt = hold?.startedAt;
    if (!heldAt || !holdCoversRow(hold, row)) return row;
    const fill = hold.body?.fill?.find(item => item.plan_exercise_id === row.exercise.id && item.set_index === row.setIndex);
    // The plan can confirm a fill before the log returns its calculated weight.
    const confirmedFill = row.planSet.filled_by === 'hold' && (!row.sourceLog || row.sourceLog.filled_by === 'hold');
    if (!needsSetResult(row) && !(confirmedFill && fill)) return row;
    const sourceLog: SetLog = { ...allDayLogRequest(row), ...fill, id: `local:${row.stableSetId}`, student_id: studentId,
      exercise_id: row.exercise.exercise_id, plan_exercise_id: row.exercise.id, plan_day_id: row.exercise.plan_day_id,
      rpe: fill?.rpe ?? (row.effortKind !== 'rir' && row.rpeText ? row.rpeText : null),
      completed: true, failed: false, assumed: true, filled_by: 'hold', adhoc: false,
      logged_at: heldAt, logged_date: gymDayText(new Date(heldAt)) };
    return { ...row, weightText: sourceLog.weight_kg ?? '', repsText: String(recordedReps(isFailureSet(row.planSet), sourceLog.reps) ?? ''), status: 'complete' as const, sourceLog };
  });
  const mayShowRanges = canTrain && Boolean(planDay?.exercises.some(exercise => exercise.sets.some(rangeIntensities)));
  // Logs carry no prescribed warm-up mark, so remember the slots after a plan refresh drops their day.
  const warmupSlots = useMemo(() => prescribedWarmups(plan?.days ?? []), [plan?.days]);
  const [knownWarmups, setKnownWarmups] = useState<ReadonlySet<string>>(new Set());
  if (warmupSlots.some(slot => !knownWarmups.has(slot))) setKnownWarmups(new Set([...knownWarmups, ...warmupSlots]));
  const historyByFamily = useMemo(() => {
    if (!mayShowRanges || !rangePoints) return new Map<LiftFamily, E1RMHistoryPoint[]>();
    const records = rangeLogSnapshot(plan?.days ?? [], [...(historyQuery.data?.logs ?? []), ...(serverLogs ?? [])], syncSnapshot, knownWarmups);
    return indexRangeHistory(rangePoints, records, resolveE1RMFamily);
  }, [mayShowRanges, knownWarmups, rangePoints, plan?.days, historyQuery.data?.logs, serverLogs, syncSnapshot, resolveE1RMFamily]);
  const catalogPending = catalogQuery.isPending && !savedWorkout.snapshot?.exercises;
  const profilePending = profileQuery.isPending && workoutProfile === undefined;
  // An unknown stance resolves to its family, so a null family is final once the catalog is here.
  const pendingRanges = canTrain && (catalogPending || profilePending || rangePoints === undefined)
    ? new Set(visibleDrafts.filter(row => needsSetResult(row) && !row.sourceLog?.is_warmup &&
      (catalogPending || resolveE1RMFamily(row.exercise.exercise_id)) && rangeIntensities(row.planSet))
      .map(row => row.stableSetId)) : undefined;
  const waitingForRanges = Boolean(pendingRanges?.size) && !rangeWaitExpired;
  useEffect(() => {
    if (!waitingForRanges) return;
    // Optional inputs must never block the workout indefinitely, even without an offline snapshot.
    const timer = setTimeout(() => setRangeWaitExpired(true), 2000);
    return () => clearTimeout(timer);
  }, [studentId, waitingForRanges]);
  const ranges = canTrain && planDay && !waitingForRanges
    ? allDayWeightRanges(planDay, visibleDrafts, serverLogs ?? [], {
      familyFor: resolveE1RMFamily, historyByFamily, unit, now: new Date(),
      registeredKg: family => parseFiniteDecimal(workoutProfile?.[`${family}_1rm_kg`] ?? ''),
    }) : undefined;
  const sheet = planDay ? buildAllDaySheet(planDay, availableLogs, HISTORY_WEIGHT_PREFILL_ENABLED ? suggestionsQuery.data?.suggestions ?? [] : [], {
    plan: plan ?? undefined, planDays: orderedDays, exerciseName: id => resolveExerciseMetadata(id)?.name,
    unit,
    effortPreferences: { ...history.efforts, ...effortChoices.choices },
    accessoryHistory: history.weights ? { weights: history.weights,
      isAccessory: id => resolveExerciseMetadata(id)?.exerciseType === 'accessory' } : undefined,
    ranges, pendingRanges, waitingForRanges, drafts: visibleDrafts, exerciseChecks: checkedExercises[reviewKey], expandedExerciseId: expansion.key === reviewKey ? expansion.id : undefined,
  }) : { exercises: [] };
  const speedSetFor = (row: WorkoutSetDraft): SpeedSet | undefined => {
    if (!VBT_ENABLED || row.kind === 'warmup') return;
    const exerciseId = row.exercise.exercise_id;
    const catalog = catalogQuery.data?.exercises ?? savedWorkout.snapshot?.exercises;
    const lift = speedLift(catalog?.find(item => item.id === exerciseId));
    const ordinal = sheet.exercises.findIndex(block => block.exercise.id === row.exercise.id) + 1;
    if (lift && ordinal) return { studentId, stableSetId: row.stableSetId, exerciseId, ordinal, lift };
  };
  const liveDrafts = sheet.exercises.flatMap(block => block.rows);
  const progress = setProgress(liveDrafts);
  // The week strip shares the sheet's server + outbox snapshot, even for a different day.
  const { remainingByDay, canRevisit } = useMemo(() => {
    const counts = new Map<string, number>();
    let canRevisit = false;
    if (!serverLogs || !plan) return { remainingByDay: counts, canRevisit };
    const byExercise = new Map<string, SetLog[]>();
    for (const log of logs) {
      if (!log.plan_exercise_id) continue;
      const group = byExercise.get(log.plan_exercise_id) ?? [];
      group.push(log);
      byExercise.set(log.plan_exercise_id, group);
    }
    for (const day of orderedDays) {
      if (!day.completed_at || day.completion_source === 'backfill') continue;
      const hold = completionIntents[day.id] ?? (heldDay?.owner === studentId && heldDay.dayId === day.id ? heldDay : undefined);
      const dayLogs = day.exercises.flatMap(exercise => byExercise.get(exercise.id) ?? []);
      const rows = synthesizeDrafts(day, dayLogs);
      const count = rows.filter(row => needsSetResult(row) && !holdCoversRow(hold, row)).length;
      if (count) counts.set(day.id, count);
      // After the last catch-up the plan can be empty, but today's edits are still reachable.
      canRevisit ||= count > 0 || rows.some(row => !row.kind && row.sourceLog &&
        canWriteTrainingDay({ status: plan.status, days: [day] }, day.id, clockNow, setAccess(row)));
    }
    return { remainingByDay: counts, canRevisit };
  }, [orderedDays, logs, serverLogs, completionIntents, heldDay, studentId, clockNow, plan]);
  const hasOpenSets = !!selectedDayID && remainingByDay.has(selectedDayID);
  const confirming = confirmDay === reviewKey && editable && !planDay?.completed_at && progress.done < progress.total;
  if (confirmDay && !confirming) setConfirmDay(undefined);
  const restExercise = currentRestExercise(sheet.exercises);
  const restTarget = (exercise: PlanExercise | null, setId: string | null) => {
    const metadata = exercise ? resolveExerciseMetadata(exercise.exercise_id) : null;
    return {
      dayId: exercise?.plan_day_id,
      exerciseId: exercise?.exercise_id,
      exerciseName: exercise ? exerciseTitle(metadata) : '',
      prescribed: prescribedRestSeconds(exercise, setId),
      accessory: isAccessoryExercise(metadata?.exerciseType),
    };
  };
  const activeDay = useRef(reviewKey);
  const accessoryDraftsRef = useRef(liveDrafts);
  useEffect(() => {
    activeDay.current = reviewKey;
    accessoryDraftsRef.current = liveDrafts;
  }, [reviewKey, liveDrafts]);
  const leftFinishedDay = () => planDay?.completed_at && activeDay.current !== reviewKey;
  // Drafts are rebuilt each render; only changes to log identities need a fetch.
  const videoSetKey = JSON.stringify(
    liveDrafts.flatMap((draft) =>
      draft.sourceLog?.id && !isLocalSetId(draft.sourceLog.id)
        ? [{ stableSetId: draft.stableSetId, setLogId: draft.sourceLog.id,
            ...(VBT_ENABLED && { readyVideoId: draft.sourceLog.ready_video_id }) }]
        : [],
    ),
  );
  useEffect(() => {
    const sets: VideoAttachmentSet[] = JSON.parse(videoSetKey);
    void hydrateRemoteVideoAttachments(studentId, sets);
  }, [studentId, selectedDayID, videoSetKey, videoRefresh]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    const delay = 60_000 - (Date.now() % 60_000);
    const timeout = setTimeout(() => {
      setClockNow(new Date());
      interval = setInterval(() => setClockNow(new Date()), 60_000);
    }, delay);
    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      void trackTrainingTabVisit();
      if (!studentId) return undefined;
      void queryClient.invalidateQueries({ queryKey: meetListKey(studentId) });
      let active = true;
      const timer = setTimeout(() => {
        void trainingE1RMRepository
          .unacknowledgedPRs(studentId)
          .then((events) => {
            if (!active || useSessionStore.getState().user?.id !== studentId) return;
            return Promise.all(events.map(event => trainingE1RMRepository.acknowledgePR(event.id)));
          }).catch(() => {
            // Keep failed acknowledgements pending for the next visit.
          });
      }, TRAINING_LIMITS.prReplayDelayMs);
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }, [studentId, queryClient]),
  );

  useEffect(() => {
    const generation = loadGeneration.current.begin('review');
    const key = `${studentId}:${selectedDayID}`;
    if (!studentId || !selectedDayID) return;
    void readReview(studentId, selectedDayID).then((storedReview) => {
      if (!loadGeneration.current.isCurrent('review', generation)) return;
      setReviewState({ key, status: 'loaded', value: storedReview });
    });
  }, [selectedDayID, studentId]);

  useEffect(() => {
    const generation = loadGeneration.current.begin('e1rm');
    if (!studentId || !planDay) return;
    const key = `${studentId}:${planDay.id}`;
    // One local snapshot covers all competition stances, including lifts absent from this day.
    void estimatesRepository.historySnapshot(studentId)
      .then(({ points }) => {
        if (!loadGeneration.current.isCurrent('e1rm', generation)) return;
        const next: Record<string, number | null> = {};
        const exerciseIds = new Set(planDay.exercises.map(exercise => exercise.exercise_id));
        for (const exerciseId of exerciseIds) {
          const history = points.filter(point => point.exerciseId === exerciseId);
          const metadata = resolveExerciseMetadata(exerciseId);
          next[exerciseId] = metadata
            ? buildE1RMSeries(history, metadata.competitionFamily).currentKg
            : null;
        }
        setE1rmState({ key, values: next });
        setRangeHistory({ studentId, points });
      }).catch(() => {
        if (!loadGeneration.current.isCurrent('e1rm', generation)) return;
        // Percentage estimates keep their last successful read for this day.
        setRangeHistory({ studentId, points: [] });
      });
  }, [planDay, resolveExerciseMetadata, studentId, removalRevision, estimatesRepository]);

  const refresh = useCallback(
    async (mode: 'full' | 'volatileOnly' = 'full') => {
      const requests: Promise<unknown>[] = [];
      if (mode === 'full') {
        throttle.current.recordFullRefresh();
        requests.push(plansQuery.refetch());
        if (selectedPlan)
          requests.push(
            planQuery.refetch(),
            logsQuery.refetch(),
            historyQuery.refetch(),
          );
      }
      if (mode === 'volatileOnly' && selectedPlan && hasDaySkip(plan)) requests.push(planQuery.refetch());
      await Promise.all(requests);
      // Also refresh attachments on throttled tab returns and manual refreshes.
      setVideoRefresh((value) => value + 1);
    },
    [
      historyQuery,
      plan,
      logsQuery,
      planQuery,
      plansQuery,
      selectedPlan,
    ],
  );
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useFocusEffect(
    useCallback(() => {
      enterPlan.current();
      setTrainingVisible(true);
      setEntryDay(gymDayText(new Date()));
      setClockNow(new Date());
      let active = true;
      const revision = selectionRevision.current;
      void refreshRef.current(throttle.current.refreshWhenReturning()).then(() => {
        if (active && revision === selectionRevision.current) enterPlan.current();
      });
      return () => {
        active = false;
        void dates.flush();
        setTrainingVisible(false);
        setExpansion(current => ({ key: current.key }));
        setConfirmDay(undefined);
        setSwipeOffer(null);
        setOutlookOwner(null);
        if (!keepCompletionDay.current) setRequestedDayID(null);
      };
    }, [dates, setRequestedDayID, setConfirmDay]),
  );
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state !== 'active') setSwipeOffer(null);
      if (state === 'active') {
        const currentDay = gymDayText(new Date());
        resumePlanNotices(currentDay);
        if (currentDay !== lastEntryDay.current) reenterAfterGymDay.current();
        setEntryDay(currentDay);
        setClockNow(new Date());
        void refreshRef.current(throttle.current.refreshWhenReturning());
      }
    });
    const blur = AppState.addEventListener('blur', () => setSwipeOffer(null));
    return () => { listener.remove(); blur.remove(); };
  }, []);
  // Keep external day jumps pending until the athlete closes the reward and review.
  useEffect(() => {
    if (notificationDay?.studentId !== studentId || dayLocked) return;
    void Promise.resolve().then(() => {
      setRequestedDayID(notificationDay.dayId);
      useStudentTabsStore.setState({ videoNotificationDay: null });
    });
  }, [notificationDay, studentId, setRequestedDayID, dayLocked]);
  useEffect(() => {
    if (jumpToken === previousJump.current || dayLocked) return;
    previousJump.current = jumpToken;
    void Promise.resolve().then(() => {
      if (handoff && handoff.plan.trainee_id === studentId) {
        queryClient.setQueryData(
          planKeys.detail(handoff.plan.id),
          handoff.plan,
        );
        queryClient.setQueryData(
          setKeys.range(studentId, planLogRange(handoff.plan)),
          { logs: handoff.existingLogs },
        );
        setRequestedDayID(handoff.dayID);
      } else { setRequestedDayID(null); }
      setEditingPlan(handoff?.plan.trainee_id === studentId ? handoff.plan : null);
      void refreshRef.current(throttle.current.refreshWhenReturning());
    });
  }, [handoff, jumpToken, queryClient, studentId, setRequestedDayID, dayLocked]);
  useEffect(() => {
    if (replay || planRevision === previousRevision.current) return;
    previousRevision.current = planRevision;
    void refreshRef.current();
  }, [planRevision, replay]);
  const startKey = `${studentId}:${selectedDayID}`;
  const noteEntries = useRef(new Map<string,{entry:View;row:WorkoutSetDraft}>());
  const noteViews = useRef(new Set<string>());
  const phase = planDay?.completed_at ? 'after' : liveDrafts.some(row=>row.status !== 'pending') ? 'during' : 'before';
  const measureNoteEntries = useCallback(() => {
    const scroll = workoutScroll.current?.getNativeScrollRef?.();
    const owner = studentScope();
    if (!owner || !scroll || !trainingVisible || !foreground) return;
    scroll.measureInWindow?.((_x,top,_w,h) => {
      noteEntries.current.forEach(({entry,row},key) => {
        if (noteViews.current.has(key)) return;
        entry.measureInWindow?.((_left,y,_width,height) => {
          if (height <= 0 || y < top || y + height > top + h || noteEntries.current.get(key)?.entry !== entry || noteViews.current.has(key)) return;
          noteViews.current.add(key);
          studentAction('message',{kind:'note',stage:'shown',phase,plan_day_id:row.exercise.plan_day_id,
            exercise_id:row.exercise.exercise_id,plan_exercise_id:row.exercise.id},owner);
        });
      });
    });
  },[trainingVisible,foreground,phase]);
  useEffect(() => { measureNoteEntries(); },[measureNoteEntries]);
  const onScrollEnd = () => {
    userScrolling.current = false;
    const resume = afterScroll.current;
    afterScroll.current = null;
    resume?.();
    measureNoteEntries();
  };
  const state: TrainingLoadState =
    (!hasShownWorkoutForStudent && waitingForRanges) || (syncReadyOwner !== studentId) || (!savedWorkout.ready && !plansQuery.data) ||
    (!selectedPlan && plansQuery.isLoading) ||
    (selectedPlan && ((!plan && planQuery.isLoading) || (!serverLogs && logsQuery.isLoading)))
      ? { kind: 'loading' }
      // A failed background refetch keeps the loaded day; only a load with nothing to show is an error.
      : (!selectedPlan && plansQuery.isLoadingError) || (!plan && planQuery.isLoadingError) || (!serverLogs && logsQuery.isLoadingError)
        ? {
            kind: 'error',
            error: plansQuery.error ?? planQuery.error ?? logsQuery.error,
          }
        : !planDay
          ? { kind: 'noPlan' }
          : { kind: 'loaded', planDay, drafts: liveDrafts };
  if (state.kind === 'loaded' && !hasShownWorkoutForStudent) setHasShownWorkoutForStudent(true);
  const removeRecordedE1RM = async (draft: WorkoutSetDraft, setLogId: string) => {
    await trainingE1RMRepository.removeSetLog(studentId, setLogId);
    const exerciseId = draft.exercise.exercise_id;
    if (estimateIds.includes(exerciseId)) void estimates.refetch();
    const history = await estimatesRepository.fetchHistory(studentId, exerciseId);
    const metadata = resolveExerciseMetadata(exerciseId);
    const value = metadata ? buildE1RMSeries(history, metadata.competitionFamily).currentKg : null;
    const key = `${studentId}:${draft.exercise.plan_day_id}`;
    setE1rmState(current => current.key === key ? { key, values: { ...current.values, [exerciseId]: value } } : current);
  };
  const selectDay = (id: string | null) => {
    if (dayLocked) return;
    selectionRevision.current++;
    // Re-selecting the current day must not clear data whose load key is unchanged.
    if ((id ?? weekStrip.todayDay?.id) === selectedDayID) {
      if (id && viewedWeek?.cells.some(cell => cell.isSelected) &&
          pendingDates.some(item => !item.saved && item.clientID === calendarPage?.clientID)) return;
      setRequestedDayID(id ?? cursor?.id ?? null);
      return;
    }
    loadGeneration.current.begin('review');
    loadGeneration.current.begin('e1rm');
    setReviewState({
      key: `${studentId}:${id}`,
      status: 'loading',
      value: null,
    });
    setCompletionFlow(null);
    setPickerVisible(false);
    setE1rmState({ key: '', values: {} });
    setEditingPlan(null);
    setRequestedDayID(id ?? cursor?.id ?? null);
  };
  const refreshToday = async () => {
    if (refreshing || dayLocked) return;
    selectDay(null);
    setRefreshing(true);
    try { await refresh(); enterPlan.current(); }
    finally { setRefreshing(false); }
  };
  const videoContext = { sets: liveDrafts.map(draft => ({ stableSetId: draft.stableSetId, setLogId: draft.sourceLog?.id })),
    exerciseIds: planDay?.exercises.map(exercise => exercise.id) ?? [] };
  const videoContextKey = JSON.stringify(videoContext);
  useEffect(() => {
    if (selectedDayID) void completionGate.updateVideoContext(selectedDayID, JSON.parse(videoContextKey)).catch(() => {});
  }, [completionGate, selectedDayID, videoContextKey]);
  useVideoUploadStore(store => store.records);
  useVideoUploadStore(store => store.attachmentEditRevision);
  const completionVideos = selectedDayID ? dayVideos(selectedDayID, videoContext).map(row => {
    const draft = liveDrafts.find(draft => draft.stableSetId === row.stableSetId || draft.sourceLog?.id === row.upload.setLogId);
    return { ...row, badge: draft ? { exerciseName: exerciseTitle(resolveExerciseMetadata(draft.exercise.exercise_id)),
      setOrdinal: draft.setIndex + 1, weightKg: Number(draft.weightText) || null, ...videoReps(isFailureSet(draft.planSet), Number(draft.repsText) || null), rpe: Number(draft.rpeText) || null } : undefined };
  }) : [];
  const waitingForNetwork = Boolean(selectedDayID && completionGate.awaitingNetwork(selectedDayID));
  const waitingForVideos = Boolean(selectedDayID && completionGate.videoIntent(selectedDayID)) || waitingForNetwork;
  const pendingDaySets = syncSnapshot.pending.filter(entry => entry.dayId === selectedDayID);
  const retryQueuedSets = (planDay?.completed_at || gateIntent?.released) && pendingDaySets.some(entry => entry.status === 'failed');
  const pendingCatchUp = useRef<string | null>(null);
  const caughtUp = !!planDay?.completed_at && progress.total > 0 && progress.done === progress.total;
  useEffect(() => {
    if (!pendingCatchUp.current) return;
    if (pendingCatchUp.current !== reviewKey || !caughtUp) {
      pendingCatchUp.current = null;
    } else if (!pendingDaySets.length) {
      // Local progress is optimistic. Confirm the catch-up only after the server accepts it.
      pendingCatchUp.current = null;
      dates.state.setState({ receipt: t('training.finish.caughtUp') });
    }
  });
  const retryDaySets = () => {
    if (!selectedDayID) return;
    // After a restart, only a missing result in the confirmed rows merits a catch-up receipt.
    if (caughtUp && !gateIntent) {
      const confirmed = overlaySetLogs(serverLogs ?? [], { ...syncSnapshot, pending: [] });
      if (synthesizeDrafts(planDay, confirmed).some(needsSetResult)) pendingCatchUp.current = reviewKey;
    }
    void setSyncQueue.sendNow(selectedDayID, true);
  };
  const completionCoordinator = useMemo(() => new SetCompletionCoordinator(setSyncQueue, completionGate, {
    reward: dayId => {
      if (reviewKey === `${studentId}:${dayId}`) setCompletionFlow(current =>
        current && current.dayId !== dayId ? current : { dayId, phase: 'celebration' });
    },
    prepareVideos: hydrateVideoUploads,
    videosDelivered: (dayId, context) => completionVideoSummary(dayVideos(dayId, context).map(row => row.upload)).delivered,
    error: error => { setRewardAfterPad(undefined); setFillingDay(undefined); setHeldDay(null); setCompletionFlow(null); coachAlert(t('student.todayWorkoutScreen.copy001'), completionError(error, false)); },
  }), [setSyncQueue, completionGate, setCompletionFlow, dayVideos, reviewKey, studentId]);
  const syncCompletionState = useSyncExternalStore(completionCoordinator.subscribe, completionCoordinator.snapshot);
  useEffect(() => () => completionCoordinator.reset(), [completionCoordinator]);
  useFocusEffect(useCallback(() => () => completionCoordinator.reset(), [completionCoordinator]));
  if (swipeOffer && (swipeOffer.dayKey !== reviewKey || !trainingVisible || !foreground || !editable
    || trainingModalVisible || outlookOpen || pickerVisible || noteRow || completionPhase)) {
    setSwipeOffer(null);
  }
  useEffect(() => onSyncedDayCompletion(async (owner,dayId) => {
    if (owner !== studentId) return;
    if (dayId === selectedDayID) {
      const duration = trainingActions.savedDuration();
      if (duration !== undefined) void track(AnalyticsEvent.WorkoutLogSave, {
        n_sets:accessoryDraftsRef.current.filter(row=>row.kind !== 'warmup' && row.status !== 'pending').length,
        duration_ms:duration,
      });
    }
    bumpCompletion();
    void queryClient.invalidateQueries({ queryKey: planKeys.all });
    void queryClient.invalidateQueries({ queryKey: setKeys.all });
  }), [studentId, queryClient, bumpCompletion, trainingActions, selectedDayID]);
  const requestFinish = (choice?: FinishMode, skip = false) => {
    if (!planDay || skipped || submitting.current || dayLocked || completion.isPending || undoCompletion.isPending ||
      syncCompletionState === 'syncing' || syncCompletionState === 'reward') return;
    setAdvance(undefined);
    const retryMode = syncCompletionState === 'failed' ? completionGate.retryMode(planDay.id) : undefined;
    if (!choice && !retryMode && reminder.enabled && progress.done < progress.total) {
      if (syncCompletionState === 'failed') completionCoordinator.reset();
      setConfirmDay(reviewKey);
      return;
    }
    const mode = retryMode ?? gateIntent?.mode ?? choice ?? 'all';
    setConfirmDay(undefined);
    submitting.current = { dayId: planDay.id, mode };
    lockRows(true);
    if (skip && mode === 'all') reminder.save.mutate(false);
    if (mode === 'all' && !reduced && progress.total) setFillingDay(reviewKey);
    void completeDay(mode).finally(() => {
      lockRows(false);
      submitting.current = null;
    });
  };
  const completeDay = async (mode: FinishMode | 'undo') => {
    if (!planDay || completion.isPending || undoCompletion.isPending) return;
    setRequestedDayID(planDay.id);
    if (mode !== 'undo') {
      const recordHold = trainingActions.prepareResult('hold');
      editor.close();
      setRestCompletionSignal(value => value + 1);
      try {
        const currentRows = () => {
          const rows = accessoryDraftsRef.current;
          if (rows.some(row => row.exercise.plan_day_id !== planDay.id)) throw new Error('Training day changed');
          return rows;
        };
        // Choose the rows at the tap, before waiting for anything. Read each one again right
        // before its write, so an edit still being saved wins.
        const ids = mode === 'later' ? [] : currentRows().filter(row => row.kind && !row.sourceLog?.completed && !row.sourceLog?.failed).map(row => row.stableSetId);
        for (const id of ids) {
          const write = await saveQueue.current.enqueue(async () => completionWrites(currentRows()).find(({ row }) => row.stableSetId === id));
          if (write) await saveRow(write.row, write.request);
        }
        const body = await saveQueue.current.enqueue(async () => {
          const rows = currentRows();
          // Retry may follow a queued clear of the only result. Recheck after that write.
          if (mode === 'later') return setProgress(rows).done ? undefined : null;
          for (const row of rows.filter(item => item.kind === 'warmup' && !item.weightText.trim())) {
            if (row.sourceLog) await setSyncQueue.remove({ stableSetId: row.stableSetId, dayId: planDay.id, log: row.sourceLog });
            await setSyncQueue.discardDraft(row.stableSetId);
            setDraftOverrides(current => { const next = { ...current }; delete next[row.stableSetId]; return next; });
          }
          return completionGate.intent(planDay.id)?.body ?? holdCompletionBody(rows);
        });
        if (body === null) {
          await completionGate.forget(planDay.id);
          completionCoordinator.reset();
          setConfirmDay(reviewKey);
          return;
        }
        setHeldDay(body ? { owner: studentId, dayId: planDay.id, startedAt: new Date().toISOString(), body,
          fillSetIds: videoContext.sets.map(set => set.stableSetId) } : null);
        if (mode === 'later') expand(null);
        lockRows(false);
        planNotice.trained();
        await completionCoordinator.begin(planDay.id, syncCompletionState === 'failed', videoContext, body, false,
          mode === 'later' ? undefined : () => recordHold(liveDrafts), mode);
      } catch (error) { setFillingDay(undefined); coachAlert(t('student.setEntrySheet.copy010'), saveErrorCopy(error)); }
      return;
    }
    try {
      // Cold start can show a snapshot before either request returns. Give undo
      // the same cached plan and rows that the athlete is looking at.
      if (savedPlan) {
        if (!planQuery.data) queryClient.setQueryData(planKeys.detail(savedPlan.plan.id), savedPlan.plan);
        if (!logsQuery.data) queryClient.setQueryData(setKeys.range(studentId, range), { logs: savedPlan.logs });
      }
      await undoCompletion.mutateAsync(planDay.id);
      await completionGate.forget(planDay.id);
      setHeldDay(null);
      completionCoordinator.reset();
      bumpCompletion();
      setCheckedExercises(current => ({ ...current, [reviewKey]: {} }));
      await queryClient.invalidateQueries({ queryKey: setKeys.all });
    } catch (error) { coachAlert(t('student.todayWorkoutScreen.copy001'), completionError(error, true)); }
  };
  const pendingCircle = (row: WorkoutSetDraft) => needsSetResult(row) || (isFailureSet(row.planSet) && row.kind === 'extra' && row.status === 'pending');
  const commit = (input: {
    stableSetId: string;
    weightText: string;
    repsText: string;
    rpeText: string;
    effortKind?: EffortKind;
    failed: boolean;
    completed?: boolean;
    attachmentOnly?: boolean;
    forVideo?: boolean;
    tappedAt?: number;
    deferEstimate?: boolean;
    accessory?: { request: SetLogUpsertRequest; mode: 'single' | 'all' };
    quickLogDate?: string;
    originalWeightText?: string;
  }) => {
    let videoLogId: Promise<string> | undefined;
    const videoWait = input.forVideo ? new AbortController() : undefined;
    // The editor can enqueue multiple digits before the circle write settles.
    const tappedRows = input.accessory ? accessoryDraftsRef.current : liveDrafts;
    const operation = async () => {
      const currentDrafts = input.accessory && activeDay.current === reviewKey ? accessoryDraftsRef.current : tappedRows;
      const draft = currentDrafts.find(
        (candidate) => candidate.stableSetId === input.stableSetId,
      );
      if (!draft) return;
      if (useSessionStore.getState().user?.id !== studentId) throw new Error('Session changed');
      const latestPlan = queryClient.getQueryData<PlanDetail>(
        planKeys.detail(plan?.id ?? ''),
      );
      if (replay && input.stableSetId === replay.row.stableSetId && latestPlan && !replaySetMatches(latestPlan, replay.row))
        throw new Error('Selected day is no longer current');
      const now = new Date();
      const dayId = draft.exercise.plan_day_id;
      const access = setAccess(draft);
      if (dayId !== selectedDayID || !displayedPlan || !canWriteTrainingDay(displayedPlan, dayId, now, access) ||
          (latestPlan && !canWriteTrainingDay(writePlan(latestPlan), dayId, now, access))) {
        if (!input.attachmentOnly && !input.quickLogDate) coachAlert(
          t('student.setEntrySheet.copy010'),
          t('student.todayWorkoutScreen.copy024'),
        );
        throw new Error('Selected day is no longer writable');
      }
      const finished = planDay?.completed_at || latestPlan?.days.find(day => day.id === dayId)?.completed_at || completionGate.intent(dayId);
      const completed = input.completed ?? true;
      // A saved edit without a result may still carry the original training date.
      const logDate = finished && needsSetResult(draft) && (completed || input.failed) && !input.quickLogDate ? gymDayText(now)
        : (!input.quickLogDate && draft.sourceLog && !isLocalSetId(draft.sourceLog.id)
        ? draft.sourceLog.logged_date
        : draft.kind === 'added'
          ? draft.loggedDate ?? pinnedDates.current.get(draft.exercise.id) ?? gymDayText(new Date())
          : input.quickLogDate ?? gymDayText(new Date()));
      if (draft.kind === 'added') pinnedDates.current.set(draft.exercise.id, logDate);
      const weight = parseFiniteDecimal(input.weightText);
      const reps = input.accessory?.request.reps ?? Number(input.repsText);
      const countedReps = recordedReps(isFailureSet(draft.planSet), reps);
      const actualEffort = input.accessory?.request ?? effortFields(input.effortKind ?? 'rpe', input.rpeText);
      const rpe = actualEffort.rpe == null ? null : Number(actualEffort.rpe);
      const actualRIR = actualEffort.actual_rir ?? null;
      if (
        (input.weightText.trim() !== '' && weight === null) ||
        (weight !== null && weight < 0) ||
        !Number.isInteger(reps) ||
        reps < 0 ||
        reps > 99 ||
        (rpe !== null && (rpe < 0 || rpe > 10)) ||
        (actualRIR !== null && (!Number.isInteger(actualRIR) || actualRIR < 0 || actualRIR > 9))
      ) {
        if (!input.attachmentOnly && !input.quickLogDate) coachAlert(
          t('student.setEntrySheet.copy010'),
          t('student.todayWorkoutViewModelRecordingError.copy004'),
          [{ text: t('student.restTimerExplanationView.copy005') }],
        );
        throw new Error('Invalid set input');
      }
      try {
        const inlineRequest = input.accessory?.request;
        const request: SetLogUpsertRequest = inlineRequest ? { ...inlineRequest, ...(draft.kind === 'added' ? { logged_date: logDate } : {}) } : {
          plan_exercise_id: draft.exercise.id,
          ...(input.quickLogDate ? { logged_date: input.quickLogDate } : {}),
          set_index: draft.setIndex,
          weight_kg: weight === null ? null : String(weight),
          reps,
          rpe: rpe === null ? null : String(rpe),
          actual_rir: actualRIR,
          completed: completed && !input.failed,
          failed: input.failed,
        };
        const nextStatus = setResultStatus(request);
        const preparing = submitting.current?.dayId === dayId ? submitting.current.mode : undefined;
        const dayResults = (day: PlanDay) => synthesizeDrafts(day, overlaySetLogs(serverLogs ?? [], setSyncQueue.snapshot()));
        if (planDay && !input.quickLogDate && !draft.kind && nextStatus === 'pending' && (preparing ?? completionGate.retryMode(dayId)) === 'later') {
          // Earlier clears can already be queued, even if their screen is no longer visible.
          const others = dayResults(planDay).filter(row => row.stableSetId !== draft.stableSetId);
          if (!setProgress(others).done) {
            // Cancel before any write can wake sync. A timed-out Retry can still ask for a new choice.
            if (activeDay.current === reviewKey && (preparing || completionCoordinator.snapshot() !== 'failed')) completionCoordinator.reset();
            await completionGate.forget(dayId);
          }
        }
        if (!input.quickLogDate && input.originalWeightText != null) {
          await setSyncQueue.rememberOriginalWeight(
            draft.stableSetId,
            logDate,
            input.originalWeightText,
            usesLiveWeight(draft.planSet) ? 'latest' : 'first',
          );
        }
        const response = input.quickLogDate ? await upsert.mutateAsync(request) : await setSyncQueue.enqueue({
          stableSetId: draft.stableSetId, dayId: draft.exercise.plan_day_id, exerciseId: draft.exercise.exercise_id, loggedDate: logDate,
          request: { ...request, logged_date: logDate },
        });
        // A refresh can retire the receipt while e1RM is still saving. Subscribe
        // as soon as this write is queued, but never block the edit queue on network.
        if (videoWait) {
          videoLogId = setSyncQueue.waitForSet(draft.stableSetId, videoWait.signal);
          void videoLogId.catch(() => {}); // Logout can reject before the local save settles.
        }
        if (!input.attachmentOnly && hasNewSetResult(draft.status, nextStatus)) planNotice.trained();
        const rowsNow = activeDay.current === reviewKey ? accessoryDraftsRef.current : currentDrafts;
        const nextDrafts = (finished ? rowsNow : currentDrafts).map((candidate) =>
          candidate.stableSetId === draft.stableSetId
            ? ({
                ...candidate,
                ...(draft.kind === 'added' ? { loggedDate: logDate } : {}),
                status: nextStatus,
                weightText: input.weightText,
                repsText: isFailureSet(draft.planSet) ? String(countedReps ?? '') : input.repsText,
                rpeText: actualRIR == null ? input.rpeText : String(actualRIR),
                effortKind: input.effortKind ?? (actualRIR == null ? 'rpe' : 'rir'),
                sourceLog: {
                  id: response.id,
                  student_id: studentId,
                  plan_exercise_id: draft.kind === 'added' ? null : draft.exercise.id,
                  plan_day_id: draft.kind === 'added' ? draft.exercise.plan_day_id : null,
                  exercise_id: draft.exercise.exercise_id,
                  is_warmup: draft.kind === 'warmup',
                  set_index: draft.setIndex,
                  weight_kg: weight === null ? null : String(weight),
                  reps,
                  rpe: rpe === null ? null : String(rpe),
                  actual_rir: actualRIR,
                  completed: completed && !input.failed,
                  failed: input.failed,
                  assumed: false,
                  adhoc: draft.kind === 'added',
                  logged_date: logDate,
                  logged_at: input.quickLogDate ? localNoon(input.quickLogDate).toISOString() : response.logged_at,
                },
              } satisfies WorkoutSetDraft)
            : draft.kind === 'added' && candidate.exercise.id === draft.exercise.id ? { ...candidate, loggedDate: logDate } : candidate,
        );
        if (activeDay.current === reviewKey) accessoryDraftsRef.current = nextDrafts;
        const updatedDraft = nextDrafts.find(
          (candidate) => candidate.stableSetId === draft.stableSetId,
        );
        if (updatedDraft && activeDay.current === reviewKey) {
          setDraftOverrides((current) => ({
            ...current,
            ...Object.fromEntries(nextDrafts.filter(candidate => candidate.stableSetId === updatedDraft.stableSetId || (draft.kind === 'added' && candidate.exercise.id === draft.exercise.id)).map(candidate => [candidate.stableSetId, candidate])),
          }));
        }

        const clearEstimate = async () => {
          // Each digit offline replaces the server ID with a local one, and a sync can move it back.
          const ids = new Set([...(editedLogIds.current.get(draft.stableSetId) ?? []), draft.sourceLog?.id, response.id,
            `local:${draft.stableSetId}`, setSyncQueue.snapshot().confirmed[draft.stableSetId]?.log.id,
            accessoryDraftsRef.current.find(row => row.stableSetId === draft.stableSetId)?.sourceLog?.id]);
          editedLogIds.current.delete(draft.stableSetId);
          for (const id of ids) if (id) await removeRecordedE1RM(draft, id);
        };
        if (input.deferEstimate && draft.sourceLog) {
          editedLogIds.current.set(draft.stableSetId, [...(editedLogIds.current.get(draft.stableSetId) ?? []), draft.sourceLog.id]);
        }
        const clearedReps = isFailureSet(draft.planSet) && reps === 0;
        if (!input.deferEstimate && (weight === null || !completed || input.failed || clearedReps) &&
            (!isFailureSet(draft.planSet) || draft.sourceLog?.completed)) await clearEstimate();
        let hasPendingPrescribedSets = false;
        if (!finished && !input.quickLogDate && planDay && (completed || input.failed)) {
          const rows = dayResults(planDay);
          hasPendingPrescribedSets = rows.some(needsSetResult);
          if (rows.some(row => !row.kind) && !hasPendingPrescribedSets && useSessionStore.getState().user?.id === studentId) {
            if (activeDay.current === reviewKey) {
              setRequestedDayID(dayId);
              setAdvance(undefined);
              setRestCompletionSignal(value => value + 1);
              if (input.tappedAt != null && !countedReps) setRewardAfterPad(dayId);
              else {
                if (needsSetResult(draft)) expand(null);
                if (!reduced && progress.total) setFillingDay(reviewKey);
              }
            }
            void completionCoordinator.begin(dayId, false, videoContext, undefined, true)
              .catch(error => coachAlert(t('student.todayWorkoutScreen.copy001'), completionError(error, false)));
          }
        }
        if (input.tappedAt != null && activeDay.current === reviewKey) {
          if (finished) hasPendingPrescribedSets = nextDrafts.some(needsSetResult);
          if (hasPendingPrescribedSets) {
            restTimer.current?.startForSet(restTarget(draft.exercise, draft.planSet.id), draft.stableSetId, input.tappedAt);
          } else if (finished) setRestCompletionSignal(value => value + 1);
        }
        if (input.attachmentOnly) return { id: response.id, hasPendingPrescribedSets };
        if (activeDay.current === reviewKey) setEditingPlan(null);
        const recordEstimate = async () => {
          if (draft.kind === 'warmup' || input.failed || !completed || weight === null || reps < 1) return;
          const e1rm = await recordTrainingSetE1RM({
            recorder: new E1RMRecorder(estimatesRepository, {
              now: input.quickLogDate ? () => localNoon(input.quickLogDate!) : undefined,
              resolveFamily: resolveE1RMFamily,
            }),
            repository: estimatesRepository,
            resolveExerciseMetadata,
            input: {
              studentId,
              exerciseId: draft.exercise.exercise_id,
              setLogId: response.id,
              weightKg: weight,
              reps,
              rpe,
              completed,
              failed: false,
            },
          });
          const confirmedId = setSyncQueue.snapshot().confirmed[draft.stableSetId]?.log.id;
          if (confirmedId && !input.quickLogDate) await trainingE1RMRepository.resolveSetLogId(studentId, `local:${draft.stableSetId}`, confirmedId);
          if (e1rm.refreshed) {
            if (estimateIds.includes(draft.exercise.exercise_id)) void estimates.refetch();
            // Another day may have loaded while this set was saving; its estimates stay.
            setE1rmState((current) => current.key && current.key !== e1rmKey ? current : ({
              key: e1rmKey,
              values: {
                ...(current.key === e1rmKey ? current.values : {}),
                [draft.exercise.exercise_id]: e1rm.currentKg,
              },
            }));
            // Queued sets already count; this keeps their points once the receipts are pruned.
            void estimatesRepository.historySnapshot(studentId).then(({ points }) => {
              if (useSessionStore.getState().user?.id === studentId) setRangeHistory({ studentId, points });
            }).catch(() => undefined);
          }
          if (e1rm.pr && !input.quickLogDate) {
            await trainingE1RMRepository.acknowledgePR(e1rm.pr.id).catch(() => undefined);
          }
        };
        if (!input.deferEstimate) await recordEstimate();
        // A refresh can change the other prescriptions or their results during storage or e1RM work.
        const settledRows = finished ? accessoryDraftsRef.current : rowsNow;
        if (finished && activeDay.current === reviewKey && !input.quickLogDate && (completed || input.failed)) {
          hasPendingPrescribedSets = settledRows.some(needsSetResult);
          if (needsSetResult(draft) && !hasPendingPrescribedSets) {
            setRestCompletionSignal(value => value + 1);
            pendingCatchUp.current = reviewKey;
          }
        }
        // Several taps can share one render, so look at the other sets as they were when this one was saved.
        // A copied extra keeps the exercise open only while the athlete can still record it.
        const finishedExercise = pendingCircle(draft) && !settledRows.some(row => row.exercise.id === draft.exercise.id &&
          row.stableSetId !== draft.stableSetId && (needsSetResult(row) || (editable && isUnrecordedExtra(row))));
        return { id: response.id, hasPendingPrescribedSets, finishedExercise,
          settleEstimate: input.deferEstimate ? (clearedReps || weight === null ? clearEstimate : recordEstimate) : undefined };
      } catch (error) {
        videoWait?.abort();
        if (!input.attachmentOnly && !input.quickLogDate) coachAlert(t('student.setEntrySheet.copy010'), saveErrorCopy(error), [
          { text: t('student.restTimerExplanationView.copy005') },
        ]);
        throw error;
      }
    };
    savingSets.current++;
    setSaving(true);
    const saved = saveQueue.current.enqueue(operation).finally(() => {
      if (--savingSets.current === 0) setSaving(false);
    });
    return input.attachmentOnly || input.forVideo ? saved.then(async result => result && {
      ...result, id: await (videoLogId ?? setSyncQueue.waitForSet(input.stableSetId)),
    }) : saved;
  };

  const saveRow = async (row: WorkoutSetDraft, request = allDayLogRequest(row), options?: { tappedAt?: number; deferEstimate?: boolean; forVideo?: boolean }) => {
    if (incompleteWarmup(row)) {
      accessoryDraftsRef.current = accessoryDraftsRef.current.map(item => item.stableSetId === row.stableSetId ? row : item);
      setDraftOverrides(current => ({ ...current, [row.stableSetId]: row }));
      await setSyncQueue.saveDraft(row);
      return { id: `local:${row.stableSetId}`, hasPendingPrescribedSets: false };
    }
    const next = cycleDropResult(row, request);
    if (next.weightText !== row.weightText) request = { ...request, weight_kg: null };
    const result = await commit({ stableSetId: row.stableSetId, weightText: next.weightText, repsText: row.repsText,
      rpeText: row.rpeText, effortKind: row.effortKind, failed: Boolean(request.failed), completed: request.completed,
      originalWeightText: next.originalWeightText, ...options, accessory: { request, mode: 'all' } });
    if (!result?.id) throw new Error('Set unavailable');
    return result;
  };
  const addSet = (exercise: PlanExercise, warmup = false) => {
    if (!editable || rowsLocked.current) return null;
    const rows = accessoryDraftsRef.current;
    let next = warmup ? addWarmupDraft(exercise, rows) : exercise.id.startsWith('added:') ? addStudentSet(exercise, rows) : addExtraDraft(exercise, rows);
    if (!next) return null;
    if (!warmup) {
      const previous = rows.filter(row => row.exercise.id === exercise.id && row.kind !== 'warmup').at(-1);
      next = { ...next, weightText: previous?.weightText ?? '', repsText: isFailureSet(next.planSet) ? '' : previous?.repsText ?? '' };
    }
    trainingActions.copied(next);
    accessoryDraftsRef.current = [...rows, next];
    setDraftOverrides(current => ({ ...current, [next.stableSetId]: next! }));
    const saved = setSyncQueue.saveDraft(next).then(() => true, () => false);
    const offer: AddedSetSwipeOffer = { rowId: next.stableSetId, dayKey: reviewKey, studentId, saved,
      dismiss: () => setSwipeOffer(current => current === offer ? null : current) };
    setSwipeOffer(current => current ?? offer);
    return next;
  };
  const saveEditedRow = (row: WorkoutSetDraft, deferEstimate = false) => {
    const completed = Boolean((row.kind && !isFailureSet(row.planSet)) || row.status === 'complete');
    const edited = { ...row, weightText: pendingEditWeight(row) };
    const saved = saveRow(edited, { ...allDayLogRequest(edited), completed, failed: row.status === 'failed' }, { deferEstimate }).catch(() => undefined);
    if (deferEstimate) return () => {
      void saveQueue.current.enqueue(async () => {
        const result = await saved;
        if (result && 'settleEstimate' in result) await result.settleEstimate?.();
      }).catch(() => undefined);
    };
  };
  const startSingleResult = (row: WorkoutSetDraft) => {
    if (row.status === 'failed') setAdvance(current => current?.id === row.exercise.id ? undefined : current);
    if (!pendingCircle(row)) return;
    const id = row.exercise.id;
    const tap = ++lastTap.current;
    setAdvance(current => ({ key: reviewKey, id, stage: 'saving',
      taps: current?.key === reviewKey && current.id === id && current.stage === 'saving' ? [...current.taps, tap] : [tap] }));
    // A save that outlives a cancelled advance is not listed in the next one, so it cannot end it.
    return (finished: boolean) => setAdvance(current => {
      if (current?.stage !== 'saving' || !current.taps.includes(tap)) return current;
      if (finished) return { ...current, stage: 'waiting' };
      return current.taps.length > 1 ? { ...current, taps: current.taps.filter(item => item !== tap) } : undefined;
    });
  };
  const onResult = (row: WorkoutSetDraft, reject?: () => void, pressedAt?: number) => {
    if (expansion.provisional) expand(expansion.id ?? null);
    const recordSingle = trainingActions.prepareResult('single');
    const request = { ...allDayLogRequest(row), completed: row.status === 'pending', failed: row.status === 'complete' };
    const settle = startSingleResult(row);
    const tappedAt = request.completed && isFailureSet(row.planSet) && pendingCircle(row) ? pressedAt : undefined;
    void saveRow(row, request, { tappedAt }).then(result => {
      const { hasPendingPrescribedSets } = result;
      // The last set of the day opens the reward instead.
      settle?.((hasPendingPrescribedSets || !!planDay?.completed_at) && 'finishedExercise' in result && result.finishedExercise === true);
      recordSingle([row]);
      if (useSessionStore.getState().user?.id !== studentId) return;
      if (request.completed) {
        setLastCompletedSetId(row.planSet.id);
        Vibration.vibrate(15);
        if (tappedAt == null && hasPendingPrescribedSets && pendingCircle(row) && row.planSet.set_type !== 'warmup') {
          restTimer.current?.startForSet(restTarget(row.exercise, row.planSet.id), row.stableSetId);
        }
      } else {
        setLastCompletedSetId((id) => (id === row.planSet.id ? null : id));
        if (request.failed) Vibration.vibrate([0, 20, 25, 20]);
        else {
          restTimer.current?.clearSet(row.stableSetId);
          // A previous exercise check must not mask a newly cleared set.
          setCheckedExercises(current => {
            if (!current[reviewKey]?.[row.exercise.id]) return current;
            const checks = { ...current[reviewKey] };
            delete checks[row.exercise.id];
            return { ...current, [reviewKey]: checks };
          });
        }
      }
    }).catch(() => {
      settle?.(false);
      reject?.();
    });
  };
  const editor = useAllDayEditor(saveEditedRow, id => exerciseTitle(resolveExerciseMetadata(id)), onAccessoryPadLayout,
    `${reviewKey}:${trainingVisible}:${editable}:${today}:${workoutProfile?.unit_preference}`, unit, rememberEffort,
    liveDrafts, editable ? addSet : undefined, trainingActions, ranges, canEditRow, onResult);
  // Only the celebration waits for the keypad and its final queued edit.
  if (rewardAfterPad && (rewardAfterPad !== selectedDayID || !trainingVisible ||
      (foreground && !editor.editing && !saving && completionFlow?.dayId === rewardAfterPad))) {
    setRewardAfterPad(undefined);
    if (rewardAfterPad === selectedDayID) {
      if (!trainingVisible || liveDrafts.some(needsSetResult)) setCompletionFlow(null);
      else {
        expand(null);
        if (!reduced && progress.total) setFillingDay(reviewKey);
      }
    }
  }
  // A snapshot can open a row immediately. Reconsider it only on the first fresh load.
  const freshRows = planQuery.isFetchedAfterMount && planQuery.isSuccess && logsQuery.isFetchedAfterMount && logsQuery.isSuccess;
  if (trainingVisible && state.kind === 'loaded' && expansion.key === reviewKey) {
    if (expansion.provisional && (editor.editing || saving)) expand(expansion.id ?? null);
    else if (!waitingForRanges && (expansion.id === undefined || (expansion.provisional && freshRows))) {
      const current = planDay?.completed_at
        ? !editable && hasOpenSets && sheet.exercises.find(block => block.rows.some(needsSetResult))
        : (editable || skipped) && sheet.exercises.find(block => block.node === 'current');
      setExpansion({ key: reviewKey, id: current ? current.exercise.id : null, provisional: !freshRows });
    }
  }
  // Resolve the destination on the latest sheet, after the last write and any intervening refresh.
  if (advance) {
    if (advance.key !== reviewKey || !trainingVisible || (!foreground && !editor.editing?.automatic) || !(canTrain || planDay?.completed_at) || trainingModalVisible ||
        (editor.editing && !editor.editing.automatic) || noteRow || pickerVisible || confirming || dayLocked || syncCompletionState === 'syncing') {
      setAdvance(undefined);
    } else if (foreground && !editor.editing && advance.stage === 'ready') {
      setAdvance(undefined);
      if (sheet.exercises.some(block => block.exercise.id === advance.id && block.node === 'complete')) {
        expand(nextUnfinishedExercise(sheet.exercises, advance.id, !!planDay?.completed_at), true);
      }
    }
  }
  // Opening another exercise takes over from a whole-exercise check that is still saving.
  const supersedeCheck = () => { exerciseCheckVersions.current[reviewKey] = (exerciseCheckVersions.current[reviewKey] ?? 0) + 1; };
  const toggleExercise = async (id: string) => {
    setAdvance(undefined);
    const version = (exerciseCheckVersions.current[reviewKey] ?? 0) + 1;
    exerciseCheckVersions.current[reviewKey] = version;
    const checkKey = `${reviewKey}:${id}`;
    exerciseCheckOperations.current[checkKey] = version;
    const block = sheet.exercises.find(item => item.exercise.id === id);
    if (!block) return;
    const prescribed = block.rows.some(row => !row.kind);
    const clearCheck = () => setCheckedExercises(current => {
      const checks = { ...current[reviewKey] };
      delete checks[id];
      return { ...current, [reviewKey]: checks };
    });
    const check = (value: boolean) => setCheckedExercises(current => ({
      ...current, [reviewKey]: { ...current[reviewKey], [id]: value },
    }));
    if (block.node === 'complete') {
      if (planDay?.completed_at || (prescribed && !checkedExercises[reviewKey]?.[id] && !block.rows.some(isUnrecordedExtra))) {
        expand(block.collapsed ? id : null);
      } else {
        // Unchecking lets the next check record an added set. It also undoes an exercise without prescriptions.
        check(false);
        expand(id);
      }
      return;
    }
    const eligible = (row: WorkoutSetDraft) => canEditRow(row) && (needsSetResult(row) || (!planDay?.completed_at && row.kind));
    const ids = block.rows.filter(eligible).map(row => row.stableSetId);
    if (planDay?.completed_at ? !ids.length : !editable) return;
    check(true);
    const recordExercise = trainingActions.prepareResult('exercise');
    const affected: WorkoutSetDraft[] = [];
    try {
      for (const setId of ids) {
        const write = await saveQueue.current.enqueue(async () => {
          const row = accessoryDraftsRef.current.find(item => item.stableSetId === setId);
          if (planDay?.completed_at && (!row || row.exercise.id !== id ||
            (!needsSetResult(row) && (row.planSet.filled_by || row.sourceLog?.filled_by)))) throw new Error('Set unavailable');
          // A row can still read as done just after its own write failed, so write it again with the latest numbers.
          return row && canEditRow(row) && row.status !== 'failed' ? completionWrites([row], id)[0] : undefined;
        });
        if (!write) continue;
        await saveRow(write.row, write.request);
        if (write.row.status === 'pending') affected.push(write.row);
        if (leftFinishedDay()) {
          clearCheck();
          return;
        }
      }
      if (exerciseCheckOperations.current[checkKey] === version) {
        if (prescribed) clearCheck();
        Vibration.vibrate(15);
      }
      if (exerciseCheckVersions.current[reviewKey] !== version) return;
      if (planDay && !planDay.completed_at && completionGate.intent(planDay.id)) expand(null);
      // Keep an advance the athlete has since started on another exercise.
      else setAdvance(current => current?.key === reviewKey && current.id !== id ? current : { key: reviewKey, id, stage: 'ready', taps: [] });
    }
    catch {
      if (exerciseCheckOperations.current[checkKey] === version) clearCheck();
    } finally { recordExercise(affected); }
  };
  const requestRemoval = (rows: readonly WorkoutSetDraft[], wholeExercise: boolean) => {
    if (!editable || rowsLocked.current || rows.some(row => !row.kind)) return;
    setSwipeOffer(null);
    const remove = async () => {
      try {
        await saveQueue.current.enqueue(async () => {
          for (const original of rows) {
            if (useSessionStore.getState().user?.id !== studentId) throw new Error('Session changed');
            const latest = queryClient.getQueryData<PlanDetail>(planKeys.detail(plan?.id ?? ''));
            if (!latest || !canWriteTrainingDay(writePlan(latest), original.exercise.plan_day_id)) throw new Error('Selected day is no longer writable');
            const draft = accessoryDraftsRef.current.find(row => row.stableSetId === original.stableSetId) ?? original;
            const attachment = useVideoUploadStore.getState().records[`${studentId}:${draft.stableSetId}`];
            if (attachment && attachment.status !== 'none') { coachFeedback.toast(t('student.added.hasVideo')); return; }
            if (draft.sourceLog) {
              const result = await setSyncQueue.remove({ stableSetId: draft.stableSetId, dayId: draft.exercise.plan_day_id, log: draft.sourceLog },
                !wholeExercise && draft.kind === 'added' ? 'afterConfirmation' : 'queued');
              if (useSessionStore.getState().user?.id !== studentId) return;
              if (result === 'syncing') { coachFeedback.toast(t('training.swipeHint.waitForSync')); return; }
              if (!wholeExercise && draft.kind === 'added') {
                await removeRecordedE1RM(draft, draft.sourceLog.id);
                await removeRecordedE1RM(draft, `local:${draft.stableSetId}`);
              }
            }
            await setSyncQueue.discardDraft(draft.stableSetId);
            accessoryDraftsRef.current = accessoryDraftsRef.current.filter(row => row.stableSetId !== draft.stableSetId);
            if (draft.kind === 'added' && !accessoryDraftsRef.current.some(row => row.exercise.id === draft.exercise.id)) pinnedDates.current.delete(draft.exercise.id);
            setDraftOverrides(current => { const next = { ...current }; delete next[draft.stableSetId]; return next; });
          }
        });
      } catch (error) { coachAlert(t('student.setEntrySheet.copy010'), saveErrorCopy(error)); }
      finally { void queryClient.invalidateQueries({ queryKey: setKeys.all }); }
    };
    if (!wholeExercise && rows.every(row => !row.sourceLog)) { void remove(); return; }
    coachAlert(t(wholeExercise ? 'student.added.confirmExercise' : 'student.added.confirmSet'), undefined, [
      { text: t('student.added.cancel'), style: 'cancel' },
      { text: t('student.added.remove'), style: 'destructive', onPress: () => void remove() },
    ]);
  };

  const emptyState = studentEmptyState(plan);
  // Keep an explicitly selected completed day and its undo visible after finishing.
  const showEmpty = !browsing && (state.kind === 'noPlan' || (state.kind === 'loaded' && emptyState !== null && !completedToday(orderedDays, clockNow) && requestedDayID === null));
  const completedDrafts = liveDrafts.filter(draft => draft.kind !== 'warmup' && (!needsSetResult(draft) && draft.status !== 'pending'));
  const stickyCompletion = !skipped && (editable || waitingForVideos || (!showEmpty && dayState?.kind === 'completed')) && state.kind === 'loaded';
  const contentBottomPadding = stickyCompletion
    // The floating rest ring would cover the end of the full-width add button.
    ? completionDockHeight + spacing.md + (canTrain && restExercise ? RING : 0)
    : styles.content.paddingBottom;
  // On-screen work and uploads actually in flight always hold the page; both end on their own.
  const interactionLocked = (ignoreOutlook = false) => Boolean(skipDialog || (outlookOpen && !ignoreOutlook) || weightEditing.current || videoInteractions.current.size > 0 || savingSets.current > 0 || confirming || dayLocked || editor.editing || pickerVisible || noteRow || uploadsIn(['preparing', 'uploading']));
  // Queued sync and waiting uploads can outlive the session, so they only hold a cycle that is not settled yet.
  const transitionLocked = (ignoreOutlook = false) => interactionLocked(ignoreOutlook) || pendingSync || uploadsIn(['pending', 'waiting']);
  useEffect(() => { enterPlan.current = () => {
    const fresh = queryClient.getQueryData<PlanHandoff>(planKeys.handoff(studentId));
    if (!fresh || (settledCycle(fresh, activeSummary?.id) ? interactionLocked() : transitionLocked())) return;
    if (settledCycle(fresh, activeSummary?.id) && transitionLocked()) {
      const kind = syncSnapshot.pending.length ? 'outbox' : completionGate.pendingDays().length ? 'gate' : uploadsIn(['waiting']) ? 'upload_waiting' : 'upload_pending';
      void track(AnalyticsEvent.ClientError, { domain: 'persistence', code: `handoff.settled_skip.${kind}`, screen: AnalyticsScreen.TodayWorkout });
    }
    setRetained({ owner: studentId, summary: currentPlanSummary(fresh) }); setBrowsing(null); setEditingPlan(null); setRequestedDayID(null);
  }; });
  useEffect(() => {
    reenterAfterGymDay.current = () => {
      if (calendar || transitionLocked()) return;
      setBrowsing(null); setEditingPlan(null); setRequestedDayID(null);
    };
  });
  const browsePlan = (summary: PlanSummary, edge: 'first' | 'last', dayId: string | null = null) => {
    if (transitionLocked(Boolean(outlookOpen && dayId))) return;
    selectionRevision.current++;
    void dates.flush();
    editor.close(); setEditingPlan(null); setRequestedDayID(dayId); setBrowsing({ summary, edge });
  };
  const calendarEnabled = currentDetail && !dayLocked && !submittingDates && !!plan?.date_window;
  const goToPage = ({ monday, dayID }: CalendarPage, clientID?: string) => {
    if (dayLocked) return;
    selectionRevision.current++;
    if (dayID) selectDay(dayID);
    setCalendarPage({ monday, clientID });
  };
  const restorePage = useEffectEvent((rollback: WeekDateRollback) => {
    // A manual page turn or day selection replaces the page owned by the confirmation.
    if (calendarPage?.clientID !== rollback.clientID || !trainingVisible || plan?.id !== rollback.planId) return;
    const { origin, conflict } = rollback;
    if (origin.dayID && phase !== 'during' && !interactionLocked()) selectDay(origin.dayID);
    setCalendarPage({ monday: origin.monday, follow: conflict ? origin : undefined });
  });
  useEffect(() => dates.state.subscribe(({ rollback }, previous) => {
    if (rollback && rollback !== previous.rollback) restorePage(rollback);
  }), [dates]);
  // The caller's own row decides. The slot may hold another set by the time a copy finishes.
  const ensureSetLog = async (row: WorkoutSetDraft, logId = savedLogId(row)) => {
    if (setSyncQueue.pending().some(entry => entry.stableSetId === row.stableSetId)) return setSyncQueue.waitForSet(row.stableSetId);
    if (logId) return logId;
    if (row.sourceLog) {
      // Its save was acknowledged while the clip was copied. Saving again would turn a failed set into a completed one.
      const receipt = setSyncQueue.snapshot().confirmed[row.stableSetId];
      const synced = receipt && !receipt.remove ? receipt.log.id
        : savedLogId(accessoryDraftsRef.current.find(item => item.stableSetId === row.stableSetId));
      if (synced) return synced;
    }
    const { id } = await saveRow(row, undefined, { forVideo: true });
    if (useSessionStore.getState().user?.id !== studentId) throw new Error('Set sync stopped');
    return id;
  };
  const latestReplayPlan = () => replay && refreshedPlan?.id === replay.plan.id
    ? queryClient.getQueryData<PlanDetail>(planKeys.detail(replay.plan.id)) ?? refreshedPlan : undefined;
  const liveReplayRow = replay ? liveDrafts.find(row => row.stableSetId === replay.row.stableSetId && row.sourceLog) : undefined;
  const replaySetCurrent = !!replay && replaySetMatches(latestReplayPlan(), replay.row) &&
    (!replay.logId || (!!liveReplayRow && (savedLogId(liveReplayRow) ?? replay.logId) === replay.logId));
  if (replay && replaySetCurrent && !replay.logId && savedLogId(liveReplayRow)) setSelection({ ...replay, logId: savedLogId(liveReplayRow) });
  // The frozen plan can match a new log to the old set. Its numbers belong to another video.
  const replayRow = replay && ((replaySetCurrent && liveReplayRow) || replay.row);
  const canWriteReplay = () => {
    const latest = latestReplayPlan();
    return !!replay && !!latest && replaySetCurrent && replaySetMatches(latest, replay.row) &&
      canWriteTrainingDay(writePlan(latest), replay.dayId, clockNow, setAccess(replayRow ?? replay.row));
  };
  const startupBlocked = useContext(StartupOverlayContext);
  const skipCoach = welcomeCoachName(bond?.coach_display_name ?? null);
  const shortDay = 'D' + weekStrip.cells.find(cell => cell.isSelected)?.ordinal;
  // A manual visit to an already skipped day must keep Restore reachable.
  const decision = skipped ? 'approved' : plan?.day_skip_enabled ? planDay?.skip?.status : undefined;
  const [lastSelection, setLastSelection] = useState({ id: selectedDayID, decision });
  const [skipNotice, setSkipNotice] = useState<{ message: string }>();
  if (lastSelection.id !== selectedDayID || lastSelection.decision !== decision) {
    setLastSelection({ id: selectedDayID, decision });
    if (trainingVisible && lastSelection.id === selectedDayID) {
      if (decision === 'approved') {
        setSkipNotice({ message: t('daySkip.skipped', [shortDay]) });
        setOpenWarmup(undefined);
        setConfirmDay(undefined);
        setPickerVisible(false);
        if (cursor || nextPlan) {
          if (browsing) setBrowsing({ ...browsing, edge: 'default' });
          setRequestedDayID(null);
        }
      } else if (decision === 'declined' && lastSelection.decision === 'pending') {
        setSkipNotice({ message: t('daySkip.refused', [skipCoach]) });
      }
    }
  }
  useEffect(() => {
    if (skipNotice) coachFeedback.toast(skipNotice.message);
  }, [skipNotice]);
  const manageSkip = !!plan && plan.trainee_id === studentId && !replay && !editingPlan && coachBound && bond.coach_id === plan.coach_id &&
    (selfRoute === undefined || selfRoute === 'coached') && plan.status === 'published';
  const canAsk = manageSkip && plan?.day_skip_enabled && editable && planDay && !planDay.completed_at && !recordedDays.has(planDay.id) &&
    !pendingSkip && (cursor?.id === planDay.id || recommendedDate(plan, planDay) <= today);
  if (skipDialog && skipDialog.plan.trainee_id !== studentId) setSkipDialog(undefined);
  const sameTarget = skipDialog && skipDialog.plan.id === plan?.id && skipDialog.day.id === selectedDayID;
  const skipActions = plan && planDay && (skipped || (manageSkip && pendingSkip) || canAsk) ?
    <DaySkip plan={plan} day={planDay} coach={skipCoach} date={recommendedDate(plan, planDay)}
      canManage={manageSkip} open={false} setOpen={open => {
        if (open) { editor.close(); setSkipDialog({ plan, day: planDay }); }
      }} /> : null;
  const idleForPrompt = !replay && !startupBlocked && !(bond && restBusy) && !saving && !filling && !completion.isPending &&
    !undoCompletion.isPending && syncCompletionState !== 'syncing' && trainingVisible && foreground &&
    !trainingModalVisible && !outlookOpen && !confirming && !completionPhase && !editor.editing && !noteRow &&
    !pickerVisible && phase !== 'during' && !pendingDates.length;
  const safeForIntro = idleForPrompt && state.kind === 'loaded' && !showEmpty;
  const { suppressPlan } = useLaunchFlags();
  const planNotice = usePlanNotice({
    today, studentId, binding: bond, handoff: plansQuery, restoredHistory,
    detailUnavailable: planQuery.isPaused || (planQuery.isError && !planQuery.isFetching),
    history: historyQuery.isSuccess && historyQuery.fetchStatus === 'idle' ? historyQuery.data.logs : undefined,
    selected: syncReadyOwner === studentId && binding.isSuccess && !binding.isFetching && planQuery.isFetchedAfterMount &&
      planQuery.isSuccess && planQuery.fetchStatus === 'idle' ? planQuery.data : undefined,
    eligible: safeForIntro && !suppressPlan,
  });
  const calendarToday = localDateText(clockNow);
  const [childModals, setChildModals] = useState(0);
  const registerModal = useCallback(() => {
    setChildModals(count => count + 1);
    return () => setChildModals(count => count - 1);
  }, []);
  const noticeVisible = useNoticeToastVisible();
  const { updates, phone } = useUpdateNotes({
    idle: safeForIntro && childModals === 0,
    emptyIdle: idleForPrompt && showEmpty && childModals === 0 && !plansQuery.isFetching,
    bound: coachBound,
    daySkipEnabled: currentDetail && plan?.day_skip_enabled,
    // A successful empty handoff has no plan detail for usePlanNotice to await.
    deferred: noticeVisible || (!!selectedPlan && planNotice.deferIntro) || !binding.isSuccess || binding.isFetching,
    planVisible: !!planNotice.notice,
  });
  const backToCurrent = () => {
    if (dayLocked) return;
    editor.close();
    selectionRevision.current++;
    if (currentSummary) setRetained({ owner: studentId, summary: currentSummary });
    setBrowsing(null); setEditingPlan(null); setRequestedDayID(null);
  };
  const workout = (
    <Screen style={styles.screen} onTouchStart={swipeOffer?.dismiss}>
      <View style={[styles.nav, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
        <View style={{ flex: 1, gap: spacing.xs }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}><Text style={{ ...font.display(30), color: colors.textPrimary }}>{showEmpty ? emptyState?.kind === 'next' ? `W${emptyState.week}` : t('student.studentRootView.copy002') : `W${planDay?.week_number ?? '—'}`}</Text>{hasOutlook ? <Pressable testID="cycle-outlook-entry" accessibilityRole="button" accessibilityLabel={t('cycleOutlook.title')} onPress={() => { editor.close(); setOutlookOwner(outlookKey); }} hitSlop={8} style={{ flexShrink: 1, borderRadius: radius.pill, backgroundColor: colors.goldSoft, paddingHorizontal: spacing.sm, paddingVertical: spacing.point2 }}><Text numberOfLines={1} adjustsFontSizeToFit style={{ ...font.body(12, 'semibold'), color: colors.goldText }}>{t('cycleOutlook.title')} ›</Text></Pressable> : null}{upcoming ? <Text style={styles.weekBadge}>{t('training.handoff.newCycle')}</Text> : null}</View>
        {plan ? <Text style={{ ...font.body(13), color: colors.textSecondary }}>{t('training.handoff.subtitle', [plan.name, plan.plan_weeks])}</Text> : null}</View>

        {otherPlan ? <Pressable accessibilityRole="button" accessibilityLabel={t('training.handoff.back')} onPress={backToCurrent}
          style={{ borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderDefault, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, flexShrink: 1 }}>
          <Text style={{ ...font.body(13, 'semibold'), color: colors.textPrimary }}>{t('training.handoff.back')}</Text>
        </Pressable> : null}
      </View>
      <View style={{ flex: 1 }} onTouchEnd={() => { if (!calendar) editor.pad.current?.dismiss(); }}><ScrollView key={`${studentId}:${plan?.id}:${selectedDayID}`} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refreshToday()} tintColor={colors.gold500} />} ref={workoutScroll} innerViewRef={workoutContent}
        onScrollBeginDrag={() => { setSwipeOffer(null); userScrolling.current = true; }}
        onScrollEndDrag={onScrollEnd}
        onMomentumScrollBegin={() => { userScrolling.current = true; }}
        onMomentumScrollEnd={onScrollEnd}
        onContentSizeChange={revealAccessoryRow}
        onLayout={revealAccessoryRow}
        contentContainerStyle={[styles.content, { paddingBottom: editor.editing ? spacing.lg : contentBottomPadding }]}>
        <MeetReminder studentId={studentId} today={localDateText(clockNow)} />
        <MeetWeightStrip onEditingChange={onWeightEditing} studentId={studentId} profile={profileQuery.data} today={localDateText(clockNow)} />
        {state.kind !== 'loading' && (!showEmpty || canRevisit || previousPlan) && plan ? (
          <View style={{ marginHorizontal: -spacing.base }} onLayout={event => setRestTop(event.nativeEvent.layout.y + event.nativeEvent.layout.height + 12)}><TrainingWeekStrip remainingByDay={remainingByDay} plan={plan} strip={weekStrip} onSelect={selectDay}
            onHold={held => dates.hold(held)}
            onPage={page => { void dates.flush(); goToPage(page); }}
            onOpenCalendar={calendarEnabled && viewedWeek && sourcePlan ? id => {
              if (dates.openCalendar(sourcePlan, { ...weekStrip, today: calendarToday }, id)) Vibration.vibrate(10);
            } : undefined}
            onPreviousPlan={previousPlan ? () => browsePlan(previousPlan, 'last') : undefined}
            onNextPlan={nextPlan ? () => browsePlan(nextPlan, 'first') : undefined} /></View>
        ) : null}
        {state.kind === 'loading' ? (
          <ActivityIndicator
            color={colors.gold500}
            size="large"
            style={styles.center}
          />
        ) : null}
        {state.kind === 'error' ? (
          <Card style={styles.empty}>
            <Text style={styles.emptyTitle}>
              {t('student.todayWorkoutScreen.copy001')}
            </Text>
            <Text style={styles.emptySub}>
              {state.error instanceof Error
                ? state.error.message
                : t('student.dashboardTodayScreen.copy008')}
            </Text>
            <Pressable onPress={() => void refreshToday()}>
              <Text style={styles.retry}>
                {t('student.bindGateView.copy003')}
              </Text>
            </Pressable>
          </Card>
        ) : null}
        {showEmpty && emptyState ? <StudentEmptyState state={emptyState} coachName={coachName} hasCoach={binding.data?.bind_request?.status === 'accepted'} /> : null}
        {state.kind === 'loaded' && !showEmpty ? (
          <>
            <AllDayBody skipActions={skipActions} skipped={skipped} declined={planDay?.skip?.status === 'declined'} speedSetFor={speedSetFor} warmupEntry={warmup && <WarmupEntry key={warmupKey} {...warmup}
              open={openWarmup === warmupKey} onClose={() => setOpenWarmup(undefined)}
              onOpen={() => { editor.close(); setOpenWarmup(warmupKey); }} />}
            onReplay={row => {
              if (plan && planDay) setSelection({ row, plan, dayId: planDay.id, logId: savedLogId(row) });
            }} keepNoteOpen={advance?.id} swipeOffer={swipeOffer} onVideoActivity={onVideoActivity} key={startKey} sheet={sheet} editable={editable} completed={!!planDay?.completed_at} hasOpenSets={hasOpenSets && canTrain} canEditRow={canEditRow} studentId={studentId} unit={workoutProfile?.unit_preference === 'lb' ? 'lb' : 'kg'}
              title={planDay && (skipped || pendingSkip) ? shortDay
                : planDay && (upcoming || planDay.id !== cursor?.id) && recommendedDate(plan!, planDay) !== today ? (planDay.coach_date ? weekDateLabel(recommendedDate(plan!, planDay)) : dayCode(planDay, orderedDays)) : t('training.allDay.today')}
              exerciseName={id => exerciseTitle(resolveExerciseMetadata(id))}
              allowsRIR={id => isAccessoryExercise(resolveExerciseMetadata(id)?.exerciseType)}
              editor={editor}
              onEffortChoice={rememberEffort}
              onSave={saveEditedRow}
              onResult={onResult}
              onExpand={id => { supersedeCheck(); setAdvance(undefined); setSwipeOffer(null); expand(sheet.exercises.find(block => block.exercise.id === id)?.collapsed ? id : null); }}
              onToggle={id => { setSwipeOffer(null); void toggleExercise(id); }}
              titleRef={(id, view) => {
                if (view) exerciseTitles.current.set(id, view);
                else exerciseTitles.current.delete(id);
              }}
              noteEntry={(row,entry) => {
                if (entry) noteEntries.current.set(row.exercise.id,{row,entry});
                else noteEntries.current.delete(row.exercise.id);
              }}
              measureNoteEntries={measureNoteEntries}
              onNote={binding.data?.bind_request?.status === 'accepted' ? row => setNoteRow(row) : undefined}
              onAddSet={exercise => { editor.close(); const next = addSet(exercise); if (next) editor.edit(next); }}
              onAddWarmup={exercise => { editor.close(); const next = addSet(exercise, true); if (next) editor.edit(next); }}
              onRemoveSet={row => requestRemoval([row], false)}
              onRemoveExercise={exercise => requestRemoval(liveDrafts.filter(row => row.exercise.id === exercise.id), true)}
              onAddExercise={() => setPickerVisible(true)}
              ensureSetLog={ensureSetLog} />
          </>
        ) : null}
      </ScrollView>
      <RestTimer key={studentId} onBusyChange={setRestBusy} ref={restTimer} studentId={studentId} {...restTarget(restExercise, lastCompletedSetId)}
        startupBlocked={outlookOpen || trainingModalVisible || !!updates || !!phone || !!planNotice.notice}
        visible={trainingVisible && canTrain && state.kind === 'loaded' && !showEmpty && Boolean(restExercise) && !editor.editing && !completionPhase && !pickerVisible && !noteRow}
        top={restTop} bottom={completionDockHeight - spacing.md} completionSignal={restCompletionSignal} />
      </View>
      {calendar && plan && <TrainingDateCalendar strip={calendar.strip} source={calendar.source} session={dates}
        onCancel={() => dates.closeCalendar()} onConfirm={changes => {
          dates.closeCalendar();
          // Follow the live detail again for the authoritative PUT or conflict refresh.
          if (editingPlan) {
            if (!planQuery.data) queryClient.setQueryData(planKeys.detail(plan.id), editingPlan);
            setEditingPlan(null);
          }
          void dates.change({ ...plan, days: orderedDays }, changes, calendar.origin);
          const landed = changes.find(day => day.day_id === calendar.source.day.id)?.to_date ?? calendar.source.date;
          const dayID = phase === 'during' || interactionLocked() ? null : calendar.source.day.id;
          goToPage({ monday: mondayOf(landed), dayID }, dates.state.getState().undoable?.clientID);
        }} />}
      <WeekDatePill session={dates} onUndo={goToPage} bottom={completionDockHeight + 12} />
      {confirming && <FinishConfirmation progress={progress} cancel={() => setConfirmDay(undefined)}
        later={() => requestFinish('later')} confirm={skip => requestFinish('all', skip)} />}
      {!replay && !updates && planNotice.notice && <PlanNoticeDialog notice={planNotice.notice} coach={coachName.trim() || t('student.dashboardView.copy003')}
        dismiss={() => planNotice.dismiss()} accept={receipt => {
          void planNotice.accept().then(saved => {
            dates.state.setState({ receipt: saved ? receipt : t('weekDates.localError') });
          });
        }} />}
      {stickyCompletion && !editor.editing ? <View testID="workout-completion-dock"
        onLayout={event => setCompletionDockHeight(event.nativeEvent.layout.height)}
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0,
          paddingVertical: spacing.md, paddingHorizontal: spacing.base, borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.borderDefault, backgroundColor: colors.bgBase }}>
        {retryQueuedSets && selectedDayID ? <SetSyncCompletionControl state="failed" onComplete={retryDaySets} />
          : dayState?.kind === 'completed' && !waitingForVideos && !filling ? <View testID="training.completedDay">
          <DayCompletionBanner progress={hasOpenSets ? progress : undefined} past={!editable}
            count={completedDrafts.length} dayId={selectedDayID ?? undefined}
            visible={trainingVisible && foreground && !completionPhase && !trainingModalVisible && !outlookOpen && !updates && !phone && !planNotice.notice}
            onPress={() => selectedDayID && setCompletionFlow({ dayId: selectedDayID, phase: 'review' })} undoing={undoCompletion.isPending}
            undo={dayState.canUndo && !gateIntent ? () => void completeDay('undo') : undefined} />
        </View> : <VideoCompletionControl studentId={studentId} videos={completionVideos} waiting={waitingForVideos && !filling}
          showSummary={syncCompletionState === 'idle'}>
          <SetSyncCompletionControl key={reviewKey} state={syncCompletionState} disabled={completion.isPending}
            keepProgress={!!selectedDayID && completionGate.retryMode(selectedDayID) === 'later'}
            progress={progress} finishing={filling} onComplete={() => requestFinish()} />
        </VideoCompletionControl>}
      </View> : null}
      {noteRow && binding.data?.bind_request?.status === 'accepted' ? <ExerciseNoteSheet phase={phase} studentId={studentId} coachId={binding.data.bind_request.coach_id}
        reference={{ v: 1, exercise_name: exerciseTitle(resolveExerciseMetadata(noteRow.exercise.exercise_id)), day_date: noteRow.sourceLog?.logged_date ?? today, plan_day_id: noteRow.exercise.plan_day_id, plan_exercise_id: noteRow.kind === 'added' ? null : noteRow.exercise.id, exercise_id: noteRow.exercise.exercise_id }} onClose={() => setNoteRow(null)} /> : null}
      {pickerVisible && editable && planDay ? <AddExercises key={reviewKey} exercises={catalog}
        loading={catalogPending} onRetry={catalogQuery.isError && !catalog.length ? () => void catalogQuery.refetch() : undefined}
        history={pickerHistory} days={plan?.days}
        planned={planDay.exercises.map(exercise => exercise.exercise_id)}
        added={[...liveDrafts.filter(draft => draft.kind === 'added').map(draft => draft.exercise.exercise_id),
          ...availableLogs.filter(log => log.adhoc && log.logged_date === today).map(log => log.exercise_id)]}
        onClose={() => setPickerVisible(false)} onConfirm={async ids => {
          if (rowsLocked.current) return;
          const batch = addStudentExercises(planDay, ids, liveDrafts);
          if (!batch || availableLogs.some(log => log.adhoc && ids.includes(log.exercise_id) && log.logged_date === today)) {
            coachAlert(t('student.added.alreadyAdded'));
            return;
          }
          await setSyncQueue.saveDraftBatch(batch,
            liveDrafts.filter(row => row.kind === 'added').map(row => row.exercise.exercise_id));
          setPickerVisible(false);
          setAdvance(undefined);
          expand(batch[0].exercise.id, 'top');
        }} /> : null}
      {!replay && completionPhase && !filling && reviewLoaded && planDay && plan ? (
        <WorkoutCompletionFlowView
          key={reviewKey}
          dayId={planDay.id}
          initialPhase={completionPhase}
          sending={completion.isPending || Boolean(gateIntent?.released)}
          presentation={workoutCompletionPresentation({
            planDay,
            drafts: liveDrafts.filter(row => row.kind !== 'warmup'),
            weekCode: dayCode(planDay, orderedDays),
            date: recommendedDate(plan, planDay),
            coachName: binding.data?.bind_request?.coach_display_name ?? null,
            exerciseNames: new Map(planDay.exercises.map(exercise => [exercise.exercise_id, exerciseTitle(resolveExerciseMetadata(exercise.exercise_id))])),
            references: (historyQuery.data?.logs ?? []).filter(log => log.logged_date < localDateText(clockNow)).reduce((best, log) => {
              if (!log.completed || log.failed || log.assumed || log.is_warmup || !log.reps ||
                planDay.exercises.some(exercise => exercise.id === log.plan_exercise_id)) return best;
              const weightKg = Number(log.weight_kg);
              const previous = best.get(log.exercise_id);
              if (!previous || weightKg > previous.weightKg || (weightKg === previous.weightKg && log.reps > previous.reps)) {
                best.set(log.exercise_id, { weightKg, reps: log.reps });
              }
              return best;
            }, new Map<string, CompletionReference>()),
            previousVolumeChangePercent: null,
          })}
          initialReflection={review?.reflection}
          onReflectionChange={async (reflection) => {
            const next = { completedAt: review?.completedAt ?? '', reflection };
            await writeReview(studentId, selectedDayID!, next);
            setReviewState({ key: reviewKey, status: 'loaded', value: next });
          }}
          onFinish={async (reflection) => {
            const next = { completedAt: new Date().toISOString(), reflection };
            await writeReview(studentId, selectedDayID!, next);
            setReviewState({ key: reviewKey, status: 'loaded', value: next });
            setCompletionFlow(null);
          }}
        />
      ) : null}
      {outlookOpen && hasOutlook && plan ? <CycleOutlookSheet key={outlookKey} studentId={studentId} resolveExercise={resolveExerciseMetadata}
        input={{ plan, resolveExercise: resolveExerciseMetadata, logs: availableLogs, unit: workoutProfile?.unit_preference === 'lb' ? 'lb' : 'kg', currentWeek: cursor?.week_number ?? null, preview: upcoming,
          registeredOneRM: { squat: parseFiniteDecimal(workoutProfile?.squat_1rm_kg ?? ''), bench: parseFiniteDecimal(workoutProfile?.bench_1rm_kg ?? ''), deadlift: parseFiniteDecimal(workoutProfile?.deadlift_1rm_kg ?? '') } }}
        onClose={() => setOutlookOwner(null)} onSelect={id => {
          setOutlookOwner(null);
          if (upcoming && selectedPlan) browsePlan(selectedPlan, 'first', id);
          else selectDay(id);
        }} /> : null}
      {/* A new log range can temporarily unmount the entire workout body. */}
      {skipDialog && <DaySkip open plan={skipDialog.plan} day={skipDialog.day} coach={skipCoach}
        date={recommendedDate(skipDialog.plan, skipDialog.day)}
        canManage={!!sameTarget && !!canAsk && state.kind === 'loaded' && !logsQuery.isLoading}
        setOpen={() => setSkipDialog(undefined)} />}
      {editor.panel}
      {replay && replayRow && <VideoAttachmentControls compact studentId={studentId} stableSetId={replayRow.stableSetId}
        speedSet={speedSetFor(replayRow)} context={rowContext(replayRow)}
        badge={allDayVideoBadge(replayRow, exerciseTitle(resolveExerciseMetadata(replayRow.exercise.exercise_id)))}
        canWriteReplay={canWriteReplay}
        ensureSetLog={async () => {
          if (!canWriteReplay()) throw new Error('Selected day is no longer current');
          return ensureSetLog(replayRow, replay.logId);
        }} buildLogRequest={() => {
          if (!canWriteReplay()) throw new Error('Selected day is no longer current');
          return allDayLogRequest(replayRow);
        }}
        closeReplay={() => setSelection(current => current?.row === replay.row ? null : current)} onActivityChange={onReplayActivity}
        editable={selectedDayID === replay.dayId && canWriteReplay() && (!binding.isSuccess || bond?.status === 'accepted')} />}
    </Screen>
  );
  return (
    <>
      <ModalActivityProvider register={registerModal} focused={trainingVisible}>
        {workout}
      </ModalActivityProvider>
      {phone && <PhoneDialog close={phone.close} />}
      {updates && (
        <UpdateNotesDialog
          visible={!noticeVisible}
          pages={updates.pages}
          finish={() => {
            planNotice.pauseAfterIntro();
            updates.finish();
          }}
        />
      )}
    </>
  );
}

const createStyles = (colors: Colors) =>
  StyleSheet.create({
    screen: { flex: 1 },
    nav: {
      borderBottomColor: colors.borderDefault,
      borderBottomWidth: StyleSheet.hairlineWidth,
      gap: 1,
      paddingHorizontal: spacing.base,
    },
    navRow: {
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    historyLink: {
      alignSelf: 'flex-end',
      marginLeft: 'auto',
      alignItems: 'center',
      flexDirection: 'row',
      gap: spacing.xs,
      minHeight: spacing.minimumHitTarget,
      flexShrink: 0,
    },
    weekHistoryRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
    weekHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
    weekNumber: { ...font.display(14), color: colors.textPrimary },
    weekBadge: { ...font.body(11, 'semibold'), color: colors.textSecondary, backgroundColor: colors.bgStack, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: spacing.point2, flexShrink: 0, textAlign: 'center' },
    currentWeekBadge: { color: colors.goldText, backgroundColor: colors.goldSoft },
    weekCount: { ...font.mono(11), color: colors.textMuted },
    historyLabel: { color: colors.goldText, ...typography.footnote, flexShrink: 0 },
    navTitle: { color: colors.textPrimary, ...font.display(20), flexShrink: 1 },
    navActions: { alignItems: 'center', flexDirection: 'row', gap: 9 },
    navButton: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 44,
      height: 44,
    },
    navButtonFace: {
      alignItems: 'center',
      justifyContent: 'center',
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.surfaceCard,
    },
    unreadBadge: {
      position: 'absolute',
      right: -2,
      top: -2,
      minWidth: 16,
      minHeight: 16,
      paddingHorizontal: 3,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 999,
      backgroundColor: colors.dangerFill,
    },
    unreadCount: { color: '#FFFFFF', ...font.mono(9, 'bold') },
    content: { gap: 13, paddingHorizontal: spacing.base, paddingTop: 6, paddingBottom: 28 },
    center: { marginVertical: spacing.xxl },
    empty: { alignItems: 'center', gap: spacing.md, padding: spacing.xl },
    emptyTitle: { color: colors.textPrimary, ...typography.headline },
    emptySub: { color: colors.textSecondary, ...typography.body },
    retry: { color: colors.gold500, ...typography.bodyEmphasis },
  });
