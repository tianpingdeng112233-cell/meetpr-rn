import { expect, jest, test } from '@jest/globals';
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
