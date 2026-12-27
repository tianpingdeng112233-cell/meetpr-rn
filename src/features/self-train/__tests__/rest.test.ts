import { expect, jest, test } from '@jest/globals';
import { notificationsFor } from '../../training/rest-timer-notification';
import { RestTimerSession } from '../../training/rest-timer-session';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
test('restore exact end, notify on lock, reconcile native extension, stop on cancel', () => {
  const native = {
    show: jest.fn(),
    hide: jest.fn(),
    consumeState: jest
      .fn((): { endAtEpochMs: number | null; skipped: boolean } => ({ endAtEpochMs: 81000, skipped: false }))
      .mockReturnValueOnce({ endAtEpochMs: null, skipped: false }),
  };
  const timer = new RestTimerSession(native, () => 16000);
  timer.restore({ end: 66000, total: 60, body: 'lift', trigger: 4 });
  expect(timer.snapshot().remaining).toBe(50);
  timer.setActive(false, true);
  expect(native.show).toHaveBeenCalledWith(66000, 'lift', expect.anything());
  timer.setActive(true, true);
  expect(timer.deadline()).toEqual({ end: 81000, total: 75 });
  timer.clearSet('4');
  expect(timer.deadline()).toBeNull();
});

test.each([false, true])(
  'P9 cold restore consumes native add or skip before rendering, skipped=%s',
  (skipped) => {
    const native = {
      show: jest.fn(),
      hide: jest.fn(),
      consumeState: jest.fn(() => ({ endAtEpochMs: skipped ? null : 81000, skipped })),
    };
    const timer = new RestTimerSession(native, () => 16000);
    timer.restore({ end: 66000, total: 60, body: 'lift', trigger: 4 });
    expect(timer.snapshot().remaining).toBe(skipped ? 0 : 65);
    expect(timer.deadline()).toEqual(skipped ? null : { end: 81000, total: 75 });
    expect(native.consumeState).toHaveBeenCalledTimes(1);
  },
);

test('P11 native timers carry account and source, coach actions do not alter self rest', () => {
  const show = jest.fn();
  const native = {
    show,
    consumeState: () => ({
      source: 'coached',
      owner: 'me',
      workoutId: '',
      skipped: true,
      endAtEpochMs: null,
    }),
  };
  const module = jest
    .spyOn(
      jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'),
      'requireOptionalNativeModule',
    )
    .mockReturnValue(native);
  try {
    const self = notificationsFor('me', 'one');
    const coached = notificationsFor('me');
    const alerts = { vibration: true, sound: true };
    self.show(12345, 'lift', alerts);
    coached.show(12345, 'lift', alerts);
    expect(show).toHaveBeenNthCalledWith(
      1,
      12345,
      'lift',
      expect.objectContaining({ source: 'self', owner: 'me', workoutId: 'one' }),
      alerts,
    );
    expect(show).toHaveBeenNthCalledWith(
      2,
      12345,
      'lift',
      expect.objectContaining({ source: 'coached', owner: 'me', workoutId: '' }),
      alerts,
    );
    expect(self.consumeState().skipped).toBe(false);
    expect(coached.consumeState().skipped).toBe(true);
  } finally {
    module.mockRestore();
  }
});
