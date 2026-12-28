import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { coachAlert, Modal } from '@/navigation/student-visibility';
import type { PlanDay, SetLog } from '@/api/domains';
import { ExercisePicker, type ExercisePickerProps } from '@/features/exercise-picker';
import { FeedbackForm } from '@/features/profile/FeedbackForm';
import { t } from '@/i18n';
import { practiceCounts } from './exercise-picker';

type Props = Pick<ExercisePickerProps, 'exercises' | 'loading' | 'onRetry'> & {
  history: readonly SetLog[];
  days?: readonly PlanDay[];
  planned: string[];
  added: string[];
  onClose: () => void;
  onConfirm: (ids: readonly string[]) => Promise<void>;
};

export function AddExercises({ history, days, planned, added, onClose, onConfirm, ...catalog }: Props) {
  const [feedback, setFeedback] = useState<string>();
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);
  const counts = useMemo(() => practiceCounts(history, days), [history, days]);
  const blocked = Object.fromEntries([...added, ...planned].map(id => [id, planned.includes(id)
    ? { subtitle: t('student.added.planned'), message: t('student.added.inPlan') }
    : { subtitle: t('student.added.alreadyAdded'), message: t('student.added.alreadyAdded') }]));
  const close = () => { if (!locked.current) onClose(); };
  const confirm = async (ids: readonly string[]) => {
    if (locked.current) return;
    locked.current = true;
    setSaving(true);
    try { await onConfirm(ids); }
    catch { coachAlert(t('student.firstRun.saveError')); }
    finally { locked.current = false; setSaving(false); }
  };
  return <Modal visible animationType="slide" onRequestClose={feedback === undefined ? close : () => setFeedback(undefined)}>
    <View style={{ flex: 1, display: feedback === undefined ? 'flex' : 'none' }}>
      <ExercisePicker {...catalog} title={t('student.added.addExercise')} searchPlaceholder={t('student.added.search')}
        counts={counts} blocked={blocked} confirmDisabled={saving} onConfirm={confirm} onClose={close}
        onFeedback={query => setFeedback(query ? t('feedback.missing', [query]) : '')}
        confirmLabel={n => t(n === 1 ? 'student.added.join.one' : 'student.added.join', [n])}
        emptyLabel={t('student.added.choose')} />
    </View>
    {feedback !== undefined && <FeedbackForm topic="catalog" initialMessage={feedback} onBack={() => setFeedback(undefined)} />}
  </Modal>;
}
