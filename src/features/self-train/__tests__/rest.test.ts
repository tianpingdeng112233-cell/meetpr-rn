import { expect, jest, test } from '@jest/globals';
import { RestTimerSession } from '../../training/rest-timer-session';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
test('restore exact end, notify on lock, reconcile native extension, stop on cancel', () => {
  const native = {
    show: jest.fn(),
    hide: jest.fn(),
    consumeState: () => ({ endAtEpochMs: 81000, skipped: false }),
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
