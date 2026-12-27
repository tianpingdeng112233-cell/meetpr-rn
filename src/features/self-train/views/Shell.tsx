import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSessionStore } from '@/api/session';
import { MeetPRMark, useColors } from '@/design';
import { mondayOf, offsetDate } from '@/domain/plan/week-strip';
import { getLocale, t } from '@/i18n';
import { durationText } from '@/features/settings/rest-timer';
import { workoutDate, topSet, weekStreak, totals, rolling } from '../calculations';
import { checked, elapsed, type Workout } from '../engine';
import { useSelf } from '../context';
import { history } from '../store';
import { estimates, successful } from '../history';
import { ModeRow } from './Mode';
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
} from './common';

type Tab = 'home' | 'history' | 'profile';
// Spec 141 owns selection and search. Only the host supplies navigation.
export type OpenPicker = (
  intent: 'start' | 'add' | 'exercises',
  onConfirm: (ids: string[]) => void,
  disabled: string[],
) => void;
export type Begin = (ids: string[], name?: string | null, dayId?: string, past?: string, repeat?: Workout) => void;
type Props = { tab: Tab; setTab: (tab: Tab) => void; begin: Begin; resume: () => void; openPicker?: OpenPicker };
function Live({ w, resume }: { w: Workout; resume: () => void }) {
  const now = useNow();
  const c = useColors();
  const {
    state: { catalog },
  } = useSelf();
  const pause = w.pausedAt !== null;
  const remaining = w.rest ? Math.ceil((w.rest.end - (w.pausedAt ?? now)) / 1000) : 0;
  const move = w.exercises.find((e) => e.sets.some((s) => !s.completed_at)) ?? w.exercises.at(-1);
  const p = progress(w);
  return (
    <Pressable
      testID="return"
      accessibilityRole="button"
      onPress={resume}
      style={{
        margin: 10,
        padding: 15,
        gap: 7,
        overflow: 'hidden',
        borderRadius: 18,
        borderWidth: 1,
        borderColor: c.gold500,
        backgroundColor: c.finishBase,
      }}
    >
      <View style={layout.row}>
        <Icon name="circle" size={10} color={pause ? c.textMuted : c.success} />
        <Label bold size={13} color={c.finishInk}>
          {t(pause ? 'self.home.paused' : 'self.home.live')}
        </Label>
        <Label size={14} mono color={c.finishInk}>
          {w.backfilled
            ? dateText(w.workout_date)
            : remaining > 0
              ? t('self.home.rest', [durationText(remaining)])
              : durationText(elapsed(w, now))}
        </Label>
      </View>
      <View style={layout.row}>
        <View style={{ flex: 1, gap: 6 }}>
          <Label size={18} bold>
            {titleOf(w, catalog)}
          </Label>
          {move && (
            <Label size={13}>
              {exerciseTitle(catalog, move.exercise_id)} · {t('self.home.sets', [p.done, p.all])}
            </Label>
          )}
        </View>
        <ActionButton
          title={t(pause ? 'self.tab.resume' : 'self.home.back')}
          onPress={resume}
          style={{ minHeight: 44 }}
        />
      </View>
      <View
        style={{ position: 'absolute', bottom: 0, height: 4, left: 0, width: p.width, backgroundColor: c.gold500 }}
      />
    </Pressable>
  );
}
export function Shell({ tab, setTab, begin, resume, openPicker }: Props) {
  const { state: s, store } = useSelf();
  const { catalog, active: w } = s;
  const router = useRouter();
  const c = useColors();
  const name = useSessionStore((s) => s.user?.name);
  const [refreshing, setRefreshing] = useState(false);
  const [past, setPast] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const list = useMemo(() => history(s), [s]);
  const today = workoutDate();
  const monday = mondayOf(today);
  const locked = w && checked(w).length > 0;
  const pause = w?.pausedAt != null;
  const toggle = () => store.act({ type: pause ? 'resume' : 'pause' });
  const days = s.days.map((d) => ({ ...d, last: list.find((x) => titleOf(x, catalog) === d.name) }));
  for (const item of list) {
    const name = titleOf(item, catalog);
    if (
      !days.some((d) => d.name === name) &&
      (item.name || catalog[item.exercises[0]?.exercise_id]?.main_lift_family)
    )
      days.push({
        id: item.id,
        name,
        position: days.length,
        exercise_ids: item.exercises.map((e) => e.exercise_id),
        last: item,
      });
  }
  const startDefault = () => {
    if (openPicker) return openPicker('start', (ids) => begin(ids), []);
    const d = days[0];
    if (d) begin(d.exercise_ids, d.name, d.id, past);
  };
  const weekCount = list.filter((x) => x.workout_date >= monday && x.workout_date <= today).length;
  const strength = rolling(estimates(list, catalog), today);
  const showHistory = (date?: string) => {
    setSelected(date);
    setTab('history');
  };
  return (
    <>
      <ScrollView
        contentContainerStyle={layout.page}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void store.refresh().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        <MeetPRMark height={19} />
        <View style={layout.row}>
          <Label size={28} bold style={{ flex: 1 }}>
            {tab === 'home' ? t('self.home.today') : t(`self.tab.${tab}`)}
          </Label>
          {tab === 'home' ? (
            <Label size={13} color={c.textSecondary}>
              {list.length ? t('self.home.weekCount', [weekCount]) : dateText(today)}
            </Label>
          ) : tab === 'profile' ? (
            <ActionButton
              title={t('self.profile.feedback')}
              icon="message-outline"
              style={{ minHeight: 44 }}
              onPress={() => router.push('/profile/feedback')}
            />
          ) : null}
        </View>
        {tab === 'home' ? (
          <>
            <View style={{ flexDirection: 'row', marginBottom: 10 }}>
              {Array.from({ length: 7 }, (_, i) => {
                const date = offsetDate(monday, i),
                  item = list.find((x) => x.workout_date === date);
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={date}
                    disabled={date > today || (!item && !!locked && date !== today)}
                    onPress={() => {
                      if (item) showHistory(date);
                      else if (date === today) {
                        if (w) resume();
                        else startDefault();
                      } else setPast(date);
                    }}
                    style={{ flex: 1, alignItems: 'center', gap: 6, opacity: date > today ? 0.45 : 1 }}
                  >
                    <Label size={12} color={date === today ? c.goldText : c.textMuted}>
                      {new Date(date + 'T12:00:00').toLocaleDateString(getLocale(), { weekday: 'short' })}
                    </Label>
                    <View
                      style={[
                        layout.middle,
                        {
                          width: 38,
                          maxWidth: '100%',
                          minHeight: 38,
                          borderRadius: 22,
                          backgroundColor: item ? c.selfAction : undefined,
                          borderWidth: date === today ? 2 : 0,
                          borderColor: c.gold500,
                        },
                      ]}
                    >
                      <Label mono bold size={16}>
                        {Number(date.slice(-2))}
                      </Label>
                      {item && (
                        <Icon
                          name="check-circle"
                          size={15}
                          color={c.success}
                          style={{ position: 'absolute', right: -2, bottom: -2 }}
                        />
                      )}
                    </View>
                    <Label size={11} lines={1} color={c.goldText}>
                      {item ? titleOf(item, catalog).slice(0, 4) : ' '}
                    </Label>
                  </Pressable>
                );
              })}
            </View>
            <View style={layout.row}>
              <Label bold size={18} style={{ flex: 1 }}>
                {t('self.home.days')}
              </Label>
              {past && (
                <Pressable onPress={() => setPast(undefined)}>
                  <Label color={c.goldText}>
                    {t('self.history.logDay')} · {dateText(past)} ×
                  </Label>
                </Pressable>
              )}
            </View>
            <Panel style={{ padding: 0, gap: 0 }}>
              {!days.length && <Label style={{ padding: 20 }}>{t('self.home.noDays')}</Label>}
              {days.map(({ id, name, last, exercise_ids }, index) => {
                const ids = [...new Set([...exercise_ids, ...(last?.exercises.map((e) => e.exercise_id) ?? [])])];
                const current = w && (w.dayId === id || (!w.dayId && titleOf(w, catalog) === name));
                const top = topSet(last?.exercises[0]?.sets.filter(successful) ?? []);
                const diff = last ? (Date.parse(today) - Date.parse(last.workout_date)) / 86400000 : 0;
                const play = () => begin(ids, name, id, past);
                return (
                  <View
                    key={id}
                    style={[
                      layout.row,
                      {
                        minHeight: 78,
                        padding: 14,
                        borderTopWidth: index ? 1 : 0,
                        borderColor: c.borderHairline,
                        opacity: locked && !current ? 0.65 : 1,
                      },
                    ]}
                  >
                    <Pressable
                      style={{ flex: 1, gap: 6 }}
                      onPress={() =>
                        current ? resume() : last && !past ? showHistory(last.workout_date) : !locked && play()
                      }
                    >
                      <View style={layout.row}>
                        <Label bold size={16}>
                          {name}
                        </Label>
                        <Label size={12} color={current ? c.success : c.textMuted}>
                          {current
                            ? t(pause ? 'self.home.paused' : 'self.home.active')
                            : last
                              ? diff
                                ? t('self.home.daysAgo', [diff])
                                : t('self.home.today')
                              : ''}
                        </Label>
                      </View>
                      <Label lines={1} size={13} color={c.textSecondary}>
                        {ids.map((id) => exerciseTitle(catalog, id)).join(' · ')}
                      </Label>
                    </Pressable>
                    {top && (
                      <Label size={12} mono>
                        {top.weight_kg} kg × {top.reps}
                      </Label>
                    )}
                    {(!locked || current) && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={name}
                        testID={'play-' + id}
                        onPress={current ? (w?.backfilled ? resume : toggle) : play}
                        style={[
                          layout.middle,
                          {
                            width: 44,
                            height: 44,
                            borderRadius: 22,
                            borderWidth: 1,
                            borderColor: c.goldMuted,
                            backgroundColor: current ? c.selfAction : c.bgInset,
                          },
                        ]}
                      >
                        <Icon
                          name={current && !pause && !w?.backfilled ? 'pause' : 'play'}
                          size={22}
                          color={c.goldText}
                        />
                      </Pressable>
                    )}
                  </View>
                );
              })}
            </Panel>
            <Panel>
              <Label>{t('self.home.total')}</Label>
              <Label size={28} mono bold>
                {strength.total ? Number(strength.total.toFixed(1)) + ' kg' : '—'}
              </Label>
              <View style={layout.row}>
                {(['squat', 'bench', 'deadlift'] as const).map((key) => (
                  <Label key={key} size={13} color={strength[key] ? c.success : c.textMuted}>
                    {strength[key] ? '✓ ' : '○ '}
                    {t(`self.dayName.${key}`)}
                  </Label>
                ))}
              </View>
            </Panel>
          </>
        ) : tab === 'profile' ? (
          <>
            <Panel>
              <Label size={19} bold>
                {name}
              </Label>
              <Label>
                {t('self.profile.workouts')} {list.length} · {t('self.profile.weeks')}{' '}
                {weekStreak(
                  list.map((x) => x.workout_date),
                  today,
                )}
              </Label>
            </Panel>
            <ModeRow />
            <ActionButton
              secondary
              title={t('self.profile.settings')}
              onPress={() => router.push('/profile/settings')}
            />
          </>
        ) : (
          <>
            {selected && <ActionButton title={t('self.history.close')} onPress={() => setSelected(undefined)} />}
            {!list.length && (
              <Panel>
                <Label>{t('self.history.empty')}</Label>
                <ActionButton title={t('self.history.start')} onPress={w ? resume : startDefault} />
              </Panel>
            )}
            {list
              .filter((x) => !selected || x.workout_date === selected)
              .map((x, index, items) => {
                const latest = items[index - 1]?.workout_date !== x.workout_date;
                const again = x.workout_date === today && !x.coached;
                return (
                  <Panel key={x.id}>
                    <Label size={17} bold>
                      {titleOf(x, catalog)}
                    </Label>
                    <Label color={c.textMuted}>
                      {dateText(x.workout_date)} · {t('self.workout.sets', [totals(checked(x)).setCount])}{' '}
                      {x.coached ? t('self.history.coachTag') : ''}
                    </Label>
                    {x.exercises
                      .filter((e) => e.sets.some((r) => r.completed_at))
                      .map((e) => (
                        <View key={e.exercise_id}>
                          <Label>{exerciseTitle(catalog, e.exercise_id)}</Label>
                          {selected &&
                            e.sets
                              .filter((r) => r.completed_at)
                              .map((r) => (
                                <Label key={r.key} mono color={r.reps ? c.textSecondary : c.danger}>
                                  {r.is_warmup ? t('self.workout.warmupMark') : r.reps ? '' : '×'}{' '}
                                  {r.weight_kg ?? '—'} kg × {r.reps} {r.rpe ? 'RPE ' + r.rpe : ''}
                                </Label>
                              ))}
                        </View>
                      ))}
                    {!locked && latest && (
                      <ActionButton
                        id={'repeat-' + x.id}
                        title={t(again ? 'self.history.resume' : 'self.history.again')}
                        onPress={async () => {
                          if (again) {
                            if (await store.continue(x.id)) resume();
                          } else
                            begin(
                              x.exercises
                                .filter((e) => e.sets.some((r) => r.completed_at))
                                .map((e) => e.exercise_id),
                              x.name,
                              undefined,
                              undefined,
                              x,
                            );
                        }}
                      />
                    )}
                  </Panel>
                );
              })}
          </>
        )}
      </ScrollView>
      {w && <Live w={w} resume={resume} />}
      <View
        style={[
          layout.row,
          {
            paddingVertical: 9,
            paddingHorizontal: 8,
            borderTopWidth: 1,
            borderColor: c.borderDefault,
            backgroundColor: c.surfaceCard,
          },
        ]}
      >
        {(['home', 'exercises', 'center', 'history', 'profile'] as const).map((key) => {
          if (key === 'center')
            return (
              <Pressable
                accessibilityRole="button"
                testID="center"
                key={key}
                disabled={!w && !days.length && !openPicker}
                accessibilityLabel={t(w ? (pause ? 'self.tab.resume' : 'self.tab.pause') : 'self.tab.start')}
                onPress={w ? (w.backfilled ? resume : toggle) : startDefault}
                style={[
                  layout.button,
                  { width: 64, minHeight: 46, backgroundColor: c.selfAction, borderColor: c.gold500 },
                ]}
              >
                <Icon
                  name={w ? (pause || w.backfilled ? 'play' : 'pause') : 'plus'}
                  color={c.finishInk}
                  size={24}
                />
              </Pressable>
            );
          const color = key === tab ? c.goldText : c.textSecondary;
          return (
            <Pressable
              testID={'tab-' + key}
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === key }}
              disabled={key === 'exercises' && !openPicker}
              onPress={() => {
                if (key === 'exercises') openPicker?.('exercises', (ids) => begin(ids), []);
                else {
                  setSelected(undefined);
                  setTab(key);
                }
              }}
              style={[layout.middle, { flex: 1, minHeight: 46, gap: 3 }]}
            >
              <Icon
                name={
                  (
                    {
                      home: 'home-outline',
                      exercises: 'text-search',
                      history: 'calendar-check-outline',
                      profile: 'account-outline',
                    } as const
                  )[key]
                }
                size={22}
                color={color}
              />
              <Label size={11} color={color}>
                {t(`self.tab.${key}`)}
              </Label>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}
