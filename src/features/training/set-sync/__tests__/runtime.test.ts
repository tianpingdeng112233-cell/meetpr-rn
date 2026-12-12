import { afterEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSessionStore } from '@/api/session';
import { setsRepository } from '@/api/domains/sets';
import { plansRepository } from '@/api/domains/plans';
import { trainingE1RMRepository } from '../../storage';
import { accountSetSync } from '../runtime';
import { SetSyncQueue } from '../queue';
import { CompletionGate } from '../completion';
import { useVideoUploadStore, resetVideoUploadStoreForTests } from '../../video-upload/store';
import { EMPTY_VIDEO_UPLOAD } from '../../video-upload/model';

jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
let mockNetworkChanged: ((state: { isConnected: boolean; isInternetReachable: boolean }) => void) | undefined;
jest.mock('@react-native-community/netinfo', () => ({ addEventListener: (callback: typeof mockNetworkChanged) => { mockNetworkChanged = callback; return () => {}; } }));
const flush = async () => { for (let i = 0; i < 150; i++) await Promise.resolve(); };
afterEach(async () => { useSessionStore.setState({ user: null }); jest.restoreAllMocks(); await AsyncStorage.clear(); resetVideoUploadStoreForTests(); jest.useRealTimers(); });
test('a restored completion intent proceeds when restored pending sets drain without another foreground event', async () => {
  const id = '10000000-0000-4000-8000-000000000000';
  const q = new SetSyncQueue(id, { storage: AsyncStorage, network: { isOnline: () => false, subscribe: () => () => {} }, send: async () => undefined });
  await q.ready; await q.enqueue({ stableSetId: 'set', dayId: 'day', exerciseId: 'squat', loggedDate: '2026-11-05', request: { plan_exercise_id: '50000000-0000-4000-8000-000000000000', set_index: 0, weight_kg: '80', reps: 5, completed: true } }); q.dispose();
  const gate = new CompletionGate(id, AsyncStorage, async () => {}); await gate.arm('day'); await gate.release('day');
  let finish!: (result: { id: string; logged_at: string }) => void;
  jest.spyOn(setsRepository, 'upsert').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const complete = jest.spyOn(plansRepository, 'completeDay').mockResolvedValue({} as never);
  useSessionStore.setState({ user: { id, phone: '', role: 'coached_student', created_at: '2026-11-05T12:00:00Z' } });
  const restored = accountSetSync(id); await restored.queue.ready; await flush(); expect(complete).not.toHaveBeenCalled();
  finish({ id: 'server', logged_at: '2026-11-05T12:00:00Z' }); await flush();
  expect(complete).toHaveBeenCalledTimes(1); expect(restored.gate.pendingDays()).toEqual([]);
});


test('connected networks retry the training API even when platform internet validation fails', async () => {
  const id = '10000000-0000-4000-8000-000000000001';
  const upsert = jest.spyOn(setsRepository, 'upsert').mockResolvedValue({ id: 'server', logged_at: '2026-11-05T12:00:00Z' });
  useSessionStore.setState({ user: { id, phone: '', role: 'coached_student', created_at: '2026-11-05T12:00:00Z' } });
  const { queue } = accountSetSync(id); await queue.ready;
  mockNetworkChanged!({ isConnected: false, isInternetReachable: false });
  await queue.enqueue({ stableSetId: 'set', dayId: 'day', exerciseId: 'squat', loggedDate: '2026-11-05', request: { plan_exercise_id: '50000000-0000-4000-8000-000000000000', set_index: 0, weight_kg: '80', reps: 5, completed: true } });
  await flush(); expect(upsert).not.toHaveBeenCalled();
  mockNetworkChanged!({ isConnected: true, isInternetReachable: false });
  await queue.sendNow('day', true); await flush();
  expect(queue.pending()).toHaveLength(0);
  expect(queue.snapshot().confirmed.set.log.id).toBe('server');
  expect(upsert).toHaveBeenCalledTimes(1);
});


test('internet validation recovery wakes a connected queue before its backoff timer', async () => {
  jest.useFakeTimers();
  const id = '10000000-0000-4000-8000-000000000002';
  const upsert = jest.spyOn(setsRepository, 'upsert').mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue({ id: 'server', logged_at: '2026-11-05T12:00:00Z' });
  useSessionStore.setState({ user: { id, phone: '', role: 'coached_student', created_at: '2026-11-05T12:00:00Z' } });
  const { queue } = accountSetSync(id); await queue.ready;
  mockNetworkChanged!({ isConnected: true, isInternetReachable: false });
  await queue.enqueue({ stableSetId: 'set', dayId: 'day', exerciseId: 'squat', loggedDate: '2026-11-05', request: { plan_exercise_id: '50000000-0000-4000-8000-000000000000', set_index: 0, weight_kg: '80', reps: 5, completed: true } });
  await flush(); expect(queue.pending()[0].attempts).toBe(1); expect(upsert).toHaveBeenCalledTimes(1);
  mockNetworkChanged!({ isConnected: true, isInternetReachable: true });
  await flush();
  expect(queue.pending()).toHaveLength(0);
  expect(upsert).toHaveBeenCalledTimes(2);
});


test('cold runtime waits for all current-day videos including a later addition without mounting training', async () => {
  const id = '10000000-0000-4000-8000-000000000003';
  const first = new CompletionGate(id, AsyncStorage, async () => {});
  await first.arm('day', { sets: [{ stableSetId: 'video' }], exerciseIds: ['exercise'], heldAt: Date.now() });
  await first.release('day'); first.dispose();
  const uploading = { ...EMPTY_VIDEO_UPLOAD, status: 'uploading' as const };
  useVideoUploadStore.setState({ hydrated: true, records: { [`${id}:video`]: uploading } });
  const complete = jest.spyOn(plansRepository, 'completeDay').mockResolvedValue({} as never);
  useSessionStore.setState({ user: { id, phone: '', role: 'coached_student', created_at: '2026-11-05T12:00:00Z' } });
  const restored = accountSetSync(id); await restored.queue.ready; await flush();
  expect(complete).not.toHaveBeenCalled();
  useVideoUploadStore.setState({ records: {
    [`${id}:video`]: { ...uploading, status: 'uploaded' },
    [`${id}:new`]: { ...uploading, logRequest: { plan_exercise_id: 'exercise', set_index: 1, weight_kg: '80', reps: 5, completed: true } },
  } });
  await flush(); expect(complete).not.toHaveBeenCalled();
  useVideoUploadStore.setState({ records: {
    [`${id}:video`]: { ...uploading, status: 'uploaded' },
    [`${id}:new`]: { ...uploading, status: 'uploaded', logRequest: { plan_exercise_id: 'exercise', set_index: 1, weight_kg: '80', reps: 5, completed: true } },
  } });
  await flush(); expect(complete).toHaveBeenCalledTimes(1); expect(restored.gate.pendingDays()).toEqual([]);
});

test('each immutable receipt resolves its e1RM identity once, including after an unrelated edit or wake', async () => {
  const id = '10000000-0000-4000-8000-000000000011';
  const resolve = jest.spyOn(trainingE1RMRepository, 'resolveSetLogId').mockResolvedValue();
  const logged_at = new Date().toISOString();
  jest.spyOn(setsRepository, 'upsert').mockResolvedValueOnce({ id: 'first', logged_at }).mockResolvedValueOnce({ id: 'second', logged_at });
  useSessionStore.setState({ user: { id, phone: '', role: 'coached_student', created_at: logged_at } });
  const { queue } = accountSetSync(id); await queue.ready;
  for (const index of [0, 1]) {
    await queue.enqueue({ stableSetId: String(index), dayId: 'day', exerciseId: 'squat', loggedDate: logged_at.slice(0, 10),
      request: { plan_exercise_id: '50000000-0000-4000-8000-000000000000', set_index: index, weight_kg: '80', reps: 5, completed: true } });
    await flush();
  }
  await queue.sendNow(); await flush();
  expect(resolve.mock.calls).toEqual([[id, 'local:0', 'first'], [id, 'local:1', 'second']]);
});
