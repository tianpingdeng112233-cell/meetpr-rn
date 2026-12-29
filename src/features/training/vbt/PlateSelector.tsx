import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import Video, { type VideoRef } from 'react-native-video';
import { SafeAreaView } from 'react-native-safe-area-context';
import { font } from '@/design';
import { useReducedMotion } from '@/design/useReducedMotion';
import type { VideoBadgeInfo } from '@/features/video-player/types';
import { t } from '@/i18n';
import { Pill, RoundButton, SpeedHeader } from './Controls';
import { analyse, type AnalysisState, type Clip, type PlateCircle, type SpeedEngine } from './engine';
import type { Measurement, SpeedSet } from './storage';

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

// The selection end is exclusive. Use the same step as keyboard frame changes.
const frameStep = 1 / 30;
const lastFrame = (start: number, end: number) => Math.max(start, end - frameStep);

export function PlateSelector({ engine, clip, target, badge, dismiss, measured }: {
  engine: SpeedEngine; clip: Clip; target: SpeedSet; badge: VideoBadgeInfo;
  dismiss: () => void; measured: (data: Measurement) => void;
}) {
  const [state, setState] = useState<AnalysisState>({ page: 'circle' });
  const [seed, setSeed] = useState<PlateCircle>();
  const [circle, setCircle] = useState<PlateCircle>();
  const [custom, setCustom] = useState(false);
  const [diameter, setDiameter] = useState(35);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [displayedTime, setDisplayedTime] = useState(0);
  // Android reports seek positions in milliseconds. A previous seek may finish during a drag.
  const frameReady = ready && !!circle && Math.abs(displayedTime - circle.time) < .001;
  const [failed, setFailed] = useState(false);
  const task = useRef<AbortController | null>(null);
  const running = state.page === 'analysing';
  const { uri, startSeconds, endSeconds } = clip;
  useEffect(() => {
    let live = true;
    void engine.suggest(uri).then(suggestion => {
      if (!live) return;
      const initial = { ...suggestion, time: clamp(suggestion.time, startSeconds, lastFrame(startSeconds, endSeconds)) };
      setSeed(initial);
      setCircle(initial);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; task.current?.abort(); };
  }, [engine, uri, startSeconds, endSeconds, attempt]);
  function start() {
    if (failed) {
      setFailed(false);
      setReady(false);
      setDisplayedTime(0);
      setSeed(undefined);
      setAttempt(value => value + 1);
      return;
    }
    if (!frameReady || !circle || running) return;
    const controller = new AbortController();
    task.current = controller;
    const diameterM = (custom ? diameter : 45) / 100;
    void analyse(engine, { ...clip, circle, diameterM, expectedReps: badge.reps ?? null, lift: target.lift },
      controller.signal, next => {
        if (next.page !== 'replay') return setState(next);
        measured({ result: next.result, circle, diameterM, startSeconds, endSeconds, measuredAt: Date.now(),
          exerciseId: target.exerciseId, lift: target.lift, ordinal: target.ordinal,
          weightKg: badge.weightKg ?? null, reps: next.result.reps.length });
      });
  }
  const cancel = () => task.current?.abort();
  return <SafeAreaView style={{ flex: 1, backgroundColor: '#0B0C0E' }}>
    <SpeedHeader title={t('vbt.circle')} onBack={running ? cancel : dismiss} />
    {seed && circle && !failed
      ? <Frame key={attempt} onSeeking={() => setDisplayedTime(-1)} clip={clip} seed={seed} circle={circle} update={setCircle}
          running={running} ready={ready} onSeek={setDisplayedTime} onReady={() => setReady(true)} onError={() => { cancel(); setFailed(true); }} />
      : <View style={styles.center}>{!failed && <ActivityIndicator color="#FFB800" />}</View>}
    {running ? <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: '#0B0C0E99', gap: 12 }]}>
      <Text style={{ ...font.mono(34, 'semibold'), color: 'white' }}>{Math.round(state.progress * 100)}%</Text>
      <Text style={styles.label}>{t('vbt.progress')}</Text>
      <Pill label={t('chat.cancel')} kind="outline" onPress={cancel} />
    </View> : <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <Pill small kind={custom ? 'outline' : 'gold'} label={t('vbt.standard')} onPress={() => setCustom(false)} />
        <Pill small kind={custom ? 'gold' : 'outline'} label={t('vbt.custom')} onPress={() => setCustom(true)} />
        {custom && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <RoundButton icon="minus" label={t('vbt.smaller')} disabled={diameter <= 15} onPress={() => setDiameter(n => Math.max(15, n - 1))} />
          <Text style={styles.label}>{diameter} cm</Text>
          <RoundButton icon="plus" label={t('vbt.larger')} disabled={diameter >= 50} onPress={() => setDiameter(n => Math.min(50, n + 1))} />
        </View>}
      </View>
      {(failed || (state.page === 'circle' && state.failed)) && <Text accessibilityRole="alert" style={styles.label}>{t('vbt.failure')}</Text>}
      <Pill label={t(failed ? 'student.videoAttachmentSection.copy002' : 'vbt.measure')} disabled={!frameReady && !failed} onPress={start} />
    </View>}
  </SafeAreaView>;
}

function Frame({ clip, seed, circle, update, running, ready, onSeeking, onSeek, onReady, onError }: {
  clip: Clip; seed: PlateCircle; circle: PlateCircle; update: (circle: PlateCircle) => void;
  running: boolean; ready: boolean; onSeeking: () => void; onSeek: (time: number) => void; onReady: () => void; onError: () => void;
}) {
  const player = useRef<VideoRef>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [aspect, setAspect] = useState(9 / 16);
  const [track, setTrack] = useState(0);
  const [zoom] = useState(() => new Animated.Value(0));
  // The zoomed viewport follows the circle after each drag, so any plate in the frame is reachable.
  const [center, setCenter] = useState({ x: seed.x, y: seed.y });
  const [pan] = useState(() => new Animated.ValueXY({ x: seed.x, y: seed.y }));
  const zoomed = useRef(false);
  const reduced = useReducedMotion();
  const source = useMemo(() => ({ uri: clip.uri }), [clip.uri]);
  const drag = useRef<{ x: number; y: number; circle: PlateCircle; resize: boolean } | null>(null);
  useEffect(() => {
    if (!ready) return;
    const animation = Animated.timing(zoom, {
      toValue: running ? 0 : 1, duration: reduced ? 0 : 320, delay: reduced || running ? 0 : 400, useNativeDriver: true,
    });
    zoomed.current = false;
    animation.start(({ finished }) => { zoomed.current = finished && !running; });
    return () => animation.stop();
  }, [zoom, ready, running, reduced]);
  const width = Math.min(area.width, area.height * aspect);
  const height = width / aspect;
  const scale = clamp(Math.min(area.width, area.height) * .28 / (seed.radius * width || 1), 1, 4);
  // Keep the resize handle reachable in the zoomed viewport as well as in the frame.
  const halfW = Math.max(0, area.width / 2 - 12) / (width * scale || 1);
  const halfH = Math.max(0, area.height / 2 - 12) / (height * scale || 1);
  const left = Math.max(0, center.x - halfW), right = Math.min(1, center.x + halfW);
  const top = Math.max(0, center.y - halfH), bottom = Math.min(1, center.y + halfH);
  const radius = circle.radius * width;
  const begin = (event: GestureResponderEvent, resize: boolean) => {
    // Until the zoom settles, screen distance does not match the final scale.
    drag.current = !zoomed.current ? null : { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY, circle, resize };
  };
  const move = (event: GestureResponderEvent) => {
    const start = drag.current;
    if (!start || !width) return;
    const dx = (event.nativeEvent.pageX - start.x) / scale / width;
    const dy = (event.nativeEvent.pageY - start.y) / scale / height;
    const c = start.circle;
    const max = Math.min(right - c.x, c.x - left, (c.y - top) / aspect, (bottom - c.y) / aspect);
    update(start.resize
      ? { ...c, radius: clamp(c.radius + dx, .025, max) }
      : { ...c, x: clamp(c.x + dx, left + c.radius, right - c.radius),
          y: clamp(c.y + dy, top + c.radius * aspect, bottom - c.radius * aspect) });
  };
  const end = () => {
    if (!drag.current) return;
    drag.current = null;
    setCenter({ x: circle.x, y: circle.y });
    Animated.timing(pan, { toValue: { x: circle.x, y: circle.y }, duration: reduced ? 0 : 200, useNativeDriver: true }).start();
  };
  const shift = (value: Animated.Value, size: number) =>
    Animated.multiply(zoom, Animated.multiply(Animated.subtract(.5, value), size * scale));
  const last = lastFrame(clip.startSeconds, clip.endSeconds);
  const duration = last - clip.startSeconds;
  const seek = (position: number) => {
    if (!ready || running) return;
    const time = clamp(position, clip.startSeconds, last);
    if (Math.round(time * 1000) === Math.round(circle.time * 1000)) return;
    onSeeking();
    player.current?.seek(time, 0);
    update({ ...circle, time });
  };
  const scrub = (event: GestureResponderEvent) => {
    if (track) seek(clip.startSeconds + duration * event.nativeEvent.locationX / track);
  };
  return <View style={{ flex: 1 }}>
    <View style={[styles.center, { overflow: 'hidden', backgroundColor: 'black' }]} onLayout={e => setArea(e.nativeEvent.layout)}>
      <Animated.View style={{ width, height, transform: [
        { translateX: shift(pan.x, width) },
        { translateY: shift(pan.y, height) },
        { scale: zoom.interpolate({ inputRange: [0, 1], outputRange: [1, scale] }) },
      ] }}>
        <Video disableFocus useTextureView ref={player} paused source={source} style={StyleSheet.absoluteFill} resizeMode="contain"
          onLoad={({ naturalSize }) => {
            if (naturalSize.width && naturalSize.height) setAspect(naturalSize.width / naturalSize.height);
            player.current?.seek(seed.time, 0);
          }} onSeek={({ seekTime }) => onSeek(seekTime)} onReadyForDisplay={onReady} onError={onError} />
        {!running && ready && <View style={{ position: 'absolute', left: circle.x * width - radius, top: circle.y * height - radius,
          width: 2 * radius, height: 2 * radius, borderRadius: radius, borderColor: '#FFB800', borderWidth: 2 / scale }}
          onStartShouldSetResponder={() => true} onResponderGrant={event => begin(event, false)} onResponderMove={move}
          onResponderRelease={end} onResponderTerminate={end}>
          <View onStartShouldSetResponder={() => true} onResponderGrant={event => begin(event, true)} onResponderMove={move}
            onResponderRelease={end} onResponderTerminate={end}
            style={{ position: 'absolute', right: -22 / scale, top: radius - 22 / scale, width: 44 / scale, height: 44 / scale,
              alignItems: 'center', justifyContent: 'center' }}>
            <View pointerEvents="none" style={{ backgroundColor: 'white', width: 18 / scale, height: 18 / scale, borderRadius: 9 / scale }} />
          </View>
        </View>}
      </Animated.View>
    </View>
    <View accessible accessibilityRole="adjustable" accessibilityLabel={t('training.previewProgress')}
      accessibilityValue={{ min: clip.startSeconds, max: last, now: circle.time }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e => seek(circle.time + (e.nativeEvent.actionName === 'increment' ? 1 : -1) * frameStep)}
      onLayout={e => setTrack(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => !running}
      onResponderGrant={scrub} onResponderMove={scrub} style={{ height: 48, justifyContent: 'center', marginHorizontal: 26 }}>
      <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: '#FFFFFF55' }}>
        <View style={{ width: `${duration ? 100 * (circle.time - clip.startSeconds) / duration : 0}%`, height: 4, backgroundColor: '#FFB800' }}>
          <View style={{ position: 'absolute', top: -8, right: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: 'white' }} />
        </View>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  label: { ...font.body(15, 'medium'), color: 'white' },
});
