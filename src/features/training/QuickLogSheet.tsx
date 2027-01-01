import { isFailureSet, repsLabel } from '@/domain/plan/failure-reps';
import { EffortHelpButton } from './EffortHelpButton';
import { EffortToggleLabel } from './EffortToggleLabel';
import { effortKindFor } from './actual-effort';
import { LoadTypeSummary } from './LoadTypeSummary';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useRef, useState } from 'react';
import { coachAlert, Modal } from '@/navigation/student-visibility';
import { ScrollView, Text, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { Card, font, Screen, useColors } from '@/design';
import { NumberPad } from '@/design/NumberPad';
import type { NumberPadField } from '@/design/number-pad';
import { decodePrescription, effectiveLoadMode, prescriptionSummary } from '@/domain/plan/prescription';
import { localDateText } from '@/domain/plan/workout-date-policy';
import { getLocale, t } from '@/i18n';
import { training22 as copy } from './build22-strings';
import { FinishWorkoutButton } from './FinishWorkoutButton';
import { TempoRow, trainingTempo } from './TempoRow';
import { localNoon, type QuickLogOutcome, type QuickLogPlan, type QuickLogRow } from './quick-log';

type QuickLogField = Exclude<NumberPadField, 'rir'>;
type Cell = { id: string; field: QuickLogField };
const fieldKey = { weight: 'weightText', reps: 'repsText', rpe: 'rpeText', rir: 'rpeText' } as const;
export function QuickLogSheet({ initialPlan, dayCode, subtitle, exerciseName, onSubmit, onClose, isAccessory = () => false }: {
  isAccessory?: (exerciseId: string) => boolean;
  initialPlan: QuickLogPlan; dayCode: string; subtitle: string;
  exerciseName: (exerciseId: string) => string;
  onSubmit: (plan: QuickLogPlan) => Promise<QuickLogOutcome>; onClose: () => void;
}) {
  const colors = useColors();
  const [plan, setPlan] = useState(() => ({ ...initialPlan, rows: initialPlan.rows.map(row => ({ ...row, draft: { ...row.draft,
    effortKind: effortKindFor(row.draft, isAccessory(row.draft.exercise.exercise_id)),
    rpeText: isAccessory(row.draft.exercise.exercise_id) && !row.draft.sourceLog ? '' : row.draft.rpeText,
  } })) }));
  const [cell, setCell] = useState<Cell | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const cellText = (row: QuickLogRow, field: QuickLogField) => field === 'reps' && isFailureSet(row.draft.planSet)
    ? repsLabel(true, Number(row.draft.repsText)) : row.draft[fieldKey[field]];
  const modeFor = (row: QuickLogRow) => effectiveLoadMode(row.draft.planSet);
  const missingWeight = (row: QuickLogRow) => row.included && !row.readOnly && modeFor(row) === 'free_weight' && !row.draft.weightText.trim();
  const inFlight = useRef(false);
  const [locked, setLocked] = useState(false);
  const groups = [...new Set(plan.rows.map(row => row.draft.exercise.id))].map(id => ({ id, rows: plan.rows.filter(row => row.draft.exercise.id === id) }));
  const included = plan.rows.filter(row => row.included && !row.readOnly);
  const selected = cell ? plan.rows.find(row => row.draft.stableSetId === cell.id) : null;
  const update = (value: number, sync = false) => {
    if (!cell || locked || busy) return;
    setPlan(previous => ({ ...previous, rows: previous.rows.map(row => !row.readOnly && (row.draft.stableSetId === cell.id || (sync && cell.field === 'weight' && row.draft.exercise.id === selected?.draft.exercise.id))
      ? { ...row, automaticWeight: cell.field === 'weight' ? false : row.automaticWeight, draft: { ...row.draft, [fieldKey[cell.field]]: cell.field === 'reps' && isFailureSet(row.draft.planSet) && !value ? '' : String(value) } } : row) }));
  };
  const next = (value: number) => {
    update(value);
    if (!cell) return;
    const fields: QuickLogField[] = ['weight', 'reps', 'rpe'];
    const index = fields.indexOf(cell.field);
    const rowIndex = plan.rows.findIndex(row => row.draft.stableSetId === cell.id);
    if (index < 2) setCell({ ...cell, field: fields[index + 1] });
    else { const row = plan.rows.slice(rowIndex + 1).find(item => item.included); setCell(row ? { id: row.draft.stableSetId, field: 'weight' } : null); }
  };
  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setCell(null); setAttempted(true);
    try {
      const outcome = await onSubmit(plan);
      if (outcome.kind === 'partialFailure') { setLocked(outcome.written > 0); coachAlert(copy.title(dayCode), copy.partial(outcome.written, outcome.remaining)); }
      else if (outcome.kind === 'completionFailed') { setLocked(true); coachAlert(copy.title(dayCode), copy.completionFailed); }
      else if (outcome.kind === 'invalid' && !included.some(missingWeight)) coachAlert(copy.title(dayCode), copy.invalid);
    } finally { inFlight.current = false; setBusy(false); }
  };
  const close = () => { if (!inFlight.current) onClose(); };
  const pressed = ({ pressed }: { pressed: boolean }) => ({ opacity: pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.97 : 1 }], minWidth: 48, minHeight: 48, justifyContent: 'center' as const });
  return <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => { if (cell) setCell(null); else close(); }}>
    <Screen edges={['top', 'bottom', 'left', 'right']}>
      <View style={{ paddingHorizontal: 18, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={copy.back} disabled={busy} onPress={close} style={pressed}><MaterialCommunityIcons name="arrow-left" size={24} color={colors.textPrimary} /></Pressable>
        <View style={{ flex: 1, alignItems: 'center', paddingRight: 48 }}><Text style={{ ...font.display(20), color: colors.textPrimary }}>{copy.title(dayCode)}</Text><Text style={{ ...font.body(12), color: colors.textMuted }}>{subtitle}</Text></View>
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16, paddingBottom: 32 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${copy.date}: ${plan.selectedDate}`} disabled={busy || locked} onPress={() => setCalendarOpen(true)} style={({ pressed }) => ({ minHeight: 56, opacity: pressed ? 0.85 : 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, borderRadius: 16, backgroundColor: colors.surfaceCard, gap: 10 })}>
          <View style={{ flex: 1, gap: 4 }}><Text style={{ ...font.body(14, 'semibold'), color: colors.textPrimary }}>{copy.date}</Text><Text style={{ ...font.body(10), color: colors.textMuted }}>{plan.minimumDate} – {plan.maximumDate}</Text></View>
          <Text style={{ ...font.mono(12), color: colors.textPrimary, backgroundColor: colors.surfaceRaised, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 }}>{localNoon(plan.selectedDate).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric', weekday: 'short' })}</Text>
        </Pressable>
        {locked ? <Text style={{ ...font.body(13), color: colors.textSecondary }}>{copy.locked}</Text> : null}
        {groups.map((group, ordinal) => {
          const count = group.rows.filter(row => row.included).length;
          const visible = count > 0 || expanded[group.id];
          const exercise = group.rows[0].draft.exercise;
          const name = exerciseName(exercise.exercise_id);
          const tempo = trainingTempo(exercise);
          const progress = copy.count(count, group.rows.filter(row => !row.readOnly).length);
          const headerKind = group.rows.find(row => !row.draft.sourceLog)?.draft.effortKind ?? group.rows[0].draft.effortKind ?? 'rpe';
          return <Card key={group.id} style={{ padding: 14, gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={tempo ? `${name}. ${progress}. ${tempo.spoken}` : name} onPress={() => setExpanded(previous => ({ ...previous, [group.id]: !previous[group.id] }))} style={{ minHeight: 48, justifyContent: 'center', gap: 4 }}>
              <Text style={{ ...font.body(15, 'bold'), color: colors.textPrimary }}>{ordinal + 1} · {name}</Text>
              {tempo ? <TempoRow tempo={tempo} open={visible} /> : null}
              {group.rows.some(row => ['free_weight', 'bodyweight'].includes(modeFor(row) ?? '')) ? <LoadTypeSummary sets={group.rows.filter(row => !row.readOnly).map(row => row.draft.planSet)} /> : <Text style={{ ...font.mono(11), color: colors.textSecondary }}>{prescriptionSummary(group.rows.filter(row => !row.readOnly).map(row => ({ prescription: decodePrescription(row.draft.planSet) })))}</Text>}
              <Text style={{ ...font.mono(11), color: colors.textMuted }}>{progress}{count === 0 ? ` · ${copy.skipped}` : ''}</Text>
            </Pressable>
            {visible ? <>
              {group.rows.some(row => modeFor(row) === 'bodyweight') ? <Text style={{ ...font.body(12), color: colors.textSecondary }}>{t('loadTypes.extraWeight', ['kg'])}</Text> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                {['#', copy.weight, copy.reps, headerKind.toUpperCase(), copy.include].map((label, index) => index === 3 ?
                  <View key={index} style={{ flex: 1, minWidth: 88, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                    {isAccessory(group.rows[0].draft.exercise.exercise_id) ? <Pressable accessibilityRole="button" accessibilityLabel={t('training.effort.switch')} disabled={busy || locked} onPress={() => setPlan(previous => ({ ...previous, rows: previous.rows.map(row => row.draft.exercise.id === group.id && !row.draft.sourceLog && !row.readOnly ? { ...row, draft: { ...row.draft, effortKind: headerKind === 'rpe' ? 'rir' : 'rpe', rpeText: '' } } : row) }))} style={{ flex: 1, minWidth: 44, minHeight: 44, justifyContent: 'center' }}><EffortToggleLabel label={label} /></Pressable>
                      : <Text style={{ ...font.mono(10), color: colors.textMuted }}>{label}</Text>}
                    <EffortHelpButton kind={headerKind} />
                  </View> : <Text key={index} style={{ flex: index === 0 ? 0.45 : 1, textAlign: 'center', ...font.mono(10), color: colors.textMuted }}>{label}</Text>)}
              </View>
              {group.rows.map(row => <View key={row.draft.stableSetId} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Text style={{ flex: 0.45, textAlign: 'center', ...font.mono(12), color: colors.textMuted }}>{row.readOnly ? t('student.added.extra') : row.draft.setIndex + 1}</Text>
                {(['weight', 'reps', 'rpe'] as QuickLogField[]).map(field => <Pressable key={field} accessibilityRole="button" accessibilityLabel={copy.cell(exerciseName(row.draft.exercise.exercise_id), row.draft.setIndex + 1, field, cellText(row, field) || '—')} disabled={busy || locked || !row.included} onPress={() => setCell({ id: row.draft.stableSetId, field })} style={({ pressed }) => ({ flex: 1, minWidth: field === 'rpe' ? 88 : 0, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: field === 'weight' && attempted && missingWeight(row) ? colors.danger : cell?.id === row.draft.stableSetId && cell.field === field ? colors.gold500 : 'transparent', opacity: row.included || row.readOnly ? pressed ? 0.85 : 1 : 0.35 })}>
                  {field === 'weight' && modeFor(row) === 'free_weight' ? <Text style={{ ...font.body(10), color: attempted && missingWeight(row) ? colors.danger : colors.textMuted, textAlign: 'center' }}>{t('loadTypes.requiredWeight', ['kg'])}</Text> : null}
                  <Text {...(field === 'reps' && isFailureSet(row.draft.planSet) ? { numberOfLines: 1, adjustsFontSizeToFit: true } : {})} style={{ ...font.mono(15, 'semibold'), color: colors.textPrimary, textDecorationLine: row.included || row.readOnly ? 'none' : 'line-through' }}>{(field === 'rpe' && row.draft[fieldKey[field]] ? `${row.draft.effortKind?.toUpperCase() ?? 'RPE'} ${row.draft[fieldKey[field]]}` : cellText(row, field)) || (field === 'weight' && ['free_weight', 'bodyweight'].includes(modeFor(row) ?? '') ? modeFor(row) === 'bodyweight' ? '0' : t('loadTypes.requiredPlaceholder') : '—')}</Text>
                  {field === 'weight' && row.automaticWeight ? <Text style={{ ...font.body(9), color: colors.textMuted }}>{copy.auto}</Text> : null}
                </Pressable>)}
                <Pressable accessibilityRole="checkbox" accessibilityLabel={copy.includeSet(row.draft.setIndex + 1)} accessibilityState={{ checked: row.included, disabled: busy || locked || row.readOnly }} disabled={busy || locked || row.readOnly} onPress={() => setPlan(previous => ({ ...previous, rows: previous.rows.map(item => item === row ? { ...item, included: !item.included } : item) }))} style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name={row.included ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'} color={row.included ? colors.success : colors.textMuted} size={24} /></Pressable>
              </View>)}
              {attempted ? group.rows.filter(missingWeight).map(row => <Text key={row.draft.stableSetId} accessibilityLiveRegion="polite" style={{ ...font.body(12), color: colors.danger }}>{t('loadTypes.missingWeight', [row.draft.setIndex + 1])}</Text>) : null}
              {count === 0 ? <Pressable disabled={busy || locked} accessibilityRole="button" onPress={() => setPlan(previous => ({ ...previous, rows: previous.rows.map(row => row.draft.exercise.id === group.id && !row.readOnly ? { ...row, included: true } : row) }))} style={pressed}><Text style={{ color: colors.goldText, ...font.body(13) }}>{copy.restore}</Text></Pressable> : null}
            </> : null}
          </Card>;
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: 18, paddingVertical: 12, gap: 10, borderTopWidth: 1, borderTopColor: colors.borderDefault }}>
        <Text style={{ ...font.body(12), color: colors.textSecondary, alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong }}>{included.length ? copy.summary(new Set(included.map(row => row.draft.exercise.id)).size, included.length) : copy.empty}</Text>
        <FinishWorkoutButton label={busy ? copy.saving : copy.finish} syncing={busy} disabled={!included.length} onComplete={() => void submit()} />
      </View>
      {cell && selected ? <NumberPad allowEmptyReps={isFailureSet(selected.draft.planSet)} key={`${cell.id}:${cell.field}`} field={cell.field === 'rpe' && selected?.draft.effortKind === 'rir' ? 'rir' : cell.field} initialValue={cell.field === 'reps' && isFailureSet(selected.draft.planSet) ? selected.draft.repsText : selected.draft[fieldKey[cell.field]] || '0'} minimumWeight={0} contextText={copy.padContext(selected.draft.setIndex + 1, cell.field === 'rpe' && selected.draft.effortKind === 'rir' ? 'rir' : cell.field)} syncTitle={copy.sync(groups.find(group => group.id === selected.draft.exercise.id)?.rows.length ?? 0)} nextTitle={copy.next} commitTitle={copy.done} onSync={cell.field === 'weight' ? value => update(value, true) : undefined} onNext={next} onCancel={() => setCell(null)} onCommit={value => { update(value); setCell(null); }} /> : null}
      {calendarOpen ? <QuickLogCalendar selected={plan.selectedDate} minimum={plan.minimumDate} maximum={plan.maximumDate} onClose={() => setCalendarOpen(false)} onSelect={date => { setPlan(previous => ({ ...previous, selectedDate: date })); setCalendarOpen(false); }} /> : null}
    </Screen>
  </Modal>;
}

function QuickLogCalendar({ selected, minimum, maximum, onSelect, onClose }: { selected: string; minimum: string; maximum: string; onSelect: (date: string) => void; onClose: () => void }) {
  const colors = useColors();
  const [month, setMonth] = useState(() => { const date = localNoon(selected); date.setDate(1); return date; });
  const first = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  const offset = (first.getDay() + 6) % 7;
  const dates = Array.from({ length: 42 }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index - offset + 1, 12));
  return <Modal visible transparent animationType="none" onRequestClose={onClose}>
    <View style={{ flex: 1, backgroundColor: colors.numberPadScrim, justifyContent: 'center', padding: 12 }}>
      <Card style={{ padding: 0, gap: 8, overflow: 'hidden' }}><ScrollView horizontal contentContainerStyle={{ minWidth: 336, flexGrow: 1 }}><View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={copy.previousMonth} disabled={localDateText(new Date(month.getFullYear(), month.getMonth(), 0, 12)) < minimum} onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1, 12))} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="chevron-left" size={24} color={colors.textPrimary} /></Pressable>
          <Text style={{ flex: 1, textAlign: 'center', color: colors.textPrimary, ...font.body(16, 'bold') }}>{month.toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={copy.nextMonth} disabled={localDateText(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12)) > maximum} onPress={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1, 12))} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}><MaterialCommunityIcons name="chevron-right" size={24} color={colors.textPrimary} /></Pressable>
        </View>
        {Array.from({ length: 6 }, (_, week) => <View key={week} style={{ flexDirection: 'row' }}>{dates.slice(week * 7, week * 7 + 7).map(date => {
          const value = localDateText(date); const disabled = value < minimum || value > maximum || date.getMonth() !== month.getMonth();
          return <Pressable key={value} accessibilityRole="button" accessibilityLabel={date.toLocaleDateString(getLocale(), { dateStyle: 'full' })} accessibilityState={{ selected: value === selected, disabled }} disabled={disabled} onPress={() => onSelect(value)} style={{ flex: 1, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: value === selected ? colors.gold500 : 'transparent', opacity: disabled ? 0.25 : 1 }}><Text style={{ ...font.mono(14), color: value === selected ? colors.ctaText : colors.textPrimary }}>{date.getDate()}</Text></Pressable>;
        })}</View>)}
        </View></ScrollView><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" onPress={() => onSelect(maximum)} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: colors.goldText, ...font.body(14) }}>{copy.today}</Text></Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: colors.textSecondary, ...font.body(14) }}>{copy.back}</Text></Pressable>
        </View>
      </Card>
    </View>
  </Modal>;
}
