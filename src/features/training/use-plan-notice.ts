import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { SetLog } from '@/api/domains/sets';
import { bindKeys, type MineBindRequestResponse, type BindRequest } from '@/api/domains/bind';
import { planKeys, plansRepository, type PlanHandoff, type PlanDetail, type usePlanHandoff } from '@/api/domains/plans';
import { useSessionStore } from '@/api/session';
import storage from '@/demo/storage';
import { decidePlanNotice, type NoticePlan, type PlanReceipts } from '@/domain/plan/plan-notice';
import { recommendedDate } from '@/domain/plan/sequence';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { storageQueue, type PendingSet } from './set-sync/queue';

const receipts = z.record(z.string(), z.tuple([z.number(), z.number(), z.number()]));
type Summary = PlanHandoff['plans'][number];

function matches(summary: Summary, detail?: PlanDetail): detail is PlanDetail {
  return !!detail && detail.id === summary.id && detail.trainee_id === summary.trainee_id &&
    detail.coach_id === summary.coach_id && detail.status === 'published' &&
    detail.updated_at === summary.updated_at && detail.days.length === summary.total_training_days;
}

// Student details already exclude rest days and placeholders. The handoff has counts but no positions.
async function readPlan(client: QueryClient, summary: Summary, selected: PlanDetail): Promise<NoticePlan> {
  const status = summary.completed_training_days === summary.total_training_days ? 'past' : summary.handoff_status;
  const plan: NoticePlan = { id: summary.id, name: summary.name, status, days: [] };
  if (!summary.total_training_days) return plan;
  const queryKey = planKeys.detail(summary.id);
  const cached = client.getQueryState<PlanDetail>(queryKey);
  // The observed detail is refreshed by the screen. A mismatch must await a later
  // handoff, otherwise refetching it here would repeatedly restart this effect.
  const detail = summary.id === selected.id ? selected :
    cached?.status === 'success' && cached.fetchStatus === 'idle' && !cached.isInvalidated && matches(summary, cached.data)
    ? cached.data : await client.fetchQuery({ queryKey, queryFn: () => plansRepository.detail(summary.id), retry: false });
  if (!matches(summary, detail)) throw new Error('Plan changed during handoff');
  plan.days = detail.days.map(day => ({
    position: [day.week_number, day.day_of_week, day.sort_order], date: recommendedDate(detail, day),
  }));
  return plan;
}

function belongsToBinding(plan: Summary, binding: BindRequest) {
  return plan.status === 'published' && plan.trainee_id === binding.student_id && plan.coach_id === binding.coach_id &&
    !!plan.published_at && (!binding.responded_at || Date.parse(plan.published_at) >= Date.parse(binding.responded_at));
}

// Dismissals survive navigation, but never a cold launch. Only an actual foreground return
// advances this boundary, not a clock tick or a tab switch at 04:00.
const dismissed = new Map<string, { day: string; positions: PlanReceipts }>();
export function resumePlanNotices(day: string) {
  for (const [key, value] of dismissed) if (value.day !== day) dismissed.delete(key);
}

type Input = {
  today: string;
  studentId: string;
  binding?: BindRequest | null;
  handoff: ReturnType<typeof usePlanHandoff>;
  selected?: PlanDetail;
  history?: readonly SetLog[];
  restoredSets: Promise<readonly PendingSet[]>;
  eligible: boolean;
};

// A delayed read must not undo an intervening acceptance. Only the local read-modify-write
// runs in the queue. Fetching a plan shouldn't hold the lock.
function updateReceipts(key: string, active: () => boolean,
  update: (saved: PlanReceipts | null, pendingTrainingAt: number) => PlanReceipts | null, deferredTrainingAt?: number) {
  return storageQueue(storage, key).enqueue(async () => {
    const raw = await storage.getItem(key);
    if (!active()) return null;
    // A bare timestamp preserves the distinction between no receipts and an initialized {}.
    const stored = raw ? JSON.parse(raw) : null;
    const timeOnly = typeof stored === 'number';
    const { pendingTrainingAt = 0, ...positions } = timeOnly ? { pendingTrainingAt: stored } : stored ?? {};
    const saved = stored === null || timeOnly ? null : receipts.parse(positions);
    const record = update(saved, pendingTrainingAt);
    let value = JSON.stringify(record);
    if (deferredTrainingAt) {
      const at = Math.max(pendingTrainingAt, deferredTrainingAt);
      value = JSON.stringify(record ? { ...record, pendingTrainingAt: at } : at);
    } else if (!record) return null;
    if (value !== raw) await storage.setItem(key, value);
    return record;
  });
}

export function usePlanNotice({ today, studentId, binding, handoff, selected, history, restoredSets, eligible }: Input) {
  const client = useQueryClient();
  const login = useSessionStore(state => state.user);
  const key = login?.role === 'coached_student' && binding?.student_id === studentId && binding.id &&
    binding.status === 'accepted' && !binding.ended_at ? 'training.plan-notice.v1.' + studentId + '.' + binding.id : null;
  const fresh = selected && handoff.isFetchedAfterMount && handoff.isSuccess && handoff.fetchStatus === 'idle' &&
    handoff.data.source === 'network' ? handoff.data : undefined;
  // Identical handoffs are structurally shared. A later successful request must still retry
  // a detail that was unavailable on the previous pass.
  const refreshedAt = handoff.dataUpdatedAt;
  const [revision, reload] = useReducer(value => value + 1, 0);
  const receivedVersions = useRef(new Map<string, string>());
  const snapshot = useMemo(() => {
    if (!key || !binding || !fresh || !selected) return;
    const since = binding.responded_at ? localDateText(new Date(binding.responded_at)) : '';
    const isHistory = (log: SetLog) => log.student_id === studentId && !log.filled_by && log.logged_date >= since;
    const plans = fresh.plans.filter(plan => belongsToBinding(plan, binding));
    const trainedBefore = binding.first_run?.has_settled_day || plans.some(plan => plan.completed_training_days > 0) ||
      history?.some(isHistory);
    const candidates = plans.filter(plan => plan.handoff_status !== 'past' || plan.id === selected.id);
    const version = (plan: Summary) => [key, plan.updated_at, plan.total_training_days].join(':');
    return { key, candidates, selected, version, trainedBefore, isHistory, refreshedAt, revision };
  }, [key, binding, fresh, history, studentId, revision, refreshedAt, selected]);
  type Snapshot = NonNullable<typeof snapshot>;
  const [result, setResult] = useState<{ snapshot: Snapshot; plans: NoticePlan[]; record: PlanReceipts }>();
  const [failed, setFailed] = useState<Snapshot>();
  const [pause, setPause] = useState<string>();
  if (pause && !eligible) setPause(undefined);

  const active = useCallback(() => {
    const live = client.getQueryState(planKeys.handoff(studentId));
    const bond = client.getQueryData<MineBindRequestResponse>(bindKeys.mine)?.bind_request;
    return useSessionStore.getState().user === login && !!bond && bond.id === binding?.id &&
      bond.status === 'accepted' && !bond.ended_at && live?.data === fresh && live?.status === 'success' &&
      !live.isInvalidated && live.fetchStatus === 'idle';
  }, [client, studentId, login, binding, fresh]);

  useEffect(() => {
    if (!snapshot) return;
    let cancelled = false;
    const valid = () => !cancelled && active();
    const batch = snapshot;
    const { key, candidates, trainedBefore, isHistory, version, selected } = batch;
    // A global invalidation after a set save shouldn't download already accepted cycles.
    const needed = candidates.filter(plan => plan.id === selected.id || receivedVersions.current.get(plan.id) !== version(plan));
    async function load() {
      const [restored, plans] = await Promise.all([restoredSets, Promise.all(needed.map(plan => readPlan(client, plan, selected)))]);
      if (!valid()) return;
      const queued = restored.filter(entry => !entry.remove && isHistory(entry.log));
      const record = await updateReceipts(key, valid, (saved, pendingTrainingAt) => {
        const hasHistory = !!trainedBefore || !!queued.length || !!pendingTrainingAt;
        if (!saved && trainedBefore === undefined && !hasHistory) return null;
        // New writes already evaluated the notice or saved a timestamp with the receipts.
        const trainedAt = queued.reduce((latest, { log, noticeHandled }) =>
          !noticeHandled && (log.completed || log.failed)
            ? Math.max(latest, Date.parse(log.logged_at) || 0) : latest, pendingTrainingAt);
        const next = decidePlanNotice(saved, plans, hasHistory).record;
        // A queued result can only acknowledge versions that already existed when it was recorded.
        if (trainedAt) {
          const prior = plans.filter((_, i) => {
            const plan = needed[i];
            return Date.parse(plan.updated_at) <= trainedAt && Date.parse(plan.published_at!) <= trainedAt;
          });
          Object.assign(next, decidePlanNotice({}, prior, true, { trained: true }).record);
        }
        return next;
      });
      if (!record || !valid()) return;
      const tails = decidePlanNotice({}, plans, true, { trained: true }).record;
      for (const plan of needed) {
        if (tails[plan.id] && String(tails[plan.id]) === String(record[plan.id])) receivedVersions.current.set(plan.id, version(plan));
        else receivedVersions.current.delete(plan.id);
      }
      setResult({ snapshot: batch, plans, record });
    }
    void load().catch(() => { if (valid()) setFailed(snapshot); });
    return () => { cancelled = true; };
  }, [client, snapshot, active, restoredSets]);

  const current = snapshot && result?.snapshot === snapshot ? result : undefined;
  const contents = current && JSON.stringify(current.snapshot.candidates.map(plan => [plan.id, current.snapshot.version(plan)]));
  const paused = pause === 'until-safe' || (!!pause && pause === contents);
  const notice = current && eligible && !paused ? decidePlanNotice(current.record, current.plans, false,
    { dismissed: dismissed.get(current.snapshot.key)?.positions }).notice : null;

  function trained(timestamp: string) {
    if (!key || useSessionStore.getState().user !== login) return;
    const defer = () => {
      void updateReceipts(key, () => true, saved => saved, Date.parse(timestamp))
        .then(() => reload()).catch(() => {});
    };
    if (!current || !active()) return defer();
    const { record } = decidePlanNotice(current.record, current.plans, false, { trained: true });
    if (JSON.stringify(record) === JSON.stringify(current.record)) return;
    setResult({ ...current, record });
    void updateReceipts(key, active, saved => ({ ...saved, ...record })).then(saved => {
      if (!saved) defer();
    }).catch(defer);
  }

  function dismiss() {
    if (!notice || !key) return;
    setPause(contents);
    dismissed.set(key, { day: today, positions: { ...dismissed.get(key)?.positions, [notice.id]: notice.last } });
  }

  async function accept() {
    if (!notice || !current || !key) return false;
    setPause(contents);
    const record = await updateReceipts(key, active, saved => ({ ...saved, [notice.id]: notice.last })).catch(() => null);
    if (!record) return false;
    setResult(previous => previous === current ? { ...current, record } : previous);
    return true;
  }

  const waiting = key && !current && (!snapshot || failed !== snapshot) && !handoff.isError && handoff.data?.source === 'network';
  const deferIntro = paused || !!notice || !!waiting;
  return { notice, dismiss, accept, trained, deferIntro, pauseAfterIntro: () => setPause(contents ?? 'until-safe') };
}
