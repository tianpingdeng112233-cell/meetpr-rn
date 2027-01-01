import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { uuid } from 'expo-modules-core';
import { Screen, useColors } from '@/design';
import { RestTimer } from '@/features/training/RestTimer';
import { t } from '@/i18n';
import { useSelf } from '../context';
import { currentMove, start } from '../engine';
import { history, inHistory } from '../store';
import { Choice } from './Mode';
import { Shell, trainingDays, type Tab, type Begin } from './Shell';
import { Label, layout, titleOf, type Notice } from './common';
import { Training } from './Training';
import { Completion } from './Completion';

import { Picker, type Selection } from './Picker';

export function SelfRoot({ focused = true }: { focused?: boolean }) {
  const [picker, pick] = useState<Selection>();
  const openPicker = (intent: Selection['intent'], confirm: Selection['confirm']) =>
    pick({ intent, confirm });
  const { state: s, store } = useSelf();
  const c = useColors();
  const [tab, setTab] = useState<Tab>('home');
  const [screen, show] = useState<'tabs' | 'workout' | 'reward' | 'review'>('tabs');
  const [result, setResult] = useState('');
  const [notice, notify] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const [restOpen, setRestOpen] = useState(0);
  const w = s.active;
  const done = inHistory(s.workouts[result]) ? s.workouts[result] : undefined;
  if ((screen === 'reward' || screen === 'review') && !done) {
    show('tabs');
    notify(undefined);
  }
  const home = useCallback(() => {
    show('tabs');
    setTab('home');
    notify(undefined);
    void store.flush();
  }, [store]);
  const resume = useCallback(async () => {
    const active = store.snapshot().active;
    if (!active) return;
    await store.act(latest => latest.pausedAt !== null ? { type: 'resume' } : undefined, Date.now(), active)
      .catch(() => undefined);
    if (store.snapshot().active?.id === active.id) show('workout');
  }, [store]);
  useEffect(
    () =>
      store.listenForRest(() => {
        if (!store.snapshot().active) return;
        pick(undefined);
        // Close the covering panels only. An unsaved recording must stay on its preview.
        setRestOpen(n => n + 1);
        void resume();
      }),
    [resume, store],
  );
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(undefined), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!focused) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (picker) {
        pick(undefined);
        return true;
      }
      if (screen === 'workout' && w) return false;
      if (screen === 'tabs' && tab === 'home') { BackHandler.exitApp(); return true; }
      home();
      return true;
    });
    return () => listener.remove();
  }, [screen, w, tab, home, picker, focused]);
  async function openWorkout(target: Parameters<typeof store.switchWorkout>[0]) {
    const switched = await store.switchWorkout(target);
    if (!switched || store.snapshot().active?.id !== switched.next.id) return;
    const { previous, next } = switched;
    show('workout');
    if (previous)
      notify({
        switching: true,
        message: t('self.home.switched', [titleOf(next, s.catalog)]),
        undo: () => store.undoSwitch(next.id),
      });
  }
  const begin: Begin = request => openWorkout(latest => {
    const list = history(latest);
    const id = uuid.v4();
    const now = Date.now();
    if ('repeatId' in request) {
      const repeat = list.find(w => w.id === request.repeatId);
      if (!repeat) return;
      const ids = repeat.exercises.filter(e => e.sets.some(r => r.completed_at)).map(e => e.exercise_id);
      return start(id, ids, now, [repeat], repeat.name);
    }
    if ('dayId' in request) {
      const day = trainingDays(list, latest.catalog, latest.days).find(d => d.id === request.dayId);
      if (!day) return;
      const ids = [...day.exercise_ids, ...(day.last?.exercises.map(e => e.exercise_id) ?? [])];
      return start(id, ids, now, list, day.name, undefined, day.id);
    }
    return start(id, request.ids, now, list, null, request.past);
  });
  const move = w && currentMove(w);
  const toast = notice && (
    <View
      style={[
        layout.row,
        {
          paddingHorizontal: 18,
          paddingVertical: 6,
          borderRadius: 26,
          minHeight: 44,
          backgroundColor: c.ctaFill,
        },
      ]}
    >
      {!!notice.message && <Label size={14} color={c.inkOnCTAFill}>{notice.message}</Label>}
      {notice.undo && (
        <Pressable
          testID="undo"
          hitSlop={6}
          onPress={async () => {
            if (await notice.undo?.()) notify(current => current === notice ? undefined : current);
          }}
          disabled={notice.switching && s.undo?.kind !== 'switch'}
        >
          <Label bold color={c.gold300}>
            {t('self.home.undo')}
          </Label>
        </Pressable>
      )}
    </View>
  );
  if (s.choice)
    return (
      <Screen>
        <Choice />
      </Screen>
    );
  const foreground = picker ? (
    <Picker
      {...picker}
      close={() => pick(undefined)}
      confirm={(ids) => {
        pick(undefined);
        return picker.confirm(ids);
      }}
    />
  ) : screen === 'workout' && w ? (
    <Training
      key={w.id}
      dismissSignal={restOpen}
      w={w}
      openPicker={openPicker}
      busy={setBusy}
      notify={notify}
      collapse={() => show('tabs')}
      finished={(id, filled, undo) => {
        setResult(id);
        show('reward');
        notify(
          undo
            ? {
                message: filled ? t('self.workout.filled', [filled]) : '',
                undo: async () => {
                  if (!(await undo())) return false;
                  show('workout');
                  return true;
                },
              }
            : undefined,
        );
      }}
    />
  ) : (screen === 'reward' || screen === 'review') && done ? (
    <Completion notice={toast} w={done} review={screen === 'review'} report={() => show('review')} home={home} />
  ) : null;
  return (
    <Screen
      testID="self-surface"
      importantForAccessibility={focused ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!focused}
      edges={
        picker ? [] : screen === 'tabs' && (tab === 'exercises' || tab === 'history') ? ['bottom'] : undefined
      }
    >
      {foreground}
      <View
        testID="self-tabs"
        collapsable={false}
        style={{ flex: 1, display: foreground ? 'none' : 'flex' }}
        importantForAccessibility={foreground ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={!!foreground}
      >
        {!foreground && (
          <Shell
            focused={focused && !notice && !busy}
            reopen={openWorkout}
            notify={notify}
            tab={tab}
            setTab={setTab}
            begin={begin}
            openPicker={openPicker}
            resume={resume}
          />
        )}
      </View>
      {w && !w.backfilled && (
        <RestTimer
          key={w.id}
          studentId={store.owner}
          selfWorkoutId={w.id}
          dismissSignal={restOpen}
          visible={screen === 'workout' && !!w.exercises.length && !busy && !picker}
          accessory={!!move && !s.catalog[move.exercise_id]?.main_lift_family}
          savedRest={w.pausedAt !== null ? null : w.rest}
          onDeadline={(deadline) => {
            if (w.rest)
              void store
                .act(latest => ({
                  type: 'rest',
                  rest: deadline && latest.rest ? { ...latest.rest, ...deadline } : null,
                }), Date.now(), w)
                .catch(() => undefined);
          }}
        />
      )}
      {toast && screen !== 'reward' && (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            ...(busy ? { top: '10%' } : { bottom: 125 }),
            alignSelf: 'center',
            maxWidth: '95%',
          }}
        >
          {toast}
        </View>
      )}
    </Screen>
  );
}
