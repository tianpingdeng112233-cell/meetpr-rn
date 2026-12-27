import { dayRange } from '@/domain/plan/workout-date-policy';
import { Alert } from 'react-native';
import { t } from '@/i18n';
import { Storage, type Disk } from './storage';
import { createStore } from 'zustand/vanilla';
import { uuid } from 'expo-modules-core';
import { selfApi, type Mode, type Day, type PrEntry } from '@/api/domains/self-train';
import {
  checked,
  completionDraft,
  hasUncheckedWorking,
  edit,
  finish,
  foreground,
  reopen,
  type Action,
  type Row,
  type Workout,
} from './engine';
import { coachedHistory, newest, manualEntry } from './history';
import { accept, enqueue, mark, initial, profile, sendWorkout, type State } from './sync';
import { workoutDate } from './calculations';

export const DAY_LIMIT = 50;
// A report edits one existing workout. Keep one immutable overlay while typing,
// materializing only when changing reports. Enumeration still sees every ID.
const reports = new WeakMap<State['workouts'], { base: State['workouts']; id: string }>();
function withReflection(workouts: State['workouts'], workout: Workout) {
  const previous = reports.get(workouts);
  const id = workout.id;
  const base = !previous ? workouts : previous.id === id ? previous.base : { ...workouts };
  const next = new Proxy(base, {
    get: (target, key) => (key === id ? workout : Reflect.get(target, key)),
  });
  reports.set(next, { base, id });
  return next;
}
const lists = new WeakMap<State['workouts'], { coached: Workout[]; list: Workout[] }>();
export function history(s: State): Workout[] {
  const cached = lists.get(s.workouts);
  if (cached?.coached === s.coached) return cached.list;
  const report = reports.get(s.workouts);
  const list = report
    ? trainingHistory(s).map(w => w.id === report.id ? s.workouts[w.id] : w)
    : [...Object.values(s.workouts), ...s.coached].filter(w => w.finished_at || w.exercises.some(e => e.sets.length)).sort(newest);
  lists.set(s.workouts, { coached: s.coached, list });
  return list;
}
// Set comparisons ignore reflection edits, so typing never rematerializes history.
export function trainingHistory(s: State): Workout[] {
  return history({ ...s, workouts: reports.get(s.workouts)?.base ?? s.workouts });
}
const fields = ['weight_kg', 'reps', 'rpe'] as const;
type Failed = Partial<Pick<Row, (typeof fields)[number]>>;
function visibleDraft(w: Workout | null, failed: Map<number, Failed>) {
  if (!w || !failed.size) return w;
  return { ...w, exercises: w.exercises.map((e) => ({ ...e, sets: e.sets.map((r) => ({ ...r, ...failed.get(r.key) })) })) };
}
function save(s: State, w: Workout, asHistory = !!w.finished_at): State {
  const pending = enqueue(s, w.id, w.revision);
  if (asHistory)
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
  if (w.original) return save(s, { ...w.original, revision: w.revision + 1 }, true);
  return {
    ...s,
    active: null,
    deleted: { ...s.deleted, [w.id]: w.revision + 1 },
    pending: enqueue(s, w.id, w.revision + 1),
  };
}

function expireDrafts(s: State, now: number) {
  const date = workoutDate(new Date(now));
  if (!Object.values(s.drafts).some((d) => d.date !== date)) return s;
  return { ...s, drafts: Object.fromEntries(Object.entries(s.drafts).filter(([, d]) => d.date === date)) };
}
type ChangeState = (s: State) => State | Promise<State>;
export type Target = { workoutId: string; exerciseId: string; key?: number };
const closing = new Map<string, Promise<void>>();
export class SelfStore {
  private state = createStore<State>(() => initial());
  snapshot = this.state.getState;
  subscribe = this.state.subscribe;
  private storage: Disk;
  private saveError = () => Alert.alert(t('training.restRing.saveError'));
  private timer?: ReturnType<typeof setTimeout>;
  private expiry?: ReturnType<typeof setTimeout>;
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
    disk?: Disk,
    private api = selfApi,
    private seed?: State,
    private valid = () => true,
  ) {
    this.storage = disk ?? (seed ? { read: async () => seed, write: async () => {} } : new Storage(owner, this.saveError));
    this.chain = this.ready = Promise.resolve(closing.get(owner))
      .then(() => this.storage.read())
      .then((s) => {
        if (s.damaged) Alert.alert(t('student.setSync.unreadable'));
        this.state.setState({ ...s, ready: true }, true);
        this.scheduleExpiry(this.snapshot());
        if (this.nextRequest(s)) this.schedule(0);
      })
      .catch(() => {
        // A failed read is not an empty store. Leave the original data intact for next launch.
        this.unreadable = true;
        this.saveError();
        this.state.setState({ ...initial(), ready: true }, true);
      });
  }
  private alive() {
    return !this.stopped && !this.unreadable && this.valid();
  }
  get readFailed() {
    return this.unreadable || !!this.snapshot().damaged;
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
    this.expiry = setTimeout(() => void this.commit((current) => expireDrafts(current, Date.now())), Math.max(1, end - Date.now()));
  }
  // UI commands stop on a failed disk commit. Network acknowledgments must still
  // throw so the drain backs off instead of looping on an uncommitted request.
  private async commit(change: ChangeState, send = false, ids: string[] = []) {
    let saved = false;
    await this.update(change, send, ids, ok => { saved = ok; }).catch(() => undefined);
    return saved && this.alive();
  }
  private update(change: ChangeState, send = false, workoutIds: string[] = [], written?: (ok: boolean) => void) {
    if (!this.alive()) return Promise.resolve();
    const task = this.chain.then(async () => {
      if (this.unreadable) return;
      const s = this.snapshot();
      const next = await change(s);
      if (s === next) return;
      if (this.seed) {
        next.modePending = false;
        next.pending = {};
        next.marks = initial().marks;
      }
      try {
        await this.storage.write(s, next, new Set(workoutIds));
      } catch (error) {
        written?.(false);
        this.saveError();
        throw error;
      }
      if (s.active?.id !== next.active?.id) this.failedInputs.clear();
      written?.(true);
      this.state.setState(next, true);
      if (next.drafts !== s.drafts) this.scheduleExpiry(next);
      if (send) this.schedule(1000);
    });
    this.chain = task.catch(() => undefined);
    return task;
  }
  private schedule(ms: number) {
    if (!this.alive() || this.seed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }
  private restListener?: () => void;
  private pendingRest?: string;
  listenForRest(listener: () => void) {
    this.restListener = listener;
    if (this.pendingRest && this.snapshot().active?.id === this.pendingRest) listener();
    this.pendingRest = undefined;
    return () => {
      this.restListener = undefined;
    };
  }
  async openRest(id: string) {
    await this.settled();
    if (!this.alive() || this.snapshot().active?.id !== id) return false;
    if (this.snapshot().mode !== 'self') {
      await this.choose('self');
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    const state = this.snapshot();
    if (!this.alive() || state.mode !== 'self' || state.active?.id !== id) return false;
    if (this.restListener) this.restListener();
    else this.pendingRest = id;
    return true;
  }
  async choose(mode: Mode) {
    this.generation++;
    if (!(await this.commit((s) => ({ ...s, mode, choice: false, modePending: true })))) return;
    void this.flush();
    if (mode === 'self' && !this.seed) void this.refreshData().catch(() => undefined);
  }
  async refreshMode() {
    if (this.seed || !this.alive()) return;
    const generation = ++this.generation;
    try {
      const since = this.snapshot();
      const p = await this.api.state();
      await this.update((s) => (generation !== this.generation || s.modePending ? s : profile(s, p, since)));
    } catch (error) {
      if ((error as { status?: number }).status === 404)
        await this.update((s) =>
          generation !== this.generation ? s : { ...s, mode: 'coached', choice: false, modePending: false, available: false },
        );
    }
  }
  private catalogRequest?: Promise<void>;
  private catalogFailed = false;
  private logsRequest?: Promise<void>;
  private lastLogsAt = -Infinity;

  loadCatalog(retry = false) {
    if (this.seed || !this.alive()) return Promise.resolve();
    if (!this.catalogRequest || retry && this.catalogFailed) {
      this.catalogFailed = false;
      this.catalogRequest = this.api.catalog().then(({ exercises }) => {
        const added = Object.fromEntries(exercises.map(e => [e.id, e]));
        return this.update(s => ({ ...s, catalog: { ...s.catalog, ...added } }));
      }).catch(error => { this.catalogFailed = true; throw error; });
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
    if (reason === 'foreground') await this.reconcile();
    void this.flush();
    const previous = this.snapshot().mode;
    await this.refreshMode();
    if (this.snapshot().mode === 'self') {
      await this.refreshData(reason !== 'pull' && previous === 'self');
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
      await this.update(
        (s) => ({ ...accept(s, page.workouts), cursor: page.next }),
        false,
        page.workouts.map((w) => w.id),
      );
      if (!page.has_more || page.next <= cursor) return;
    }
  }
  private again = false;
  flush() {
    if (this.sending) this.again = true;
    else this.sending = this.sendAll();
    return this.sending;
  }
  private async sendAll() {
    try {
      do {
        this.again = false;
        clearTimeout(this.timer);
        await this.drain();
      } while (this.again);
    } finally {
      this.sending = undefined;
    }
  }
  // Only the rejected payload is parked, never its replacement. Do not persist across launches.
  private rejected = new Map<string, unknown>();
  private nextRequest(s: State) {
    if (s.modePending && this.rejected.get('mode') !== s.mode) return { kind: 'mode', id: '', key: 'mode', payload: s.mode } as const;
    for (const [id, item] of Object.entries(s.pending)) {
      const key = 'workout:' + id;
      if (this.rejected.get(key) !== item.revision) return { kind: 'workout', id, key, payload: item.revision } as const;
    }
    for (const kind of ['days', 'entries'] as const)
      for (const [id, row] of Object.entries(s.marks[kind])) {
        const key = kind + ':' + id;
        if (row.dirty && this.rejected.get(key) !== row.generation) return { kind, id, key, payload: row.generation };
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
          await this.update((n) => (n.mode !== s.mode ? n : profile({ ...n, modePending: false }, p, s)));
        } else if (kind === 'workout') {
          const ack = await sendWorkout(this.api, s, id);
          await this.update(ack, false, [id]);
        } else {
          if (kind === 'days') {
            const day = s.days.find((d) => d.id === id);
            if (day) await this.api.day(day);
            else await this.api.removeDay(id);
          } else await this.api.pr(s.entries.find((e) => e.id === id)!);
          await this.update((n) => (n.marks[kind][id]?.generation === payload ? { ...n, marks: mark(n, kind, id, false) } : n));
        }
        this.rejected.delete(key);
        this.backoff = 1000;
      } catch (error) {
        const status = (error as { status?: number })?.status;
        const limit = kind === 'days' && (error as { code?: string })?.code === 'SELF_DAY_LIMIT';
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
        if (!w || w.workout_date !== workoutDate(new Date(now))) return s;
        next = reopen(w, now, s.drafts[target]?.exercises);
      } else next = target;
      change = { previous: visibleDraft(s.active, this.failedInputs), next };
      return save(discard(s), next);
    }, true, typeof target !== 'string' && target.finished_at ? [target.id] : []);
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
      if (s.active?.id !== next.id || (next.original ? s.active !== next : checked(s.active).length > 0)) return s;
      return save(discard(s), { ...draft, revision: draft.revision + 2 });
    }, true);
  }
  act(a: Action, now = Date.now(), expected?: Workout) {
    return this.editActive((w) => {
      if (expected && w.id !== expected.id) return;
      if (
        a.type === 'rest' &&
        expected &&
        (!w.rest || w.rest.trigger !== expected.rest?.trigger || w.rest.round !== expected.rest.round || w.pausedAt !== null)
      )
        return;
      return a;
    }, now);
  }
  // Track failed numeric edits across pad dismissal, unrelated edits and remounts.
  private failedInputs = new Map<number, Failed>();
  private failedField(key: number) {
    const row = this.failedInputs.get(key);
    return row && fields.find((field) => field in row);
  }
  private editActive(
    action: (w: Workout) => Action | undefined | Promise<Action | undefined>,
    now = Date.now(),
    edited?: (after: Workout) => void,
  ) {
    const inputs: [number, Failed][] = [];
    const written = (ok: boolean) => {
      for (const [key, values] of inputs) {
        const failed = this.failedInputs.get(key) ?? {};
        if (!ok) this.failedInputs.set(key, { ...failed, ...values });
        else {
          for (const field of fields) if (field in values) delete failed[field];
          if (!Object.keys(failed).length) this.failedInputs.delete(key);
        }
      }
    };
    return this.update(async s => {
      const w = s.active;
      if (!w) return s;
      const a = await action(w);
      if (!a) return s;
      const rows = 'i' in a ? w.exercises[a.i]?.sets : undefined;
      const source = a.type === 'addSet' ? rows?.at(-1) : 'j' in a ? rows?.[a.j] : undefined;
      if ('j' in a && !source) return s;
      if (source && this.failedField(source.key) && (a.type === 'check' || a.type === 'fill' || a.type === 'addSet')) return s;
      const after = edit(w, a, now);
      if (a.type === 'set' || a.type === 'fill') {
        const changed = a.type === 'set' ? fields.filter(f => f in a.values) : [a.field];
        after.exercises[a.i].sets.forEach((row, i) => {
          if (row !== rows?.[i]) inputs.push([row.key, Object.fromEntries(changed.map(f => [f, row[f]]))]);
        });
      }
      edited?.(after);
      return after === w ? s : save(s, after);
    }, true, [], written);
  }
  async apply(target: Target, action: (i: number, j: number, w: Workout) => Action | undefined | Promise<Action | undefined>) {
    let result: { before: Workout; after: Workout; i: number; j: number } | undefined;
    await this.editActive(w => {
      if (w.id !== target.workoutId) return;
      const i = w.exercises.findIndex(e => e.exercise_id === target.exerciseId);
      if (i < 0) return;
      const j = w.exercises[i].sets.findIndex(row => row.key === target.key);
      if (target.key !== undefined && j < 0) return;
      result = { before: w, after: w, i, j };
      return action(i, j, w);
    }, undefined, after => { if (result) result.after = after; }).catch(() => { result = undefined; });
    return this.alive() ? result : undefined;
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
  private restore(before: Workout, completed: Workout, priorDraft?: State['drafts'][string]) {
    return this.commit((s) => {
      const current = s.workouts[before.id];
      if (s.active || current?.exercises !== completed.exercises) return s;
      const drafts = { ...s.drafts };
      delete drafts[before.id];
      if (priorDraft?.date === workoutDate()) drafts[before.id] = priorDraft;
      return save({ ...s, drafts }, { ...before, reflection: current.reflection, revision: current.revision + 1 });
    }, true);
  }
  async complete(now = Date.now(), always?: boolean, request?: { id: string; confirmed: boolean; ask: () => void }) {
    let result:
      | (ReturnType<typeof finish> & {
          failedField?: 'weight_kg' | 'reps';
          before: Workout;
          undo: () => Promise<boolean>;
        })
      | undefined;
    const saved = await this.commit((s) => {
      if (!s.active || (request && request.id !== s.active.id)) return s;
      const before = s.active;
      const fillAll = hasUncheckedWorking(before);
      if (request && !request.confirmed && !s.always && fillAll) {
        request.ask();
        return s;
      }
      const previous = s.drafts[before.id];
      const undo = async () => (result && 'workout' in result ? this.restore(before, result.workout, previous) : false);
      for (const [i, move] of before.exercises.entries()) {
        for (const [j, row] of move.sets.entries()) {
          if (!fillAll && row.is_warmup && !row.completed_at) continue;
          const field = this.failedField(row.key);
          if (field) {
            result = { before, undo, missing: [i, j], failedField: field === 'reps' ? field : 'weight_kg' };
            return s;
          }
        }
      }
      result = { ...finish(before, now), before, undo };
      if (!('workout' in result)) return s;
      const { workout, draft } = result;
      const drafts = { ...s.drafts };
      const remaining = completionDraft(workout, draft, now);
      if (remaining) drafts[workout.id] = remaining;
      else delete drafts[workout.id];
      return save({ ...s, drafts, always: always ?? s.always }, workout);
    });
    if (!saved) return result && 'missing' in result ? result : undefined;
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
  discard(id?: string) {
    return this.commit((s) => (!id || s.active?.id === id ? discard(s) : s), true);
  }
  expand(workoutId: string, id?: string) {
    return this.update((s) => (s.active?.id === workoutId ? { ...s, active: { ...s.active, expanded: id ?? null } } : s));
  }
  setCalendar(calendar: State['calendar']) {
    return this.update((s) => ({ ...s, calendar }));
  }
  setAlways(always: boolean) {
    return this.update((s) => ({ ...s, always }));
  }
  reflect(id: string, field: keyof NonNullable<Workout['reflection']>, value: string) {
    return this.update(s => {
      if (!s.workouts[id]) return s;
      const workout = edit(s.workouts[id], { type: 'reflection', field, value }, Date.now());
      return { ...s, workouts: withReflection(s.workouts, workout), pending: enqueue(s, id, workout.revision) };
    }, true, [id]);
  }
  setDay(id: string, value: Day | null | ((s: State) => Day)) {
    return this.commit((s) => {
      if (value && s.days.length >= DAY_LIMIT && !s.days.some((d) => d.id === id)) return s;
      const day = typeof value === 'function' ? value(s) : value;
      const days = s.days.filter(d => d.id !== id);
      if (day) days.push(day);
      return { ...s, days: days.sort((a, b) => a.position - b.position), marks: mark(s, 'days', id) };
    }, true);
  }
  setPR(lift: PrEntry['lift'], kg: number, at = new Date()) {
    return this.update((s) => {
      const list = history(s);
      const entry = manualEntry(s.entries, s.active ? [s.active, ...list] : list, lift, kg, at.toISOString(), uuid.v4());
      const entries = [...s.entries.filter(p => p.id !== entry.id), entry];
      return { ...s, entries, marks: mark(s, 'entries', entry.id) };
    }, true);
  }
}
