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

test.each([true, false])('P38 another session cannot cancel or consume a rest action, skip=%s', skipped => {
  type Origin = { source: string; owner: string; workoutId: string };
  let shown: Origin | undefined;
  let waiting = false;
  const matches = (origin?: Origin) => !origin || (!!shown && origin.owner === shown.owner &&
    origin.workoutId === shown.workoutId && origin.source === shown.source);
  const native = {
    show: (_: number, body: string, labels: Origin) => { shown = labels; },
    hide: (origin?: Origin) => { if (matches(origin)) shown = undefined; },
    consumeState: (origin?: Origin) => {
      if (!waiting || !matches(origin)) return null;
      waiting = false;
      return { ...shown, endAtEpochMs: skipped ? null : 75000, skipped };
    },
  };
  const module = jest.spyOn(jest.requireMock<typeof import('expo-modules-core')>('expo-modules-core'),
    'requireOptionalNativeModule').mockReturnValue(native);
  try {
    const coached = new RestTimerSession(notificationsFor('me'), () => 0);
    const self = new RestTimerSession(notificationsFor('me', 'workout'), () => 0);
    self.restore({ end: 60000, total: 60, body: 'squat', trigger: 1 });
    self.setActive(false, true);
    coached.setActive(false, true);
    notificationsFor('me', 'other').hide();
    expect(shown?.workoutId).toBe('workout');
    waiting = true;
    coached.setActive(true, true);
    notificationsFor('other', 'workout').consumeState();
    self.setActive(true, true);
    expect(self.snapshot().remaining).toBe(skipped ? 0 : 75);
    coached.start(60, 'bench', { plan_day_id: 'day' }, 'set');
    coached.setActive(false, true);
    self.close();
    expect(shown).toMatchObject({ source: 'coached', owner: 'me', workoutId: 'day' });
  } finally {
    module.mockRestore();
  }
});
