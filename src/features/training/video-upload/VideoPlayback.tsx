import { useCallback, useEffect, useState } from 'react';
import { File } from 'expo-file-system';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import { uploadsRepository } from '@/api/domains/uploads';
import { FeedbackVideoPlayer } from '@/features/video-player/FeedbackVideoPlayer';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { ReplayHeader, SetVideoPlayer, type TrainingReplayControl } from './SetVideoPlayer';
import { selectPlaybackSource } from './local-retention';
import { onSpeedSaved, readSpeed, type Measurement, type ReplaySpeed } from '../vbt/storage';

type PlaybackProps = {
  speed?: ReplaySpeed;
  allowGalleryExport?: boolean;
  inline?: boolean;
  readOnly?: boolean;
  trainingReplay?: TrainingReplayControl;
  onReviewShown?: () => void; onReview?: () => void;
  badge?: VideoBadgeInfo | null;
  localUri: string | null;
  attachmentId: string | null;
  onClose: () => void;
};

export function VideoPlayback(props: PlaybackProps) {
  const key = props.trainingReplay ? 'training' : props.inline ? 'inline' : `${props.attachmentId}:${props.localUri}`;
  return <ResolvedVideoPlayback key={key} {...props} />;
}

export function localVideoExists(uri: string) {
  try { return new File(uri).exists; } catch { return false; }
}

function ResolvedVideoPlayback({ speed, localUri, attachmentId, onClose, badge, allowGalleryExport = false, inline, readOnly, trainingReplay, onReviewShown, onReview }: PlaybackProps) {
  const colors = useColors();
  const [savedMeasurement, setMeasurement] = useState<Measurement | null | undefined>(undefined);
  const localVideoId = speed?.localVideoId;
  const measurement = speed && (localVideoId || attachmentId) ? savedMeasurement : null;
  const studentId = speed?.studentId;
  const stableSetId = speed?.stableSetId;

  useEffect(() => {
    if (!studentId || !stableSetId || (!localVideoId && !attachmentId)) return;
    let live = true;
    let revision = 0;
    const load = () => {
      const request = ++revision;
      void readSpeed({ studentId, stableSetId, localVideoId, attachmentId: attachmentId ?? undefined }).then(value => {
        if (live && request === revision) setMeasurement(value);
      });
    };
    load();
    const unsubscribe = onSpeedSaved(saved => {
      if (saved.studentId === studentId && saved.stableSetId === stableSetId) load();
    });
    return () => { live = false; unsubscribe(); };
  }, [studentId, stableSetId, localVideoId, attachmentId]);
  const [resolvedUri, setUri] = useState<string | null>(null);
  // Resolve the player before auto-play or gallery export becomes available.
  const uri = measurement === undefined ? null : resolvedUri;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const refreshURL = useCallback(() => selectPlaybackSource(
    localUri,
    localVideoExists,
    async () => {
      if (!attachmentId) throw new Error('No remote video');
      return (await uploadsRepository.url(attachmentId)).url;
    },
  ), [localUri, attachmentId]);
  // Delivery changes the source for future requests, never the running decoder.
  const pinned = Boolean(trainingReplay && resolvedUri);
  useEffect(() => {
    if (pinned) return;
    let live = true;
    void refreshURL().then(value => { if (live) setUri(value); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [refreshURL, attempt, pinned]);
  if ((uri || failed) && measurement && badge) {
    // History also mounts this player without native recording or compression services.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SpeedReplay } = require('../vbt/SpeedReplay') as typeof import('../vbt/SpeedReplay');
    return <SpeedReplay uri={uri} measurement={measurement} badge={badge}
      readOnly={readOnly} videoId={attachmentId ?? localUri ?? uri ?? undefined} refreshURL={refreshURL} onClose={onClose} suspended={trainingReplay?.suspended}
      onReviewShown={onReviewShown} onReview={onReview} />;
  }
  if (uri && (inline || readOnly || trainingReplay)) return <SetVideoPlayer trainingReplay={trainingReplay} videoId={attachmentId ?? localUri ?? uri} allowGalleryExport={allowGalleryExport} uri={uri} refreshURL={refreshURL} badge={badge} readOnly={readOnly} onClose={onClose} onReviewShown={onReviewShown} onReview={onReview} />;
  if (uri) return <FeedbackVideoPlayer allowGalleryExport={allowGalleryExport} videoId={attachmentId ?? localUri ?? ''} url={uri} markers={null} badge={badge} refreshURL={refreshURL} onClose={onClose} />;
  const Container = inline || trainingReplay ? View : SafeAreaView;
  if (trainingReplay) return <View style={{ flex: 1, backgroundColor: 'black' }}>
    <ReplayHeader onClose={onClose} />
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md }}>
      {failed ? <>
        <Text style={{ color: 'white' }}>{t('student.videoAttachmentSection.copy004')}</Text>
        <AppButton label={t('student.videoAttachmentSection.copy002')} onPress={() => { setFailed(false); setAttempt(value => value + 1); }} />
      </> : <ActivityIndicator color="white" accessibilityLabel={t('chat.refreshing')} />}
    </View>
  </View>;
  return <Container style={inline ? { backgroundColor: colors.videoWorkbenchFill } : { flex: 1, backgroundColor: colors.bgBase }}>
    <View style={{ padding: spacing.base, gap: spacing.md }}>
      {!inline ? <AppButton haptic="none" variant="secondary" label={t('chat.closePlayback')} onPress={onClose} /> : null}
      {failed ? <>
        <Text style={{ color: colors.textSecondary }}>{t('student.videoAttachmentSection.copy004')}</Text>
        <AppButton label={t('student.videoAttachmentSection.copy002')} onPress={() => { setFailed(false); setAttempt(value => value + 1); }} />
      </> : <ActivityIndicator color={colors.gold500} accessibilityLabel={t('chat.refreshing')} />}
    </View>
  </Container>;
}
