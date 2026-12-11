import { expect, test } from '@jest/globals';
import { permissionDecision } from '../permission-decision';

test.each<[Parameters<typeof permissionDecision>[0]['status'], boolean, boolean, ReturnType<typeof permissionDecision>]>([
  ['undetermined', true, false, 'sheet'],
  ['granted', true, false, 'direct'],
  ['granted', false, true, 'direct'],
  ['denied', false, false, 'denied'],
  ['denied', true, false, 'denied'],
  ['undetermined', false, false, 'denied'],
  ['undetermined', true, true, 'direct'],
])('%s, can ask %s, upload notice seen %s → %s', (status, canAskAgain, seen, expected) => {
  expect(permissionDecision({ status, canAskAgain }, seen)).toBe(expected);
});
