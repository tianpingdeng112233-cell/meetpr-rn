import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Video, { type VideoRef } from 'react-native-video';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { font, fontMetrics, radius, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { BadgeCaptureHost } from '@/features/video-player/BadgeCaptureHost';
import { presentBadge } from '@/features/video-player/badge-presentation';
import { VideoBadgeOverlay } from '@/features/video-player/VideoBadgeOverlay';
import { playbackCueLayout, videoBadgeLayout } from '@/features/video-player/video-badge-layout';
import { GalleryExportButton } from '@/features/video-player/GalleryExportButton';
import { timeText } from '@/features/video-player/time';
import { useSetVideoPlayerHost } from './SetVideoPlayerHost';
import { initialSetPlayback, setPlaybackRates, setPlaybackReducer } from './set-playback';

/** barTouches counts touches on the bar outside the player, which close the speed menu. */
export type TrainingReplayControl = { suspended: boolean; barTouches?: number };

/** The host keeps the native surface mounted across inline/full-screen layout changes. */
export function SetVideoPlayer({ uri, videoId, refreshURL, badge, allowGalleryExport = false, readOnly = false, trainingReplay, onClose, onReviewShown, onReview }: { uri: string; videoId?: string; refreshURL: () => Promise<string>; badge?: VideoBadgeInfo | null; allowGalleryExport?: boolean; readOnly?: boolean; trainingReplay?: TrainingReplayControl; onClose?: () => void; onReviewShown?: () => void; onReview?: () => void }) {
  const availableHost = useSetVideoPlayerHost();
  const replay = Boolean(trainingReplay);
  const host = readOnly || replay ? null : availableHost;
  const anchor = useRef<View>(null);
  const [inlineWidth, setInlineWidth] = useState(0);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [state, dispatch] = useReducer(setPlaybackReducer, { ...initialSetPlayback, expanded: readOnly || replay, paused: !readOnly });
  const player = useRef<VideoRef>(null);
  const [loaded, setLoaded] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const dragging = useRef(false);
  const trackWidth = useRef(0);
  const [controlsHeight, setControlsHeight] = useState(spacing.minimumHitTarget as number);
  const [inlineControlsHeight, setInlineControlsHeight] = useState(spacing.minimumHitTarget as number);
  const [ratesVisible, setRatesVisible] = useState(false);
  const [barTouches, setBarTouches] = useState(trainingReplay?.barTouches);
  if (barTouches !== trainingReplay?.barTouches) {
    setBarTouches(trainingReplay?.barTouches);
    setRatesVisible(false);
  }
  const [renewedSource, setRenewedSource] = useState<{ forURI: string; url: string } | null>(null);
  const source = renewedSource?.forURI === uri ? renewedSource.url : uri;
  const videoSource = useMemo(() => ({ uri: source }), [source]);
  if (trainingReplay?.suspended) {
    if (!state.paused) dispatch({ type: 'pause' });
    if (ratesVisible) setRatesVisible(false);
  }
  const [failed, setFailed] = useState(false);
  const renewed = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const subscription = AppState.addEventListener('change', value => { if (value !== 'active') dispatch({ type: 'pause' }); });
    return () => { alive.current = false; subscription.remove(); };
  }, []);
  async function retry() {
    dispatch({ type: 'reload' }); setFailed(false); setLoaded(false);
    try { const next = await refreshURL(); if (alive.current) { setRenewedSource({ forURI: uri, url: next }); setAttempt(value => value + 1); } }
    catch { if (alive.current) setFailed(true); }
  }
  const [attempt, setAttempt] = useState(0);
  function resize() {
    setRatesVisible(false);
    dispatch({ type: state.expanded ? 'back' : 'expand' });
  }
  function seek(position: number) {
    const next = Math.max(0, Math.min(state.duration, position));
    player.current?.seek(next);
    dispatch({ type: 'seek', position: next });
  }
  function scrub(x: number) {
    if (trackWidth.current > 0) seek(x / trackWidth.current * state.duration);
  }
  function togglePlayback() {
    if (state.position >= state.duration) seek(0);
    dispatch({ type: 'toggle' });
  }
  const track = <View accessible={replay || undefined} accessibilityRole="adjustable" accessibilityLabel={t('training.previewProgress')} accessibilityValue={{ min: 0, max: state.duration, now: state.position }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={event => seek(state.position + (event.nativeEvent.actionName === 'increment' ? 5 : -5))}
        onLayout={event => { trackWidth.current = event.nativeEvent.layout.width; }}
        onStartShouldSetResponder={() => loaded && !failed} onMoveShouldSetResponder={() => loaded && !failed}
        onResponderGrant={event => { dragging.current = true; setScrubbing(true); scrub(event.nativeEvent.locationX); }}
        onResponderMove={event => scrub(event.nativeEvent.locationX)}
        onResponderRelease={event => { scrub(event.nativeEvent.locationX); dragging.current = false; setScrubbing(false); }}
        onResponderTerminate={() => { dragging.current = false; setScrubbing(false); }}
        onResponderTerminationRequest={() => false}
        style={{ height: spacing.minimumHitTarget, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ height: spacing.xs, borderRadius: radius.pill, backgroundColor: replay ? 'rgba(255,255,255,.32)' : colors.videoStageBorder }}>
          <View style={{ width: `${state.duration ? state.position / state.duration * 100 : 0}%`, height: spacing.xs, borderRadius: radius.pill, backgroundColor: colors.gold500 }} />
          {replay && <View style={{ position: 'absolute', top: -5, marginLeft: -7, left: `${state.duration ? state.position / state.duration * 100 : 0}%`,
            width: 14, height: 14, borderRadius: 7, backgroundColor: 'white' }} />}
        </View>
      </View>;
  const speed = <View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('training.previewSpeed')} accessibilityState={{ expanded: ratesVisible }} onPress={() => setRatesVisible(value => !value)}
        style={replay ? replayCircle : { minWidth: spacing.minimumHitTarget, minHeight: spacing.minimumHitTarget, justifyContent: 'center', alignItems: 'center' }}>
        <Text style={{ ...font.body(replay ? 15 : fontMetrics.size13, 'semibold'), color: colors.inkOnCTAFill }}>{state.rate}{replay ? 'x' : '×'}</Text>
      </Pressable>
    </View>;
  const clockStyle = { ...font.mono(13, 'semibold'), color: 'white' };
  const controls = replay ? <View onLayout={event => setControlsHeight(event.nativeEvent.layout.height)}
    style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 }}>
    <Text style={clockStyle}>{timeText(state.position)}</Text>
    <View style={{ flex: 1 }}>{track}</View>
    <Text style={clockStyle}>{timeText(state.duration)}</Text>
  </View> : <View onLayout={event => {
    setControlsHeight(event.nativeEvent.layout.height);
    if (!state.expanded) setInlineControlsHeight(event.nativeEvent.layout.height);
  }} style={{ backgroundColor: colors.modalShadow, paddingHorizontal: spacing.xs, paddingBottom: state.expanded ? Math.max(insets.bottom, spacing.sm) : spacing.xs, flexDirection: 'row', alignItems: 'center' }}>
    <PlayerIconButton name={state.paused ? 'play' : 'pause'} label={t(state.paused ? 'chat.playVideo' : 'training.previewPause')} onPress={togglePlayback} disabled={!loaded || failed} />
    <View style={{ flex: 1, minWidth: 0 }}>
      {track}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ ...font.mono(fontMetrics.size11), color: colors.inkOnCTAFill }}>{timeText(state.position)}</Text>
        <Text style={{ ...font.mono(fontMetrics.size11), color: colors.inkOnCTAFill }}>{timeText(state.duration)}</Text>
      </View>
    </View>
    {speed}
    {!readOnly ? <PlayerIconButton name={state.expanded ? 'fullscreen-exit' : 'fullscreen'} label={t(state.expanded ? 'training.previewCollapse' : 'training.previewExpand')} onPress={resize} /> : null}
  </View>;
  const inlineOverlay = Boolean(host) && !state.expanded;
  const centralPlayStyle = { width: spacing.point56, height: spacing.point56, borderRadius: radius.pill, backgroundColor: colors.modalShadow, alignItems: 'center', justifyContent: 'center' } as const;
  const centralPlayIcon = <MaterialCommunityIcons name="play" size={spacing.xl} color={colors.inkOnCTAFill} />;
  const surface = <View pointerEvents={inlineOverlay ? 'box-none' : 'auto'} style={state.expanded ? { flex: 1, backgroundColor: colors.chatImageBackground } : { backgroundColor: colors.videoWorkbenchFill, borderRadius: radius.card, overflow: 'hidden' }}>
    {/* RN Modal is a separate window. Its capture host survives inline/full-screen changes. */}
    <BadgeCaptureHost handoffOnDismiss>
    <View pointerEvents={inlineOverlay ? 'none' : 'auto'} style={state.expanded ? StyleSheet.absoluteFill : { width: '100%', aspectRatio: 16 / 9, minHeight: spacing.minimumHitTarget * setPlaybackRates.length + spacing.sm }}>
      {/* Keep the Android texture in the same view while its bounds/scroll transform change. */}
      <Video useTextureView key={attempt} ref={player} source={videoSource} resizeMode="contain" controls={false} paused={trainingReplay?.suspended || state.paused || !loaded || state.restoring || scrubbing || failed} rate={state.rate}
        playInBackground={false} playWhenInactive={false} style={StyleSheet.absoluteFill}
        onLoadStart={() => { dispatch({ type: 'reload' }); setLoaded(false); setFailed(false); }}
        onLoad={({ duration }) => { dispatch({ type: 'loaded', duration }); if (state.position > 0) player.current?.seek(Math.min(state.position, duration)); setLoaded(true); }}
        onSeek={({ seekTime }) => dispatch({ type: 'seeked', position: seekTime })}
        onProgress={({ currentTime }) => { if (!dragging.current) dispatch({ type: 'progress', position: currentTime }); }}
        onEnd={() => dispatch({ type: 'ended' })}
        onError={() => { if (!renewed.current) { renewed.current = true; void retry(); } else setFailed(true); }} />
      {!loaded && !failed ? <ActivityIndicator style={StyleSheet.absoluteFill} color={colors.inkOnCTAFill} /> : null}
    </View>
    {replay && <>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 140,
        experimental_backgroundImage: 'linear-gradient(to bottom, rgba(0,0,0,.58), transparent)' }} />
      <View pointerEvents="none" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 140,
        experimental_backgroundImage: 'linear-gradient(to top, rgba(0,0,0,.7), transparent)' }} />
      {!failed && loaded && <Pressable feedback="none" accessibilityRole="button"
        accessibilityLabel={t(state.paused ? 'chat.playVideo' : 'training.previewPause')} onPress={togglePlayback}
        style={StyleSheet.absoluteFill}>
        {state.paused && <View testID="set-video-central-play" style={{ ...centralPlayStyle, width: 68, height: 68,
          backgroundColor: 'rgba(12,15,22,.5)', position: 'absolute', top: '44%', alignSelf: 'center', marginTop: -34 }}>
          <MaterialCommunityIcons name="play" size={34} color="white" />
        </View>}
      </Pressable>}
    </>}
    {failed ? <View pointerEvents={inlineOverlay ? 'box-none' : 'auto'} style={[StyleSheet.absoluteFill, { top: replay ? insets.top + 64 : readOnly ? insets.top + spacing.minimumHitTarget + spacing.sm : 0, bottom: replay ? controlsHeight + 100 : readOnly ? controlsHeight + spacing.point56 : state.expanded ? 0 : inlineControlsHeight, alignItems: 'center', justifyContent: 'center', gap: spacing.sm }]}>
      <Text pointerEvents={inlineOverlay ? 'none' : 'auto'} style={{ ...font.body(fontMetrics.size13), color: colors.inkOnCTAFill }}>{t('student.videoAttachmentSection.copy004')}</Text>
      <PlayerIconButton name="refresh" label={t('student.videoAttachmentSection.copy002')} onPress={() => void retry()} />
    </View> : null}
    {state.expanded ? <>
      {ratesVisible && replay && <Pressable feedback="none" accessible={false} onPress={() => setRatesVisible(false)}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 58 }} />}
      {replay && <ReplayHeader onClose={onClose}>
        {allowGalleryExport && badge && <View onTouchStart={() => setRatesVisible(false)}>
          <GalleryExportButton replay uri={source} videoId={videoId} badge={badge} refreshURL={refreshURL} />
        </View>}
        {speed}
      </ReplayHeader>}
      {readOnly ? <>
        <View style={{ paddingTop: insets.top + spacing.sm, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <PlayerIconButton name="close" label={t('chat.closePlayback')} onPress={() => onClose?.()} />
          {allowGalleryExport && badge ? <GalleryExportButton uri={source} videoId={videoId} badge={badge} refreshURL={refreshURL} /> : null}
          {onReview ? <Pressable accessibilityRole="button" accessibilityLabel={t('training.coachReviewed')} onPress={onReview} onLayout={onReviewShown}
            style={{ minHeight: spacing.minimumHitTarget, justifyContent: 'center' }}>
            <View style={{ height: 30, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.videoReviewedFill, borderWidth: 1, borderColor: colors.videoReviewedBorder, flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Text style={{ ...font.body(12, 'semibold'), color: colors.videoReviewedText }}>{t('training.coachReviewed')}</Text>
              <MaterialCommunityIcons name="chevron-right" size={14} color={colors.videoReviewedText} />
            </View>
          </Pressable> : null}
        </View>
      </> : null}
      {!readOnly && !replay && allowGalleryExport && badge ? <View style={{ position: 'absolute', top: insets.top, right: spacing.sm, zIndex: 1 }}>
        <GalleryExportButton uri={source} videoId={videoId} badge={badge} refreshURL={refreshURL} />
      </View> : null}
      <View pointerEvents={replay ? 'none' : 'auto'} style={{ flex: 1 }} />
    </> : null}
    {controls}
    {state.expanded ? <StatusBar style="light" /> : null}
    {!replay && state.paused && loaded && !failed ? <View pointerEvents={inlineOverlay ? 'none' : 'box-none'} importantForAccessibility={inlineOverlay ? 'no-hide-descendants' : 'auto'} style={[StyleSheet.absoluteFill, { top: readOnly ? insets.top + spacing.minimumHitTarget + spacing.sm : 0, bottom: readOnly ? controlsHeight + spacing.point56 : state.expanded ? 0 : inlineControlsHeight, alignItems: 'center', justifyContent: 'center' }]}>
      {inlineOverlay ? <View testID="set-video-central-play" style={centralPlayStyle}>{centralPlayIcon}</View> : <Pressable testID="set-video-central-play" accessibilityRole="button" accessibilityLabel={t('chat.playVideo')} onPress={togglePlayback}
        style={centralPlayStyle}>
        {centralPlayIcon}
      </Pressable>}
    </View> : null}
    {state.expanded && badge && presentBadge(badge, 'playback') ? <SetPlaybackBadge replay={replay} key={replay ? 'training' : videoId ?? uri} info={badge} controlsHeight={controlsHeight} /> : null}
    {ratesVisible && replay && <Pressable feedback="none" accessible={false} onPress={() => setRatesVisible(false)} style={[StyleSheet.absoluteFill, { top: insets.top + 58 }]} />}
    {ratesVisible ? <View style={replay ? { position: 'absolute', right: 14, top: insets.top + 66, borderRadius: 14, padding: 6, backgroundColor: '#12151CF0' } : { position: 'absolute', bottom: controlsHeight, right: spacing.minimumHitTarget + spacing.xs, padding: spacing.xs, borderRadius: radius.control, backgroundColor: colors.videoWorkbenchFill }}>
        {setPlaybackRates.map(rate => <Pressable key={rate} accessibilityRole="button" accessibilityState={{ selected: state.rate === rate }} accessibilityLabel={`${rate}×`}
          onPress={() => { dispatch({ type: 'rate', rate }); setRatesVisible(false); }}
          style={{ minHeight: spacing.minimumHitTarget, minWidth: replay ? 72 : spacing.point56, paddingHorizontal: spacing.sm, justifyContent: 'center', alignItems: 'center', borderRadius: radius.micro, backgroundColor: replay ? (state.rate === rate ? '#FFFFFF14' : 'transparent') : state.rate === rate ? colors.videoStageBorder : colors.videoWorkbenchFill }}>
          <Text style={{ ...font.body(fontMetrics.size14, 'semibold'), color: state.rate === rate ? colors.gold500 : colors.inkOnCTAFill }}>{rate}×</Text>
        </Pressable>)}
      </View> : null}
    </BadgeCaptureHost>
  </View>;
  useLayoutEffect(() => {
    host?.update({ node: surface, anchor, expanded: state.expanded, togglePlayback, collapse: () => {
      setRatesVisible(false);
      dispatch({ type: 'back' });
    } });
  });
  useLayoutEffect(() => () => host?.clear(), [host]);
  if (!host) return surface;
  return <View ref={anchor} collapsable={false} onLayout={event => {
    setInlineWidth(event.nativeEvent.layout.width);
    host.measure();
  }} style={{ height: Math.max(inlineWidth * 9 / 16, spacing.minimumHitTarget * setPlaybackRates.length + spacing.sm) + inlineControlsHeight }}>
    <Pressable testID="set-video-inline-picture" feedback="none" accessibilityRole="button" accessibilityLabel={t(state.paused ? 'chat.playVideo' : 'training.previewPause')}
      disabled={state.expanded || !loaded || failed} onPress={host.togglePlayback}
      style={[StyleSheet.absoluteFill, { bottom: inlineControlsHeight }]} />
  </View>;
}

const replayCircle = { borderWidth: 1, borderColor: 'rgba(255,255,255,.18)', width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(12,15,22,.55)' } as const;

export function ReplayHeader({ onClose, children }: { onClose?: () => void; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View pointerEvents="box-none" style={{ paddingTop: insets.top + 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('chat.closePlayback')} onPress={onClose} style={replayCircle}>
      <MaterialCommunityIcons name="close" size={22} color="white" />
    </Pressable>
    {/* Android Text ignores pointerEvents, so its parent lets touches through to the menu backdrop. */}
    <View pointerEvents="none" style={{ flex: 1 }}>
      <Text style={{ ...font.body(16, 'semibold'), color: 'white' }}>{t('training.replay.title')}</Text>
    </View>
    {children}
  </View>;
}

function SetPlaybackBadge({ info, controlsHeight, replay }: { replay: boolean; info: VideoBadgeInfo; controlsHeight: number }) {
  const { fontScale } = useWindowDimensions();
  const [bounds, setBounds] = useState({ width: 0, height: 0 });
  const [expanded, setExpanded] = useState(true);
  const geometry = videoBadgeLayout(bounds.width, bounds.height, 'playback', fontScale);
  const { badgeBottom } = playbackCueLayout(geometry, 0, controlsHeight, fontScale);
  return <View testID="set-video-badge-layer" pointerEvents="box-none" style={StyleSheet.absoluteFill}
    onLayout={({ nativeEvent: { layout: { width, height } } }) => setBounds({ width, height })}>
    {geometry.scale > 0 ? <VideoBadgeOverlay info={info} expanded={expanded} onToggle={() => setExpanded(value => !value)}
      geometry={replay ? { ...geometry, left: 16, bottom: controlsHeight + 14 } : { ...geometry, bottom: badgeBottom }} /> : null}
  </View>;
}

function PlayerIconButton({ name, label, onPress, disabled = false }: { name: ComponentProps<typeof MaterialCommunityIcons>['name']; label: string; onPress: () => void; disabled?: boolean }) {
  const colors = useColors();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
    style={{ minWidth: spacing.minimumHitTarget, minHeight: spacing.minimumHitTarget, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}>
    <MaterialCommunityIcons name={name} size={spacing.lg} color={colors.inkOnCTAFill} />
  </Pressable>;
}
