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

type PlaybackProps = {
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

function ResolvedVideoPlayback({ localUri, attachmentId, onClose, badge, allowGalleryExport = false, inline, readOnly, trainingReplay, onReviewShown, onReview }: PlaybackProps) {
  const colors = useColors();
  const [uri, setUri] = useState<string | null>(null);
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
  const pinned = Boolean(trainingReplay && uri);
  useEffect(() => {
    if (pinned) return;
    let live = true;
    void refreshURL().then(value => { if (live) setUri(value); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [refreshURL, attempt, pinned]);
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
