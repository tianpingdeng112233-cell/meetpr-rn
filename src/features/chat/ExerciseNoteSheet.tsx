import { operationId, studentScope } from '@/analytics/student-action';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { Text, TextInput, View } from 'react-native';
import { AppButton, font, useColors } from '@/design';
import { t } from '@/i18n';
import type { ExerciseRef } from '@/api/domains/chat';
import { isContentBlocked } from '@/api/client';
import { blockedExerciseDraft, enqueueExerciseNote, exerciseNoteBody, reportNote, type NoteVisit } from './exercise-note-outbox';
import { coachFeedback } from '@/navigation/student-feedback';

type EditorProps = { phase?:NoteVisit['phase']; studentId: string; coachId: string; reference: ExerciseRef; onClose: () => void };

export function ExerciseNoteSheet(props: EditorProps) {
  const { exercise_id, plan_exercise_id, plan_day_id, day_date } = props.reference;
  const key = JSON.stringify([props.studentId, props.coachId, exercise_id, plan_exercise_id, plan_day_id, day_date]);
  return <ExerciseNoteEditor key={key} {...props} />;
}

function ExerciseNoteEditor({ studentId, coachId, reference, onClose, phase = 'unknown' }: EditorProps) {
  const colors = useColors();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [impression] = useState(() => {
    const owner = studentScope();
    const visit_id = operationId();
    return {reference, visit: owner && visit_id ? { owner, visit_id, phase } : undefined};
  });
  const confirmed = useRef(false);
  useEffect(() => {
    reportNote(impression.reference, impression.visit, 'open');
    return () => { if (!confirmed.current) reportNote(impression.reference, impression.visit, 'exit'); };
  }, [impression]);
  const edited = useRef(false);
  const active = useRef(true);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  function close() {
    if (!active.current) return;
    active.current = false;
    onClose();
  }
  async function send() {
    setSending(true);
    setError('');
    try {
      confirmed.current = true;
      if (impression.visit) await enqueueExerciseNote(studentId, coachId, reference, text, impression.visit);
      else await enqueueExerciseNote(studentId, coachId, reference, text);
      if (active.current) {
        close();
        coachFeedback.toast(t('training.allDay.noteSent'), true);
      }
    } catch (cause) {
      if (active.current) {
        setSending(false);
        setError(t(isContentBlocked(cause) ? 'chat.contentBlocked' : 'chat.sendFailed'));
      }
    }
  }
  useEffect(() => {
    let live = true;
    void blockedExerciseDraft(studentId, coachId, reference).then(value => {
      if (live && !edited.current && value !== null) { setText(value); setError(t('chat.contentBlocked')); }
    }).catch(() => {});
    return () => { live = false; };
  }, [studentId, coachId, reference]);
  return <Modal transparent visible animationType="fade" onRequestClose={close}>
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.numberPadScrim }}>
      <View style={{ padding: 20, gap: 16, borderRadius: 20, width: '100%', maxWidth: 480, alignSelf: 'center', backgroundColor: colors.surfaceCard }}>
        <Text style={{ ...font.body(18, 'bold'), color: colors.textPrimary }}>{t('training.allDay.note', [reference.exercise_name])}</Text>
        <TextInput multiline autoFocus cursorColor={colors.goldText} value={text} editable={!sending} onChangeText={value => { edited.current = true; setText(value); setError(''); }} placeholder={t('training.allDay.notePlaceholder')} placeholderTextColor={colors.textMuted} maxLength={4000 - exerciseNoteBody(reference, '').length} style={{ minHeight: 110, color: colors.textPrimary, ...font.body(16), textAlignVertical: 'top' }} />
        {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
        <AppButton label={t('training.allDay.send')} disabled={sending || !text.trim()} onPress={() => { void send(); }} />
        <AppButton variant="link" chevron={false} label={t('designSystem.action.cancel')} onPress={close} />
      </View>
    </View>
  </Modal>;
}
