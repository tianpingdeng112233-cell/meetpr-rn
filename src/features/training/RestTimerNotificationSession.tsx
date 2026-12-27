import { SelfContext } from '@/features/self-train/context';
import { openStudentNotification } from '@/features/notifications/open-student';
import { useContext, useEffect } from 'react';
import { useRouter } from 'expo-router';
import { useSessionStore } from '@/api/session';
import { listenForRestNotificationOpen } from './rest-timer-notification';

/** Same authenticated training destination as PlanNotificationSession; no Expo notification interception. */
export function RestTimerNotificationSession() {
  const self = useContext(SelfContext);
  const router = useRouter();
  const bootstrapped = useSessionStore(state => state.bootstrapped);
  const status = useSessionStore(state => state.status);
  const role = useSessionStore(state => state.user?.role);
  useEffect(() => {
    if (!bootstrapped || status !== 'authenticated' || (role !== 'coached_student' && role !== 'self_train_student')) return;
    return listenForRestNotificationOpen((origin = { source: 'coached' }) => {
      if (origin.owner && origin.owner !== self?.owner) return;
      if (origin.source === 'self') {
        if (self && origin.workoutId) {
          void self.openRest(origin.workoutId).then(opened => {
            if (opened && useSessionStore.getState().user?.id === self.owner)
              router.navigate('/(self-train)/self');
          }).catch(() => undefined);
        }
        return;
      }
      const navigate = () => router.navigate('/(student)/training');
      if (self) void openStudentNotification(self, self.owner, navigate).catch(() => undefined);
      else navigate();
    });
  }, [bootstrapped, status, role, router, self]);
  return null;
}
