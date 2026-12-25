import { expect, test } from '@jest/globals';
import { replayBar } from '../replay-bar';

test.each([
  ['delivered', 1, true, 'Delivered to coach', null, false, ['replace', 'delete']],
  ['sending', .424, true, 'Sending · 42%', 42, false, ['replace', 'delete']],
  ['sending', 0, true, 'Sending', null, false, ['replace', 'delete']],
  ['failed', 0, true, 'Not uploaded', null, true, ['retry', 'replace', 'delete']],
  ['failed', 0, false, 'Not uploaded', null, false, ['retry', 'replace', 'delete']],
] as [Parameters<typeof replayBar>[0], number, boolean, string, number | null, boolean, string[]][])('%s, progress %s, original %s', (state, progress, original, label, percent, hint, actions) => {
  expect(replayBar(state, progress, original, true, 'en')).toEqual({ label, percent, hint, actions });
  expect(replayBar(state, progress, original, false, 'en').actions).toEqual([]);
});
