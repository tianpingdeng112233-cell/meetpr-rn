import * as FileSystem from 'expo-file-system/legacy';
import { readWorkoutSnapshot } from '@/features/training/set-sync/workout-snapshot';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { ApiError } from '@/api/client';
import { SetLogSchema, type SetLog } from '@/api/domains/sets';
import { memoryStorage } from '@/demo/memory-storage';
import { isDemoMode } from '@/demo/mode';
import { storageQueue } from '@/features/training/set-sync/queue';

// Full histories can exceed an Android SQLite row. Keep them out of the sync outbox's storage budget.
const storage = isDemoMode() ? memoryStorage : {
  getItem: (key: string) => FileSystem.readAsStringAsync(FileSystem.cacheDirectory + key),
  async setItem(key: string, value: string) {
    const to = FileSystem.cacheDirectory + key;
    const from = to + '.tmp';
    await FileSystem.writeAsStringAsync(from, value);
    await FileSystem.moveAsync({ from, to });
  },
};
const keyFor = (id: string) => 'training.history-logs.v1.' + id;
const schema = z.array(SetLogSchema.extend({ syntheticLoggedAt: z.boolean().optional() }));

// Workout snapshots filter scope=all down to a single plan. Keep only the account’s logs here.
export function saveHistoryLogs(id: string, logs: readonly SetLog[]) {
  const key = keyFor(id);
  return storageQueue(storage, key).enqueue(() =>
    storage.setItem(key, JSON.stringify(logs.filter(log => log.student_id === id))));
}

export async function readHistoryLogs(id: string) {
  const key = keyFor(id);
  const history = await storageQueue(storage, key).enqueue(async () => {
    const raw = await storage.getItem(key);
    if (!raw) return;
    const result = schema.safeParse(JSON.parse(raw));
    if (result.success && result.data.every(log => log.student_id === id)) return result.data;
  }).catch(() => undefined);
  if (history || isDemoMode()) return history;
  // An offline upgrade can have only the previous workout snapshot. Do not expose that plan or notes.
  return (await readWorkoutSnapshot(id).catch(() => null))?.logs;
}

export function useHistoryCache(id: string, fresh: readonly SetLog[] | undefined, offline: boolean) {
  const [saved, setSaved] = useState<{ owner: string; logs: SetLog[] }>();
  useEffect(() => {
    if (id && fresh) void saveHistoryLogs(id, fresh).catch(() => {});
  }, [id, fresh]);
  useEffect(() => {
    if (!offline || !id || fresh) return;
    let active = true;
    void readHistoryLogs(id).then(logs => { if (active && logs) setSaved({ owner: id, logs }); });
    return () => { active = false; };
  }, [id, fresh, offline]);
  // Mounting the calendar subscribes to the same query again. Keep the shell open during its retry.
  return !fresh && saved?.owner === id ? saved.logs : undefined;
}

export function historyOffline(query: { fetchStatus: string; error: unknown }) {
  return query.fetchStatus === 'paused' || (query.error instanceof ApiError && query.error.kind === 'network');
}
