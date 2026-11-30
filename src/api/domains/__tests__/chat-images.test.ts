import * as demoMode from '@/demo/mode';
import { feedbackRepository } from '../feedback';
import { beforeEach, expect, jest, test } from '@jest/globals';
import * as SecureStore from 'expo-secure-store';
import { resetSessionForTests } from '../../session';
import { chatRepository } from '../chat';
import { UploadInitiateRequestSchema } from '../uploads';
jest.mock('expo-secure-store');
const id = '10000000-0000-4000-8000-000000000000';
beforeEach(() => { resetSessionForTests(); jest.mocked(SecureStore.getItemAsync).mockResolvedValue('access-token'); });
test('sends a photo attachment as an image message with a stable retry client id', async () => {
  const message = { id, conversation_id: id, seq: 1, sender_id: id, kind: 'image', attachment_id: id, client_id: 'retry-id', created_at: '2026-11-10T00:00:00Z' };
  globalThis.fetch = jest.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ message }) })) as unknown as typeof fetch;
  await expect(chatRepository.sendImage(id, id, 'retry-id')).resolves.toEqual({ message });
  expect(JSON.parse(jest.mocked(fetch).mock.calls[0][1]?.body as string)).toEqual({ kind: 'image', attachment_id: id, client_id: 'retry-id' });
  expect(UploadInitiateRequestSchema.safeParse({ kind: 'chat_image', content_type: 'image/jpeg', size_bytes: 100000, part_count: 1 }).success).toBe(true);
  expect(UploadInitiateRequestSchema.safeParse({ kind: 'chat_image', content_type: 'video/mp4', size_bytes: 100000, part_count: 1 }).success).toBe(false);
});

test('independent video uses a legacy-readable text envelope and its own upload kind', async () => {
  const message = { id, conversation_id: id, seq: 2, sender_id: id, kind: 'text', body: '[视频]', video_id: id, video_url: null, client_id: 'video-retry', created_at: '2026-11-17T00:00:00Z' };
  globalThis.fetch = jest.fn(async () => ({ ok: true, status: 201, text: async () => JSON.stringify({ message }) })) as unknown as typeof fetch;
  await expect(chatRepository.sendVideo(id, id, 'video-retry')).resolves.toEqual({ message });
  expect(JSON.parse(jest.mocked(fetch).mock.calls[0][1]?.body as string)).toEqual({ kind: 'text', body: '[视频]', video_id: id, client_id: 'video-retry' });
  expect(UploadInitiateRequestSchema.safeParse({ kind: 'chat_video', content_type: 'video/mp4', size_bytes: 200 * 1024 * 1024, part_count: 20 }).success).toBe(true);
  expect(UploadInitiateRequestSchema.safeParse({ kind: 'chat_video', content_type: 'video/mp4', size_bytes: 200 * 1024 * 1024 + 1, part_count: 20 }).success).toBe(false);
  expect(UploadInitiateRequestSchema.safeParse({ kind: 'chat_video', content_type: 'image/png', size_bytes: 100, part_count: 1 }).success).toBe(false);
});

test.each([undefined, false, true])('reads existing and moderated content (removed=%s)', async removed => {
  const message = { id, conversation_id: id, seq: 1, sender_id: id, kind: 'text', body: 'wire text', client_id: 'm', created_at: '2026-11-30T00:00:00Z', removed };
  const feedback = { id, coach_id: id, student_id: id, day_date: null, plan_exercise_id: null, text: 'wire text', posted_at: message.created_at, read_at: null, removed };
  const response = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) }) as Response;
  globalThis.fetch = jest.fn<typeof fetch>().mockResolvedValueOnce(response({ messages: [message], meta: { has_more: false } })).mockResolvedValueOnce(response({ items: [feedback] }));
  expect((await chatRepository.messages(id)).messages[0]).toEqual(message);
  expect((await feedbackRepository.list(id)).items[0]).toEqual(feedback);
});

test.each([{ items: [] }, { items: [{ kind: 'feedback' as const, id }] }])('reports selected content to the conversation', async ({ items }) => {
  globalThis.fetch = jest.fn<typeof fetch>().mockResolvedValue({ ok: true, status: 201, text: async () => '' } as Response);
  await chatRepository.report(id, { reason: 'other', explanation: 'details', items });
  const [url, init] = jest.mocked(fetch).mock.calls[0];
  expect(url).toEqual(expect.stringContaining(`/conversations/${id}/reports`));
  expect(init?.method).toBe('POST');
  expect(JSON.parse(init?.body as string)).toEqual({ reason: 'other', explanation: 'details', items });
});

test('the local demo can accept a report for its bound conversation', async () => {
  const demo = jest.spyOn(demoMode, 'isDemoMode').mockReturnValue(true);
  try {
    const { conversations } = await chatRepository.list();
    await expect(chatRepository.report(conversations[0].id, { reason: 'other', items: [] })).resolves.toBeDefined();
  } finally { demo.mockRestore(); }
});
