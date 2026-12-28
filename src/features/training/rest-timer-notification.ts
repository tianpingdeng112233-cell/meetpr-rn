import { requireOptionalNativeModule } from "expo-modules-core";
import { t } from "@/i18n";
import type {
  RestAlerts,
  RestTimerNativeState,
  RestTimerNotifications,
} from "./rest-timer-session";

export type RestOrigin = {
  source: "self" | "coached";
  owner?: string;
  workoutId?: string;
};
type NativeRestTimer = {
  show(
    endAtEpochMs: number,
    body: string,
    labels: Record<string, string>,
    alerts: RestAlerts,
  ): void;
  playCompletionSound(): void;
  hide(origin: RestOrigin): void;
  consumeState(origin: RestOrigin): (RestTimerNativeState & RestOrigin) | null;
  isPermissionGranted(): boolean;
  consumeOpenRequest(): RestOrigin | boolean | null;
  addListener(
    event: "onOpenTraining",
    listener: () => void,
  ): { remove(): void };
};
function nativeModule() {
  return requireOptionalNativeModule<NativeRestTimer>("RestTimerNotification");
}

export function restNotificationPermission(): boolean {
  return nativeModule()?.isPermissionGranted() ?? false;
}
export function notificationsFor(
  owner: string,
  workoutId?: string,
  visible = () => true,
): RestTimerNotifications {
  const source = workoutId ? "self" : "coached";
  let origin = { source, owner, workoutId: workoutId ?? "" } as const;
  return {
    bindDay: dayId => {
      if (source === "coached") origin = { source, owner, workoutId: dayId };
    },
    show: (endAtEpochMs, body, alerts) => {
      if (!visible()) return;
      nativeModule()?.show(
        endAtEpochMs,
        body,
        {
          ...origin,
          title: t("training.restNotification.title"),
          completeTitle: t("student.restTimerOverlay.copy003"),
          completeBody: t("training.restNotification.completeBody"),
          skip: t("training.restRing.end"),
          add: t("training.restNotification.add"),
          timerChannel: t("training.restNotification.timerChannel"),
          completeChannel: t("training.restNotification.completeChannel"),
        },
        alerts,
      );
    },
    hide: () => nativeModule()?.hide(origin),
    consumeState: () => {
      const state = nativeModule()?.consumeState(origin);
      if (
        !state ||
        state.source !== source || state.owner !== owner || state.workoutId !== origin.workoutId
      )
        return { endAtEpochMs: null, skipped: false };
      return state;
    },
  };
}
export const restTimerNotifications = notificationsFor("");

export function listenForRestNotificationOpen(
  openTraining: (origin: RestOrigin) => void,
): () => void {
  const module = nativeModule();
  if (!module) return () => undefined;
  const open = () => {
    const request = module.consumeOpenRequest();
    if (request)
      openTraining(request === true ? { source: "coached" } : request);
  };
  const subscription = module.addListener("onOpenTraining", open);
  open();
  return () => subscription.remove();
}

export function playRestCompletionSound() {
  nativeModule()?.playCompletionSound();
}
