import Feather from '@expo/vector-icons/Feather';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { wrapSummaryLoad } from '@/features/training/exercise-summary';
import { WorkoutCalendar, type CalendarDays, type CalendarEntry } from '@/features/workout-calendar';
import { t } from '@/i18n';
import type { GrowthLoaded } from '../types';
import { dateName, styles } from './CalendarControls';
import { CalendarDetails } from './CalendarDetails';
import { CalendarList, SessionChooser, displayLoad, sessionLabel, statusText } from './CalendarList';
import { CalendarStatistics } from './CalendarStatistics';
import { buildCalendar, type CalendarExercise, type CalendarModel, type Session } from './calendar-model';

type Page = { type: 'detail'; exercise?: string; sessionId: string } | { type: 'stats'; month: string };
type Props = { data: GrowthLoaded; studentId: string; onBack: () => void };

// A grid line pairs one contiguous run of sets with its load. Detail keeps its original summary.
function gridMove(exercise: CalendarExercise, onPress: () => void) {
  const runs: { count: number; reps: string; load: string }[] = [];
  for (const row of exercise.sets) {
    const reps = row.log && row.plannedReps ? String(row.plannedReps) : row.reps;
    const load = displayLoad(row);
    const last = runs.at(-1);
    if (last?.load === load && last.reps === reps) last.count++;
    else runs.push({ count: 1, reps, load });
  }
  return { name: exercise.name, onPress,
    accessibilityLabel: [exercise.name, ...runs.map(r => r.count + '×' + r.reps + ' ' + r.load)].join(', '),
    segments: runs.map(r => ({ setsReps: r.count + '×' + r.reps, weight: wrapSummaryLoad(r.load) })),
  };
}

function project(model: CalendarModel, plans: GrowthLoaded['plans'], today: string, open: (session: Session, exercise?: string) => void,
  choose: (date: string) => void) {
  const days: Record<string, CalendarDays[string]> = {};
  let startMonth = today.slice(0, 7);
  const next = new Date(startMonth + '-01T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth() + 1);
  let endMonth = next.toISOString().slice(0, 7);
  for (const plan of plans) {
    if (plan.status === 'draft') continue;
    if (plan.start_date.slice(0, 7) < startMonth) startMonth = plan.start_date.slice(0, 7);
    if (plan.end_date.slice(0, 7) > endMonth) endMonth = plan.end_date.slice(0, 7);
  }
  for (const [date, day] of model.days) {
    const month = date.slice(0, 7);
    if (month < startMonth) startMonth = month;
    if (month > endMonth) endMonth = month;
    const entries: CalendarEntry[] = day.sessions.map(item => ({
      kind: 'label', text: sessionLabel(item), accessibilityLabel: sessionLabel(item) + ' ' + statusText(item),
      style: item.status === 'pending' ? 'outline' : item.status === 'active' ? 'green' : 'solid',
      onPress: () => open(item),
      moves: item.exercises.filter(exercise => exercise.sets.length).map(exercise =>
        gridMove(exercise, () => open(item, exercise.id))),
    }));
    for (const item of day.moved) {
      const d = Number(item.date.slice(8));
      entries.push({ kind: 'jump', onPress: () => open(item),
        text: item.date.startsWith(month) ? t('student.calendar.daysLabel', [d]) : Number(item.date.slice(5, 7)) + '/' + d,
        accessibilityLabel: sessionLabel(item) + ' ' + t('student.calendar.moved', [dateName(item.date)]) });
    }
    days[date] = { entries, onPress: entries.length === 1 ? entries[0].onPress : () => choose(date) };
  }
  return { startMonth, endMonth, days };
}

export function TrainingCalendar({ data, studentId, onBack }: Props) {
  const colors = useColors();
  const today = localDateText(new Date());
  const model = useMemo(() => buildCalendar(data, today), [data, today]);
  const [page, setPage] = useState<Page | null>(null);
  const [chooser, choose] = useState<string>();
  const [location, locate] = useState<{ date: string }>();
  const goBack = useCallback(() => setPage(null), []);
  const open = useCallback((item: Session, exercise?: string) => {
    choose(undefined);
    setPage({ type: 'detail', exercise, sessionId: item.id });
  }, []);
  const calendar = useMemo(() => project(model, data.plans, today, open, choose), [model, data.plans, today, open]);
  useFocusEffect(useCallback(() => {
    if (!page) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => subscription.remove();
  }, [page, goBack]));
  const session = page?.type === 'detail' && model.sessions.find(item => item.id === page.sessionId);
  const detail = session && model.days.get(session.date);
  if (page?.type === 'detail' && !detail) setPage(null);
  const options = chooser && model.days.get(chooser);
  return <View style={styles.fill}>
    <View style={styles.fill} importantForAccessibility={page ? 'no-hide-descendants' : 'auto'}>
      <WorkoutCalendar {...calendar} storageKey={'history.coached.mode.' + studentId} today={today} onBack={onBack} location={location}
        renderRight={month => <Pressable testID="calendar-stats" accessibilityRole="button" accessibilityLabel={t('student.calendar.stats')}
          onPress={() => setPage({ type: 'stats', month })}
          style={[styles.row, { gap: 6, paddingHorizontal: 14, minHeight: 42, borderWidth: 1.3, borderRadius: 22,
            borderColor: colors.gold500, backgroundColor: colors.softGoldButton }]}>
          <Feather name="bar-chart" size={18} color={colors.finishInk} />
          <Text style={{ ...font.body(15.5, 'semibold'), color: colors.finishInk }}>{t('student.calendar.stats')}</Text>
        </Pressable>}
        renderList={(date, select) => <CalendarList studentId={studentId} date={date} day={model.days.get(date)} open={open} select={select} />}
        emptyState={model.sessions.length ? undefined : <View style={[styles.row, { padding: 16, gap: 12, backgroundColor: colors.surfaceCard,
          borderRadius: 16, elevation: 4 }]}>
          <View style={[styles.center, { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.softGoldButton }]}>
            <Feather name="calendar" size={19} color={colors.goldText} />
          </View>
          <Text style={{ flexShrink: 1, ...font.body(16, 'semibold'), color: colors.textPrimary }}>{t('student.e1rmSourceHistoryEmpty')}</Text>
        </View>} />
    </View>
    {options && <SessionChooser date={chooser} day={options} open={open} close={() => choose(undefined)} />}
    {page && <View style={StyleSheet.absoluteFill}>
      {page.type === 'detail' && detail && <CalendarDetails studentId={studentId} sessions={[...detail.sessions, ...detail.moved]}
        initial={page} onBack={goBack} locate={date => { locate({ date }); goBack(); }} />}
      {page.type === 'stats' && <CalendarStatistics studentId={studentId} model={model} data={data}
        date={page.month + '-01'} scope="month" today={today} onBack={goBack} />}
    </View>}
  </View>;
}
