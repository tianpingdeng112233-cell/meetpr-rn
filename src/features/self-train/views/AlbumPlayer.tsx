import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColors } from '@/design';
import { t } from '@/i18n';
import { trainingVideoTrim } from '@/features/training/video-upload/training-video-module';
import { useSetPlayback } from '@/features/training/video-upload/useSetPlayback';
import { timeText } from '@/features/video-player/time';
import type { Row, Workout } from '../engine';
import { Icon, Label, layout } from './common';

export function watchLabel(row: Row, number: number) {
  return t('self.video.watch') + ' · ' + t(row.is_warmup ? 'training.warmup.set' : 'self.workout.setN', [number]);
}

export function videoSelection(workout: Workout, selected: Row) {
  const videos = workout.exercises.flatMap((move) => {
    let number = 0;
    return move.sets.flatMap((row) => {
      if (!row.is_warmup) number++;
      if (!row.videoUri) return [];
      const set = row.is_warmup ? t('self.workout.warmupSet') : t('self.workout.setN', [number]);
      return [
        {
          uri: row.videoUri,
          title: row.rpe == null ? set : set + ' · RPE ' + row.rpe,
          target: { workoutId: workout.id, exerciseId: move.exercise_id, key: row.key },
        },
      ];
    });
  });
  return { videos, index: videos.findIndex((video) => video.target.key === selected.key) };
}

type Selection = ReturnType<typeof videoSelection>;
type Props = {
  selection: Selection;
  close: () => void;
  retake?: (target: Selection['videos'][number]['target']) => void;
};

export function AlbumPlayer({ selection, close, retake }: Props) {
  const { videos } = selection;
  const [index, select] = useState(selection.index);
  const c = useColors();
  const video = videos[index];
  const [attempt, retry] = useState(0);
  if (!video) return null;
  return (
    <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <StatusBar style="light" />
      <SafeAreaView style={{ flex: 1, backgroundColor: c.chatImageBackground }}>
        <View style={[layout.row, { paddingHorizontal: 18, paddingVertical: 10 }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('chat.closePlayback')}
            onPress={close}
            style={[
              layout.middle,
              { width: 44, height: 44, borderRadius: 22, backgroundColor: c.videoReviewedBorder },
            ]}
          >
            <Icon name="close" color={c.videoReviewedText} size={22} />
          </Pressable>
          <Label bold size={16.5} color={c.videoReviewedText} style={{ flex: 1, textAlign: 'center' }}>
            {video.title}
          </Label>
          <View style={{ width: 44 }}>
            {videos.length > 1 && (
              <Label
                mono
                fit
                size={14.5}
                color={c.videoReviewedText}
                style={{ textAlign: 'right', opacity: 0.75 }}
              >
                {index + 1}/{videos.length}
              </Label>
            )}
          </View>
        </View>
        <Clip
          key={index + '-' + attempt}
          uri={video.uri}
          retry={() => retry((n) => n + 1)}
          retake={
            retake &&
            (() => {
              close();
              retake(video.target);
            })
          }
          previous={index > 0 ? () => select(index - 1) : undefined}
          next={index + 1 < videos.length ? () => select(index + 1) : undefined}
        />
      </SafeAreaView>
    </Modal>
  );
}

type AlbumStatus = 'ready' | 'gone' | 'retry';

async function probe(uri: string): Promise<AlbumStatus> {
  if (!uri.startsWith('content://')) return 'retry';
  const status = await trainingVideoTrim().probeGalleryVideo(uri);
  return status === 'ready' || status === 'gone' ? status : 'retry';
}

type ClipProps = {
  uri: string;
  retry: () => void;
  retake?: () => void;
  previous?: () => void;
  next?: () => void;
};

function Clip({ uri, retry, previous, next, retake }: ClipProps) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = !!retake && width / fontScale < 330;
  const start = useRef({ x: 0, y: 0 });
  const c = useColors();
  const ink = c.videoReviewedText;
  const [status, setStatus] = useState<'loading' | AlbumStatus>('loading');
  useEffect(() => {
    let live = true;
    void probe(uri).then(
      (result) => {
        if (live) setStatus(result);
      },
      () => {
        if (live) setStatus('retry');
      },
    );
    return () => {
      live = false;
    };
  }, [uri]);
  const { decoder, loaded, state, togglePlayback, track } = useSetPlayback({
    source: uri,
    autoPlay: true,
    expanded: true,
    trackStyle: 'album',
    onError: () => setStatus('retry'),
  });
  const pill = [
    layout.middle,
    { minHeight: 48, borderRadius: 24, paddingHorizontal: 18, backgroundColor: c.videoReviewedBorder },
  ];
  const ready = status === 'ready' && loaded;
  return (
    <>
      <View
        testID="album-stage"
        style={[layout.middle, { flex: 1 }]}
        onStartShouldSetResponder={() => true}
        onResponderGrant={({ nativeEvent }) => {
          start.current = { x: nativeEvent.pageX, y: nativeEvent.pageY };
        }}
        onResponderRelease={({ nativeEvent }) => {
          const dx = nativeEvent.pageX - start.current.x;
          const dy = nativeEvent.pageY - start.current.y;
          if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) (dx < 0 ? next : previous)?.();
        }}
      >
        {status === 'ready' && (
          // The native player swallows touches, which would stop swipes from reaching the stage.
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {decoder}
          </View>
        )}
        {status === 'gone' || status === 'retry' ? (
          <ScrollView
            style={{ width: '100%' }}
            contentContainerStyle={[layout.middle, { flexGrow: 1, paddingHorizontal: 66, gap: 14 }]}
          >
            <Icon name="image-off-outline" size={38} color={ink} />
            <Label bold size={17} color={ink} style={{ textAlign: 'center', opacity: 0.82, flexShrink: 0 }}>
              {t(status === 'gone' ? 'self.video.gone' : 'student.videoAttachmentSection.copy003')}
            </Label>
            {status === 'retry' && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('student.videoAttachmentSection.copy002')}
                onPress={retry}
                style={pill}
              >
                <Label bold color={ink}>
                  {t('student.videoAttachmentSection.copy002')}
                </Label>
              </Pressable>
            )}
          </ScrollView>
        ) : (
          !ready && <ActivityIndicator color={ink} accessibilityLabel={t('chat.refreshing')} />
        )}
        {([previous, next] as const).map(
          (go, i) =>
            go && (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={t(i ? 'student.calendar.next' : 'student.calendar.previous')}
                onPress={go}
                style={[
                  layout.middle,
                  {
                    position: 'absolute',
                    width: 46,
                    height: 46,
                    borderRadius: 23,
                    backgroundColor: c.numberPadScrim,
                  },
                  i ? { right: 14 } : { left: 14 },
                ]}
              >
                <Icon name={i ? 'chevron-right' : 'chevron-left'} color={ink} size={28} />
              </Pressable>
            ),
        )}
      </View>
      <View
        style={{
          flexDirection: stacked ? 'column' : 'row',
          alignItems: 'center',
          paddingHorizontal: 22,
          gap: 14,
          paddingTop: 14,
          paddingBottom: 28,
          minHeight: 90,
        }}
      >
        <View style={[layout.row, { gap: 14 }, stacked ? { width: '100%' } : { flex: 1 }]}>
          {ready && (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(state.paused ? 'chat.playVideo' : 'training.previewPause')}
                onPress={togglePlayback}
                style={[
                  layout.middle,
                  { width: 48, height: 48, borderRadius: 24, backgroundColor: c.videoReviewedBorder },
                ]}
              >
                <Icon name={state.paused ? 'play' : 'pause'} size={24} color={ink} />
              </Pressable>
              <View style={{ flex: 1 }}>{track}</View>
              <Label mono size={13.5} color={ink}>
                {timeText(state.position)}
              </Label>
            </>
          )}
        </View>
        {retake && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('self.workout.retake')}
            testID="album-retake"
            onPress={retake}
            style={[pill, { alignSelf: 'flex-end' }]}
          >
            <Label bold color={ink}>
              {t('self.workout.retake')}
            </Label>
          </Pressable>
        )}
      </View>
    </>
  );
}
