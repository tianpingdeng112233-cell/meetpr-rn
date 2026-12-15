import { afterEach, expect, test } from '@jest/globals';
import { MineBindRequestResponseSchema } from '@/api/domains/bind';
import { OnboardingProfileSchema } from '@/api/domains/onboarding';
import { resolveBindGateState } from '@/features/onboarding/bind-model';
import { formFromServer, resumeStep } from '@/features/onboarding/model';
import { demoResponse, resetDemoBackend } from '../backend';
import { demoId } from '../seed';

const original = process.env.EXPO_PUBLIC_DEMO_INJURY;
function seed(mode?: string) {
  if (mode === undefined) delete process.env.EXPO_PUBLIC_DEMO_INJURY;
  else process.env.EXPO_PUBLIC_DEMO_INJURY = mode;
  resetDemoBackend('2026-12-15');
}
afterEach(() => seed(original));

async function profile() {
  const response = await demoResponse(`/students/${demoId(1)}/onboarding`);
  return OnboardingProfileSchema.parse(JSON.parse(await response.text()));
}

test.each([undefined, 'granted', 'pending', 'none', 'wizard'])('demo injury mode %s', async mode => {
  seed(mode);
  const data = await profile();
  const empty = mode === 'none' || mode === 'wizard';
  expect(data.injury_areas).toEqual(empty ? [] : ['knee']);
  expect(data.injury_notes).toEqual(empty ? null : expect.stringContaining('Left knee'));
  expect(data.injury_consent).toEqual(empty || mode === 'pending'
    ? { status: empty ? 'none' : 'pending', granted_at: null, notice_version: null }
    : { status: 'granted', granted_at: expect.any(String), notice_version: 'v2.4' });
  if (mode === 'wizard') {
    expect(data.completed_at).toBeNull();
    expect(resumeStep(formFromServer(data))).toBe(1);
    const mine = await demoResponse('/bind-requests/mine');
    const { bind_request } = MineBindRequestResponseSchema.parse(JSON.parse(await mine.text()));
    expect(resolveBindGateState(bind_request, false, false).state).toBe('inviteShell');
  } else expect(data.completed_at).toBeTruthy();
});

const consentPath = '/students/me/injury-consent';
test('grant preserves historical injuries and the first grant across retries and profile writes', async () => {
  seed('pending');
  const grant = (version: string) => demoResponse(consentPath, {
    method: 'PUT', body: { notice_version: version, platform: 'android' },
  });
  const result = await grant('v2.5');
  expect(result.status).toBe(204);
  expect(await result.text()).toBe('');
  const consent = (await profile()).injury_consent;
  expect(consent).toEqual({ status: 'granted', granted_at: expect.any(String), notice_version: 'v2.5' });
  expect((await grant('v2.6')).status).toBe(204);
  expect(await profile()).toMatchObject({ injury_areas: ['knee'], injury_consent: consent });
  const put = await demoResponse('/students/me/onboarding', {
    method: 'PUT', body: { injury_areas: [], injury_notes: null },
  });
  const complete = await demoResponse('/students/me/onboarding/complete', { method: 'POST' });
  for (const response of [put, complete]) {
    expect(response.status).toBe(200);
    expect(JSON.parse(await response.text())).not.toHaveProperty('injury_consent');
  }
  expect((await profile()).injury_consent).toEqual(consent);
});

test.each([['granted', 'withdraw'], ['pending', 'reject']])('%s: %s clears both injury fields and consent', async (mode, reason) => {
  seed(mode);
  const remove = (value: string) => demoResponse(`${consentPath}?reason=${value}`, { method: 'DELETE' });
  expect((await remove('invalid')).status).toBe(400);
  expect((await profile()).injury_areas).toEqual(['knee']);
  const result = await remove(reason);
  expect(result.status).toBe(204);
  expect(await result.text()).toBe('');
  expect(await profile()).toMatchObject({
    injury_areas: [], injury_notes: null,
    injury_consent: { status: 'none', granted_at: null, notice_version: null },
  });
  expect((await remove(reason)).status).toBe(204);
});
