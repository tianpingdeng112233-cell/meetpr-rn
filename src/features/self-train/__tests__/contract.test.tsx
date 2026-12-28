import { expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { authenticatedRequest } from '@/api/session';
import { selfApi, SelfStateSchema } from '@/api/domains/self-train';
import { useFeedback } from '@/features/profile/useFeedback';
import { setLocaleOverride, t } from '@/i18n';
import samples from '../../../../specs/140-self-train/contract-samples.json';

jest.mock('@/features/profile/prepare-screenshot', () => ({ prepareScreenshot: jest.fn() }));
jest.mock('@/api/session', () => ({
  authenticatedRequest: jest.fn(),
  useSessionStore: { getState: () => ({ user: { id: 'student' } }) },
}));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0', nativeBuildVersion: '56' }));

test('spec 100 paths, methods and payloads including days, manual PR and tombstone', async () => {
  const request = jest.mocked(authenticatedRequest);
  const { day, pr, deleteDay, deleteWorkout, twoWorkouts, morning, mode, editedState } = samples;
  const state = SelfStateSchema.parse(editedState.response);
  await selfApi.state();
  await selfApi.mode('self');
  await selfApi.day(day.response);
  await selfApi.pr(state.pr_entries.find((p) => p.id === pr.response.id)!);
  await selfApi.workouts(0);
  await selfApi.put(morning.response.id, morning.request);
  await selfApi.removeDay(day.response.id);
  await selfApi.remove(morning.response.id, 8);
  expect(
    request.mock.calls.map(([path, options]) => [path, options?.method ?? 'GET', options?.body ?? null]),
  ).toEqual(
    [editedState, mode, day, pr, twoWorkouts, morning, deleteDay, deleteWorkout].map((sample) => [
      sample.path,
      sample.method,
      'request' in sample ? sample.request : undefined,
    ]),
  );
});
test('missing exercise opens catalog and submits Android multipart feedback', async () => {
  setLocaleOverride('zh');
  const sent = jest.fn();
  let form!: ReturnType<typeof useFeedback>, tree!: ReactTestRenderer;
  function Probe() {
    form = useFeedback(sent, t('feedback.missing', ['Test']), 'catalog');
    return null;
  }
  const append = jest.spyOn(FormData.prototype, 'append');
  try {
    await act(async () => {
      tree = create(<Probe />);
    });
    expect(form.category).toBe('catalog');
    expect(form.message).toBe(t('feedback.missing', ['Test']));
    await act(async () => {
      await form.submit();
    });
    expect(authenticatedRequest).toHaveBeenLastCalledWith(
      '/student/feedback',
      expect.objectContaining({ method: 'POST', body: expect.any(FormData) }),
    );
    expect(append).toHaveBeenCalledWith('category', 'catalog');
    expect(append).toHaveBeenCalledWith('platform', 'android');
    expect(sent).toHaveBeenCalledTimes(1);
  } finally {
    append.mockRestore();
    setLocaleOverride();
    await act(async () => tree?.unmount());
  }
});

test('picker feedback without missing query waits for a category', async () => {
  let form!: ReturnType<typeof useFeedback>, tree!: ReactTestRenderer;
  function Probe() {
    form = useFeedback(jest.fn(), '', null);
    return null;
  }
  await act(async () => {
    tree = create(<Probe />);
  });
  expect(form.category).toBeNull();
  expect(form.message).toBe('');
  await act(async () => tree.unmount());
});
