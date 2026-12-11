import { expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useFeedback } from '../useFeedback';
import { FeedbackRequest, FeedbackResponse, submitFeedback } from '@/api/domains/student-feedback';
import { authenticatedRequest } from '@/api/session';

jest.mock('../prepare-screenshot', () => ({ prepareScreenshot: async (uri: string) => ({ uri, release: jest.fn() }) }));
jest.mock('@/api/session', () => ({ authenticatedRequest: jest.fn(), useSessionStore: { getState: () => ({ user: { id: mockStudent } }) } }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '20' }));
let mockStudent = 'student';
const draft = { category: 'suggestion', message: '  Hello  ', screenshots: ['file:///test.jpg'] } as const;

test('validates feedback and sends only contract fields as authenticated multipart', async () => {
  expect(FeedbackResponse.safeParse({ ok: false }).success).toBe(false);
  for (const invalid of [{ message: ' ' }, { message: 'a'.repeat(501) }, { category: 'unknown' }, { screenshots: Array(4).fill('a') }]) {
    expect(FeedbackRequest.safeParse({ ...draft, ...invalid }).success).toBe(false);
  }
  const append = jest.spyOn(FormData.prototype, 'append');
  try {
    await submitFeedback({ ...draft, screenshots: [...draft.screenshots] });
    const [path, options] = jest.mocked(authenticatedRequest).mock.calls[0];
    expect(path).toBe('/student/feedback');
    expect(options).toMatchObject({ method: 'POST', schema: FeedbackResponse });
    expect(options?.body).toBeInstanceOf(FormData);
    expect(append.mock.calls).toEqual([
      ['category', 'suggestion'], ['message', 'Hello'], ['appVersion', '1.0.0'], ['build', '20'], ['platform', 'android'],
      ['screenshots', { name: 'screenshot-1.jpg', type: 'image/jpeg', uri: 'file:///test.jpg' }],
    ]);
  } finally { append.mockRestore(); }
});

test('empty and duplicate submits do nothing, failure retains editable content for retry', async () => {
  let form!: ReturnType<typeof useFeedback>;
  const sent = jest.fn();
  function Probe() { form = useFeedback(sent); return null; }
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(<Probe />); });
  try {
    jest.mocked(authenticatedRequest).mockClear();
    await act(async () => { await form.submit(); });
    expect(authenticatedRequest).not.toHaveBeenCalled();
    act(() => { form.setMessage(' hey '); form.setCategory('complaint'); form.setScreenshots(['file:///a.jpg']); });
    let reject!: (error: Error) => void;
    jest.mocked(authenticatedRequest).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    await act(async () => { void form.submit(); void form.submit(); });
    expect(authenticatedRequest).toHaveBeenCalledTimes(1);
    expect(form.pending).toBe(true);
    await act(async () => reject(new Error('offline')));
    expect(form).toMatchObject({ message: ' hey ', category: 'complaint', screenshots: ['file:///a.jpg'], failed: true, pending: false });
    expect(sent).not.toHaveBeenCalled();
    jest.mocked(authenticatedRequest).mockResolvedValueOnce({ ok: true });
    await act(async () => { await form.submit(); });
    expect(sent).toHaveBeenCalledTimes(1);
  } finally { act(() => renderer.unmount()); }
});

test('changing accounts during screenshot preparation cannot send the previous student’s draft', async () => {
  jest.mocked(authenticatedRequest).mockClear();
  const sending = submitFeedback({ ...draft, screenshots: [...draft.screenshots] });
  mockStudent = 'other';
  try {
    await expect(sending).rejects.toThrow('session changed');
    expect(authenticatedRequest).not.toHaveBeenCalled();
  } finally { mockStudent = 'student'; }
});
