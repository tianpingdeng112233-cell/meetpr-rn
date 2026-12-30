import { coachAlert } from '@/navigation/student-visibility';
import { beginDelivery, deliveryEvent, preloadDeliveryFps, type Delivery } from './telemetry';
import { studentAction, type StudentContext } from '@/analytics/student-action';
import { allowRecorder } from '@/features/permissions/recording-permission';
import { offerUploadNotification } from '@/features/permissions/notification-permission';
import { configureVideoUploadChannel } from './failure-notifier';
import { setCameraTarget, SetVideoCamera, setVideoCameraState } from './SetVideoCamera';
import { hasVideoDeliveryFailure } from './delivery-failures';
import { useVideoDeliveryRetry } from './VideoDeliveryRecovery';
import { VBT_ENABLED } from '../constants';
import type { SpeedSet, Measurement } from '../vbt/storage';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import type { SetLogUpsertRequest } from '@/api/domains/sets';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { CameraRecorder } from './CameraRecorder';
import { VideoTrimView } from './VideoTrimView';
import { create } from 'zustand';
import type { ReplayAction } from './replay-bar';
import { TrainingReplay } from './TrainingReplay';
import { VideoPlayback } from './VideoPlayback';
import { useOverlayHost } from '../OverlayHost';
import { useCameraAvailability } from './use-camera-availability';
import { sameVideo, type SelectedVideo, type VideoUploadRecord } from './model';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { t } from '@/i18n';
import { ActivityIndicator, Text, View, useWindowDimensions } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';

import { useColors, radius, spacing, font, fontMetrics } from '@/design';

import { requestVideoUploadConsent } from './consent';
import { videoUploadManager } from './manager';
import { deleteLocalVideo, pickTrainingVideo, VideoNativeError, type VideoSource } from './native';
import { holdReplayAttachment, preserveVideoAttachment, selectVideoUpload, useVideoUploadStore } from './store';

// A replay may be dismissed while a native copy, retry or delete is still pending.
const useReplayWork = create<Partial<Record<string, ReplayAction>>>(() => ({}));
async function runReplayAction(key: string, action: ReplayAction, work: () => Promise<void>) {
  if (useReplayWork.getState()[key]) return;
  useReplayWork.setState({ [key]: action });
  let held = true;
  const release = () => {
    if (!held) return;
    held = false;
    const next = { ...useReplayWork.getState() };
    delete next[key];
    useReplayWork.setState(next, true);
  };
  // Replace and retry settle only after the whole upload, which can wait for a network.
  // Once the upload owns the video, the student can already replace or delete it.
  const before = useVideoUploadStore.getState().records[key];
  const unsubscribe = action === 'delete' ? undefined : useVideoUploadStore.subscribe(({ records }) => {
    const now = records[key];
    if (now && (action === 'replace' ? !before || !sameVideo(before, now) : now.status !== before?.status)) release();
  });
  try { await work(); }
  finally { unsubscribe?.(); release(); }
}

const cameraLabels = {
  empty: 'student.videoAttachmentV3Controls.copy001',
  sending: 'student.videoUpload.sending',
  delivered: 'student.videoAttachmentV3Controls.copy006',
  failed: 'student.videoDelivery.notUploaded',
} as const;

type Props = {
  speedSet?: SpeedSet;
  onReplay?: () => void;
  closeReplay?: () => void;
  canWriteReplay?: () => boolean;
  onActivityChange?: (stableSetId: string, active: boolean) => void;
  compact?: boolean;
  context?: StudentContext;
  badge?: VideoBadgeInfo | null;
  initialCamera?: boolean;
  inputReady?: boolean;
  buildLogRequest: () => SetLogUpsertRequest;
  editable: boolean;
  ensureSetLog: () => Promise<string>;
  stableSetId: string;
  studentId: string;
};

function promptConsent(input: {
  title: string;
  message: string;
  acceptLabel: string;
  declineLabel: string;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = (value: boolean) => {
      if (resolved) return;
      resolved = true;
      resolve(value);
    };
    coachAlert(
      input.title,
      input.message,
      [
        {
          text: input.declineLabel,
          style: 'cancel',
          onPress: () => finish(false),
        },
        { text: input.acceptLabel, onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });
}

export function VideoAttachmentControls({
  onReplay, closeReplay, canWriteReplay, onActivityChange, compact: cameraOnly = false,
  context, editable, ensureSetLog, stableSetId, studentId, initialCamera,
  inputReady = true, buildLogRequest, badge, speedSet,
}: Props) {
  // Camera overlays keep the element created at presentation time. Resolve form
  // callbacks at handoff so async prefill and edits made meanwhile are included.
  const logCallbacks = useRef({ ensureSetLog, buildLogRequest, inputReady, badge });
  useLayoutEffect(() => { logCallbacks.current = { ensureSetLog, buildLogRequest, inputReady, badge }; });
  const colors = useColors();
  const { width, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 440;
  const record = useVideoUploadStore(selectVideoUpload(studentId, stableSetId));
  const empty = record.status === 'none';
  const [localReplay, setLocalReplay] = useState(false);
  const detailVisible = Boolean(closeReplay) || localReplay;
  const replayKey = studentId + ':' + stableSetId;
  const working = useReplayWork(state => detailVisible ? state[replayKey] : undefined);
  useLayoutEffect(() => {
    if (detailVisible) return holdReplayAttachment(studentId, stableSetId);
  }, [detailVisible, studentId, stableSetId]);
  const [choosing, setChoosing] = useState(false);
  const [cameraPresented, setCameraPresented] = useState(false);
  const [videoToTrim, setVideoToTrim] = useState<SelectedVideo | null>(null);
  useEffect(() => {
    if (videoToTrim) void preloadDeliveryFps(videoToTrim.uri);
  }, [videoToTrim]);
  const releasePicker = useRef<(() => void) | null>(null);
  const releaseOriginal = useRef<(() => void) | null>(null);
  const mounted = useRef(true);
  const mayWrite = useRef(editable);
  useLayoutEffect(() => {
    mayWrite.current = editable;
    if (cameraOnly && !editable) {
      releaseOriginal.current?.();
      releaseOriginal.current = null;
      releasePicker.current?.();
      releasePicker.current = null;
    }
  }, [cameraOnly, editable]);
  if (cameraOnly && !editable && videoToTrim) setVideoToTrim(null);
  const canFinishSelection = () => mounted.current && (!cameraOnly || (mayWrite.current && (canWriteReplay?.() ?? true)));
  const { retry, recovery } = useVideoDeliveryRetry(studentId, {
    ensureSetLog: cameraOnly ? () => logCallbacks.current.ensureSetLog() : ensureSetLog, buildLogRequest: inputReady ? buildLogRequest : undefined,
    canReplace: cameraOnly ? canFinishSelection : undefined,
    disabled: cameraOnly && !editable,
    onRetryError: detailVisible ? error => showActionError(error) : undefined,
  });
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; releaseOriginal.current?.(); releasePicker.current?.(); };
  }, []);
  const [isPreparing, setIsPreparing] = useState(false);
  const selecting = choosing || Boolean(videoToTrim) || isPreparing;
  // The delete may have started in an earlier replay of this set.
  const replayEnded = detailVisible && empty && !selecting && working !== 'replace';
  if (localReplay && replayEnded) setLocalReplay(false);
  useLayoutEffect(() => {
    if (replayEnded) closeReplay?.();
  }, [closeReplay, replayEnded]);
  const interactionActive = selecting || cameraPresented || detailVisible;
  useLayoutEffect(() => { onActivityChange?.(stableSetId, interactionActive); }, [onActivityChange, stableSetId, interactionActive]);
  useEffect(() => () => onActivityChange?.(stableSetId, false), [onActivityChange, stableSetId]);
  useEffect(() => useVideoUploadStore.subscribe((next, previous) => {
    const select = selectVideoUpload(studentId, stableSetId);
    const updated = select(next);
    // A previous delete may finish before the replacement publishes its durable copy.
    if (detailVisible && updated.status === 'none') return;
    if (updated !== select(previous)) setIsPreparing(false);
  }), [detailVisible, studentId, stableSetId]);
  const [actionErrorMessage, setActionErrorMessage] = useState<string | null>(null);
  const showActionError = useCallback((error: unknown) => {
    const message = error instanceof VideoNativeError
      ? error.copy
      : t('student.videoAttachmentViewModel.copy001');
    if (cameraOnly) coachAlert('', message, [{ text: t('student.cameraRecorderView.copy005') }]);
    else setActionErrorMessage(message);
  }, [cameraOnly]);
  const hasCamera = useCameraAvailability();
  const overlay = useOverlayHost();
  // CameraRecorder owns its native Modal; a second window can cover it with a blank screen.
  const [fallbackNode, setFallbackNode] = useState<ReactNode>(null);
  const dismiss = () => {
    setCameraPresented(false);
    if (overlay.isFallback) setFallbackNode(null);
    else overlay.dismiss();
  };
  const present = (node: ReactNode) => {
    setCameraPresented(true);
    if (overlay.isFallback) setFallbackNode(node);
    else overlay.present(node, dismiss);
  };
  const identity = { studentId, stableSetId };
  const delivery = useRef<Delivery | null>(null);
  const confirm = (source: 'camera' | 'album', uri: string) => {
    delivery.current = beginDelivery(context ?? { set_id: stableSetId }, source, uri) ?? null;
  };
  const processingFailed = () => {
    deliveryEvent({delivery:delivery.current ?? undefined,setLogId:null,attachmentId:null},'failed');
    delivery.current = null;
  };
  const choose = async (source: VideoSource) => {
    if (!editable || choosing || isPreparing) return;
    let trimming = false;
    onActivityChange?.(stableSetId, true);
    setChoosing(true);
    setActionErrorMessage(null);
    try {
      if (!(await requestVideoUploadConsent(AsyncStorage, promptConsent)))
        return;
      if (!canFinishSelection()) return;
      if (source === 'camera') {
        if (!(await allowRecorder())) { studentAction('camera',{...context,stage:'permission'}); return; }
        if (!mounted.current) return;
        present(
          <CameraRecorder speedSet={speedSet} context={context} onConfirm={uri => confirm('camera', uri)} onProcessingError={processingFailed} badge={badge} getBadge={() => logCallbacks.current.badge}
            onClose={dismiss}
            onLibrary={() => { dismiss(); void choose('library'); }}
            onUse={(uri, photoSave, speed) => {
              dismiss();
              attach({
                uri,
                width: 720,
                height: 1280,
                durationMs: null,
                mimeType: 'video/mp4',
                fileName: null,
                codec: null,
                rotationDegrees: 0,
              }, photoSave, speed);
            }}
          />,
        );
        return;
      }
      releaseOriginal.current = preserveVideoAttachment(studentId, stableSetId);
      const selection = await pickTrainingVideo();
      if (selection) {
        const { video, release } = selection;
        if (!canFinishSelection()) { release(); return; }
        trimming = true;
        releasePicker.current = release;
        setVideoToTrim(video);
      }
    } catch (error) {
      showActionError(error);
    } finally {
      if (!trimming) { releaseOriginal.current?.(); releaseOriginal.current = null; }
      setChoosing(false);
    }
  };
  const attach = (video: SelectedVideo, photoSave?: Promise<boolean>, speed?: Measurement) => {
    onActivityChange?.(stableSetId, true);
    setActionErrorMessage(null);
    setIsPreparing(true);
    void offerUploadNotification(configureVideoUploadChannel).catch(() => {});
    const confirmed = delivery.current; delivery.current = null;
    const start = async () => videoUploadManager
      .attach(identity, { ...video, ...(photoSave && { photoSave }), ...(speed && { measurement: speed }) }, () => {
        waitingForInput.current = !logCallbacks.current.inputReady;
        return logCallbacks.current.ensureSetLog();
      }, () => logCallbacks.current.inputReady ? logCallbacks.current.buildLogRequest() : undefined, confirmed);
    void (detailVisible ? runReplayAction(replayKey, 'replace', start) : start())
      .catch(showActionError)
      .finally(() => setIsPreparing(false));
  };
  const waitingForInput = useRef(false);
  useEffect(() => {
    if (!editable || !inputReady || !waitingForInput.current || record.status !== 'failed') return;
    waitingForInput.current = false;
    void videoUploadManager.retry(
      { studentId, stableSetId },
      () => logCallbacks.current.ensureSetLog(),
      () => logCallbacks.current.buildLogRequest(), false,
    ).catch(showActionError);
  }, [editable, inputReady, record.status, studentId, stableSetId, showActionError]);
  const autoOpened = useRef(false);
  useEffect(() => {
    if (initialCamera && hasCamera && !autoOpened.current) {
      autoOpened.current = true;
      void choose('camera');
    }
  });
  const remove = async (confirmed?: VideoUploadRecord) => {
    setActionErrorMessage(null);
    try {
      if (confirmed) await videoUploadManager.remove(identity, confirmed);
      else await videoUploadManager.remove(identity);
    } catch (error) {
      // The replay reports through a system alert, which still shows after it closes.
      if (confirmed || mounted.current) showActionError(error);
    }
  };
  const localUri = record.localUri ?? record.source?.uri ?? null;
  const playbackId = record.status === 'uploaded' ? record.attachmentId : null;
  const playable = Boolean(localUri || playbackId);
  const failed = hasVideoDeliveryFailure(record);
  const preparing = isPreparing && empty;
  const percentage = Math.round(record.progress * 100);
  const delivered = record.status === 'uploaded' && Boolean(record.setLogId && record.attachmentId);
  const transferring = record.status === 'uploading';
  const cameraState = setVideoCameraState(record, delivered, detailVisible ? selecting || working === 'replace' : isPreparing);
  const trim = videoToTrim ? <VideoTrimView speedSet={speedSet} badge={badge} context={context} onConfirm={() => confirm('album', videoToTrim.uri)} onProcessingError={processingFailed} uri={videoToTrim.uri} onOutcome={(outcome, speed) => {
      releaseOriginal.current?.(); releaseOriginal.current = null; releasePicker.current?.(); releasePicker.current = null; setVideoToTrim(null);
      if (outcome.type === 'saved' && !canFinishSelection()) {
        delivery.current = null;
        deleteLocalVideo(outcome.video.uri);
      } else if (outcome.type === 'saved') attach({ ...videoToTrim, ...outcome.video, mimeType: 'video/mp4', fileName: null }, undefined, speed);
      else if (outcome.type === 'failed') showActionError(new Error('Trim failed'));
    }} /> : null;
  if (cameraOnly) {
    const writable = editable && cameraState !== 'empty';
    const open = () => {
      if (empty) void choose('camera');
      else if (onReplay) onReplay();
      else setLocalReplay(true);
    };
    return <>
      {!closeReplay && <Pressable accessibilityRole="button" accessibilityValue={transferring ? { min: 0, max: 100, now: percentage } : undefined}
        accessibilityLabel={t(cameraLabels[cameraState])} onPress={open}
        style={{ ...setCameraTarget, justifyContent: 'center', alignItems: 'center' }}>
        <SetVideoCamera compact state={cameraState} />
      </Pressable>}
      {detailVisible && cameraState !== 'empty' && <TrainingReplay speed={VBT_ENABLED ? { studentId, stableSetId, localVideoId: record.localVideoId } : undefined} state={cameraState} record={record} working={working}
        localUri={localUri} attachmentId={playbackId} badge={badge} editable={writable}
        busy={selecting || Boolean(recovery)} onClose={closeReplay ?? (() => setLocalReplay(false))}
        onAction={(action, confirmed) => runReplayAction(replayKey, action, async () => {
          if (!canFinishSelection()) return;
          if (action === 'delete') return confirmed && remove(confirmed);
          if (action === 'replace') return choose('library');
          return retry([{ stableSetId, badge: badge ?? undefined }]);
        })} />}
      {writable && recovery}
      {trim}
      {overlay.isFallback ? fallbackNode : null}
    </>;
  }
  const errorMessage = actionErrorMessage ?? (failed && videoUploadManager.needsReselection(identity)
    ? t('student.videoDelivery.missingBody') : failed ? record.errorMessage : null);
  const statusLabel = failed ? t('student.videoDelivery.notUploaded') : record.status === 'uploaded'
    ? t('student.videoAttachmentV3Controls.copy006')
    : t(percentage > 0 ? 'student.videoUpload.sendingProgress' : 'student.videoUpload.sending', [percentage]);
  const statusText = <Text style={{ ...font.body(fontMetrics.size12), color: failed ? colors.videoFailure : colors.textSecondary, flexShrink: 1 }}>
    {statusLabel}
  </Text>;
  const statusRow = <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        {!playable && empty ? <Text style={{ color: colors.textPrimary, ...font.body(fontMetrics.size16, 'medium') }}>{t('student.videoAttachmentSection.copy001')}</Text> : null}
        {preparing ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flex: 1 }}>
          <ActivityIndicator color={colors.gold500} />
          <Text style={{ ...font.body(fontMetrics.size12, 'medium'), color: colors.textSecondary, flexShrink: 0 }}>{t('student.videoAttachmentV3Controls.copy003')}</Text>
        </View> : !empty ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flex: 1 }}>
          {statusText}
        </View> : <View style={{ flex: 1 }} />}
        {!preparing ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginLeft: 'auto', flexShrink: 0 }}>
          {empty ? <>
            <VideoAction icon="video" label={t('student.videoAttachmentV3Controls.copy001')} disabled={!editable || choosing || isPreparing || !hasCamera} onPress={() => void choose('camera')} />
            <VideoAction icon="image" label={t('student.videoAttachmentV3Controls.copy002')} disabled={!editable || choosing || isPreparing} onPress={() => void choose('library')} />
          </> : <>
            {failed ? <VideoAction compact={compact} icon="refresh" label={t('student.videoAttachmentV3Controls.copy009')} disabled={!editable || choosing || isPreparing}
              onPress={() => void retry([{ stableSetId, badge: badge ?? undefined }])} /> : null}
            <VideoAction compact={compact && failed} icon="image"
              label={t('student.videoAttachmentV3Controls.copy004')} disabled={!editable || choosing || isPreparing} onPress={() => void choose('library')} />
            <VideoAction compact={compact && failed} icon="trash-can-outline" label={t('student.videoAttachmentV3Controls.copy005')} disabled={!editable || choosing || isPreparing} onPress={() => void remove()} />
          </>}
        </View> : null}
      </View>;
  return (
    <View style={{ backgroundColor: colors.surfaceCard, borderRadius: radius.card, paddingHorizontal: spacing.point14, paddingVertical: spacing.point11, gap: spacing.space2 }}>
      {playable ? <VideoPlayback allowGalleryExport key={record.createdAt} inline badge={badge} localUri={localUri} attachmentId={playbackId} onClose={() => undefined} /> : null}
      {statusRow}
      {errorMessage ? <Text style={{ ...font.body(fontMetrics.size11, 'medium'), color: colors.danger }}>{errorMessage}</Text> : null}
      {recovery}
      {trim}
      {overlay.isFallback ? fallbackNode : null}
    </View>
  );
}


function VideoAction({ icon, label, onPress, disabled, compact = false }: {
  compact?: boolean;
  context?: StudentContext;
  icon: ComponentProps<typeof MaterialCommunityIcons>['name']; label: string; onPress: () => void; disabled: boolean;
}) {
  const colors = useColors();
  const color = `${colors.gold500}${disabled ? '4D' : 'B8'}`;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.point7, flexShrink: 0,
      borderRadius: radius.control, paddingHorizontal: compact ? spacing.sm : spacing.md, paddingVertical: spacing.sm, minHeight: spacing.minimumHitTarget, minWidth: spacing.minimumHitTarget,
      borderWidth: spacing.point1, borderColor: `${colors.gold500}${disabled ? '1F' : '3D'}`, opacity: pressed ? 0.6 : 1 })}>
    <MaterialCommunityIcons name={icon} size={spacing.space5} color={color} />
    {!compact ? <Text numberOfLines={1} style={{ color, flexShrink: 0, ...font.body(fontMetrics.size15, 'semibold') }}>{label}</Text> : null}
  </Pressable>;
}
