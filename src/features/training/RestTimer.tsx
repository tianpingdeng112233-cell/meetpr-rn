import { studentAction } from "@/analytics/student-action";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import {
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import {
  Animated,
  AppState,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Circle } from "react-native-svg";
import AsyncStorage from "@/demo/storage";
import { font, useColors, useTheme } from "@/design";
import { t } from "@/i18n";
import { RestTimerSettingsScreen } from "@/features/settings/RestTimerSettingsScreen";
import {
  readRestPreference,
  writeRestPreference,
} from "@/features/settings/storage";
import {
  durationText,
  type RestTimerPreference,
} from "@/features/settings/rest-timer";
import { resolveRestSeconds } from "./policy";
import { RestRingIntroduction, RestTimerSession } from "./rest-timer-session";
import { StartupOverlayContext } from "@/navigation/startup-overlay";
import {
  playRestCompletionSound,
  restNotificationPermission,
  restTimerNotifications,
} from "./rest-timer-notification";

const POSITION_KEY = "meetpr.rest-ring.position.v1";
/** Floating ring diameter; edges keep 16 from the screen side and 12 from the header / completion button. */
const RING = 76;
const EDGE = 16;
type Position = { side: "left" | "right"; y: number | null };
type RestTarget = {
  exerciseName: string;
  dayId?: string;
  exerciseId?: string;
  prescribed?: number | null;
  accessory: boolean;
};
export type RestTimerHandle = {
  startForSet(target: RestTarget, setId: string): void;
  clearSet(setId: string): void;
};
type Props = RestTarget & {
  ref?: Ref<RestTimerHandle>;
  studentId: string;
  visible: boolean;
  startupBlocked?: boolean;
  onBusyChange?: (busy: boolean) => void;
  top?: number;
  bottom?: number;
  completionSignal?: number;
};

function timerContext({ dayId, exerciseId, accessory }: RestTarget) {
  return {
    plan_day_id: dayId,
    exercise_id: exerciseId,
    kind: accessory ? "accessory" : "main",
  } as const;
}

function ProgressRing({
  size,
  stroke,
  progress,
}: {
  size: number;
  stroke: number;
  progress: number;
}) {
  const colors = useColors();
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  return (
    <Svg
      pointerEvents="none"
      width={size}
      height={size}
      style={StyleSheet.absoluteFill}
    >
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={colors.borderStrong}
        strokeWidth={stroke}
      />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={colors.accent}
        strokeWidth={stroke}
        strokeDasharray={`${circumference} ${circumference}`}
        strokeDashoffset={circumference * (1 - progress)}
        rotation={-90}
        origin={`${size / 2}, ${size / 2}`}
      />
    </Svg>
  );
}

export function RestTimer({
  ref,
  studentId,
  exerciseName, dayId, exerciseId,
  prescribed,
  accessory,
  visible,
  startupBlocked = false,
  onBusyChange,
  top = 0,
  bottom = 94,
  completionSignal = 0,
}: Props) {
  const shellBlocked = useContext(StartupOverlayContext);
  const available = visible && !startupBlocked && !shellBlocked;
  const [appActive, setAppActive] = useState(
    AppState.currentState !== "background",
  );
  const canPresent = available && appActive;
  const colors = useColors();
  const { scheme } = useTheme();
  const window = useWindowDimensions();
  const [area, setArea] = useState({
    width: window.width,
    height: window.height,
  });
  const [preference, setPreference] = useState<RestTimerPreference | null>(
    null,
  );
  const [introduction, setIntroduction] = useState<RestRingIntroduction | null>(
    null,
  );
  const [hint, setHint] = useState(false);
  const [settings, setSettings] = useState<"first" | "manual" | null>(null);
  const [visitVisible, setVisitVisible] = useState(canPresent);
  if (visitVisible !== canPresent) {
    setVisitVisible(canPresent);
    if (canPresent) {
      const pending = introduction?.snapshot();
      if (settings !== "manual") setSettings(pending?.settings ? "first" : null);
      setHint(pending?.hint ?? false);
    }
  }
  const [expanded, setExpanded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [position, setPosition] = useState<Position>({
    side: "right",
    y: null,
  });
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [session] = useState(
    () => new RestTimerSession(restTimerNotifications),
  );
  const [snapshot, setSnapshot] = useState(() => session.snapshot());
  const [scale] = useState(() => new Animated.Value(1));
  const pressedAt = useRef<number | null>(null);
  const held = useRef(false);
  const dragging = useRef(false);
  const origin = useRef({ x: 0, y: 0 });
  const maxY = Math.max(top, area.height - bottom - 12 - RING);
  const clampY = (y: number) => Math.max(top, Math.min(maxY, y));
  const x = position.side === "left" ? EDGE : area.width - EDGE - RING;
  const y = clampY(position.y ?? maxY);
  const liveGeometry = useRef({ x, y, width: area.width, top, maxY });
  useEffect(() => {
    liveGeometry.current = { x, y, width: area.width, top, maxY };
  }, [x, y, area.width, top, maxY]);
  const resetScale = () =>
    Animated.timing(scale, {
      toValue: 1,
      duration: 100,
      useNativeDriver: true,
    }).start();
  // PanResponder stores callbacks; only native events read these refs. Same pattern as onboarding controls.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, gesture) =>
        Math.hypot(gesture.dx, gesture.dy) > 8,
      onPanResponderGrant: () => {
        dragging.current = true;
        held.current = true;
        origin.current = {
          x: liveGeometry.current.x,
          y: liveGeometry.current.y,
        };
        scale.setValue(1);
      },
      onPanResponderMove: (_, gesture) => {
        const geometry = liveGeometry.current;
        setDrag({
          x: Math.max(
            EDGE,
            Math.min(
              geometry.width - EDGE - RING,
              origin.current.x + gesture.dx,
            ),
          ),
          y: Math.max(
            geometry.top,
            Math.min(geometry.maxY, origin.current.y + gesture.dy),
          ),
        });
      },
      onPanResponderRelease: (_, gesture) => {
        const geometry = liveGeometry.current;
        const next: Position = {
          side:
            origin.current.x + gesture.dx + RING / 2 < geometry.width / 2
              ? "left"
              : "right",
          y: Math.max(
            geometry.top,
            Math.min(geometry.maxY, origin.current.y + gesture.dy),
          ),
        };
        setPosition(next);
        setDrag(null);
        void AsyncStorage.setItem(POSITION_KEY, JSON.stringify(next)).catch(
          () => {},
        );
      },
      onPanResponderTerminate: () => {
        setDrag(null);
        scale.setValue(1);
      },
    }),
  );

  useEffect(() => {
    let disposed = false;
    void Promise.all([
      readRestPreference(studentId),
      RestRingIntroduction.load(studentId),
      AsyncStorage.getItem(POSITION_KEY),
    ])
      .then(([saved, intro, rawPosition]) => {
        if (disposed) return;
        setPreference(saved);
        session.setAlerts(saved);
        setIntroduction(intro);
        setSettings(intro.snapshot().settings ? "first" : null);
        setHint(intro.snapshot().hint);
        try {
          const savedPosition = rawPosition ? JSON.parse(rawPosition) : null;
          if (
            (savedPosition?.side === "left" ||
              savedPosition?.side === "right") &&
            Number.isFinite(savedPosition.y)
          )
            setPosition(savedPosition);
        } catch {
          /* Invalid position falls back to the lower right. */
        }
      })
      .catch(() => {
        if (!disposed) setLoadError(true);
      });
    return () => {
      disposed = true;
    };
  }, [studentId, loadAttempt, session]);

  useEffect(() => {
    const unsubscribe = session.subscribe((next) => {
      setSnapshot(next);
      if (next.phase !== "running") setExpanded(false);
    });
    const update = () => {
      const alerts = session.tick();
      if (alerts.vibration) Vibration.vibrate(80);
      if (alerts.sound) playRestCompletionSound();
    };
    const change = (state: string) => {
      setAppActive(state === "active");
      session.setActive(state === "active", restNotificationPermission());
      update();
    };
    change(AppState.currentState ?? "active");
    const listener = AppState.addEventListener("change", change);
    const interval = setInterval(update, 200);
    return () => {
      unsubscribe();
      listener.remove();
      clearInterval(interval);
      session.close();
    };
  }, [session]);
  // A local check can finish before the initial preference read.
  const pendingCheck = useRef<{ target: RestTarget; setId: string } | null>(
    null,
  );
  useEffect(() => {
    pendingCheck.current = null;
    session.completeToday();
  }, [completionSignal, session]);

  const standby = { exerciseName, dayId, exerciseId, prescribed, accessory };
  const context = timerContext(standby);
  const start = useCallback(
    (target: RestTarget, setId?: string) => {
      if (!preference) {
        if (setId) pendingCheck.current = { target, setId };
        return;
      }
      pendingCheck.current = null;
      const fields = timerContext(target);
      setHint(false);
      session.start(
        resolveRestSeconds({ ...target, preference }),
        target.exerciseName,
        { ...fields, preset_sec: preference[fields.kind] },
        setId,
      );
    },
    [preference, session],
  );
  useEffect(() => {
    const check = pendingCheck.current;
    if (check && preference) start(check.target, check.setId);
  }, [preference, start]);
  useImperativeHandle(
    ref,
    () => ({
      startForSet: start,
      clearSet(setId) {
        if (pendingCheck.current?.setId === setId) pendingCheck.current = null;
        session.clearSet(setId);
      },
    }),
    [session, start],
  );
  const openSettings = () => {
    studentAction("timer", { ...context, stage: "open" });
    setHint(false);
    setExpanded(false);
    setSettings("manual");
  };
  const press = () => {
    if (
      held.current ||
      dragging.current ||
      (pressedAt.current !== null && Date.now() - pressedAt.current > 250)
    )
      return;
    if (!preference) {
      setLoadError(false);
      setLoadAttempt((attempt) => attempt + 1);
      return;
    }
    setHint(false);
    session.tick();
    const state = session.snapshot();
    if (state.phase === "running") { studentAction("timer", { ...context, stage: "open" }); setExpanded(true); }
    else if (state.phase === "done") session.close();
    else start(standby);
    setSnapshot(session.snapshot());
  };
  const adjust = (delta: number) => {
    session.adjust(delta);
    setSnapshot(session.snapshot());
  };
  const stop = () => {
    session.stop();
    setSnapshot(session.snapshot());
    setExpanded(false);
  };
  const save = async (next: RestTimerPreference) => {
    await writeRestPreference(studentId, next);
    await introduction?.retryPendingWrite();
    setPreference(next);
    session.setAlerts(next);
    setHint(introduction?.snapshot().hint ?? false);
    setSettings(null);
  };
  const duration = resolveRestSeconds({
    prescribed,
    preference: preference ?? undefined,
    accessory,
  });
  const running = snapshot.phase === "running";
  const done = snapshot.phase === "done";
  const progress = done
    ? 1
    : Math.max(
        0,
        Math.min(1, snapshot.remaining / Math.max(1, snapshot.total)),
      );
  const ringLeft = drag?.x ?? x;
  const hintOnRight = ringLeft + RING / 2 < area.width / 2;
  const hintText = scheme === "light" ? colors.holdTrack : colors.textPrimary;
  const settingsVisible = canPresent && !!preference && settings === "first";
  const busy = running || settingsVisible || settings === "manual";
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  const hintVisible =
    canPresent && !!preference && hint && !settings && !running && !done;
  useEffect(() => {
    if (!canPresent || !introduction) return;
    return () => {
      void introduction.retryPendingWrite().catch(() => {});
    };
  }, [canPresent, introduction]);
  if (!available) return null;
  return (
    <View
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}
      onLayout={(event) => setArea(event.nativeEvent.layout)}
    >
      {preference || loadError ? (
        <View
          {...pan.panHandlers}
          style={{
            position: "absolute",
            left: drag?.x ?? x,
            top: drag?.y ?? y,
            width: RING,
            height: RING,
          }}
        >
          {hintVisible ? (
            // Anchored to the ring's inner edge with an 8pt gap; follows drags and flips sides at the midline.
            <View
              testID="rest-ring-hint"
              onLayout={() => {
                if (introduction?.snapshot().hint) {
                  void introduction.markHintShown().catch(() => {});
                }
              }}
              pointerEvents="none"
              style={{
                position: "absolute",
                [hintOnRight ? "left" : "right"]: RING + 8,
                top: 0,
                height: RING,
                justifyContent: "center",
                alignItems: hintOnRight ? "flex-start" : "flex-end",
                width: area.width - (EDGE * 2 + RING + 8),
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor:
                    scheme === "light"
                      ? colors.gold200
                      : colors.surfaceElevated,
                  borderWidth: scheme === "light" ? 1 : 0,
                  borderColor: colors.gold500,
                }}
              >
                {hintOnRight ? (
                  <MaterialCommunityIcons
                    name="arrow-left"
                    size={14}
                    color={hintText}
                  />
                ) : null}
                <Text style={{ ...font.body(12), color: hintText }}>
                  {t("training.restRing.hint")}
                </Text>
                {hintOnRight ? null : (
                  <MaterialCommunityIcons
                    name="arrow-right"
                    size={14}
                    color={hintText}
                  />
                )}
              </View>
            </View>
          ) : null}
          <Animated.View style={{ transform: [{ scale }] }}>
            <Pressable
              testID="rest-ring"
              accessibilityRole="button"
              accessibilityLabel={
                loadError
                  ? t("training.restRing.loadError")
                  : t(
                      running
                        ? "training.restRing.expand"
                        : done
                          ? "student.restTimerOverlay.copy003"
                          : "training.restRing.start",
                    )
              }
              accessibilityHint={t("training.restRing.hint")}
              accessibilityValue={{
                text: durationText(running ? snapshot.remaining : duration),
              }}
              delayLongPress={500}
              onPress={press}
              onPressIn={() => {
                pressedAt.current = Date.now();
                held.current = false;
                dragging.current = false;
                Animated.timing(scale, {
                  toValue: 1.06,
                  duration: 500,
                  useNativeDriver: true,
                }).start();
              }}
              onPressOut={resetScale}
              onLongPress={() => {
                if (dragging.current || !preference) return;
                held.current = true;
                Vibration.vibrate(30);
                openSettings();
              }}
              accessibilityActions={[
                { name: "longpress", label: t("training.restRing.settings") },
              ]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === "longpress")
                  openSettings();
              }}
              style={{
                width: RING,
                height: RING,
                borderRadius: RING / 2,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: colors.surfaceRaised,
                borderWidth: running || done ? 0 : 1.5,
                borderColor: colors.accent,
              }}
            >
              {running || done ? (
                <ProgressRing size={RING} stroke={5} progress={progress} />
              ) : (
                <MaterialCommunityIcons
                  name={loadError ? "reload" : "timer-outline"}
                  size={24}
                  color={colors.accent}
                />
              )}
              <Text
                style={{
                  ...font.mono(done ? 15 : running ? 20 : 14, "bold"),
                  textAlign: "center",
                  color:
                    running && snapshot.remaining <= 10
                      ? colors.accent
                      : colors.textPrimary,
                }}
              >
                {done
                  ? t("training.restRing.done")
                  : durationText(running ? snapshot.remaining : duration)}
              </Text>
            </Pressable>
          </Animated.View>
        </View>
      ) : null}
      {expanded && running ? (
        <Modal
          transparent
          visible
          animationType="fade"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={() => setExpanded(false)}
        >
          <View style={styles.center}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("training.restRing.collapse")}
              onPress={() => setExpanded(false)}
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.chatImageBackground, opacity: 0.6 },
              ]}
            />
            <View style={{ width: 280, height: 280 }}>
              <View
                style={{
                  width: 280,
                  height: 280,
                  borderRadius: 140,
                  backgroundColor: colors.surfaceElevated,
                  alignItems: "center",
                }}
              >
                <ProgressRing size={280} stroke={8} progress={progress} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("training.restRing.settings")}
                  onPress={openSettings}
                  style={{
                    marginTop: 14,
                    width: 44,
                    height: 44,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <MaterialCommunityIcons
                    name="cog-outline"
                    size={20}
                    color={colors.textSecondary}
                  />
                </Pressable>
                <Text
                  numberOfLines={1}
                  style={{
                    width: 220,
                    textAlign: "center",
                    ...font.body(12),
                    color: colors.textSecondary,
                  }}
                >
                  {t("training.restRing.context", [
                    snapshot.body,
                    durationText(snapshot.total),
                  ])}
                </Text>
                <Text
                  style={{
                    ...font.mono(60, "bold"),
                    lineHeight: 78,
                    color:
                      snapshot.remaining <= 10
                        ? colors.accent
                        : colors.textPrimary,
                  }}
                >
                  {durationText(snapshot.remaining)}
                </Text>
                <View style={{ flexDirection: "row", gap: 12, marginTop: 4 }}>
                  {([-15, 0, 15] as const).map((delta) => (
                    <Pressable
                      key={delta}
                      accessibilityRole="button"
                      accessibilityLabel={
                        delta === 0
                          ? t("training.restRing.end")
                          : `${delta > 0 ? "+" : "-"}15s`
                      }
                      onPress={() => (delta === 0 ? stop() : adjust(delta))}
                      style={{
                        width: 56,
                        height: 56,
                        borderRadius: 28,
                        borderWidth: delta === 0 ? 0 : 1,
                        borderColor: colors.borderStrong,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor:
                          delta === 0 ? colors.holdTrack : colors.surfaceRaised,
                      }}
                    >
                      <Text
                        style={{
                          ...font.body(13, "bold"),
                          color:
                            delta === 0
                              ? colors.inkOnCTAFill
                              : colors.textPrimary,
                        }}
                      >
                        {delta === 0
                          ? t("training.restRing.end")
                          : `${delta > 0 ? "+" : "-"}15s`}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <Text
                style={{
                  position: "absolute",
                  top: 296,
                  width: 280,
                  textAlign: "center",
                  ...font.body(12),
                  color: colors.videoReviewedText,
                }}
              >
                {t("training.restRing.collapse")}
              </Text>
            </View>
          </View>
        </Modal>
      ) : null}
      {(settingsVisible || settings === "manual") && preference ? (
        <RestTimerSettingsScreen
          initial={preference}
          onSave={save}
          onShow={() => {
            if (settingsVisible && introduction?.snapshot().settings) {
              studentAction("timer", { ...context, stage: "guide" });
              void introduction.markSettingsShown().catch(() => {});
            }
          }}
        />
      ) : null}
    </View>
  );
}
const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
