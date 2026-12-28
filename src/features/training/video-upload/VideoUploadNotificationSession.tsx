import { useContext, useEffect, useEffectEvent, useRef } from 'react';
import { SelfContext } from '@/features/self-train/context';
import { openStudentNotification } from '@/features/notifications/open-student';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useStudentTabsStore } from '@/features/student-tabs';
import { useSessionStore } from '@/api/session';

export function VideoUploadNotificationSession({ readyOwner }: { readyOwner?: string }) {
  const studentId = useSessionStore(state => state.status === 'authenticated' &&
    (state.user?.role === 'coached_student' || state.user?.role === 'self_train_student') ? state.user.id : null);
  const self = useContext(SelfContext);
  const router = useRouter();
  const intent = useRef<string | undefined>(undefined);
  const navigate = useEffectEvent(() => router.navigate('/(student)/training'));
  const retryWhenReady = useEffectEvent(() => {
    const retry = intent.current;
    if (!retry || readyOwner !== retry || studentId !== retry || useSessionStore.getState().user?.id !== retry) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { videoUploadManager } = require('./manager') as typeof import('./manager');
    void videoUploadManager.retryAll(retry).catch(() => undefined);
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    intent.current = undefined;
  });
  useEffect(() => { retryWhenReady() }, [readyOwner, studentId]);
  useEffect(() => {
    if (!studentId) return;
    void import('./failure-notifier').then(({ configureVideoUploadChannel }) => configureVideoUploadChannel()).catch(() => undefined);
    let disposed = false;
    // A cold start can report the same tap twice. A different tap must still get through.
    let opening: string | undefined;
    const handle = async (response: Notifications.NotificationResponse | null) => {
      if (!response || disposed || useSessionStore.getState().user?.id !== studentId) return;
      const { identifier, content: { data } } = response.notification.request;
      if (identifier !== 'video-upload-failures' || (data?.studentId && data.studentId !== studentId)) return;
      const tap = response.notification.date + ':' + data?.dayId;
      if (opening === tap) return;
      opening = tap;
      try {
        const opened = await openStudentNotification(self, studentId, () => {
          const dayId = data?.dayId;
          if (typeof dayId === 'string') useStudentTabsStore.setState({ videoNotificationDay: { studentId, dayId } });
          navigate();
        });
        if (!opened || disposed) return;
        if (data?.studentId === studentId) { intent.current = studentId; retryWhenReady(); }
        else await Notifications.clearLastNotificationResponseAsync();
      } finally { if (opening === tap) opening = undefined; }
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(response => { void handle(response).catch(() => undefined); });
    void Notifications.getLastNotificationResponseAsync().then(handle).catch(() => undefined);
    return () => { disposed = true; subscription.remove(); };
  }, [studentId, self]);
  return null;
}
