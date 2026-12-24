import AsyncStorage from '@react-native-async-storage/async-storage';
import { listenForNetwork } from '@/api/network';
import { Alert, AppState } from 'react-native';
import { useMemo, useSyncExternalStore } from 'react';
import { useSessionStore } from '@/api/session';
import { plansRepository, type PlanDetail, type CompletionBody, type DayCompletion } from '@/api/domains/plans';
import { setsRepository, type SetLogUpsertRequest } from '@/api/domains/sets';
import { trainingE1RMRepository } from '../storage';
import { track } from '@/analytics/client';
import { AnalyticsEvent } from '@/analytics/types';
import { t } from '@/i18n';
import { saveErrorCopy } from '../save-errors';
import { gymDayText } from '../policy';
import { SetSyncQueue, type PendingSet } from './queue';
import { createSetSender } from './sender';
import { CompletionGate, type VideoCompletionContext } from './completion';
import { hydrateVideoUploads, useVideoUploadStore, videoUploadsForCompletion } from '../video-upload/store';
import { completionVideoSummary, dayCompletionVideos } from '../video-upload/completion-delivery';

type AccountSync = { restoredTrainingAt: Promise<number>; dayVideos: (dayId: string, context?: VideoCompletionContext) => ReturnType<typeof dayCompletionVideos>; queue: SetSyncQueue; gate: CompletionGate; stop: () => void; setCompletionHandler: (handler: (dayId: string, body?: CompletionBody) => Promise<DayCompletion | null>) => () => void };
const accounts = new Map<string, AccountSync>();
type CompletionListener = (studentId: string, dayId: string) => Promise<void> | void;
const completionListeners = new Set<CompletionListener>();
export const onSyncedDayCompletion = (fn: CompletionListener) => { completionListeners.add(fn); return () => { completionListeners.delete(fn); }; };
async function publishedPlans(studentId: string): Promise<PlanDetail[]> {
  const { plans } = await plansRepository.list(studentId, { includeAll: true });
  return Promise.all(plans.filter(plan => plan.status === 'published').map(plan => plansRepository.detail(plan.id)));
}
export function accountSetSync(studentId: string): AccountSync {
  const existing = accounts.get(studentId);
  if (existing) return existing;
  let online = true;
  let internetReachable: boolean | null = null;
  let disposed = false;
  const networkListeners = new Set<() => void>();
  const active = () => !disposed && Boolean(studentId) && useSessionStore.getState().user?.id === studentId;
  const send = createSetSender({
    upsert: request => { if (!active()) throw new Error('Set sync stopped'); return setsRepository.upsert(request); },
    remove: id => { if (!active()) throw new Error('Set sync stopped'); return setsRepository.remove(id); },
    missingExercise: async entry => {
      const plans = await publishedPlans(studentId);
      const day = plans.flatMap(plan => plan.days).find(day => day.id === entry.dayId);
      return Boolean(day && !day.exercises.some(exercise => exercise.id === entry.log.plan_exercise_id));
    },
    nextAddedIndex: async entry => {
      const nextDate = new Date(`${entry.loggedDate}T12:00:00Z`); nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      const { logs } = await setsRepository.range(studentId, { from: entry.loggedDate, to: nextDate.toISOString().slice(0, 10), scope: 'all' });
      const local = [...queue.snapshot().pending, ...Object.values(queue.snapshot().confirmed)].filter(item => !item.remove).map(item => item.log);
      return Math.max(-1, ...[...logs, ...local].filter(log => log.adhoc && log.exercise_id === entry.exerciseId && log.logged_date === entry.loggedDate).map(log => log.set_index)) + 1;
    },
  });
  const queue = new SetSyncQueue(studentId, { storage: AsyncStorage, isActive: active, send,
    onSaved: entry => {
      if (!active() || entry.log.is_warmup) return;
      const video = useVideoUploadStore.getState().records[studentId + ':' + entry.stableSetId];
      void track(AnalyticsEvent.SetLogged, {exercise_id:entry.exerciseId, set_index:entry.log.set_index,
        has_video:Boolean(video && video.status !== 'none'), outcome:entry.log.failed?'failed':'completed'});
    },
    onRemovalRejected: error => Alert.alert(t('student.setEntrySheet.copy010'), saveErrorCopy(error)),
    onRemoved: entry => {
      void trainingE1RMRepository.removeSetLog(studentId, entry.log.id).catch(() => {});
      if (!queue.pending().some(item => item.stableSetId === entry.stableSetId)) {
        void trainingE1RMRepository.removeSetLog(studentId, `local:${entry.stableSetId}`).catch(() => {});
      }
    },
    network: { isOnline: () => online, subscribe: fn => { networkListeners.add(fn); return () => { networkListeners.delete(fn); }; } } });
  let completionHandler = (dayId: string, body?: CompletionBody): Promise<DayCompletion | null> => body
    ? plansRepository.completeDay(dayId, undefined, body) : plansRepository.completeDay(dayId);
  const defaultCompletionHandler = completionHandler;
  const dayVideos = (dayId: string, context?: VideoCompletionContext): ReturnType<typeof dayCompletionVideos> => {
    const snapshot = queue.snapshot();
    return dayCompletionVideos(studentId, dayId, context ?? gate.videoIntent(dayId) ?? { sets: [], exerciseIds: [] },
      videoUploadsForCompletion(), [
        ...Object.values(snapshot.drafts ?? {}).map(draft => ({ stableSetId: draft.stableSetId, dayId: draft.exercise.plan_day_id, remove: false, log: { id: draft.sourceLog?.id ?? '' } })),
        ...Object.values(snapshot.confirmed), ...snapshot.pending]);
  };
  const notify = async (dayId: string, count: number) => {
    if (!active()) return;
    const { notifyVideoCompletion } = await import('../video-upload/failure-notifier');
    if (active()) await notifyVideoCompletion('complete', count, studentId, dayId);
  };
  const gate = new CompletionGate(studentId, AsyncStorage, async (dayId, body) => {
    await hydrateVideoUploads();
    if (!active() || queue.pending(dayId).length || !completionVideoSummary(dayVideos(dayId).map(row => row.upload)).delivered) throw new Error('Completion conditions changed');
    if (body) await completionHandler(dayId, body); else await completionHandler(dayId);
    if (!active()) return;
    await Promise.all([...completionListeners].map(fn => fn(studentId, dayId)));
  }, { summary: (dayId, context) => completionVideoSummary(dayVideos(dayId, context).map(row => row.upload)),
    delivered: notify });
  // Preserve the original device time even if startup sync drains the outbox before
  // the first handoff arrives. A later server acknowledgement isn't a new workout.
  const restoredTrainingAt = Promise.all([
    queue.ready.then(() => queue.snapshot().pending.reduce((latest, { log, remove }) =>
      !remove && !log.filled_by && (log.completed || log.failed) ? Math.max(latest, Date.parse(log.logged_at) || 0) : latest, 0)),
    gate.ready.then(() => Object.values(gate.snapshot()).reduce((latest, day) =>
      day.released && day.startedAt ? Math.max(latest, Date.parse(day.startedAt) || 0) : latest, 0)),
  ]).then(([set, completion]) => Math.max(set, completion)).catch(() => 0);
  const resumeGate = async () => {
    await Promise.all([queue.ready, gate.ready]);
    if (!active() || !gate.pendingDays().length) return;
    await hydrateVideoUploads();
    if (!active()) return;
    for (const dayId of gate.pendingDays()) await gate.updateConditions(dayId, { setsSynchronized: queue.pending(dayId).length === 0, videosDelivered: completionVideoSummary(dayVideos(dayId).map(row => row.upload)).delivered });
  };
  const resolvedIds = new WeakSet<PendingSet>();
  const reconcileIds = () => {
    for (const entry of Object.values(queue.snapshot().confirmed)) {
      if (entry.remove || resolvedIds.has(entry)) continue;
      resolvedIds.add(entry);
      void trainingE1RMRepository.resolveSetLogId(studentId, `local:${entry.stableSetId}`, entry.log.id)
        .catch(() => { resolvedIds.delete(entry); });
    }
  };
  const stopVideos = useVideoUploadStore.subscribe(() => { void resumeGate().catch(() => {}); });
  const stopReceipts = queue.subscribe(() => { reconcileIds(); void resumeGate().catch(() => {}); });
  const stopNetwork = listenForNetwork(state => {
    const wasOnline = online;
    // Platform internet probes can fail while our API remains reachable (for example on CN networks).
    online = state.isConnected !== false;
    const internetRecovered = internetReachable === false && state.isInternetReachable === true;
    internetReachable = state.isInternetReachable;
    if (online && (!wasOnline || internetRecovered)) { networkListeners.forEach(fn => fn()); void resumeGate().catch(() => {}); }
  });
  const appState = AppState.addEventListener('change', state => { if (state === 'active' && active()) { queue.sendNow(); void resumeGate().catch(() => {}); } });
  const stopSession = useSessionStore.subscribe(state => { if (state.user?.id !== studentId) { accounts.get(studentId)?.stop(); accounts.delete(studentId); } });
  const account = { queue, gate, dayVideos, restoredTrainingAt, setCompletionHandler: (handler: (dayId: string, body?: CompletionBody) => Promise<DayCompletion | null>) => {
    completionHandler = handler; return () => { if (completionHandler === handler) completionHandler = defaultCompletionHandler; };
  }, stop: () => { if (disposed) return; disposed = true; accounts.delete(studentId); queue.dispose(); gate.dispose(); stopVideos(); stopReceipts(); stopNetwork(); appState.remove(); stopSession(); } };
  accounts.set(studentId, account);
  void resumeGate().catch(() => {});
  return account;
}
export function useSetSync(studentId: string) {
  const account = useMemo(() => accountSetSync(studentId), [studentId]);
  const snapshot = useSyncExternalStore(account.queue.subscribe, account.queue.snapshot);
  const completionIntents = useSyncExternalStore(account.gate.subscribe, account.gate.snapshot);
  return { ...account, snapshot, completionIntents };
}

/** Recovery for videos retained before 102 and for a sheet unmounted mid-upload. */
export async function ensureVideoSet(studentId: string, stableSetId: string, request?: SetLogUpsertRequest | null, existingId?: string | null): Promise<string> {
  const { queue } = accountSetSync(studentId); await queue.ready;
  if (queue.pending().some(entry => entry.stableSetId === stableSetId)) return queue.waitForSet(stableSetId);
  const receipt = queue.snapshot().confirmed[stableSetId];
  if (receipt && !receipt.remove) return receipt.log.id;
  if (existingId && !existingId.startsWith('local:')) return existingId;
  if (!request) throw new Error('Set log unavailable');
  let dayId: string; let exerciseId: string;
  if ('plan_exercise_id' in request) {
    const exercise = (await publishedPlans(studentId)).flatMap(plan => plan.days).flatMap(day => day.exercises).find(exercise => exercise.id === request.plan_exercise_id);
    if (!exercise) throw new Error('Set metadata unavailable');
    dayId = exercise.plan_day_id; exerciseId = exercise.exercise_id;
  } else {
    if (!request.plan_day_id) throw new Error('Set metadata unavailable');
    dayId = request.plan_day_id; exerciseId = request.exercise_id;
  }
  // A UI edit may have arrived while recovery was loading the plan.
  if (!queue.pending().some(entry => entry.stableSetId === stableSetId)) {
    await queue.enqueue({ stableSetId, dayId, exerciseId, loggedDate: request.logged_date ?? gymDayText(new Date()), request });
  }
  return queue.waitForSet(stableSetId);
}

export function pendingSetCount(entries: readonly PendingSet[]): number { return new Set(entries.map(entry => entry.stableSetId)).size; }
