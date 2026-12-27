import { createStore } from 'zustand/vanilla';
import { uuid } from 'expo-modules-core';
import { selfApi, type Mode, type Day, type PrEntry } from '@/api/domains/self-train';
import { checked, edit, finish, foreground, reopen, type Action, type Workout } from './engine';
import { coachedHistory, newest, manualEntry } from './history';
import { accept, initial, local, profile, sendWorkout, Storage, type Disk, type State } from './sync';
import { workoutDate } from './calculations';

export function history(s: State) {
  return [...Object.values(s.workouts), ...s.coached].sort(newest);
}
export function pendingCount(s: State) {
  return (
    Object.keys(s.pending).length +
    Object.keys(s.daysPending).length +
    Object.keys(s.prPending).length +
    Number(s.modePending)
  );
}
function save(s: State, w: Workout): State {
  const pending = { ...s.pending, [w.id]: w.revision };
  if (w.finished_at)
    return {
      ...s,
      active: s.active?.id === w.id ? null : s.active,
      workouts: { ...s.workouts, [w.id]: w },
      pending,
    };
  const workouts = s.workouts[w.id] ? { ...s.workouts } : s.workouts;
  if (workouts[w.id]) delete workouts[w.id];
  return { ...s, active: w, pending, workouts };
}
function discard(s: State) {
  const w = s.active;
  if (!w) return s;
  if (w.original) return save(s, { ...w.original, revision: w.revision + 1 });
  return { ...s, active: null, pending: { ...s.pending, [w.id]: w.revision + 1 } };
}

export class SelfStore {
  private state = createStore<State>(() => initial());
  snapshot = this.state.getState;
  subscribe = this.state.subscribe;
  private storage: Storage;
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private unreadable = false;
  private backoff = 1000;
  private sending?: Promise<void>;
  private pulling?: Promise<void>;
  private chain: Promise<void>;
  private generation = 0;
  readonly ready: Promise<void>;
  constructor(
    readonly owner: string,
    disk: Disk,
    private api = selfApi,
    private seed?: State,
    private valid = () => true,
  ) {
    this.storage = new Storage('self.140.' + owner, disk);
    this.chain = this.ready = this.storage
      .read()
      .then((s) => {
        this.state.setState({ ...(!s.ready && seed ? seed : s), ready: true }, true);
        if (pendingCount(this.snapshot())) this.schedule(0);
      })
      .catch(() => {
        // A failed read is not an empty store. Leave the original data intact for next launch.
        this.unreadable = true;
        this.state.setState({ ...initial(), ready: true }, true);
      });
  }
  private alive() {
    return !this.stopped && !this.unreadable && this.valid();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
  private update(change: (s: State) => State, send = false) {
    const task = this.chain.then(async () => {
      if (this.unreadable) return;
      const s = this.snapshot();
      const next = change(s);
      if (s === next) return;
      if (this.seed) {
        next.modePending = false;
        next.pending = {};
        next.prPending = {};
        next.daysPending = {};
      }
      await this.storage.write(s, next);
      this.state.setState(next, true);
      if (send && pendingCount(next)) this.schedule(1000);
    });
    this.chain = task.catch(() => undefined);
    return task;
  }
  private schedule(ms: number) {
    if (!this.alive() || this.seed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }
  async choose(mode: Mode) {
    this.generation++;
    await this.update((s) => ({ ...s, mode, choice: false, modePending: true }));
    void this.flush();
    if (mode === 'self' && !this.seed)
      void this.refreshData()
        .then(() => this.reconcile())
        .catch(() => undefined);
  }
  async refreshMode() {
    if (this.seed || !this.alive()) return;
    const generation = this.generation;
    try {
      const p = await this.api.state();
      await this.update((s) => (generation !== this.generation || s.modePending ? s : profile(s, p)));
    } catch (error) {
      if ((error as { status?: number }).status === 404)
        await this.update((s) => ({
          ...s,
          mode: 'coached',
          choice: false,
          modePending: false,
          available: false,
        }));
    }
  }
  private catalogRequest?: Promise<void>;
  private catalogFailed = false;
  private logsRequest?: Promise<void>;
  private lastLogsAt = -Infinity;

  loadCatalog(retry = false) {
    if (this.seed || !this.alive()) return Promise.resolve();
    if (!this.catalogRequest || (retry && this.catalogFailed)) {
      this.catalogFailed = false;
      this.catalogRequest = this.api
        .catalog()
        .then(({ exercises }) =>
          this.update((s) => ({
            ...s,
            catalog: { ...s.catalog, ...Object.fromEntries(exercises.map((e) => [e.id, e])) },
          })),
        )
        .catch((error) => {
          this.catalogFailed = true;
          throw error;
        });
    }
    return this.catalogRequest;
  }
  async refreshData(foreground = false) {
    if (this.seed || !this.alive()) return;
    if (!this.logsRequest && (!foreground || Date.now() - this.lastLogsAt >= 600000)) {
      this.lastLogsAt = Date.now();
      this.logsRequest = this.api
        .logs(this.owner)
        .then(({ logs }) => this.update((s) => ({ ...s, coached: coachedHistory(logs) })))
        .finally(() => {
          this.logsRequest = undefined;
        });
    }
    await Promise.allSettled([this.pull(), this.loadCatalog(), this.logsRequest]);
  }
  async refresh(reason: 'foreground' | 'pull' = 'pull') {
    await this.ready;
    await this.reconcile();
    void this.flush();
    const previous = this.snapshot().mode;
    await this.refreshMode();
    if (this.snapshot().mode === 'self') {
      await this.refreshData(reason === 'foreground' && previous === 'self');
      await this.reconcile();
    }
  }
  pull() {
    if (!this.pulling)
      this.pulling = this.pages().finally(() => {
        this.pulling = undefined;
      });
    return this.pulling;
  }
  private async pages() {
    while (this.alive() && !this.seed) {
      const cursor = this.snapshot().cursor;
      const page = await this.api.workouts(cursor);
      await this.update((s) => ({ ...page.workouts.reduce((n, w) => accept(n, w), s), cursor: page.next }));
      if (!page.has_more || page.next <= cursor) return;
    }
  }
  flush() {
    clearTimeout(this.timer);
    if (!this.sending)
      this.sending = this.drain().finally(() => {
        this.sending = undefined;
      });
    return this.sending;
  }
  // Only the rejected payload is parked, never its replacement. Do not persist across launches.
  private rejected = new Map<string, unknown>();
  private nextRequest(s: State) {
    if (s.modePending && this.rejected.get('mode') !== s.mode)
      return { kind: 'mode', id: '', key: 'mode', payload: s.mode } as const;
    for (const kind of ['pending', 'daysPending', 'prPending'] as const) {
      for (const id of Object.keys(s[kind])) {
        const key = kind + ':' + id;
        const payload = s[kind][id];
        if (this.rejected.get(key) !== payload) return { kind, id, key, payload };
      }
    }
  }
  private async drain() {
    await this.chain;
    while (this.alive() && !this.seed) {
      const s = this.snapshot();
      const task = this.nextRequest(s);
      if (!task) return;
      const { kind, id, key, payload } = task;
      try {
        if (kind === 'mode') {
          const p = await this.api.mode(s.mode);
          this.generation++;
          await this.update((n) => (n.mode !== s.mode ? n : profile({ ...n, modePending: false }, p)));
        } else if (kind === 'pending') {
          const ack = await sendWorkout(this.api, s, id);
          await this.update(ack);
        } else if (kind === 'daysPending') {
          const d = s.daysPending[id];
          if (d) await this.api.day(d);
          else await this.api.removeDay(id);
          await this.update((n) => {
            const daysPending = { ...n.daysPending };
            if (daysPending[id] === d) delete daysPending[id];
            return { ...n, daysPending };
          });
        } else {
          const p = s.prPending[id];
          await this.api.pr(p);
          await this.update((n) => {
            const prPending = { ...n.prPending };
            if (prPending[id] === p) delete prPending[id];
            return { ...n, prPending };
          });
        }
        this.rejected.delete(key);
        this.backoff = 1000;
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (status === 400 || status === 404 || status === 422) {
          this.rejected.set(key, payload);
          continue;
        }
        this.schedule(this.backoff);
        this.backoff = Math.min(60000, this.backoff * 2);
        return;
      }
    }
  }
  async replace(w: Workout, undo = false) {
    let ok = false;
    await this.update((s) => {
      if (s.active && checked(s.active).length) return s;
      ok = true;
      return save(discard(s), undo ? { ...w, revision: w.revision + 2 } : w);
    }, true);
    return ok;
  }
  async continue(id: string, now = Date.now()) {
    const w = this.snapshot().workouts[id];
    return !!w && w.workout_date === workoutDate(new Date(now)) && this.replace(reopen(w, now));
  }
  undoContinue(continued: Workout, draft: Workout) {
    return this.update((s) => {
      if (s.active !== continued || !continued.original) return s;
      return save(discard(s), { ...draft, revision: draft.revision + 2 });
    }, true);
  }
  act(a: Action, now = Date.now()) {
    return this.update((s) => (s.active ? save(s, edit(s.active, a, now)) : s), true);
  }
  undoRemoval(before: Workout, i: number, j?: number) {
    return this.update((s) => {
      const w = s.active;
      if (!w || w.id !== before.id) return s;
      const exercises = [...w.exercises];
      const removed = before.exercises[i];
      const index = exercises.findIndex((e) => e.exercise_id === removed.exercise_id);
      if (j === undefined) {
        if (index >= 0 || exercises.length >= 30) return s;
        exercises.splice(i, 0, removed);
      } else {
        if (index < 0) return s;
        const move = exercises[index];
        if (move.sets.length >= 50 || move.sets.some((row) => row.key === removed.sets[j].key)) return s;
        const sets = [...move.sets];
        sets.splice(j, 0, removed.sets[j]);
        exercises[index] = { ...move, sets };
      }
      return save(s, { ...w, exercises, revision: w.revision + 1 });
    }, true);
  }
  restore(before: Workout) {
    return this.update((s) => {
      const current = local(s, before.id);
      if (!current || (s.active && s.active.id !== before.id)) return s;
      return save(s, { ...before, revision: current.revision + 1 });
    }, true);
  }
  async complete(now = Date.now(), always?: boolean) {
    let result: ReturnType<typeof finish> | undefined;
    await this.update((s) => {
      if (!s.active) return s;
      result = finish(s.active, now);
      return 'workout' in result ? save({ ...s, always: always ?? s.always }, result.workout) : s;
    });
    void this.flush();
    return result as ReturnType<typeof finish> | undefined;
  }
  reconcile(now = Date.now()) {
    return this.update((s) => {
      if (!s.active) return s;
      const w = foreground(s.active, now);
      return w === s.active ? s : w ? save(s, w) : discard(s);
    }, true);
  }
  discard() {
    return this.update(discard, true);
  }
  setAlways(always: boolean) {
    return this.update((s) => ({ ...s, always }));
  }
  reflect(id: string, field: keyof NonNullable<Workout['reflection']>, value: string) {
    return this.update(
      (s) =>
        s.workouts[id] ? save(s, edit(s.workouts[id], { type: 'reflection', field, value }, Date.now())) : s,
      true,
    );
  }
  setDay(id: string, day: Day | null) {
    return this.update(
      (s) => ({
        ...s,
        days: s.days
          .filter((d) => d.id !== id)
          .concat(day ? [day] : [])
          .sort((a, b) => a.position - b.position),
        daysPending: { ...s.daysPending, [id]: day },
      }),
      true,
    );
  }
  setPR(lift: PrEntry['lift'], kg: number, at = new Date()) {
    return this.update((s) => {
      const entry = manualEntry(s.entries, history(s), lift, kg, at.toISOString(), uuid.v4());
      return {
        ...s,
        entries: [...s.entries.filter((p) => p.id !== entry.id), entry],
        prPending: { ...s.prPending, [entry.id]: entry },
      };
    }, true);
  }
}
