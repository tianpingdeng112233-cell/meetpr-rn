import Feather from '@expo/vector-icons/Feather';
import { ScrollView, Text, View } from 'react-native';
import { Modal } from '@/navigation/student-visibility';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { CompletedSetVideo, CompletedVideoReplayProvider } from '@/features/training/video-upload/CompletedVideoReplay';
import { getLocale, t } from '@/i18n';
import { dateName, styles, weekdayName } from './CalendarControls';
import { badge } from './CalendarDetails';
import type { CalendarDay, CalendarSet, Session } from './calendar-model';

type Props = { date: string; day?: CalendarDay; open: (item: Session) => void };
export const sessionLabel = (item: Session) => item.code || t('student.calendar.complete');
export const statusText = (item: Session) => t(item.status === 'complete' ? 'student.calendar.completed'
  : item.status === 'active' ? 'student.calendar.active' : 'student.calendar.pending');
const title = (date: string) => dateName(date) + ' ' + weekdayName((new Date(date).getUTCDay() + 6) % 7);

function Status({ item, summary }: { item: Session; summary?: boolean }) {
  const c = useColors();
  const pending = item.status === 'pending';
  const count = pending || item.completedSets === item.setCount ? item.setCount : item.completedSets + '/' + item.setCount;
  const space = getLocale() === 'en' ? '' : ' ';
  const duration = item.status === 'complete' && item.minutes ? item.minutes + space + t('student.calendar.units') : null;
  return <View style={[styles.row, { gap: 6 }]}>
    <View style={{ width: 9, height: 9, borderRadius: 5, borderWidth: pending ? 1.5 : 0, borderColor: c.pickerMuted,
      backgroundColor: pending ? undefined : item.status === 'active' ? c.gold500 : c.success }} />
    <Text style={{ flexShrink: 1, ...font.body(13), color: c.textSecondary }}>{summary
      ? [statusText(item), count + space + t('student.calendar.setUnits'), duration].filter(Boolean).join(' · ') : statusText(item)}</Text>
  </View>;
}

export function SessionChooser({ date, day, open, close }: Props & { day: CalendarDay; close: () => void }) {
  const c = useColors();
  return <Modal transparent visible animationType="fade" onRequestClose={close}>
    <View style={{ flex: 1, backgroundColor: c.modalShadow, justifyContent: 'flex-end' }}>
      <Pressable style={{ flex: 1 }} accessible={false} onPress={close} />
      <View style={{ maxHeight: '85%', backgroundColor: c.bgBase, borderTopLeftRadius: 26, borderTopRightRadius: 26,
        paddingHorizontal: 18, paddingBottom: 34 }}>
        <View style={{ height: 5, width: 38, borderRadius: 3, backgroundColor: c.borderStrong, alignSelf: 'center', marginTop: 8 }} />
        <View style={[styles.between, { marginVertical: 9 }]}>
          <Text style={{ ...font.body(17, 'semibold'), color: c.textPrimary }}>{title(date)}</Text>
          <Pressable accessibilityRole="button" hitSlop={4} style={[styles.center, { paddingHorizontal: 18, minHeight: 40,
            borderRadius: 20, backgroundColor: c.surfaceCard, borderColor: c.calendarLine, borderWidth: 1 }]} onPress={close}>
            <Text style={{ ...font.body(15.5, 'semibold'), color: c.textPrimary }}>{t('history.close')}</Text>
          </Pressable>
        </View>
        <ScrollView style={{ borderRadius: 16, backgroundColor: c.surfaceCard }} contentContainerStyle={{ paddingHorizontal: 14 }}>
          {[...day.sessions, ...day.moved].map((item, i) => <Pressable testID={'choose-' + item.id} key={item.id}
            accessibilityRole="button" style={[styles.row, { minHeight: 68, paddingVertical: 10, gap: 8,
              borderTopWidth: i ? 1 : 0, borderColor: c.borderHairline }]} onPress={() => open(item)}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ ...font.body(18, 'bold'), color: c.textPrimary }}>{sessionLabel(item)}</Text>
              <Text numberOfLines={1} style={{ ...font.body(13), color: c.textSecondary }}>{item.exercises.map(e => e.name).join(' · ')}</Text>
            </View>
            <Status item={item} />
            <Feather name="chevron-right" color={c.pickerMuted} size={16} />
          </Pressable>)}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

export function displayLoad(row: CalendarSet) {
  if (row.pendingLoad && row.pendingLoad !== '—') return row.pendingLoad;
  const bodyweight = t('loadTypes.bodyweight');
  if (row.target?.startsWith(bodyweight) && row.log) return bodyweight + (Number(row.weight) > 0 ? '+' + row.weight : '');
  if (row.weight !== '—') return row.weight;
  if (row.effort !== '—') return row.effort.startsWith('RIR') ? row.effort : 'RPE ' + row.effort;
  return row.weight;
}

function SetChip({ row, name, imported }: { row: CalendarSet; name: string; imported: boolean }) {
  const c = useColors();
  const pending = row.status === 'pending';
  const color = pending ? c.pickerMuted : row.status === 'missed' ? c.danger : c.textPrimary;
  const effort = row.effort === '—' ? '' : row.effort.startsWith('RIR') ? row.effort : 'RPE ' + row.effort;
  const weight = displayLoad(row);
  const reps = row.log && !row.log.assumed && row.plannedReps && row.log.reps !== row.plannedReps
    ? row.log.reps + '/' + row.plannedReps : row.reps;
  const tag = row.status === 'filled' ? t('student.calendar.filled')
    : !imported && row.status === 'imported' ? t('student.calendar.imported') : '';
  return <View style={[styles.row, { minHeight: 34, flexShrink: 1, paddingHorizontal: 10, borderRadius: 9,
    backgroundColor: c.surfaceCard, borderWidth: 1, borderStyle: pending ? 'dashed' : 'solid', borderColor: c.borderDefault }]}>
    <Text style={{ ...font.body(14), color, flexShrink: 1 }}>
      <Text style={font.body(14, 'bold')}>{weight}</Text> × {reps}
      {effort && !weight.startsWith('RP') && !weight.startsWith('RIR') ?
        <Text style={{ ...font.body(11.5, 'semibold'), color: pending || row.status === 'missed' ? color : c.goldText }}>{'  ' + effort}</Text> : null}
      {tag ? ' ' + tag : ''}
    </Text>
    {row.log && <CompletedSetVideo compact historyChip setLogId={row.log.id} readyVideoId={row.log?.ready_video_id} stableSetId={row.stableId} badge={badge(row, name)} />}
  </View>;
}

export function CalendarList({ studentId, date, day, open, select }: Props & { studentId: string; select: (date: string) => void }) {
  const c = useColors();
  return <CompletedVideoReplayProvider studentId={studentId}>
    <ScrollView key={date} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 80 }}>
      <Text style={{ ...font.body(13.5, 'medium'), color: c.textSecondary, marginBottom: 6 }}>{title(date)}</Text>
      {!day && <Text style={{ ...font.body(16), color: c.textSecondary, textAlign: 'center', marginTop: 48 }}>{t('student.calendar.rest')}</Text>}
      {day?.sessions.map(item => <View key={item.id} style={{ marginBottom: 16 }}>
        <Pressable accessibilityRole="button" testID={'list-' + item.id} onPress={() => open(item)}
          style={[styles.between, { minHeight: 52, paddingTop: 4, paddingBottom: 8 }]}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={{ ...font.body(19, 'bold'), color: c.textPrimary }}>{sessionLabel(item)}</Text>
            <Status item={item} summary />
          </View>
          <Feather name="chevron-right" color={c.pickerMuted} size={20} />
        </Pressable>
        {item.exercises.map(exercise => {
          if (!exercise.sets.length) return null;
          const imported = exercise.sets.every(row => row.status === 'imported');
          return <View key={exercise.id} style={{ paddingVertical: 11, gap: 8, borderTopWidth: 1, borderColor: c.borderDefault }}>
            <View style={[styles.row, { flexWrap: 'wrap', gap: 8 }]}>
              <Text style={{ ...font.body(15.5, 'semibold'), letterSpacing: 0.5, color: c.textPrimary }}>{exercise.name}</Text>
              {[exercise.added && t('student.added.added'), imported && t('student.calendar.imported')].map(tag => tag &&
                <Text key={tag} style={{ ...font.body(11.5, 'medium'), color: c.textSecondary, borderRadius: 6, backgroundColor: c.borderDefault,
                  paddingHorizontal: 7, paddingVertical: 2 }}>{tag}</Text>)}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {exercise.sets.map(row => <SetChip key={row.stableId} row={row} name={exercise.name} imported={imported} />)}
            </View>
          </View>;
        })}
      </View>)}
      {day?.moved.map(item => <Pressable key={item.id} testID={'moved-' + item.id} accessibilityRole="button"
        onPress={() => select(item.date)} style={[styles.row, { minHeight: 52, gap: 8, borderTopWidth: 1, borderColor: c.borderDefault }]}>
        <Feather name="corner-down-right" color={c.pickerMuted} size={18} />
        <Text style={{ ...font.body(17, 'bold'), color: c.textPrimary }}>{sessionLabel(item)}</Text>
        <Text style={{ ...font.body(15), color: c.textSecondary, flex: 1 }}>{t('student.calendar.moved', [dateName(item.date)])}</Text>
        <Feather name="chevron-right" color={c.pickerMuted} size={18} />
      </Pressable>)}
    </ScrollView>
  </CompletedVideoReplayProvider>;
}
