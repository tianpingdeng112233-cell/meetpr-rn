import { useStudentFeedback } from '@/navigation/student-feedback';
import { studentAction, operationId, studentScope, type StudentContext } from '@/analytics/student-action';
import { preloadDeliveryFps, TrimMetrics } from './telemetry';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { CameraView, Camera, type CameraType } from 'expo-camera';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useBadgeCapture } from '@/features/video-player/BadgeCaptureHost';
import { VideoBadgeCard } from '@/features/video-player/VideoBadgeCard';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { videoBadgeLayout } from '@/features/video-player/video-badge-layout';
import { GallerySaveCancelled, galleryPermission, saveRecordingVideo, saveReplayVideo } from './gallery-save';
import { useEffect, useId, useRef, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { AppState, Linking, StatusBar, StyleSheet, Text, ToastAndroid, useWindowDimensions, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import Video from 'react-native-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton, IconButton, font, radius, spacing, useColors } from '@/design';
import { BrandSwitch } from '@/design/BrandSwitch';
import { useTheme } from '@/design/theme';
import { useEditorSpeed } from '../vbt/useEditorSpeed';
import type { SpeedSet, Measurement } from '../vbt/storage';
import { TrimPlayButton, TrimSurface } from './TrimPlayButton';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { t } from '@/i18n';
import { deleteLocalVideo, localVideoSize } from './native';
import { VIDEO_MAX_DURATION_SECONDS } from './model';
import { TrimTimeline } from './TrimTimeline';
import { useTrimSource, warnTrimPreparation } from './useTrimSource';
import { videoTranscodes } from './recording-gallery';
import { trimVideo } from './trim-native';
const SAVE_TO_PHOTOS_KEY = 'training.video.saveToPhotos.v1';
const TRIM_HINT_DISMISSED_KEY = 'training.video.trimHintDismissed.v1';
const clockText = (seconds: number) =>
  `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
type CameraRecorderProps = {
  speedSet?: SpeedSet;
  context?: StudentContext;
  onConfirm?: (uri: string) => void;
  onProcessingError?:()=>void;
  badge?: VideoBadgeInfo | null;
  getBadge?: () => VideoBadgeInfo | null | undefined;
  onLibrary?: () => void;
  onClose: (albumLinked?: boolean) => void;
  onUse?: (uri: string, photoSave: Promise<boolean>, speed?: Measurement) => void;
  onSavedToAlbum?: (videoUri: string) => Promise<boolean>;
  maxDurationSeconds?: number;
};

export function CameraRecorder({
  speedSet, badge, getBadge, onLibrary, context, onConfirm, onProcessingError,
  onClose,
  onUse, onSavedToAlbum,
  maxDurationSeconds = VIDEO_MAX_DURATION_SECONDS,
}: CameraRecorderProps) {
  const feedback = useStudentFeedback();
  const colors = useColors();
  const capture = useBadgeCapture();
  const window = useWindowDimensions();
  const [bounds, setBounds] = useState<{ width: number; height: number } | null>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const frame = bounds ?? window;
  const width = aspect ? Math.min(frame.width, frame.height * aspect) : frame.width;
  const height = aspect ? width / aspect : frame.height;
  const geometry = videoBadgeLayout(width, height, 'export');
  const previewBadge = getBadge ? getBadge() : badge;
  const { scheme } = useTheme();
  const [dragging, setDragging] = useState(false);
  const camera = useRef<CameraView>(null);
  const [captureSession] = useState(()=>({owner:studentScope(),context:{...context,operation_id:operationId()},opened:Date.now()}));
  const cameraReadyAt = useRef(0);
  const [trimMetrics,setTrimMetrics]=useState(()=>new TrimMetrics('camera',context));
  useEffect(()=>{
    if (captureSession.owner) studentAction('camera',{...captureSession.context,stage:'open'},captureSession.owner);
  },[captureSession]);
  const [permission, setPermission] = useState<
    'loading' | 'granted' | 'denied'
  >('loading');
  useEffect(()=>{
    if (permission==='denied') studentAction('camera',{...captureSession.context,stage:'permission'},captureSession.owner);
  },[permission,captureSession]);
  const [facing, setFacing] = useState<CameraType>('back');
  const [canFlip, setCanFlip] = useState(true);
  const switchingFrom = useRef<CameraType | null>(null);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [review, setReview] = useState<string | null>(null);
  useEffect(() => {
    if (review && !onSavedToAlbum) void preloadDeliveryFps(review);
  }, [review, onSavedToAlbum]);
  const [trimHintVisible, setTrimHintVisible] = useState(false);
  const [hintClosed, setHintClosed] = useState(false);
  const [saveToPhotos, setSaveToPhotos] = useState(true);
  const [preferenceLoaded, setPreferenceLoaded] = useState(false);
  const [using, setUsing] = useState(false);
  const usingRef = useRef(false);
  const trimTouched = useRef(false);
  const [error, setError] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const backgrounded = useRef(!foreground);
  const keepAwake = foreground && permission !== 'denied' && !review && !error && !dismissed;
  const keepAwakeId = useId();
  const keepAwakeSequence = useRef(0);
  const releaseKeepAwake = useRef(() => {});
  useEffect(() => {
    if (!keepAwake) return;
    const tag = `training-camera:${keepAwakeId}:${++keepAwakeSequence.current}`;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      void deactivateKeepAwake(tag).catch(() => {});
    };
    releaseKeepAwake.current = release;
    void activateKeepAwakeAsync(tag).then(() => {
      // A late native activation must not outlive this capture session.
      if (released) void deactivateKeepAwake(tag).catch(() => {});
    }).catch(release);
    return release;
  }, [keepAwakeId, keepAwake]);
  const { session, workingUri, thumbnails, status, playback } = useTrimSource(onSavedToAlbum ? null : review, (outcome,current) => { if (outcome.type === 'failed') trimMetrics.report('failed', current); }, 'review');
  const { player, selection, ready: trimReady, playing, setPlaying, move, toggle, onLoad, onSeek, onProgress, onEnd } = playback;
  const speed = useEditorSpeed(speedSet, previewBadge, review, selection, () => setPlaying(false), using || !trimReady);
  const generation = useRef(0);
  const ownedUri = useRef<string | null>(null);
  const startedAt = useRef(0);
  const photosPermission = useRef<Promise<boolean> | null>(null);
  const closed = useRef(false);
  const recordingActive = useRef(false);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  const requestPhotos = () => {
    photosPermission.current ??= galleryPermission().catch(error => {
      if (error instanceof GallerySaveCancelled && !closed.current) {
        setSaveToPhotos(false);
        photosPermission.current = null;
      }
      return false;
    });
    return photosPermission.current;
  };
  useEffect(() => {
    let live = true;
    closed.current = false;
    void (async () => {
      const camera = await Camera.getCameraPermissionsAsync();
      const microphone = await Camera.getMicrophonePermissionsAsync();
      if (live)
        setPermission(
          camera.granted && microphone.granted ? 'granted' : 'denied',
        );
    })().catch(() => {
      if (live) setPermission('denied');
    });
    void AsyncStorage.getItem(SAVE_TO_PHOTOS_KEY)
      .then((value) => {
        if (live) {
          setSaveToPhotos(value !== 'false');
          setPreferenceLoaded(true);
        }
      })
      .catch(() => {
        if (live) setPreferenceLoaded(true);
      });
    void AsyncStorage.getItem(TRIM_HINT_DISMISSED_KEY)
      .then(value => { if (live) setTrimHintVisible(value !== 'true'); })
      .catch(() => { if (live) setTrimHintVisible(true); });
    const subscription = AppState.addEventListener('change', (state) => {
      backgrounded.current = state === 'background';
      setForeground(!backgrounded.current);
      // Only interrupt an in-flight recording; completed reviews still own their local video.
      // Android also reports a transient 'background' while the camera / permission activity attaches,
      // so closing the recorder here would dismiss it before the user ever sees it.
      if (backgrounded.current && recordingActive.current) {
        studentAction('camera',{...captureSession.context,stage:'interrupted'},captureSession.owner);
        cameraRefStop();
      }
      if (state === 'active' && ownedUri.current && !closed.current) setReview(ownedUri.current);
    });
    const cameraRefStop = () => cameraRef.current?.stopRecording();
    const cameraRef = camera;
    return () => {
      live = false;
      closed.current = true;
      // Invalidate any recordAsync promise still settling after unmount.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++;
      cameraRefStop();
      deleteLocalVideo(ownedUri.current);
      subscription.remove();
    };
  }, [captureSession]);
  useEffect(() => {
    if (!onSavedToAlbum && review && preferenceLoaded && saveToPhotos) void requestPhotos();
  }, [review, preferenceLoaded, saveToPhotos, onSavedToAlbum]);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      const seconds = Math.min(
        maxDurationSeconds,
        Math.floor((Date.now() - startedAt.current) / 1000),
      );
      setElapsed(seconds);
      if (seconds >= maxDurationSeconds) {
        releaseKeepAwake.current();
        camera.current?.stopRecording();
      }
    }, 200);
    return () => clearInterval(timer);
  }, [recording, maxDurationSeconds]);
  const flipCamera = () => {
    if (!ready || switchingFrom.current || recordingActive.current || closed.current) return;
    switchingFrom.current = facing;
    setReady(false);
    setFacing(facing === 'back' ? 'front' : 'back');
  };
  const record = async () => {
    if (recordingActive.current) {
      releaseKeepAwake.current();
      camera.current?.stopRecording();
      return;
    }
    if (!ready || switchingFrom.current || closed.current) return;
    recordingActive.current = true;
    const current = ++generation.current;
    setError(false);
    setRecording(true);
    setElapsed(0);
    const started = Date.now();
    startedAt.current = started;
    const readyAt = cameraReadyAt.current;
    const offset = -new Date(started).getTimezoneOffset();
    try {
      const video = await camera.current?.recordAsync({
        maxDuration: maxDurationSeconds,
      });
      if (current !== generation.current || closed.current) {
        deleteLocalVideo(video?.uri ?? null);
        return;
      }
      if (!video?.uri || localVideoSize(video.uri) <= 0) throw new Error('Recording incomplete');
      // Expo resolves recordAsync on completion and exposes no recording-start callback.
      // Use a nonempty native recording as evidence, retaining the original attempt time.
      if (captureSession.owner) studentAction('camera',{
        ...captureSession.context,stage:'start',lens:facing,offset_min:offset,
        duration_ms:readyAt?Math.max(0,started-readyAt):undefined,
      },captureSession.owner,started);
      ownedUri.current = video.uri;
      setHintClosed(false);
      trimTouched.current = false;
      if (!backgrounded.current) setReview(video.uri);
    } catch {
      if (current === generation.current && !closed.current) {
        if (!backgrounded.current) studentAction('camera',{...captureSession.context,stage:'failed',lens:facing},captureSession.owner);
        setError(true);
      }
    } finally {
      recordingActive.current = false;
      if (current === generation.current && !closed.current)
        setRecording(false);
    }
  };
  const use = async () => {
    if (!review || usingRef.current || closed.current) return;
    const badgeAtUse = getBadge ? getBadge() : badge;
    if (onSavedToAlbum) {
      if (!badgeAtUse) return;
      usingRef.current = true;
      setUsing(true);
      try {
        if (!(await galleryPermission(true))) {
          if (closed.current) return;
          feedback.alert(t('compliance.gallery.title'), t('compliance.gallery.body'), [
            { text: t('self.workout.cancel'), style: 'cancel' },
            { text: t('student.cameraRecorderView.copy004'), onPress: () => void Linking.openSettings() },
          ]);
          return;
        }
        // The replay exporter only publishes a successfully badged file. Never hand off to uploads.
        const videoUri = await saveReplayVideo(review, badgeAtUse, capture, async () => true);
        if (!videoUri?.startsWith('content://')) throw new Error('Missing gallery video URI');
        const linked = await onSavedToAlbum(videoUri);
        if (!closed.current) onClose(linked);
      } catch (error) {
        if (!closed.current && !(error instanceof GallerySaveCancelled)) feedback.android(t('self.record.error'), ToastAndroid.LONG);
      } finally {
        usingRef.current = false;
        if (!closed.current) setUsing(false);
      }
      return;
    }
    if (!onUse) return;
    trimMetrics.report('confirm',selection); onConfirm?.(review);
    usingRef.current = true;
    setUsing(true);
    const current = session.current;
    const changed = trimTouched.current && status === 'ready' &&
      (selection.startSeconds > 0 || selection.endSeconds < selection.sourceDurationSeconds);
    let result: { uri: string; durationMs: number } | null = null;
    if (changed && workingUri && current?.active) {
      setPlaying(false);
      try {
        // The user is waiting on this trim: it never queues behind another video's background work.
        result = await videoTranscodes.runUserTask(async () => {
          if (!current.active) throw new Error('Trim cancelled');
          return trimVideo(workingUri, Math.round(selection.startSeconds * 1000), Math.round(selection.endSeconds * 1000));
        });
        // The trim session owns a late result until handoff.
        current.own(result.uri);
        if (!current.active || closed.current) return;
      } catch (error) {
        if (!closed.current && current.active) {
          trimMetrics.report('failed',selection); onProcessingError?.();
          warnTrimPreparation('export', error);
          feedback.android(t('student.cameraRecorderView.copy011'), ToastAndroid.LONG);
          usingRef.current = false;
          setUsing(false);
        }
        return;
      }
    }
    const output = result?.uri ?? review;
    const handoff = speed.measurement;
    const photoPermission = saveToPhotos ? requestPhotos() : undefined;
    const photoSave = photoPermission
      ? saveRecordingVideo(output, badgeAtUse, capture, photoPermission, result?.durationMs ?? (selection.sourceDurationSeconds || elapsed) * 1000).then(() => {
        studentAction('album',{stage:'saved'},captureSession.owner); return true;
      }, () => {
        void photoPermission.then(allowed=>studentAction('album',{stage:allowed?'failed':'denied'},captureSession.owner));
        feedback.android(t('student.cameraRecorderView.copy013'), ToastAndroid.LONG);
        return false;
      })
      : Promise.resolve(false);
    if (result) {
      current?.saved(result);
      deleteLocalVideo(ownedUri.current);
      dismissTrimHint();
    } else {
      current?.dispose();
    }
    ownedUri.current = null;
    if (handoff) onUse(output, photoSave, handoff);
    else onUse(output, photoSave);
  };
  const close = () => {
    if (usingRef.current) return;
    if (review) trimMetrics.report('exit',selection);
    else studentAction('camera',{...captureSession.context,stage:'exit'},captureSession.owner);
    releaseKeepAwake.current();
    setDismissed(true);
    closed.current = true;
    generation.current++;
    camera.current?.stopRecording();
    session.current?.dispose();
    deleteLocalVideo(ownedUri.current);
    ownedUri.current = null;
    onClose();
  };
  const dismissTrimHint = () => {
    setTrimHintVisible(false);
    void AsyncStorage.setItem(TRIM_HINT_DISMISSED_KEY, 'true').catch(() => undefined);
  };
  const retake = () => {
    if (usingRef.current) return;
    session.current?.dispose();
    setTrimMetrics(new TrimMetrics('camera',context));
    deleteLocalVideo(review);
    ownedUri.current = null;
    setReview(null);
    setAspect(null);
    setReady(false);
    setError(false);
  };
  const toolbar = (
          <View testID="trim-header" pointerEvents="box-none" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', padding: spacing.base, backgroundColor: review ? colors.bgBase : undefined }}>
            <IconButton
              haptic="none"
              accessibilityLabel={t('student.cameraRecorderComponents.copy011')}
              disabled={using}
              onPress={close}
              style={{ backgroundColor: review ? colors.surfaceRaised : colors.numberPadScrim }}
              icon={({ size }) => <MaterialCommunityIcons name="close" size={size} color={review ? colors.textPrimary : colors.inkOnCTAFill} />}
            />
            {review && !onSavedToAlbum ? <AppButton variant="link" disabled={using} label={t('student.cameraRecorderView.copy009')} onPress={retake} /> : null}
            {permission === 'granted' && !review ? (
              <View style={{ alignItems: 'flex-end', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.control, backgroundColor: colors.numberPadScrim }}>
                <Text style={{ color: colors.inkOnCTAFill, ...font.mono(18) }}>{clockText(elapsed)}</Text>
                <Text style={{ color: colors.inkOnCTAFill, ...font.body(12) }}>
                  {t('student.cameraRecorderComponents.copy002', [maxDurationSeconds - elapsed])}
                </Text>
              </View>
            ) : null}
          </View>
  );
  return (
    <Modal visible presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <StatusBar barStyle={review && scheme === 'light' ? 'dark-content' : 'light-content'} />
      <SafeAreaView testID="trim-page" style={{ flex: 1, backgroundColor: review ? colors.bgBase : colors.chatImageBackground }}>
        {review ? toolbar : null}
        <View testID="trim-video" onLayout={({ nativeEvent: { layout } }) => setBounds(layout)} style={{ flex: 1, minHeight: review ? 180 : undefined, marginHorizontal: review ? spacing.base : 0, backgroundColor: colors.chatImageBackground }}>
          {permission === 'granted' ? review ? (
            <Video
              disableFocus
              source={{ uri: review }}
              ref={player}
              repeat={!trimReady}
              paused={!playing || using}
              resizeMode="contain"
              style={StyleSheet.absoluteFill}
              onLoad={event => {
                if (event.naturalSize?.width > 0 && event.naturalSize.height > 0) {
                  setAspect(event.naturalSize.width / event.naturalSize.height);
                }
                onLoad();
              }}
              progressUpdateInterval={50}
              onSeek={onSeek}
              onProgress={onProgress}
              onEnd={onEnd}
              onError={() => setError(true)}
            />

          ) : (
            <CameraView
              ref={camera}
              style={StyleSheet.absoluteFill}
              facing={facing}
              mode="video"
              videoQuality="720p"
              videoBitrate={2_750_000}
              onCameraReady={() => {
                if (switchingFrom.current) studentAction('camera',{...captureSession.context,stage:'flip',lens:facing},captureSession.owner);
                if (!cameraReadyAt.current) {
                  cameraReadyAt.current=Date.now();
                  studentAction('camera',{...captureSession.context,stage:'ready',lens:facing,duration_ms:Math.max(0,cameraReadyAt.current-captureSession.opened)},captureSession.owner);
                }
                switchingFrom.current = null;
                setReady(true);
              }}
              onMountError={() => {
                const previous = switchingFrom.current;
                studentAction('camera',{...captureSession.context,stage:previous?'flip_failed':'failed',lens:facing},captureSession.owner);
                if (previous) {
                  switchingFrom.current = null;
                  feedback.android(t('student.camera.switchFailed'), ToastAndroid.SHORT);
                  setCanFlip(false);
                  setReady(false);
                  setFacing(previous);
                  return;
                }
                releaseKeepAwake.current();
                setDismissed(true);
                camera.current?.stopRecording();
                closeRef.current();
              }}
            />
          ) : null}
          {review && aspect && bounds && previewBadge ? <View pointerEvents="none" style={{ position: 'absolute',
            left: (frame.width - width) / 2 + geometry.left, bottom: (frame.height - height) / 2 + geometry.bottom }}>
            <VideoBadgeCard info={previewBadge} form="export" scale={geometry.scale} />
          </View> : null}
          {!review ? toolbar : null}
          {!review && permission !== 'granted' && onLibrary ? <Pressable accessibilityRole="button" accessibilityLabel={t('student.videoAttachmentV3Controls.copy002')} onPress={onLibrary} style={{ position: 'absolute', left: 20, bottom: 40, zIndex: 2, padding: 12 }}><MaterialCommunityIcons name="image-outline" size={26} color={colors.inkOnCTAFill} /><Text style={{ color: colors.inkOnCTAFill }}>{t('student.videoAttachmentV3Controls.copy002')}</Text></Pressable> : null}
          {review && !onSavedToAlbum && <TrimSurface playing={playing} disabled={using} onPress={() => { if (!usingRef.current) toggle(); }} />}
          {review ? <View pointerEvents="box-none" style={{ position: 'absolute', bottom: spacing.base, left: spacing.base, right: spacing.base, alignItems: 'center', gap: spacing.space2 }}>
            {onSavedToAlbum && <TrimPlayButton playing={playing} disabled={using} onPress={() => { if (!usingRef.current) toggle(); }} />}
            {speed.action && <View style={{ alignSelf: 'flex-end', maxWidth: '54%' }}>{speed.action}</View>}
            {!onSavedToAlbum && trimHintVisible && !hintClosed && !dragging && status === 'ready' ? <View style={{ alignSelf: 'stretch', borderRadius: radius.sm, backgroundColor: colors.surfaceRaised, padding: spacing.space2 }}>
              <IconButton accessibilityLabel={t('student.cameraRecorderView.copy005')} onPress={() => setHintClosed(true)}
                style={{ position: 'absolute', top: 0, right: 0, backgroundColor: 'transparent', zIndex: 1 }}
                icon={({ size }) => <MaterialCommunityIcons name="close" size={size} color={colors.textSecondary} />} />
              <Text numberOfLines={3} adjustsFontSizeToFit ellipsizeMode="clip" style={{ paddingRight: spacing.minimumHitTarget, color: colors.textSecondary, ...font.body(12) }}>{t('student.cameraRecorderComponents.copy007')}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('student.cameraRecorderComponents.copy008')} onPress={dismissTrimHint}
                style={{ alignSelf: 'flex-end', minHeight: spacing.minimumHitTarget, justifyContent: 'center' }}>
                <Text style={{ color: colors.textSecondary, ...font.body(11, 'semibold') }}>{t('student.cameraRecorderComponents.copy008')}</Text>
              </Pressable>
              <View pointerEvents="none" style={{ position: 'absolute', bottom: -8, alignSelf: 'center', borderLeftWidth: 8, borderRightWidth: 8, borderTopWidth: 8, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: colors.surfaceRaised }} />
            </View> : null}
          </View> : null}
          {permission === 'denied' ? (
            <View style={{ padding: spacing.xl, gap: spacing.base }}>
              <Text style={{ color: colors.inkOnCTAFill }}>{t('student.cameraRecorderView.copy002')}</Text>
              <Text style={{ color: colors.inkOnCTAFill }}>{t('student.cameraRecorderView.copy003')}</Text>
              <AppButton haptic="none" label={t('student.cameraRecorderView.copy004')} onPress={() => void Linking.openSettings()} />
            </View>
          ) : permission === 'loading' ? (
            <Text style={{ color: colors.inkOnCTAFill }}>{t('student.cameraRecorderView.copy001')}</Text>
          ) : !review ? (
            <View pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingBottom: spacing.xxl, gap: spacing.md }}>
              {error ? <Text style={{ color: colors.danger }}>{t('student.cameraRecorderView.copy008')}</Text> : null}
              <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.base }}>
                <View style={captureStyles.side}>
                  {!recording && onLibrary ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('student.videoAttachmentV3Controls.copy002')} onPress={onLibrary} style={captureStyles.sideButton}>
                      <MaterialCommunityIcons name="image-outline" size={26} color={colors.inkOnCTAFill} />
                      <Text style={{ color: colors.inkOnCTAFill }}>{t('student.videoAttachmentV3Controls.copy002')}</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(recording ? 'student.cameraRecorderComponents.copy003' : 'student.cameraRecorderComponents.copy004')}
                  disabled={!ready}
                  onPress={() => void record()}
                  style={{ width: 82, height: 82, borderRadius: radius.pill, borderWidth: spacing.xs, borderColor: colors.gold500, alignItems: 'center', justifyContent: 'center' }}
                >
                  <View style={{ width: recording ? 32 : 66, height: recording ? 32 : 66, borderRadius: recording ? spacing.point6 : radius.pill, backgroundColor: colors.gold500 }} />
                </Pressable>
                <View style={captureStyles.side}>
                  {!recording && canFlip ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t(facing === 'back' ? 'student.camera.switchToFront' : 'student.camera.switchToBack')}
                      disabled={!ready} onPress={flipCamera} style={captureStyles.sideButton}>
                      <MaterialCommunityIcons name="camera-flip-outline" size={26} color={colors.inkOnCTAFill} />
                      <Text style={{ color: colors.inkOnCTAFill }}>{t('student.camera.flip')}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>
          ) : null}
        </View>
        {review && onSavedToAlbum ? (
          <View style={{ flexDirection: 'row', gap: 12, padding: 18, backgroundColor: colors.chatImageBackground }}>
            {(['self.workout.retake', 'self.workout.saveVideo'] as const).map(key =>
              <Pressable key={key} testID={key} accessibilityLabel={t(key)} accessibilityRole="button" disabled={using || error && key === 'self.workout.saveVideo'} onPress={key === 'self.workout.retake' ? retake : () => void use()}
                style={{ flex: 1, borderRadius: 28, minHeight: 54, padding: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.selfAction, opacity: using ? 0.5 : 1 }}>
                <Text style={{ ...font.body(16, 'bold'), color: colors.finishInk }}>{t(key)}</Text>
              </Pressable>)}
          </View>
        ) : permission === 'granted' && review ? (
          <View style={{ padding: spacing.base, gap: spacing.md }}>
            {status !== 'failed' ? <TrimTimeline metrics={trimMetrics} selection={selection} thumbnails={thumbnails} enabled={status === 'ready' && trimReady && !using} position={playback.position} onDraggingChange={setDragging}
              onScrub={(seconds, exact) => { if (status === 'ready' && trimReady && !usingRef.current) playback.scrub(seconds, exact); }}
              onMove={(edge, seconds) => {
              if (status === 'ready' && trimReady && !usingRef.current) { trimTouched.current = true; move(edge, seconds); }
            }} /> : null}
            {error ? <Text style={{ color: colors.danger }}>{t('student.cameraRecorderView.copy008')}</Text> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md }}>
              <Text style={{ color: colors.textPrimary, ...font.body(16), flexShrink: 1 }}>{t('student.cameraRecorderComponents.copy006')}</Text>
              <BrandSwitch
                accessibilityLabel={t('student.cameraRecorderComponents.copy006')}
                disabled={!preferenceLoaded || using}
                value={saveToPhotos}
                onValueChange={value => {
                  if (usingRef.current) return;
                  setSaveToPhotos(value);
                  void AsyncStorage.setItem(SAVE_TO_PHOTOS_KEY, String(value)).catch(() => undefined);
                }}
              />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.base }}>
              <AppButton
                style={{ flex: 1 }}
                loading={using}
                disabled={using || !preferenceLoaded || error}
                label={t('student.allDay.upload')}
                onPress={() => void use()}
              />
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const captureStyles = StyleSheet.create({
  side: { flex: 1, alignItems: 'center' },
  sideButton: { alignItems: 'center', justifyContent: 'center', minHeight: 48, minWidth: 48, padding: spacing.sm },
});
