import { test, expect } from '@jest/globals';
import { completionAvailability } from '../completion-availability';

test('zero real groups cannot complete; all logged hides remaining pill but keeps button', () => {
  expect(
    completionAvailability({
      editable: true,
      recording: true,
      realCount: 0,
      remainingSets: 5,
    }),
  ).toEqual({ button: false, pill: false, sticky: false });
  expect(
    completionAvailability({
      editable: true,
      recording: true,
      realCount: 1,
      remainingSets: 4,
    }),
  ).toEqual({ button: true, pill: true, sticky: false });
  expect(
    completionAvailability({
      editable: true,
      recording: true,
      realCount: 5,
      remainingSets: 0,
    }),
  ).toEqual({ button: true, pill: false, sticky: true });
  expect(
    completionAvailability({
      editable: false,
      recording: true,
      realCount: 5,
      remainingSets: 0,
    }).button,
  ).toBe(false);
});

test('all recorded sets dock completion without a remaining pill', () => {
  const available = completionAvailability({ editable: true, recording: true, realCount: 3, remainingSets: 0 });
  expect(available.sticky).toBe(true);
  expect(available.pill).toBe(false);
});

test('one remaining set keeps completion in the scroll content', () => {
  expect(completionAvailability({ editable: true, recording: true, realCount: 2, remainingSets: 1 }).sticky).toBe(false);
});
