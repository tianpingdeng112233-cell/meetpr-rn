import { ApiError } from '@/api/client';
import { SetLogUpsertRequestSchema, type SetLog, type SetLogUpsertRequest, type SetLogUpsertResponse } from '@/api/domains/sets';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { hasNewSetResult, setResultStatus, type WorkoutSetDraft } from '../model';
import { SerialTaskQueue } from '../serial-task-queue';
import { sameSet } from './overlay';

export type SyncStorage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void> };
export type SyncClock = { now(): number; setTimeout(callback: () => void, delay: number): ReturnType<typeof setTimeout>; clearTimeout(timer: ReturnType<typeof setTimeout>): void };
export const systemClock: SyncClock = { now: () => Date.now(), setTimeout: (fn, delay) => setTimeout(fn, delay), clearTimeout: timer => clearTimeout(timer) };
export type SetWrite = {
  stableSetId: string; dayId: string; exerciseId: string; loggedDate: string; request: SetLogUpsertRequest;
};
export type PendingSet = Omit<SetWrite, 'request'> & {
  id: number; request?: SetLogUpsertRequest; log: SetLog; remove: boolean;
  awaitingCorrection?: true;
  status: 'pending' | 'failed'; attempts: number; retryAt: number;
};
export type SetSyncSnapshot = { addedOrder?: Readonly<Record<string, readonly string[]>>; originalWeights?: Readonly<Record<string, { weightText: string; loggedDate: string }>>; drafts?: Readonly<Record<string, WorkoutSetDraft>>; pending: readonly PendingSet[]; confirmed: Readonly<Record<string, PendingSet>> };
export type SetSender = (entry: PendingSet, replaceRequest: (request: SetLogUpsertRequest) => Promise<void>) => Promise<SetLogUpsertResponse | void>;
export type QueueDependencies = {
  storage: SyncStorage; send: SetSender; clock?: SyncClock;
  network: { isOnline(): boolean; subscribe(listener: () => void): () => void };
  isActive?: () => boolean;
  onRemovalRejected?: (error: ApiError) => void;
  onSaved?: (entry: PendingSet) => void;
  onRemoved?: (entry: PendingSet) => void;
};
const storageQueues = new WeakMap<SyncStorage, Map<string, SerialTaskQueue>>();
export function storageQueue(storage: SyncStorage, key: string) {
  let accounts = storageQueues.get(storage);
  if (!accounts) { accounts = new Map(); storageQueues.set(storage, accounts); }
  let queue = accounts.get(key);
  if (!queue) { queue = new SerialTaskQueue(); accounts.set(key, queue); }
  return queue;
}
const empty = (): SetSyncSnapshot => ({ pending: [], confirmed: {} });
export const isLocalSetId = (id: string) => id.startsWith('local:');

const setSyncKey = (userId: string) => `training.set-sync.v1.${userId}`;

async function readSnapshot(storage: SyncStorage, key: string): Promise<SetSyncSnapshot> {
  const raw = await storage.getItem(key);
  if (!raw) return empty();
  const stored = JSON.parse(raw) as SetSyncSnapshot;
  if (!Array.isArray(stored.pending) || !stored.confirmed) throw new Error('Invalid set sync storage');
  return stored;
}

export function readSetSyncSnapshot(storage: SyncStorage, userId: string) {
  const key = setSyncKey(userId);
  return storageQueue(storage, key).enqueue(() => readSnapshot(storage, key));
}

export async function readPendingSets(storage: SyncStorage, userId: string) {
  return (await readSetSyncSnapshot(storage, userId)).pending;
}

/** One durable outbox per account. The existing serial queue owns all sends. */
export class SetSyncQueue {
  readonly ready: Promise<void>;
  private state = empty();
  private lastWrite?: { snapshot: SetSyncSnapshot; done: Promise<void> };
  private listeners = new Set<() => void>();
  private writes: SerialTaskQueue;
  private waiters = new Set<{ stop(): void; check(): void }>();
  private sends = new SerialTaskQueue();
  private scheduled = false;
  private durableConfirmed?: SetSyncSnapshot['confirmed'];
  private disposed = false;
  private timer?: ReturnType<typeof setTimeout>;
  private priorityDay?: string;
  private sequence = 0;
  private invalidSetIds = new Set<string>();
  private clock: SyncClock;
  private unsubscribe: () => void;
  private key: string;
  constructor(readonly userId: string, private deps: QueueDependencies) {
    this.key = setSyncKey(userId);
    this.clock = deps.clock ?? systemClock;
    this.writes = storageQueue(deps.storage, this.key);
    this.ready = this.writes.enqueue(async () => {
      this.state = await readSnapshot(deps.storage, this.key);
      this.sequence = Math.max(0, ...this.state.pending.map(entry => entry.id), ...Object.values(this.state.confirmed).map(entry => entry.id));
      const repaired = this.validateStoredRequests();
      const retiredDrafts = this.pruneRecordedDrafts();
      if (this.pruneReceipts() || retiredDrafts || repaired) await deps.storage.setItem(this.key, JSON.stringify(this.state));
      this.durableConfirmed = this.state.confirmed;
      this.lastWrite = { snapshot: this.state, done: Promise.resolve() };
      this.emit(); this.kick();
    });
    this.unsubscribe = deps.network.subscribe(() => { if (deps.network.isOnline()) this.sendNow(); });
  }
  // Older versions could queue a value the transport cannot encode. A DELETE
  // stuck behind that value never ran. Retain both until a legal edit of this
  // same slot supersedes them, without deleting the server row in between.
  private validateStoredRequests() {
    const blocked = new Map<string, number[]>();
    const superseded = new Set<number>();
    let changed = false;
    const pending = this.state.pending.map((entry): PendingSet => {
      const ids = blocked.get(entry.stableSetId);
      if (entry.remove) {
        if (!ids || entry.attempts !== 0) return entry;
      } else if (SetLogUpsertRequestSchema.safeParse(entry.request).success) {
        if (ids) {
          ids.forEach(id => superseded.add(id));
          blocked.delete(entry.stableSetId);
        }
        return entry;
      }
      if (ids) ids.push(entry.id);
      else blocked.set(entry.stableSetId, [entry.id]);
      if (entry.awaitingCorrection) return entry;
      changed = true;
      return { ...entry, status: 'failed', awaitingCorrection: true };
    });
    this.invalidSetIds = new Set(blocked.keys());
    if (!changed && !superseded.size) return false;
    this.state = { ...this.state, pending: pending.filter(item => !superseded.has(item.id)) };
    return true;
  }
  isOnline = () => this.deps.network.isOnline();
  snapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  pending = (dayId?: string) => this.state.pending.filter(entry => !dayId || entry.dayId === dayId);
  async reconcileServerLogs(server: readonly SetLog[]) {
    await this.ready;
    if (this.disposed) return;
    const retiredDrafts = this.pruneRecordedDrafts(server);
    if (this.pruneReceipts(server) || retiredDrafts) { await this.persist(); this.emit(); }
  }
  private pruneRecordedDrafts(server: readonly SetLog[] = []): boolean {
    const drafts = { ...this.state.drafts };
    for (const [id, draft] of Object.entries(drafts)) {
      const latest = this.state.pending.findLast(entry => entry.stableSetId === id) ?? this.state.confirmed[id];
      const recorded = latest ? !latest.remove : server.some(log =>
        log.student_id === this.userId && log.set_index === draft.setIndex && Boolean(log.is_warmup) === (draft.kind === 'warmup') &&
        (draft.kind === 'added'
          ? log.adhoc && log.exercise_id === draft.exercise.exercise_id && log.plan_day_id === draft.exercise.plan_day_id
          : log.plan_exercise_id === draft.exercise.id));
      if (recorded) delete drafts[id];
    }
    if (Object.keys(drafts).length === Object.keys(this.state.drafts ?? {}).length) return false;
    this.state = { ...this.state, drafts };
    return true;
  }
  private pruneReceipts(server: readonly SetLog[] = []): boolean {
    const cutoff = new Date(this.clock.now());
    cutoff.setDate(cutoff.getDate() - 14);
    const oldestDate = localDateText(cutoff);
    const pendingIds = new Set(this.state.pending.map(item => item.stableSetId));
    const confirmed = Object.fromEntries(Object.entries(this.state.confirmed).filter(([stableSetId, entry]) => {
      if (this.durableConfirmed && this.durableConfirmed[stableSetId] !== entry) return true;
      if (entry.log.logged_date < oldestDate) return false;
      if (entry.remove || pendingIds.has(stableSetId)) return true;
      return !server.some(log => sameSet(log, entry) && Date.parse(log.logged_at) >= Date.parse(entry.log.logged_at));
    }));
    if (Object.keys(confirmed).length === Object.keys(this.state.confirmed).length) return false;
    this.state = { ...this.state, confirmed };
    return true;
  }
  private emit() { this.listeners.forEach(listener => listener()); }
  private addingDrafts = false;
  private async writeSnapshot(snapshot: SetSyncSnapshot) {
    await this.deps.storage.setItem(this.key, JSON.stringify(snapshot));
    // UI notifications can precede a receipt write, or follow a failed one.
    // Only successful writes (including retries) can release video waiters.
    this.durableConfirmed = snapshot.confirmed;
    this.waiters.forEach(waiter => waiter.check());
  }
  private persist(): Promise<void> {
    // Every edit replaces the snapshot. A send waits on that exact write,
    // including when it is still in flight, without serializing it again.
    const snapshot = this.state;
    if (this.lastWrite?.snapshot === snapshot) return this.lastWrite.done;
    // Reserve the account queue slot now, before a subsequent login can read.
    // A staged batch has committed or failed by the time this slot runs.
    const behindBatch = this.addingDrafts;
    const done = this.writes.enqueue(() => this.writeSnapshot(behindBatch ? this.state : snapshot));
    this.lastWrite = { snapshot, done };
    void done.catch(() => { if (this.lastWrite?.done === done) this.lastWrite = undefined; });
    return done;
  }
  private update(entry: PendingSet) {
    this.state = { ...this.state, pending: this.state.pending.map(item => item.id === entry.id ? entry : item) };
    this.emit();
  }
  private retarget(request: SetLogUpsertRequest, previous?: PendingSet): SetLogUpsertRequest {
    if (!previous?.log.adhoc || !('plan_exercise_id' in request) || !previous.request || !('exercise_id' in previous.request)) return request;
    const { plan_exercise_id: _removed, ...fields } = request;
    return { ...fields, exercise_id: previous.exerciseId, plan_day_id: previous.dayId,
      logged_date: previous.loggedDate, set_index: previous.request.set_index };
  }
  async enqueue(input: SetWrite): Promise<SetLogUpsertResponse> {
    await this.ready;
    if (this.disposed) throw new Error('Set sync stopped');
    const previous = this.state.confirmed[input.stableSetId];
    // Once a removed prescription was converted, later edits retain its new identity.
    const request = this.retarget(input.request, previous);
    SetLogUpsertRequestSchema.parse(request);
    const log: SetLog = {
      id: previous && !previous.remove ? previous.log.id : `local:${input.stableSetId}`, student_id: this.userId,
      plan_exercise_id: 'plan_exercise_id' in request ? request.plan_exercise_id : null,
      plan_day_id: input.dayId, exercise_id: input.exerciseId, set_index: request.set_index,
      weight_kg: request.weight_kg, reps: request.reps, rpe: request.rpe ?? null, actual_rir: request.actual_rir ?? null,
      is_warmup: request.is_warmup ?? false, completed: request.completed, failed: request.failed ?? false, assumed: false, adhoc: 'exercise_id' in request,
      logged_date: input.loggedDate, logged_at: new Date(this.clock.now()).toISOString(),
    };
    const entry: PendingSet = { ...input, request, id: ++this.sequence, log, remove: false, status: 'pending', attempts: 0, retryAt: 0 };
    const pending = this.invalidSetIds.delete(entry.stableSetId) ? this.state.pending.filter(item =>
      item.stableSetId !== entry.stableSetId || !item.awaitingCorrection) : this.state.pending;
    this.state = { ...this.state, pending: [...pending, entry] };
    this.pruneRecordedDrafts(); this.emit();
    await this.persist(); this.kick();
    return { id: log.id, logged_at: log.logged_at };
  }
  /** Display provenance outlives acknowledged receipts and never enters an API request. */
  async rememberOriginalWeight(stableSetId: string, loggedDate: string, weightText: string, keep: 'first' | 'latest' = 'first') {
    await this.ready;
    const previous = this.state.originalWeights?.[stableSetId];
    if (
      this.disposed ||
      (previous?.loggedDate === loggedDate && (keep === 'first' || previous.weightText === weightText))
    )
      return;
    this.state = { ...this.state, originalWeights: { ...this.state.originalWeights, [stableSetId]: { weightText, loggedDate } } };
    this.emit(); await this.persist();
  }
  async saveDraftBatch(rows: readonly WorkoutSetDraft[], existing: readonly string[] = []) {
    await this.ready;
    if (this.disposed || this.addingDrafts) throw new Error('Set sync unavailable');
    const day = rows[0]?.exercise.plan_day_id;
    if (!day || rows.some(row => row.kind !== 'added' || row.exercise.plan_day_id !== day)) throw new Error('Invalid exercise batch');
    const additions = Object.fromEntries(rows.map(row => [row.stableSetId, row]));
    // Recording a later exercise first retires its empty draft. Keep order independently of server timestamps.
    const order = [...new Set([...existing, ...rows.map(row => row.exercise.exercise_id)])];
    const addedOrder = { ...this.state.addedOrder, [day]: order };
    const withBatch = (state: SetSyncSnapshot) => ({ ...state, addedOrder, drafts: { ...state.drafts, ...additions } });
    const snapshot = withBatch(this.state);
    this.addingDrafts = true;
    await this.writes.enqueue(async () => {
      try {
        await this.writeSnapshot(snapshot);
        this.state = withBatch(this.state);
      } finally {
        this.addingDrafts = false;
      }
      this.emit();
    });
  }
  async saveDraft(draft: WorkoutSetDraft) {
    await this.ready;
    if (this.disposed) throw new Error('Set sync stopped');
    this.state = { ...this.state, drafts: { ...this.state.drafts, [draft.stableSetId]: draft } };
    this.emit(); await this.persist();
  }
  async discardDraft(stableSetId: string) {
    await this.ready;
    if (this.disposed) throw new Error('Set sync stopped');
    const drafts = { ...this.state.drafts }; delete drafts[stableSetId];
    const originalWeights = { ...this.state.originalWeights }; delete originalWeights[stableSetId];
    this.state = { ...this.state, drafts, originalWeights }; this.emit(); await this.persist();
  }
  async remove(input: { stableSetId: string; dayId: string; log: SetLog }, mode: 'queued' | 'afterConfirmation' = 'queued') {
    await this.ready;
    if (this.disposed) throw new Error('Set sync stopped');
    if (this.invalidSetIds.has(input.stableSetId)) return 'syncing' as const;
    const entry: PendingSet = { ...input, exerciseId: input.log.exercise_id, loggedDate: input.log.logged_date,
      id: ++this.sequence, remove: true, status: 'pending', attempts: 0, retryAt: 0 };
    if (mode === 'afterConfirmation') {
      return this.sends.enqueue(async () => {
        if (this.disposed || this.deps.isActive?.() === false) throw new Error('Set sync stopped');
        if (isLocalSetId(entry.log.id) || this.pending().some(pending => pending.stableSetId === input.stableSetId)) return 'syncing' as const;
        await this.deps.send(entry, async () => {});
        if (this.disposed || this.deps.isActive?.() === false) throw new Error('Set sync stopped');
        this.state = { ...this.state, confirmed: { ...this.state.confirmed, [input.stableSetId]: entry } };
        this.emit(); await this.persist();
      });
    }
    const originalWeights = { ...this.state.originalWeights }; delete originalWeights[input.stableSetId];
    this.state = { ...this.state, pending: [...this.state.pending, entry], originalWeights }; this.emit();
    await this.persist(); this.kick();
  }
  async sendNow(dayId?: string, retryFailed = false) {
    await this.ready;
    if (this.disposed) return;
    this.pruneReceipts();
    this.priorityDay = dayId;
    let reset = false;
    const pending = this.state.pending.map(entry => {
      if ((dayId && entry.dayId !== dayId) || entry.awaitingCorrection) return entry;
      if (entry.status === 'failed' ? !retryFailed : !entry.retryAt) return entry;
      reset = true;
      return { ...entry, retryAt: 0, status: 'pending' as const };
    });
    if (reset) this.state = { ...this.state, pending };
    this.emit();
    void this.persist().then(() => this.kick()).catch(() => { /* Keep the outbox in memory; never send before a durable write. */ });
  }
  async waitForSet(stableSetId: string, signal?: AbortSignal): Promise<string> {
    if (!this.durableConfirmed) await this.ready;
    if (this.disposed || signal?.aborted) throw new Error('Set sync stopped');
    return new Promise((resolve, reject) => {
      const cleanup = () => { this.waiters.delete(waiter); signal?.removeEventListener('abort', stop); };
      const stop = () => { cleanup(); reject(new Error('Set sync stopped')); };
      const check = () => {
        if (this.state.pending.some(entry => entry.stableSetId === stableSetId)) return;
        const entry = this.state.confirmed[stableSetId];
        if (entry && !entry.remove && this.durableConfirmed?.[stableSetId] === entry) { cleanup(); resolve(entry.log.id); }
      };
      const waiter = { stop, check };
      this.waiters.add(waiter); signal?.addEventListener('abort', stop, { once: true }); check();
    });
  }
  private kick() {
    if (this.disposed || this.scheduled || !this.deps.network.isOnline() || this.deps.isActive?.() === false) return;
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.scheduled = true;
    void this.sends.enqueue(() => this.drain()).catch(() => {
      // Disk errors retain pending data and can be retried on the next wakeup.
    }).finally(() => { this.scheduled = false; });
  }
  private nextEntry() {
    const seen = new Set<string>();
    let first: PendingSet | undefined;
    for (const entry of this.state.pending) {
      if (seen.has(entry.stableSetId)) continue;
      seen.add(entry.stableSetId);
      if (entry.status === 'failed') continue;
      if (!this.priorityDay || entry.dayId === this.priorityDay) return entry;
      first ??= entry;
    }
    return first;
  }
  private async drain() {
    await this.ready;
    while (!this.disposed && this.deps.network.isOnline() && this.deps.isActive?.() !== false) {
      const entry = this.nextEntry();
      if (!entry) return;
      const delay = entry.retryAt - this.clock.now();
      if (delay > 0) { this.timer = this.clock.setTimeout(() => this.kick(), delay); return; }
      await this.persist();
      if (this.disposed || this.deps.isActive?.() === false) return;
      let sending = { ...entry };
      const confirmed = this.state.confirmed[entry.stableSetId];
      if (!entry.remove && entry.request) {
        const request = this.retarget(entry.request, confirmed);
        if (request !== entry.request) {
          if (this.disposed || this.deps.isActive?.() === false) throw new Error('Set sync stopped');
          sending = { ...sending, request, log: { ...sending.log, plan_exercise_id: null, adhoc: true, set_index: request.set_index } };
          this.update(sending); await this.persist();
        }
      }
      if (entry.remove && confirmed) sending = { ...sending, log: confirmed.log };
      try {
        const response = sending.remove && isLocalSetId(sending.log.id) ? undefined : await this.deps.send(sending, async request => {
          if (this.disposed || this.deps.isActive?.() === false) throw new Error('Set sync stopped');
          sending = { ...sending, request, log: { ...sending.log, plan_exercise_id: null, adhoc: true, set_index: request.set_index } };
          this.update(sending); await this.persist();
        });
        if (this.disposed || this.deps.isActive?.() === false) return;
        const saved = { ...sending, log: response ? { ...sending.log, ...response } : sending.log };
        this.state = { ...this.state, pending: this.state.pending.filter(item => item.id !== entry.id), confirmed: { ...this.state.confirmed, [entry.stableSetId]: saved } };
        await this.persist();
        if (saved.remove) this.deps.onRemoved?.(saved);
        else if (response && hasNewSetResult(setResultStatus(confirmed?.log), setResultStatus(saved.log))) {
          try { this.deps.onSaved?.(saved); } catch { /* The receipt is already durable. */ }
        }
        this.emit();
      } catch (error) {
        if (this.disposed || this.deps.isActive?.() === false) return;
        if (sending.remove && error instanceof ApiError && error.kind === 'backend' && error.status === 409 &&
          (error.code === 'SET_HAS_COACH_FEEDBACK' || error.code === 'SET_HAS_ATTACHMENT' || error.code === 'SET_NOT_STUDENT_ADDED')) {
          // A refused DELETE proves the row survived. Preserve newer edits and bridge stale GETs.
          const restored = confirmed ?? { ...sending, remove: false };
          this.state = { ...this.state, pending: this.state.pending.filter(item => item.id !== entry.id),
            confirmed: { ...this.state.confirmed, [entry.stableSetId]: restored } };
          await this.persist();
          if (this.disposed || this.deps.isActive?.() === false) return;
          this.emit();
          this.deps.onRemovalRejected?.(error);
          continue;
        }
        const status = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : 0;
        const failed = status >= 400 && status < 500 && status !== 408 && status !== 429;
        const attempts = entry.attempts + 1;
        this.update({ ...sending, status: failed ? 'failed' : 'pending', attempts, retryAt: this.clock.now() + Math.min(60_000, 1000 * 2 ** Math.min(attempts - 1, 6)) });
        await this.persist();
      }
    }
  }
  dispose() { this.disposed = true; this.waiters.forEach(waiter => waiter.stop()); this.unsubscribe(); if (this.timer) this.clock.clearTimeout(this.timer); }
}
