import { studentAction } from "@/analytics/student-action";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useContext, useEffect, useRef, useState } from "react";
import { Modal } from '@/navigation/student-visibility';
import {
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutRectangle,
} from "react-native";
import { SafeAreaInsetsContext, type EdgeInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { font, useColors } from "@/design";
import { useReducedMotion } from "@/design/useReducedMotion";
import { t } from "@/i18n";
import {
  clampRestSeconds,
  durationText,
  type RestTimerPreference,
} from "./rest-timer";

const durations = Array.from({ length: 39 }, (_, index) => 30 + index * 15);
const DISC_SIZE = 340;

/** All rectangles are in the full-screen modal's coordinate system. */
export function firstSettingsOffset(
  { width, height }: { width: number; height: number },
  insets: EdgeInsets,
  diameter: number,
  ring: LayoutRectangle,
  label: LayoutRectangle,
  footer = 0,
): number | null {
  const cx = width / 2;
  const cy = height / 2;
  const radius = diameter / 2;
  if (cx - radius < Math.max(insets.left, insets.right)) return null;
  const minY = insets.top + radius;
  const maxY = height - insets.bottom - radius - footer;
  if (minY > maxY) return null;
  let above = Math.min(cy, maxY);
  let below = Math.max(cy, minY);
  for (const rect of [ring, label]) {
    if (
      rect.width <= 0 || rect.height <= 0 ||
      rect.x < insets.left || rect.x + rect.width > width - insets.right ||
      rect.y < insets.top || rect.y + rect.height > height - insets.bottom
    ) return null;
    // A save error occupies a rectangular strip below the disk.
    if (footer > 0 && rect.x < cx + radius && rect.x + rect.width > cx - radius) {
      above = Math.min(above, rect.y - radius - footer - 4);
    }
    // Distance to the closest point of the rectangle, including the 12 dp gap.
    const dx = Math.max(rect.x - cx, cx - rect.x - rect.width, 0);
    if (dx >= radius + 12) continue;
    const dy = Math.sqrt((radius + 12) ** 2 - dx ** 2);
    above = Math.min(above, rect.y - dy);
    below = Math.max(below, rect.y + rect.height + dy);
  }
  const preferAbove = ring.y + ring.height / 2 >= cy;
  if (preferAbove && above >= minY) return above - cy;
  if (below <= maxY) return below - cy;
  return above >= minY ? above - cy : null;
}

// Leave the actual idle ring visible through the scrim, with no second copy.
function RingScrim({ frame, ring }: { frame: LayoutRectangle; ring: LayoutRectangle }) {
  const colors = useColors();
  const r = ring.width / 2;
  const y = ring.y + r;
  return (
    <Svg width="100%" height="100%" pointerEvents="none">
      <Path
        fill={colors.chatImageBackground}
        fillRule="evenodd"
        d={`M0 0 H${frame.width} V${frame.height} H0 Z
            M${ring.x} ${y} a${r} ${r} 0 1 0 ${ring.width} 0 a${r} ${r} 0 1 0 -${ring.width} 0 Z`}
      />
    </Svg>
  );
}

function RingPulse({ ring }: { ring: LayoutRectangle }) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    progress.setValue(0);
    const pulse = Animated.loop(Animated.timing(progress, {
      toValue: 1,
      duration: 1800,
      easing: Easing.out(Easing.ease),
      isInteraction: false,
      useNativeDriver: true,
    }));
    pulse.start();
    return () => pulse.stop();
  }, [progress, reduced]);
  if (reduced) return null;
  return (
    <Animated.View
      testID="rest-ring-pulse"
      importantForAccessibility="no"
      style={{
        position: "absolute",
        left: ring.x - 2,
        top: ring.y - 2,
        width: ring.width + 4,
        height: ring.height + 4,
        borderRadius: ring.width / 2 + 2,
        borderWidth: 2,
        borderColor: colors.accent,
        opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }),
        transform: [{ scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
      }}
    />
  );
}

function DurationWheel({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const colors = useColors();
  const scroll = useRef<ScrollView>(null);
  const [initialOffset] = useState(() => ((value - 30) / 15) * 34);
  const selectOffset = (offset: number) =>
    onChange(clampRestSeconds(30 + Math.round(offset / 34) * 15));
  return (
    <View style={{ width: 112, alignItems: "center", gap: 8 }}>
      <Text style={{ ...font.body(13), color: colors.textSecondary }}>
        {label}
      </Text>
      <View
        style={{ height: 102, width: 112 }}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{
          min: 30,
          max: 600,
          now: value,
          text: durationText(value),
        }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(event) => {
          const next = clampRestSeconds(
            value + (event.nativeEvent.actionName === "increment" ? 15 : -15),
          );
          onChange(next);
          scroll.current?.scrollTo({
            y: ((next - 30) / 15) * 34,
            animated: false,
          });
        }}
      >
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 34,
            height: 34,
            width: 112,
            borderRadius: 10,
            backgroundColor: colors.surfaceRaised,
          }}
        />
        <ScrollView
          ref={scroll}
          showsVerticalScrollIndicator={false}
          snapToInterval={34}
          decelerationRate="fast"
          contentOffset={{ x: 0, y: initialOffset }}
          contentContainerStyle={{ paddingVertical: 34 }}
          onScroll={(event) => selectOffset(event.nativeEvent.contentOffset.y)}
          scrollEventThrottle={16}
          onMomentumScrollEnd={(event) => {
            const offset = Math.max(
              0,
              Math.min(
                38 * 34,
                Math.round(event.nativeEvent.contentOffset.y / 34) * 34,
              ),
            );
            selectOffset(offset);
            scroll.current?.scrollTo({ y: offset, animated: false });
          }}
        >
          {durations.map((seconds) => (
            <View
              key={seconds}
              style={{
                height: 34,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Text
                style={{
                  ...font.mono(
                    seconds === value ? 22 : 16,
                    seconds === value ? "bold" : "regular",
                  ),
                  color:
                    seconds === value ? colors.textPrimary : colors.textMuted,
                }}
              >
                {durationText(seconds)}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

export function RestTimerSettingsScreen({
  initial,
  firstRing,
  onSave,
  onShow,
}: {
  initial: RestTimerPreference;
  firstRing?: LayoutRectangle | null;
  onSave: (preference: RestTimerPreference) => Promise<void>;
  onShow?: () => void;
}) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  const insets = useContext(SafeAreaInsetsContext);
  const modal = useRef<View>(null);
  const [frame, setFrame] = useState<LayoutRectangle | null>(null);
  const [text, setText] = useState<LayoutRectangle | null>(null);
  const [error, setError] = useState(false);
  const [footer, setFooter] = useState(0);
  const measureFrame = () => {
    modal.current?.measureInWindow((x, y, width, height) => {
      setFrame(width && height ? { x, y, width, height } : null);
    });
  };
  const scale = Math.min(1, (width - 12) / DISC_SIZE);
  const diameter = DISC_SIZE * scale;
  const ring = firstRing && frame && {
    ...firstRing, x: firstRing.x - frame.x, y: firstRing.y - frame.y,
  };
  const label = ring && frame && text && {
    ...text,
    x: ring.x + ring.width / 2 < frame.width / 2
      ? ring.x + ring.width + 20 : ring.x - 20 - text.width,
    y: ring.y + (ring.height - text.height) / 2,
  };
  const shift = frame && insets && ring && label && (!error || footer > 0)
    ? firstSettingsOffset(frame, insets, diameter, ring, label, error ? footer * scale : 0)
    : null;
  const showCue = shift !== null;
  const [value, setValue] = useState(initial);
  const latest = useRef(value);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const change = (next: RestTimerPreference) => {
    latest.current = next;
    setValue(next);
  };
  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(false);
    try {
      const next = latest.current;
      await onSave(next);
      for (const kind of ["main", "accessory"] as const) {
        if (next[kind] !== initial[kind]) studentAction("timer", {stage:"setting", setting:"duration", kind, preset_sec:next[kind]});
      }
      for (const setting of ["sound", "vibration"] as const) {
        if (next[setting] !== initial[setting]) studentAction("timer", {stage:"setting", setting, is_enabled:next[setting]});
      }
    } catch {
      setError(true);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };
  return (
    <Modal
      transparent
      visible
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onShow={onShow}
      onRequestClose={() => void save()}
    >
      <View
        ref={modal}
        testID="rest-settings-frame"
        onLayout={firstRing !== undefined ? measureFrame : undefined}
        style={styles.center}
      >
        <Pressable
          testID="rest-settings-dismiss"
          accessibilityRole="button"
          accessibilityLabel={t("training.restRing.save")}
          disabled={busy}
          onPress={(event) => {
            // Let touches in the transparent corners reach this same backdrop.
            if (showCue && frame && event?.nativeEvent) {
              const { locationX, locationY } = event.nativeEvent;
              const dx = locationX - frame.width / 2;
              const dy = locationY - frame.height / 2 - shift;
              if (Math.hypot(dx, dy) <= diameter / 2) return;
            }
            void save();
          }}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: showCue ? undefined : colors.chatImageBackground, opacity: 0.6 },
          ]}
        >
          {showCue && frame && ring && <RingScrim frame={frame} ring={ring} />}
        </Pressable>
        {ring && (
          <View testID="rest-settings-cue" pointerEvents="none" style={StyleSheet.absoluteFill}>
            {showCue && <RingPulse ring={ring} />}
            <Text
              accessible={showCue}
              importantForAccessibility={showCue ? "yes" : "no"}
              numberOfLines={1}
              onLayout={({ nativeEvent: { layout } }) => setText(layout)}
              style={{
                position: "absolute",
                left: label?.x ?? 0,
                top: label?.y ?? 0,
                opacity: showCue ? 1 : 0,
                ...font.body(15, "medium"),
                color: colors.videoReviewedText,
              }}
            >
              {t("training.restRing.tapToReopen")}
            </Text>
          </View>
        )}
        <View
          testID="rest-settings-disc"
          pointerEvents={showCue ? "box-none" : "auto"}
          style={{
            width: DISC_SIZE,
            height: DISC_SIZE,
            top: shift ?? 0,
            transform: [{ scale }],
          }}
        >
          <View
            pointerEvents={busy ? "none" : showCue ? "box-none" : "auto"}
            style={[
              styles.disc,
              {
                backgroundColor: colors.surfaceElevated,
                borderColor: colors.borderStrong,
              },
            ]}
          >
            <Text
              style={{
                ...font.body(14, "bold"),
                color: colors.textSecondary,
                marginTop: 30,
              }}
            >
              {t("training.restRing.settings")}
            </Text>
            <View style={{ flexDirection: "row", gap: 16, marginTop: 16 }}>
              <DurationWheel
                label={t("training.restRing.main")}
                value={value.main}
                onChange={(main) => change({ ...latest.current, main })}
              />
              <DurationWheel
                label={t("training.restRing.accessory")}
                value={value.accessory}
                onChange={(accessory) =>
                  change({ ...latest.current, accessory })
                }
              />
            </View>
            <View style={{ flexDirection: "row", gap: 16, marginTop: 20 }}>
              {(["vibration", "sound"] as const).map((key) => (
                <View
                  key={key}
                  style={{ width: 72, alignItems: "center", gap: 6 }}
                >
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityLabel={t(`training.restRing.${key}`)}
                    accessibilityState={{ checked: value[key] }}
                    onPress={() =>
                      change({ ...latest.current, [key]: !latest.current[key] })
                    }
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 24,
                      borderWidth: value[key] ? 0 : 1,
                      borderColor: colors.borderStrong,
                      backgroundColor: value[key]
                        ? colors.accent
                        : colors.surfaceRaised,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <MaterialCommunityIcons
                      name={key === "vibration" ? "vibrate" : "volume-high"}
                      size={22}
                      color={
                        value[key] ? colors.holdTrack : colors.textSecondary
                      }
                    />
                  </Pressable>
                  <Text
                    style={{ ...font.body(11), color: colors.textSecondary }}
                  >{`${t(`training.restRing.${key}`)} · ${t(value[key] ? "training.restRing.on" : "training.restRing.off")}`}</Text>
                </View>
              ))}
            </View>
          </View>
          {error && (
            <Text
              accessibilityLiveRegion="polite"
              onLayout={firstRing !== undefined ? ({ nativeEvent: { layout } }) => {
                setFooter(layout.y + layout.height - DISC_SIZE);
              } : undefined}
              style={{
                position: "absolute",
                top: DISC_SIZE + 16,
                width: DISC_SIZE,
                textAlign: "center",
                ...font.body(12),
                color: colors.videoReviewedText,
              }}
            >
              {t("training.restRing.saveError")}
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  disc: {
    width: DISC_SIZE,
    height: DISC_SIZE,
    borderRadius: DISC_SIZE / 2,
    borderWidth: 1,
    alignItems: "center",
  },
});
