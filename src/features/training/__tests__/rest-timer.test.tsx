import { afterEach, beforeEach, expect, test, jest } from "@jest/globals";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { AccessibilityInfo, AppState, Modal, StyleSheet, Text, Vibration, View } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { Path } from "react-native-svg";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { setLocaleOverride, t } from "@/i18n";
import { firstSettingsOffset, RestTimerSettingsScreen } from "@/features/settings/RestTimerSettingsScreen";
import { defaultRestPreference } from "@/features/settings/rest-timer";
import { readRestPreference, writeRestPreference } from "@/features/settings/storage";
import { RestTimer } from "../RestTimer";
import { RestRingIntroduction } from "../rest-timer-session";
import { StartupOverlayContext } from "@/navigation/startup-overlay";

jest.mock("@react-native-async-storage/async-storage", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
const mockNative = {
  show: jest.fn(),
  hide: jest.fn(),
  playCompletionSound: jest.fn(),
  isPermissionGranted: jest.fn(() => true),
  consumeState: jest.fn(
    (): { endAtEpochMs: number | null; skipped: boolean } => ({
      endAtEpochMs: null,
      skipped: false,
    }),
  ),
};
let appStateChanged: (state: "active" | "background") => void;
let renderer: ReactTestRenderer;
beforeEach(async () => {
  jest.useFakeTimers();
  AppState.currentState = "active";
  jest.clearAllMocks();
  jest
    .spyOn(
      jest.requireMock<typeof import("expo-modules-core")>("expo-modules-core"),
      "requireOptionalNativeModule",
    )
    .mockReturnValue(mockNative);
  mockNative.consumeState.mockReturnValue({
    endAtEpochMs: null,
    skipped: false,
  });
  jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
    appStateChanged = listener;
    return { remove: jest.fn() };
  });
  setLocaleOverride("en");
  await (await RestRingIntroduction.load("student")).markSettingsShown();
});
afterEach(async () => {
  act(() => renderer?.unmount());
  await AsyncStorage.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
  setLocaleOverride(null);
});
const props = {
  studentId: "student",
  exerciseName: "Bench",
  accessory: false,
  visible: true,
};
const ring = () =>
  renderer.root.findAll(
    (node) =>
      node.props.testID === "rest-ring" &&
      typeof node.props.onPress === "function",
  )[0];
const copy = () =>
  renderer.root.findAllByType(Text).map((node) => node.props.children);

test("the first settings cue uses the approved wording in all three languages", () => {
  const key = "training.restRing.holdToReopen";
  expect(t(key, [], "en")).toBe("Hold to reopen");
  expect(t(key, [], "zh")).toBe("长按可再次打开");
  expect(t(key, [], "zh-Hant")).toBe("長按可再次打開");
});

const insets = { top: 24, bottom: 24, left: 0, right: 0 };
function offset(width: number, height: number, y: number, left = false) {
  const ring = { x: left ? 16 : width - 92, y, width: 76, height: 76 };
  const label = { x: left ? 112 : width - 217, y: y + 28, width: 105, height: 20 };
  return firstSettingsOffset({ width, height }, insets, 340, ring, label);
}

test("first settings stay centered on the 393 × 852 board and clear both corners on small screens", () => {
  expect(offset(393, 852, 618)).toBe(0);
  for (const [width, height, y] of [[375, 667, 433], [360, 640, 406]]) {
    const shift = offset(width, height, y);
    expect(shift).toBeLessThan(0);
    expect(offset(width, height, y, true)).toBe(shift);
    const center = height / 2 + shift!;
    expect(center - 170).toBeGreaterThanOrEqual(insets.top);
    expect(Math.hypot(width / 2 - 92, y - center)).toBeGreaterThanOrEqual(182);
    expect(center + 170).toBeLessThanOrEqual(y + 28);
    // The disk's transparent corner can overlap the ring's bounding box.
    expect(center + 170).toBeGreaterThan(y);
  }
  expect(offset(360, 640, 158)).toBeGreaterThan(0);
  expect(offset(360, 640, 282)).toBeNull();
});

test("an asymmetric safe area can leave room on only the other side of the ring", () => {
  const shift = firstSettingsOffset(
    { width: 393, height: 800 },
    { ...insets, top: 70, bottom: 0 },
    340,
    { x: 301, y: 364, width: 76, height: 76 },
    { x: 175, y: 392, width: 106, height: 20 },
  );
  expect(shift).toBeGreaterThan(0);
  expect(400 + shift! + 170).toBeLessThanOrEqual(800);
});

const showSettings = () => act(async () => {
  renderer.root.findByType(Modal).props.onShow?.();
});
const expectIdleRingOnly = (duration = "3:00") => {
  expect(ring().props.accessibilityHint).toBe(t("training.restRing.hint"));
  expect(copy()).toContain(duration);
  expect(copy()).not.toContain(t("training.restRing.settings"));
  expect(copy()).not.toContain(t("training.restRing.hint"));
  expect(copy()).not.toContain("Hold to reopen");
};

const view = (id: string) => renderer.root.findAllByType(View).find(node => node.props.testID === id)!;
const cueText = () => renderer.root.findAllByType(Text).find(node => node.props.children === "Hold to reopen")!;

async function showFirstSettings(x = 16, y = 406, reduced = true) {
  jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(reduced);
  await AsyncStorage.setItem("meetpr.rest-ring.position.v1", JSON.stringify({ side: x < 180 ? "left" : "right", y: 310 }));
  await act(async () => {
    renderer = create(
      <SafeAreaInsetsContext.Provider value={insets}>
        <RestTimer {...props} studentId="new" />
      </SafeAreaInsetsContext.Provider>,
    );
  });
  // The training area, window and full-screen modal have different origins.
  const anchor = view("rest-ring-anchor");
  const modal = view("rest-settings-frame");
  (anchor.instance as View).measureInWindow = cb => cb(x + 4, y + 24, 76, 76);
  (modal.instance as View).measureInWindow = cb => cb(4, 24, 360, 640);
  await act(async () => {
    anchor.props.onLayout();
    modal.props.onLayout();
  });
  await showSettings();
  await act(async () => cueText().props.onLayout({ nativeEvent: { layout: { width: 118, height: 20 } } }));
}

test("only the first disk exposes the real ring and its readable cue; a tap over the ring saves and closes", async () => {
  await showFirstSettings();
  expect(StyleSheet.flatten(cueText().props.style)).toMatchObject({ left: 112, top: 434, opacity: 1 });
  expect(cueText().props.accessible).toBe(true);
  expect(view("rest-ring-anchor").props.importantForAccessibility).toBe("no-hide-descendants");
  expect(view("rest-ring-anchor").props.pointerEvents).toBe("none");
  expect(view("rest-settings-cue").props.pointerEvents).toBe("none");
  expect(StyleSheet.flatten(view("rest-settings-disc").props.style).top).toBeLessThan(0);
  await act(async () => renderer.root.findAll(node => node.props.accessibilityLabel === "Sound" && node.props.onPress)[0].props.onPress());
  const backdrop = renderer.root.findAll(node => node.props.testID === "rest-settings-dismiss" && node.props.onPress)[0];
  await act(async () => backdrop.props.onPress({ nativeEvent: { locationX: 54, locationY: 444 } }));
  expect((await readRestPreference("new")).sound).toBe(false);
  expectIdleRingOnly();
  await act(async () => ring().props.onLongPress());
  expect(copy()).toContain("Rest settings");
  expect(copy()).not.toContain("Hold to reopen");
  expect(StyleSheet.flatten(view("rest-settings-disc").props.style).top ?? 0).toBe(0);
});

test.each([false, true])("a right-hand ring keeps the measured label and respects reduced motion (%s)", async reduced => {
  await showFirstSettings(268, 406, reduced);
  expect(StyleSheet.flatten(cueText().props.style)).toMatchObject({ left: 130, top: 434, opacity: 1 });
  const cutout = renderer.root.findByType(Modal).findByType(Path);
  expect(cutout.props.fillRule).toBe("evenodd");
  expect(cutout.props.d).toContain("M268 444");
  const pulse = view("rest-ring-pulse");
  if (reduced) expect(pulse).toBeUndefined();
  else expect(StyleSheet.flatten(pulse.props.style)).toMatchObject({ left: 266, top: 404 });
});

test("a middle ring leaves the first disk centered with no visible or spoken reminder", async () => {
  await showFirstSettings(16, 282, false);
  expect(StyleSheet.flatten(view("rest-settings-disc").props.style).top).toBe(0);
  expect(renderer.root.findByType(Modal).findAllByType(Path)).toHaveLength(0);
  expect(view("rest-ring-pulse")).toBeUndefined();
  expect(StyleSheet.flatten(cueText().props.style).opacity).toBe(0);
  expect(cueText().props.importantForAccessibility).toBe("no");
  expect((await RestRingIntroduction.load("new")).snapshot().settings).toBe(false);
});

test("a failed first save clears the measured error footer and allows a second backdrop tap", async () => {
  await showFirstSettings();
  jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("storage busy"));
  const tap = () => act(async () => {
    renderer.root.findAll(node => node.props.testID === "rest-settings-dismiss" && node.props.onPress)[0]
      .props.onPress({ nativeEvent: { locationX: 160, locationY: 444 } });
  });
  await tap();
  const footer = renderer.root.findAllByType(Text).find(node => node.props.accessibilityLiveRegion === "polite")!;
  expect(footer.props.children).toBe("Could not save. Please try again.");
  expect(cueText().props.accessible).toBe(false);
  act(() => footer.props.onLayout({ nativeEvent: { layout: { height: 18, y: 356 } } }));
  const center = 320 + StyleSheet.flatten(view("rest-settings-disc").props.style).top;
  expect(center - 170).toBeGreaterThanOrEqual(insets.top);
  expect(center + 170 + 16 + 18).toBeLessThan(406);
  expect(cueText().props.accessible).toBe(true);
  await tap();
  expectIdleRingOnly();
});

test("interrupting the settings disk before its native window opens keeps it eligible", async () => {
  const screen = (visible: boolean) => <RestTimer {...props} studentId="interrupted" visible={visible} />;
  await act(async () => { renderer = create(screen(true)); });
  expect(copy()).toContain(t("training.restRing.settings"));
  await act(async () => { renderer.update(screen(false)); });
  await act(async () => { renderer.update(screen(true)); });
  expect(copy()).toContain(t("training.restRing.settings"));
});

test("settings show a footer only when tapping the backdrop fails to save", async () => {
  const save = jest.fn<() => Promise<void>>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(undefined);
  await act(async () => {
    renderer = create(<RestTimerSettingsScreen initial={defaultRestPreference} onSave={save} />);
  });
  const footer = () => renderer.root.findAllByType(Text)
    .filter(node => node.props.accessibilityLiveRegion === "polite")
    .map(node => node.props.children);
  const tapBackdrop = () => act(async () => {
    renderer.root.findAll(node => node.props.testID === "rest-settings-dismiss" && node.props.onPress)[0].props.onPress();
  });
  expect(footer()).toEqual([]);
  await tapBackdrop();
  expect(footer()).toEqual([t("training.restRing.saveError")]);
  await tapBackdrop();
  expect(save).toHaveBeenLastCalledWith(defaultRestPreference);
  expect(footer()).toEqual([]);
});

test("first settings wait for other startup overlays to close and the student to return to training", async () => {
  const firstVisit = { ...props, studentId: "new-student", startupBlocked: true };
  await act(async () => {
    renderer = create(<RestTimer {...firstVisit} />);
  });
  expect(copy()).not.toContain(t("training.restRing.settings"));
  await act(async () => {
    renderer.update(<RestTimer {...firstVisit} startupBlocked={false} visible={false} />);
  });
  expect(copy()).not.toContain(t("training.restRing.settings"));
  await act(async () => {
    renderer.update(<RestTimer {...firstVisit} startupBlocked={false} />);
  });
  expect(copy()).toContain(t("training.restRing.settings"));
});

test("app-shell notice blocks first settings until all shell and training overlays close", async () => {
  const screen = (shellBlocked: boolean, startupBlocked: boolean) => (
    <StartupOverlayContext.Provider value={shellBlocked}>
      <RestTimer {...props} studentId="new-student" startupBlocked={startupBlocked} />
    </StartupOverlayContext.Provider>
  );
  await act(async () => { renderer = create(screen(true, false)); });
  expect(copy()).not.toContain(t("training.restRing.settings"));
  await act(async () => { renderer.update(screen(true, true)); });
  await act(async () => { renderer.update(screen(false, true)); });
  expect(copy()).not.toContain(t("training.restRing.settings"));
  expect((await RestRingIntroduction.load("new-student")).snapshot().settings).toBe(true);
  await act(async () => { renderer.update(screen(false, false)); });
  expect(copy()).toContain(t("training.restRing.settings"));
  expect(copy()).not.toContain(t("training.restRing.hint"));
  await showSettings();
  const backdrop = renderer.root.findAll(node => node.props.testID === "rest-settings-dismiss" && node.props.onPress)[0];
  await act(async () => backdrop.props.onPress());
  expectIdleRingOnly();
  await act(async () => { renderer.update(screen(true, false)); });
  await act(async () => { renderer.update(screen(false, false)); });
  expectIdleRingOnly();
});

test("first settings appear once per student even when leaving without dismissing them", async () => {
  const visit = (studentId: string) => act(async () => {
    renderer = create(<RestTimer {...props} studentId={studentId} />);
  });
  const leave = () => act(() => renderer.unmount());
  await visit("first");
  expect(copy()).toContain(t("training.restRing.settings"));
  await showSettings();
  leave();
  await visit("first");
  expectIdleRingOnly();
  leave();
  await visit("second");
  expect(copy()).toContain(t("training.restRing.settings"));
});

test("foregrounding skips the untouched intro and preserves a manually opened settings disk", async () => {
  await act(async () => {
    renderer = create(<RestTimer {...props} studentId="foreground" />);
  });
  expect(copy()).toContain(t("training.restRing.settings"));
  await showSettings();
  act(() => appStateChanged("background"));
  act(() => appStateChanged("active"));
  expectIdleRingOnly();
  await act(async () => ring().props.onLongPress());
  act(() => appStateChanged("background"));
  act(() => appStateChanged("active"));
  expect(copy()).toContain(t("training.restRing.settings"));
});

test("leaving retries a transient failure to record the first settings presentation", async () => {
  const screen = <RestTimer {...props} studentId="retry" />;
  await act(async () => { renderer = create(screen); });
  jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("storage busy"));
  await showSettings();
  expect((await RestRingIntroduction.load("retry")).snapshot().settings).toBe(true);
  await act(async () => { renderer.unmount(); });
  await act(async () => { renderer = create(screen); });
  expectIdleRingOnly();
});

test.each([false, true])("upgrading a student who closed the old settings skips both prompts (old hintSeen=%s)", async (hintSeen) => {
  await AsyncStorage.setItem("meetpr.rest-ring.intro.v1.returning", JSON.stringify({
    settingsSeen: true, hintSeen,
  }));
  await act(async () => {
    renderer = create(<RestTimer {...props} studentId="returning" />);
  });
  expectIdleRingOnly();
});

test("upgrading after seeing only the settings disk keeps saved preferences and shows no prompts", async () => {
  await AsyncStorage.setItem("meetpr.rest-ring.intro.v1.returning", JSON.stringify({
    version: 2, settingsSeen: true, hintSeen: false,
  }));
  const saved = { main: 210, accessory: 90, vibration: false, sound: false };
  await writeRestPreference("returning", saved);
  await act(async () => {
    renderer = create(<RestTimer {...props} studentId="returning" />);
  });
  expectIdleRingOnly("3:30");
  expect(await readRestPreference("returning")).toEqual(saved);
});

test("tap idle ring starts the displayed duration without a visible hint", async () => {
  await act(async () => {
    renderer = create(<RestTimer {...props} />);
  });
  expectIdleRingOnly();
  await act(async () => ring().props.onPress());
  act(() => jest.advanceTimersByTime(1_000));
  expect(copy()).toContain("2:59");
  expect(copy()).not.toContain(t("training.restRing.hint"));
});

test("tap running ring expands controls; background +15 and tab changes retain the same rest", async () => {
  await act(async () => {
    renderer = create(<RestTimer {...props} />);
  });
  await act(async () => ring().props.onPress());
  await act(async () =>
    renderer.update(<RestTimer {...props} visible={false} />),
  );
  act(() => jest.advanceTimersByTime(30_000));
  await act(async () => renderer.update(<RestTimer {...props} />));
  await act(async () => ring().props.onPress());
  expect(copy()).toContain("2:30");
  expect(copy()).toContain("+15s");
  const add = renderer.root.findAll(
    (node) => node.props.accessibilityLabel === "+15s" && node.props.onPress,
  )[0];
  act(() => add.props.onPress());
  expect(copy()).toContain("2:45");
  act(() => appStateChanged("background"));
  expect(mockNative.show).toHaveBeenLastCalledWith(
    Date.now() + 165_000,
    "Bench",
    expect.objectContaining({ add: "+15s" }),
    { vibration: true, sound: true },
  );
  act(() => appStateChanged("active"));
  const gear = renderer.root.findAll(node => node.props.accessibilityLabel === "Rest settings" && node.props.onPress)[0];
  await act(async () => gear.props.onPress());
  expect(copy()).toContain("Rest settings");
  expect(copy()).not.toContain("Hold to reopen");
});

test("long press opens settings with haptic feedback without starting or pausing the timer", async () => {
  const vibrate = jest.spyOn(Vibration, "vibrate").mockImplementation(() => {});
  await act(async () => {
    renderer = create(<RestTimer {...props} />);
  });
  await act(async () => ring().props.onLongPress());
  expect(copy()).toContain(t("training.restRing.settings"));
  expect(vibrate).toHaveBeenCalledWith(30);
  const backdrop = () =>
    renderer.root.findAll(
      (node) =>
        node.props.testID === "rest-settings-dismiss" && node.props.onPress,
    )[0];
  await act(async () => backdrop().props.onPress());
  await act(async () => {
    ring().props.onPressIn();
    ring().props.onPress();
  });
  act(() => jest.advanceTimersByTime(1_000));
  await act(async () => ring().props.onLongPress());
  act(() => jest.advanceTimersByTime(30_000));
  await act(async () => backdrop().props.onPress());
  expect(copy()).toContain("2:29");
});
