import { useContext, useEffect } from 'react';
import { SelfContext, CoachQueuesPaused } from '@/features/self-train/context';
import { openStudentNotification } from '@/features/notifications/open-student';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useStudentTabsStore } from '@/features/student-tabs';
import { useSessionStore } from '@/api/session';

export function VideoUploadNotificationSession() {
  const studentId = useSessionStore(state => state.status === 'authenticated' &&
    (state.user?.role === 'coached_student' || state.user?.role === 'self_train_student') ? state.user.id : null);
  const self = useContext(SelfContext);
  const paused = useContext(CoachQueuesPaused);
  const router = useRouter();
  useEffect(() => {
    if (!studentId) return;
    void import('./failure-notifier').then(({ configureVideoUploadChannel }) => configureVideoUploadChannel()).catch(() => undefined);
    let disposed = false;
    const consumed = new Set<string>();
    const handle = async (response: Notifications.NotificationResponse | null) => {
      if (!response || disposed || useSessionStore.getState().user?.id !== studentId) return;
      const request = response.notification.request;
      if (request.identifier !== 'video-upload-failures' || consumed.has(request.identifier)) return;
      // Old notifications lack ownership: open training, but never retry another account's videos.
      if (request.content.data?.studentId && request.content.data?.studentId !== studentId) return;
      consumed.add(request.identifier);
      try {
        const opened = await openStudentNotification(self, studentId, () => {
          const dayId = request.content.data?.dayId;
          if (typeof dayId === 'string') useStudentTabsStore.setState({ videoNotificationDay: { studentId, dayId } });
          router.navigate('/(student)/training');
        });
        if (!opened) return;
        await Notifications.clearLastNotificationResponseAsync();
        if (paused) return;
        const { videoUploadManager } = await import('./manager');
        if (useSessionStore.getState().user?.id === studentId) await videoUploadManager.retryAll(studentId);
      } finally {
        consumed.delete(request.identifier);
      }
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(response => { void handle(response).catch(() => undefined); });
    void Notifications.getLastNotificationResponseAsync().then(handle).catch(() => undefined);
    return () => { disposed = true; subscription.remove(); };
  }, [studentId, router, self, paused]);
  return null;
}
