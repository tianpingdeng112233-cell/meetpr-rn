import { useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { Text, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { AppButton, font, radius, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import type { SetLogUpsertRequest } from '@/api/domains/sets';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { VideoNativeError } from './native-error';
import { useVideoUploadStore } from './store';

export type RetryVideo = { stableSetId: string; badge?: VideoBadgeInfo; measurable?: boolean };

/** Shared by editable sets and read-only history; identity stays with the failed set. */
export function useVideoDeliveryRetry(studentId: string, callbacks?: {
  canReplace?: () => boolean; disabled?: boolean; onRetryError?: (error: unknown) => void;
  ensureSetLog: () => Promise<string>; buildLogRequest?: () => SetLogUpsertRequest;
}) {
  const colors = useColors();
  const [missing, setMissing] = useState<RetryVideo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (callbacks?.disabled && missing.length) setMissing([]);
  const selected = missing[0];
  const record = useVideoUploadStore(state => selected ? state.records[`${studentId}:${selected.stableSetId}`] : undefined);
  const retry = async (videos: readonly RetryVideo[]) => {
    // Load native upload dependencies only when a retry is requested.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { videoUploadManager } = require('./manager') as typeof import('./manager');
    const absent = videos.filter(video => videoUploadManager.needsReselection({ studentId, stableSetId: video.stableSetId }));
    setError(null);
    setMissing(absent);
    await Promise.all(videos.filter(video => !absent.includes(video)).map(async video => {
      const identity = { studentId, stableSetId: video.stableSetId };
      await videoUploadManager.retry(identity, callbacks?.ensureSetLog, callbacks?.buildLogRequest);
      // Completing saved parts can reveal a dead session that now needs a local file.
      if (videoUploadManager.needsReselection(identity)) {
        setMissing(current => current.some(row => row.stableSetId === video.stableSetId)
          ? current : [...current, video]);
      }
    })).catch(error => {
      if (callbacks?.onRetryError) callbacks.onRetryError(error);
      else setError(t('student.videoAttachmentViewModel.copy001'));
    });
  };
  const close = () => { if (!busy) { setMissing([]); setError(null); } };
  const badge = selected?.badge;
  const details = [badge?.exerciseName, badge?.setOrdinal ? t('student.historyEntriesView.copy001', [badge.setOrdinal]) : null,
    badge?.weightKg != null && badge?.reps != null ? `${badge.weightKg} kg × ${badge.reps}` : null,
    badge?.rpe != null ? `RPE ${badge.rpe}` : null].filter(Boolean).join(' · ');
  const recovery = selected ? <Modal transparent visible animationType="slide" onRequestClose={close}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.modalShadow }}>
      <View accessibilityViewIsModal style={{ padding: spacing.xl, paddingBottom: spacing.xxl, gap: spacing.md, backgroundColor: colors.surfaceCard, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card }}>
        {details ? <Text style={{ ...font.body(12), color: colors.textSecondary }}>{details}</Text> : null}
        <MaterialCommunityIcons name="alert-circle-outline" color={colors.danger} size={28} />
        <Text style={{ ...font.body(20, 'bold'), color: colors.danger }}>{t('student.videoDelivery.missingTitle')}</Text>
        <Text style={{ ...font.body(15), color: colors.textSecondary }}>{t('student.videoDelivery.missingBody')}{record?.savedToPhotos ? ` ${t('student.videoDelivery.savedToPhotos')}` : ''}</Text>
        {error ? <Text style={{ ...font.body(13), color: colors.danger }}>{error}</Text> : null}
        <AppButton disabled={busy} label={t('student.videoDelivery.pickAgain')} onPress={() => {
          setBusy(true); setError(null);
          void (async () => {
            const { pickTrainingVideo } = await import('./native');
            const { videoUploadManager } = await import('./manager');
            const selection = await pickTrainingVideo();
            if (!selection) return;
            if (callbacks?.canReplace && !callbacks.canReplace()) { selection.release(); return; }
            const { video } = selection;
            // Zero end: the manager reads the duration from the retained file.
            const speed = selected.measurable ? { original: { uri: video.uri, startSeconds: 0, endSeconds: 0 } } : undefined;
            const replacement = videoUploadManager.replaceMissing({ studentId, stableSetId: selected.stableSetId }, speed ? { ...video, speed } : video, callbacks?.ensureSetLog);
            selection.release(false); // attach takes ownership before its first await
            await replacement;
            setMissing(current => current.slice(1));
          })().catch(cause => setError(cause instanceof VideoNativeError ? cause.copy : t('student.videoAttachmentViewModel.copy001'))).finally(() => setBusy(false));
        }} />
        <AppButton variant="link" chevron={false} disabled={busy} label={t('student.videoDelivery.later')} onPress={close} />
      </View>
    </View>
  </Modal> : null;
  return { retry, recovery };
}
