import type { QueryClient } from '@tanstack/react-query';
import { createStore } from 'zustand/vanilla';
import { z } from 'zod';
import { planKeys, plansRepository, type PlanDay, type PlanDetail, type WarmupReceipt } from '@/api/domains/plans';
import storage from '@/demo/storage';
import { useSessionStore } from '@/api/session';
import { ApiError } from '@/api/client';
import { preTrainingWarmup } from './pre-training-warmup';
import { storageQueue } from './set-sync/queue';
import { updateSnapshotPlan } from './set-sync/workout-snapshot';

const pendingSchema = z.object({
  id: z.string().min(1), plan_id: z.string().min(1), week_number: z.number().int(),
  day_of_week: z.number().int().min(1).max(7),
});
type Pending = z.infer<typeof pendingSchema>;

// Release the flight even if the transport ignores cancellation.
async function timedRequest<T>(send: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      send(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ApiError('network', 'Warmup request timed out'));
          controller.abort();
        }, 30_000);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

function withReceipt(plan: PlanDetail, dayId: string, receipt: WarmupReceipt): PlanDetail {
  if (!plan.days.some(day => day.id === dayId)) return plan;
  return {
    ...plan,
    warmup_contents: { ...plan.warmup_contents, ...receipt.warmup_contents },
    days: plan.days.map(day => day.id === dayId ? { ...day, warmup: receipt.warmup } : day),
  };
}

export class WarmupOutbox {
  readonly state = createStore<{ pending: Pending[]; receipts: Record<string, WarmupReceipt>; readFailed?: boolean }>(
    () => ({ pending: [], receipts: {} }),
  );
  private restored?: Promise<void>;
  private login = useSessionStore.getState().user;
  private flights = new Map<string, Promise<void>>();
  private get key() { return 'training.pre-warmup.v1.' + this.owner; }

  constructor(private owner: string, private client: QueryClient) {}

  active(owner = this.owner) {
    if (owner !== this.owner) return false;
    return this.login?.id === this.owner && this.login === useSessionStore.getState().user;
  }

  // A detail GET started before the POST can arrive last. Never undo a receipt on disk.
  forSnapshot(plan: PlanDetail) {
    const { receipts } = this.state.getState();
    for (const day of plan.days) {
      if (day.warmup && !day.warmup.done_at && receipts[day.id]) plan = withReceipt(plan, day.id, receipts[day.id]);
    }
    return plan;
  }

  isDone(dayId: string) {
    const { pending, receipts } = this.state.getState();
    return !!receipts[dayId] || pending.some(item => item.id === dayId);
  }

  private async read() {
    const raw = await storage.getItem(this.key);
    return raw === null ? [] : pendingSchema.array().parse(JSON.parse(raw));
  }

  restore() {
    return this.restored ??= storageQueue(storage, this.key).enqueue(async () => {
      const pending = await this.read();
      if (pending.length || this.state.getState().readFailed) this.state.setState({ pending, readFailed: false });
    }).catch(error => {
      this.restored = undefined;
      this.state.setState({ readFailed: true });
      throw error;
    });
  }

  // Serialize only local writes. A second day's tap never waits for a network request.
  private async change(update: (entries: Pending[]) => Pending[]) {
    await this.restore();
    await storageQueue(storage, this.key).enqueue(async () => {
      const previous = await this.read();
      const pending = update(previous);
      if (pending !== previous) await storage.setItem(this.key, JSON.stringify(pending));
      this.state.setState({ pending });
    });
  }

  enqueue({ id, plan_id, week_number, day_of_week }: PlanDay) {
    if (!this.active()) return Promise.resolve();
    return this.change(entries => entries.some(entry => entry.id === id) || this.state.getState().receipts[id]
      ? entries : [...entries, { id, plan_id, week_number, day_of_week }]);
  }

  async flush() {
    await this.restore();
    await Promise.all(this.state.getState().pending.map(item => this.deliver(item)));
  }

  private deliver(item: Pending, redirected = false) {
    const existing = this.flights.get(item.id);
    if (existing) return existing;
    const flight = this.send(item, redirected).catch(() => {
      // Offline, expired login or transient server failure. Keep the durable intent.
    }).finally(() => this.flights.delete(item.id));
    this.flights.set(item.id, flight);
    return flight;
  }

  private async replaceMissing(item: Pending, redirected: boolean) {
    const plan = await timedRequest(signal => plansRepository.detail(item.plan_id, signal)).catch(error => {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
      throw error;
    });
    if (!this.active()) return;
    const fresh = plan?.id === item.plan_id && plan.trainee_id === this.owner ? plan : null;
    const day = fresh?.days.find(day => day.plan_id === item.plan_id && day.week_number === item.week_number &&
      day.day_of_week === item.day_of_week);
    const replacement = fresh && day && day.id !== item.id && !day.warmup?.done_at &&
      preTrainingWarmup(fresh, day) ? { ...item, id: day.id } : null;
    // Replace in a single write so a process exit cannot lose the redirected completion.
    await this.change(entries => {
      const rest = entries.filter(entry => entry.id !== item.id);
      return replacement && !rest.some(entry => entry.id === replacement.id) && !this.state.getState().receipts[replacement.id]
        ? [...rest, replacement] : rest;
    });
    if (!this.active()) return;
    const queryKey = planKeys.detail(item.plan_id);
    if (fresh) this.client.setQueryData(queryKey, fresh);
    else void this.client.invalidateQueries({ queryKey });
    if (replacement && !redirected && this.state.getState().pending.includes(replacement)) {
      await this.deliver(replacement, true);
    }
  }

  private async send(item: Pending, redirected: boolean) {
    if (!this.active()) return;
    let receipt: WarmupReceipt;
    try {
      receipt = await timedRequest(signal => plansRepository.completeWarmup(item.id, signal));
    } catch (error) {
      if (!this.active() || !(error instanceof ApiError)) return;
      // The completion endpoint also reports a deleted day as NOT_PLAN_STUDENT.
      if (error.status === 404 || (error.status === 403 && error.code === 'NOT_PLAN_STUDENT')) {
        return this.replaceMissing(item, redirected);
      }
      if (error.status === 409 && (error.code === 'WARMUP_NOT_AVAILABLE' ||
          error.code === 'PLAN_NOT_ACTIVE' || error.code === 'PLAN_DAY_REST')) {
        await this.change(entries => entries.filter(entry => entry.id !== item.id));
        if (this.active()) void this.client.invalidateQueries({ queryKey: planKeys.detail(item.plan_id) });
      }
      return;
    }
    if (!this.active()) return;
    this.state.setState(state => ({ receipts: { ...state.receipts, [item.id]: receipt } }));
    const patch = (plan: PlanDetail) => withReceipt(plan, item.id, receipt);
    this.client.setQueryData<PlanDetail>(planKeys.detail(item.plan_id), plan => plan?.trainee_id === this.owner ? patch(plan) : plan);
    await updateSnapshotPlan(this.owner, item.plan_id, patch);
    if (!this.active()) return;
    await this.change(entries => entries.filter(entry => entry.id !== item.id));
  }
}

// Training can remount while a request is in flight. The QueryClient follows one login.
const sessions = new WeakMap<QueryClient, WarmupOutbox>();
export function warmupOutboxFor(owner: string, client: QueryClient) {
  let outbox = sessions.get(client);
  if (!outbox?.active(owner)) {
    outbox = new WarmupOutbox(owner, client);
    sessions.set(client, outbox);
  }
  return outbox;
}
