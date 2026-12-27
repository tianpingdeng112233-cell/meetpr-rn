import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  BackHandler,
  Keyboard,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { font, useColors, GradientFill } from '@/design';
import { NumberPad } from '@/design/NumberPad';
import { t } from '@/i18n';
import { EffortHelpButton } from '@/features/training/EffortHelpButton';
import { effortExplainerFor } from '@/features/training/effort-explainer';
import { allowRecorder } from '@/features/permissions/recording-permission';
import { CameraRecorder } from '@/features/training/video-upload/CameraRecorder';
import { readRestPreference } from '@/features/settings/storage';
import { durationText, defaultRestPreference } from '@/features/settings/rest-timer';
import { resolveRestSeconds } from '@/features/training/policy';
import { useSelf } from '../context';
import { history } from '../store';
import { elapsed, historyFor, prefill, type Workout, type Row } from '../engine';
import { autoName, setSummary } from '../calculations';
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
import type { OpenPicker } from './Shell';

type Field = 'weight_kg' | 'reps';
type Focus = { i: number; j: number; field: Field };
type Props = {
  w: Workout;
  collapse: () => void;
  finished: (id: string, before: Workout, filled: number) => void;
  notify: (notice: Notice) => void;
  openPicker?: OpenPicker;
  busy: (value: boolean) => void;
};
function Swipe({
  children,
  label,
  remove,
  move,
  dragging,
  toggle,
}: {
  toggle?: () => void;
  children: ReactNode;
  label: string;
  remove: () => void;
  move?: (offset: number) => void;
  dragging?: (value: boolean) => void;
}) {
  const c = useColors();
  const [open, set] = useState(false);
  const [offset, shift] = useState(0);
  const [gesture] = useState(() => {
    let held = false;
    let moving = false;
    let finishDrag: ((offset: number) => void) | undefined;
    let endDrag: (() => void) | undefined;
    const stop = () => {
      moving = false;
      held = false;
      endDrag?.();
      endDrag = undefined;
      shift(0);
    };
    return {
      begin(onMove: (offset: number) => void, onEnd: () => void) {
        held = true;
        finishDrag = onMove;
        endDrag = onEnd;
      },
      release() {
        if (held && !moving) stop();
      },
      pan: PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) =>
          held || (Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy)),
        onPanResponderGrant: () => {
          moving = true;
        },
        onPanResponderMove: (_, g) => {
          if (held) shift(g.dy);
          else set(g.dx < 0);
        },
        onPanResponderRelease: (_, g) => {
          if (held) finishDrag?.(Math.round(g.dy / 90));
          stop();
        },
        onPanResponderTerminate: stop,
      }),
    };
  });
  return (
    <View {...gesture.pan.panHandlers} style={{ zIndex: offset ? 4 : 0, transform: [{ translateY: offset }] }}>
      {open && (
        <Pressable
          onPress={() => {
            set(false);
            remove();
          }}
          style={[
            layout.middle,
            {
              position: 'absolute',
              right: 0,
              top: 5,
              width: 70,
              minHeight: 40,
              borderRadius: 20,
              backgroundColor: c.dangerFill,
            },
          ]}
        >
          <Label bold color={c.inkOnCTAFill}>
            {label}
          </Label>
        </Pressable>
      )}
      <View style={{ marginRight: open ? 76 : 0, backgroundColor: c.surfaceCard }}>
        {move ? (
          <Pressable
            accessibilityRole="button"
            onPress={toggle}
            onLongPress={() => {
              gesture.begin(move, () => dragging?.(false));
              dragging?.(true);
            }}
            onTouchEnd={gesture.release}
          >
            {children}
          </Pressable>
        ) : (
          children
        )}
      </View>
    </View>
  );
}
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
  const weight = field === 'weight_kg';
  const title = weight ? (s.rpe ? 'RPE ' + s.rpe : s.completed_at ? '' : 'RPE') : t('self.workout.reps');
  const chip = (label: string, bottom = false) => (
    <View
      style={{
        position: 'absolute',
        right: bottom ? 12 : undefined,
        top: bottom ? undefined : -8,
        bottom: bottom ? -8 : undefined,
        backgroundColor: !bottom && weight && s.rpe ? c.goldCTA : active ? c.selfAction : c.surfaceRaised,
        borderRadius: 10,
        paddingHorizontal: 7,
      }}
    >
      <Label
        size={10}
        bold
        color={!bottom && weight && s.rpe ? c.inkOnGold : active ? c.finishInk : c.textSecondary}
      >
        {label}
      </Label>
    </View>
  );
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
          minHeight: 42,
          borderColor: active ? c.gold500 : c.borderStrong,
          borderWidth: 1.2,
          borderRadius: 10,
        },
      ]}
    >
      <Label
        bold={Boolean(s.completed_at || s.edited)}
        size={18}
        mono
        color={s.completed_at || s.edited ? c.textPrimary : c.textMuted}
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
export function Training({ w, collapse, finished, notify, openPicker, busy }: Props) {
  const { store, state } = useSelf();
  const { catalog } = state;
  const c = useColors();
  const { height } = useWindowDimensions();
  const [open, expand] = useState(0);
  const [focus, select] = useState<Focus>();
  const [input, setInput] = useState<string>();
  const [showHistory, setHistory] = useState<string>();
  const [camera, record] = useState<{ i: number; j: number }>();
  const [dialog, ask] = useState(false);
  const [always, setAlways] = useState(false);
  const [drag, dragging] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const cards = useRef<number[]>([]);
  const selected = focus && w.exercises[focus.i]?.sets[focus.j];
  const rows = w.exercises.flatMap((e) => e.sets);
  const missing = rows.filter((s) => !s.completed_at).length;
  const p = progress(w);
  const list = history(state);
  const currentName = titleOf(w, catalog);
  const closePad = () => {
    select(undefined);
    setInput(undefined);
  };
  const pad = (i: number, j: number, field: Field) => {
    Keyboard.dismiss();
    expand(i);
    setInput(undefined);
    select({ i, j, field });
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
  const add = async (i: number) => {
    const before = w.exercises[i].sets.length;
    await store.act({ type: 'addSet', i });
    pad(i, before, 'weight_kg');
  };
  const check = async (i: number, j: number, commit = false) => {
    const latest = store.snapshot().active;
    if (!latest || latest.id !== w.id) return;
    const e = latest.exercises[i],
      s = e.sets[j];
    if (s.reps === null) {
      pad(i, j, 'reps');
      return;
    }
    closePad();
    if (commit && s.completed_at) return;
    const preference =
      s.completed_at || w.backfilled
        ? undefined
        : await readRestPreference(store.owner).catch(() => defaultRestPreference);
    if (store.snapshot().active?.id !== w.id) return;
    await store.act({
      type: 'check',
      i,
      j,
      seconds: preference
        ? resolveRestSeconds({ preference, accessory: !catalog[e.exercise_id]?.main_lift_family })
        : null,
      body: exerciseTitle(catalog, e.exercise_id),
    });
  };
  const complete = async () => {
    ask(false);
    const result = await store.complete(Date.now(), always || state.always);
    if (!result) return;
    if ('missing' in result) {
      let [i, j] = result.missing;
      if (!w.exercises.length) {
        notify({ message: t('self.workout.noExercise') });
        return;
      }
      if (!w.exercises[i]?.sets.length) {
        i = w.exercises.findIndex((e) => e.sets.length);
        if (i < 0) {
          i = 0;
          await store.act({ type: 'addSet', i });
        }
        j = 0;
      }
      pad(i, j, 'reps');
      notify({ message: t('self.workout.fillReps') });
    } else finished(w.id, w, result.filled);
  };
  const remove = async (i: number, j?: number) => {
    closePad();
    await store.act(j === undefined ? { type: 'remove', i } : { type: 'removeSet', i, j });
    if (j === undefined) expand(Math.max(0, i - 1));
    notify({
      message:
        j === undefined
          ? t('self.workout.removed', [exerciseTitle(catalog, w.exercises[i].exercise_id)])
          : t('self.workout.setDeleted'),
      undo: () => void store.undoRemoval(w, i, j),
    });
  };
  const historyRows = showHistory ? historyFor(list, showHistory) : [];
  const activeRow = camera && w.exercises[camera.i]?.sets[camera.j];
  const desc = selected?.rpe
    ? effortExplainerFor('rpe').rows.find(
        (r) => r.value === String(selected.rpe) || (selected.rpe === 6 && r.value === '5–6'),
      )
    : null;
  const field = focus?.field ?? 'reps';
  const position = () => {
    if (focus)
      scroll.current?.scrollTo({
        y: Math.max(0, (cards.current[focus.i] ?? 0) + focus.j * 56 - 8),
        animated: false,
      });
  };
  return (
    <>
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
          <View style={layout.row}>
            <TextInput
              maxLength={12}
              selectTextOnFocus
              accessibilityLabel={currentName}
              onFocus={() => {
                setEditingName(true);
                closePad();
              }}
              onBlur={() => setEditingName(false)}
              defaultValue={currentName}
              placeholder={autoName(w.exercises.map((e) => catalog[e.exercise_id]).filter(Boolean))}
              placeholderTextColor={c.textMuted}
              style={{
                ...font.body(17, 'bold'),
                color: c.textPrimary,
                textAlign: 'center',
                padding: 3,
                minWidth: 72,
                flexShrink: 1,
              }}
              onChangeText={(name) => void store.act({ type: 'name', name })}
            />
            <Icon name="pencil-outline" size={14} color={c.textSecondary} />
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
                  await store.discard();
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
      <ScrollView
        ref={scroll}
        scrollEnabled={!drag}
        keyboardShouldPersistTaps="handled"
        onLayout={position}
        onContentSizeChange={position}
        contentContainerStyle={{
          paddingHorizontal: 18,
          paddingTop: 14,
          paddingBottom: focus ? 150 : 105,
          gap: 12,
        }}
      >
        {!w.exercises.length && <Label>{t('self.workout.noExercise')}</Label>}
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
              onLayout={(ev) => {
                cards.current[i] = ev.nativeEvent.layout.y;
              }}
              style={{ zIndex: drag && i === open ? 5 : 0 }}
            >
              <Panel style={{ paddingHorizontal: 14, paddingVertical: 12, gap: 4 }}>
                <Swipe
                  label={t('self.workout.remove')}
                  remove={() => remove(i)}
                  dragging={(v) => {
                    dragging(v);
                    if (v) {
                      expand(i);
                      closePad();
                    }
                  }}
                  toggle={() => {
                    closePad();
                    expand(expanded ? -1 : i);
                  }}
                  move={(offset) => {
                    const to = Math.min(w.exercises.length - 1, Math.max(0, i + offset));
                    void store.act({ type: 'move', i, to });
                    expand(to);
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
                      onChangeText={(note) => void store.act({ type: 'note', i, note })}
                    />
                    {e.sets.map((s, j) => {
                      const active = focus?.i === i && focus.j === j;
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
                          <View style={[layout.row, { gap: 8, paddingVertical: 7 }]}>
                            <Pressable
                              accessibilityRole="checkbox"
                              accessibilityLabel={
                                s.is_warmup ? t('self.workout.warmupSet') : t('self.workout.setN', [ordinal])
                              }
                              accessibilityState={{ checked: !!s.completed_at }}
                              testID={'check-' + s.key}
                              hitSlop={5}
                              onPress={() => check(i, j)}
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
                                tap={() => pad(i, j, f)}
                              />
                            ))}
                            <Pressable
                              testID={'camera-' + s.key}
                              accessibilityRole="button"
                              accessibilityLabel={t('self.record.button')}
                              onPress={async () => {
                                closePad();
                                if (await allowRecorder()) record({ i, j });
                              }}
                              style={[
                                layout.middle,
                                {
                                  width: '19%',
                                  minHeight: 42,
                                  borderRadius: 10,
                                  backgroundColor: s.saved ? c.coachAcceptedBorder : c.setCameraBackground,
                                },
                              ]}
                            >
                              <Icon name="video-outline" size={26} color={s.saved ? c.success : c.setCameraIcon} />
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
        {openPicker && (
          <ActionButton
            title={t('self.workout.addExercise')}
            icon="plus"
            onPress={() =>
              openPicker(
                'add',
                (ids) => void store.act({ type: 'add', moves: prefill(ids, list) }),
                w.exercises.map((e) => e.exercise_id),
              )
            }
          />
        )}
      </ScrollView>
      {focus && selected ? (
        <ScrollView style={{ maxHeight: height * 0.62, flexGrow: 0 }} keyboardShouldPersistTaps="handled">
          <NumberPad
            key={selected.key + field}
            layout="allDay"
            mode="accessory"
            field={field === 'weight_kg' ? 'weight' : 'reps'}
            initialValue={String(selected[field] ?? '')}
            effortKind="rpe"
            effortText={String(selected.rpe ?? '')}
            exerciseName={exerciseTitle(catalog, w.exercises[focus.i].exercise_id)}
            commitTitle={t('self.workout.complete')}
            commitTestID="pad-done"
            onCancel={closePad}
            addSetDisabled={w.exercises[focus.i].sets.length >= 50}
            onAddSet={() => add(focus.i)}
            onFill={(d) => void store.act({ ...focus, type: 'fill', direction: d === 'up' ? -1 : 1 })}
            onChangeText={(v) => {
              if (Number(v) > 999.99) return;
              setInput(v);
              void store.act({ ...focus, type: 'set', values: { [field]: v === '' ? null : Number(v) } });
            }}
            onPickEffort={(v) =>
              void store.act({
                ...focus,
                type: 'set',
                values: { rpe: selected.rpe === Number(v) ? null : Number(v) },
              })
            }
            onCommit={() => check(focus.i, focus.j, true)}
            header={() => (
              <View style={[layout.row, { gap: 4, flexWrap: 'wrap' }]}>
                <Label size={14} bold>
                  RPE
                </Label>
                <EffortHelpButton kind="rpe" inline />
                <Label size={12} color={selected.rpe ? c.goldText : c.textMuted}>
                  {desc ? t(desc.copy) : selected.rpe ? String(selected.rpe) : t('self.workout.optional')}
                </Label>
                <Label size={12} lines={1} style={{ flex: 1 }}>
                  {!selected.rpe ? exerciseTitle(catalog, w.exercises[focus.i].exercise_id) + ' · ' : ''}
                  {selected.is_warmup
                    ? t('self.workout.warmupSet')
                    : t('self.workout.setN', [
                        w.exercises[focus.i].sets.slice(0, focus.j + 1).filter((s) => !s.is_warmup).length,
                      ])}
                </Label>
                <Pressable
                  onPress={() =>
                    void store.act({ ...focus, type: 'set', values: { is_warmup: !selected.is_warmup } })
                  }
                  style={[
                    layout.middle,
                    { borderWidth: 1, borderRadius: 20, borderColor: c.gold500, padding: 8, minHeight: 38 },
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
        <View
          style={{ padding: 14, borderTopWidth: 1, borderColor: c.borderDefault, backgroundColor: c.surfaceCard }}
        >
          <Pressable
            testID="finish"
            accessibilityRole="button"
            onPress={() => {
              if (missing && !state.always) ask(true);
              else void complete();
            }}
            style={[layout.button, { overflow: 'hidden', borderColor: c.gold500, backgroundColor: c.finishBase }]}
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
            <Icon name="check-circle-outline" color={c.finishInk} size={20} />
            <Label size={17} bold color={c.finishInk}>
              {t(w.backfilled ? 'self.workout.finishPast' : 'self.workout.finish')}
            </Label>
            <Label size={13} mono bold color={c.finishInk}>
              {p.done}/{p.all}
            </Label>
          </Pressable>
        </View>
      )}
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
                <Icon name={always ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={c.goldText} />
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
                <ActionButton title={t('self.workout.complete')} secondary onPress={() => setHistory(undefined)} />
              </View>
              <ScrollView>
                {historyRows.map((x, k) => (
                  <View
                    key={k}
                    style={{ gap: 10, paddingVertical: 14, borderBottomWidth: 1, borderColor: c.borderDefault }}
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
      {camera && activeRow && (
        <CameraRecorder
          badge={{
            exerciseName: exerciseTitle(catalog, w.exercises[camera.i].exercise_id),
            weightKg: activeRow.weight_kg,
            reps: activeRow.reps,
          }}
          onClose={() => record(undefined)}
          onSavedToAlbum={() => {
            void store.act({ type: 'set', ...camera, values: { saved: true } });
            record(undefined);
            notify({ message: t('self.workout.savedVideo') });
          }}
        />
      )}
    </>
  );
}
