import { useEditorSpeed } from '../vbt/useEditorSpeed';
import type { Measurement, SpeedSet } from '../vbt/storage';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { TrimMetrics } from './telemetry';
import { useRef, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { ActivityIndicator, StatusBar, StyleSheet, Text, View } from 'react-native';
import Video from 'react-native-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { font, radius, spacing, useColors } from '@/design';
import { useTheme } from '@/design/theme';
import { TrimSurface } from './TrimPlayButton';
import { t } from '@/i18n';
import { videoTranscodes } from './recording-gallery';
import { trimAlbumVideo } from './trim-native';
import { type TrimOutcome } from './trim-session';
import { isTrimSelectionValid } from './trim-selection';
import { TrimHint, useTrimHint } from './TrimHint';
import { TrimTimeline } from './TrimTimeline';
import { useTrimSource, warnTrimPreparation } from './useTrimSource';

export function VideoTrimView({ speedSet, badge, uri, onOutcome, context, onConfirm, onProcessingError }: { speedSet?: SpeedSet; badge?: VideoBadgeInfo | null; context?:import('@/analytics/student-action').StudentContext; onConfirm?:()=>void; onProcessingError?:()=>void; uri: string; onOutcome: (outcome: TrimOutcome, speed?: Measurement) => void }) {
  const colors = useColors();
  const { scheme } = useTheme();
  const [metrics] = useState(()=>new TrimMetrics('album',context));
  const handoff = useRef<Measurement | undefined>(undefined);
  const { session, workingUri, thumbnails, status, playback } = useTrimSource(uri, (outcome,current)=>{
    if (outcome.type==='failed') { metrics.report('failed',current); onProcessingError?.(); }
    if (outcome.type==='cancelled') metrics.report('exit',current);
    if (handoff.current && outcome.type === 'saved') onOutcome(outcome, handoff.current);
    else onOutcome(outcome);
  });
  const { player, selection, playing, setPlaying } = playback;
  const [previewFailed, setPreviewFailed] = useState(false);
  const previewFailureReported = useRef(false);
  const ready = status === 'ready' && isTrimSelectionValid(selection);
  const canPreview = !previewFailed;
  const [exporting, setExporting] = useState(false);
  const hint = useTrimHint(ready && canPreview && playback.ready && !exporting, selection.sourceDurationSeconds);
  const speed = useEditorSpeed(speedSet, badge, workingUri, selection, () => setPlaying(false), exporting || !ready);
  const exportingRef = useRef(false);
  const move = (edge: 'start' | 'end', seconds: number) => {
    if (ready && !exportingRef.current) { hint.close(); playback.move(edge, seconds); }
  };
  const close = () => {
    if (!exportingRef.current) session.current?.cancelled();
  };
  const save = async () => {
    const current = session.current;
    if (!ready || !workingUri || !current?.active || exportingRef.current) return;
    hint.close();
    metrics.report('confirm',selection); onConfirm?.();
    exportingRef.current = true;
    setExporting(true);
    setPlaying(false);
    try {
      // The user is waiting on this trim: it never queues behind another video's background work.
      const result = await videoTranscodes.runUserTask(async () => {
        if (!current.active) throw new Error('Trim cancelled');
        return trimAlbumVideo(workingUri, Math.round(selection.startSeconds * 1000), Math.round(selection.endSeconds * 1000));
      });
      if (current.active) {
        handoff.current = speed.measurement;
        if (playback.edited) hint.dismiss();
      }
      current.saved(result);
    } catch (error) {
      if (!current.active) return;
      warnTrimPreparation('export', error);
      current.failed();
    }
  };
  return (
    <Modal visible presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />
      <SafeAreaView testID="trim-page" style={{ flex: 1, backgroundColor: colors.bgBase }}>
        <View testID="trim-header" style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.base, backgroundColor: colors.bgBase }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('student.cameraRecorderView.copy005')} disabled={exporting} onPress={close} style={[styles.toolbarButton, { borderRadius: radius.pill, backgroundColor: colors.surfaceRaised }]}>
            <MaterialCommunityIcons name="close" size={22} color={colors.textPrimary} />
          </Pressable>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, textAlign: 'center', color: colors.textPrimary, ...font.body(17, 'semibold') }}>{t('student.videoTrimView.copy002')}</Text>
          <Pressable testID="trim-upload" accessibilityRole="button" accessibilityLabel={t('student.allDay.upload')}
            accessibilityState={{ disabled: !ready || exporting, busy: exporting }} feedback={exporting ? 'none' : 'standard'} disabled={!ready || exporting} onPress={() => void save()}
            style={[styles.toolbarButton, { paddingHorizontal: 18, borderRadius: radius.pill, backgroundColor: colors.gold500 }]}>
            {exporting ? <ActivityIndicator color={colors.inkOnGold} /> : <Text style={{ color: colors.inkOnGold, ...font.body(16, 'bold') }}>{t('student.allDay.upload')}</Text>}
          </Pressable>
        </View>
        <View testID="trim-video" style={{ flex: 1, minHeight: 180, marginHorizontal: spacing.base, backgroundColor: colors.chatImageBackground }}>
          {workingUri && canPreview ? <Video disableFocus ref={player} source={{ uri: workingUri }} paused={!playing || hint.visible} resizeMode="contain" style={StyleSheet.absoluteFill}
            progressUpdateInterval={50} onLoad={playback.onLoad} onError={event => {
              if (!session.current?.active || previewFailureReported.current) return;
              previewFailureReported.current = true;
              warnTrimPreparation('player.onError', event.error ?? event);
              setPlaying(false);
              setPreviewFailed(true);
            }}
            onSeek={playback.onSeek} onProgress={playback.onProgress} onEnd={playback.onEnd} /> : null}
          {!ready ? <View style={styles.loading}><ActivityIndicator color={colors.inkOnCTAFill} /><Text style={{ color: colors.inkOnCTAFill, ...font.body(14) }}>{t('student.videoTrimView.copy001')}</Text></View> : null}
          {!hint.visible && <TrimSurface playing={playing && canPreview} disabled={!canPreview || !playback.ready || exporting}
            onPress={() => { if (canPreview && playback.ready && !exportingRef.current) playback.toggle(); }} />}
          {speed.action && <View style={{ position: 'absolute', bottom: 12, right: 12 }}>{speed.action}</View>}
          {hint.visible && <TrimHint close={hint.close} dismiss={hint.dismiss} />}
        </View>
        <TrimTimeline metrics={metrics} selection={selection} thumbnails={thumbnails} enabled={ready && !exporting} onMove={move}
          position={playback.position} onScrub={(seconds, exact) => { if (ready && !exportingRef.current) { hint.close(); playback.scrub(seconds, exact); } }} />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  toolbarButton: { minWidth: spacing.minimumHitTarget, minHeight: spacing.minimumHitTarget, alignItems: 'center', justifyContent: 'center' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.space2 },
});
