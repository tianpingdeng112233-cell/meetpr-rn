import { FeedbackVisit } from '@/features/feedback/feedback-visit';
import { useUnboundShell } from '@/navigation/unbound-shell';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { feedbackRepository, type FeedbackItem } from '@/api/domains/feedback';
import { measuredAttachment, videoListLimit } from '../vbt/measured-attachment';
import { VBT_ENABLED } from '../constants';
import { VideoPlayback } from './VideoPlayback';
import { File } from 'expo-file-system';
import { videosRepository, type StudentVideo } from '@/api/domains/videos';
import { font, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { hydrateVideoUploads, useVideoUploadStore } from './store';
import { EMPTY_VIDEO_UPLOAD, type VideoUploadRecord } from './model';
import { latestVideoFeedbackId, playableSetVideo, type ReplayVideo } from './completed-replay';
import { setCameraTarget, SetVideoCamera, setVideoCameraState } from './SetVideoCamera';
import { hasVideoDeliveryFailure } from './delivery-failures';
import { useVideoDeliveryRetry } from './VideoDeliveryRecovery';

type ReplaySelection = ReplayVideo & { localClip?: VideoUploadRecord['speedOriginal']; badge: VideoBadgeInfo; speed?: import('../vbt/storage').ReplaySpeed };
const ReplayContext = createContext<{ studentId: string; videos: readonly StudentVideo[]; play: (selection: ReplaySelection) => void }>({ studentId: '', videos: [], play: () => {} });

/** One list request for all rows, kept separate from editable attachment hydration. */
export function CompletedVideoReplayProvider({ studentId, children, onNavigate, onVideoActivity }: {
  studentId: string; children: ReactNode; onNavigate?: () => void;
  onVideoActivity?: (id: string, active: boolean) => void;
}) {
  const router = useRouter();
  const [selection, setSelection] = useState<ReplaySelection | null>(null);
  useEffect(() => {
    if (!selection || !onVideoActivity) return;
    onVideoActivity('completed-replay', true);
    return () => onVideoActivity('completed-replay', false);
  }, [selection, onVideoActivity]);
  const [feedback, setFeedback] = useState<{ studentId: string; items: FeedbackItem[] } | null>(null);
  const shell = useUnboundShell();
  const videoId = shell ? null : selection?.attachmentId ?? null;
  useEffect(() => {
    let live = true;
    if (studentId && videoId) void feedbackRepository.list(studentId).then(({ items }) => { if (live) setFeedback({ studentId, items }); }).catch(() => {});
    return () => { live = false; };
  }, [studentId, videoId]);
  const feedbackId = latestVideoFeedbackId(videoId, feedback?.studentId === studentId ? feedback.items : []);
  const visit = useMemo(() => feedbackId && videoId ? new FeedbackVisit('replay',feedbackId,videoId) : undefined,[feedbackId,videoId]);
  const [result, setResult] = useState<{ studentId: string; videos: StudentVideo[] } | null>(null);
  const uploads = useVideoUploadStore(state => Object.entries(state.records)
    .filter(([key, record]) => key.startsWith(`${studentId}:`) && record.status === 'uploaded')
    .map(([key, record]) => `${key}:${record.attachmentId}`).join('|'));
  useEffect(() => {
    let live = true;
    void hydrateVideoUploads();
    if (studentId) void videosRepository.list(studentId).then(({ videos }) => {
      if (live) setResult({ studentId, videos });
    }).catch(() => { /* Video availability must not block the existing day. */ });
    return () => { live = false; };
  }, [studentId, uploads]);
  return <ReplayContext.Provider value={{ studentId, videos: result?.studentId === studentId ? result.videos : [], play: setSelection }}>
    {children}
    {selection ? <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={() => setSelection(null)}>
      <VideoPlayback allowGalleryExport {...selection} readOnly onClose={() => setSelection(null)}
        onReviewShown={() => visit?.event('text','shown')} onReview={feedbackId ? () => {
        visit?.event('text','click');
        setSelection(null);
        onNavigate?.();
        router.push({ pathname: '/(student)/feedback/[feedbackId]', params: { feedbackId, ...(visit?.id ? {openId:visit.id} : {}) } });
      } : undefined} />
    </Modal> : null}
  </ReplayContext.Provider>;
}

type ReplaySet = { setLogId: string | null; stableSetId?: string; readyVideoId?: string | null };
const VideoColumnContext = createContext(0);

function resolveSetVideo(studentId: string, videos: readonly StudentVideo[], records: Record<string, VideoUploadRecord>, { setLogId, stableSetId }: ReplaySet) {
  const direct = stableSetId ? records[`${studentId}:${stableSetId}`] : undefined;
  const entry = direct && (!direct.setLogId || direct.setLogId === setLogId)
    ? direct : Object.entries(records).find(([key, record]) => key.startsWith(`${studentId}:`) && setLogId && record.setLogId === setLogId)?.[1] ?? EMPTY_VIDEO_UPLOAD;
  const indicatorSetId = direct === entry ? stableSetId : Object.keys(records).find(key => records[key] === entry)?.slice(studentId.length + 1);
  const localUri = entry.localUri ?? entry.source?.uri;
  let exists = false;
  try { exists = Boolean(localUri && new File(localUri).exists); } catch { /* Missing retained file falls back to remote. */ }
  return { entry, indicatorSetId, video: playableSetVideo(setLogId, videos, entry, exists) };
}

/** Reserve a trailing column within one exercise; compact rows also show pending uploads. */
export function CompletedVideoGroup({ sets, children, compact = false }: { sets: readonly ReplaySet[]; children: (hasVideo: boolean) => ReactNode; compact?: boolean }) {
  const { studentId, videos } = useContext(ReplayContext);
  const records = useVideoUploadStore(state => state.records);
  const resolved = sets.map(set => resolveSetVideo(studentId, videos, records, set));
  const shell = useUnboundShell();
  const failed = !shell && resolved.some(set => hasVideoDeliveryFailure(set.entry));
  const hasVideo = failed || resolved.some(set => set.video !== null || set.entry.status !== 'none');
  const width = compact ? (hasVideo ? setCameraTarget.width : 0) : failed ? 100 : hasVideo ? 22 : 0;
  return <VideoColumnContext.Provider value={width}>{children(hasVideo)}</VideoColumnContext.Provider>;
}

export function CompletedSetVideo({ speedSet, setLogId, stableSetId, readyVideoId, cachedVideoId, badge, compact = false, historyChip = false }: ReplaySet & {
  /** From a log that may predate a deletion. Used only when the video list cannot rule it out. */
  cachedVideoId?: string | null; speedSet?: import('../vbt/storage').SpeedSet; badge: VideoBadgeInfo; compact?: boolean; historyChip?: boolean }) {
  const { studentId, videos, play } = useContext(ReplayContext);
  const reserveColumn = useContext(VideoColumnContext);
  const shell = useUnboundShell();
  const { retry, recovery } = useVideoDeliveryRetry(studentId);
  const colors = useColors();
  const records = useVideoUploadStore(state => state.records);
  const resolved = resolveSetVideo(studentId, videos, records, { setLogId, stableSetId });
  const { entry, indicatorSetId } = resolved;
  // After unbinding, a local failed retry must neither expose a write control nor hide a prior delivered clip.
  // A set can outlive the 100 most recent clips returned by the video wall.
  // Only recover a measured attachment, and only if the server still serves it.
  const missingSet = speedSet && !resolved.video && entry.status === 'none' && videos.length >= videoListLimit &&
    readyVideoId === undefined && cachedVideoId !== null ? speedSet.stableSetId : undefined;
  const [verified, setVerified] = useState<{ studentId: string; set: string; id: string; videos: readonly StudentVideo[] }>();
  useEffect(() => {
    if (!missingSet) return;
    let live = true;
    void measuredAttachment(studentId, missingSet, cachedVideoId).then(id => {
      if (live && id) setVerified({ studentId, set: missingSet, id, videos });
    });
    return () => { live = false; };
  }, [studentId, missingSet, cachedVideoId, videos]);
  const linked = readyVideoId ?? (verified?.videos === videos && verified.studentId === studentId &&
    verified.set === missingSet && (!cachedVideoId || cachedVideoId === verified.id) ? verified.id : null);
  const conflictingOriginal = VBT_ENABLED && entry.status === 'uploaded' && entry.speedOriginal &&
    readyVideoId && readyVideoId !== entry.attachmentId;
  const ready = linked && (shell || entry.status === 'none' || conflictingOriginal) ? { attachmentId: linked, localUri: null } : null;
  const video = (conflictingOriginal ? null : resolved.video) ??
    (shell || conflictingOriginal ? playableSetVideo(setLogId, videos, EMPTY_VIDEO_UPLOAD, false) : null) ?? ready;
  // Calendar rows can play the delivered range offline without a measurement entry.
  const sameAttachment = entry.status === 'uploaded' && !!entry.attachmentId && entry.attachmentId === video?.attachmentId;
  const localClip = VBT_ENABLED && sameAttachment && !conflictingOriginal ? entry.speedOriginal : undefined;
  const speed = speedSet && { target: speedSet, localVideoId: sameAttachment ? entry.localVideoId : undefined, createdAt: entry.createdAt };
  if (compact) {
    // Upload completion alone is not delivery: the selected clip must belong to this set.
    const delivered = video && (video === ready || videos.some(remote => remote.id === video.attachmentId && setLogId && remote.set_log_id === setLogId)
      || (entry.status === 'uploaded' && entry.setLogId && entry.attachmentId));
    if (shell && !delivered) return null;
    if (historyChip) {
      const failed = !shell && hasVideoDeliveryFailure(entry) && indicatorSetId;
      if (!delivered && !failed) return null;
      return <>
        <Pressable accessibilityRole="button" hitSlop={3} style={{ width: 38, height: 44, marginVertical: -6, marginRight: -10, alignItems: 'center', justifyContent: 'center' }}
          accessibilityLabel={failed ? t('student.videoDelivery.notUploaded') + ' · ' + t('student.videoAttachmentV3Controls.copy009') : t('chat.playVideo')}
          onPress={() => failed ? void retry([{ stableSetId: failed, badge, measurable: Boolean(speedSet) }]) : video && play({ ...video, badge, speed, localClip })}>
          <MaterialCommunityIcons name={failed ? 'alert' : 'video'} color={failed ? colors.videoFailure : colors.success} size={17} />
        </Pressable>
        {recovery}
      </>;
    }
    if (!video && entry.status === 'none') return reserveColumn ? <View testID="completed-video-placeholder" style={{ width: reserveColumn }} /> : null;
    // Only the training page reserves a column; history keeps its small icon.
    const large = reserveColumn > 0;
    const target = large ? setCameraTarget : { width: spacing.point40, minHeight: spacing.minimumHitTarget };
    const transferring = entry.status === 'uploading';
    const state = setVideoCameraState(entry, Boolean(delivered));
    return <Pressable accessibilityRole="button" accessibilityValue={transferring ? { min: 0, max: 100, now: Math.round(entry.progress * 100) } : undefined} accessibilityLabel={t(delivered ? 'chat.playVideo' : state === 'failed' ? 'student.videoDelivery.notUploaded' : 'student.videoUpload.sending')}
      feedback={delivered ? 'standard' : 'none'} disabled={!delivered} onPress={() => { if (delivered && video) play({ ...video, badge, speed, localClip }); }}
      style={{ ...target, alignItems: 'center', justifyContent: 'center' }}>
      <SetVideoCamera compact={large} state={state} />
    </Pressable>;
  }
  if (!shell && hasVideoDeliveryFailure(entry) && indicatorSetId) {
    return <>
      <Pressable accessibilityRole="button" accessibilityLabel={t('student.videoDelivery.notUploaded') + ' · ' + t('student.videoAttachmentV3Controls.copy009')}
        onPress={() => void retry([{ stableSetId: indicatorSetId, badge, measurable: Boolean(speedSet) }])}
        style={{ minHeight: spacing.minimumHitTarget, width: reserveColumn || 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xs }}>
        <Text style={{ ...font.body(11), color: colors.videoFailure, flexShrink: 1 }}>{t('student.videoDelivery.notUploaded')}</Text>
        <MaterialCommunityIcons name="alert" color={colors.videoFailure} size={20} />
      </Pressable>
      {recovery}
    </>;
  }
  if (!video && entry.status !== 'none' && entry.status !== 'uploaded') return <CompletedVideoSlot><SetVideoCamera state="sending" /></CompletedVideoSlot>;
  if (!video) return reserveColumn ? <CompletedVideoSlot /> : null;
  return <CompletedVideoSlot>
    <Pressable accessibilityRole="button" accessibilityLabel={t('chat.playVideo')} hitSlop={(spacing.minimumHitTarget - 22) / 2}
      onPress={() => play({ ...video, badge, speed, localClip })}
      style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
      <MaterialCommunityIcons name="play-circle-outline" size={22} color={colors.completedVideoIcon} />
    </Pressable>
  </CompletedVideoSlot>;
}

/** The 44pt native parent contains hitSlop without contributing to row height. */
function CompletedVideoSlot({ children }: { children?: ReactNode }) {
  const width = useContext(VideoColumnContext) || 22;
  return <View style={{ width, alignSelf: 'stretch' }}>
    {children ? <View collapsable={false} pointerEvents="box-none" style={{ position: 'absolute', top: '50%',
      right: (22 - spacing.minimumHitTarget) / 2, marginTop: -spacing.minimumHitTarget / 2,
      width: spacing.minimumHitTarget, height: spacing.minimumHitTarget, alignItems: 'center', justifyContent: 'center' }}>
      {children}
    </View> : null}
  </View>;
}
