import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import { AppState } from 'react-native';
import { listenForNetwork } from '@/api/network';
import { planKeys, type PlanDetail } from '@/api/domains/plans';
import type { WarmupOutbox } from './warmup-outbox';
import { preTrainingWarmup } from './pre-training-warmup';
import type { ExerciseMetadataResolver } from './exercise-metadata';

export function usePreTrainingWarmup(
  outbox: WarmupOutbox, owner: string, plan: PlanDetail | undefined, dayId: string | null, resolve: ExerciseMetadataResolver,
) {
  const client = useQueryClient();
  const { pending, receipts, readFailed } = useStore(outbox.state);
  useEffect(() => {
    if (owner) void outbox.flush().catch(() => {});
  }, [outbox, owner]);

  const waiting = pending.length > 0 || !!readFailed;
  useEffect(() => {
    if (!waiting) return;
    const retry = () => { void outbox.flush().catch(() => {}); };
    const app = AppState.addEventListener('change', state => { if (state === 'active') retry(); });
    let connected = true;
    let reachable: boolean | null = null;
    const unsubscribe = listenForNetwork(state => {
      const online = state.isConnected !== false;
      if (online && (!connected || (reachable === false && state.isInternetReachable))) retry();
      connected = online;
      reachable = state.isInternetReachable;
    });
    // Structural sharing can preserve the same PlanDetail even after a real refresh.
    const stop = client.getQueryCache().subscribe(event => {
      if (event.type === 'updated' && event.action.type === 'success' && !event.action.manual &&
          event.query.queryKey[0] === planKeys.all[0] && event.query.queryKey[1] === 'detail') retry();
    });
    const timer = setInterval(() => { if (connected && AppState.currentState === 'active') retry(); }, 60_000);
    return () => { clearInterval(timer); unsubscribe(); app.remove(); stop(); };
  }, [waiting, outbox, client]);

  const day = plan?.trainee_id === owner ? plan.days.find(day => day.id === dayId) : undefined;
  const warmup = useMemo(() => {
    if (!day?.exercises.length || !day.warmup || !plan?.warmup_contents) return null;
    const receipt = day.warmup.done_at ? undefined : receipts[day.id];
    const result = preTrainingWarmup(receipt ?? plan, receipt ?? day, id => resolve(id)?.name);
    if (result && pending.some(item => item.id === day.id)) result.done = true;
    return result;
  }, [plan, day, resolve, pending, receipts]);

  return day && warmup ? {
    warmup,
    onComplete: async () => {
      await outbox.enqueue(day);
      void outbox.flush().catch(() => {});
    },
  } : null;
}
