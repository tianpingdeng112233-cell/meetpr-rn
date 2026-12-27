import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { uuid } from 'expo-modules-core';
import { Screen, useColors } from '@/design';
import { RestTimer } from '@/features/training/RestTimer';
import { listenForRestNotificationOpen } from '@/features/training/rest-timer-notification';
import { t } from '@/i18n';
import { useSelf } from '../context';
import { checked, start } from '../engine';
import { history } from '../store';
import { Choice } from './Mode';
import { Shell, type Tab, type Begin } from './Shell';
import { Label, layout, titleOf, type Notice } from './common';
import { Training } from './Training';
import { Completion } from './Completion';

import { Picker, type Selection } from './Picker';

export function SelfRoot() {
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
    if (store.snapshot().active?.pausedAt != null) await store.act({ type: 'resume' });
    show('workout');
  }, [store]);
  useEffect(
    () =>
      listenForRestNotificationOpen(() => {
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
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (picker) {
        pick(undefined);
        return true;
      }
      if (screen === 'workout' && w) return false;
      if (screen === 'tabs' && tab === 'home') return false;
      home();
      return true;
    });
    return () => listener.remove();
  }, [screen, w, tab, home, picker]);
  const begin: Begin = async (ids, name, dayId, past, repeat) => {
    const next = start(uuid.v4(), ids, Date.now(), repeat ? [repeat] : history(s), name, past, dayId);
    if (!(await store.replace(next))) return;
    show('workout');
    if (w)
      notify({
        switching: true,
        message: t('self.home.switched', [titleOf(next, s.catalog)]),
        undo: () => void store.replace(w, true),
      });
  };
  async function reopen(id: string) {
    const draft = store.snapshot().active;
    if (!(await store.continue(id))) return;
    const continued = store.snapshot().active;
    if (draft && continued)
      notify({
        message: t('self.home.switched', [titleOf(continued, s.catalog)]),
        undo: () => store.undoContinue(continued, draft),
      });
    show('workout');
  }
  const move = w?.exercises.find((e) => e.sets.some((s) => !s.completed_at)) ?? w?.exercises.at(-1);
  if (s.choice)
    return (
      <Screen>
        <Choice />
      </Screen>
    );
  return (
    <Screen
      edges={
        picker ? [] : screen === 'tabs' && (tab === 'exercises' || tab === 'history') ? ['bottom'] : undefined
      }
    >
      {picker ? (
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
          finished={(id, before, filled) => {
            setResult(id);
            show('reward');
            notify(
              filled
                ? {
                    message: t('self.workout.filled', [filled]),
                    undo: async () => {
                      await store.restore(before);
                      show('workout');
                    },
                  }
                : undefined,
            );
          }}
        />
      ) : (screen === 'reward' || screen === 'review') && done ? (
        <Completion w={done} review={screen === 'review'} report={() => show('review')} home={home} />
      ) : (
        <Shell
          reopen={reopen}
          notify={notify}
          tab={tab}
          setTab={setTab}
          begin={begin}
          openPicker={openPicker}
          resume={resume}
        />
      )}
      {w && !w.backfilled && (
        <RestTimer
          key={w.id}
          studentId={store.owner}
          visible={screen === 'workout' && !!w.exercises.length && !busy && !picker}
          accessory={!!move && !s.catalog[move.exercise_id]?.main_lift_family}
          savedRest={w.pausedAt !== null ? null : w.rest}
          onDeadline={(deadline) => {
            if (w.rest) void store.act({ type: 'rest', rest: deadline ? { ...w.rest, ...deadline } : null });
          }}
        />
      )}
      {notice && (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            bottom: busy ? '48%' : screen === 'reward' ? '18%' : 125,
            alignSelf: 'center',
            maxWidth: '95%',
          }}
        >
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
            <Label size={14} color={c.inkOnCTAFill}>
              {notice.message}
            </Label>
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
        </View>
      )}
    </Screen>
  );
}
