import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { uuid } from 'expo-modules-core';
import { Screen, useColors } from '@/design';
import { RestTimer } from '@/features/training/RestTimer';
import { t } from '@/i18n';
import { useSelf } from '../context';
import { currentMove, checked, start } from '../engine';
import { history } from '../store';
import { Choice } from './Mode';
import { Shell, type Tab, type Begin } from './Shell';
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
  const w = s.active;
  const done = s.workouts[result];
  const home = useCallback(() => {
    show('tabs');
    setTab('home');
    notify(undefined);
    void store.flush();
  }, [store]);
  const resume = useCallback(async () => {
    const active = store.snapshot().active;
    if (!active) return;
    if (active.pausedAt !== null)
      await store.act({ type: 'resume' }, Date.now(), active).catch(() => undefined);
    if (store.snapshot().active?.id === active.id) show('workout');
  }, [store]);
  useEffect(
    () =>
      store.listenForRest(() => {
        if (store.snapshot().active) void resume();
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
        switching: !next.original,
        message: t('self.home.switched', [titleOf(next, s.catalog)]),
        undo: () => store.undoSwitch(next, previous),
      });
  }
  const begin: Begin = (ids, name, dayId, past, repeat) =>
    openWorkout(
      start(uuid.v4(), ids, Date.now(), repeat ? [repeat] : history(store.snapshot()), name, past, dayId),
    );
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
          onPress={() => {
            notice.undo?.();
            notify(undefined);
          }}
          disabled={!!w && !!checked(w).length && notice.switching}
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
                  if (!(await undo())) return;
                  show('workout');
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
          visible={screen === 'workout' && !!w.exercises.length && !busy && !picker}
          accessory={!!move && !s.catalog[move.exercise_id]?.main_lift_family}
          savedRest={w.pausedAt !== null ? null : w.rest}
          onDeadline={(deadline) => {
            if (w.rest)
              void store
                .act({ type: 'rest', rest: deadline ? { ...w.rest, ...deadline } : null }, Date.now(), w)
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
