import { expect, test } from '@jest/globals';
import { injuryPolicyUrl } from '../injury-consent';

test('the China notice opens the injury-consent section of policy v2.4', () => {
  expect(injuryPolicyUrl('china', 'https://meetpr.cn/privacy/')).toBe('https://meetpr.cn/privacy/#injury-consent');
  expect(injuryPolicyUrl('global', 'https://meetpr.app/privacy')).toBe('https://meetpr.app/privacy');
});
