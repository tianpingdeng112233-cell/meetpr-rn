import { useCallback, useEffect, useState } from 'react';
import { File } from 'expo-file-system';
import { ActivityIndicator, Text, ToastAndroid, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import { uploadsRepository } from '@/api/domains/uploads';
import { FeedbackVideoPlayer } from '@/features/video-player/FeedbackVideoPlayer';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { ReplayHeader, SetVideoPlayer, type TrainingReplayControl } from './SetVideoPlayer';
import { selectPlaybackSource } from './local-retention';

import { speedEntry } from '../vbt/entry';
import { onSpeedSaved, readSpeed, saveSpeed, type Measurement, type ReplaySpeed } from '../vbt/storage';
import { coachFeedback } from '@/navigation/student-feedback';

type PlaybackProps = {
  speed?: ReplaySpeed;
  localClip?: import('../vbt/engine').Clip;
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

function ResolvedVideoPlayback({ speed, localClip, localUri, attachmentId, onClose, badge, allowGalleryExport = false, inline, readOnly, trainingReplay, onReviewShown, onReview }: PlaybackProps) {
  const colors = useColors();
  const [savedMeasurement, setMeasurement] = useState<Measurement | null | undefined>(undefined);
  const localVideoId = speed?.localVideoId;
  const measurement = localVideoId || attachmentId ? savedMeasurement : null;
  const studentId = speed?.target.studentId;
  const stableSetId = speed?.target.stableSetId;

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
    const unsubscribe = onSpeedSaved(load);
    return () => { live = false; unsubscribe(); };
  }, [studentId, stableSetId, localVideoId, attachmentId]);
  const [source, setSource] = useState<{ uri: string; clip?: PlaybackProps['localClip'] }>();
  const uri = source?.uri ?? null;
  // Both players match the current URI against this selection on every retry.
  // A remote first frame must not discard the range for a later local read.
  const clip = source?.clip ?? localClip;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A replay opened before delivery holds the trimmed file. Never refresh that
  // decoder or its gallery export to an uncut file without the clip metadata.
  const playbackUri = localUri ?? (trainingReplay && uri?.startsWith('file:') && localClip ? uri : localClip?.uri) ?? null;
  const refreshURL = useCallback(() => selectPlaybackSource(
    playbackUri,
    localVideoExists,
    async () => {
      if (!attachmentId) throw new Error('No remote video');
      return (await uploadsRepository.url(attachmentId)).url;
    },
  ), [playbackUri, attachmentId]);
  // Delivery changes the source for future requests, never the running decoder.
  const pinned = Boolean(trainingReplay && uri);
  useEffect(() => {
    if (pinned) return;
    let live = true;
    void refreshURL().then(value => { if (live) setSource({ uri: value, clip: localClip }); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [refreshURL, attempt, pinned, localClip]);
  const entry = speed && speedEntry(speed.target.lift, !!measurement, { createdAt: speed.createdAt, originalUri: localClip?.uri });
  if ((uri || failed) && entry === 'result' && measurement && badge && speed) {
    // History also mounts this player without native recording or compression services.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SpeedReplay } = require('../vbt/SpeedReplay') as typeof import('../vbt/SpeedReplay');
    return <SpeedReplay clip={clip} uri={uri} measurement={measurement} badge={badge}
      readOnly={readOnly} videoId={attachmentId ?? localUri ?? uri ?? undefined} refreshURL={refreshURL} onClose={onClose} suspended={trainingReplay?.suspended}
      onReviewShown={onReviewShown} onReview={onReview} />;
  }
  const measure = entry === 'measure' && localClip && badge && speed && localVideoExists(localClip.uri)
    ? (pause: () => void) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { SpeedAction } = require('../vbt/SpeedAction') as typeof import('../vbt/SpeedAction');
      return <SpeedAction uploaded pause={pause} target={speed.target} badge={badge} clip={localClip}
        disabled={trainingReplay?.suspended} onMeasured={data => {
          try { saveSpeed({ ...speed.target, localVideoId, attachmentId: attachmentId ?? undefined }, data); }
          catch { coachFeedback.android(t('vbt.localError'), ToastAndroid.LONG); }
          setMeasurement(data);
        }} />;
    } : undefined;
  if (uri && speed && measurement === undefined) return <View style={{ flex: 1, backgroundColor: 'black' }} />;
  if (uri && (inline || readOnly || trainingReplay)) return <SetVideoPlayer clip={clip} measure={measure} trainingReplay={trainingReplay} videoId={attachmentId ?? localUri ?? uri} allowGalleryExport={allowGalleryExport} uri={uri} refreshURL={refreshURL} badge={badge} readOnly={readOnly} onClose={onClose} onReviewShown={onReviewShown} onReview={onReview} />;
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
