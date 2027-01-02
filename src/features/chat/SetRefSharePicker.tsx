import { operationId, studentAction, studentScope, type StudentProps } from '@/analytics/student-action';
import { useEffect, useReducer, useRef, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, Text, TextInput, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { font, fontMetrics, radius, spacing, Screen, useColors } from '@/design';
import { canonicalExerciseName, exerciseDisplayName, getLocale, t } from '@/i18n';
import { createUUID } from '@/analytics/uuid';
import { currentPlanSummary, plansRepository } from '@/api/domains/plans';
import { videosRepository } from '@/api/domains/videos';
import { setsRepository } from '@/api/domains/sets';
import { exercisesRepository } from '@/api/domains/exercises';
import { cursorDay, dayCode, recommendedDate } from '@/domain/plan/sequence';
import { addDays, gymDayText } from '@/features/training/policy';
import { useVideoUploadStore } from '@/features/training/video-upload/store';
import { buildCandidates, canonicalBody, setRefBodyAllowed, SetRefPickerPresentation, type SetRefCandidate } from './set-ref';
import { retryShareVideo, useSetRefStagingStore } from './set-ref-staging';

export function shareCoverage(ids:string[], candidates:SetRefCandidate[]) {
  const recorded = new Set(ids);
  const visible = new Set(candidates.filter(item=>item.source.source==='logged' && recorded.has(item.id)).map(item=>item.id)).size;
  const total = recorded.size;
  const coverage: StudentProps<'message'>['coverage'] = !total?'no_records':!visible?'none':visible===total?'all':'partial';
  return {coverage,total,visible};
}

type Compare = (recorded:string[])=>void;
/** An empty cursor still has a meaningful denominator. The existing exercise filter is unchanged. */
export async function loadTodaySetRefCandidates(studentId: string, compare?: Compare): Promise<SetRefCandidate[]> {
  const today = gymDayText(new Date());
  const [handoff, {logs}] = await Promise.all([
    plansRepository.handoff(studentId),
    setsRepository.range(studentId, { from: today, to: addDays(today, 1), scope: 'all' }),
  ]);
  const todayLogs = logs.filter(log => log.logged_date === today);
  compare?.(todayLogs.filter(log=>!log.assumed && (log.completed || log.failed)).map(log=>log.id));
  const summary = currentPlanSummary(handoff);
  if (!summary) return [];
  const plan = await plansRepository.detail(summary.id);
  const planDay = cursorDay(plan.days);
  if (!planDay) return [];
  const [{ exercises }] = await Promise.all([exercisesRepository.list(),useVideoUploadStore.getState().hydrate()]);
  // Keep additional/repeated recorded sets too: iOS shares every returned log, not just prescription slots.
  const recordedDrafts = todayLogs.flatMap(log => {
    const exercise = planDay.exercises.find(item => item.id === log.plan_exercise_id);
    return exercise ? [{ exercise, setIndex: log.set_index, sourceLog: log }] : [];
  });
  const links = new Map(recordedDrafts.map(({sourceLog}) => [sourceLog.id,sourceLog.ready_video_id]));
  const remote = recordedDrafts.some(({sourceLog}) => sourceLog.ready_video_id === undefined)
    ? (await videosRepository.list(studentId)).videos : [];
  const videos = Object.fromEntries(Object.entries(useVideoUploadStore.getState().records).filter(([key]) => key.startsWith(`${studentId}:`)));
  return buildCandidates({ planDay, drafts: recordedDrafts, dayDate: recommendedDate(plan, planDay),
    exerciseNames: new Map(exercises.map(exercise => [exercise.id, getLocale() === 'zh-Hant' ? canonicalExerciseName(exercise) : exerciseDisplayName(exercise)])), videos }).map(candidate => {
      const planExercise = planDay.exercises.find(exercise => exercise.id === candidate.exerciseId);
      const exercise = exercises.find(exercise => exercise.id === planExercise?.exercise_id);
      const logId = candidate.source.setLogId;
      if (logId) {
        const link = links.get(logId);
        const ready = link === undefined ? remote.find(video => video.set_log_id === logId)?.id : link;
        if (ready && !candidate.video) candidate.video = { state:'ready', videoId:ready };
        if (candidate.video?.state === 'ready' && (link === null || (ready && ready !== candidate.video.videoId))) {
          // The local receipt may have been superseded or deleted on another device.
          candidate.videoUnknown = true;
          candidate.video = undefined;
        }
        // Older servers cap the gallery at 100. Missing from a full page does not prove absence.
        if (link === undefined && !candidate.video && remote.length >= 100) candidate.videoUnknown = true;
      }
      const context = {plan_day_id:planDay.id,plan_exercise_id:candidate.exerciseId,exercise_id:exercise?.id,
        set_index:candidate.source.setNumber-1,set_id:candidate.source.planSetId ?? undefined,set_log_id:candidate.source.setLogId ?? undefined};
      return { ...candidate, context, dayLabel: dayCode(planDay, plan.days), displayExerciseName: exercise ? exerciseDisplayName(exercise) : candidate.source.exerciseName };
    });
}

export function SetRefSharePicker({ conversationId, initialSetLogID, loadCandidates, onClose, onStaged }: {
  conversationId: string;
  initialSetLogID?: string | null;
  loadCandidates: (compare?:Compare) => Promise<SetRefCandidate[]>;
  onClose: () => void;
  onStaged?: () => void;
}) {
  const colors = useColors();
  const [presentation] = useState(() => new SetRefPickerPresentation());
  const [, redraw] = useReducer(value => value + 1, 0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmLock = useRef(false);
  const generation = useRef(0);
  const staged = useRef(false);
  function dismiss() {
    generation.current++;
    onClose();
  }
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [visit] = useState(()=>({owner:studentScope(),visit_id:operationId()}));
  const [reload,setReload] = useState(0);
  useEffect(()=>{
    const attempt = generation.current;
    const base = {kind:'share' as const,visit_id:visit.visit_id};
    if (visit.owner) studentAction('message',{...base,stage:'open'},visit.owner);
    return () => {
      generation.current = attempt + 1;
      if (visit.owner && !staged.current) studentAction('message',{...base,stage:'exit'},visit.owner);
    };
  },[visit, conversationId]);
  useEffect(() => {
    let live = true;
    let recorded:string[]|undefined;
    const base = {kind:'share' as const,stage:'coverage' as const,visit_id:visit.visit_id};
    void loadCandidates(ids=>{recorded=ids;}).then(candidates => {
      if (!live) return;
      if (recorded && visit.owner) studentAction('message',{...base,...shareCoverage(recorded,candidates)},visit.owner);
      presentation.load(candidates, initialSetLogID); setLoading(false);
    }).catch(() => {
      if (!live) return;
      if (visit.owner) studentAction('message',{...base,coverage:'load_failed'},visit.owner);
      setLoadFailed(true); setLoading(false);
    });
    return () => { live = false; };
  }, [loadCandidates, initialSetLogID, presentation, visit, reload]);
  const selected = presentation.selectedCandidate;
  const setRef = presentation.selectedReference;
  const video = selected?.video;
  const record = useVideoUploadStore(state => video && video.state !== 'ready' ? state.records[video.recordKey] : undefined);
  const failed = video && video.state !== 'ready' && record?.createdAt === video.createdAt && record.status === 'failed';
  const ready = video?.state === 'ready' || record?.status === 'uploaded';
  function shareEvent(stage:'selected'|'retry'|'failed') {
    const row = presentation.selectedCandidate;
    const attachment = row?.video;
    if (row && visit.owner) studentAction('message',{...row.context,visit_id:visit.visit_id,kind:'share',stage,
      is_logged:row.source.source==='logged',attachment:row.videoUnknown?undefined:!attachment?'none':attachment.state==='ready'?'included':attachment.state==='failed'?'failed':'pending'},visit.owner);
  }
  const retryLock = useRef(false);
  async function retry() {
    if (!video || video.state === 'ready' || retryLock.current) return;
    shareEvent('retry'); retryLock.current = true; setConfirming(true); setError('');
    try { await retryShareVideo(video); }
    catch (cause) { setError(t(cause instanceof Error && cause.message === 'chat.videoMissing' ? 'chat.videoMissing' : 'chat.videoFailed')); }
    finally { retryLock.current = false; setConfirming(false); }
  }
  const canSend = setRef !== null && setRefBodyAllowed(canonicalBody(setRef, question));
  async function confirm() {
    if (!selected || selected.videoUnknown || !setRef || !canSend || confirmLock.current) return;
    confirmLock.current = true; setConfirming(true); setError('');
    const attempt = generation.current;
    try {
      let video = selected.video ?? null;
      if (!video) {
        // A background upload can bind a clip while the picker is open.
        // If the attachment changed, show the new selection and ask again.
        const current = await loadCandidates();
        if (generation.current !== attempt) return;
        const fresh = current.find(row => row.id === selected.id);
        if (!fresh || fresh.videoUnknown || fresh.video) {
          presentation.load(current, selected.id);
          setError(t('chat.trainingShareFailed'));
          confirmLock.current = false;
          setConfirming(false);
          return;
        }
      }
      if (video && video.state !== 'ready') {
        const current = useVideoUploadStore.getState().records[video.recordKey];
        if (!current || current.createdAt !== video.createdAt || current.status === 'failed' || current.status === 'none') {
          setError(t('chat.videoUnavailable')); confirmLock.current = false; setConfirming(false); return;
        }
        video = { ...video, state: 'uploading', attachmentId: current.attachmentId };
        if (current.status === 'uploaded') {
          if (!current.attachmentId) { setError(t('chat.videoUnavailable')); confirmLock.current = false; setConfirming(false); return; }
          // Retain the local link for a planned slot until its actual set log is resolved.
          if (setRef.source !== 'planned') video = { state:'ready',videoId:current.attachmentId };
        }
      }
      useSetRefStagingStore.getState().stage({ conversationId, clientId: createUUID(), setRef, visitId:visit.visit_id, context:selected.context, displayExerciseName: selected.displayExerciseName, body: canonicalBody(setRef, question), video, autoSend: true });
      staged.current = true;
      dismiss(); onStaged?.();
    } catch {
      if (generation.current !== attempt) return;
      setError(t('chat.trainingShareFailed')); confirmLock.current = false; setConfirming(false);
    }
  }
  return <Modal visible animationType="slide" onRequestClose={dismiss}><Screen><KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
    <View style={{ padding: spacing.base, flexDirection: 'row', alignItems: 'center', gap: spacing.base }}>
      <Text style={{ ...font.body(fontMetrics.size17, 'bold'), color: colors.textPrimary, flex: 1 }}>{t('student.coachTab.shareVideo')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('chat.close')} onPress={dismiss} style={{ minHeight: spacing.minimumHitTarget, minWidth: spacing.minimumHitTarget, alignItems: 'center', justifyContent: 'center' }}>
        <MaterialCommunityIcons name="close" size={spacing.lg} color={colors.textPrimary} />
      </Pressable>
    </View>
    {loading ? <ActivityIndicator color={colors.gold500} style={{ flex: 1 }} /> : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.base, gap: spacing.lg }}>
      <Text style={{ ...font.body(fontMetrics.size17), color: colors.textPrimary }}>{t('chat.whichSet')}</Text>
      {!presentation.candidates.length ? <View style={{ gap: spacing.base }}>
        <Text style={{ ...font.body(fontMetrics.size20, 'bold'), color: colors.textPrimary }}>{t(loadFailed ? 'chat.trainingLoadFailed' : 'chat.noShareableSets')}</Text>
        {loadFailed ? <PickerButton label={t('student.videoDelivery.retryNow')} disabled={false} onPress={()=>{ setLoading(true); setLoadFailed(false); setReload(n=>n+1); }} /> : null}
        {!loadFailed ? <Text style={{ ...font.body(fontMetrics.size15), color: colors.textSecondary }}>{t('chat.noShareableSetsDescription')}</Text> : null}
      </View> : null}
      {presentation.groups.map(group => <View key={group.id} style={{ padding: spacing.md, gap: spacing.md, backgroundColor: colors.surfaceElevated, borderRadius: radius.card }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Text style={{ ...font.body(fontMetrics.size17, 'bold'), color: colors.textPrimary, flex: 1 }}>{group.exerciseName}</Text>
          <Text style={{ ...font.mono(fontMetrics.size12), color: colors.textSecondary }}>{group.dayLabel}</Text>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {group.cells.map(cell => <View key={cell.id} style={{ width: '33.333%', padding: spacing.point2 }}>
            <Pressable accessibilityRole="radio" disabled={confirming} accessibilityLabel={`${cell.title}, ${cell.metrics}, ${cell.status}`} accessibilityState={{ selected: cell.id === selected?.id }}
              onPress={() => { presentation.select(cell.id); shareEvent('selected'); if (presentation.selectedCandidate?.video?.state==='failed') shareEvent('failed'); setError(''); redraw(); }}
              style={{ flex: 1, padding: spacing.sm, gap: spacing.xs, borderRadius: radius.control, borderWidth: spacing.point2, borderColor: cell.id === selected?.id ? colors.textPrimary : colors.borderDefault, backgroundColor: colors.surfaceCard }}>
              <Text style={{ ...font.body(fontMetrics.size13, 'bold'), color: colors.textPrimary }}>{cell.title}</Text>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ ...font.body(fontMetrics.size12), color: colors.textPrimary }}>{cell.metrics}</Text>
              <Text style={{ ...font.body(fontMetrics.size11), color: colors.textSecondary }}>{cell.status}</Text>
            </Pressable>
          </View>)}
        </View>
      </View>)}
      <View style={{ gap: spacing.sm }}>
        <Text style={{ ...font.body(fontMetrics.size17, 'bold'), color: colors.textPrimary }}>{t('chat.yourQuestion')}</Text>
        <TextInput accessibilityLabel={t('chat.yourQuestion')} multiline editable={!confirming} value={question} onChangeText={setQuestion} maxLength={4000}
          placeholder={t('chat.questionPlaceholder')} placeholderTextColor={colors.textTertiary}
          style={{ ...font.body(fontMetrics.size17), color: colors.textPrimary, padding: spacing.md, minHeight: spacing.minimumHitTarget * 2, textAlignVertical: 'top', borderWidth: spacing.point1, borderColor: colors.borderDefault, borderRadius: radius.control }} />
      </View>
      {selected?.video ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ flex: 1, gap: spacing.xs }}><Text style={{ ...font.body(fontMetrics.size17), color: colors.textPrimary }}>{t('chat.includeVideo')}</Text><Text style={{ ...font.body(fontMetrics.size12), color: failed ? colors.danger : colors.textSecondary }}>{t(ready ? 'chat.videoReady' : failed ? 'chat.videoFailed' : 'chat.videoUploading')}</Text></View>
      </View> : null}
      {error || (selected && !canSend) ? <Text style={{ ...font.body(fontMetrics.size13), color: colors.danger }}>{error || t(setRef ? 'student.studentBlackGoldChatView.copy005' : 'chat.invalidSetRecord')}</Text> : null}
      <Text style={{ ...font.body(fontMetrics.size12), color: colors.textSecondary }}>{presentation.sendSummary}</Text>
      {selected?.videoUnknown ? <>
        <Text accessibilityRole="alert" style={{...font.body(14),color:colors.danger}}>{t('chat.checkVideoAgain')}</Text>
        <PickerButton label={t('student.videoDelivery.retryNow')} disabled={false} onPress={()=>{ setLoading(true); setLoadFailed(false); setReload(n=>n+1); }} />
      </> : failed ? <PickerButton label={t('chat.retryVideoUpload')} onPress={retry} disabled={confirming} busy={confirming} />
        : <PickerButton label={t('chat.sendToCoach')} onPress={confirm} disabled={!canSend || confirming} busy={confirming} />}
    </ScrollView>}
  </KeyboardAvoidingView></Screen></Modal>;
}

function PickerButton({ label, onPress, disabled, busy = false }: { label: string; onPress: () => void; disabled: boolean; busy?: boolean }) {
  const colors = useColors();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={{ minHeight: spacing.xxl, padding: spacing.md, backgroundColor: colors.goldCTA, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}>
    {busy ? <ActivityIndicator color={colors.ctaText} /> : <Text style={{ ...font.body(fontMetrics.size17, 'bold'), color: colors.ctaText }}>{label}</Text>}
  </Pressable>;
}
