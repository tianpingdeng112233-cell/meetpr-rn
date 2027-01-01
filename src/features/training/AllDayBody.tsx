import { isFailureSet, recordedReps, videoReps } from '@/domain/plan/failure-reps';
import { useStudentHidden } from '@/navigation/student-visibility';
import { TrainingAddButton } from './TrainingAddButton';
import { hasLiveWeight } from './suggestion-gating';
import { allowsHistoricalWeight } from './accessory-history-weight';
import { EffortHelpButton } from './EffortHelpButton';
import { prescriptionDifferences } from '@/domain/plan/prescription-result';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, BackHandler, Easing, Text, useWindowDimensions, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AddedSetSwipeRow, type AddedSetSwipeOffer } from './AddedSetSwipeRow';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { font, spacing, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { NumberPad, type NumberPadHandle } from '@/design/NumberPad';
import { accessoryValue, settledAccessoryText, type NumberPadField } from '@/design/number-pad';
import { t } from '@/i18n';
import { TempoRow, trainingTempo } from './TempoRow';
import { useReducedMotion } from '@/design/useReducedMotion';
import { exerciseBarRatio, needsSetResult, setProgress } from './exercise-progress';
import type { PlanExercise } from '@/api/domains/plans';
import { decodePrescription, effectiveLoadMode, prescriptionNote, targetIntensityText, type Prescription } from '@/domain/plan/prescription';
import { rowContext, type TrainingActions } from './training-actions';
import type { SuggestedWeightRange } from '@/domain/e1rm/suggested-weight-range';
import type { AllDaySheet } from './all-day-sheet';
import type { WorkoutSetDraft } from './model';
import { VideoAttachmentControls } from './video-upload/VideoAttachmentControls';
import { CompletedSetVideo, CompletedVideoGroup, CompletedVideoReplayProvider } from './video-upload/CompletedVideoReplay';
import { allDayLogRequest, emptyFailureExtra } from './all-day-sheet';
import { extraSetsUseBodyweight, summarizeExercise, wrapSummaryLoad, type ExerciseSummaryActual } from './exercise-summary';
import { workoutCoachNotes } from './coach-notes';
import { metricDisplay, metricStored, POUNDS_PER_KG } from '@/domain/measurement';

import { FailureCaret, FailurePill, FailureReps } from './FailureReps';

const cell = { height: spacing.xxl, justifyContent: 'center' } as const;
const singleLine = { numberOfLines: 1, adjustsFontSizeToFit: true };
const leadingCell = { ...cell, width: spacing.xxl, alignItems: 'center' } as const;

function isBodyweightRow(row: WorkoutSetDraft) {
  if (row.kind === 'extra') return extraSetsUseBodyweight(row.exercise.sets);
  return !row.kind && row.planSet.set_type !== 'warmup' && effectiveLoadMode(row.planSet) === 'bodyweight';
}

function displayWeight(text: string, unit: 'kg' | 'lb') {
  return text && unit === 'lb' ? metricDisplay(text, POUNDS_PER_KG) || '0' : text;
}

function weightTitle(row: WorkoutSetDraft, unit: 'kg' | 'lb') {
  return t(isBodyweightRow(row) ? 'loadTypes.extraWeight' : 'training.allDay.weightUnit', [unit]);
}

function setTarget(p: Prescription, unit: 'kg' | 'lb') {
  const weight = (kg: number) => displayWeight(String(kg), unit);
  const intensity = targetIntensityText(p);
  if (p.loadMode === 'bodyweight') return [t('loadTypes.bodyweight'), intensity].filter(Boolean).join(' · ');
  if (!intensity) return '';
  if (p.weightRange) return `${weight(p.weightRange.low)}–${weight(p.weightRange.high)} ${unit} · ${intensity}`;
  if (p.weightKg != null && p.intensity?.kind === 'pct') return `${weight(p.weightKg)} ${unit} · ${intensity}`;
  return '';
}

function ExerciseBar({ exerciseId, current, done, ratio }: {
  exerciseId: string; current: boolean; done: boolean; ratio: number;
}) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [value] = useState(() => new Animated.Value(ratio));
  useEffect(() => {
    if (reduced) { value.setValue(ratio); return; }
    const motion = Animated.timing(value, { toValue: ratio, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    motion.start();
    return () => motion.stop();
  }, [value, ratio, reduced]);
  return <View testID={`exercise-bar-${exerciseId}`} accessible={false} importantForAccessibility="no-hide-descendants"
    style={{ width: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: current ? colors.exerciseTrack : colors.textGhost }}>
    {/* GradientFill keeps the first height it draws, so a growing fill needs the platform gradient. */}
    <Animated.View testID={`exercise-fill-${exerciseId}`} style={{ position: 'absolute', top: 0, left: 0, right: 0,
      height: reduced ? `${ratio * 100}%` : value.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
      borderRadius: 2, backgroundColor: done ? colors.success : undefined,
      experimental_backgroundImage: done ? undefined : `linear-gradient(to bottom, ${colors.exerciseStart}, ${colors.exerciseEnd})` }} />
  </View>;
}

const CHECK_SIZE = 48;

/** A coach badge beside the note. It stands out in a quiet block while open, and stays plain when folded or done. */
function CoachNote({ note, look, testID }: { note: string; look: 'folded' | 'open' | 'done'; testID: string }) {
  const colors = useColors();
  const open = look === 'open';
  return <View accessible={look !== 'folded'} testID={testID} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8,
    ...(open ? { marginTop: 2, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: colors.coachNoteBase } : { marginVertical: 4 }) }}>
    <View style={{ marginTop: 2, minHeight: 18, paddingHorizontal: 6, borderRadius: 5, justifyContent: 'center', backgroundColor: open ? colors.noteBadge : colors.setCameraBackground }}>
      <Text style={{ ...font.body(11, 'semibold'), color: open ? colors.noteBadgeText : colors.textMuted }}>{t('training.allDay.coach')}</Text>
    </View>
    <Text style={{ flex: 1, ...(open ? font.body(14, 'medium') : font.body(14)), lineHeight: 22, color: open ? colors.textPrimary : colors.textMuted }}>{note}</Text>
  </View>;
}

function SuggestedFields({ row, range, unit, editing, edit, prescription }: {
  row: WorkoutSetDraft; range: SuggestedWeightRange; unit: 'kg' | 'lb'; prescription: Prescription;
  editing: ReturnType<typeof useAllDayEditor>['editing']; edit: ReturnType<typeof useAllDayEditor>['edit'];
}) {
  const colors = useColors();
  const target = targetIntensityText(prescription, true);
  const effort = row.effortKind === 'rir' && row.rpeText ? 'rir' : 'rpe';
  const weight = editing?.weightInput ?? displayWeight(row.weightText, unit);
  const label = t(unit === 'kg' ? 'training.allDay.suggestedKg' : 'training.allDay.suggestedLb', [range.low, range.high]);
  const fields = [
    { field: 'weight', flex: 109, value: weight, placeholder: `${range.low}–${range.high} ${unit}`,
      title: weight ? t('training.allDay.weightUnit', [unit]) : t('training.allDay.suggestedRpe', [target]) },
    { field: 'reps', flex: 46, value: row.repsText, placeholder: '', title: t('student.accessory.pad.reps') },
    { field: effort, flex: 52, value: row.rpeText, placeholder: prescription.intensity?.kind === 'rpeRange' ? target : '', title: effort.toUpperCase() },
  ] as const;
  return <View style={{ flex: 1, flexDirection: 'row', paddingTop: 8, paddingBottom: 1, gap: 6 }}>
    {fields.map(({ field, flex, value, placeholder, title }) => {
      const suggested = field === 'weight' && !value;
      const focused = editing?.field === field;
      const caret = focused ? <View style={{ width: 1.5, height: 18, backgroundColor: colors.gold500 }} /> : null;
      return <View key={field} style={{ flex, minWidth: 48, paddingBottom: 7 }}>
        <View style={{ height: 19, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text {...singleLine} style={{ ...font.body(11, suggested ? 'semibold' : 'regular'), flexShrink: 1,
            color: suggested ? colors.goldText : colors.textMuted }}>{title}</Text>
          {field === effort ? <EffortHelpButton kind={effort} inline /> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={suggested ? label : field}
          accessibilityValue={value ? { text: value } : undefined} onPress={() => edit(row, field)}
          style={{ height: 48, justifyContent: 'center', marginVertical: -6.5 }}>
          <View style={{ height: 35, borderRadius: 8, borderWidth: focused ? 1.5 : 1,
            borderColor: focused ? colors.gold500 : colors.borderDefault, outlineWidth: focused ? 2 : 0,
            outlineColor: colors.goldSoft, backgroundColor: colors.bgBase, flexDirection: 'row',
            alignItems: 'center', paddingHorizontal: value ? 7 : 4 }}>
            {!value && caret}
            <Text {...singleLine} style={{ ...(value ? font.mono(15, 'semibold') : font.body(field === 'rpe' ? 11.5 : 12.5)),
              flexShrink: 1, color: value ? colors.textPrimary : colors.textMuted }}>{value || placeholder}</Text>
            {value ? caret : null}
          </View>
        </Pressable>
      </View>;
    })}
  </View>;
}

export function allDayVideoBadge(row: WorkoutSetDraft, exerciseName: string) {
  return {
    exerciseName, setOrdinal: row.setIndex + 1,
    weightKg: row.weightText ? Number(row.weightText) : null,
    ...videoReps(isFailureSet(row.planSet), row.repsText ? Number(row.repsText) : null),
    rpe: row.effortKind !== 'rir' && row.rpeText ? Number(row.rpeText) : null,
  };
}

export function AllDayBody({ skipActions, skipped, declined, speedSetFor, warmupEntry, titleRef, keepNoteOpen, swipeOffer, onVideoActivity, onReplay, sheet, editable, completed, hasOpenSets, canEditRow = () => editable, studentId, title, exerciseName, allowsRIR, onSave, onResult, onToggle, onExpand, onNote, noteEntry, measureNoteEntries, onAddWarmup, onAddSet, onRemoveSet, onAddExercise, onRemoveExercise, ensureSetLog, editor, onEffortChoice, unit = 'kg' }: {
  speedSetFor?: (row: WorkoutSetDraft) => import('./vbt/storage').SpeedSet | undefined;
  skipActions?: ReactNode;
  skipped?: boolean;
  declined?: boolean;
  warmupEntry?: ReactNode;
  titleRef?: (id: string, view: View | null) => void;
  keepNoteOpen?: string;
  swipeOffer?: AddedSetSwipeOffer | null;
  onReplay?: (row: WorkoutSetDraft) => void;
  onVideoActivity?: (stableSetId: string, active: boolean) => void;
  onEffortChoice?: (row: WorkoutSetDraft) => void;
  unit?: 'kg' | 'lb'; onExpand: (id: string) => void;
  sheet: AllDaySheet; editable: boolean; completed?: boolean; hasOpenSets?: boolean; canEditRow?: (row: WorkoutSetDraft) => boolean; studentId: string; title: string;
  exerciseName: (id: string) => string; allowsRIR: (id: string) => boolean;
  onResult: (row: WorkoutSetDraft, reject?: () => void, tappedAt?: number) => void;
  onSave: (row: WorkoutSetDraft) => void; onToggle: (id: string) => void; onNote?: (row: WorkoutSetDraft) => void;
  noteEntry?: (row:WorkoutSetDraft,entry:View|null) => void; measureNoteEntries?: () => void;
  onAddWarmup?: (exercise: PlanExercise) => void;
  onAddSet: (exercise: PlanExercise) => void; onRemoveSet: (row: WorkoutSetDraft) => void;
  onAddExercise: () => void; onRemoveExercise: (exercise: PlanExercise) => void;
  ensureSetLog: (row: WorkoutSetDraft) => Promise<string>;
  editor: ReturnType<typeof useAllDayEditor>;
}) {
  const colors = useColors();
  const narrow = useWindowDimensions().width <= 380;
  const { editing, edit, pad, rowViews } = editor;
  // Late metadata may update the next expansion, never replace a visible ordinary row under the finger.
  // Recording or correcting a set is the athlete's own change, so hints may return with it.
  const expandedExercise = sheet.exercises.find(block => !block.collapsed);
  const settled = sheet.exercises.flatMap(block => block.rows).filter(row => row.status !== 'pending')
    .map(row => [row.stableSetId, row.status, row.weightText, row.repsText, row.rpeText].join()).join(';');
  const [fallback, setFallback] = useState<{ id: string; settled: string }>();
  const fallbackExercise = fallback?.settled === settled ? fallback.id : undefined;
  if (!fallbackExercise || fallbackExercise !== expandedExercise?.exercise.id) {
    const timedOut = !sheet.waitingForRanges && expandedExercise?.rows.some(row =>
      sheet.pendingRanges?.has(row.stableSetId) && !sheet.ranges?.has(row.stableSetId));
    if (fallback || timedOut) setFallback(timedOut ? { id: expandedExercise!.exercise.id, settled } : undefined);
  }
  const count = sheet.exercises.reduce((n, block) => n + block.rows.filter(row => row.kind !== 'warmup' && !emptyFailureExtra(row)).length, 0);
  const body = <>
    {skipActions ? <>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, minHeight: 44 }}>
        <Text style={{ ...font.body(16, 'semibold'), color: colors.textPrimary, marginRight: 'auto' }}>{t('training.allDay.summary', [title, sheet.exercises.length])}</Text>
        {skipActions}
      </View>
      {declined && <CoachNote testID="skip-declined" note={t('daySkip.declined')} look="open" />}
      {!skipped && warmupEntry}
    </> : warmupEntry ?? <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
      <Text style={{ ...font.body(15, 'semibold'), color: colors.textPrimary }}>{t('training.allDay.summary', [title, sheet.exercises.length])}</Text>
      {!editable && <Text style={{ ...font.body(12), color: colors.textMuted, flexShrink: 1 }}>{t('training.allDay.setCount', [count])}</Text>}
    </View>}
    <View testID="all-day-exercises" pointerEvents={skipped ? 'none' : 'auto'}
      importantForAccessibility={skipped ? 'no-hide-descendants' : 'auto'} style={{ gap: 22, opacity: skipped ? 0.42 : 1 }}>
    {sheet.exercises.map(block => {
      const name = exerciseName(block.exercise.exercise_id);
      const done = block.node === 'complete';
      const expanded = !block.collapsed;
      const current = block.node === 'current';
      const progress = setProgress(block.rows);
      const showCount = !block.exercise.id.startsWith('added:');
      const added = block.rows[0]?.kind === 'added';
      const tempo = added ? null : trainingTempo(block.exercise);
      const highlighted = expanded && (!done || keepNoteOpen === block.exercise.id);
      // Athletes missed notes hidden inside a collapsed exercise.
      const notes = workoutCoachNotes(null, block.exercise.notes).exerciseNote;
      const note = (look: 'folded' | 'open' | 'done') => notes
        ? <CoachNote testID={`all-day-note-${block.exercise.id}`} note={notes} look={look} /> : null;
      const title = showCount ? t('training.finish.progress', [name, progress.done, progress.total]) : name;
      const canCheck = completed ? hasOpenSets && block.rows.some(row => needsSetResult(row) && canEditRow(row)) : editable;
      const showCheck = editable || Boolean(hasOpenSets && (done || canCheck));
      const checkInset = showCheck ? CHECK_SIZE : 0;
      // Header padding, gap and the first tempo/note margin add 17. Clear the whole check target.
      const clearsCheck = showCheck && (tempo || (notes && !expanded)) ? { minHeight: CHECK_SIZE - 17, alignContent: 'center' as const } : null;
      const workingRows = block.rows.filter(row => row.kind !== 'warmup');
      const warmups = block.rows.filter(row => row.kind === 'warmup');
      const summary = summarizeExercise(block.exercise.sets,
        workingRows.filter(row => !emptyFailureExtra(row)).flatMap<ExerciseSummaryActual>(row => row.sourceLog ? [row.sourceLog] : row.kind && (row.weightText || row.repsText || row.rpeText) ? [allDayLogRequest(row)] : []),
        workingRows.filter(row => (!row.sourceLog || hasLiveWeight(row)) && row.weightText).map(row => ({ plan_set_id: row.planSet.id, weight_kg: row.weightText })),
        { unit, alignRangeSets: true, effortKinds: Object.fromEntries(workingRows.map(row => [row.setIndex, row.effortKind ?? 'rpe'])), labels: { bodyweight: t('loadTypes.bodyweight'), freeWeight: t('training.allDay.freeWeight'), topSet: t('training.allDay.topSet'), unrecorded: t('training.allDay.unrecorded') } });
      const spokenLoads = !expanded && summary.some(segment => segment.load.includes(t('loadTypes.bodyweight')))
        ? summary.map(segment => segment.load).join(', ') : '';
      const hasPill = summary.some(segment => segment.failureCount);
      const repsColumn = hasPill ? { width: 72 } : { flexBasis: 0, flexGrow: 0.87, minWidth: 0 };
      const spokenReps = !expanded && hasPill ? summary.map(segment => segment.setsReps).join(', ') : '';
      const label = [title, tempo?.spoken, notes && !expanded && t('training.allDay.coachNote', [notes]), spokenReps, spokenLoads].filter(Boolean).join('. ');
      const toggleExpanded = () => {
        const switchingWithHints = editing && (sheet.ranges?.has(editing.row.stableSetId) ||
          block.rows.some(row => sheet.ranges?.has(row.stableSetId)));
        if (expanded || switchingWithHints || editing?.automatic) pad.current?.dismiss();
        onExpand(block.exercise.id);
      };
      const content = <View key={block.exercise.id} style={{ flexDirection: 'row', gap: 13 }}>
        <ExerciseBar exerciseId={block.exercise.id} current={current} done={done}
          ratio={exerciseBarRatio(progress, done, showCheck)} />
        <View style={{ flex: 1 }}>
          <View>
            <Pressable onTouchEnd={event => event.stopPropagation()} testID={`all-day-exercise-${block.exercise.id}`}
              accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }} onPress={toggleExpanded}
              style={{ minHeight: 48, justifyContent: 'center', gap: 5, paddingVertical: 8 }}>
              <View ref={view => titleRef?.(block.exercise.id, view)} testID={`all-day-title-${block.exercise.id}`} style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, paddingRight: checkInset, ...clearsCheck }}>
                {!block.repeatName && <Text testID={`all-day-name-${block.exercise.id}`}
                  style={{ ...font.body(18, 'bold'), maxWidth: '100%', color: done ? colors.textSecondary : colors.textPrimary }}>{name}{added ? ` · ${t('student.added.added')}` : ''}</Text>}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {showCount && <Text style={{ ...font.mono(12), color: current ? colors.goldText : colors.textMuted }}>{`${progress.done}/${progress.total}`}</Text>}
                  <MaterialCommunityIcons name={expanded ? 'chevron-up' : 'chevron-down'} size={14} color={colors.textMuted} />
                </View>
              </View>
              {tempo ? <TempoRow tempo={tempo} open={highlighted} /> : null}
              {!expanded && note('folded')}
              {!expanded && <View style={{ gap: 4, paddingRight: checkInset }}>
                {summary.map((segment, index) => <View key={index} testID={`all-day-summary-${block.exercise.id}-${index}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 4 }}>
                  {segment.failureCount ?
                  <View testID={`all-day-reps-${block.exercise.id}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', ...repsColumn }}>
                    <Text maxFontSizeMultiplier={1.2} style={{ ...font.body(13), color: colors.textPrimary }}>{segment.failureCount}×</Text>
                    <FailurePill />
                  </View> : <View style={repsColumn}>
                    <Text testID={`all-day-reps-${block.exercise.id}-${index}`} style={{ ...font.body(13), fontVariant: ['tabular-nums'], color: segment.short ? colors.danger : segment.repsChanged ? colors.goldText : colors.textPrimary }}>{segment.setsReps}</Text>
                  </View>}
                  <View style={{ flexBasis: 0, flexGrow: 1.79, minWidth: 0 }}>
                    <Text testID={`all-day-load-${block.exercise.id}-${index}`} style={{ ...font.body(13), fontVariant: ['tabular-nums'], color: colors.textPrimary }}>{segment.loadParts.map((part, partIndex) => <Text key={partIndex} style={{ color: part.changed ? colors.goldText : colors.textPrimary }}>{wrapSummaryLoad(part.text).replace(/ \/ /g, '/')}</Text>)}</Text>
                  </View>
                  <View style={{ flexBasis: 0, flexGrow: 1.34, minWidth: 0 }}>
                    <Text testID={`all-day-effort-${block.exercise.id}-${index}`} style={{ ...font.body(13), fontVariant: ['tabular-nums'], color: colors.goldText }}>{(segment.effort === '—' ? 'RPE —' : segment.effort).replace(/\s*\/\s*/g, '/').replace(/(RIR|RPE) /g, '$1\u00a0')}</Text>
                  </View>
                </View>)}
              </View>}
            </Pressable>
            {showCheck && <Pressable disabled={!canCheck && !done} testID={`all-day-check-${block.exercise.id}`} accessibilityRole="checkbox"
              accessibilityLabel={t(done ? 'training.allDay.expand' : 'training.allDay.completeExercise')} accessibilityState={{ checked: done }}
              onPress={() => { pad.current?.dismiss(); onToggle(block.exercise.id); }}
              style={{ position: 'absolute', right: 0, top: 0, width: CHECK_SIZE, height: CHECK_SIZE, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, borderColor: done ? colors.success : colors.textSecondary,
                backgroundColor: done ? colors.success : undefined, alignItems: 'center', justifyContent: 'center' }}>
                {done && <MaterialCommunityIcons name="check" size={17} color={colors.inkOnCTAFill} />}
              </View>
            </Pressable>}
          </View>
          {expanded ? <>
            {note(highlighted ? 'open' : 'done')}
            {editable && added ? <Pressable style={{ minHeight: 48, justifyContent: 'center' }} onPress={() => onRemoveExercise(block.exercise)}><Text style={{ color: colors.danger }}>{t('student.added.remove')}</Text></Pressable> : null}
            {editable && !block.exercise.id.startsWith('added:') ? <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <TrainingAddButton kind="warmup" disabled={warmups.length >= 5} onPress={() => onAddWarmup?.(block.exercise)} />
              {onNote && block.rows[0] ? <Pressable accessibilityRole="button" ref={entry=>noteEntry?.(block.rows[0],entry)} onLayout={measureNoteEntries} accessibilityLabel={t('training.allDay.note', [name])} onPress={() => onNote(block.rows[0])} style={{ alignItems: 'center', justifyContent: 'center', minWidth: 48, minHeight: 48 }}><MaterialCommunityIcons name="message-outline" size={16} color={colors.textSecondary} /></Pressable> : null}
            </View> : null}
            <GestureHandlerRootView style={{}}>
            <View style={{ borderRadius: 12, backgroundColor: colors.surfaceCard, overflow: 'hidden' }}>
              {block.rows.map(row => {
                if (sheet.waitingForRanges && sheet.pendingRanges?.has(row.stableSetId)) return null;
                const warmup = row.kind === 'warmup';
                const ordinal = (warmup ? warmups : workingRows).findIndex(item => item.stableSetId === row.stableSetId) + 1;
                const writable = canEditRow(row);
                const active = writable && editing?.row.stableSetId === row.stableSetId;
                const studentRow = row.kind === 'extra' || warmup || (row.kind === 'added' && row.setIndex > 0);
                const removable = editable && !active && studentRow;
                const display = active ? editing.row : row;
                const range = writable && row.status === 'pending' && block.exercise.id !== fallbackExercise ? sheet.ranges?.get(row.stableSetId) : undefined;
                const badge = allDayVideoBadge(display, name);
                const historyPrefill = Boolean(display.weightPrefilledFromHistory && !row.sourceLog);
                const prescription = decodePrescription(row.planSet);
                const bodyweight = isBodyweightRow(row);
                const added = bodyweight && Number(display.weightText) > 0 ? displayWeight(display.weightText, unit) : '';
                const weightInput = active ? editing.weightInput ?? (bodyweight ? added : displayWeight(display.weightText, unit)) : '';
                const weightLabel = bodyweight
                  ? added ? t(unit === 'kg' ? 'loadTypes.bodyweightKg' : 'loadTypes.bodyweightLb', [added])
                    : t(writable ? 'loadTypes.addWeight' : 'loadTypes.bodyweight')
                  : t(warmup ? 'training.warmup.set' : 'training.allDay.editSet', [ordinal]);
                const effortTarget = bodyweight && row.status === 'pending' && !display.rpeText ? targetIntensityText(prescription) : '';
                let waitingLoad = null;
                if (!display.weightText && row.status === 'pending') {
                  if (prescription.topSetDropKg != null) {
                    waitingLoad = prescription.reference
                      ? `−${displayWeight(String(prescription.topSetDropKg), unit)} ${unit}`
                      : t('training.allDay.topSetDrop', [prescription.topSetDropKg]);
                  } else if (prescription.reference && prescription.intensity?.kind === 'pct' && hasLiveWeight(row)) {
                    waitingLoad = `${prescription.intensity.value}%`;
                  }
                }
                const extendedHint = prescription.reference || row.planSet.pct_lift;
                const target = row.kind || bodyweight ? '' : setTarget(prescription, unit);
                const note = prescriptionNote(row.planSet);
                const percentage = !bodyweight && !waitingLoad && !target && prescription.intensity?.kind === 'pct' ? <Text style={{ ...font.body(11), color: colors.textSecondary, marginRight: 8 }}>{`${prescription.intensity.value}%`}</Text> : null;
                const failure = isFailureSet(row.planSet);
                const repsLabel = failure ? display.repsText ? t('training.failure.value', [display.repsText]) : t('training.failure.empty') : t('student.accessory.pad.reps');
                const short = !failure && !row.kind && Number(display.repsText) < prescription.reps;
                const differences = row.kind ? (display.originalWeightText != null && display.originalWeightText !== display.weightText ? { weight: display.originalWeightText, reps: null, effort: null } : null) : prescriptionDifferences(allDayLogRequest(display), row.planSet);
                const weightChanged = !bodyweight && differences?.weight != null;
                const historicalWeight = display.previousWeightKg != null && allowsHistoricalWeight(prescription);
                const textColor = (historyPrefill || (weightChanged && !historicalWeight)) ? colors.goldText : colors.textPrimary;
                const resultStatus = active && editing.automatic ? display.status : row.status;
                const resultColor = resultStatus === 'complete' ? colors.success : resultStatus === 'failed' ? colors.danger : undefined;
                const camera = warmup ? <View style={{ width: spacing.point56 }} /> : writable ? <VideoAttachmentControls speedSet={speedSetFor?.(display)} onReplay={onReplay ? () => onReplay(display) : undefined} context={rowContext(display)} onActivityChange={onVideoActivity} compact studentId={studentId} stableSetId={row.stableSetId} editable
                    badge={badge}
                    buildLogRequest={() => allDayLogRequest(display)} ensureSetLog={() => ensureSetLog(display)} /> : <CompletedSetVideo cachedVideoId={row.sourceLog?.ready_video_id} compact setLogId={row.sourceLog?.id ?? null} stableSetId={row.stableSetId}
                    badge={badge} />;
                const rowContent = <View onTouchEnd={event => event.stopPropagation()} testID={`all-day-row-${row.stableSetId}`} key={row.stableSetId} ref={view => { if (view) rowViews.current.set(row.stableSetId, view); else rowViews.current.delete(row.stableSetId); }} style={{ backgroundColor: active ? colors.goldSoft : short ? colors.dangerSoft : colors.surfaceCard }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54 }}>
                  {(!row.kind || failure) ? <Pressable accessibilityRole="button" disabled={!writable} testID={`all-day-result-${row.stableSetId}`}
                    accessibilityLabel={t(resultStatus === 'complete' ? 'training.result.markFailed' : resultStatus === 'failed' ? 'training.result.clear' : 'training.result.complete', [ordinal])}
                    onPress={() => {
                      const tappedAt = Date.now();
                      const settled = editor.close();
                      const tapped = settled?.stableSetId === row.stableSetId ? settled : row;
                      onResult(tapped, () => { if (editor.automaticRow() === row.stableSetId) editor.close(); }, tappedAt);
                      if (failure && tapped.status !== 'failed' && recordedReps(true, Number(tapped.repsText)) == null) {
                        edit({ ...tapped, repsText: '', status: tapped.status === 'pending' ? 'complete' : 'failed' }, 'reps', true);
                      }
                    }}
                    style={failure && narrow ? { ...leadingCell, width: 44 } : leadingCell}>
                    <View style={{ width: spacing.point28, height: spacing.point28, borderRadius: spacing.point14, borderWidth: 1.8,
                      borderColor: resultColor ?? colors.textGhost, backgroundColor: resultColor, alignItems: 'center', justifyContent: 'center' }}>
                      {resultStatus === 'pending'
                        ? <Text style={{ ...font.mono(12, 'semibold'), color: colors.textSecondary }}>{ordinal}</Text>
                        : <MaterialCommunityIcons name={resultStatus === 'failed' ? 'close' : 'check'} size={15} color={colors.inkOnCTAFill} />}
                    </View>
                  </Pressable> : <View style={leadingCell}>
                    <Text style={{ ...font.mono(12, 'bold'), color: colors.goldText }}>{warmup ? t('training.warmup.marker') : ordinal}</Text>
                  </View>}
                  {range ? <SuggestedFields row={display} range={range} unit={unit} prescription={prescription}
                    editing={active ? editing : null} edit={edit} /> : active ? <View style={{ flex: 1, flexDirection: 'row', padding: 8, paddingLeft: failure ? 0 : 8, gap: 8 }}>
                    {(['weight', 'reps', display.effortKind === 'rir' ? 'rir' : 'rpe'] as const).map(field => <View key={field} style={{ flex: field === 'weight' ? 1.5 : 1, minWidth: 48, gap: 4, paddingBottom: 5 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: failure ? 4 : 8, paddingVertical: 4, marginVertical: -4 }}>
                      {failure && field === 'reps' ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
                        <Text allowFontScaling={false} style={{ ...font.body(11), color: colors.textSecondary }}>{t('student.accessory.pad.reps')}</Text>
                        <FailurePill small />
                      </View> : <Pressable style={bodyweight && field === 'weight' ? { flexShrink: 1 } : undefined} disabled={field === 'weight' || field === 'reps' || !allowsRIR(row.exercise.exercise_id)} onPress={() => {
                        const switched = { ...(editor.settle() ?? display), effortKind: display.effortKind === 'rir' ? 'rpe' as const : 'rir' as const, rpeText: '' };
                        if (failure) { editor.save(switched, switched.effortKind); edit(switched, switched.effortKind); return; }
                        onEffortChoice?.(switched); onSave(switched); edit(switched, switched.effortKind);
                      }}><Text {...(failure || (bodyweight && field === 'weight') ? singleLine : {})} style={{ ...font.body(11), color: colors.textSecondary, ...(failure ? { flexShrink: 1 } : {}) }}>{field === 'weight' ? weightTitle(row, unit) : field === 'reps' ? t('student.accessory.pad.reps') : field.toUpperCase()}</Text></Pressable>}
                      {field === 'rpe' || field === 'rir' ? <EffortHelpButton kind={field} inline /> : null}
                      </View>
                      <Pressable accessibilityRole="button" accessibilityLabel={failure && field === 'reps' ? repsLabel : field} onPress={() => edit(display, field)} style={{ minHeight: 48, marginVertical: -5, justifyContent: 'center' }}>
                        <View style={{ minHeight: 38, borderRadius: 8, borderWidth: 1.5, borderColor: editing.field === field ? colors.gold500 : colors.borderDefault, outlineWidth: editing.field === field ? 2 : 0, outlineColor: colors.goldSoft, justifyContent: 'center', paddingHorizontal: 8 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                            {failure && field === 'reps' && !display.repsText ? (editing.field === 'reps' && <FailureCaret editing />)
                              : field === 'weight' && bodyweight && !weightInput
                              ? <Text {...singleLine} accessibilityLabel={t('loadTypes.bodyweight')} style={{ flexShrink: 1, ...font.body(16), color: colors.textMuted }}>{t('loadTypes.bodyweightShort')}</Text>
                              : <Text {...singleLine} style={{ flexShrink: 1, ...font.mono(16), color: field === 'weight' && historyPrefill ? colors.goldText : colors.textPrimary }}>{(field === 'weight' ? weightInput : field === 'reps' ? display.repsText : display.rpeText) || '—'}</Text>}
                            {field === 'weight' && historyPrefill ? <Text style={{ ...font.body(9), color: colors.goldText }}>{t('training.allDay.previousWeight')}</Text> : null}
                          </View>
                        </View>
                      </Pressable>
                    </View>)}
                    {percentage}
                  </View> : <>
                    <Pressable disabled={!writable} accessibilityRole="button" accessibilityLabel={weightLabel}
                      accessibilityActions={removable ? [{ name: 'remove', label: t('student.added.removeSet') }] : []}
                      onAccessibilityAction={event => { if (removable && event.nativeEvent.actionName === 'remove') onRemoveSet(row); }}
                      onPress={() => edit(row)} style={{ ...cell, flex: 1 }}>
                      {bodyweight ? <View importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', alignItems: added ? 'baseline' : 'center', gap: failure ? narrow ? 5 : 8 : 6 }}>
                        <Text {...singleLine} maxFontSizeMultiplier={1.2} testID={`all-day-weight-${row.stableSetId}`}
                          style={{ ...font.body(15, 'semibold'), color: colors.textPrimary }}>{t('loadTypes.bodyweightShort')}</Text>
                        {added ? <Text {...singleLine} maxFontSizeMultiplier={1.2} style={{ ...font.body(14, 'semibold'), flexShrink: 1, color: colors.textPrimary }}>
                          {`+${added}`}<Text style={{ ...font.body(12), color: colors.textMuted }}>{` ${unit}`}</Text>
                        </Text> : writable && row.status === 'pending' ? <View style={{ height: 28, borderRadius: 14, borderWidth: 1,
                          borderColor: colors.gold500, paddingHorizontal: failure && !narrow ? 11 : 8, flexShrink: 1, justifyContent: 'center' }}>
                          <Text {...singleLine} maxFontSizeMultiplier={1.2} style={{ ...font.body(13, 'semibold'), color: colors.goldText }}>{`＋ ${unit}`}</Text>
                        </View> : null}
                      </View> : <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs }}>
                        <Text {...singleLine} testID={`all-day-weight-${row.stableSetId}`} style={{ ...font.mono(15, 'semibold'), flexShrink: 1, color: waitingLoad ? colors.textMuted : textColor }}>{waitingLoad ?? (displayWeight(display.weightText, unit) || '—')}</Text>
                        {!waitingLoad && <Text style={{ ...font.body(12), color: colors.textMuted }}>{unit}</Text>}
                      </View>}
                      {!extendedHint && display.dropHint && <Text {...singleLine} style={{ ...font.body(10), color: colors.goldText }}>{display.dropHint}</Text>}
                      {!target && weightChanged && differences?.weight !== '—' ? <Text {...singleLine} style={{ ...font.body(10), color: colors.textMuted }}>{t('training.allDay.original', [unit === 'lb' ? differences!.weight!.replace(/\d+(?:\.\d+)?/g, value => displayWeight(value, unit)) : differences!.weight!])}</Text> : null}
                    </Pressable>
                    <Pressable testID={`all-day-edit-reps-${row.stableSetId}`} disabled={!writable} accessibilityRole="button" accessibilityLabel={repsLabel} onPress={() => edit(row, 'reps')} style={{ ...cell, width: failure ? narrow ? 74 : 78 : spacing.point52 }}>
                      {failure ? <FailureReps narrow={narrow} value={display.repsText} done={row.status !== 'pending'}
                        current={writable && !editing && workingRows.find(item => item.status === 'pending') === row} /> :
                      <Text {...singleLine} style={{ ...font.mono(15, 'semibold'), color: short ? colors.danger : differences?.reps ? colors.goldText : colors.textPrimary }}>× {short ? `${display.repsText}/${prescription.reps}` : display.repsText || '—'}</Text>}
                      {differences?.reps && !short ? <Text {...singleLine} style={{ ...font.body(10), color: colors.textMuted }}>{t('training.allDay.original', [differences.reps])}</Text> : null}
                    </Pressable>
                    <Pressable testID={`all-day-edit-effort-${row.stableSetId}`} disabled={!writable} accessibilityRole="button" accessibilityLabel={effortTarget || (display.effortKind ?? 'rpe').toUpperCase()} onPress={() => edit(row, display.effortKind ?? 'rpe')} style={{ ...cell, width: failure ? narrow ? 54 : 60 : spacing.xxxl }}>
                      <Text {...singleLine} style={{ ...font.mono(13), color: !effortTarget && differences?.effort ? colors.goldText : colors.textSecondary }}>{effortTarget || `${display.effortKind === 'rir' ? 'RIR' : 'RPE'} ${display.rpeText || '—'}`}</Text>
                      {!target && !effortTarget && differences?.effort && differences.effort !== '—' ? <Text {...singleLine} style={{ ...font.body(10), color: colors.textMuted }}>{t('training.allDay.original', [differences.effort])}</Text> : null}
                      {percentage}
                    </Pressable>
                  </>}
                  {failure && narrow ? <View style={{ width: 50, alignItems: 'center' }}>{camera}</View> : camera}
                  </View>
                  {extendedHint && !active && display.dropHint ? <Text style={{ marginLeft: spacing.xxl, paddingRight: 8, paddingBottom: 6, ...font.body(10), color: colors.goldText }}>{display.dropHint}</Text> : null}
                  <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: spacing.point1, backgroundColor: colors.borderDefault }} />
                  {target ? <Text testID={`all-day-target-${row.stableSetId}`} style={{ marginLeft: spacing.xxl, paddingRight: 8, paddingBottom: 6, ...font.body(12), color: colors.textSecondary }}>{t('loadTypes.target', [target])}</Text> : null}
                  {note ? <Text style={{ paddingHorizontal: 8, ...font.body(11), color: colors.goldText }}>{t('training.allDay.coachNote', [note])}</Text> : null}
                </View>;
                return editable && studentRow ? <AddedSetSwipeRow key={row.stableSetId} enabled={removable} rowId={row.stableSetId}
                  offer={swipeOffer?.rowId === row.stableSetId ? swipeOffer : null}
                  onRemove={() => onRemoveSet(row)}>{rowContent}</AddedSetSwipeRow> : rowContent;
              })}
            </View>
            </GestureHandlerRootView>
            {editable ? <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <TrainingAddButton kind="set" onPress={() => onAddSet(block.exercise)} />
              {onNote && block.rows[0] && block.exercise.id.startsWith('added:') ? <Pressable accessibilityRole="button" ref={entry=>noteEntry?.(block.rows[0],entry)} onLayout={measureNoteEntries} accessibilityLabel={t('training.allDay.note', [name])} onPress={() => onNote(block.rows[0])} style={{ alignItems: 'center', justifyContent: 'center', minWidth: 48, minHeight: 48 }}><MaterialCommunityIcons name="message-outline" size={16} color={colors.textSecondary} /></Pressable> : null}
            </View> : null}
          </> : null}
        </View>
      </View>;
      return editable ? content : <CompletedVideoGroup key={block.exercise.id} compact
        sets={workingRows.map(row => ({ setLogId: row.sourceLog?.id ?? null, stableSetId: row.stableSetId }))}>
        {() => content}
      </CompletedVideoGroup>;
    })}
    </View>
    {editable ? <TrainingAddButton kind="exercise" onPress={onAddExercise} /> : null}

  </>;
  return editable ? body : <CompletedVideoReplayProvider studentId={studentId} onVideoActivity={onVideoActivity}>{body}</CompletedVideoReplayProvider>;
}


export function useAllDayEditor(onSave: (row: WorkoutSetDraft, deferEstimate?: boolean) => void | (() => void), exerciseName: (id: string) => string,
  onPadLayout: (row: View | null, panel: { top: number; height: number } | null) => void, scopeKey: string, unit: 'kg' | 'lb' = 'kg', onEffortChoice?: (row: WorkoutSetDraft) => void, rows: readonly WorkoutSetDraft[] = [], onAddSet?: (exercise: PlanExercise, warmup: boolean) => WorkoutSetDraft | null, actions?: TrainingActions, ranges?: AllDaySheet['ranges'], canEditRow?: (row: WorkoutSetDraft) => boolean,
  onResult?: (row: WorkoutSetDraft) => void) {
  const [editing, setEditing] = useState<{ row: WorkoutSetDraft; field: NumberPadField; weightInput?: string; automatic?: boolean } | null>(null);
  const [feedback, setFeedback] = useState('');
  const [previousScope, setPreviousScope] = useState(scopeKey);
  if (previousScope !== scopeKey || (editing && canEditRow && rows.some(row => row.stableSetId === editing.row.stableSetId && !canEditRow(row)))) {
    setPreviousScope(scopeKey);
    setEditing(null);
  }
  // Each digit is durable. Only the final edit may update (or clear) a PR.
  const settleEstimate = useRef<(() => void) | void>(undefined);
  const finishEstimate = () => {
    settleEstimate.current?.();
    settleEstimate.current = undefined;
  };
  useLayoutEffect(() => finishEstimate, [scopeKey]);
  const input = useRef(editing);
  useLayoutEffect(() => { input.current = editing; }, [editing]);
  useLayoutEffect(() => {
    input.current = null;
    onPadLayout(null, null);
  }, [scopeKey, onPadLayout]);
  const rowViews = useRef(new Map<string, View>());
  const pad = useRef<NumberPadHandle>(null);
  const legalRow = useRef<WorkoutSetDraft | null>(null);
  const originalWeight = useRef('');
  const editStart = useRef<WorkoutSetDraft | null>(null);
  // A circle save can finish while the same row is already being edited again.
  const withCurrentStatus = (row: WorkoutSetDraft) => {
    if (input.current?.automatic) return row;
    const latest = rows.find(candidate => candidate.stableSetId === row.stableSetId);
    return latest && latest.status !== row.status ? { ...row, status: latest.status } : row;
  };
  const settle = () => {
    const current = input.current;
    if (!current) return null;
    const row = withCurrentStatus(legalRow.current ?? current.row);
    if (editStart.current) actions?.edit(editStart.current, row, current.field);
    editStart.current = row;
    input.current = { ...current, row };
    return row;
  };
  const close = () => {
    const row = settle();
    finishEstimate();
    input.current = null;
    setEditing(null);
    onPadLayout(null, null);
    return row;
  };
  const edit = (row: WorkoutSetDraft, field: NumberPadField = 'weight', automatic = false) => {
    setFeedback('');
    const previous = settle();
    if (previous?.stableSetId !== row.stableSetId) finishEstimate();
    if (previous?.stableSetId === row.stableSetId && previous.effortKind === row.effortKind) row = previous;
    legalRow.current = row;
    editStart.current = row;
    originalWeight.current = row.originalWeightText ?? (row.sourceLog ? row.weightText : '');
    input.current = { row, field, automatic: automatic || (input.current?.automatic && previous?.stableSetId === row.stableSetId) };
    setEditing(input.current);
  };
  const saveLegal = (row: WorkoutSetDraft, field: NumberPadField) => {
    const previous = legalRow.current;
    legalRow.current = row;
    if (previous && emptyFailureExtra(previous) && !previous.sourceLog && emptyFailureExtra(row)) return;
    if (field === 'rpe' || field === 'rir') onEffortChoice?.(row);
    const value = withCurrentStatus(row);
    const defer = isFailureSet(value.planSet) && value.status === 'complete' && (input.current?.field === 'reps' || !!settleEstimate.current);
    settleEstimate.current = onSave(value, defer);
  };
  const pickEffort = (rpeText: string) => {
    setFeedback('');
    const current = input.current;
    const legal = legalRow.current;
    if (!current || !legal) return;
    // Preserve an unfinished weight or rep count on screen, but never persist it.
    input.current = { ...current, row: { ...current.row, rpeText } };
    setEditing(input.current);
    const picked = { ...legal, rpeText };
    const field = legal.effortKind ?? 'rpe';
    actions?.edit(legal, picked, field);
    saveLegal(picked, field);
  };
  const change = (text: string) => {
    setFeedback('');
    const current = input.current;
    if (!current) return;
    const key = current.field === 'weight' ? 'weightText' : current.field === 'reps' ? 'repsText' : 'rpeText';
    const clearReps = current.field === 'reps' && isFailureSet(current.row.planSet) && (!text || text === '0');
    const value = clearReps ? '' : current.field === 'weight' && unit === 'lb' && text.trim() && Number(text) !== 0 ? metricStored(text, POUNDS_PER_KG) : text;
    const clearedRir = current.field === 'rir' && !text && ranges?.has(current.row.stableSetId);
    const row = { ...current.row, [key]: value,
      ...(clearReps ? { repsEdited: true } : {}),
      ...(clearedRir ? { effortKind: 'rpe' as const } : {}),
      ...(current.field === 'weight' ? { weightEdited: true, weightPrefilledFromHistory: false, ...(current.row.kind && originalWeight.current ? { originalWeightText: originalWeight.current } : {}) } : {}) };
    input.current = { ...current, row, field: clearedRir ? 'rpe' : current.field, ...(current.field === 'weight' ? { weightInput: text } : {}) }; setEditing(input.current);
    const clearWeight = current.field === 'weight' && text === '' && (ranges?.has(row.stableSetId) || isBodyweightRow(row));
    if (clearReps || clearWeight || (accessoryValue(text, current.field) !== undefined && settledAccessoryText(text, current.field, '\0') === text)) {
      saveLegal(row, current.field);
    }
  };
  const hidden=useStudentHidden();
  useEffect(() => {
    if (!editing || hidden) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { pad.current?.dismiss(); return true; });
    return () => back.remove();
  }, [editing, hidden]);
  const peers = editing ? rows.filter(row => row.exercise.id === editing.row.exercise.id && (row.kind === 'warmup') === (editing.row.kind === 'warmup')) : [];
  const ordinal = editing ? peers.findIndex(row => row.stableSetId === editing.row.stableSetId) + 1 : 0;
  const add = () => {
    const current = settle();
    if (!current) return;
    const next = onAddSet?.(current.exercise, current.kind === 'warmup');
    if (next) edit(next);
  };
  const fill = (direction: 'up' | 'down') => {
    setFeedback('');
    const current = input.current;
    if (!current) return;
    const key = current.field === 'weight' ? 'weightText' : current.field === 'reps' ? 'repsText' : 'rpeText';
    if ((current.field === 'weight' || current.field === 'reps') && !current.row[key].trim()) return;
    const source = settle()!;
    const targets = peers.filter(row => (!canEditRow || canEditRow(row)) &&
      (direction === 'up' ? row.setIndex < source.setIndex : row.setIndex > source.setIndex));
    actions?.fill(source, targets, current.field, direction);
    for (const target of targets) {
      const row = { ...target, [key]: source[key],
        ...(key === 'rpeText' ? { effortKind: source.effortKind } : {}),
        ...(key === 'weightText' ? { weightEdited: true, weightPrefilledFromHistory: false,
          ...(target.kind && target.weightText ? { originalWeightText: target.originalWeightText ?? target.weightText } : {}) } : {}) };
      onSave(row);
    }
    const fieldName = current.field === 'weight' ? t('student.accessory.pad.weight').toLowerCase() : current.field === 'reps' ? t('student.accessory.pad.reps').toLowerCase() : current.field.toUpperCase();
    setFeedback(t(targets.length ? direction === 'up' ? 'training.pad.filledUp' : 'training.pad.filledDown' : direction === 'up' ? 'training.pad.emptyUp' : 'training.pad.emptyDown', [targets.length, fieldName]));
  };
  const panel = editing ? <NumberPad compactKeys={editing.field === 'reps' && isFailureSet(editing.row.planSet)}
      allowEmptyReps={isFailureSet(editing.row.planSet)} fitKeyLabels={isFailureSet(editing.row.planSet)} ref={pad} key={`${editing.row.stableSetId}:${editing.field}`} layout="allDay" mode="accessory" field={editing.field}
      initialValue={editing.field === 'weight' ? editing.weightInput ?? displayWeight(editing.row.weightText, unit) : editing.field === 'reps' ? editing.row.repsText : editing.row.rpeText}
      exerciseName={exerciseName(editing.row.exercise.exercise_id)}
      contextText={` · ${t(editing.row.kind === 'warmup' ? 'training.warmup.set' : 'loadTypes.set', [ordinal || editing.row.setIndex + 1])}${feedback ? ` · ${feedback}` : ''}`}
      onFill={fill} onAddSet={add} addSetDisabled={!onAddSet || (editing.row.kind === 'warmup' ? peers.length >= 5 : peers.filter(row => row.kind).length >= 10)}
      effortKind={editing.row.effortKind ?? 'rpe'} effortText={editing.row.rpeText} onPickEffort={pickEffort}
      onPanelLayout={(top, height) => onPadLayout(rowViews.current.get(editing.row.stableSetId) ?? null, { top, height })}
      onChangeText={change} onCancel={close} commitTitle={t('training.allDay.done')}
      onCommit={() => {
        // close consumes the edit synchronously, even if a second tap precedes unmount.
        const settled = close();
        if (settled && (!settled.kind || (isFailureSet(settled.planSet) && settled.kind === 'extra')) && settled.status === 'pending') onResult?.(settled);
      }} /> : null;
  return { editing, edit, save: saveLegal, pad, rowViews, panel, close, settle, automaticRow: () => input.current?.automatic ? input.current.row.stableSetId : undefined };
}
