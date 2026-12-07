import * as Notifications from 'expo-notifications';
import { installUploadDebug, uploadNow } from './debug';
import { configureVideoUploadChannel, VIDEO_UPLOAD_CHANNEL } from './failure-notifier';
import { persistLegacyFixture, useVideoUploadStore } from './store';

export function installAcceptanceControls(
  studentId: string,
  resume: (immediate: boolean) => void,
  weak: () => void,
  pauseForLegacy: () => Promise<void>,
  unpause: () => void,
) {
  if (!__DEV__) return;
  return installUploadDebug(
    resume,
    async (networkSet, failedSet) => {
      const state = useVideoUploadStore.getState();
      const samples: typeof state.records = {};
      for (const [set, failure] of [
        [networkSet, 'network'],
        [failedSet, 'deterministic'],
      ] as const) {
        if (!set) continue;
        const key = `${studentId}:${set}`;
        const entry = state.records[key];
        if (!entry || (entry.status !== 'waiting' && entry.status !== 'failed'))
          throw new Error('Wait for the selected videos to reach waiting or failed');
        samples[key] = {
          ...entry,
          status: 'failed',
          retry: {
            failure,
            failureCount: 7,
            firstFailureAt: Date.now() - 2100000,
            lastFailureAt: Date.now(),
          },
        };
      }
      await pauseForLegacy();
      try {
        await persistLegacyFixture((current) => {
          const records = { ...current };
          for (const [key, sample] of Object.entries(samples)) {
            const video = records[key];
            if (video && video.createdAt === sample.createdAt && video.status !== 'uploaded')
              records[key] = { ...video, status: 'failed', retry: sample.retry };
          }
          return records;
        });
      } catch (error) {
        unpause();
        throw error;
      }
      console.log('[122] legacy snapshot ready; reload now');
    },
    weak,
    () => {
      const state = useVideoUploadStore.getState();
      return {
        abandoned: Object.values(state.abandoned).filter((item) => item.studentId === studentId)
          .length,
        videos: Object.entries(state.records)
          .filter(([key]) => key.startsWith(studentId + ':'))
          .map(([key, r]) => ({
            set: key.slice(studentId.length + 1),
            status: r.status,
            tier: r.tierDecision,
            tries: r.retry?.failureCount,
            firstFailureAt: r.retry?.firstFailureAt,
            now: uploadNow(),
            restarts: r.restarts,
            partBytes: r.sessionPartBytes,
            completedParts: r.parts.map((part) => part.part_number),
            codes: r.reportedCodes,
          })),
      };
    },
    async () => {
      await configureVideoUploadChannel();
      return Notifications.scheduleNotificationAsync({
        identifier: 'video-upload-failures',
        content: {
          title: 'MeetPR',
          body: '[122] legacy timeout fixture',
          data: { kind: 'timeout', studentId },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 120,
          channelId: VIDEO_UPLOAD_CHANNEL,
        },
      });
    },
  );
}
