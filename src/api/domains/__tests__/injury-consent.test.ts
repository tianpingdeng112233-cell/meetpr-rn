import { expect, jest, test } from '@jest/globals';
import * as SecureStore from 'expo-secure-store';
import { onboardingRepository } from '../onboarding';

jest.mock('expo-secure-store');

test('authenticated consent writes send only notice metadata or the deletion reason and accept 204', async () => {
  jest.mocked(SecureStore.getItemAsync).mockResolvedValue('access-token');
  const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 204, text: async () => '' } as Response);
  try {
    await onboardingRepository.grantInjuryConsent();
    await onboardingRepository.deleteInjuryConsent('withdraw');
    await onboardingRepository.deleteInjuryConsent('reject');
    expect(request.mock.calls.map(([url, init]) => [String(url).slice(String(url).indexOf('/students')), init?.method, init?.body && JSON.parse(String(init.body))])).toEqual([
      ['/students/me/injury-consent', 'PUT', { notice_version: 'v2.4', platform: 'android' }],
      ['/students/me/injury-consent?reason=withdraw', 'DELETE', undefined],
      ['/students/me/injury-consent?reason=reject', 'DELETE', undefined],
    ]);
  } finally { request.mockRestore(); }
});
