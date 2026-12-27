import { dayRange } from '@/domain/plan/workout-date-policy';
import { Alert } from 'react-native';
import { t } from '@/i18n';
import { Storage, type Disk } from './storage';
import { createStore } from 'zustand/vanilla';
import { uuid } from 'expo-modules-core';
import { selfApi, type Mode, type Day, type PrEntry } from '@/api/domains/self-train';
import { checked, edit, finish, foreground, reopen, type Action, type Workout } from './engine';
import { coachedHistory, newest, manualEntry } from './history';
import { accept, initial, local, profile, sendWorkout, type State } from './sync';
import { workoutDate } from './calculations';

export const DAY_LIMIT = 50;
const lists = new WeakMap<State['workouts'], { coached: Workout[]; list: Workout[]; training: Workout[] }>();
function indexed(s: State) {
  const cached = lists.get(s.workouts);
  if (cached && cached.coached === s.coached) return cached;
  const list = [...Object.values(s.workouts), ...s.coached].sort(newest);
  const value = { coached: s.coached, list, training: list };
  lists.set(s.workouts, value);
  return value;
}
export function history(s: State) {
  return indexed(s).list;
}
// Reflections don't affect set comparisons on the review screen.
export function trainingHistory(s: State) {
  return indexed(s).training;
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
  return {
    ...s,
    active: null,
    deleted: { ...s.deleted, [w.id]: w.revision + 1 },
    pending: { ...s.pending, [w.id]: w.revision + 1 },
  };
}

function expireDrafts(s: State, now: number) {
  const date = workoutDate(new Date(now));
  if (!Object.values(s.drafts).some((d) => d.date !== date)) return s;
  return { ...s, drafts: Object.fromEntries(Object.entries(s.drafts).filter(([, d]) => d.date === date)) };
}
export type Target = { workoutId: string; exerciseId: string; key?: number };
const closing = new Map<string, Promise<void>>();
export class SelfStore {
  private state = createStore<State>(() => initial());
  snapshot = this.state.getState;
  subscribe = this.state.subscribe;
  private storage: Storage;
  private timer?: ReturnType<typeof setTimeout>;
  private expiry?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private unreadable = false;
  private backoff = 1000;
  private sending?: Promise<void>;
  private pulling?: Promise<void>;
  private chain: Promise<void>;
  private generation = 0;
  private version = 0;
  private changes = new Map<string, number>();
  private mergeProfile(s: State, p: Awaited<ReturnType<typeof selfApi.state>>, since: number) {
    const merge = <T extends { id: string }>(kind: string, incoming: T[], local: T[]) => {
      const changed = (item: T) => (this.changes.get(kind + item.id) ?? 0) > since;
      return incoming.filter((item) => !changed(item)).concat(local.filter(changed));
    };
    return profile(s, {
      ...p,
      days: merge('day', p.days, s.days),
      pr_entries: merge('pr', p.pr_entries, s.entries),
    });
  }
  readonly ready: Promise<void>;
  constructor(
    readonly owner: string,
    disk: Disk,
    private api = selfApi,
    private seed?: State,
    private valid = () => true,
  ) {
    this.storage = new Storage('self.140.v2.' + owner, disk, !!seed);
    this.chain = this.ready = Promise.resolve(closing.get(owner))
      .then(() => this.storage.read())
      .then((s) => {
        this.state.setState({ ...(!s.ready && seed ? seed : s), ready: true }, true);
        this.scheduleExpiry(this.snapshot());
        if (pendingCount(this.snapshot())) this.schedule(0);
      })
      .catch(() => {
        // A failed read is not an empty store. Leave the original data intact for next launch.
        this.unreadable = true;
        Alert.alert(t('training.restRing.saveError'));
        this.state.setState({ ...initial(), ready: true }, true);
      });
  }
  private alive() {
    return !this.stopped && !this.unreadable && this.valid();
  }
  settled() {
    return this.chain;
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    const pending = this.chain;
    closing.set(this.owner, pending);
    void pending.then(() => {
      if (closing.get(this.owner) === pending) closing.delete(this.owner);
    });
    clearTimeout(this.expiry);
    clearTimeout(this.timer);
  }
  private scheduleExpiry(s: State) {
    clearTimeout(this.expiry);
    if (!this.alive() || !Object.keys(s.drafts).length) return;
    const end = dayRange(workoutDate()).end.getTime();
    this.expiry = setTimeout(
      () => void this.commit((current) => expireDrafts(current, Date.now())),
      Math.max(1, end - Date.now()),
    );
  }
  // UI commands stop on a failed disk commit. Network acknowledgments must still
  // throw so the drain backs off instead of looping on an uncommitted request.
  private commit(change: (s: State) => State, send = false) {
    return this.update(change, send).then(
      () => this.alive(),
      () => false,
    );
  }
  private update(change: (s: State) => State, send = false) {
    if (!this.alive()) return Promise.resolve();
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
      try {
        await this.storage.write(s, next);
      } catch (error) {
        Alert.alert(t('training.restRing.saveError'));
        throw error;
      }
      for (const [kind, field] of [
        ['day', 'daysPending'],
        ['pr', 'prPending'],
      ] as const) {
        if (s[field] === next[field]) continue;
        for (const id of new Set([...Object.keys(s[field]), ...Object.keys(next[field])]))
          if (s[field][id] !== next[field][id]) this.changes.set(kind + id, ++this.version);
      }
      this.state.setState(next, true);
      if (next.drafts !== s.drafts) this.scheduleExpiry(next);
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
    if (!(await this.commit((s) => ({ ...s, mode, choice: false, modePending: true })))) return;
    void this.flush();
    if (mode === 'self' && !this.seed) void this.refreshData().catch(() => undefined);
  }
  async refreshMode() {
    if (this.seed || !this.alive()) return;
    const generation = this.generation;
    try {
      const since = this.version;
      const p = await this.api.state();
      await this.update((s) =>
        generation !== this.generation || s.modePending ? s : this.mergeProfile(s, p, since),
      );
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
    await Promise.allSettled([this.pull(), this.loadCatalog(true), this.logsRequest]);
  }
  async refresh(reason: 'foreground' | 'network' | 'pull' = 'pull') {
    await this.ready;
    const at = Date.now();
    if (reason === 'foreground') await this.reconcile(at);
    void this.flush();
    const previous = this.snapshot().mode;
    await this.refreshMode();
    if (this.snapshot().mode === 'self') {
      await this.refreshData(reason !== 'pull' && previous === 'self');
      if (reason === 'foreground') await this.reconcile(at);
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
          const since = this.version;
          const p = await this.api.mode(s.mode);
          this.generation++;
          await this.update((n) =>
            n.mode !== s.mode ? n : this.mergeProfile({ ...n, modePending: false }, p, since),
          );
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
        const limit = kind === 'daysPending' && (error as { code?: string })?.code === 'SELF_DAY_LIMIT';
        if (limit || status === 400 || status === 404 || status === 422) {
          this.rejected.set(key, payload);
          continue;
        }
        this.schedule(this.backoff);
        this.backoff = Math.min(60000, this.backoff * 2);
        return;
      }
    }
  }
  async switchWorkout(target: Workout | string, now = Date.now()) {
    let change: { previous: Workout | null; next: Workout } | undefined;
    const saved = await this.commit((s) => {
      if (s.active && checked(s.active).length) return s;
      let next: Workout;
      if (typeof target === 'string') {
        const w = s.workouts[target];
        if (!w?.finished_at || w.workout_date !== workoutDate(new Date(now))) return s;
        next = reopen(w, now, s.drafts[target]?.exercises);
      } else next = target;
      change = { previous: s.active, next };
      return save(discard(s), next);
    }, true);
    return saved ? change : undefined;
  }
  async replace(w: Workout) {
    return !!(await this.switchWorkout(w));
  }
  async continue(id: string, now = Date.now()) {
    return !!(await this.switchWorkout(id, now));
  }
  undoSwitch(next: Workout, draft: Workout) {
    return this.update((s) => {
      if (s.active?.id !== next.id || (next.original ? s.active !== next : checked(s.active).length > 0))
        return s;
      return save(discard(s), { ...draft, revision: draft.revision + 2 });
    }, true);
  }
  act(a: Action, now = Date.now()) {
    return this.update((s) => (s.active ? save(s, edit(s.active, a, now)) : s), true);
  }
  async apply(target: Target, action: (i: number, j: number, w: Workout) => Action | undefined) {
    let result: { before: Workout; after: Workout; i: number; j: number } | undefined;
    const saved = await this.commit((s) => {
      const w = s.active;
      if (!w || w.id !== target.workoutId) return s;
      const i = w.exercises.findIndex((e) => e.exercise_id === target.exerciseId);
      if (i < 0) return s;
      const j = w.exercises[i].sets.findIndex((row) => row.key === target.key);
      if (target.key !== undefined && j < 0) return s;
      const a = action(i, j, w);
      const after = a ? edit(w, a, Date.now()) : w;
      result = { before: w, after, i, j };
      return after === w ? s : save(s, after);
    }, true);
    return saved ? result : undefined;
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
  private restore(before: Workout, priorDraft?: State['drafts'][string]) {
    return this.commit((s) => {
      const current = local(s, before.id);
      if (!current || (s.active && s.active.id !== before.id)) return s;
      const drafts = { ...s.drafts };
      delete drafts[before.id];
      if (priorDraft?.date === workoutDate()) drafts[before.id] = priorDraft;
      return save({ ...s, drafts }, { ...before, revision: current.revision + 1 });
    }, true);
  }
  async complete(now = Date.now(), always?: boolean) {
    let result: (ReturnType<typeof finish> & { before: Workout; undo: () => Promise<boolean> }) | undefined;
    const saved = await this.commit((s) => {
      if (!s.active) return s;
      const before = s.active;
      const previous = s.drafts[before.id];
      result = { ...finish(before, now), before, undo: () => this.restore(before, previous) };
      if (!('workout' in result)) return s;
      const { workout, draft } = result;
      const drafts = { ...s.drafts };
      delete drafts[workout.id];
      if (
        workout.workout_date === workoutDate(new Date(now)) &&
        draft.some((e) => !e.sets.length || e.sets.some((r) => !r.completed_at))
      )
        drafts[workout.id] = { date: workout.workout_date, exercises: draft };
      return save({ ...s, drafts, always: always ?? s.always }, workout);
    });
    if (!saved) return;
    void this.flush();
    return result;
  }
  reconcile(now = Date.now()) {
    return this.update((s) => {
      s = expireDrafts(s, now);
      if (!s.active) return s;
      const w = foreground(s.active, now);
      return w === s.active ? s : w ? save(s, w) : discard(s);
    }, true);
  }
  discard() {
    return this.commit(discard, true);
  }
  setAlways(always: boolean) {
    return this.update((s) => ({ ...s, always }));
  }
  reflect(id: string, field: keyof NonNullable<Workout['reflection']>, value: string) {
    return this.update((s) => {
      if (!s.workouts[id]) return s;
      const workout = edit(s.workouts[id], { type: 'reflection', field, value }, Date.now());
      const next = save(s, workout);
      const cached = lists.get(s.workouts);
      if (cached && cached.coached === s.coached)
        lists.set(next.workouts, {
          ...cached,
          list: cached.list.map((item) => (item.id === id ? workout : item)),
        });
      return next;
    }, true);
  }
  setDay(id: string, day: Day | null) {
    return this.commit(
      (s) =>
        day && s.days.length >= DAY_LIMIT && !s.days.some((d) => d.id === id)
          ? s
          : {
              ...s,
              days: s.days
                .filter((d) => d.id !== id)
                .concat(day ? [day] : [])
                .sort((a, b) => a.position - b.position),
              daysPending: { ...s.daysPending, [id]: day },
            },
      true,
    ).then((saved) => saved && (!day || this.snapshot().days.some((d) => d.id === id)));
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
