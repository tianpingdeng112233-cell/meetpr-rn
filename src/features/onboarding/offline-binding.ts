import bindingPreference from '@/demo/storage';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@/api/client';
import { accountRepository } from '@/api/domains/account';
import { bindRepository, BindRequestSchema, type MineBindRequestResponse } from '@/api/domains/bind';
import { storageQueue } from '@/features/training/set-sync/queue';
import { readWorkoutSnapshot } from '@/features/training/set-sync/workout-snapshot';

export const useBindingUpdates = create<Record<string, MineBindRequestResponse>>(() => ({}));
const selfUnboundKey = (studentId: string) => `meetpr.bind.self-unbound.${studentId}`;
const offlineKey = (studentId: string) => `meetpr.bind.offline.v1.${studentId}`;
const confirmed = (bindingId: string) => `confirmed:${bindingId}`;

async function persistMarker(key: string, value: string) {
  await bindingPreference.setItem(key, value).catch(() => bindingPreference.setItem(key, value));
}

export function unbindTrainingCoach(studentId: string, bindingId: string, isCurrent: () => boolean) {
  const key = selfUnboundKey(studentId);
  return storageQueue(bindingPreference, key).enqueue(async () => {
    if (!isCurrent()) return;
    // A bare ID (including older installs) is an attempt awaiting live verification.
    const previous = await bindingPreference.getItem(key);
    await persistMarker(key, bindingId);
    if (!isCurrent()) { await persistMarker(key, previous ?? ''); return; }

    let response: MineBindRequestResponse = { bind_request: null };
    try {
      await accountRepository.unbind();
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind !== 'backend') throw error;
      // A rejected POST cannot have ended the binding. Only an earlier attempt
      // can explain a lost receipt for this same binding.
      await persistMarker(key, previous ?? '');
      if (error.status !== 409 || error.code !== 'NO_ACTIVE_BINDING' || !isCurrent()) throw error;
      response = await reconcileLiveBinding(studentId, await bindRepository.mine(), previous, isCurrent);
      useBindingUpdates.setState({ [studentId]: response });
      return response;
    }
    // The server has committed. Even if confirmation storage becomes unavailable,
    // its pending ID can still be reconciled online on the next launch.
    await AsyncStorage.removeItem(offlineKey(studentId)).catch(() => {});
    await persistMarker(key, confirmed(bindingId)).catch(() => {});
    useBindingUpdates.setState({ [studentId]: response });
    return response;
  });
}

/** Live authority wins. Only a prior accepted account with a workout can resume offline. */
export function loadTrainingBinding(studentId: string, isCurrent: () => boolean) {
  return storageQueue(bindingPreference, selfUnboundKey(studentId)).enqueue(async () => {
    const marker = await bindingPreference.getItem(selfUnboundKey(studentId)).catch(() => null);
    let response: MineBindRequestResponse;
    try {
      response = await bindRepository.mine();
    } catch (error) {
      if (!isCurrent()) throw error;
      const key = offlineKey(studentId);
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) await AsyncStorage.removeItem(key);
      if (!(error instanceof ApiError) || error.kind !== 'network' || error.status !== undefined) throw error;
      try {
        const raw = await AsyncStorage.getItem(key);
        const parsed = raw ? BindRequestSchema.safeParse(JSON.parse(raw)) : null;
        if (parsed?.success && parsed.data.student_id === studentId) {
          if (marker === confirmed(parsed.data.id)) return { bind_request: null };
          if (parsed.data.status === 'accepted' && !parsed.data.ended_at && await readWorkoutSnapshot(studentId)) {
            return { bind_request: parsed.data };
          }
        }
      } catch { /* Unreadable local state cannot establish access. */ }
      throw error;
    }
    return reconcileLiveBinding(studentId, response, marker, isCurrent);
  });
}

async function reconcileLiveBinding(studentId: string, response: MineBindRequestResponse, marker: string | null, isCurrent: () => boolean) {
  if (!isCurrent()) return response;
  const binding = response.bind_request;
  if (binding?.student_id === studentId && binding.status === 'accepted' && !binding.ended_at) {
    if (marker === binding.id) await persistMarker(selfUnboundKey(studentId), '');
    await AsyncStorage.setItem(offlineKey(studentId), JSON.stringify(binding)).catch(() => {});
  } else {
    await AsyncStorage.removeItem(offlineKey(studentId)).catch(() => {});
    if (binding?.ended_at && (marker === confirmed(binding.id) || marker === binding.id)) return { bind_request: null };
  }
  return response;
}
