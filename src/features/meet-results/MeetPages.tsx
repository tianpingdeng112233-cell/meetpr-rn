import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { lifts, useMeetDetail, useMeetList, type MeetDetail } from '@/api/domains/meet-results';
import { useSessionStore } from '@/api/session';
import { AppButton, Card, Screen, font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { RewardEntrance } from '@/design/TrainingRewardMotion';
import { ProgressLoadState } from '@/features/history/ProgressLoadState';
import { ProgressPageHeader } from '@/features/history/ProgressPageHeader';
import { TargetMeetEditor } from '@/features/profile/ProfileEditor';
import { getLocale, t } from '@/i18n';
import { AttemptGrid, nineAttempts } from './AttemptGrid';
import { MeetTrendCard } from './MeetTrendCard';
import { bestMeet } from './meet-trend';
import { isGood } from './scoring';
import { Copy, Place, breakdown, kg, meetClass, page, row } from './ui';

function Total({ value, archived = false, best = false }: { value: string | null; archived?: boolean; best?: boolean }) {
  const c = useColors();
  return <View style={[row, { alignItems: 'baseline' }]}>
    <Copy numberOfLines={1} adjustsFontSizeToFit style={{ ...font.display(value ? archived ? 68 : best ? 64 : 48 : 32, 'black'), color: best ? c.textPrimary : c.goldText }}>
      {value === null && archived ? t('meet.noTotal') : kg(value)}</Copy>
    {value !== null && <Copy gold bold size={20}>kg</Copy>}
  </View>;
}

export function MeetsScreen() {
  const student = useSessionStore(s => s.user?.id ?? '');
  const list = useMeetList(student);
  const [editingTarget, setEditingTarget] = useState(false);
  const router = useRouter();
  const c = useColors();
  const openMeet = (id: string) => router.push({ pathname: '/progress/meet', params: { id } });
  const best = bestMeet(list.data?.items ?? []);
  return <Screen><ProgressPageHeader title={t('meet.mine')} onBack={() => router.back()} />
    {list.data ? <ScrollView contentContainerStyle={page}>
      <Card fill={c.reviewHeroTop} style={{ gap: 12, padding: 20 }}>
        <View style={row}><Copy bold muted mono size={13} style={{ flex: 1 }}>{t('meet.bestTotal')}</Copy>
          {!!best?.gl_points && <Copy bold gold mono>GL {best.gl_points}</Copy>}</View>
        <Total best value={best?.total_kg ?? null} />
        {best && <><View style={{ height: 4, borderRadius: 2, backgroundColor: c.gold500 }} /><View style={row}>
          {lifts.map(lift => <View key={lift} style={{ flex: 1, borderRadius: 14, padding: 10, backgroundColor: c.surfaceCard }}><Copy muted size={12}>{t(`meet.${lift}`)}</Copy>
            <Copy bold mono>{kg(best[`${lift}_best_kg`], '×')}</Copy></View>)}</View>
          <Copy muted size={12}>{best.meet_date} · {best.name}</Copy></>}
      </Card>
      <Pressable accessibilityRole="button" onPress={() => setEditingTarget(true)}
        style={[row, { paddingHorizontal: 18, minHeight: 56, borderRadius: 18, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.borderStrong }]}>
        <MaterialCommunityIcons name="flag-outline" size={20} color={c.goldText} /><Copy bold style={{ flex: 1 }}>{t('meet.nextMeet')}</Copy>
        <MaterialCommunityIcons name="chevron-right" size={18} color={c.textMuted} /></Pressable>
      <MeetTrendCard meets={list.data.items} onOpen={openMeet} />
      <View style={row}><Copy bold size={18} style={{ flex: 1 }}>{t('meet.all', [list.data.items.length])}</Copy>
        <Pressable accessibilityRole="button" onPress={() => router.push('/progress/meet-entry')} style={{ paddingVertical: 10, paddingHorizontal: 14, borderRadius: 22, backgroundColor: c.goldSoft }}>
          <Copy bold gold>{t('meet.add')}</Copy></Pressable></View>
      <View>{list.data.items.map((m, i, items) => <Pressable key={m.id} accessibilityRole="button" onPress={() => openMeet(m.id)}>
        <View style={[row, { alignItems: 'stretch' }]}><View style={{ width: 38, alignItems: 'center' }}>
          <Place place={m.place} />{m.place !== null && i < items.length - 1 && <View style={{ width: 2, flex: 1, backgroundColor: c.borderSubtle }} />}</View>
          <View style={{ gap: 5, flex: 1, paddingBottom: 18 }}>
          <View style={row}><Copy bold size={17} style={{ flex: 1 }}>{m.name}</Copy>
            {m.id === best?.id && <View style={{ borderWidth: 1, borderRadius: 6, paddingHorizontal: 5, borderColor: c.gold500 }}><Copy bold gold size={10}>PR</Copy></View>}</View>
          <View style={row}><Copy muted size={12} style={{ flex: 1 }}>{m.meet_date} · {meetClass(m)}</Copy><Copy gold mono bold size={21}>{kg(m.total_kg)}</Copy></View>
          <Copy mono size={12} muted>{lifts.map(lift => kg(m[`${lift}_best_kg`], '×')).join(' / ')}{m.gl_points && ' · GL ' + m.gl_points}</Copy>
        </View></View></Pressable>)}</View>
    </ScrollView> : <ProgressLoadState failed={!list.isPending} onRetry={() => void list.refetch()} />}
    {editingTarget && <TargetMeetEditor onClose={() => setEditingTarget(false)} />}
  </Screen>;
}

function RecordStrip({ text }: { text: string | null }) {
  const c = useColors();
  return text ? <View style={[row, { backgroundColor: c.goldSoft, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12 }]}>
    <MaterialCommunityIcons name="crown" size={18} color={c.gold500} /><Copy bold gold size={13} style={{ flexShrink: 1 }}>{text}</Copy></View> : null;
}
const signed = (value: string) => (Number(value) > 0 ? '+' : '') + kg(value);

function recordText(meet: MeetDetail) {
  const records = lifts.filter(lift => meet.records[lift]);
  if (meet.records.total && records.length === 3) return t('meet.recordAll');
  if (meet.records.total && !records.length) return t('meet.recordTotal');
  const names = records.map(lift => t(`meet.${lift}`));
  if (meet.records.total) names.unshift(t('meet.total'));
  return names.length ? t('meet.recordLifts', [names.join(getLocale() === 'en' ? ', ' : '、')]) : null;
}

function Archive({ meet, onDetails, onDone }: { meet: MeetDetail; onDetails: () => void; onDone: () => void }) {
  // Metro resolves the approved @3x PNG for the density-independent asset name.
  const [medal] = useState(() => Math.random() < 0.5 ? require('../../../assets/images/meet/medal-ridges.png') :
    require('../../../assets/images/meet/medal-laurel.png'));
  const delta = meet.previous_total_delta_kg;
  return <Screen><ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingVertical: 24, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
    <RewardEntrance delay={0}><Image accessible={false} resizeMode="contain" source={medal} style={{ width: 192, height: 259 }} /></RewardEntrance>
    <RewardEntrance delay={140}><Copy bold size={29} style={{ textAlign: 'center' }}>{t('meet.archived')}</Copy></RewardEntrance>
    <RewardEntrance delay={240} style={row}><Place place={meet.place} /><Copy bold style={{ flexShrink: 1 }}>{meet.name}{meet.place !== null && ' · ' + t('meet.rank', [meet.place])}</Copy></RewardEntrance>
    <RewardEntrance delay={340} style={{ alignItems: 'center', gap: 4 }}><Total value={meet.total_kg} archived />
      {meet.total_kg !== null && <Copy muted bold>{t('meet.total')}</Copy>}</RewardEntrance>
    <Copy mono size={13} style={{ textAlign: 'center' }}>{breakdown(meet)}</Copy>
    {meet.total_kg !== null && meet.gl_points !== null && <Copy muted mono>GL {meet.gl_points}</Copy>}
    {meet.total_kg !== null && meet.records.total && delta !== null && <RecordStrip text={t('meet.record', [signed(delta)])} />}
    <RewardEntrance delay={820} style={{ alignSelf: 'stretch', paddingTop: 16, gap: 4 }}>
      <AppButton label={t('meet.details')} onPress={onDetails} />
      <Pressable accessibilityRole="button" onPress={onDone} style={{ alignItems: 'center', justifyContent: 'center', minHeight: 44 }}><Copy bold muted>{t('meet.done')}</Copy></Pressable>
    </RewardEntrance>
  </ScrollView></Screen>;
}

export function MeetScreen() {
  const { id, archived } = useLocalSearchParams<{ id: string; archived?: string }>();
  const router = useRouter();
  const student = useSessionStore(s => s.user?.id ?? '');
  const detail = useMeetDetail(student, id);
  const c = useColors();
  const m = detail.data;
  if (!m) return <Screen><ProgressPageHeader title={t('meet.mine')} onBack={() => router.back()} />
    <ProgressLoadState failed={detail.isError} onRetry={() => void detail.refetch()} /></Screen>;
  if (archived === '1') return <Archive meet={m} onDetails={() => router.setParams({ archived: '0' })} onDone={() => router.dismissTo('/(student)/growth')} />;
  const delta = m.previous_total_delta_kg;
  return <Screen><View style={[row, { paddingHorizontal: 16, paddingVertical: 12 }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('meet.back')} onPress={() => router.back()} hitSlop={10}><MaterialCommunityIcons name="arrow-left" size={26} color={c.textPrimary} /></Pressable>
    <View style={{ flex: 1, gap: 3 }}><Copy bold size={20}>{m.name}</Copy>
      <Copy muted size={12}>{[m.meet_date.slice(5).replace('-', '/'), meetClass(m), t(`meet.${m.equipment}`), t('meet.weighed', [m.bodyweight_kg])].join(' · ')}</Copy></View><Place place={m.place} /></View>
    <ScrollView contentContainerStyle={page}><Card fill={c.reviewHeroTop} style={{ gap: 8 }}>
      <Copy bold muted>{t('meet.total')}</Copy><Total value={m.total_kg} />
      <View style={[row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>{m.gl_points && <Copy mono gold>GL {m.gl_points}</Copy>}
        {delta !== null && <Copy mono size={13} style={{ color: Number(delta) > 0 ? c.success : c.textMuted }}>{t('meet.delta', [signed(delta)])}</Copy>}</View></Card>
      <RecordStrip text={recordText(m)} />
      {m.entry_mode === 'attempts' ? <><Copy bold>{t('meet.attemptCount', [m.attempts.filter(a => isGood(a, m.lights_recorded)).length, m.attempts.filter(a => a.weight_kg !== null).length])}</Copy>
        <AttemptGrid attempts={nineAttempts(m.attempts)} lights={m.lights_recorded} /></> : <Card>
        {lifts.map(lift => <View key={lift} style={[row, { minHeight: 44 }]}><Copy style={{ flex: 1 }}>{t(`meet.${lift}`)}</Copy><Copy mono bold>{kg(m[`${lift}_best_kg`], '×')}</Copy></View>)}</Card>}
      <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/progress/meet-entry', params: { id } })}
        style={[row, { minHeight: 50, justifyContent: 'center', borderRadius: 25, backgroundColor: c.surfaceCard, borderColor: c.borderSubtle, borderWidth: 1 }]}>
        <MaterialCommunityIcons name="pencil-outline" size={18} color={c.textPrimary} /><Copy bold>{t('meet.edit')}</Copy></Pressable>
    </ScrollView>
  </Screen>;
}
