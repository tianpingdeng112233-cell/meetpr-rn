import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QueryClient } from '@tanstack/react-query';
import { setKeys, setsRepository } from '@/api/domains/sets';
import { selfApi, type WireWorkout } from '@/api/domains/self-train';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { historySetRange } from '@/features/history/summary-model';
import type { SelfStore } from '@/features/self-train/store';
import { overlaySetLogs } from '@/features/training/set-sync/overlay';
import { readPendingSets } from '@/features/training/set-sync/queue';

export async function hasPriorTraining(owner: string, client: QueryClient, active: () => boolean, self: SelfStore | null) {
  const now = new Date();
  const today = localDateText(now);
  // Read through the same queue before starting the server query. Startup sync
  // may remove the last pending record while the network response is in flight.
  const pending = await readPendingSets(AsyncStorage, owner);
  if (!active()) throw Error('Account changed');
  const range = historySetRange(now);
  const { logs } = await client.fetchQuery({
    queryKey: setKeys.range(owner, range),
    queryFn: () => setsRepository.range(owner, range),
    retry: false,
  });
  const latest = new Map(pending.map((entry) => [entry.stableSetId, entry]));
  const coached = overlaySetLogs(logs, { pending: [...latest.values()], confirmed: {} });
  if (coached.some((log) => log.student_id === owner && log.logged_date < today)) return true;

  // Change pages include tombstones. An empty first page of live workouts isn't proof of a new account.
  const prior = (w: Pick<WireWorkout, 'workout_date' | 'finished_at'> & { exercises: { sets: { completed_at: string | null }[] }[] }) =>
    w.workout_date < today && (!!w.finished_at || w.exercises.some((e) => e.sets.some((set) => !!set.completed_at)));
  const local = self?.snapshot();
  if (local && ((local.active && prior(local.active)) || Object.values(local.workouts).some(prior))) return true;
  let cursor = 0;
  while (active()) {
    const page = await selfApi.workouts(cursor);
    if (page.workouts.some((w) => !('deleted' in w) && prior(w))) return true;
    if (!page.has_more) {
      if (self?.readFailed) throw Error('Incomplete local training history');
      return false;
    }
    if (page.next <= cursor) throw Error('Incomplete training history');
    cursor = page.next;
  }
  throw Error('Account changed');
}
