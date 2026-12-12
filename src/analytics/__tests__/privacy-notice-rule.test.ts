import { expect, test } from '@jest/globals';
import { shouldShowPrivacyNotice } from '../legal';

test.each([
  [false, false, false, false],
  [false, true, false, false],
  [true, false, false, true],
  [true, true, false, false],
  [true, false, true, false],
])('authenticated=%s accepted=%s demo=%s shows notice=%s', (authenticated, acceptedCurrentVersion, demo, expected) => {
  expect(shouldShowPrivacyNotice({ authenticated, acceptedCurrentVersion, demo })).toBe(expected);
});
