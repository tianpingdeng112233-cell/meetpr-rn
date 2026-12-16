import { FeedbackVisit } from './feedback-visit';
import { visibleFraction, type VerticalFrame } from '@/features/chat/student-timeline';
import { RemovedContent } from '@/features/chat/RemovedContent';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useLocalSearchParams, useFocusEffect } from 'expo-router';
import { AppState, ScrollView, Text, View } from 'react-native';
import { useSessionStore } from '@/api/session';
import { useStudentVideos } from '@/api/domains/videos';
import { font, radius, Screen, spacing, useColors } from '@/design';
import { getLocale, t } from '@/i18n';
import { useFeedbackInboxViewModel } from '@/features/feedback/feedback-inbox';
import { FeedbackEmpty, FeedbackHeader, FeedbackLoadError, FeedbackLoading, FeedbackVideoCard, FeedbackVideoUnavailable, PlaybackLinkError } from './FeedbackComponents';
import { FeedbackPlaybackModal } from './FeedbackPlaybackModal';
import { useFeedbackPlayback } from './use-feedback-playback';
import { feedbackVideoAssociation } from './video-presentation';

export function FeedbackDetailScreen() {
  const colors = useColors();
  const { feedbackId, openId } = useLocalSearchParams<{ feedbackId: string; openId?: string }>();
  const studentId = useSessionStore(state => state.user?.id ?? '');
  const inbox = useFeedbackInboxViewModel(studentId);
  const videos = useStudentVideos(studentId);
  const playback = useFeedbackPlayback();
  const item = inbox.items.find(value => value.id === feedbackId);
  const id = item?.id;
  const visit = useMemo(() => openId ? new FeedbackVisit('replay',feedbackId,undefined,openId) : undefined, [feedbackId,openId]);
  const row = useRef<VerticalFrame | null>(null);
  const viewport = useRef<VerticalFrame>({y:0,height:0});
  const focused = useRef(false);
  const visible = Boolean(item?.text && !item.removed && !inbox.isLoading && !inbox.isError && !playback.playbackItem);
  const observe = useCallback(() => {
    visit?.textVisible(Boolean(focused.current && visible && AppState.currentState === 'active' &&
      row.current && visibleFraction(row.current,viewport.current) >= 0.55));
  },[visit,visible]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    observe();
    const subscription = AppState.addEventListener('change',state => {
      if (state === 'active') observe();
      else visit?.textVisible(false);
    });
    return () => { focused.current = false; subscription.remove(); visit?.textVisible(false); };
  },[visit,observe]));
  useEffect(() => {
    if (!inbox.isLoading) visit?.event('text', inbox.isError || !id || item?.removed ? 'failed' : 'opened');
  },[inbox.isLoading,inbox.isError,visit,id,item?.removed]);
  const markRead = playback.markRead;
  useEffect(() => { if (id) void markRead(id).catch(() => {}); }, [id, markRead]);
  const association = feedbackVideoAssociation(item?.video_id, videos.data?.videos ?? [], item?.video);
  const dateText = (timestamp: string) => new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short' }).format(new Date(timestamp));
  return <Screen edges={['top', 'left', 'right']}>
    <FeedbackHeader detail />
    {inbox.isLoading ? <FeedbackLoading /> : inbox.isError ? <FeedbackLoadError retry={() => void inbox.reload()} /> : !item ? <FeedbackEmpty /> :
      <ScrollView onLayout={event => { viewport.current.height = event.nativeEvent.layout.height; observe(); }}
        onScroll={event => { viewport.current.y = event.nativeEvent.contentOffset.y; observe(); }}
        scrollEventThrottle={50} contentContainerStyle={{ padding: spacing.base, gap: spacing.base }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.point10 }}>
          <MaterialCommunityIcons name="account-circle" size={28} color={colors.gold500} />
          <View style={{ gap: spacing.point2 }}>
            <Text style={{ ...font.display(20), color: colors.textPrimary }}>{t('student.feedbackDetailView.copy001')}</Text>
            <Text style={{ ...font.mono(11, 'medium'), color: colors.textMuted }}>{dateText(item.posted_at)}</Text>
          </View>
        </View>
        {item.day_date ? <Text style={{ ...font.body(15), color: colors.textSecondary }}>{t('student.feedbackDetailView.copy002')}{dateText(`${item.day_date}T12:00:00`)}</Text> : null}
        {association.kind === 'available' ? <FeedbackVideoCard detail video={association.video} resolving={playback.resolvingFeedbackId === item.id}
          disabled={playback.resolvingFeedbackId !== null} play={() => void playback.session.open(item.id, association.video.id, { hideMarkers: item.removed, ...(openId ? {entry:'replay' as const} : {}) })} />
          : association.kind === 'unavailable' ? videos.isPending ? <FeedbackLoading /> : videos.isError ? <FeedbackLoadError retry={() => void videos.refetch()} /> : <FeedbackVideoUnavailable /> : null}
        {playback.errorFeedbackId === item.id ? <PlaybackLinkError detail /> : null}
        {item.removed ? <RemovedContent /> : <Text onLayout={event=>{row.current=event.nativeEvent.layout; observe();}} style={{ ...font.body(17), color: colors.textPrimary, padding: spacing.point14, backgroundColor: colors.surfaceCard, borderWidth: 1, borderColor: colors.borderDefault, borderRadius: radius.lg }}>{item.text}</Text>}
      </ScrollView>}
    <FeedbackPlaybackModal item={playback.playbackItem} session={playback.session} />
  </Screen>;
}
