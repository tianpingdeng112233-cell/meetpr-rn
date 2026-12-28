import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { coachAlert, Modal } from '@/navigation/student-visibility';
import { ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { useReducedMotion } from '@/design/useReducedMotion';
import Svg, { Circle } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getLocale, t } from '@/i18n';
import { AppButton, useColors, type Colors, font, radius } from '@/design';
import { recordReview } from '@/analytics/student-action';
import type { SetProgress } from './exercise-progress';
import { GradientFill } from '@/design/GradientFill';
import type { SessionReflection } from './model';
import type { WorkoutCompletionPresentation } from './completion-presentation';
import { WorkoutCelebrationView } from './WorkoutCelebrationView';
import { saveErrorCopy } from './save-errors';

export function FinishConfirmation({ progress, cancel, later, confirm }: {
  progress: SetProgress; cancel: () => void; later: () => void; confirm: (skip: boolean) => void;
}) {
  const colors = useColors();
  const reduced = useReducedMotion();
  const [skip, setSkip] = useState(false);
  const remaining = progress.total - progress.done;
  const { width, fontScale } = useWindowDimensions();
  const stacked = getLocale() === 'en' || Math.min(width - 96, 300) < (progress.done ? 256 : 180) * fontScale;
  const actions = [
    { label: t('training.finish.keep'), press: cancel },
    ...(progress.done ? [{ label: t('training.finish.later'), press: later }] : []),
    { label: t('training.finish.confirm'), press: () => confirm(skip), primary: true },
  ];
  if (stacked) actions.reverse();
  const button = { flex: stacked ? undefined : 1, minHeight: 50, padding: 8, justifyContent: 'center', alignItems: 'center', borderRadius: radius.pill } as const;
  return <Modal testID="finish-confirmation" transparent visible animationType={reduced ? 'none' : 'fade'} onRequestClose={cancel}>
    <View style={{ flex: 1, backgroundColor: colors.numberPadScrim, justifyContent: 'center', paddingHorizontal: 28 }}>
      <View accessibilityViewIsModal style={{ maxWidth: 340, width: '100%', maxHeight: '90%', alignSelf: 'center',
        borderRadius: 24, backgroundColor: colors.surfaceCard }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 8 }}>
          <Text accessibilityRole="header" style={{ ...font.body(19, 'bold'), color: colors.textPrimary }}>
            {progress.done ? t('training.finish.remaining', [remaining]) : t('training.finish.none')}
          </Text>
          {!progress.done && <Text style={{ ...font.body(14), color: colors.textSecondary }}>
            {t('training.finish.askAll', [remaining])}
          </Text>}
          <Pressable accessibilityRole="checkbox" accessibilityLabel={t('training.finish.skip')} accessibilityState={{ checked: skip }}
            onPress={() => setSkip(!skip)} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <MaterialCommunityIcons name={skip ? 'checkbox-marked' : 'checkbox-blank-outline'} size={24} color={skip ? colors.goldText : colors.textSecondary} />
            <Text style={{ flex: 1, ...font.body(14), color: colors.textSecondary }}>{t('training.finish.skip')}</Text>
          </Pressable>
          <View style={{ flexDirection: stacked ? 'column' : 'row', gap: 8 }}>
            {actions.map(({ label, press, primary }) => (
              <Pressable key={label} accessibilityRole="button" accessibilityLabel={label} onPress={press}
                style={[button, primary ? { backgroundColor: colors.ctaBackground } : { borderWidth: 1.5, borderColor: colors.borderStrong }]}>
                <Text style={{ ...font.body(15, 'semibold'), textAlign: 'center', color: primary ? colors.ctaText : colors.textPrimary }}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

export function DayCompletionBanner({ count, progress, past, onPress, dayId, visible, undo, undoing }: {
  count: number; progress?: SetProgress; past?: boolean; onPress: () => void; dayId?: string; visible?: boolean; undo?: () => void; undoing?: boolean;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  useEffect(() => { if (visible && dayId) recordReview(dayId, 'dock', 'shown'); }, [dayId, visible]);
  const title = progress ? t('training.finish.partial', [progress.done, progress.total])
    : t(past ? 'training.finish.past' : 'student.dayCompletionBanner.copy001', [count]);
  const review = t('student.dayCompletionBanner.copy002');
  return <View style={[styles.banner, progress && { backgroundColor: colors.surfaceCard, borderColor: colors.borderDefault }]}>
    <Pressable accessibilityRole="button" accessibilityLabel={progress || past ? title + ', ' + review : t('student.dayCompletionBanner.copy003', [count])}
      onPress={() => { if (dayId) recordReview(dayId, 'dock', 'open'); onPress(); }}
      style={{ flex: 1, minHeight: 50, flexDirection: 'row', gap: 6, alignItems: 'center', paddingLeft: 14, paddingRight: undo ? 8 : 14 }}>
      {progress ? <Svg width={22} height={22} viewBox="0 0 22 22">
        <Circle cx={11} cy={11} r={9} fill="none" stroke={colors.borderDefault} strokeWidth={3} />
        <Circle cx={11} cy={11} r={9} fill="none" stroke={colors.gold500} strokeWidth={3}
          strokeDasharray={[18 * Math.PI * progress.done / progress.total, 18 * Math.PI]} transform="rotate(-90 11 11)" />
      </Svg> : <MaterialCommunityIcons color={colors.success} name="check-circle" size={21} />}
      <Text style={styles.bannerTitle}>{title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', maxWidth: '36%' }}>
        <Text style={styles.reviewLink}>{review}</Text>
        <MaterialCommunityIcons color={colors.textSecondary} name="chevron-right" size={12} />
      </View>
    </Pressable>
    {undo && <>
      <View style={{ width: 1, height: 22, backgroundColor: progress ? colors.borderDefault : `${colors.successRGB}55` }} />
      <Pressable accessibilityRole="button" accessibilityLabel={t('student.todayWorkoutScreen.copy023')}
        accessibilityState={{ disabled: undoing }} disabled={undoing} onPress={undo}
        style={{ minWidth: 56, minHeight: 50, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ ...font.body(13, 'semibold'), color: colors.textPrimary }}>{t('training.finish.undo')}</Text>
      </Pressable>
    </>}
  </View>;
}

export type WorkoutCompletionFlowPhase = 'celebration' | 'review';

export function WorkoutCompletionFlowView({ dayId, presentation, initialPhase, initialReflection, onReflectionChange, onFinish, sending = false }: {
  presentation: WorkoutCompletionPresentation;
  dayId?: string;
  initialPhase: WorkoutCompletionFlowPhase;
  sending?: boolean;
  initialReflection?: SessionReflection;
  onReflectionChange: (reflection: SessionReflection) => Promise<void>;
  onFinish: (reflection: SessionReflection) => Promise<void>;
}) {
  const colors = useColors();
  const [phase, setPhase] = useState(initialPhase);
  const [reflection, setReflection] = useState(initialReflection ?? { goal: '', achieved: '', improve: '' });
  const [saving, setSaving] = useState(false);
  const finishing = useRef(false);
  const autoCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [autoClosePending, setAutoClosePending] = useState(initialPhase === 'celebration');
  const cancelAutoClose = () => {
    if (autoCloseTimer.current !== null) clearTimeout(autoCloseTimer.current);
    setAutoClosePending(false);
  };
  const pendingWrites = useRef(Promise.resolve());
  const showSaveError = (error: unknown) => coachAlert(t('student.todayWorkoutScreen.copy001'), saveErrorCopy(error));
  const finish = async () => {
    if (finishing.current) return;
    cancelAutoClose();
    finishing.current = true;
    setSaving(true);
    try {
      await pendingWrites.current;
      await onFinish(reflection);
    } catch (error) {
      showSaveError(error);
      finishing.current = false;
      setSaving(false);
    }
  };
  const finishRef = useRef(finish);
  useEffect(() => { finishRef.current = finish; });
  useEffect(() => {
    if (phase !== 'celebration') return;
    const timer = setTimeout(() => { void finishRef.current(); }, 5000);
    autoCloseTimer.current = timer;
    return () => clearTimeout(timer);
  }, [phase]);
  const changeReflection = (next: SessionReflection) => {
    setReflection(next);
    // An older slow autosave must not overwrite newer text or completedAt.
    pendingWrites.current = pendingWrites.current.then(() => onReflectionChange(next)).catch(showSaveError);
  };
  return (
    <Modal animationType="none" presentationStyle="fullScreen" visible onRequestClose={() => void finish()}>
      <SafeAreaView testID="completion-flow-surface" onTouchStart={cancelAutoClose} style={{ flex: 1, backgroundColor: colors.bgBase }}>
        {phase === 'celebration'
          ? <WorkoutCelebrationView dayId={dayId} autoClosePending={autoClosePending} sending={sending} presentation={presentation} streak={null} saving={saving} onOpenReview={() => { cancelAutoClose(); setPhase('review'); }} onFinish={() => void finish()} />
          : <SessionSummaryView presentation={presentation} reflection={reflection} onReflectionChange={changeReflection} onFinish={() => void finish()} saving={saving} />}
      </SafeAreaView>
    </Modal>
  );
}

export function SessionSummaryView({ presentation, reflection, onReflectionChange, onFinish, saving }: {
  presentation: WorkoutCompletionPresentation;
  reflection: SessionReflection;
  onReflectionChange: (reflection: SessionReflection) => void;
  onFinish: () => void;
  saving: boolean;
}) {
  const colors = useColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.summaryRoot}>
      <View style={styles.summaryNav}>
        <View style={styles.headingCopy}><Text style={styles.summaryNavTitle}>{t('student.sessionSummaryView.copy003')}</Text><Text style={styles.subtitle}>{presentation.dateSubtitle}</Text></View>
        <Text style={styles.notified}>{t('student.sessionSummaryView.copy004')}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.summaryContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.volumeCard}>
          <GradientFill direction="vertical" stops={[{ color: colors.reviewHeroTop, offset: 0 }, { color: colors.surfaceCard, offset: 1 }]} />
          <Text style={styles.volumeLabel}>{t('student.sessionSummaryView.copy005')}</Text>
          <View style={styles.volumeRow}>
            <Text style={styles.volumeValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.65}>{presentation.totalVolumeText}</Text>
            <Text style={styles.unit}>kg</Text><View style={styles.spacer} />
            <Text style={styles.comparison}>{presentation.volumeComparisonText}</Text>
          </View>
          <View style={styles.stats}>
            {([
              [presentation.exerciseCount, 'student.sessionSummaryView.copy006'],
              [presentation.completedSetCount, 'student.sessionSummaryView.copy007'],
              [presentation.totalReps, 'student.sessionSummaryView.copy008'],
              [presentation.averageRPEText, 'student.sessionSummaryView.copy009'],
            ] as const).map(([value, key]) => <View style={styles.stat} key={key}><Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{value}</Text><Text style={styles.statLabel} numberOfLines={1}>{t(key)}</Text></View>)}
          </View>
        </View>
        {presentation.hasPersonalRecord ? <View style={styles.record}><MaterialCommunityIcons name="crown" size={18} color={colors.gold500} /><Text style={styles.recordText}>{presentation.personalRecordText}</Text></View> : null}
        <View style={styles.section}><Text style={styles.sectionTitle}>{t('student.sessionSummaryView.copy001')}</Text><View style={styles.rule} /></View>
        <View style={styles.performances}>
          {presentation.exercises.map(exercise => <View key={exercise.id} style={styles.performance}>
            <View style={styles.exerciseCopy}><Text style={styles.exerciseName}>{exercise.name}</Text><Text style={styles.bestSet}>{t('student.sessionSummaryView.copy010', [exercise.bestSetText])}</Text></View>
            {exercise.isPersonalRecord ? <Text style={styles.prBadge}>PR</Text> : null}
            <Text style={[styles.status, { color: exercise.failedSetCount > 0 ? colors.danger : colors.success }]}>{exercise.statusText}</Text>
          </View>)}
        </View>
        <View style={[styles.section, { marginTop: 2 }]}>
          <Text style={styles.sectionTitle}>{t('student.sessionSummaryView.copy011')}</Text><View style={styles.rule} />
          <View style={styles.privacy}><MaterialCommunityIcons name="lock" size={10} color={colors.textDim} /><Text style={styles.privateNote}>{t('student.sessionSummaryView.copy012')}</Text></View>
        </View>
        <View style={styles.reflections}>
          {([
            ['goal', 'student.sessionSummaryView.copy013', 'student.sessionSummaryView.copy014'],
            ['achieved', 'student.sessionSummaryView.copy015', 'student.sessionSummaryView.copy016'],
            ['improve', 'student.sessionSummaryView.copy017', 'student.sessionSummaryView.copy018'],
          ] as const).map(([key, label, placeholder], index) => <View key={key} style={[styles.reflectionField, index < 2 && styles.fieldDivider]}>
            <Text style={styles.reflectionLabel}>{t(label)}</Text>
            <TextInput multiline editable={!saving} accessibilityLabel={t(label)} onChangeText={value => onReflectionChange({ ...reflection, [key]: value })} placeholder={t(placeholder)} placeholderTextColor={colors.textMuted} style={styles.reflectionInput} value={reflection[key]} />
          </View>)}
        </View>
      </ScrollView>
      <View style={styles.footer}><AppButton variant="primary" label={t('student.sessionSummaryView.copy002')} onPress={onFinish} loading={saving} /></View>
    </View>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  // Android drops the clipped content if the border width changes while mounted, so it stays.
  banner: { overflow: 'hidden', borderWidth: 1, borderColor: 'transparent', alignItems: 'center', backgroundColor: `${colors.successRGB}1C`, borderRadius: radius.pill, flexDirection: 'row', minHeight: 52 },
  bannerTitle: { color: colors.textPrimary, ...font.body(14, 'bold'), flex: 1 },
  reviewLink: { color: colors.textSecondary, ...font.body(12), flexShrink: 1 },
  summaryRoot: { backgroundColor: colors.bgBase, flex: 1 },
  summaryNav: { alignItems: 'center', borderBottomColor: colors.borderHairline, borderBottomWidth: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 13 },
  headingCopy: { flex: 1, gap: 2 },
  summaryNavTitle: { color: colors.textPrimary, ...font.display(17) },
  subtitle: { color: colors.textMuted, ...font.mono(11) },
  notified: { color: colors.success, ...font.mono(11, 'bold'), letterSpacing: 0.55, backgroundColor: `${colors.successRGB}29`, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 4, overflow: 'hidden' },
  summaryContent: { gap: 14, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24 },
  volumeCard: { borderColor: `${colors.goldRGB}40`, borderWidth: 1, borderRadius: radius.card, overflow: 'hidden', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 15 },
  volumeLabel: { color: colors.goldText, ...font.mono(11, 'semibold'), letterSpacing: 0.88 },
  volumeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 7, marginTop: 5 },
  volumeValue: { color: colors.textPrimary, ...font.display(46), flexShrink: 1 },
  unit: { color: colors.textMuted, ...font.body(14, 'bold') },
  spacer: { flex: 1 },
  comparison: { color: colors.success, ...font.mono(12), flexShrink: 1 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 15 },
  stat: { flex: 1, alignItems: 'center', paddingVertical: 9, gap: 2, backgroundColor: colors.medalStatTile, borderRadius: radius.control },
  statValue: { color: colors.textPrimary, ...font.display(19) },
  statLabel: { color: colors.textMuted, ...font.body(10) },
  record: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: `${colors.goldRGB}1A`, borderColor: `${colors.goldRGB}59`, borderWidth: 1, borderRadius: radius.control },
  recordText: { color: colors.goldText, ...font.body(13, 'bold'), flexShrink: 1 },
  section: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  sectionTitle: { color: colors.textMuted, ...font.mono(11) },
  rule: { flex: 1, height: 1, backgroundColor: colors.borderSubtle },
  performances: { backgroundColor: colors.surfaceCard, borderRadius: radius.card, overflow: 'hidden' },
  performance: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 15, paddingVertical: 13, borderTopColor: colors.borderSubtle, borderTopWidth: 1 },
  exerciseCopy: { flex: 1, gap: 3 },
  exerciseName: { color: colors.textPrimary, ...font.body(14, 'bold') },
  bestSet: { color: colors.textFaint, ...font.mono(11) },
  prBadge: { color: colors.goldText, ...font.mono(10, 'bold'), borderColor: `${colors.goldRGB}66`, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  status: { ...font.mono(11), flexShrink: 1 },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1 },
  privateNote: { color: colors.textDim, ...font.body(10), flexShrink: 1 },
  reflections: { backgroundColor: colors.surfaceCard, borderRadius: radius.card, paddingHorizontal: 15, paddingVertical: 4 },
  reflectionField: { paddingVertical: 11, gap: 6 },
  fieldDivider: { borderBottomColor: colors.borderSubtle, borderBottomWidth: 1 },
  reflectionLabel: { color: colors.textPrimary, ...font.body(13, 'bold') },
  reflectionInput: { color: colors.textSecondary, ...font.body(13), lineHeight: 19, minHeight: 19, maxHeight: 76, padding: 0, textAlignVertical: 'top' },
  footer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20, borderTopColor: colors.borderHairline, borderTopWidth: 1 },
});
