import { expect, jest, test } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { RestRingIntroduction, RestTimerSession } from "../rest-timer-session";

function setup() {
  let now = 1_000;
  const native = {
    show: jest.fn(),
    hide: jest.fn(),
    consumeState: jest.fn(
      (): { endAtEpochMs: number | null; skipped: boolean } => ({
        endAtEpochMs: null,
        skipped: false,
      }),
    ),
  };
  const session = new RestTimerSession(native, () => now);
  return {
    session,
    native,
    at: (time: number) => {
      now = time;
    },
  };
}

test("a checked set runs to done, then returns to idle after three seconds or a tap", () => {
  const { session, at } = setup();
  expect(session.snapshot().phase).toBe("idle");
  session.start(30, "Bench", {}, "bench-1");
  expect(session.snapshot()).toMatchObject({
    phase: "running",
    remaining: 30,
    total: 30,
    body: "Bench",
  });
  at(31_000);
  session.tick();
  expect(session.snapshot().phase).toBe("done");
  at(34_000);
  session.tick();
  expect(session.snapshot().phase).toBe("idle");
  session.start(1, "Bench", {}, "bench-1");
  at(35_000);
  session.tick();
  session.close();
  expect(session.snapshot().phase).toBe("idle");
});

test("restarting cancels the previous notification before scheduling the new rest", () => {
  const { session, native, at } = setup();
  session.start(30, "Bench", {}, "bench-1");
  session.setActive(false, true);
  at(11_000);
  session.start(75, "Row", {}, "row-1");
  expect(native.hide).toHaveBeenCalledTimes(1);
  expect(native.show).toHaveBeenCalledTimes(2);
  expect(native.hide.mock.invocationCallOrder[0]).toBeLessThan(
    native.show.mock.invocationCallOrder[1],
  );
  expect(native.show).toHaveBeenLastCalledWith(86_000, "Row", {
    vibration: true,
    sound: true,
  });
  at(31_000);
  session.setActive(true, true);
  expect(session.tick()).toEqual({ vibration: false, sound: false });
  expect(session.snapshot()).toMatchObject({ remaining: 55, total: 75 });
});

test.each(["running", "done"])(
  "only clearing the latest trigger stops a rest restarted from %s",
  (phase) => {
    const { session, native, at } = setup();
    session.setActive(true, true);
    session.start(30, "Bench", {}, "a");
    at(phase === "done" ? 32_000 : 11_000);
    session.tick();
    expect(session.snapshot().phase).toBe(phase);
    native.hide.mockClear();
    session.start(60, "Bench", {}, "b");
    expect(native.hide).toHaveBeenCalledTimes(1);
    expect(session.snapshot()).toMatchObject({
      phase: "running",
      remaining: 60,
    });
    session.adjust(15);
    session.clearSet("a");
    expect(session.remainingSeconds()).toBe(75);
    session.clearSet("b");
    expect(native.hide).toHaveBeenCalledTimes(2);
    expect(session.snapshot().phase).toBe("idle");
    expect(session.tick()).toEqual({ vibration: false, sound: false });
  },
);

test("±15 clamps to 0/900, stop and finishing today cancel silently", () => {
  const { session, native, at } = setup();
  session.setActive(true, true);
  session.start(895, "Bench", {}, "bench-1");
  session.adjust(15);
  expect(session.remainingSeconds()).toBe(900);
  session.adjust(-15);
  expect(session.remainingSeconds()).toBe(885);
  session.start(10, "Bench", {}, "bench-2");
  session.adjust(-15);
  expect(session.remainingSeconds()).toBe(0);
  session.close();
  expect(session.snapshot().phase).toBe("idle");
  session.start(180, "Bench", {}, "bench-3");
  session.completeToday();
  at(200_000);
  expect(session.tick()).toEqual({ vibration: false, sound: false });
  expect(session.snapshot().phase).toBe("idle");
  expect(native.hide).toHaveBeenCalled();
});

test("zero prescribed seconds sound once without repeating the check vibration", () => {
  const { session } = setup();
  session.start(0, "Bench", {}, "bench-1");
  expect(session.tick()).toEqual({ vibration: false, sound: true });
  expect(session.snapshot().phase).toBe("done");
  expect(session.tick()).toEqual({ vibration: false, sound: false });
  session.start(10, "Bench", {}, "bench-2");
  session.adjust(-15);
  expect(session.tick()).toEqual({ vibration: true, sound: true });
});

test("a short coach rest keeps check feedback alone until the first second elapses", () => {
  const { session, at } = setup();
  session.start(10, "Bench", {}, "bench-1");
  at(1_200);
  expect(session.tick()).toEqual({ vibration: false, sound: false });
  at(2_000);
  expect(session.tick()).toEqual({ vibration: true, sound: false });
  at(11_000);
  expect(session.tick()).toEqual({ vibration: true, sound: true });
});

test("last ten seconds vibrate once per second, then completion respects each switch", () => {
  for (const vibration of [false, true])
    for (const sound of [false, true]) {
      const { session, at } = setup();
      session.setAlerts({ vibration, sound });
      session.start(12, "Bench", {}, "bench-1");
      at(2_000);
      expect(session.tick()).toEqual({ vibration: false, sound: false });
      for (let second = 10; second >= 1; second--) {
        at((13 - second) * 1_000);
        expect(session.tick()).toEqual({ vibration, sound: false });
        expect(session.tick()).toEqual({ vibration: false, sound: false });
      }
      at(13_000);
      expect(session.tick()).toEqual({ vibration, sound });
      expect(session.tick()).toEqual({ vibration: false, sound: false });
    }
});

test("background owns expiry; foreground reconciles +15 without replaying alerts", () => {
  const { session, native, at } = setup();
  session.start(30, "Bench", {}, "bench-1");
  session.setActive(false, true);
  expect(native.show).toHaveBeenCalledWith(31_000, "Bench", {
    vibration: true,
    sound: true,
  });
  session.setActive(false, true);
  expect(native.show).toHaveBeenCalledTimes(1);
  at(22_000);
  expect(session.tick()).toEqual({ vibration: false, sound: false });
  native.consumeState.mockReturnValue({ endAtEpochMs: 46_000, skipped: false });
  session.setActive(true, true);
  expect(session.remainingSeconds()).toBe(24);
  session.setActive(false, true);
  at(47_000);
  expect(session.tick()).toEqual({ vibration: false, sound: false });
  session.setActive(true, true);
  expect(session.tick()).toEqual({ vibration: false, sound: false });
});

test("skip from notification clears the timer and denied permission never publishes", () => {
  const { session, native, at } = setup();
  session.start(120, "Bench", {}, "bench-1");
  session.setActive(false, false);
  at(31_000);
  session.setActive(true, false);
  expect(session.remainingSeconds()).toBe(90);
  expect(native.show).not.toHaveBeenCalled();
  session.setActive(false, true);
  native.consumeState.mockReturnValue({ endAtEpochMs: null, skipped: true });
  session.setActive(true, true);
  expect(session.snapshot().phase).toBe("idle");
});

jest.mock("@react-native-async-storage/async-storage", () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
test("only the first settings presentation is recorded per student", async () => {
  const first = await RestRingIntroduction.load("first");
  expect(first.snapshot()).toEqual({ settings: true });
  await first.markSettingsShown();
  const saved = await AsyncStorage.getItem("meetpr.rest-ring.intro.v1.first");
  expect(JSON.parse(saved ?? "null")).toEqual({ settingsSeen: true });
  expect((await RestRingIntroduction.load("first")).snapshot()).toEqual({ settings: false });
  expect((await RestRingIntroduction.load("second")).snapshot()).toEqual({ settings: true });
});
