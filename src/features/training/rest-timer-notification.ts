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
  hide(): void;
  consumeState(): RestTimerNativeState;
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
): RestTimerNotifications {
  const source = workoutId ? "self" : "coached";
  return {
    show: (endAtEpochMs, body, alerts) =>
      nativeModule()?.show(
        endAtEpochMs,
        body,
        {
          source,
          owner,
          workoutId: workoutId ?? "",
          title: t("training.restNotification.title"),
          completeTitle: t("student.restTimerOverlay.copy003"),
          completeBody: t("training.restNotification.completeBody"),
          skip: t("training.restRing.end"),
          add: t("training.restNotification.add"),
          timerChannel: t("training.restNotification.timerChannel"),
          completeChannel: t("training.restNotification.completeChannel"),
        },
        alerts,
      ),
    hide: () => nativeModule()?.hide(),
    consumeState: () => {
      const state = nativeModule()?.consumeState() as
        (RestTimerNativeState & RestOrigin) | undefined;
      if (
        !state ||
        (state.source &&
          (state.source !== source ||
            state.owner !== owner ||
            state.workoutId !== (workoutId ?? "")))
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
