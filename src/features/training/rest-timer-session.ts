import { operationId, studentAction, studentScope, type StudentProps } from "@/analytics/student-action";
import AsyncStorage from "@/demo/storage";
import { TRAINING_LIMITS } from "./constants";

export type RestAlerts = { vibration: boolean; sound: boolean };
/** Native calls are synchronous so foreground reconciliation cannot race a new rest. */
export type RestTimerNativeState = {
  endAtEpochMs: number | null;
  skipped: boolean;
};
export type RestTimerNotifications = {
  bindDay?(dayId: string): void;
  show(endAtEpochMs: number, body: string, alerts: RestAlerts): void;
  hide(): void;
  consumeState(): RestTimerNativeState;
};
export type RestTimerSnapshot = {
  phase: "idle" | "running" | "done";
  remaining: number;
  total: number;
  body: string;
};

export class RestTimerSession {
  private listeners = new Set<(snapshot: RestTimerSnapshot) => void>();
  private published: RestTimerSnapshot | null = null;
  subscribe(listener: (snapshot: RestTimerSnapshot) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private publish() {
    const next = this.snapshot();
    const previous = this.published;
    if (
      previous &&
      next.phase === previous.phase &&
      next.remaining === previous.remaining &&
      next.total === previous.total &&
      next.body === previous.body
    )
      return;
    this.published = next;
    this.listeners.forEach((listener) => listener(next));
  }
  private body = "";
  private triggerSetId: string | null = null;
  private endAt: number | null = null;
  private total = 0;
  private doneAt: number | null = null;
  private active = true;
  private lastRemaining = 0;
  private zeroSecondCheck = false;
  private permitted = false;
  private alerts: RestAlerts = { vibration: true, sound: true };

  constructor(
    private readonly notifications: RestTimerNotifications,
    private readonly now = Date.now,
  ) {}

  private telemetry?: { owner: string; fields: Omit<StudentProps<"timer">, "stage"> };
  private event(stage: StudentProps<"timer">["stage"], delta?: number) {
    if (!this.telemetry) return;
    studentAction("timer", { ...this.telemetry.fields, stage, delta_sec: delta }, this.telemetry.owner);
    if (stage === "stop" || stage === "elapsed" || stage === "workout_end") this.telemetry = undefined;
  }
  start(
    seconds: number,
    body: string,
    context: Omit<StudentProps<"timer">, "stage">,
    triggerSetId: string,
    tappedAt?: number,
  ) {
    if (this.endAt !== null) this.stop();
    this.notifications.bindDay?.(typeof context.plan_day_id === "string" ? context.plan_day_id : triggerSetId);
    this.triggerSetId = triggerSetId;
    this.body = body;
    this.total = Math.max(
      0,
      Math.min(TRAINING_LIMITS.restMaximumSeconds, seconds),
    );
    const owner = studentScope();
    if (owner) {
      this.telemetry = { owner, fields: { ...context, operation_id: operationId(), offset_min: -new Date().getTimezoneOffset(), start_sec: this.total } };
      this.event("start");
    }
    this.endAt = (tappedAt ?? this.now()) + this.total * 1_000;
    this.doneAt = null;
    // A zero-second check still sounds at expiry, but the check already vibrated.
    this.zeroSecondCheck = this.total === 0;
    this.lastRemaining = Math.max(1, this.total);
    this.sync();
    this.publish();
  }
  private restored = false;
  /** Restore a locally owned timer without starting a second rest or emitting a plan event. */
  restore(saved: { end: number; total: number; body: string; trigger: number } | null) {
    if (!this.restored) {
      this.restored = true;
      const { skipped, endAtEpochMs } = this.notifications.consumeState();
      if (skipped) saved = null;
      else if (saved && endAtEpochMs !== null && endAtEpochMs > saved.end) {
        saved = { ...saved, total: saved.total + (endAtEpochMs - saved.end) / 1000, end: endAtEpochMs };
      }
    }
    if (!saved || saved.end <= this.now()) {
      if (this.endAt !== null) this.close();
      return;
    }
    if (this.endAt === saved.end && this.triggerSetId === String(saved.trigger)) return;
    this.endAt = saved.end;
    this.triggerSetId = String(saved.trigger);
    this.body = saved.body;
    this.total = saved.total;
    this.doneAt = null;
    this.lastRemaining = this.remainingSeconds();
    this.sync();
    this.publish();
  }
  deadline() {
    return this.endAt === null ? null : { end: this.endAt, total: this.total };
  }
  close() {
    this.triggerSetId = null;
    this.endAt = null;
    this.doneAt = null;
    if (this.permitted) this.notifications.hide();
    this.publish();
  }
  stop() {
    this.event("stop");
    this.close();
  }
  clearSet(setId: string) {
    if (this.triggerSetId === setId) this.stop();
  }
  completeToday() {
    this.event("workout_end");
    this.close();
  }
  setAlerts(alerts: RestAlerts) {
    this.alerts = { vibration: alerts.vibration, sound: alerts.sound };
    this.sync();
  }
  tick(): RestAlerts {
    if (!this.active) return { vibration: false, sound: false };
    const remaining = this.remainingSeconds();
    const crossed =
      this.endAt !== null &&
      this.doneAt === null &&
      remaining < this.lastRemaining;
    const alert = {
      vibration:
        crossed && remaining <= 10 && !this.zeroSecondCheck && this.alerts.vibration,
      sound: this.active && crossed && remaining === 0 && this.alerts.sound,
    };
    this.lastRemaining = remaining;
    if (
      this.endAt !== null &&
      this.remainingSeconds() === 0 &&
      this.doneAt === null
    ) {
      this.event("elapsed");
      this.doneAt = this.endAt;
      if (this.active && this.permitted) this.notifications.hide();
    }
    if (this.doneAt !== null && this.now() - this.doneAt >= 3_000) this.close();
    this.publish();
    return alert;
  }
  snapshot(): RestTimerSnapshot {
    return {
      phase:
        this.endAt === null
          ? "idle"
          : this.doneAt === null
            ? "running"
            : "done",
      remaining: this.remainingSeconds(),
      total: this.total,
      body: this.body,
    };
  }
  private sync() {
    if (!this.permitted || this.endAt === null) return;
    if (this.remainingSeconds() === 0)
      this.notifications.hide();
    else if (!this.active)
      this.notifications.show(this.endAt, this.body, this.alerts);
  }
  adjust(delta: number) {
    if (this.endAt === null || this.doneAt !== null) return;
    const seconds = Math.max(
      0,
      Math.min(
        TRAINING_LIMITS.restMaximumSeconds,
        this.remainingSeconds() + delta,
      ),
    );
    const change = seconds - this.remainingSeconds();
    if (change !== 0) this.event(change > 0 ? "add" : "subtract", Math.abs(change));
    this.total = Math.max(
      seconds,
      this.total + seconds - this.remainingSeconds(),
    );
    this.endAt = this.now() + seconds * 1_000;
    this.zeroSecondCheck = false;
    this.lastRemaining = seconds === 0 ? 1 : seconds;
    this.sync();
    this.publish();
  }
  remainingSeconds() {
    return Math.max(
      0,
      Math.ceil(((this.endAt ?? this.now()) - this.now()) / 1_000),
    );
  }
  setActive(active: boolean, permitted: boolean) {
    if (active === this.active && permitted === this.permitted) return;
    if (active && !this.active && permitted && this.endAt !== null) {
      const state = this.notifications.consumeState();
      if (state.skipped) this.stop();
      else if (state.endAtEpochMs !== null && this.endAt !== null) {
        const change = Math.round((state.endAtEpochMs - this.endAt) / 1_000);
        if (change > 0) this.event("add", change);
        this.total = Math.max(
          0,
          this.total + (state.endAtEpochMs - this.endAt) / 1_000,
        );
        this.endAt = state.endAtEpochMs;
      }
      this.notifications.hide();
    }
    if (active && !this.active) this.lastRemaining = this.remainingSeconds();
    this.active = active;
    this.permitted = permitted;
    this.sync();
    this.publish();
  }
}

/** Tracks the first settings disk presentation per student on this device. */
export class RestRingIntroduction {
  private lastWrite: Promise<void> = Promise.resolve();

  private constructor(
    private readonly studentId: string,
    private settingsSeen: boolean,
  ) {}
  static async load(studentId: string) {
    const raw = await AsyncStorage.getItem(
      `meetpr.rest-ring.intro.v1.${studentId}`,
    );
    let settingsSeen = false;
    try {
      if (raw) settingsSeen = JSON.parse(raw)?.settingsSeen === true;
    } catch {
      /* Treat a corrupt record as unseen. */
    }
    return new RestRingIntroduction(studentId, settingsSeen);
  }
  snapshot() {
    return { settings: !this.settingsSeen };
  }
  markSettingsShown() {
    this.settingsSeen = true;
    return this.save();
  }
  retryPendingWrite() {
    return this.lastWrite.catch(() => this.save());
  }
  private save() {
    this.lastWrite = AsyncStorage.setItem(
      `meetpr.rest-ring.intro.v1.${this.studentId}`,
      JSON.stringify({ settingsSeen: this.settingsSeen }),
    );
    return this.lastWrite;
  }
}
