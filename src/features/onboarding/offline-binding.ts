import bindingPreference from '@/demo/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '@/api/client';
import { accountRepository } from '@/api/domains/account';
import { bindRepository, BindRequestSchema, type MineBindRequestResponse } from '@/api/domains/bind';
import { storageQueue } from '@/features/training/set-sync/queue';
import { readWorkoutSnapshot } from '@/features/training/set-sync/workout-snapshot';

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
      await accountRepository.unbind(bindingId);
    } catch (error) {
      if (!(error instanceof ApiError) || error.kind !== 'backend') throw error;
      // A rejected POST cannot have ended the binding. Only an earlier attempt
      // can explain a lost receipt for this same binding.
      await persistMarker(key, previous ?? '');
      if (error.status !== 409 || (error.code !== 'NO_ACTIVE_BINDING' && error.code !== 'BINDING_CHANGED') || !isCurrent()) throw error;
      response = await readBinding(studentId, isCurrent, previous, await bindRepository.mine());
      return response;
    }
    // The server has committed. Even if confirmation storage becomes unavailable,
    // its pending ID can still be reconciled online on the next launch.
    await AsyncStorage.removeItem(offlineKey(studentId)).catch(() => {});
    await persistMarker(key, confirmed(bindingId)).catch(() => {});
    return response;
  });
}

/** Live authority wins. Only a prior accepted account with a workout can resume offline. */
export async function loadTrainingBinding(
  studentId: string, isCurrent: () => boolean, refreshed?: MineBindRequestResponse,
): Promise<MineBindRequestResponse> {
  const markerKey = selfUnboundKey(studentId);
  return storageQueue(bindingPreference, markerKey).enqueue(async () => {
    const marker = await bindingPreference.getItem(markerKey).catch(() => null);
    return readBinding(studentId, isCurrent, marker, refreshed);
  });
}

async function readBinding(studentId: string, isCurrent: () => boolean, marker: string | null, refreshed?: MineBindRequestResponse) {
  const key = offlineKey(studentId);
  const writes = storageQueue(AsyncStorage, key);
  let response: MineBindRequestResponse;
  try {
    response = refreshed ?? await bindRepository.mine();
  } catch (error) {
    if (!isCurrent()) throw error;
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      await writes.enqueue(() => isCurrent() ? AsyncStorage.removeItem(key) : Promise.resolve());
    }
    if (!(error instanceof ApiError) || error.kind !== 'network' || error.status !== undefined) throw error;
    try {
      const raw = await writes.enqueue(() => AsyncStorage.getItem(key));
      const parsed = raw ? BindRequestSchema.safeParse(JSON.parse(raw)) : null;
      if (parsed?.success && parsed.data.student_id === studentId && marker === confirmed(parsed.data.id)) return { bind_request: null };
      if (parsed?.success && parsed.data.student_id === studentId &&
        parsed.data.status === 'accepted' && !parsed.data.ended_at &&
        await readWorkoutSnapshot(studentId)) return { bind_request: parsed.data };
    } catch { /* Unreadable local state cannot establish access. */ }
    throw error;
  }
  if (isCurrent()) {
    const request = response.bind_request;
    if (request?.student_id === studentId && request.status === 'accepted' && !request.ended_at && marker === request.id) {
      await persistMarker(selfUnboundKey(studentId), '');
    }
    await writes.enqueue(async () => {
      if (!isCurrent()) return;
      if (request?.student_id === studentId && request.status === 'accepted' && !request.ended_at) {
        await AsyncStorage.setItem(key, JSON.stringify(request));
      } else {
        await AsyncStorage.removeItem(key);
      }
    }).catch(() => {}); // Cache availability must not revoke a live accepted binding.
    if (request?.student_id === studentId && request.ended_at && (marker === request.id || marker === confirmed(request.id))) {
      return { bind_request: null };
    }
  }
  return response;
}
