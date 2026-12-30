import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import Video, { type VideoRef } from 'react-native-video';
import { radius, spacing, useColors } from '@/design';
import { t } from '@/i18n';
import { initialSetPlayback, setPlaybackReducer } from './set-playback';

type PlaybackOptions = {
  source: string;
  clip?: { startSeconds: number; endSeconds: number };
  precise?: boolean;
  attempt?: number;
  expanded: boolean;
  autoPlay: boolean;
  suspended?: boolean;
  failed?: boolean;
  trackStyle: 'inline' | 'replay' | 'album';
  onLoadStart?: () => void;
  onError: () => void;
};

// The caller owns source resolution, retry policy and the surrounding controls.
export function useSetPlayback({
  source, clip, precise,
  attempt = 0,
  expanded,
  autoPlay,
  suspended,
  failed = false,
  trackStyle,
  onLoadStart,
  onError,
}: PlaybackOptions) {
  const colors = useColors();
  const replay = trackStyle === 'replay';
  const [aspect, setAspect] = useState(9 / 16);
  const start = clip?.startSeconds, end = clip?.endSeconds;
  const videoSource = useMemo(() => start != null && end != null
    ? { uri: source, cropStart: Math.round(start * 1000), cropEnd: Math.round(end * 1000) }
    : { uri: source }, [source, start, end]);
  const [state, dispatch] = useReducer(setPlaybackReducer, { ...initialSetPlayback, expanded, paused: !autoPlay });
  const player = useRef<VideoRef>(null);
  const [loaded, setLoaded] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const dragging = useRef(false);
  const trackWidth = useRef(0);
  if (suspended && !state.paused) dispatch({ type: 'pause' });
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (value) => {
      if (value !== 'active') dispatch({ type: 'pause' });
    });
    return () => subscription.remove();
  }, []);
  function seek(position: number) {
    const next = Math.max(0, Math.min(state.duration, position));
    player.current?.seek(next);
    dispatch({ type: 'seek', position: next });
  }
  function scrub(x: number) {
    if (trackWidth.current > 0) seek((x / trackWidth.current) * state.duration);
  }
  function togglePlayback() {
    if (state.position >= state.duration) seek(0);
    dispatch({ type: 'toggle' });
  }
  const track = (
    <View
      accessible={trackStyle !== 'inline' || undefined}
      accessibilityRole="adjustable"
      accessibilityLabel={t('training.previewProgress')}
      accessibilityValue={{ min: 0, max: state.duration, now: state.position }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) =>
        seek(state.position + (event.nativeEvent.actionName === 'increment' ? 5 : -5))
      }
      onLayout={(event) => {
        trackWidth.current = event.nativeEvent.layout.width;
      }}
      onStartShouldSetResponder={() => loaded && !failed}
      onMoveShouldSetResponder={() => loaded && !failed}
      onResponderGrant={(event) => {
        dragging.current = true;
        setScrubbing(true);
        scrub(event.nativeEvent.locationX);
      }}
      onResponderMove={(event) => scrub(event.nativeEvent.locationX)}
      onResponderRelease={(event) => {
        scrub(event.nativeEvent.locationX);
        dragging.current = false;
        setScrubbing(false);
      }}
      onResponderTerminate={() => {
        dragging.current = false;
        setScrubbing(false);
      }}
      onResponderTerminationRequest={() => false}
      style={{ height: spacing.minimumHitTarget, justifyContent: 'center' }}
    >
      <View
        pointerEvents="none"
        style={{
          height: spacing.xs,
          borderRadius: radius.pill,
          backgroundColor:
            trackStyle === 'album'
              ? colors.videoReviewedBorder
              : replay
                ? colors.videoReplayTrack
                : colors.videoStageBorder,
        }}
      >
        <View
          style={{
            width: `${state.duration ? (state.position / state.duration) * 100 : 0}%`,
            height: spacing.xs,
            borderRadius: radius.pill,
            backgroundColor: colors.gold500,
          }}
        />
        {replay && (
          <View
            style={{
              position: 'absolute',
              top: -5,
              marginLeft: -7,
              left: `${state.duration ? (state.position / state.duration) * 100 : 0}%`,
              width: 14,
              height: 14,
              borderRadius: 7,
              backgroundColor: colors.videoReviewedText,
            }}
          />
        )}
      </View>
    </View>
  );
  const decoder = (
    <Video
      useTextureView
      key={attempt}
      ref={player}
      source={videoSource}
      resizeMode="contain"
      controls={false}
      paused={suspended || state.paused || !loaded || state.restoring || scrubbing || failed}
      playInBackground={false}
      playWhenInactive={false}
      style={StyleSheet.absoluteFill}
      onLoadStart={() => {
        dispatch({ type: 'reload' });
        setLoaded(false);
        onLoadStart?.();
      }}
      progressUpdateInterval={precise ? 33 : undefined}
      onLoad={({ duration, naturalSize }) => {
        if (precise && naturalSize?.width && naturalSize.height) setAspect(naturalSize.width / naturalSize.height);
        dispatch({ type: 'loaded', duration });
        if (state.position > 0) player.current?.seek(Math.min(state.position, duration));
        setLoaded(true);
      }}
      onSeek={({ seekTime }) => dispatch({ type: 'seeked', position: seekTime })}
      onProgress={({ currentTime }) => {
        if (!dragging.current) dispatch({ type: 'progress', position: currentTime });
      }}
      onEnd={() => dispatch({ type: 'ended' })}
      onError={onError}
    />
  );
  return { aspect, state, dispatch, loaded, setLoaded, decoder, track, togglePlayback };
}
