import { coachFeedback } from '@/navigation/student-feedback';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useRef, useState } from 'react';
import { ActivityIndicator, ToastAndroid, View } from 'react-native';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { spacing } from '@/design';
import { t } from '@/i18n';
import { useBadgeCapture } from './BadgeCaptureHost';
import { presentBadge } from './badge-presentation';
import type { VideoBadgeInfo } from './types';

type ExportButtonProps = { clip?: import('@/features/training/vbt/engine').Clip; replay?: boolean; uri: string; videoId?: string; badge: VideoBadgeInfo; getBadge?: () => Promise<VideoBadgeInfo>; refreshURL: () => Promise<string> };

export function GalleryExportButton({ clip, uri, videoId, badge, getBadge, refreshURL, replay }: ExportButtonProps) {
  const capture = useBadgeCapture();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  if (!presentBadge(badge, 'export')) return null;
  async function save() {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    let setupStage: string | null = 'LOAD_EXPORT';
    try {
      // The shared coach/chat player can mount without initializing Android gallery services.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { galleryPermission, saveReplayVideo, saveSelectedVideo, GallerySaveCancelled } = require('@/features/training/video-upload/gallery-save') as typeof import('@/features/training/video-upload/gallery-save');
      setupStage = 'BADGE_DATA';
      const current = getBadge ? await getBadge() : badge;
      if (!presentBadge(current, 'export')) throw new Error('Badge unavailable');
      setupStage = null;
      try {
        const source = replay && uri.startsWith('file:') && uri !== clip?.uri ? await refreshURL() : uri;
        if (source === clip?.uri) await saveSelectedVideo(clip, current, capture);
        else await saveReplayVideo(source, current, capture, galleryPermission, refreshURL, videoId, clip);
      } catch (error) {
        if (error instanceof GallerySaveCancelled) return;
        throw error;
      }
      coachFeedback.android(t('chat.videoExport.saved'), ToastAndroid.SHORT);
    } catch (error) {
      if (setupStage) console.warn('[video.replay_save]', setupStage);
      coachFeedback.android(t(error instanceof Error && error.message === 'Photos permission denied'
        ? 'chat.videoExport.photoPermissionDenied' : 'chat.videoExport.failed'), ToastAndroid.LONG);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return <FeedbackPressable testID="feedback.video.export" accessibilityRole="button"
    accessibilityLabel={t(saving ? 'chat.videoExport.exporting' : 'student.cameraRecorderComponents.copy006')}
    accessibilityState={{ busy: saving, disabled: saving }} disabled={saving} onPress={() => void save()}
    style={{ minWidth: spacing.minimumHitTarget, minHeight: spacing.minimumHitTarget, justifyContent: 'center', alignItems: 'center' }}>
    {/* Same dark backing as the other player chrome, so the icon reads on bright footage. */}
    <View style={replay ? { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center',
      backgroundColor: 'rgba(12,15,22,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,.18)' } : { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
      backgroundColor: 'rgba(0,0,0,0.35)', borderColor: 'rgba(255,255,255,0.18)', borderWidth: 1 }}>
      {saving ? <ActivityIndicator size="small" color="white" /> :
        <MaterialCommunityIcons name="download-outline" size={20} color="white" />}
    </View>
  </FeedbackPressable>;
}
