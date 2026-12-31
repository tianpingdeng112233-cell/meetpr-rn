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
import { gymDayToday } from '@/domain/plan/workout-date-policy';
import { storageQueue } from './set-sync/queue';
import type { RestoredHistory } from './set-sync/runtime';

const receipts = z.record(z.string(), z.tuple([z.number(), z.number(), z.number()]));
const noticeState = z.object({ received: receipts.nullable(), known: receipts, trainedBefore: z.boolean() });
type NoticeState = z.infer<typeof noticeState>;

function readState(raw: string | null): NoticeState {
  if (raw) {
    try { return noticeState.parse(JSON.parse(raw)); }
    catch { /* An unreadable record follows the same first-run rules as a missing one. */ }
  }
  return { received: null, known: {}, trainedBefore: false };
}

type Summary = PlanHandoff['plans'][number];

function matches(summary: Summary, detail?: PlanDetail): detail is PlanDetail {
  return !!detail && detail.id === summary.id && detail.trainee_id === summary.trainee_id &&
    detail.coach_id === summary.coach_id && detail.status === 'published' &&
    detail.updated_at === summary.updated_at && detail.days.filter(day => day.skip?.status !== 'approved').length === summary.total_training_days;
}

// Student details already exclude rest days and placeholders. The handoff has counts but no positions.
async function readPlan(client: QueryClient, summary: Summary, selected: PlanDetail): Promise<NoticePlan> {
  const status = summary.completed_training_days === summary.total_training_days ? 'past' : summary.handoff_status;
  const plan: NoticePlan = { id: summary.id, name: summary.name, status, days: [] };
  // An all-approved cycle still has a tail. Keep receipt positions in the original sequence.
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
  detailUnavailable: boolean;
  history?: readonly SetLog[];
  restoredHistory: Promise<RestoredHistory>;
  eligible: boolean;
};

// A delayed read must not undo an intervening acceptance. Only the local read-modify-write
// runs in the queue. Fetching a plan shouldn't hold the lock.
function updateReceipts(key: string, active: () => boolean,
  update: (saved: NoticeState) => NoticeState | null) {
  return storageQueue(storage, key).enqueue(async () => {
    const raw = await storage.getItem(key);
    if (!active()) return null;
    const record = update(readState(raw));
    if (!record) return null;
    const value = JSON.stringify(record);
    if (value !== raw) await storage.setItem(key, value);
    return record;
  });
}

export function usePlanNotice({ today, studentId, binding, handoff, selected, detailUnavailable, history, restoredHistory, eligible }: Input) {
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
    const since = binding.responded_at ? gymDayToday(new Date(binding.responded_at)) : '';
    const isHistory = (log: SetLog) => log.student_id === studentId && !log.filled_by && log.logged_date >= since;
    const plans = fresh.plans.filter(plan => belongsToBinding(plan, binding));
    const trainedBefore = binding.first_run?.has_settled_day || plans.some(plan => plan.completed_training_days > 0) ||
      history?.some(isHistory);
    const candidates = plans.filter(plan => plan.handoff_status !== 'past' || plan.id === selected.id);
    const version = (plan: Summary) => [key, plan.updated_at, plan.total_training_days].join(':');
    return { key, candidates, selected, version, trainedBefore, isHistory, since, refreshedAt, revision };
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
    const { key, candidates, trainedBefore, isHistory, since, version, selected } = batch;
    // A global invalidation after a set save shouldn't download already accepted cycles.
    const needed = candidates.filter(plan => plan.id === selected.id || receivedVersions.current.get(plan.id) !== version(plan));
    async function load() {
      const [restored, plans] = await Promise.all([restoredHistory, Promise.all(needed.map(plan => readPlan(client, plan, selected)))]);
      if (!valid()) return;
      const state = await updateReceipts(key, valid, saved => {
        const history = saved.trainedBefore || restored.sets.some(isHistory) ||
          restored.completionDays.some(day => !day || day >= since) || trainedBefore;
        if (!saved.received && history === undefined) return null;
        const received = decidePlanNotice(saved.received, plans, !!history).record;
        // Only replace tails we actually read. Unchanged cycles can skip the detail request.
        const known = decidePlanNotice(saved.known, plans, true, { trained: true }).record;
        return { received, known, trainedBefore: false };
      });
      if (!state?.received || !valid()) return;
      for (const plan of needed) {
        if (state.known[plan.id] && String(state.known[plan.id]) === String(state.received[plan.id])) {
          receivedVersions.current.set(plan.id, version(plan));
        } else receivedVersions.current.delete(plan.id);
      }
      setResult({ snapshot: batch, plans, record: state.received });
    }
    void load().catch(() => { if (valid()) setFailed(snapshot); });
    return () => { cancelled = true; };
  }, [client, snapshot, active, restoredHistory]);

  const current = snapshot && result?.snapshot === snapshot ? result : undefined;
  const contents = current && JSON.stringify(current.snapshot.candidates.map(plan => [plan.id, current.snapshot.version(plan)]));
  const paused = pause === 'until-safe' || (!!pause && pause === contents);
  const notice = current && eligible && !paused ? decidePlanNotice(current.record, current.plans, false,
    { dismissed: dismissed.get(current.snapshot.key)?.positions }).notice : null;

  function trained() {
    if (!key || useSessionStore.getState().user !== login) return;
    // Training consumes only what this binding has already seen, even during a refresh.
    void updateReceipts(key, () => true, saved => saved.received
      ? { ...saved, received: { ...saved.received, ...saved.known } }
      : { ...saved, trainedBefore: true }
    ).then(state => {
      const record = state?.received;
      if (!record) reload();
      else setResult(previous => previous?.snapshot.key === key ? { ...previous, record } : previous);
    }).catch(() => {});
  }

  function dismiss() {
    if (!notice || !key) return;
    setPause(contents);
    dismissed.set(key, { day: today, positions: { ...dismissed.get(key)?.positions, [notice.id]: notice.last } });
  }

  async function accept() {
    if (!notice || !current || !key) return false;
    setPause(contents);
    const state = await updateReceipts(key, active, saved => ({
      ...saved, received: { ...saved.received, [notice.id]: notice.last },
    })).catch(() => null);
    const record = state?.received;
    if (!record) return false;
    setResult(previous => previous === current ? { ...current, record } : previous);
    return true;
  }

  // A snapshot can render before the first handoff. While retrying with cached
  // data, the previous error is still present until the new request settles.
  const evaluating = handoff.data?.source === 'network' && !detailUnavailable && !current && (!snapshot || failed !== snapshot);
  const waiting = key && !handoff.isPaused && (handoff.isFetching || (handoff.isSuccess && evaluating));
  const deferIntro = paused || !!notice || !!waiting;
  return { notice, dismiss, accept, trained, deferIntro, pauseAfterIntro: () => setPause(contents ?? 'until-safe') };
}
