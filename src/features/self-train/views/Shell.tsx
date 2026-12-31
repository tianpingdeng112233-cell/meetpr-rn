import { PhoneDialog } from '@/features/account/PhoneDialog';
import { useTrainingPhonePrompt } from '@/features/update-notes/use-update-notes';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Modal, Pressable, RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import { Profile } from './Profile';
import { MeetPRMark, useColors } from '@/design';
import { mondayOf, offsetDate } from '@/domain/plan/week-strip';
import { getLocale, t } from '@/i18n';
import { durationText } from '@/features/settings/rest-timer';
import { workoutDate, topSet } from '../calculations';
import { currentMove, checked, prefill, elapsed, type Workout } from '../engine';
import { useSelf } from '../context';
import type { State } from '../sync';
import { DAY_LIMIT, history } from '../store';
import { successful } from '../history';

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

import { History, Day } from './History';
import { Stats } from './Stats';
import { Trend, Total } from './Trend';
import { Swipe } from './Swipe';
import { Picker, type Selection } from './Picker';
export type Tab = 'exercises' | 'home' | 'history' | 'profile';
// Spec 141 owns selection and search. Only the host supplies navigation.
export type OpenPicker = (intent: Selection['intent'], confirm: Selection['confirm']) => void;
export type Begin = (request: { ids: string[]; past?: string } | { dayId: string } | { repeatId: string }) => void;

export function trainingDays(list: Workout[], catalog: State['catalog'], days: State['days']) {
  const latest = new Map<string, Workout>();
  for (const item of list) {
    const name = titleOf(item, catalog);
    if (!latest.has(name)) latest.set(name, item);
  }
  const rows = days.map((d) => ({ ...d, last: latest.get(d.name) }));
  const saved = new Set(rows.map((d) => d.name));
  // History is newest first. Reverse only after keeping each name’s latest workout.
  for (const [name, item] of [...latest].reverse()) {
    if (!saved.has(name) && (item.name || catalog[item.exercises[0]?.exercise_id]?.main_lift_family))
      rows.push({
        id: item.id,
        name,
        position: rows.length,
        exercise_ids: item.exercises.map((e) => e.exercise_id),
        last: item,
      });
  }
  return rows;
}

type Props = {
  focused?: boolean;
  notify: (notice: Notice) => void;
  tab: Tab;
  setTab: (tab: Tab) => void;
  begin: Begin;
  reopen: (id: string) => void;
  resume: () => void;
  openPicker: OpenPicker;
};
function Live({ w, resume }: { w: Workout; resume: () => void }) {
  const now = useNow();
  const { fontScale, width } = useWindowDimensions();
  const stacked = width / fontScale < 300;
  const c = useColors();
  const {
    state: { catalog },
  } = useSelf();
  const pause = w.pausedAt !== null;
  const remaining = w.rest ? Math.ceil((w.rest.end - (w.pausedAt ?? now)) / 1000) : 0;
  const move = currentMove(w);
  const p = progress(w);
  return (
    <Pressable
      testID="return"
      accessibilityRole="button"
      onPress={resume}
      style={{
        marginHorizontal: 12,
        marginBottom: 10,
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 15,
        gap: 7,
        overflow: 'hidden',
        borderRadius: 18,
        borderWidth: 1,
        borderColor: c.gold500,
        backgroundColor: c.selfLive,
      }}
    >
      <View style={[layout.row, { flexWrap: 'wrap' }]}>
        <Icon name="circle" size={10} color={pause ? c.textMuted : c.success} />
        <Label bold size={13} color={c.finishInk}>
          {t(pause ? 'self.home.paused' : 'self.home.live')}
        </Label>
        <Label size={14} mono color={c.finishInk}>
          {w.backfilled
            ? dateText(w.workout_date)
            : !pause && remaining > 0
              ? t('self.home.rest', [durationText(remaining)])
              : durationText(elapsed(w, now))}
        </Label>
      </View>
      <View style={[layout.row, stacked && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flex: stacked ? undefined : 1, gap: 6 }}>
          <Label size={18} bold lines={1}>
            {titleOf(w, catalog)}
          </Label>
          {move && (
            <Label size={13} lines={1}>
              {exerciseTitle(catalog, move.exercise_id)} · {t('self.home.sets', [p.done, p.all])}
            </Label>
          )}
        </View>
        <View
          style={[
            layout.row,
            {
              alignSelf: 'center',
              gap: 3,
              minHeight: 44,
              paddingHorizontal: 14,
              backgroundColor: c.goldCTA,
              borderRadius: 24,
            },
          ]}
        >
          <Label size={15} bold color={c.inkOnGold}>
            {t(pause ? 'self.tab.resume' : 'self.home.back')}
          </Label>
          <Icon name="chevron-right" size={16} color={c.inkOnGold} />
        </View>
      </View>
      <View
        style={{
          position: 'absolute',
          bottom: 0,
          height: 4,
          left: 0,
          width: p.width,
          backgroundColor: c.gold500,
        }}
      />
    </Pressable>
  );
}
function weekLabel(name: string) {
  return getLocale() === 'en' ? name.trim().split(/\s+/, 1)[0] : Array.from(name).slice(0, 4).join('');
}

export function Shell({ focused, reopen, notify, tab, setTab, begin, resume, openPicker }: Props) {
  const { state: s, store } = useSelf();
  const { catalog, active: w } = s;
  const router = useRouter();
  const c = useColors();

  const { fontScale, width } = useWindowDimensions();
  const stacked = width / fontScale < 335;
  const [refreshing, setRefreshing] = useState(false);
  const [month, setMonth] = useState<string>();
  const [selected, setSelected] = useState<string>();
  const list = history(s);
  const today = workoutDate();
  const monday = mondayOf(today);
  const locked = w && checked(w).length > 0;
  const pause = w?.pausedAt != null;
  const toggle = () =>
    w && store.act(active => ({ type: active.pausedAt !== null ? 'resume' : 'pause' }), Date.now(), w).catch(() => undefined);
  const days = useMemo(() => trainingDays(list, catalog, s.days), [list, catalog, s.days]);
  const startDefault = (date?: string) => openPicker('start', (ids) => begin({ ids, past: date }));
  const actions = { reopen, start: startDefault, begin, resume, locked: !!locked };
  const weekCount = useMemo(
    () => list.filter((x) => x.workout_date >= monday && x.workout_date <= today).length,
    [list, monday, today],
  );
  const [trend, setTrend] = useState(false);
  const phone = useTrainingPhonePrompt(!!focused && tab === 'home' && !month && !trend && !selected && !w?.rest);
  const openTrend = () => setTrend(true);
  const showHistory = setSelected;
  const detail = selected ? list.filter(w => w.workout_date === selected).reverse() : [];
  if (selected && !detail.length) setSelected(undefined);
  return (
    <>
      {phone && <PhoneDialog close={phone.close} />}
      {month && (
        <Modal onRequestClose={() => setMonth(undefined)}>
          <Stats
            initial={month}
            list={list}
            back={() => setMonth(undefined)}
            chart={openTrend}
            start={() => {
              setMonth(undefined);
              startDefault();
            }}
          />
        </Modal>
      )}
      {trend && (
        <Modal onRequestClose={() => setTrend(false)}>
          <Trend list={list} back={() => setTrend(false)} />
        </Modal>
      )}
      {selected && detail.length > 0 && (
        <Modal onRequestClose={() => setSelected(undefined)}>
          <Day
            date={selected}
            items={detail}
            {...actions}
            back={() => setSelected(undefined)}
          />
        </Modal>
      )}
      {tab === 'history' ? (
        <History list={list} {...actions} detail={showHistory} stats={setMonth} />
      ) : tab === 'exercises' ? (
        <Picker
          intent="exercises"
          confirm={async (ids) => {
            if (!w) return begin({ ids });
            const saved = await store
              .act((_, latest) => ({ type: 'add', moves: prefill(ids, history(latest)) }), Date.now(), w)
              .then(
                () => true,
                () => false,
              );
            if (saved && store.snapshot().active?.id === w.id) resume();
          }}
        />
      ) : (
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
            <Label size={32} bold style={{ flex: 1 }}>
              {tab === 'home' ? t('self.home.today') : t(`self.tab.${tab}`)}
            </Label>
            {tab === 'home' ? (
              <Label size={13} color={c.textSecondary}>
                {list.length ? t('self.home.weekCount', [weekCount]) : dateText(today)}
              </Label>
            ) : (
              <ActionButton
                title={t('profile.feedback')}
                icon="message-outline"
                style={{ minHeight: 44 }}
                onPress={() => router.push('/profile/feedback')}
              />
            )}
          </View>
          {tab === 'home' ? (
            <>
              <View style={{ flexDirection: 'row', marginBottom: 6, marginTop: 2, marginHorizontal: -6 }}>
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
                        } else startDefault(date);
                      }}
                      style={{ flex: 1, alignItems: 'center', gap: 7, opacity: date > today ? 0.45 : 1 }}
                    >
                      <Label fit size={12.5} color={date === today ? c.goldText : c.textMuted}>
                        {new Date(date + 'T12:00:00').toLocaleDateString(getLocale(), { weekday: 'short' })}
                      </Label>
                      <View
                        style={[
                          layout.middle,
                          {
                            width: 40,
                            maxWidth: '100%',
                            height: 40,
                            borderRadius: 22,
                            backgroundColor: item ? c.selfTrained : undefined,
                            borderWidth: date === today ? 2 : 0,
                            borderColor: c.gold500,
                          },
                        ]}
                      >
                        <Label
                          fit
                          mono
                          bold={!!item || date === today}
                          color={item ? c.finishInk : date === today ? c.textPrimary : c.textMuted}
                          size={17}
                        >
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
                      <Label bold size={11.5} lines={1} fit={getLocale() !== 'en'} color={c.goldText} style={{ maxWidth: '100%' }}>
                        {item ? weekLabel(titleOf(item, catalog)) : ' '}
                      </Label>
                    </Pressable>
                  );
                })}
              </View>
              <View style={layout.row}>
                <Label bold size={18} style={{ flex: 1 }}>
                  {t('self.home.days')}
                </Label>
              </View>
              <Panel style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
                {!days.length && (
                  <Label style={{ padding: 20, textAlign: 'center' }}>{t('self.home.noDays')}</Label>
                )}
                {days.map(({ id, name, last, exercise_ids }, index) => {
                  const ids = [
                    ...new Set([...exercise_ids, ...(last?.exercises.map((e) => e.exercise_id) ?? [])]),
                  ];
                  const current = w && (w.dayId === id || (!w.dayId && titleOf(w, catalog) === name));
                  const top = topSet(last?.exercises[0]?.sets.filter(successful) ?? []);
                  const diff = last ? (Date.parse(today) - Date.parse(last.workout_date)) / 86400000 : 0;
                  const play = () => begin({ dayId: id });
                  const day = s.days.find((d) => d.id === id);
                  async function remove() {
                    if (!day) return;
                    const removed = await store.removeDay(id);
                    if (removed) notify({ message: t('self.home.deleted', [removed.day.name]), undo: removed.undo });
                  }
                  const row = (
                    <View
                      key={id}
                      style={[
                        layout.row,
                        {
                          minHeight: 76,
                          paddingHorizontal: 16,
                          paddingVertical: 12,
                          backgroundColor: current ? c.pickerSelected : undefined,
                          borderTopWidth: index ? 1 : 0,
                          borderColor: c.borderHairline,
                          opacity: locked && !current ? 0.65 : 1,
                        },
                      ]}
                    >
                      <Pressable
                        testID={'day-row-' + id}
                        accessibilityActions={
                          day && !current ? [{ name: 'delete', label: t('self.home.delete') }] : []
                        }
                        onAccessibilityAction={(event) => {
                          if (day && !current && event.nativeEvent.actionName === 'delete') return remove();
                        }}
                        style={{ flex: 1, gap: 6 }}
                        onPress={() =>
                          current ? resume() : last ? showHistory(last.workout_date) : !locked && play()
                        }
                      >
                        <View style={[layout.row, { flexWrap: 'wrap' }]}>
                          <Label bold size={17}>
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
                        {stacked && top && (
                          <Label mono fit size={14}>
                            {top.weight_kg} kg × {top.reps}
                          </Label>
                        )}
                      </Pressable>
                      {!stacked && top && (
                        <Label mono fit bold size={14} style={{ maxWidth: '42%' }}>
                          {top.weight_kg} kg × {top.reps}
                        </Label>
                      )}
                      {(!locked || current) && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={name}
                          hitSlop={3}
                          testID={'play-' + id}
                          onPress={current ? (w?.backfilled ? resume : toggle) : play}
                          style={[
                            layout.middle,
                            {
                              width: 40,
                              height: 40,
                              borderRadius: 22,
                              borderWidth: 1,
                              borderColor: c.goldMuted,
                              backgroundColor: current ? c.goldCTA : c.finishBase,
                            },
                          ]}
                        >
                          <Icon
                            name={current && !pause && !w?.backfilled ? 'pause' : 'play'}
                            size={22}
                            color={current ? c.inkOnGold : c.goldText}
                          />
                        </Pressable>
                      )}
                    </View>
                  );
                  return day && !current ? (
                    <Swipe key={id} dayId={id} label={t('self.home.delete')} remove={remove}>
                      {row}
                    </Swipe>
                  ) : (
                    row
                  );
                })}
              </Panel>
              {!w && (
                <ActionButton
                  id="new-day"
                  disabled={s.days.length >= DAY_LIMIT}
                  title={t('self.home.newDay')}
                  icon="plus"
                  style={{ backgroundColor: c.surfaceCard, minHeight: 50 }}
                  onPress={() => openPicker('day', () => setTab('home'))}
                />
              )}
              <Total list={list} open={openTrend} />
            </>
          ) : (
            <Profile list={list} />
          )}
        </ScrollView>
      )}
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
                accessibilityLabel={t(w ? (pause ? 'self.tab.resume' : 'self.tab.pause') : 'self.tab.start')}
                onPress={w ? (w.backfilled ? resume : toggle) : () => startDefault()}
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
              onPress={() => {
                setSelected(undefined);
                setTab(key);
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
              <Label fit size={11} color={color}>
                {t(`self.tab.${key}`)}
              </Label>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}
