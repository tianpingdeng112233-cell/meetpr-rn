import type { CompletionBody } from '@/api/domains/plans';
import type { completionVideoSummary } from '../video-upload/completion-delivery';
import { ApiError } from '@/api/client';
import { SerialTaskQueue } from '../serial-task-queue';
import { storageQueue, systemClock, type SetSyncQueue, type SyncClock, type SyncStorage } from './queue';

export type CompletionConditions = { setsSynchronized: boolean; videosDelivered: boolean };
export type VideoCompletionContext = { sets: { stableSetId: string; setLogId?: string | null }[]; exerciseIds: string[] };
export type VideoCompletionIntent = VideoCompletionContext & { heldAt: number; timedOut?: boolean };
export type FinishMode = 'all' | 'later';
type GateDay = {
  mode?: FinishMode;
  completed: boolean;
  released: boolean;
  video?: VideoCompletionIntent;
  heldOffline?: boolean;
  body?: CompletionBody;
  fillSetIds?: string[];
  startedAt?: string;
  // Pre-121 outboxes may contain a dated request or its acknowledged receipt.
  actualDate?: string;
  receipt?: { actualDate: string | null };
};
type CompletionVideos = {
  summary(dayId: string, context: VideoCompletionContext): ReturnType<typeof completionVideoSummary>;
  delivered(dayId: string, count: number): Promise<void>;
};

/** Shared with 101: only this durable gate may issue the completion request. */
export class CompletionGate {
  readonly ready: Promise<void>;
  private days: Record<string, GateDay> = {};
  private serial = new SerialTaskQueue();
  private writes: SerialTaskQueue;
  private disposed = false;
  private key: string;
  private publishedDays: Readonly<Record<string, GateDay>> = {};
  private listeners = new Set<() => void>();
  private rejections = new Map<string, unknown>();
  snapshot = () => this.publishedDays;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit() {
    // A prepared hold must not suppress automatic completion or undo.
    this.publishedDays = Object.fromEntries(Object.entries(this.days).filter(([, day]) => day.released));
    this.listeners.forEach(fn => fn());
  }
  videoIntent(dayId: string) { return this.days[dayId]?.released ? this.days[dayId].video : undefined; }
  constructor(userId: string, private storage: SyncStorage, private complete: (dayId: string, body?: CompletionBody) => Promise<unknown>, private videos?: CompletionVideos, private clock: SyncClock = systemClock) {
    this.key = `training.completion-gate.v1.${userId}`;
    this.writes = storageQueue(storage, this.key);
    this.ready = this.writes.enqueue(async () => {
      const raw = await storage.getItem(this.key);
      if (!raw) return;
      const stored: Record<string, GateDay> = JSON.parse(raw);
      // The fill body is prepared before online sync. Only release authorizes completion.
      this.days = Object.fromEntries(Object.entries(stored).filter(([, day]) => !day.completed));
      this.emit();
      if (Object.keys(this.days).length !== Object.keys(stored).length) {
        await storage.setItem(this.key, JSON.stringify(this.days));
      }
    });
  }
  dispose() { this.disposed = true; }
  /** Released with no video intent: only the completion request is waiting (offline). */
  awaitingNetwork(dayId: string) { const day = this.days[dayId]; return Boolean(day?.released && !day.completed && !day.video && day.heldOffline); }
  async holdForNetwork(dayId: string) {
    await this.ready;
    return this.serial.enqueue(async () => {
      if (this.disposed || !this.days[dayId]) return;
      this.days[dayId] = { ...this.days[dayId], heldOffline: true }; await this.persist();
    });
  }
  intent(dayId: string) { return this.publishedDays[dayId]; }
  // A sync failure can leave an unreleased hold. Never expose it as a completed day.
  retryMode(dayId: string) { return this.days[dayId]?.mode; }
  pendingDays() { return Object.keys(this.days).filter(day => this.days[day].released && !this.days[day].completed); }
  async arm(dayId: string, video?: VideoCompletionIntent, body?: CompletionBody, immediate = false, mode?: FinishMode, fillSetIds?: string[]) {
    await this.ready;
    return this.serial.enqueue(async () => {
      if (this.disposed) return;
      this.rejections.delete(dayId);
      const day = this.days[dayId];
      if (!day?.released) {
        this.days[dayId] = {
          completed: false, released: immediate, mode, body: mode === 'later' ? undefined : body, video,
          fillSetIds: mode === 'later' ? undefined : fillSetIds,
          startedAt: mode || body || immediate ? new Date(this.clock.now()).toISOString() : undefined,
        };
        try { await this.persist(); }
        catch (error) {
          if (day) this.days[dayId] = day;
          else delete this.days[dayId];
          this.emit();
          throw error;
        }
        return !day;
      } else if (video && !day.video) {
        this.days[dayId] = { ...day, video };
        await this.persist();
      }
      return false;
    });
  }
  async release(dayId: string) {
    await this.ready;
    return this.serial.enqueue(async () => {
      if (this.disposed) return;
      if (this.days[dayId]) { this.days[dayId] = { ...this.days[dayId], released: true }; await this.persist(); }
    });
  }
  async forget(dayId: string) {
    await this.ready;
    return this.serial.enqueue(async () => { if (this.disposed) return; delete this.days[dayId]; await this.persist(); });
  }
  async updateConditions(dayId: string, conditions: CompletionConditions): Promise<void> {
    await this.ready;
    return this.serial.enqueue(async () => {
      const day = this.days[dayId];
      // The background queue may already have received the rejection before the screen's own check.
      if (!day && this.rejections.has(dayId)) throw this.rejections.get(dayId);
      if (this.disposed || !day || !day.released || day.completed) return;
      const summary = day.video && this.videos?.summary(dayId, day.video);
      if (!day.receipt) {
        if (!conditions.setsSynchronized || !conditions.videosDelivered || (summary && !summary.delivered)) return;
        try {
          const body = day.body ?? (day.actualDate ? { actual_completion_date: day.actualDate } : undefined);
          if (body) await this.complete(dayId, body);
          else await this.complete(dayId);
        } catch (error) {
          if (error instanceof ApiError && error.kind === 'backend' && error.status !== undefined
              && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status)) {
            this.rejections.set(dayId, error);
            delete this.days[dayId]; await this.persist();
          }
          throw error;
        }
      }
      if (this.disposed) return;
      delete this.days[dayId];

      await this.persist();
      // A day held only for the network still tells the student it finished.
      if (summary || day.heldOffline) await this.videos?.delivered(dayId, summary?.total ?? 0).catch(() => {});
    });
  }
  async updateVideoContext(dayId: string, context: VideoCompletionContext) {
    await this.ready;
    return this.serial.enqueue(async () => {
      const day = this.days[dayId];
      if (this.disposed || !day?.video || JSON.stringify({ sets: day.video.sets, exerciseIds: day.video.exerciseIds }) === JSON.stringify(context)) return;
      day.video = { ...day.video, ...context }; await this.persist();
    });
  }
  private persist() {
    this.emit();
    const value = JSON.stringify(this.days);
    return this.writes.enqueue(() => this.storage.setItem(this.key, value));
  }
}

export type SetCompletionState = 'idle' | 'syncing' | 'failed' | 'reward';
export class SetCompletionCoordinator {
  private state: SetCompletionState = 'idle';
  private listeners = new Set<() => void>();
  private generation = 0;
  private preparingVideos = false;
  private timer?: ReturnType<typeof setTimeout>;
  private unsubscribe?: () => void;
  constructor(private queue: SetSyncQueue, private gate: CompletionGate, private callbacks: {
    reward: (dayId: string) => void; prepareVideos?: () => Promise<void>; videosDelivered: (dayId: string, context?: VideoCompletionContext) => boolean; error?: (error: unknown) => void;
  }, private clock: SyncClock = systemClock) {}
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private set(state: SetCompletionState) { this.state = state; this.listeners.forEach(fn => fn()); }
  private clear() { if (this.timer) this.clock.clearTimeout(this.timer); this.unsubscribe?.(); this.unsubscribe = undefined; }
  reset() { this.generation++; this.clear(); this.set('idle'); }
  async begin(dayId: string, retry = false, context?: VideoCompletionContext, body?: CompletionBody, immediate = false, onFirstPersisted?: () => void, mode?: FinishMode) {
    if (this.preparingVideos || this.state === 'syncing' || this.state === 'reward') return;
    const generation = ++this.generation;
    const heldAt = this.clock.now();
    this.preparingVideos = true;
    try { await this.queue.ready; await this.callbacks.prepareVideos?.(); }
    catch (error) { if (generation === this.generation) this.callbacks.error?.(error); return; }
    finally { this.preparingVideos = false; }
    // A last-set result still completes its day if the screen left during video preparation.
    if (generation !== this.generation && !immediate) return;
    const video = context && !this.callbacks.videosDelivered(dayId, context) ? { ...context, heldAt } : undefined;
    const localCompletion = immediate || !this.queue.isOnline();
    // intent() deliberately hides prepared, unreleased days. Only arm's serialized
    // write can tell a first durable hold apart from a retry of that same hold.
    const first = await this.gate.arm(dayId, video, body, localCompletion, retry ? this.gate.retryMode(dayId) ?? mode : mode,
      body?.fill_remaining ? context?.sets.map(set => set.stableSetId) : undefined);
    if (first && generation === this.generation) {
      try { onFirstPersisted?.(); } catch { /* An observer never blocks completion. */ }
    }
    // Leaving only dismisses the UI for a last-set finish. The released gate still needs a sync attempt.
    if (generation !== this.generation && !immediate) return;
    const reward = async () => {
      if (generation === this.generation) {
        this.clear();
        this.set('reward'); this.callbacks.reward(dayId);
      }
      try {
        if (!localCompletion) await this.gate.release(dayId);
        await this.gate.updateConditions(dayId, { setsSynchronized: this.queue.pending(dayId).length === 0, videosDelivered: this.callbacks.videosDelivered(dayId, context) });
      } catch (error) {
        if (isConnectivityFailure(error)) { await this.gate.holdForNetwork(dayId).catch(() => {}); return; }
        await this.gate.forget(dayId);
        this.callbacks.error?.(error); this.set('idle');
      }
    };
    if (localCompletion) { await reward(); return; }
    if (!this.queue.pending(dayId).length) { await reward(); return; }
    if (!retry && this.queue.pending(dayId).some(entry => entry.status === 'failed')) { this.set('failed'); return; }
    this.set('syncing');
    await this.queue.sendNow(dayId, retry);
    if (generation !== this.generation) return;
    let finishing = false;
    const check = () => {
      if (generation !== this.generation || this.state !== 'syncing' || finishing) return;
      if (this.queue.pending(dayId).some(entry => entry.status === 'failed')) { this.clear(); this.set('failed'); return; }
      if (!this.queue.pending(dayId).length) { finishing = true; void reward().catch(error => { this.clear(); this.set('failed'); this.callbacks.error?.(error); }); }
    };
    this.unsubscribe = this.queue.subscribe(check);
    this.timer = this.clock.setTimeout(() => { this.clear(); this.set('failed'); }, 20_000);
    check();
  }
}

export function isConnectivityFailure(error: unknown): boolean {
  return (error instanceof ApiError && error.kind === 'network') || (error instanceof TypeError && /network/i.test(error.message));
}
