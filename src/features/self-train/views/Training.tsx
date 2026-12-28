import { Help } from '@/features/glossary';
import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { font, useColors, GradientFill } from '@/design';
import { NumberPad } from '@/design/NumberPad';
import { t } from '@/i18n';
import { RIR_KEYS } from '@/features/training/constants';
import { effortExplainerFor } from '@/features/training/effort-explainer';
import { allowRecorder } from '@/features/permissions/recording-permission';
import { CameraRecorder } from '@/features/training/video-upload/CameraRecorder';
import { readRestPreference } from '@/features/settings/storage';
import { durationText, defaultRestPreference } from '@/features/settings/rest-timer';
import { resolveRestSeconds } from '@/features/training/policy';
import { useSelf } from '../context';
import { history, type Target } from '../store';
import { elapsed, uncheckedWorking, historyFor, prefill, type Workout, type Row } from '../engine';
import { nameLimit, setSummary } from '../calculations';
import {
  ActionButton,
  Icon,
  Label,
  Panel,
  dateText,
  exerciseTitle,
  layout,
  progress,
  titleOf,
  useNow,
  type Notice,
} from './common';
import { AlbumPlayer, videoSelection, watchLabel } from './AlbumPlayer';
import { Swipe } from './Swipe';
import type { OpenPicker } from './Shell';

// RestTimer floats over the list. Backfilled workouts never show its 76dp ring.
const ringDiameter = 76;

type Field = 'weight_kg' | 'reps';
type Focus = Target & { key: number; field: Field };
function rowTarget(w: Workout, i: number, j: number) {
  const move = w.exercises[i];
  return { workoutId: w.id, exerciseId: move.exercise_id, key: move.sets[j].key };
}
type Props = {
  w: Workout;
  collapse: () => void;
  finished: (id: string, filled: number, undo?: () => Promise<boolean>) => void;
  notify: (notice: Notice) => void;
  openPicker: OpenPicker;
  busy: (value: boolean) => void;
  dismissSignal?: number;
};
function NumericField({
  field,
  s,
  active,
  tap,
  text,
}: {
  field: Field;
  s: Row;
  active: boolean;
  tap: () => void;
  text?: string;
}) {
  const c = useColors();
  const { fontScale } = useWindowDimensions();
  const weight = field === 'weight_kg';
  const confirmed = s.completed_at || s.edited?.[field];
  const filledRpe = weight && !!s.rpe;
  const title = weight ? (s.rpe ? 'RPE ' + s.rpe : s.completed_at ? '' : 'RPE') : t('self.workout.reps');
  const chip = (label: string, bottom = false) => {
    const rated = filledRpe && !bottom;
    const backgroundColor = rated
      ? active
        ? c.gold500
        : c.calendarLabel
      : active
        ? c.selfAction
        : c.surfaceRaised;
    const color = rated && active ? c.inkOnCTAFill : rated || active ? c.finishInk : c.textSecondary;
    return (
      <View
        style={{
          position: 'absolute',
          right: bottom ? 12 : undefined,
          top: bottom ? undefined : -8 * fontScale,
          bottom: bottom ? -8 * fontScale : undefined,
          backgroundColor,
          borderRadius: 10,
          paddingHorizontal: 7,
        }}
      >
        <Label size={11} fit bold color={color}>
          {label}
        </Label>
      </View>
    );
  };
  return (
    <Pressable
      testID={field + '-' + s.key}
      accessibilityRole="button"
      accessibilityLabel={weight ? 'kg' : title}
      onPress={tap}
      style={[
        layout.middle,
        {
          flex: weight ? 1.45 : 1,
          minHeight: 42 * Math.max(1, fontScale),
          borderColor: active ? c.gold500 : c.borderStrong,
          borderWidth: 1.2,
          borderRadius: 10,
        },
      ]}
    >
      <Label
        fit
        style={font.mono(18, confirmed ? 'bold' : 'regular')}
        color={confirmed ? c.textPrimary : c.pickerMuted}
      >
        {text ?? s[field] ?? ''}
      </Label>
      {!!title && chip(title)}
      {weight && chip('kg', true)}
    </Pressable>
  );
}
function Timer({ w }: { w: Workout }) {
  const now = useNow();
  return (
    <Label mono size={14}>
      {w.backfilled ? dateText(w.workout_date) : durationText(elapsed(w, now))}
    </Label>
  );
}
export function Training({ w, collapse, finished, notify, openPicker, busy, dismissSignal = 0 }: Props) {
  const { store, state } = useSelf();
  const { catalog } = state;
  const c = useColors();
  const { fontScale } = useWindowDimensions();
  const expandedId = w.expanded === undefined ? w.exercises[0]?.exercise_id : w.expanded;
  const expand = (id?: string) => void store.expand(w.id, id).catch(() => undefined);
  const open = w.exercises.findIndex(e => e.exercise_id === expandedId);
  const exercise = (i: number) => ({ workoutId: w.id, exerciseId: w.exercises[i].exercise_id });
  const [focus, select] = useState<Focus>();
  const [input, setInput] = useState<string>();
  const [showHistory, setHistory] = useState<string>();
  const [camera, record] = useState<ReturnType<typeof rowTarget>>();
  const [selection, watch] = useState<ReturnType<typeof videoSelection>>();
  const [pendingCamera, requestCamera] = useState<Required<Target>>();
  // Ask for camera access after the full-screen player has unmounted.
  useEffect(() => {
    if (!pendingCamera) return;
    let live = true;
    void allowRecorder(true).catch(() => false).then(allowed => {
      if (!live) return;
      requestCamera(undefined);
      if (allowed) record(pendingCamera);
    });
    return () => { live = false; };
  }, [pendingCamera]);
  const recording = !!camera;
  useEffect(() => recording ? store.holdRecorder() : undefined, [recording, store]);
  const [dialog, ask] = useState(false);
  const [always, setAlways] = useState(false);
  const [drag, dragging] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null!);
  const editingRow = useRef<View>(null);
  const viewport = useRef(0);
  const focusedMove = w.exercises.findIndex((e) => e.exercise_id === focus?.exerciseId);
  const focusedRow = w.exercises[focusedMove]?.sets.findIndex((s) => s.key === focus?.key) ?? -1;
  const selected = focus && w.exercises[focusedMove]?.sets[focusedRow];
  const rows = w.exercises.flatMap((e) => e.sets);
  const missing = rows.filter(uncheckedWorking).length;
  const p = progress(w);
  const list = history(state);
  const currentName = titleOf(w, catalog);
  const closePad = () => {
    select(undefined);
    setInput(undefined);
  };
  const [lastDismiss, setLastDismiss] = useState(dismissSignal);
  if (lastDismiss !== dismissSignal) {
    setLastDismiss(dismissSignal);
    watch(undefined);
    requestCamera(undefined);
    closePad();
    setHistory(undefined);
    setEditingName(false);
    ask(false);
  }
  useEffect(() => {
    if (dismissSignal) Keyboard.dismiss();
  }, [dismissSignal]);
  const pad = (target: ReturnType<typeof rowTarget>, field: Field) => {
    Keyboard.dismiss();
    expand(target.exerciseId);
    setInput(undefined);
    select({ ...target, field });
  };
  useEffect(() => {
    busy(!!focus || !!camera || dialog || !!showHistory || editingName);
    return () => busy(false);
  }, [busy, focus, camera, dialog, showHistory, editingName]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (focus) closePad();
      else collapse();
      return true;
    });
    return () => sub.remove();
  }, [focus, collapse]);
  const add = async (index: number, field: Field = 'weight_kg') => {
    const result = await store.apply(exercise(index), (i) => ({ type: 'addSet', i }));
    if (result && result.after !== result.before)
      pad(rowTarget(result.after, result.i, result.after.exercises[result.i].sets.length - 1), field);
  };
  const check = async (target: ReturnType<typeof rowTarget>, commit = false) => {
    const result = await store.apply(target, async (i, j, latest) => {
      const row = latest.exercises[i].sets[j];
      if (row.reps === null || (commit && row.completed_at)) return;
      if (row.completed_at) return { type: 'check', i, j, seconds: null };
      const preference = await readRestPreference(store.owner).catch(() => defaultRestPreference);
      return {
        type: 'check',
        i,
        j,
        seconds: resolveRestSeconds({ preference, accessory: !catalog[target.exerciseId]?.main_lift_family }),
        body: exerciseTitle(catalog, target.exerciseId),
      };
    });
    if (!result) return;
    if (result.before.exercises[result.i].sets[result.j].reps === null) pad(target, 'reps');
    else closePad();
  };
  const complete = async () => {
    ask(false);
    const result = await store.complete(Date.now(), dialog && always ? true : undefined, {
      id: w.id,
      confirmed: dialog,
      ask: () => ask(true),
    });
    if (!result) return;
    if ('missing' in result) {
      let [i, j] = result.missing;
      const w = result.before;
      if (!w.exercises.length) {
        notify({ message: t('self.workout.noExercise') });
        return;
      }
      if (!w.exercises[i]?.sets.length) {
        i = w.exercises.findIndex((e) => e.sets.length);
        if (i < 0) {
          await add(0, 'reps');
          return;
        }
        j = 0;
      }
      if (result.failedField) return pad(rowTarget(w, i, j), result.failedField);
      pad(rowTarget(w, i, j), 'reps');
      notify({ message: t('self.workout.fillReps') });
    } else finished(w.id, result.filled, result.didFill ? result.undo : undefined);
  };
  const remove = async (i: number, j?: number) => {
    closePad();
    const result = await store.apply(j === undefined ? exercise(i) : rowTarget(w, i, j), (index, row) =>
      j === undefined ? { type: 'remove', i: index } : { type: 'removeSet', i: index, j: row },
    );
    if (!result) return;
    if (j === undefined) expand(result.after.exercises[Math.max(0, result.i - 1)]?.exercise_id);
    notify({
      message:
        j === undefined
          ? t('self.workout.removed', [exerciseTitle(catalog, w.exercises[i].exercise_id)])
          : t('self.workout.setDeleted'),
      undo: () => store.undoRemoval(result.before, result.i, j === undefined ? undefined : result.j),
    });
  };
  const historyRows = showHistory ? historyFor(list, showHistory) : [];
  const activeRow =
    camera &&
    w.exercises.find((e) => e.exercise_id === camera.exerciseId)?.sets.find((s) => s.key === camera.key);
  const desc = selected?.rpe
    ? effortExplainerFor('rpe').rows.find(
        (r) => r.value === String(selected.rpe) || (selected.rpe === 6 && r.value === '5–6'),
      )
    : null;
  const field = focus?.field ?? 'reps';
  const position = () => {
    const row = editingRow.current;
    if (!row || !content.current || !viewport.current) return;
    row.measureLayout(content.current, (_x, y, _width, height) => {
      if (row !== editingRow.current) return;
      const offset = y - Math.max(0, (viewport.current - height) / 2);
      scroll.current?.scrollTo({ y: Math.max(0, offset), animated: false });
    });
  };
  useLayoutEffect(position, [focus]);
  const header = (
    <View style={[layout.row, { paddingHorizontal: 12, minHeight: 64 }]}>
      <Pressable
        testID="collapse"
        accessibilityLabel={t('training.numberPad.dismiss')}
        style={[layout.middle, { width: 44, height: 44 }]}
        onPress={collapse}
      >
        <Icon name="chevron-down" size={24} color={c.textPrimary} />
      </Pressable>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <View style={[layout.row, { gap: 5 }]}>
          <TextInput
            maxLength={nameLimit()}
            selectTextOnFocus
            accessibilityLabel={currentName}
            onFocus={() => {
              setEditingName(true);
              closePad();
            }}
            onBlur={() => setEditingName(false)}
            defaultValue={currentName}
            placeholder={w.name ? undefined : currentName}
            placeholderTextColor={c.textMuted}
            style={{
              ...font.body(17, 'bold'),
              color: c.textPrimary,
              textAlign: 'center',
              paddingVertical: 3,
              paddingHorizontal: 0,
              minWidth: 34,
              flexShrink: 1,
            }}
            onChangeText={(name) =>
              void store.act({ type: 'name', name }, Date.now(), w).catch(() => undefined)
            }
          />
          <Icon name="pencil-outline" size={13} color={c.textMuted} />
        </View>
        <Timer w={w} />
      </View>
      <Pressable
        accessibilityLabel={t('chat.more')}
        style={[layout.middle, { width: 44, height: 44 }]}
        onPress={() =>
          Alert.alert(currentName, undefined, [
            {
              text: t('self.workout.discard'),
              style: 'destructive',
              onPress: async () => {
                if (!(await store.discard(w.id))) return;
                collapse();
                notify({ message: t('self.workout.discarded') });
              },
            },
            { text: t('self.workout.cancel'), style: 'cancel' },
          ])
        }
      >
        <Icon name="dots-horizontal" size={24} color={c.textPrimary} />
      </Pressable>
    </View>
  );
  const body = (
    <View style={{ flex: 1 }}>
      <ScrollView
        style={{ flexBasis: 0, flexGrow: 1 }}
        ref={scroll}
        scrollEnabled={!drag}
        keyboardShouldPersistTaps="handled"
        innerViewRef={content}
        onLayout={({ nativeEvent }) => {
          viewport.current = nativeEvent.layout.height;
          position();
        }}
        onContentSizeChange={position}
        contentContainerStyle={{
          paddingHorizontal: 18,
          paddingTop: 14,
          paddingBottom: focus ? 150 : 104 + (w.backfilled ? 0 : ringDiameter),
          gap: 12,
        }}
      >
        {!w.exercises.length && (
          <Label color={c.textSecondary} style={{ textAlign: 'center', paddingVertical: 24 }}>
            {t('self.workout.noExercise')}
          </Label>
        )}
        {w.exercises.map((e, i) => {
          const name = exerciseTitle(catalog, e.exercise_id);
          const last = historyFor(list, e.exercise_id)[0];
          const done = e.sets.filter((s) => s.completed_at && !s.is_warmup);
          const expanded = open === i && !drag;
          const summary = done.length
            ? setSummary(done)
            : last
              ? t('self.workout.last', [dateText(last.date)]) +
                '  ' +
                setSummary(last.sets.filter((s) => !s.is_warmup))
              : t('self.workout.notLogged');
          return (
            <View
              key={e.exercise_id}
              style={{ zIndex: drag && i === open ? 5 : 0 }}
            >
              <Panel style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 4 }}>
                <Swipe
                  label={t('self.workout.remove')}
                  remove={() => remove(i)}
                  dragging={(v) => {
                    dragging(v);
                    if (v) {
                      expand(e.exercise_id);
                      closePad();
                    }
                  }}
                  toggle={() => {
                    closePad();
                    expand(expanded ? undefined : e.exercise_id);
                  }}
                  move={(offset) => {
                    void store.apply(exercise(i), (index) => ({
                      type: 'move',
                      i: index,
                      to: Math.max(0, index + offset),
                    }));
                    expand(e.exercise_id);
                  }}
                >
                  <View style={[layout.row, { minHeight: 38 }]}>
                    <Label size={18} bold style={{ letterSpacing: 0.7 }}>
                      {name}
                    </Label>
                    {!!done.length && (
                      <Label size={13} color={c.goldText}>
                        {t('self.workout.sets', [done.length])}
                      </Label>
                    )}
                    <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.textPrimary} />
                  </View>
                </Swipe>
                {!expanded ? (
                  <Label size={14} color={c.textSecondary}>
                    {summary}
                  </Label>
                ) : (
                  <>
                    {last && (
                      <Label size={13} color={c.textSecondary}>
                        {t('self.workout.last', [dateText(last.date)])}　
                        {setSummary(last.sets.filter((s) => !s.is_warmup))}
                      </Label>
                    )}
                    <TextInput
                      placeholder={t('self.workout.note')}
                      defaultValue={e.note ?? ''}
                      maxLength={200}
                      onFocus={closePad}
                      placeholderTextColor={c.textMuted}
                      style={{ padding: 0, minHeight: 34, ...font.body(14), color: c.textPrimary }}
                      onChangeText={(note) =>
                        void store.apply(exercise(i), (index) => ({ type: 'note', i: index, note }))
                      }
                    />
                    {e.sets.map((s, j) => {
                      const active = focus?.key === s.key && focus.exerciseId === e.exercise_id;
                      const ordinal = e.sets.slice(0, j + 1).filter((r) => !r.is_warmup).length;
                      const tint = s.completed_at
                        ? s.reps
                          ? c.success
                          : c.dangerFill
                        : s.is_warmup
                          ? c.goldText
                          : c.textSecondary;
                      return (
                        <Swipe key={s.key} label={t('self.home.delete')} remove={() => remove(i, j)}>
                          <View
                            ref={active ? editingRow : undefined}
                            testID={'self-row-' + s.key}
                            onLayout={active ? position : undefined}
                            style={[layout.row, { gap: 8, paddingVertical: 7 * Math.max(1, fontScale) }]}
                          >
                            <Pressable
                              accessibilityRole="checkbox"
                              accessibilityLabel={
                                s.is_warmup ? t('self.workout.warmupSet') : t('self.workout.setN', [ordinal])
                              }
                              accessibilityState={{ checked: !!s.completed_at }}
                              testID={'check-' + s.key}
                              hitSlop={5}
                              onPress={() => check(rowTarget(w, i, j))}
                              style={[
                                layout.middle,
                                {
                                  borderRadius: 18,
                                  width: 32,
                                  minHeight: 32,
                                  borderWidth: 1.4,
                                  borderColor: tint,
                                  backgroundColor: s.completed_at ? tint : c.surfaceCard,
                                },
                              ]}
                            >
                              {s.completed_at && (!s.is_warmup || !s.reps) ? (
                                <Icon name={s.reps ? 'check' : 'close'} size={19} color={c.inkOnCTAFill} />
                              ) : (
                                <Label size={14} bold color={s.completed_at ? c.inkOnCTAFill : tint}>
                                  {s.is_warmup ? t('self.workout.warmupMark') : ordinal}
                                </Label>
                              )}
                            </Pressable>
                            {(['weight_kg', 'reps'] as const).map((f) => (
                              <NumericField
                                key={f}
                                field={f}
                                s={s}
                                active={active}
                                text={active && field === f ? input : undefined}
                                tap={() => pad(rowTarget(w, i, j), f)}
                              />
                            ))}
                            <Pressable
                              testID={'camera-' + s.key}
                              accessibilityRole="button"
                              accessibilityLabel={s.videoUri
                                ? watchLabel(s, s.is_warmup ? j + 1 - ordinal : ordinal)
                                : t('self.record.button')}
                              onPress={() => {
                                closePad();
                                if (s.videoUri) {
                                  Keyboard.dismiss();
                                  watch(videoSelection(w, s));
                                } else requestCamera(rowTarget(w, i, j));
                              }}
                              style={[
                                layout.middle,
                                {
                                  width: '19%',
                                  minHeight: 42,
                                  borderRadius: 10,
                                  backgroundColor: s.videoUri ? c.coachAcceptedBorder : c.setCameraBackground,
                                },
                              ]}
                            >
                              <Icon
                                name="video-outline"
                                size={26}
                                color={s.videoUri ? c.success : c.setCameraIcon}
                              />
                            </Pressable>
                          </View>
                        </Swipe>
                      );
                    })}
                    <View style={[layout.row, { marginTop: 6, gap: 10 }]}>
                      <ActionButton
                        secondary
                        disabled={e.sets.length >= 50}
                        title={t('self.workout.addSet')}
                        onPress={() => add(i)}
                        style={{
                          flex: 1,
                          borderRadius: 11,
                          minHeight: 44,
                          backgroundColor: c.surfaceRaised,
                          borderWidth: 0,
                        }}
                      />
                      <ActionButton
                        secondary
                        disabled={!last}
                        title={t('self.workout.history')}
                        onPress={() => setHistory(e.exercise_id)}
                        style={{
                          flex: 1,
                          borderRadius: 11,
                          minHeight: 44,
                          backgroundColor: c.surfaceRaised,
                          borderWidth: 0,
                        }}
                      />
                    </View>
                  </>
                )}
              </Panel>
            </View>
          );
        })}
        <ActionButton
          id="add-exercise"
          style={w.exercises.length ? { backgroundColor: c.surfaceCard } : undefined}
          title={t('self.workout.addExercise')}
          icon="plus"
          onPress={() =>
            openPicker(
              'add',
              (ids) =>
                void store
                  .act((_, latest) => ({ type: 'add', moves: prefill(ids, history(latest)) }), Date.now(), w)
                  .catch(() => undefined),
            )
          }
        />
      </ScrollView>
      {focus && selected ? (
        <ScrollView
          testID="self-pad"
          // Reserve a full row above the pad, relative to the space below the header.
          // ScrollView defaults to flexShrink: 1 even with flexGrow disabled.
          style={{ maxHeight: fontScale > 1.25 ? '70%' : '85%', flexGrow: 0, flexShrink: 0 }}
          keyboardShouldPersistTaps="handled"
        >
          <NumberPad
            key={selected.key + field}
            layout="allDay"
            fitKeyLabels
            mode="accessory"
            field={field === 'weight_kg' ? 'weight' : 'reps'}
            initialValue={String(selected[field] ?? '')}
            effortKind="rpe"
            effortText={String(selected.rpe ?? '')}
            exerciseName={exerciseTitle(catalog, w.exercises[focusedMove].exercise_id)}
            commitTitle={t('self.workout.complete')}
            commitTestID="pad-done"
            onCancel={closePad}
            addSetDisabled={w.exercises[focusedMove].sets.length >= 50}
            onAddSet={() => add(focusedMove)}
            onFill={(d) =>
              void store.apply(focus, (i, j) => ({
                i,
                j,
                field,
                type: 'fill',
                direction: d === 'up' ? -1 : 1,
              }))
            }
            onChangeText={(v) => {
              if (Number(v) > 999.99) return;
              setInput(v);
              void store.apply(focus, (i, j) => ({
                i,
                j,
                type: 'set',
                values: { [field]: v === '' ? null : Number(v) },
              }));
            }}
            onPickEffort={(v) =>
              void store.apply(focus, (i, j, latest) => ({
                i,
                j,
                type: 'set',
                values: { rpe: latest.exercises[i].sets[j].rpe === Number(v) ? null : Number(v) },
              }))
            }
            onCommit={() => check(focus, true)}
            header={() => (
              <View style={[layout.row, { gap: 10, flexWrap: 'wrap' }]}>
                <View style={[layout.row, { gap: 4, flexShrink: 1 }]}>
                  <Label size={14} bold>
                    RPE
                  </Label>
                  <Help kind="rpe" />
                  <Label
                    size={selected.rpe ? 12.5 : 11.5}
                    bold={!!selected.rpe}
                    color={selected.rpe ? c.goldText : c.textMuted}
                  >
                    {desc
                      ? t(desc.copy)
                      : selected.rpe
                        ? t(RIR_KEYS[selected.rpe as keyof typeof RIR_KEYS])
                        : t('self.workout.optional')}
                  </Label>
                </View>
                <Label
                  size={13}
                  color={c.textSecondary}
                  style={{ flexGrow: 1, flexBasis: 0, minWidth: 62 * fontScale }}
                >
                  {!selected.rpe ? exerciseTitle(catalog, w.exercises[focusedMove].exercise_id) + ' · ' : ''}
                  {selected.is_warmup
                    ? t('self.workout.warmupSet')
                    : t('self.workout.setN', [
                        w.exercises[focusedMove].sets.slice(0, focusedRow + 1).filter((s) => !s.is_warmup)
                          .length,
                      ])}
                </Label>
                <Pressable
                  testID="self-pad-toggle"
                  accessibilityRole="button"
                  hitSlop={6}
                  onPress={() =>
                    void store.apply(focus, (i, j, latest) => ({
                      i,
                      j,
                      type: 'set',
                      values: { is_warmup: !latest.exercises[i].sets[j].is_warmup },
                    }))
                  }
                  style={[
                    layout.middle,
                    {
                      marginLeft: 'auto',
                      borderWidth: 1.3,
                      borderRadius: 20,
                      borderColor: c.gold500,
                      paddingHorizontal: 13,
                      minHeight: 32,
                    },
                  ]}
                >
                  <Label size={13} bold color={c.goldText}>
                    {t(selected.is_warmup ? 'self.workout.toWorking' : 'self.workout.toWarmup')}
                  </Label>
                </Pressable>
              </View>
            )}
          />
        </ScrollView>
      ) : (
        !!w.exercises.length && (
          <View
            style={{
              padding: 14,
              borderTopWidth: 1,
              borderColor: c.borderDefault,
              backgroundColor: c.surfaceCard,
            }}
          >
            <Pressable
              testID="finish"
              accessibilityRole="button"
              onPress={complete}
              style={[
                layout.button,
                { overflow: 'hidden', borderColor: c.gold500, backgroundColor: c.finishBase },
              ]}
            >
              <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: p.width }}>
                <GradientFill
                  direction="horizontal"
                  stops={[
                    { color: c.finishStart, offset: 0 },
                    { color: c.finishEnd, offset: 1 },
                  ]}
                />
              </View>
              <View style={{ flex: 1 }} />
              <Icon name="check-circle-outline" color={c.finishInk} size={20} />
              <Label size={17} bold color={c.finishInk}>
                {t(w.backfilled ? 'self.workout.finishPast' : 'self.workout.finish')}
              </Label>
              <Label
                size={13}
                mono
                bold
                fit
                color={c.finishInk}
                style={{ flex: 1, minWidth: 52, textAlign: 'right' }}
              >
                {p.done}/{p.all}
              </Label>
            </Pressable>
          </View>
        )
      )}
    </View>
  );
  return (
    <>
      {header}
      {body}
      {dialog && (
        <Modal transparent onRequestClose={() => ask(false)}>
          <View style={[layout.middle, { flex: 1, backgroundColor: c.numberPadScrim }]}>
            <Panel style={{ width: '86%', padding: 20, borderRadius: 24, gap: 13 }}>
              <Label bold size={17}>
                {t('self.finish.title', [missing])}
              </Label>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: always }}
                onPress={() => setAlways(!always)}
                style={[layout.row, { minHeight: 44 }]}
              >
                <Icon
                  name={always ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={22}
                  color={c.goldText}
                />
                <Label size={14}>{t('self.finish.always')}</Label>
              </Pressable>
              <View style={layout.row}>
                <ActionButton
                  title={t('self.finish.keepGoing')}
                  style={{ flex: 1 }}
                  secondary
                  onPress={() => ask(false)}
                />
                <ActionButton
                  title={t('self.finish.completeAll')}
                  style={{ flex: 1 }}
                  id="complete-all"
                  onPress={complete}
                />
              </View>
            </Panel>
          </View>
        </Modal>
      )}
      {showHistory && (
        <Modal transparent onRequestClose={() => setHistory(undefined)}>
          <View style={{ flex: 1, paddingTop: 54, backgroundColor: c.numberPadScrim }}>
            <Panel style={{ flex: 1, backgroundColor: c.bgBase }}>
              <View style={layout.row}>
                <Label bold size={18} style={{ flex: 1 }}>
                  {exerciseTitle(catalog, showHistory)}
                </Label>
                <ActionButton
                  title={t('self.workout.complete')}
                  secondary
                  onPress={() => setHistory(undefined)}
                />
              </View>
              <ScrollView>
                {historyRows.map((x, k) => (
                  <View
                    key={k}
                    style={{
                      gap: 10,
                      paddingVertical: 14,
                      borderBottomWidth: 1,
                      borderColor: c.borderDefault,
                    }}
                  >
                    <Label bold>{dateText(x.date)}</Label>
                    <View style={[layout.row, { flexWrap: 'wrap' }]}>
                      {x.sets
                        .filter((s) => !s.is_warmup)
                        .map((s) => (
                          <Panel key={s.key} style={{ padding: 9, borderRadius: 9 }}>
                            <Label bold size={13}>
                              {s.weight_kg ?? t('self.workout.bodyweight')} × {s.reps}{' '}
                              {s.rpe ? 'RPE ' + s.rpe : ''}
                            </Label>
                          </Panel>
                        ))}
                    </View>
                  </View>
                ))}
              </ScrollView>
            </Panel>
          </View>
        </Modal>
      )}
      {selection && (
        <AlbumPlayer selection={selection} close={() => watch(undefined)} retake={requestCamera} />
      )}
      {camera && activeRow && (
        <CameraRecorder
          badge={{
            exerciseName: exerciseTitle(catalog, camera.exerciseId),
            weightKg: activeRow.weight_kg,
            reps: activeRow.reps,
          }}
          onSavedToAlbum={videoUri => store.attachVideo(camera, videoUri, w)}
          onClose={linked => {
            record(undefined);
            if (linked) notify({ message: t('self.workout.savedVideo') });
          }}
        />
      )}
    </>
  );
}
