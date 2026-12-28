import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { Screen, useColors } from '@/design';
import { offsetDate } from '@/domain/plan/week-strip';
import { WorkoutCalendar, type CalendarDay, type WorkoutMove } from '@/features/workout-calendar';
import { t } from '@/i18n';
import { topSet, totals, workoutDate } from '../calculations';
import { useSelf } from '../context';
import { checked, durationMinutes, type Workout, type Row } from '../engine';
import type { Catalog } from '../history';
import { AlbumPlayer, videoSelection, watchLabel } from './AlbumPlayer';
import type { Begin } from './Shell';
import {
  ActionButton,
  Icon,
  Label,
  Panel,
  PageHeader,
  layout,
  dateText,
  titleOf,
  exerciseTitle,
} from './common';

type Actions = {
  begin: Begin;
  reopen: (id: string) => void;
  resume: () => void;
  start: (date?: string) => void;
  locked: boolean;
};
type DayProps = Actions & { items: Workout[]; date: string; back?: () => void; open?: () => void };

function segment(rows: Row[]) {
  const top = topSet(rows);
  if (!top) return [];
  const same = rows.every((row) => row.reps === top.reps && row.weight_kg === top.weight_kg);
  return [
    {
      setsReps:
        same && top.reps !== null ? rows.length + '×' + top.reps : t('self.history.setsShort', [rows.length]),
      weight: top.weight_kg ? String(top.weight_kg) : t('self.workout.bodyweight'),
    },
  ];
}

function moves(w: Workout, catalog: Catalog): WorkoutMove[] {
  return w.exercises.flatMap((e) => {
    const sets = e.sets.filter((row) => !w.finished_at || row.completed_at);
    if (!sets.length && w.finished_at) return [];
    return [
      {
        name: exerciseTitle(catalog, e.exercise_id),
        segments: segment(sets.filter((row) => !row.is_warmup)),
      },
    ];
  });
}
export function followingMonth(date: string) {
  return offsetDate(date.slice(0, 7) + '-01', 32).slice(0, 7);
}
export function History({
  list,
  detail,
  stats,
  ...actions
}: Actions & { list: Workout[]; detail: (date: string) => void; stats: (month: string) => void }) {
  const {
    state: { active, catalog, calendar },
    store,
  } = useSelf();
  const c = useColors();
  const [past, setPast] = useState<string>();
  const storageKey = 'self.140.calendar.' + store.owner;
  const today = workoutDate();
  const grouped = useMemo(() => {
    const map = new Map<string, Workout[]>();
    for (const w of [...list].reverse().concat(active ? [active] : [])) {
      const items = map.get(w.workout_date) ?? [];
      items.push(w);
      map.set(w.workout_date, items);
    }
    return map;
  }, [active, list]);
  const first = [today, ...grouped.keys()].sort()[0].slice(0, 7);
  const { resume, start, locked } = actions;
  const days = useMemo(() => {
    const result: Record<string, CalendarDay> = {};
    for (let date = first + '-01'; date <= today; date = offsetDate(date, 1)) {
      const items = grouped.get(date) ?? [];
      const open = () => detail(date);
      result[date] = {
        entries: items.map((w) => ({
          kind: 'label',
          style: w.id === active?.id ? 'green' : 'solid',
          text: titleOf(w, catalog),
          moves: moves(w, catalog),
          onPress: w.id === active?.id ? resume : open,
        })),
        onPress: items.some((w) => w.id !== active?.id)
          ? open
          : items.length
            ? resume
            : date === today
              ? () => (active ? resume() : start())
              : locked
                ? undefined
                : () => setPast(date),
      };
    }
    return result;
  }, [first, today, grouped, catalog, active, locked, resume, start, detail]);
  return (
    <>
      <WorkoutCalendar
        startMonth={first}
        endMonth={followingMonth(today)}
        days={days}
        today={today}
        storageKey={storageKey}
        mode={calendar} onModeChange={(mode) => void store.setCalendar(mode).catch(() => undefined)}
        renderRight={(month) => (
          <ActionButton
            id="stats"
            icon="chart-bar"
            title={t('self.history.stats')}
            style={{ minHeight: 44 }}
            onPress={() => stats(month)}
          />
        )}
        emptyState={
          !grouped.size && calendar !== 'list' ? (
            <Panel
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                flexWrap: 'wrap',
                padding: 14,
                gap: 12,
                boxShadow: [{ offsetX: 0, offsetY: 10, blurRadius: 34, color: c.selfHistoryShadow }],
              }}
            >
              <View
                style={[
                  layout.middle,
                  { width: 44, height: 44, borderRadius: 22, backgroundColor: c.pickerTray },
                ]}
              >
                <Icon name="calendar-blank-outline" size={22} color={c.goldText} />
              </View>
              <Label bold size={16.5} style={{ flexGrow: 1 }}>
                {t('self.history.empty')}
              </Label>
              <ActionButton
                title={t('self.history.start')}
                style={{ minHeight: 44 }}
                onPress={() => actions.start()}
              />
            </Panel>
          ) : undefined
        }
        renderList={(date) => (
          <Day
            key={date}
            date={date}
            items={grouped.get(date) ?? []}
            {...actions}
            open={() => detail(date)}
          />
        )}
      />
      {past && (
        <Modal transparent onRequestClose={() => setPast(undefined)}>
          <Pressable
            style={{ flex: 1, backgroundColor: c.numberPadScrim, justifyContent: 'flex-end' }}
            onPress={() => setPast(undefined)}
          >
            <Panel style={{ paddingBottom: 36, backgroundColor: c.bgBase }}>
              <View style={layout.row}>
                <Label bold style={{ flex: 1 }}>
                  {dateText(past, true)}
                </Label>
                <ActionButton
                  secondary
                  style={{ minHeight: 44 }}
                  title={t('history.close')}
                  onPress={() => setPast(undefined)}
                />
              </View>
              <ActionButton
                id="log-past"
                title={t('self.history.logDay')}
                onPress={() => {
                  setPast(undefined);
                  actions.start(past);
                }}
              />
            </Panel>
          </Pressable>
        </Modal>
      )}
    </>
  );
}

function SetLine({ row, number, compact, watch }: {
  row: Row; number: number; compact: boolean; watch?: () => void;
}) {
  const c = useColors();
  const failed = !!row.completed_at && row.reps === 0;
  const color = failed ? c.danger : row.completed_at ? c.textPrimary : c.textMuted;
  const camera = <Icon name="video" size={compact ? 17 : 22} color={c.success} />;
  const weight = row.weight_kg ? row.weight_kg + ' kg' : t('self.workout.bodyweight');
  const reps = row.reps ?? '—';
  const data = (
    <>
      {failed ? (
        <Icon name="close" color={color} size={16} />
      ) : !compact && (
        <Label mono fit size={13} style={{ width: 27, flexShrink: 0 }}>
          {row.is_warmup ? t('self.workout.warmupMark') : number}
        </Label>
      )}
      <Label size={compact ? 14 : 16} bold mono fit={!compact} color={color} style={compact ? undefined : { flex: 1 }}>
        {compact && row.weight_kg ? row.weight_kg : weight} × {reps}
      </Label>
      {row.rpe != null && (
        <Label mono={!compact} fit={!compact} size={compact ? 12 : 15} color={compact ? c.goldText : c.textSecondary}
          style={compact ? undefined : { maxWidth: '33%', textAlign: 'right' }}>
          RPE {row.rpe}
        </Label>
      )}
    </>
  );
  const label = watch ? watchLabel(row, number) : undefined;
  if (compact) {
    const style = {
      ...layout.row, flexWrap: 'wrap', gap: 6, paddingVertical: 7, paddingHorizontal: 9,
      backgroundColor: c.surfaceCard, borderRadius: 8, maxWidth: '100%',
    } as const;
    return watch ? (
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={watch}
        accessibilityValue={{ text: weight + ' × ' + reps + (row.rpe == null ? '' : ' · RPE ' + row.rpe) }}
        style={[style, { borderWidth: 1, borderColor: c.coachAcceptedBorder }]}>
        {data}
        {camera}
      </Pressable>
    ) : <View style={style}>{data}</View>;
  }
  return (
    <View style={[layout.row, { gap: 5, height: 44 }]}>
      {data}
      <View style={{ width: 44 }}>
        {watch && (
          <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={watch}
            style={[layout.middle, { height: 44 }]}>
            <View style={[layout.middle, { width: 44, height: 38, borderRadius: 10, backgroundColor: c.successTint }]}>
              {camera}
            </View>
          </Pressable>
        )}
      </View>
    </View>
  );
}
export function Day({ items, date, back, open, locked, begin, resume, start, reopen }: DayProps) {
  const {
    state: { catalog, active },
  } = useSelf();
  const c = useColors();
  const today = workoutDate();
  const last = items.at(-1);
  const compact = !back;
  const [selection, watch] = useState<ReturnType<typeof videoSelection>>();
  const multi = items.length > 1;
  const continuing = last && !last.coached && date === today;
  function repeat(w: Workout) {
    if (w.id === active?.id) return resume();
    if (continuing) return reopen(w.id);
    return begin({ repeatId: w.id });
  }
  const action =
    last && (!locked || last.id === active?.id) ? (
      <ActionButton
        id={'repeat-' + last.id}
        title={
          last.id === active?.id
            ? t('self.home.back')
            : continuing
              ? multi
                ? t('self.history.resumeNamed', [titleOf(last, catalog)])
                : t('self.history.resume')
              : t('self.history.again')
        }
        style={{ minHeight: compact ? 44 : 56 }}
        onPress={() => repeat(last)}
      />
    ) : null;
  const content = (
    <ScrollView contentContainerStyle={[layout.page, { paddingTop: 4 }]}>
      {compact && (
        <Label size={13} color={c.textSecondary}>
          {dateText(date, true)}
        </Label>
      )}
      {!last && (
        <Panel>
          <Label>{t('self.history.noneThatDay')}</Label>
          {date <= today && (!locked || date === today) && (
            <ActionButton
              title={t(
                date === today ? (active ? 'self.home.back' : 'self.history.start') : 'self.history.logDay',
              )}
              onPress={() => (date === today && active ? resume() : start(date))}
            />
          )}
        </Panel>
      )}
      {items.map((w) => {
        const minutes = durationMinutes(w);
        return (
          <View key={w.id} style={{ gap: compact ? 0 : 12 }}>
            <View style={[layout.row, { flexWrap: 'wrap', paddingBottom: compact ? 8 : 0 }]}>
              <Pressable
                testID={'history-title-' + w.id}
                disabled={!compact}
                onPress={w.id === active?.id ? resume : open}
                style={{ flexGrow: 1, flexShrink: 1, gap: 4 }}
              >
                {(compact || multi) && (
                  <Label size={18} bold>
                    {titleOf(w, catalog)}
                  </Label>
                )}
                <View style={[layout.row, { flexWrap: 'wrap' }]}>
                  {w.coached && (
                    <Label size={13} style={{ padding: 4, backgroundColor: c.bgDeep, borderRadius: 6 }}>
                      {t('self.history.coachTag')}
                    </Label>
                  )}
                  <Label size={14} color={c.textSecondary}>
                    {t('self.workout.sets', [totals(checked(w)).setCount])}
                    {minutes ? ' · ' + t('self.review.minutes', [minutes]) : ''}
                  </Label>
                </View>
              </Pressable>
              {compact && last === w && action}
            </View>
            {w.exercises.map((e) => {
              const sets = e.sets.filter(row =>
                (!compact || !row.is_warmup) && (w.id === active?.id || row.completed_at),
              );
              if (!sets.length && (compact || w.finished_at)) return null;
              let number = 0, warmup = 0;
              return (
                <Panel
                  key={e.exercise_id}
                  style={
                    compact
                      ? {
                          backgroundColor: c.bgBase,
                          padding: 0,
                          paddingVertical: 11,
                          borderTopWidth: 1,
                          borderColor: c.borderHairline,
                          borderRadius: 0,
                        }
                      : { padding: 18 }
                  }
                >
                  <Label bold size={16.5}>
                    {exerciseTitle(catalog, e.exercise_id)}
                  </Label>
                  {!!e.note && <Label color={c.textSecondary}>{e.note}</Label>}
                  <View style={compact
                    ? { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', alignContent: 'flex-start', gap: 6 }
                    : undefined}>
                    {sets.map((row) => (
                      <SetLine
                        key={row.key}
                        compact={compact}
                        row={row}
                        number={row.is_warmup ? ++warmup : ++number}
                        watch={row.videoUri ? () => watch(videoSelection(w, row)) : undefined}
                      />
                    ))}
                  </View>
                </Panel>
              );
            })}
            {!compact && w.reflection && Object.values(w.reflection).some(Boolean) && (
              <Panel>
                {(['goal', 'achieved', 'improve'] as const).map((key) =>
                  w.reflection?.[key] ? (
                    <Label key={key}>
                      {t(`self.review.${key}`)} · {w.reflection[key]}
                    </Label>
                  ) : null,
                )}
              </Panel>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
  const player = selection && <AlbumPlayer selection={selection} close={() => watch(undefined)} />;
  if (!back) return <>{content}{player}</>;
  return (
    <Screen>
      <PageHeader
        back={back}
        title={
          multi
            ? t('self.history.multi', [items.length])
            : last
              ? titleOf(last, catalog)
              : t('self.history.noneThatDay')
        }
        subtitle={dateText(date, true)}
      />
      {content}
      {player}
      {action && (
        <View style={{ padding: 18, borderTopWidth: 1, borderColor: c.borderDefault }}>{action}</View>
      )}
    </Screen>
  );
}
