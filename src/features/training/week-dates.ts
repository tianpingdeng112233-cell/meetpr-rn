import type { QueryClient } from '@tanstack/react-query';
import { createStore } from 'zustand/vanilla';
import { ApiError } from '@/api/client';
import { coachFeedback } from '@/navigation/student-feedback';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isDemoMode } from '@/demo/mode';
import { memoryStorage } from '@/demo/memory-storage';
import { recommendedDate, scheduledDate } from '@/domain/plan/sequence';
import { updateSnapshotPlan } from './set-sync/workout-snapshot';
import { storageQueue } from './set-sync/queue';
import { createUUID } from '@/analytics/uuid';
import { planKeys, plansRepository, type PlanDetail, type TrainingDates } from '@/api/domains/plans';
import { useSessionStore } from '@/api/session';
import { daysBetween, resetTrainingDates, trainingWeekStrip, type CalendarPage, type TrainingWeekCell, type WeekDateChange } from '@/domain/plan/week-strip';
import { enqueueWeekDateMessage } from '@/features/chat/exercise-note-outbox';
import { weekDateLabel, weekMoveLabel } from './week-date-label';
import { t } from '@/i18n';

const storage = isDemoMode() ? memoryStorage : AsyncStorage;

export type WeekPosition = CalendarPage & { date?: string };

type Adjustment = {
  planId: string;
  origin?: WeekPosition;
  coachId: string | null;
  clientID: string;
  changes: WeekDateChange[];
  message: string;
  label?: string;
  saved?: boolean;
};

type LegacyAdjustment = Omit<Adjustment, 'changes'> & {
  week: number;
  changes: Omit<WeekDateChange, 'week'>[];
};

function restoreAdjustment(item: LegacyAdjustment | Adjustment): Adjustment {
  // Older builds also persisted the page, which belongs only to that visit.
  if (!('week' in item)) return { ...item, origin: undefined };
  const { week, changes, ...rest } = item;
  return { ...rest, origin: undefined, changes: changes.map(change => ({ ...change, week })) };
}

function summary(plan: PlanDetail, changes: WeekDateChange[], merged: Map<string, WeekDateChange>) {
  const cells = trainingWeekStrip(plan).cells;
  const restored = resetTrainingDates(cells).every(({ day, date }, i) =>
    date === (merged.get(day.id)?.to_date ?? cells[i].date));
  if (restored) return { label: t('weekDates.restored'), message: t('weekDates.resetMessage') };
  const first = changes[0];
  const line = (day: WeekDateChange, single = false) =>
    `${single ? '' : 'W' + day.week}D${day.ordinal} ${weekDateLabel(day.from_date)} → ${weekDateLabel(day.to_date)}`;
  if (changes.length > 2 && changes.every(day => day.to_date > day.from_date)) {
    const suffix = cells.filter(cell => cell.status !== 'done').slice(-changes.length);
    const delay = daysBetween(first.from_date, first.to_date);
    const shifted = changes.every((day, i) => suffix[i]?.day.id === day.day_id && daysBetween(day.from_date, day.to_date) === delay);
    const tail = shifted ? t('weekDates.shiftMessage', [delay]) : t('weekDates.pushedMessage', [changes.length - 1]);
    return { label: shifted ? t('weekDates.shifted', [delay]) : t('weekDates.count', [changes.length]),
      message: [t('weekDates.multiWeek'), line(first), tail].join('\n') };
  }
  const week = changes[0].week;
  const single = changes.every(day => day.week === week);
  const title = single ? t('weekDates.message', [week]) : t('weekDates.multiWeek');
  return { label: changes.length > 1 ? t('weekDates.count', [changes.length]) : weekMoveLabel(first.from_date, first.to_date),
    message: [title, ...changes.map(day => line(day, single))].join('\n') };
}

function applyResult(plan: PlanDetail, result: TrainingDates): PlanDetail {
  const byID = new Map(result.days.map(day => [day.day_id, day]));
  return { ...plan, date_window: result.date_window, days: plan.days.map(day => {
    const saved = byID.get(day.id);
    return saved ? { ...day, shifted_to_date: saved.date === scheduledDate(plan, day) ? null : saved.date, coach_date: saved.coach_date } : day;
  }) };
}

const intros = ['student_date_calendar', 'student_history_picker'] as const;
export type TrainingIntro = typeof intros[number];
export type HistoryIntroResult = boolean | 'failed';
export type IntroEligibility = { safe: boolean; defer: boolean; shown: boolean; canMove: boolean; returning: boolean };

export function nextTrainingIntro({ safe, defer, shown, canMove, returning, seen }: IntroEligibility & { seen: readonly string[] }): TrainingIntro | undefined {
  if (!safe || defer || shown) return;
  if (canMove && !seen.includes('student_date_calendar')) return 'student_date_calendar';
  if (returning && !seen.includes('student_history_picker')) return 'student_history_picker';
}

type OpenCalendar = {
  detail: PlanDetail;
  source: TrainingWeekCell;
  strip: ReturnType<typeof trainingWeekStrip>;
  origin: WeekPosition;
};

export type WeekDateRollback = { planId: string; clientID: string; origin: WeekPosition; conflict: boolean };

export class WeekDateSession {
  readonly state = createStore<{ pending: Adjustment[]; undoable?: Adjustment; rollback?: WeekDateRollback; receipt?: string; shiftRest: boolean; calendar?: OpenCalendar }>(
    () => ({ pending: [], shiftRest: false }));
  private timer?: ReturnType<typeof setTimeout>;
  private remaining = 0;
  private deadline = 0;

  openCalendar(detail: PlanDetail, strip: OpenCalendar['strip'], id: string) {
    const { pending, undoable, calendar } = this.state.getState();
    const source = strip.cells.find(cell => cell.day.id === id);
    if (calendar || !this.active() || !strip.week || !strip.window || !source || source.status === 'done' ||
        pending.some(item => item !== undoable && !item.saved)) return false;
    this.hold(true);
    const selected = strip.cells.find(cell => cell.isSelected);
    const origin = { monday: strip.week.monday, dayID: selected?.day.id ?? null, date: selected?.date };
    this.state.setState({ calendar: { detail, strip, source, origin } });
    return true;
  }

  closeCalendar() {
    if (!this.state.getState().calendar) return;
    this.state.setState({ calendar: undefined });
    this.hold(false);
  }

  // Local previews can mask a coach's update. Compare the underlying server
  // dates and eligibility as well as any locally completed workouts.
  refreshCalendar(live?: PlanDetail, days = live?.days) {
    const { calendar } = this.state.getState();
    if (!calendar) return;
    const { detail, source, strip } = calendar;
    if (!live || live.id !== detail.id) {
      this.closeCalendar();
      return;
    }
    const fresh = new Map(live.days.map(day => [day.id, day]));
    const changed = detail.days.length !== live.days.length || detail.days.some(day => {
      const latest = fresh.get(day.id);
      return !latest || recommendedDate(detail, day) !== recommendedDate(live, latest)
        || day.coach_date !== latest.coach_date;
    });
    const completed = new Set(days?.filter(day => day.completed_at).map(day => day.id));
    const unavailable = completed.has(source.day.id) || fresh.get(source.day.id)?.completed_at;
    const stale = live.date_window?.from !== strip.window?.from || live.date_window?.to !== strip.window?.to ||
      strip.cells.some(cell => (cell.status === 'done') !== (completed.has(cell.day.id) || !!fresh.get(cell.day.id)?.completed_at));
    if (changed || unavailable || stale) {
      this.closeCalendar();
      if (changed || (stale && !unavailable)) coachFeedback.toast(t('weekDates.conflict'), 'notice');
    }
  }

  background() {
    if (!this.state.getState().calendar) return this.flush();
  }

  hold(paused: boolean) {
    const { calendar, undoable } = this.state.getState();
    if (calendar || !undoable || (paused && !this.timer)) return;
    clearTimeout(this.timer);
    if (paused) {
      this.timer = undefined;
      this.remaining = Math.max(0, this.deadline - Date.now());
    } else {
      this.deadline = Date.now() + this.remaining;
      this.timer = setTimeout(() => void this.flush(), this.remaining);
    }
  }

  private writes = new Map<string, Promise<void>>();
  private flights = new Map<string, Promise<void>>();
  // Login/bootstrap replaces the user object even when the same account returns.
  private readonly login = useSessionStore.getState().user;
  constructor(private owner: string, private client: QueryClient) {}

  private get key() { return 'training.week-dates.v1.' + this.owner; }
  private get shiftKey() { return 'training.shift-rest.v1.' + this.owner; }
  private restored?: Promise<void>;

  async setShiftRest(value: boolean) {
    this.state.setState({ shiftRest: value });
    await storageQueue(storage, this.shiftKey).enqueue(() => storage.setItem(this.shiftKey, String(value)))
      .catch(() => { if (this.active()) coachFeedback.toast(t('weekDates.localError'), 'notice'); });
  }

  private introKey(key: TrainingIntro) {
    return key === 'student_date_calendar' ? 'training.date-calendar.v1.' + this.owner + '.intro' : 'training.history-picker.v1.' + this.owner;
  }
  private acknowledged = new Set<TrainingIntro>();
  private firstHistory?: HistoryIntroResult;

  async rememberHistory(returning: HistoryIntroResult) {
    if (this.firstHistory !== undefined || !this.active()) return;
    this.firstHistory = returning;
    if (returning === false && !await storage.getItem(this.introKey('student_history_picker')).catch(() => 'unknown')) {
      await this.acknowledge('student_history_picker');
    }
  }

  async introduce(input: IntroEligibility) {
    if (this.firstHistory === 'failed' || this.firstHistory === false) input = { ...input, returning: false };
    if (!nextTrainingIntro({ ...input, seen: [...this.acknowledged] })) return;
    try {
      const local = await Promise.all(intros.map(key => storage.getItem(this.introKey(key))));
      intros.forEach((key, i) => { if (local[i]) this.acknowledged.add(key); });
      if (!this.active() || !nextTrainingIntro({ ...input, seen: [...this.acknowledged] })) return;
      const { seen } = await plansRepository.seenIntros();
      if (!this.active()) return;
      return nextTrainingIntro({ ...input, seen: [...seen, ...this.acknowledged] });
    } catch { return; }
  }

  async acknowledge(key: TrainingIntro = 'student_date_calendar') {
    this.acknowledged.add(key);
    await storage.setItem(this.introKey(key), 'pending').catch(() => {});
    if (!this.active()) return;
    try {
      if (key === 'student_date_calendar') await plansRepository.acknowledgeWeekDates();
      else await plansRepository.acknowledgeHistoryPicker();
      await storage.setItem(this.introKey(key), 'seen');
    } catch { /* Retry the idempotent receipt on the next launch. */ }
  }

  restore() {
    return this.restored ??= storageQueue(storage, this.key).enqueue(async () => {
      for (const key of intros) void storage.getItem(this.introKey(key)).then(value => {
        if (value === 'pending' && this.active()) return this.acknowledge(key);
      }).catch(() => {});
      const [raw, preference] = await Promise.all([
        storage.getItem(this.key), storage.getItem(this.shiftKey).catch(() => null),
      ]);
      if (this.active()) this.state.setState({ shiftRest: preference === 'true' });
      if (!raw || !this.active()) return;
      const pending: (LegacyAdjustment | Adjustment)[] = JSON.parse(raw);
      if (!Array.isArray(pending) || !pending.length) return;
      this.state.setState({ pending: pending.map(restoreAdjustment) });
      void this.flush();
    }).catch(() => {});
  }

  private persist() {
    if (!this.active()) return Promise.resolve();
    const { pending } = this.state.getState();
    const json = JSON.stringify(pending.map(item => ({ ...item, origin: undefined })));
    return storageQueue(storage, this.key).enqueue(async () => {
      // Retry inside the ordered write, so a delayed failure cannot undo a later confirmation.
      try { await storage.setItem(this.key, json); }
      catch {
        try { await storage.setItem(this.key, json); }
        catch (error) {
          // Removing a cancelled batch can still succeed when the device is out of space.
          if (pending.length || storage !== AsyncStorage) throw error;
          await AsyncStorage.removeItem(this.key);
        }
      }
    }).catch(() => {
      if (this.active()) coachFeedback.toast(t('weekDates.localError'), 'notice');
    });
  }

  private async remove(item: Adjustment, rollback?: WeekDateRollback) {
    this.state.setState(state => ({ pending: state.pending.filter(entry => entry !== item), rollback: rollback ?? state.rollback }));
    await this.persist();
  }

  private active() {
    return this.login?.id === this.owner && useSessionStore.getState().user === this.login;
  }

  preview(plan?: PlanDetail, entries = this.state.getState().pending) {
    if (!plan) return;
    const pending = entries.filter(item => !item.saved && item.planId === plan.id);
    if (!pending.length) return plan;
    return pending.reduce((current, item) => ({ ...current, days: current.days.map(day => {
      const change = item.changes.find(entry => entry.day_id === day.id);
      if (!change) return day;
      return { ...day, shifted_to_date: change.to_date, coach_date: change.to_date === change.coach_date ? null : change.coach_date };
    }) }), plan);
  }

  async change(plan: PlanDetail, changes: WeekDateChange[], origin?: WeekPosition) {
    if (!changes.length || !this.active()) return;
    const previous = this.state.getState().undoable;
    const samePlan = previous?.planId === plan.id;
    if (previous && !samePlan) void this.flush();
    const base = samePlan ? previous : undefined;
    const merged = new Map(base?.changes.map(day => [day.day_id, day]));
    for (const change of changes) {
      const first = merged.get(change.day_id) ?? change;
      merged.set(change.day_id, { ...first, to_date: change.to_date });
    }
    const days = [...merged.values()].filter(day => day.from_date !== day.to_date).sort((a, b) => a.week - b.week || a.ordinal - b.ordinal);
    if (!days.length) return this.undo();
    const item = { planId: plan.id, origin: base?.origin ?? origin, coachId: plan.coach_id, clientID: base?.clientID ?? createUUID(),
      changes: days, ...summary(plan, days, merged) };
    this.state.setState(state => ({ pending: [...state.pending.filter(entry => entry !== base), item], undoable: item, receipt: undefined, rollback: undefined }));
    this.remaining = 5000;
    this.hold(false);
    await this.persist();
  }

  async undo() {
    clearTimeout(this.timer);
    this.state.setState(state => ({ pending: state.pending.filter(entry => entry !== state.undoable), undoable: undefined }));
    await this.persist();
  }

  async beforeLogout() {
    await this.restored;
    void this.flush();
    // The durable message can resume next session. Do not hold sign-out on chat transport.
    await Promise.all(this.writes.values());
  }

  async flush() {
    clearTimeout(this.timer);
    this.state.setState({ undoable: undefined });
    await Promise.all(this.state.getState().pending.map(item => {
      const current = this.flights.get(item.clientID);
      if (current) return current;
      const prior = this.writes.get(item.planId);
      const save = () => this.save(item);
      const writing = prior ? prior.then(save) : save();
      const done = writing.then(() => undefined, () => undefined);
      this.writes.set(item.planId, done);
      const flight = writing.then(saved => saved && this.notify(saved)).catch(() => {
        // A failed hand-off stays in the account journal for the next flush.
        if (this.active()) coachFeedback.toast(t('weekDates.localError'), 'notice');
      }).finally(() => {
        if (this.writes.get(item.planId) === done) this.writes.delete(item.planId);
        this.flights.delete(item.clientID);
      });
      this.flights.set(item.clientID, flight);
      return flight;
    }));
  }

  private async save(item: Adjustment) {
    if (!this.active()) return;
    if (item.saved) return item;
    const queryKey = planKeys.detail(item.planId);
    let result: TrainingDates;
    try {
      const send = () => plansRepository.updateTrainingDates(item.planId, item.changes);
      result = await send().catch(error => {
        if (!this.active() || !(error instanceof ApiError && error.kind === 'network' && (!error.status || error.status === 408))) throw error;
        return send();
      });
    } catch (error) {
      if (!this.active()) return;
      const conflict = error instanceof ApiError && error.status === 409;
      const { planId, clientID, origin } = item;
      await this.remove(item, origin && { planId, clientID, origin, conflict });
      if (conflict) void this.client.invalidateQueries({ queryKey });
      coachFeedback.toast(t(conflict ? 'weekDates.conflict' : 'weekDates.offline'), 'notice');
      return;
    }
    if (!this.active()) return;
    const snapshot = await updateSnapshotPlan(this.owner, item.planId, plan => applyResult(plan, result)).catch(() => undefined);
    if (!this.active()) return;
    await this.client.cancelQueries({ queryKey });
    const cached = this.client.getQueryData<PlanDetail>(queryKey);
    if (cached || snapshot) this.client.setQueryData(queryKey, cached ? applyResult(cached, result) : snapshot);
    if (!cached) void this.client.invalidateQueries({ queryKey });
    const saved = { ...item, saved: true };
    this.state.setState(state => ({ pending: state.pending.map(entry => entry === item ? saved : entry) }));
    await this.persist();
    return saved;
  }

  private async notify(item: Adjustment) {
    if (!this.active()) return;
    const delivery = item.coachId && await enqueueWeekDateMessage(this.owner, item.coachId, item.clientID, item.message);
    if (!this.active()) return;
    const name = delivery && delivery.coachName;
    this.state.setState({ receipt: name ? t('weekDates.told', [name]) : t('weekDates.adjusted') });
    await this.remove(item);
  }
}

// The query client lives for exactly one account session, including non-training routes.
const sessions = new WeakMap<QueryClient, WeekDateSession>();
export function weekDatesFor(owner: string, client: QueryClient) {
  let session = sessions.get(client);
  if (!session) {
    session = new WeekDateSession(owner, client);
    sessions.set(client, session);
  }
  return session;
}
