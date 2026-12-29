import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, ToastAndroid, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { font } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useReducedMotion } from '@/design/useReducedMotion';
import { Modal } from '@/navigation/student-visibility';
import { coachFeedback } from '@/navigation/student-feedback';
import { t } from '@/i18n';
import { BadgeCaptureHost, useBadgeCapture } from '@/features/video-player/BadgeCaptureHost';
import { timeText } from '@/features/video-player/time';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { GallerySaveCancelled, galleryPermission, saveReplayVideo, saveSelectedVideo } from '../video-upload/gallery-save';
import { useSetPlayback } from '../video-upload/useSetPlayback';
import { Pill, RoundButton, SpeedHeader } from './Controls';
import { SpeedBadge, SpeedGraphics } from './SpeedOverlay';
import type { Measurement } from './storage';

type Props = {
  /** Null when the video cannot be fetched. The stored result stays reachable. */
  clip?: import('./engine').Clip;
  uri: string | null; badge: VideoBadgeInfo; measurement: Measurement; onClose: () => void;
  editor?: boolean; readOnly?: boolean; suspended?: boolean; videoId?: string; refreshURL: () => Promise<string>;
  onReview?: () => void; onReviewShown?: () => void;
};

export function SpeedReplay(props: Props) {
  return <BadgeCaptureHost handoffOnDismiss><Player {...props} /></BadgeCaptureHost>;
}

function Player({ clip, uri, badge, measurement, onClose, editor, readOnly, suspended, videoId, refreshURL, onReview, onReviewShown }: Props) {
  const [details, setDetails] = useState(false);
  const [failed, setFailed] = useState(!uri);
  const [source, setSource] = useState(uri ?? '');
  const [attempt, setAttempt] = useState(0);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { decoder, dispatch, track, loaded, state, aspect, togglePlayback } = useSetPlayback({
    source, clip: editor ? measurement : source === clip?.uri ? clip : undefined, precise: true, expanded: true, autoPlay: true, trackStyle: 'replay',
    suspended: suspended || details, failed, attempt, onError: () => setFailed(true),
  });
  const retry = async () => {
    try {
      setSource(await refreshURL());
      setFailed(false);
      setAttempt(n => n + 1);
    } catch { setFailed(true); }
  };
  const save = source && <SaveClip editor={editor} uri={source} badge={badge}
    videoId={videoId} refreshURL={refreshURL} pause={() => dispatch({ type: 'pause' })}
    clip={editor ? { uri: source, startSeconds: measurement.startSeconds, endSeconds: measurement.endSeconds }
      : clip} />;
  const needsRpe = badge.rpe == null;
  const ended = state.duration > 0 && state.position >= state.duration;
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!ended || !needsRpe || reduced) return;
    const pulse = Animated.loop(Animated.sequence([.65, 1].map(toValue =>
      Animated.timing(opacity, { toValue, duration: 550, useNativeDriver: true }))));
    pulse.start();
    return () => { pulse.stop(); opacity.setValue(1); };
  }, [ended, needsRpe, reduced, opacity]);

  const [playerWidth, setPlayerWidth] = useState(width);
  return <View style={{ flex: 1, backgroundColor: 'black' }} onLayout={e => setPlayerWidth(e.nativeEvent.layout.width)}>
    <StatusBar style="light" />
    {source ? decoder : null}
    {loaded && !failed && <>
      <SpeedGraphics aspect={aspect} time={state.position} result={measurement.result} top={insets.top + 72} bottom={140} />
      <Pressable style={styles.center} feedback="none" accessibilityRole="button" onPress={togglePlayback}
        accessibilityLabel={t(state.paused ? 'chat.playVideo' : 'training.previewPause')}>
        {state.paused && <View style={styles.play}><MaterialCommunityIcons name="play" color="white" size={34} /></View>}
      </Pressable>
    </>}
    <View style={{ paddingTop: insets.top, backgroundColor: '#00000033' }}>
      <SpeedHeader title={t('vbt.start')} onBack={onClose} right={editor
        ? <Pill label={t('vbt.done')} onPress={onClose} small />
        : save} />
    </View>
    <View pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: 14, paddingBottom: 10 }}>
      {failed ? <View style={styles.center}><Pill kind="outline" label={t('student.videoAttachmentSection.copy002')} onPress={() => void retry()} /></View>
        : !loaded && <ActivityIndicator style={styles.center} color="white" />}
      {(loaded || failed) && <View pointerEvents="box-none" style={[styles.row, { alignItems: 'flex-end' }]}>
          {!failed && <View pointerEvents="none" style={{ marginBottom: 22 }}>
            <SpeedBadge width={playerWidth * .53} badge={badge} result={measurement.result} time={state.position} />
          </View>}
          <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'flex-end', gap: 8 }}>
            {onReview && <View onLayout={onReviewShown}><Pill small kind="outline" label={t('training.coachReviewed')} onPress={onReview} /></View>}
            <Animated.View style={{ opacity, maxWidth: '100%' }}>
              <Pill small kind="outline" label={t(needsRpe ? 'vbt.rpe' : 'vbt.detail')} onPress={() => setDetails(true)} />
            </Animated.View>
          </View>
        </View>}
    </View>
    <View style={[styles.row, { paddingHorizontal: 14, paddingBottom: editor || readOnly ? insets.bottom + 12 : 8, backgroundColor: '#00000055' }]}>
      <Text allowFontScaling={false} style={styles.clock}>{timeText(state.position)}</Text>
      <View style={{ flex: 1 }}>{track}</View>
      <Text allowFontScaling={false} style={styles.clock}>{timeText(state.duration)}</Text>
      {editor && uri && <View style={{ maxWidth: '42%' }}>{save}</View>}
    </View>
    {details && <Modal visible onRequestClose={() => setDetails(false)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#111318' }}>
        <SpeedHeader title={t('vbt.title')} onBack={() => setDetails(false)} />
      </SafeAreaView>
    </Modal>}
  </View>;
}

// Card A exports just the selected range with the existing, unextended badge.
function SaveClip({ uri, videoId, refreshURL, badge, clip, editor, pause }:
  Pick<Props, 'badge' | 'clip' | 'editor' | 'videoId' | 'refreshURL'> & { uri: string; pause: () => void }) {
  const capture = useBadgeCapture();
  const saving = useRef(false);
  const [status, setStatus] = useState<'idle' | 'busy' | 'saved'>('idle');
  async function save() {
    if (saving.current) return;
    saving.current = true;
    setStatus('busy');
    pause();
    const info = { ...badge, reps: null };
    try {
      if (clip?.uri === uri) await saveSelectedVideo(clip, info, capture);
      else await saveReplayVideo(uri, info, capture, galleryPermission, refreshURL, videoId, clip);
      setStatus('saved');
    } catch (error) {
      if (!(error instanceof GallerySaveCancelled)) coachFeedback.android(t(error instanceof Error && error.message === 'Photos permission denied'
        ? 'chat.videoExport.photoPermissionDenied' : 'chat.videoExport.failed'), ToastAndroid.LONG);
      setStatus('idle');
    } finally {
      saving.current = false;
    }
  }
  const label = t(status === 'saved' ? 'vbt.saved' : status === 'busy' ? 'chat.videoExport.exporting' : 'vbt.save');
  return editor
    ? <Pill small kind="outline" label={label} disabled={status !== 'idle'} onPress={save} />
    : <RoundButton icon={status === 'saved' ? 'check' : 'download-outline'} label={label} disabled={status !== 'idle'} onPress={save} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  play: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: '#FFFFFF2E', backgroundColor: '#1B1C2099' },
  clock: { ...font.mono(12, 'semibold'), color: 'white' },
});
