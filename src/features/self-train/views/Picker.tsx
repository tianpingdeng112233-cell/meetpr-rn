import { DAY_LIMIT } from '../store';
import { uuid } from 'expo-modules-core';
import { autoName, nameLimit } from '../calculations';
import { ActionButton, Icon, Label, layout, titleOf } from './common';
import { useRouter } from 'expo-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { font, MeetPRMark, useColors } from '@/design';
import { ExercisePicker } from '@/features/exercise-picker';
import { t } from '@/i18n';
import { useSelf } from '../context';

export type Selection = {
  intent: 'day' | 'start' | 'add' | 'exercises';
  confirm: (ids: string[]) => void;
};

export function Picker({ intent, confirm, close }: Selection & { close?: () => void }) {
  const {
    state: { active, catalog, workouts, coached, days },
    store,
  } = useSelf();
  const router = useRouter();
  const c = useColors();
  const [selected, select] = useState<readonly string[]>([]);
  const [name, rename] = useState('');
  const creating = intent === 'day';
  const limit = nameLimit();
  // The default editable header caps titles at 12. English allows 24.
  const longTitle = creating && limit > 12;
  const suggested = autoName(selected.map((id) => catalog[id]).filter(Boolean), days.length + 1);
  const saving = useRef(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function createDay(ids: readonly string[]) {
    if (!mounted.current || saving.current) return;
    saving.current = true;
    const id = uuid.v4();
    const saved = await store.setDay(id, ({ days, catalog, workouts, coached }) => {
      const used = new Set([
        ...days.map((d) => d.name),
        ...Object.values(workouts)
          .concat(coached)
          .map((w) => titleOf(w, catalog)),
      ]);
      const base = name?.trim() || autoName(ids.map((key) => catalog[key]).filter(Boolean), days.length + 1);
      let title = base.slice(0, limit);
      for (let n = 2; used.has(title); n++) {
        const suffix = ' ' + n;
        title = base.slice(0, limit - suffix.length).trimEnd() + suffix;
      }
      return { id, name: title, position: (days.at(-1)?.position ?? -1) + 1, exercise_ids: [...ids] };
    });
    if (!saved) saving.current = false;
    else if (mounted.current) confirm([...ids]);
  }
  const [status, setStatus] = useState<'loading' | 'failed' | 'ready'>('loading');
  function retry() {
    setStatus('loading');
    void store.loadCatalog(true).then(
      () => setStatus('ready'),
      () => setStatus('failed'),
    );
  }
  useEffect(() => {
    void store.loadCatalog().then(
      () => setStatus('ready'),
      () => setStatus('failed'),
    );
  }, [store]);
  const exercises = useMemo(() => Object.values(catalog).filter((e) => !e.created_by_coach_id), [catalog]);
  const counts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const w of [...Object.values(workouts), ...coached]) {
      for (const e of w.exercises)
        if (e.sets.some((row) => row.completed_at)) result[e.exercise_id] = (result[e.exercise_id] ?? 0) + 1;
    }
    return result;
  }, [workouts, coached]);
  const adding = intent === 'add' || (intent === 'exercises' && !!active);
  const added = t('picker.added');
  const blocked = adding && active ? active.exercises : [];
  const tab = intent === 'exercises';
  const feedback = (missing?: string) =>
    router.push({ pathname: '/profile/feedback', params: missing ? { missing } : { from: 'picker' } });
  const feedbackButton = (
    <ActionButton
      id="exercise-feedback"
      title={t('profile.feedback')}
      icon="message-outline"
      style={{ minHeight: 44 }}
      onPress={() => feedback()}
    />
  );
  const header = tab ? (
    <View
      style={[
        layout.row,
        { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 14, alignItems: 'flex-end' },
      ]}
    >
      <View style={{ flex: 1, gap: 8 }}>
        <MeetPRMark testID="exercise-wordmark" height={20} />
        <Label size={32} bold fit>
          {t('self.tab.exercises')}
        </Label>
      </View>
      {feedbackButton}
    </View>
  ) : longTitle ? (
    <View style={[layout.row, { marginHorizontal: 14, marginTop: 4, marginBottom: 12 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('history.close')}
        style={[layout.middle, { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceCard }]}
        onPress={close}
      >
        <Icon name="close" size={20} color={c.textPrimary} />
      </Pressable>
      <View style={[layout.row, { flex: 1, justifyContent: 'center', gap: 5 }]}>
        <TextInput
          testID="picker-title"
          style={{
            ...font.body(17, 'bold'),
            flexShrink: 1,
            minHeight: 44,
            padding: 0,
            color: c.textPrimary,
            textAlign: 'center',
          }}
          accessibilityLabel={name || suggested}
          placeholder={suggested}
          placeholderTextColor={c.textPrimary}
          selectTextOnFocus
          maxLength={limit}
          value={name}
          onChangeText={rename}
        />
        <Icon name="pencil-outline" size={15} color={c.textMuted} />
      </View>
      {feedbackButton}
    </View>
  ) : undefined;
  return (
    <View style={{ flex: 1 }}>
      <ExercisePicker
        header={header}
        exercises={exercises}
        counts={counts}
        blocked={Object.fromEntries(blocked.map((e) => [e.exercise_id, { subtitle: added, message: added }]))}
        onSelectionChange={(ids) => {
          select(ids);
          if (!name.trim()) rename('');
        }}
        confirmDisabled={(creating && days.length >= DAY_LIMIT) || selected.length + blocked.length > 30}
        onTitleChange={creating && !longTitle ? rename : undefined}
        title={creating ? name : t('picker.title')}
        titlePlaceholder={creating ? suggested : undefined}
        searchPlaceholder={t('picker.search')}
        confirmLabel={(n) => t(creating ? 'picker.create' : adding ? 'picker.join' : 'picker.start', [n])}
        emptyLabel={t(creating ? 'picker.createEmpty' : 'picker.startEmpty')}
        buttonColors={{ background: c.selfAction, border: c.gold500, text: c.finishInk }}
        loading={!exercises.length && status === 'loading'}
        onRetry={!exercises.length && status === 'failed' ? retry : undefined}
        onClose={close}
        bottomInset={close ? undefined : 0}
        onConfirm={creating ? createDay : (ids) => confirm([...ids])}
        onFeedback={feedback}
      />
      {!!exercises.length && status === 'failed' && (
        <ActionButton
          id="retry-catalog"
          secondary
          title={t('student.bindGateView.copy003')}
          onPress={retry}
        />
      )}
    </View>
  );
}
