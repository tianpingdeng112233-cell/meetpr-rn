import { videoReps } from '@/domain/plan/failure-reps';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Screen, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { wrapSummaryLoad } from '@/features/training/exercise-summary';
import { CompletedSetVideo, CompletedVideoReplayProvider } from '@/features/training/video-upload/CompletedVideoReplay';
import { VideoFailureSummary } from '@/features/training/video-upload/VideoFailureSummary';
import { t } from '@/i18n';
import { useUnboundShell } from '@/navigation/unbound-shell';
import type { CalendarExercise, CalendarSet, Session } from './calendar-model';
import { dateName, Label, Marker, numberText, PageBar, StatusLabel, styles, weekdayName } from './CalendarControls';

export function badge(row: CalendarSet, name: string) {
  return { exerciseName: name, setOrdinal: (row.log?.set_index ?? 0) + 1,
    weightKg: row.log?.weight_kg == null ? null : Number(row.log.weight_kg), ...videoReps(!!row.failure, row.log?.reps),
    rpe: row.log?.rpe == null ? null : Number(row.log.rpe) };
}

type DetailsProps = {
  studentId: string; sessions: Session[]; initial: { exercise?: string; sessionId?: string };
  onBack: () => void; locate: (date: string) => void;
};
export function CalendarDetails({ studentId, sessions, initial, onBack, locate }: DetailsProps) {
  const colors = useColors();
  const shell = useUnboundShell();
  const [selected, setSelected] = useState(initial.sessionId);
  const [expanded, setExpanded] = useState(initial.exercise);
  const item = sessions.find(session => session.id === selected) ?? sessions[0];
  const planned = item.status === 'pending';
  const position = /^W(\d+)D(\d+)$/.exec(item.code);
  const metrics = [
    [t(planned ? 'student.calendar.setCount' : 'student.calendar.doneSets'),
      planned ? item.setCount : item.completedSets, planned ? t('student.calendar.setUnits') : ' / ' + item.setCount],
    [t(planned ? 'student.calendar.plannedVolume' : 'student.calendar.volume'),
      numberText(planned ? item.plannedVolume : item.volume), ' kg'],
    [t(planned ? 'student.calendar.repsCount' : item.status === 'active' ? 'student.calendar.elapsed' : 'student.calendar.duration'),
      planned ? item.plannedReps : item.minutes ?? '—', planned ? t('student.calendar.repUnits') : item.minutes ? t('student.calendar.units') : ''],
  ];
  return <CompletedVideoReplayProvider studentId={studentId}>
    <Screen style={{ backgroundColor: colors.surfaceCard }}>
      <PageBar title={t('student.calendar.detail')} onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 8 }} showsVerticalScrollIndicator={false}>
        {sessions.length > 1 && <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
          {sessions.map(session => <Pressable key={session.id} testID={'calendar-session-' + session.id} accessibilityRole="button" accessibilityState={{ selected: item === session }}
            style={[styles.row, { gap: 5, paddingHorizontal: 13, minHeight: 40, borderRadius: 22,
              backgroundColor: item === session ? colors.borderDefault : colors.surfaceKey }]}
            onPress={() => { setSelected(session.id); setExpanded(undefined); }}>
            <Marker status={session.status} /><Label>{dateName(session.date)} {session.code} {session.exercises[0]?.name}</Label>
          </Pressable>)}
        </ScrollView>}
        <View style={styles.between}>
          <View style={[styles.row, { gap: 9 }]}>
            <Label strong size={25}>{dateName(item.date)}</Label>
            <Label strong size={17}>{weekdayName((new Date(item.date).getUTCDay() + 6) % 7)}</Label>
          </View>
          <StatusLabel extended status={item.status} />
        </View>
        <Label muted size={13}>{[position && t('student.calendar.training', [position[1], position[2]]),
          t('student.calendar.exerciseCount', [item.exercises.length])].filter(Boolean).join('  ·  ')}</Label>
        {item.planned !== item.date && <Pressable accessibilityRole="button" onPress={() => locate(item.planned)}
          style={[styles.row, { minHeight: 34, gap: 5 }]}>
          <MaterialCommunityIcons name="arrow-top-right" color={colors.textSecondary} size={17} />
          <Label muted>{t('student.calendar.originally', [dateName(item.planned)])}</Label>
          <MaterialCommunityIcons name="chevron-right" size={17} color={colors.textSecondary} />
        </Pressable>}
        <View style={[styles.between, { marginTop: 9, paddingBottom: 17, borderBottomWidth: 1, borderColor: colors.borderDefault }]}>
          {metrics.map(([title, value, suffix], index) => <View key={title} style={{ flex: index === 1 ? 1.35 : 1, gap: 5,
            alignItems: index === 2 ? 'flex-end' : 'flex-start' }}>
            <Label muted size={12}>{title}</Label>
            <Label strong size={22}>{value}<Label size={12}>{suffix}</Label></Label>
          </View>)}
        </View>
        {!shell && <VideoFailureSummary history studentId={studentId}
          sets={item.exercises.flatMap(exercise => exercise.sets.flatMap(row => row.log ?
            [{ stableSetId: row.stableId, setLogId: row.log.id, badge: badge(row, exercise.name) }] : []))} />}
        <ExerciseRow />
        {item.exercises.map(exercise => {
          const open = expanded === exercise.id;
          return <View key={exercise.id} style={{ backgroundColor: open ? colors.surfaceKey : undefined, borderRadius: 24 }}>
            <Pressable testID={'detail-' + exercise.id} accessibilityRole="button" accessibilityState={{ expanded: open }}
              onPress={() => setExpanded(open ? undefined : exercise.id)}>
              <ExerciseRow exercise={exercise} expanded={open} />
            </Pressable>
            {open && <View style={{ paddingHorizontal: 12, paddingBottom: 6 }}>
              <SetRow mixed={exercise.sets.some(row => row.effort.startsWith('RIR '))} />
              {exercise.sets.map((row, index) => <SetRow key={row.stableId} row={row} name={exercise.name} ordinal={index + 1} planned={planned} />)}
              {exercise.notes.map(note => <Label key={note} muted lines={0} size={13} style={{ paddingVertical: 5 }}>{note}</Label>)}
            </View>}
          </View>;
        })}
      </ScrollView>
    </Screen>
  </CompletedVideoReplayProvider>;
}

function ExerciseRow({ exercise, expanded }: { exercise?: CalendarExercise; expanded?: boolean }) {
  const colors = useColors();
  const total = exercise?.sets.length ?? 0;
  const imported = exercise?.sets.every(row => row.status === 'imported');
  const done = exercise?.sets.filter(row => row.status === 'complete').length ?? 0;
  const started = exercise?.sets.some(row => row.log);
  const size = exercise ? 14 : 12;
  return <View style={[styles.row, { minHeight: exercise ? 48 : 22, borderRadius: 24, paddingHorizontal: 14, paddingVertical: exercise ? 8 : 1,
    backgroundColor: !exercise ? undefined : expanded ? colors.borderDefault : colors.surfaceRaised }]}>
    <View style={styles.fill}>
      <Label strong={Boolean(exercise)} muted={!exercise} size={size} lines={exercise ? 2 : 1}>{exercise?.name ?? t('student.calendar.exercise')}</Label>
      {exercise?.added && <Label muted size={10}>{t('student.added.added')}</Label>}
    </View>
    <View style={{ width: '36%' }}>
      {(exercise?.summary ?? [{ reps: t('student.calendar.reps'), weight: t('student.calendar.kg') }]).map((segment, i) =>
        <View key={i} style={styles.row}>
          <Label size={size} muted style={[styles.middle, styles.fill]} lines={2}>{segment.reps}</Label>
          {segment.weight.includes(t('loadTypes.bodyweight'))
            ? <View accessible accessibilityLabel={segment.weight} style={styles.fill}>
              <Label size={size} strong style={styles.middle} lines={0}>{wrapSummaryLoad(segment.weight)}</Label>
            </View>
            : <Label size={size} strong={Boolean(exercise)} muted={!exercise} style={[styles.middle, styles.fill]} lines={2}>{segment.weight}</Label>}
        </View>)}
    </View>
    <View style={[styles.center, { width: '16%' }]}>
      {!exercise ? <Label muted size={12}>{t('student.calendar.done')}</Label>
        : total && imported ? <Label muted size={12}>{t('student.calendar.imported')}</Label>
        : total && done === total ? <Marker status="complete" size={16} /> : started
          ? <View style={[styles.row, { gap: 3 }]}><Marker status="active" size={11} /><Label size={12}>{done}/{total}</Label></View>
          : <Label muted>—</Label>}
    </View>
    <View style={{ width: 16 }}>{exercise && <MaterialCommunityIcons color={colors.textSecondary} size={17}
      name={expanded ? 'chevron-up' : 'chevron-down'} />}</View>
  </View>;
}

function SetRow({ row, ordinal, name, planned, mixed }: {
  row?: CalendarSet; ordinal?: number; name?: string; planned?: boolean; mixed?: boolean;
}) {
  const colors = useColors();
  const color = row?.status === 'missed' ? colors.danger : row ? colors.textPrimary : colors.textTertiary;
  const size = row ? 14 : 12;
  const log = row?.log;
  return <View style={[styles.row, { minHeight: row ? 40 : 30, borderTopWidth: row ? 0.65 : 0, borderColor: colors.borderDefault }]}>
    <View style={[styles.row, { width: '18%' }]}>
      <View style={{ minWidth: 20, alignItems: 'center' }}>
        <Label muted size={12}>{ordinal ?? t('student.calendar.set')}</Label>
        {row?.extra && <Label muted size={9}>{t('student.added.extra')}</Label>}
      </View>
      {log && row && <CompletedSetVideo compact setLogId={log.id} readyVideoId={row.log?.ready_video_id} stableSetId={row.stableId} badge={badge(row, name ?? '')} />}
    </View>
    <View style={[styles.center, { width: '25%' }]}>
      <Label strong={Boolean(row)} size={size} muted={!row}>{row?.weight ?? t('student.calendar.kg')}</Label>
      {log && row?.target && row.weight !== row.target && <Label muted size={10}>{t('student.calendar.target', [row.target])}</Label>}
    </View>
    <Label size={size} style={[styles.middle, { width: '18%', color }]}>{row?.reps ?? t('student.calendar.count')}</Label>
    <View style={[styles.center, { width: '19%' }]}>
      <Label muted={!row} size={size}>{row?.effort ?? (mixed ? 'RPE / RIR' : 'RPE')}</Label>
      {row?.originalRpe && <Label muted size={10}>RPE {row.originalRpe}</Label>}
    </View>
    <View style={[styles.center, styles.fill]}>
      {row?.status === 'complete' ? <MaterialCommunityIcons name="check" size={17} color={colors.success} /> :
        <Label size={12} style={{ color }}>{t(!row ? 'student.calendar.state' :
          row.status === 'imported' ? 'student.calendar.imported' :
          row.status === 'missed' ? 'student.calendar.missed' : row.status === 'filled' ? 'student.calendar.filled' :
            planned ? 'student.calendar.planned' : 'student.calendar.pending')}</Label>}
    </View>
  </View>;
}
