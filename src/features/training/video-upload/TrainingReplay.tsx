import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useLayoutEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { font, resolveColors } from '@/design';
import { ColorSchemeProvider } from '@/design/theme';
import { useReducedMotion } from '@/design/useReducedMotion';
import { getLocale, t } from '@/i18n';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { holdLocalVideo } from './native';
import { sameVideo, type VideoUploadRecord } from './model';
import { hasRetryVideo } from './manager';
import { VideoPlayback } from './VideoPlayback';
import { replayBar, type ReplayAction } from './replay-bar';

const replayColors = { delivered: '#4ADE80', failed: '#FF8A7A', sending: '#FFFFFF', panel: '#12151C' };
const actionLabels = {
  retry: 'student.videoAttachmentV3Controls.copy009',
  replace: 'student.videoAttachmentV3Controls.copy004',
  delete: 'student.videoAttachmentV3Controls.copy005',
} as const;

type Props = {
  state: Parameters<typeof replayBar>[0];
  record: VideoUploadRecord;
  editable: boolean;
  busy: boolean;
  badge?: VideoBadgeInfo | null;
  localUri: string | null;
  attachmentId: string | null;
  working?: ReplayAction;
  onClose: () => void;
  onAction: (action: ReplayAction, confirmed?: VideoUploadRecord) => Promise<void>;
};

export function TrainingReplay({ state, record, editable, busy, badge, localUri, attachmentId, working, onClose, onAction }: Props) {
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const [clip, setClip] = useState({ record, version: 0 });
  const previous = clip.record;
  if (!sameVideo(previous, record) || previous.status !== record.status) {
    // Preparing, delivering and retiring a local copy leave the decoder running.
    // A different clip can have the same creation timestamp.
    const replaced = previous.createdAt !== record.createdAt ||
      (record.source && record.source.uri !== previous.source?.uri) ||
      (previous.localUri && record.localUri && previous.localUri !== record.localUri) ||
      (previous.status === 'uploaded' && record.status === 'uploaded' && previous.attachmentId !== record.attachmentId);
    setClip({ record, version: replaced ? clip.version + 1 : clip.version });
  }
  const [confirm, setConfirm] = useState<VideoUploadRecord | null>(null);
  if (confirm && (!editable || !sameVideo(confirm, record))) setConfirm(null);
  const disabled = busy || !!working;
  const suspended = !!confirm || busy || working === 'delete' || (working === 'retry' && state === 'failed');
  const bar = replayBar(state, record.progress, state === 'failed' && hasRetryVideo(record), editable, getLocale());
  const stacked = width / fontScale < (state === 'failed' ? 380 : 320);
  const color = replayColors[state];
  const hint = bar.hint ? t('training.replay.local') : '';
  const cancel = () => setConfirm(null);
  function run(action: ReplayAction) {
    if (!editable || disabled) return;
    cancel();
    return onAction(action, confirm ?? undefined);
  }
  return <Modal visible presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent
    animationType={reduced ? 'none' : 'slide'} onRequestClose={confirm ? cancel : onClose}>
    <ColorSchemeProvider scheme="dark">
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: 'black' }}>
        <ReplayVideo key={clip.version} localUri={localUri} attachmentId={attachmentId} badge={badge}
          onClose={onClose} suspended={suspended} />
        <View style={{ backgroundColor: replayColors.panel, borderTopColor: '#FFFFFF14', borderTopWidth: StyleSheet.hairlineWidth,
          paddingLeft: 18 + insets.left, paddingRight: 8 + insets.right, paddingTop: 12, paddingBottom: 16 + insets.bottom,
          minHeight: 92 + insets.bottom, flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'stretch' : 'center', gap: 6 }}>
          <View accessible accessibilityLiveRegion="polite" accessibilityLabel={[bar.label, hint].filter(Boolean).join('. ')}
            style={{ flex: stacked ? undefined : 1 }}>
            <View style={{ flexDirection: 'row', gap: 7, alignItems: 'center' }}>
              {state !== 'sending' && <MaterialCommunityIcons name={state === 'failed' ? 'alert-outline' : 'check'} size={20} color={color} />}
              <Text style={{ ...font.body(16, 'semibold'), color, flexShrink: 1 }}>{bar.label}</Text>
            </View>
            {bar.hint && <Text style={{ ...font.body(13), color: '#9AA3B2', marginTop: 4 }}>{hint}</Text>}
            {bar.percent !== null && <View style={{ marginTop: 9, height: 4, width: '100%', maxWidth: 120, borderRadius: 2, backgroundColor: '#FFFFFF29' }}>
              <View style={{ height: 4, width: `${bar.percent}%`, borderRadius: 2, backgroundColor: resolveColors('dark').gold500 }} />
            </View>}
          </View>
          {editable && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            {bar.actions.map(action => {
              const retry = action === 'retry';
              const label = t(actionLabels[action]);
              const ink = retry ? '#111827' : action === 'delete' ? replayColors.failed : '#E5E7EB';
              return <Pressable key={action} testID={`replay-${action}`} accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
                onPress={() => action === 'delete' ? setConfirm(record) : void run(action)}
                style={retry ? styles.retry : styles.action}>
                <MaterialCommunityIcons name={retry ? 'refresh' : action === 'replace' ? 'image-outline' : 'trash-can-outline'} size={retry ? 19 : 23} color={ink} />
                <Text style={{ ...font.body(retry ? 16 : 13, retry ? 'bold' : 'medium'), color: ink }}>{label}</Text>
              </Pressable>;
            })}
          </View>}
        </View>
      </View>
      {confirm && editable && <Modal transparent visible animationType={reduced ? 'none' : 'fade'} onRequestClose={cancel}
        statusBarTranslucent navigationBarTranslucent>
        <View style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: 14, paddingBottom: 22 + insets.bottom, backgroundColor: 'rgba(0,0,0,.5)' }}>
          <View accessibilityViewIsModal style={{ backgroundColor: 'white', borderRadius: 24, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 18 }}>
            <Text accessibilityRole="header" style={{ ...font.body(20, 'bold'), color: '#111827' }}>{t('training.replay.delete')}</Text>
            <Text style={{ ...font.body(15), color: '#4B5563', marginTop: 8, marginBottom: 20 }}>
              {t(state === 'delivered' ? 'training.replay.delivered' : 'training.replay.undelivered')}
            </Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('chat.cancel')} onPress={cancel}
                style={[styles.confirmButton, { borderColor: '#D1D5DB', borderWidth: 1 }]}>
                <Text style={{ ...font.body(16, 'semibold'), color: '#111827' }}>{t('chat.cancel')}</Text>
              </Pressable>
              <Pressable testID="replay-confirm-delete" accessibilityRole="button" accessibilityLabel={t(actionLabels.delete)}
                disabled={disabled} onPress={() => run('delete')} style={[styles.confirmButton, { backgroundColor: '#DC2626' }]}>
                <Text style={{ ...font.body(16, 'semibold'), color: 'white' }}>{t(actionLabels.delete)}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>}
    </ColorSchemeProvider>
  </Modal>;
}

// Keep the original readable until the decoder closes, even when upload retires it.
function ReplayVideo({ localUri, suspended, ...props }: Pick<Props, 'localUri' | 'attachmentId' | 'badge' | 'onClose'> & { suspended: boolean }) {
  const original = useRef(localUri);
  useLayoutEffect(() => original.current ? holdLocalVideo(original.current) : undefined, []);
  return <VideoPlayback {...props} localUri={localUri} allowGalleryExport trainingReplay={{ suspended }} />;
}

const styles = StyleSheet.create({
  action: { minWidth: 60, minHeight: 56, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', gap: 5 },
  retry: { minHeight: 48, paddingHorizontal: 18, borderRadius: 24, backgroundColor: 'white', flexDirection: 'row', alignItems: 'center', gap: 7, marginRight: 4 },
  confirmButton: { flex: 1, minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
});
