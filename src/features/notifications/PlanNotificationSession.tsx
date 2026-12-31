import { useChatRealtime } from '@/features/chat/realtime';
import { openStudentNotification } from './open-student';
import { SelfContext } from '@/features/self-train/context';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useContext, useEffect } from 'react';
import { bindKeys } from '@/api/domains/bind';
import { hasDaySkip } from '@/domain/plan/sequence';
import { createRefreshQueue } from '@/features/chat/conversation-model';
import { planKeys, type PlanDetail, type PlanHandoff } from '@/api/domains/plans';
import { useSessionStore } from '@/api/session';
import { startPlanNotifications } from './plan-notifications';

function currentStudent() {
  const { status, user, bootstrapped } = useSessionStore.getState();
  return bootstrapped && status === 'authenticated' && (user?.role === 'coached_student' || user?.role === 'self_train_student') ? user.id : null;
}
export function PlanNotificationSession() {
  const self = useContext(SelfContext);
  const user = useSessionStore(state => state.user);
  const status = useSessionStore(state => state.status);
  const bootstrapped = useSessionStore(state => state.bootstrapped);
  const queryClient = useQueryClient();
  const router = useRouter();
  const { subscribe } = useChatRealtime();
  useEffect(() => {
    const studentId = currentStudent();
    if (!studentId) return;
    const handoff = planKeys.handoff(studentId);
    const currentId = () => queryClient.getQueryData<PlanHandoff>(handoff)?.current_plan_id;
    const active = () => currentStudent() === studentId && useSessionStore.getState().user?.role === 'coached_student';
    // Adopt a load already in progress, including the very first GET without cached data.
    const inflight = (queryKey: readonly string[]) => {
      const query = queryClient.getQueryCache().find({ queryKey, exact: true });
      return query?.state.fetchStatus === 'fetching' ? query.promise : undefined;
    };
    let adopted: Promise<unknown> | undefined;
    const queue = createRefreshQueue(async () => {
      if (adopted) {
        const flight = adopted;
        adopted = undefined;
        await flight;
        return;
      }
      const id = currentId();
      if (!id || !active()) return;
      const detail = planKeys.detail(id);
      const plan = queryClient.getQueryData<PlanDetail>(detail);
      if (plan?.trainee_id !== studentId || !hasDaySkip(plan)) return;
      await Promise.all([detail, handoff].map(queryKey =>
        queryClient.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false })));
    });
    const refreshSkip = () => {
      if (!active()) return;
      if (!queue.refreshing) {
        const id = currentId();
        const flights = [inflight(handoff), id && inflight(planKeys.detail(id))].filter(Boolean);
        if (flights.length) {
          adopted = Promise.allSettled(flights);
          void queue.refresh().catch(() => {});
        }
      }
      void queue.refresh().catch(() => {});
    };
    const unsubscribe = subscribe(event => {
      if (event.type === 'chat.message' && event.senderId !== studentId) refreshSkip();
    });
    const open = (path: '/(student)/training' | '/(student)/chat') => {
      void openStudentNotification(self, studentId, () => router.navigate(path)).catch(() => undefined);
    };
    const stop = startPlanNotifications({
      studentId, currentStudent,
      refresh: planId => {
        if (!planId) {
          refreshSkip();
          return;
        }
        // Inactive tabs become stale too; their first focus must load the new recommendation.
        void queryClient.invalidateQueries({ queryKey: planKeys.list(studentId) }).catch(() => undefined);
        void queryClient.invalidateQueries({ queryKey: planKeys.detail(planId) }).catch(() => undefined);
        if (useSessionStore.getState().user?.role === 'coached_student') {
          void queryClient.invalidateQueries({ queryKey: planKeys.handoff(studentId) }).catch(() => undefined);
          void queryClient.invalidateQueries({ queryKey: bindKeys.mine }).catch(() => undefined);
        }
      },
      openTraining: () => open('/(student)/training'),
      openCoach: () => { if (useSessionStore.getState().user?.role === 'coached_student') open('/(student)/chat'); },
      transport: {
        onReceive: listener => { const subscription = Notifications.addNotificationReceivedListener(notification => listener(notification.request.content.data)); return () => subscription.remove(); },
        onResponse: listener => { const subscription = Notifications.addNotificationResponseReceivedListener(response => listener(response.notification.request.identifier, response.notification.request.content.data)); return () => subscription.remove(); },
        lastResponse: async () => { const response = await Notifications.getLastNotificationResponseAsync(); return response ? { id: response.notification.request.identifier, data: response.notification.request.content.data } : null; },
        clearResponse: () => Notifications.clearLastNotificationResponseAsync(),
      },
    });
    return () => { queue.stop(); unsubscribe(); stop(); };
  }, [user?.id, user?.role, status, bootstrapped, queryClient, router, self, subscribe]);
  return null;
}
