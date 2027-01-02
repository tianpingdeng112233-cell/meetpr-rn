import { expect, test } from '@jest/globals';
import { VIDEO_MAX_DURATION_SECONDS } from '../model';
import { createTrimSelection, isTrimSelectionValid, moveTrimStart, moveTrimEnd } from '../trim-selection';

test('initial range keeps a three-minute clip and caps a long source at 30 minutes', () => {
  expect(createTrimSelection(181, VIDEO_MAX_DURATION_SECONDS)).toMatchObject({ startSeconds: 0, endSeconds: 181 });
  expect(createTrimSelection(1801, VIDEO_MAX_DURATION_SECONDS)).toMatchObject({ startSeconds: 0, endSeconds: 1800 });
});

test.each([0, NaN, Infinity, -1])('invalid source duration %s cannot be saved', duration => {
  const selection = createTrimSelection(duration, VIDEO_MAX_DURATION_SECONDS);
  expect(selection).toMatchObject({ sourceDurationSeconds: 0, startSeconds: 0, endSeconds: 0 });
  expect(isTrimSelectionValid(selection)).toBe(false);
  expect(moveTrimStart(selection, 5)).toEqual(selection);
  expect(moveTrimEnd(selection, 5)).toEqual(selection);
});

test('a source shorter than 0.1 seconds remains a valid whole clip like iOS', () => {
  const selection = moveTrimEnd(createTrimSelection(0.05, VIDEO_MAX_DURATION_SECONDS), 0);
  expect(selection).toMatchObject({ startSeconds: 0, endSeconds: 0.05 });
  expect(isTrimSelectionValid(selection)).toBe(true);
});

test('either handle pushes the opposite edge to keep the 30 minute maximum', () => {
  const endMoved = moveTrimEnd(createTrimSelection(2100, VIDEO_MAX_DURATION_SECONDS), 2100);
  expect(endMoved).toMatchObject({ startSeconds: 300, endSeconds: 2100 });
  expect(moveTrimStart(endMoved, 100)).toMatchObject({ startSeconds: 100, endSeconds: 1900 });
});

test('dragging the end before the start pushes the start and clamps to the source', () => {
  const atTail = moveTrimStart(createTrimSelection(30, VIDEO_MAX_DURATION_SECONDS), 100);
  expect(atTail).toMatchObject({ startSeconds: 29.9, endSeconds: 30 });
  const result = moveTrimEnd(atTail, -100);
  expect(result.startSeconds).toBe(0);
  expect(result.endSeconds).toBeCloseTo(0.1);
});

test('dragging the start past the end pushes the end and preserves the 0.1 second minimum', () => {
  const result = moveTrimStart(createTrimSelection(3000, VIDEO_MAX_DURATION_SECONDS), 2000);
  expect(result.startSeconds).toBe(2000);
  expect(result.endSeconds).toBe(2000.1);
});
