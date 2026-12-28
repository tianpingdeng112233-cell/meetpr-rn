import * as fs from 'expo-file-system/legacy';
import { z } from 'zod';
import { ChangeSchema, SelfStateSchema, WorkoutSchema } from '@/api/domains/self-train';
import { ExerciseSchema } from '@/api/domains/exercises';
import { initial, local, type State } from './sync';
import { newest } from './history';
import { completionDraft, finish } from './engine';
import { workoutDate } from './calculations';

const wireMove = WorkoutSchema.shape.exercises.element;
const wireSet = wireMove.shape.sets.element;
const row = wireSet.omit({ failed: true }).extend({
  key: z.int(), reps: wireSet.shape.reps.nullable(), completed_at: wireSet.shape.completed_at.nullable(),
  videoUri: z.string().startsWith('content://').optional(),
});
const moves = wireMove.extend({ exercise_id: z.string(), sets: row.array() }).array();
const workout = WorkoutSchema.omit({ sync_seq: true }).extend({
  id: z.string().regex(/^[\w-]+$/), exercises: moves, nextKey: z.int(), pausedAt: z.number().nullable(),
  rest: z.object({ end: z.number(), total: z.number(), trigger: z.int(), body: z.string(), round: z.int().optional() }).nullable(),
});
const record = z.object({
  revision: z.int().positive(), acked: z.int().nonnegative(), remote: ChangeSchema.optional(),
  workout: workout.extend({ original: workout.optional() }).optional(), deleted: z.literal(true).optional(),
});
const draft = z.object({ date: z.string(), exercises: moves });
const activeWorkout = record.shape.workout.unwrap();
const activeFile = record.extend({
  workout: activeWorkout,
  replaced: record.extend({ id: workout.shape.id }).optional(),
  priorDraft: draft.nullish(),
  undo: z.object({
    kind: z.literal('switch'), targetId: workout.shape.id, before: activeWorkout,
    highest: z.int().positive(), priorDraft: draft.optional(),
  }).optional(),
});
type Saved = State['pending'][string] & { workout?: State['workouts'][string]; deleted?: true };
function saved(s: State, id: string): Saved {
  const workout = local(s, id);
  const revision = workout?.revision ?? s.deleted[id];
  return { ...(workout ? { workout } : { deleted: true }), ...(s.pending[id] ?? { revision, acked: revision }) };
}
const profile = z.object({
  mode: SelfStateSchema.shape.training_mode, modePending: z.boolean(), available: z.boolean(), always: z.boolean(),
  cursor: z.int(), calendar: z.enum(['names', 'list', 'moves', 'detail']).default('names'),
});
const prefs = ({ mode, modePending, available, always, cursor, calendar }: State) => ({ mode, modePending, available, always, cursor, calendar });
const item = z.object({ id: z.string(), dirty: z.boolean(), generation: z.int() });
const rows = {
  days: item.extend({ value: SelfStateSchema.shape.days.element.extend({ id: z.string() }).nullable() }).array(),
  entries: item.extend({ value: SelfStateSchema.shape.pr_entries.element.extend({ id: z.string() }) }).array()
};
const catalog = z.record(z.string(), ExerciseSchema);
const groups = ['', 'workouts/', 'drafts/', 'coached/'] as const;
export type Disk = Pick<Storage, 'read' | 'write'>;

export class Storage {
  private root: string;
  private blocked = new Set<string>();
  private repairs = new Map<string, unknown>();
  constructor(owner: string, private warn: () => void) { this.root = fs.documentDirectory + 'self.140.' + owner + '/'; }
  // SDK 57 Android moveAsync(file://) uses renameTo. File.rename rejects an existing destination.
  private async put(name: string, value: unknown) {
    if (this.blocked.has(name)) throw Error('Cannot isolate ' + name);
    const to = this.root + name + '.json';
    if (!value) return fs.deleteAsync(to, { idempotent: true });
    const from = to + '.tmp';
    await fs.writeAsStringAsync(from, JSON.stringify(value));
    await fs.moveAsync({ from, to });
  }
  // Once the primary rename succeeds the new state wins. Preserve its recovery
  // source until the derived file exists, even if the device runs out of space.
  private async derive(key: string, value: unknown) {
    try { await this.put(key, value); this.repairs.delete(key); }
    catch { this.repairs.set(key, value); this.warn(); }
  }
  async read() {
    const s = initial();
    const files = new Set<string>();
    for (const group of groups) {
      const path = this.root + group;
      await fs.makeDirectoryAsync(path, { intermediates: true });
      for (const file of await fs.readDirectoryAsync(path)) files.add(group + file);
    }
    let reload = false;
    const restore = (id: string, value: Saved, active = false) => {
      const { revision, acked, remote, workout: w, deleted } = value;
      if (acked > revision || (remote && remote.id !== id)) throw new SyntaxError('Invalid revision');
      if (deleted ? w || active : !w || w.id !== id || w.revision !== revision) throw new SyntaxError('Invalid workout');
      if (active) s.active = w ?? null;
      else if (w) s.workouts[id] = w;
      else s.deleted[id] = revision;
      if (revision > acked) s.pending[id] = { revision, acked, remote };
      else delete s.pending[id];
    };
    const read = async (name: string) => {
      const important = /^(active|profile|days|entries)\.json|^workouts\//.test(name);
      if (name.endsWith('.bad') && important) {
        s.damaged = true;
        if (name.startsWith('workouts/') && !files.has(name.split('.json')[0] + '.json')) reload = true;
      }
      if (!name.endsWith('.json')) return;
      const path = this.root + name;
      const key = name.slice(0, -5);
      const id = key.split('/')[1];
      const contents = await fs.readAsStringAsync(path);
      try {
        const value = JSON.parse(contents);
        if (key === 'profile') Object.assign(s, profile.parse(value));
        else if (key === 'catalog') s.catalog = catalog.parse(value);
        else if (key === 'days' || key === 'entries') {
          rows[key].parse(value);
          for (const { id, dirty, generation, value: row } of value) {
            s.marks[key][id] = { dirty, generation };
            if (row) s[key].push(row);
          }
        } else if (key.startsWith('coached/')) {
          workout.parse(value);
          s.coached.push(value);
        } else if (key.startsWith('drafts/')) {
          draft.parse(value);
          s.drafts[id] = value;
        } else if (key.startsWith('workouts/')) {
          record.parse(value);
          restore(id, value);
        } else if (key === 'active') {
          activeFile.parse(value);
          const { workout: w, replaced } = value;
          if (replaced && replaced.id !== w.id && replaced.revision > (s.workouts[replaced.id]?.revision ?? s.deleted[replaced.id] ?? 0)) {
            restore(replaced.id, replaced);
            await this.derive('workouts/' + replaced.id, replaced);
          }
          const existing = s.workouts[w.id];
          if ((existing?.revision ?? s.deleted[w.id] ?? 0) < value.revision) {
            restore(w.id, value, true);
            s.undo = value.undo;
            if ('priorDraft' in value && JSON.stringify(s.drafts[w.id] ?? null) !== JSON.stringify(value.priorDraft)) {
              if (value.priorDraft) s.drafts[w.id] = value.priorDraft;
              else delete s.drafts[w.id];
              await this.derive('drafts/' + w.id, value.priorDraft);
            }
            delete s.workouts[w.id];
            delete s.deleted[w.id];
            return;
          }
          // Completion may have been interrupted before the draft was renamed.
          if (existing?.finished_at && existing.workout_date === workoutDate() && existing.finished_at !== w.original?.finished_at) {
            const result = finish(w, Date.parse(existing.finished_at));
            if ('draft' in result) {
              const draft = completionDraft(existing, result.draft, Date.now());
              if (draft) s.drafts[w.id] = draft;
              else delete s.drafts[w.id];
              await this.derive('drafts/' + w.id, draft);
            }
          }
          if (!this.repairs.size) await this.put('active', null).catch(this.warn);
        }
      } catch (error) {
        if (!(error instanceof SyntaxError || error instanceof z.ZodError)) throw error;
        if (important) s.damaged = true;
        if (key.startsWith('workouts/') || key === 'active') reload = true;
        if (key === 'active') {
          // The server copy may sit behind the saved cursor. Rewind durably before setting the file
          // aside. If that fails, leave it for the next launch, and queue the rewind so that
          // it is saved before a new workout replaces this file.
          s.cursor = 0;
          await this.derive('profile', prefs(s));
          if (this.repairs.has('profile')) return;
        }
        const suffix = files.has(name + '.bad') ? '.' + Date.now() : '';
        await fs.moveAsync({ from: path, to: path + suffix + '.bad' }).catch(() => this.blocked.add(key));
      }
    };
    const first = [...files].filter(n => n !== 'active.json');
    for (let i = 0; i < first.length; i += 24) await Promise.all(first.slice(i, i + 24).map(read));
    if (files.has('active.json')) await read('active.json');
    if (reload) s.cursor = 0;
    s.coached.sort(newest);
    for (const id in s.drafts) if (s.deleted[id] || s.drafts[id].date !== workoutDate()) {
      delete s.drafts[id];
      await this.put('drafts/' + id, null).catch(this.warn);
    }
    return s;
  }

  async write(old: State, s: State, ids: Set<string>) {
    const from = old.active?.id, to = s.active?.id;
    if (from && !to) ids.add(from);
    const writeActive = to && (s.active !== old.active || old.pending[to] !== s.pending[to]);
    for (const [key, value] of this.repairs) {
      if (from !== to || ids.has(key.split('/')[1]) || writeActive) {
        await this.put(key, value);
        this.repairs.delete(key);
      }
    }
    // When replacing an unchecked day, active owns the outcome of the old day
    // until its tombstone (or restored original) has been materialized.
    const active = to && { ...saved(s, to), undo: s.undo, priorDraft: s.drafts[to] ?? null };
    if (from && to && from !== to && active) {
      const replaced = { id: from, ...saved(s, from) };
      await this.put('active', { ...active, replaced });
      await this.derive('workouts/' + from, replaced);
    }
    for (const id of ids) {
      if (to === id || (!s.workouts[id] && !s.deleted[id])) continue;
      if (old.workouts[id] !== s.workouts[id] || old.deleted[id] !== s.deleted[id] || old.pending[id] !== s.pending[id])
        await this.put('workouts/' + id, saved(s, id));
    }
    if (from === to || !from) {
      if (writeActive) await this.put('active', active);
      // A remote revision is already durable in workouts/<id>. Its copy in the
      // switch record is recoverable from that file and must not roll back the ACK.
      else if (to && old.undo !== s.undo) await this.derive('active', active);
    }
    if (old.drafts !== s.drafts) for (const id of new Set([...Object.keys(old.drafts), ...Object.keys(s.drafts)]))
      if (old.drafts[id] !== s.drafts[id]) await this.derive('drafts/' + id, s.drafts[id]);
    if (from && !to && !this.repairs.size) await this.put('active', null).catch(this.warn);
    for (const kind of ['days', 'entries'] as const) {
      if (old[kind] === s[kind] && old.marks[kind] === s.marks[kind]) continue;
      const values = new Map(s[kind].map(row => [row.id, row] as const));
      const ids = new Set([...values.keys(), ...(kind === 'days' ? Object.keys(s.marks.days) : [])]);
      await this.put(kind, [...ids].map(id => ({ id, ...(s.marks[kind][id] ?? { dirty: false, generation: 0 }), value: values.get(id) ?? null })));
    }
    if (old.catalog !== s.catalog) await this.put('catalog', s.catalog).catch(this.warn);
    if (old.coached !== s.coached) {
      const before = new Map(old.coached.map(w => [w.workout_date, w]));
      for (const w of s.coached) {
        if (JSON.stringify(before.get(w.workout_date)) !== JSON.stringify(w)) await this.put('coached/' + w.workout_date, w);
        before.delete(w.workout_date);
      }
      for (const date of before.keys()) await this.put('coached/' + date, null);
    }
    if (JSON.stringify(prefs(old)) !== JSON.stringify(prefs(s))) {
      const write = this.put('profile', prefs(s)).then(() => { this.repairs.delete('profile'); });
      await (from && !to ? write.catch(this.warn) : write);
    }
  }
}
