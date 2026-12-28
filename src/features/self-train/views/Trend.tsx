import { Help } from '@/features/glossary';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Screen, useColors } from '@/design';
import { getLocale, t } from '@/i18n';
import { offsetDate } from '@/domain/plan/week-strip';
import { workoutDate } from '../calculations';
import { useSelf } from '../context';
import type { Workout } from '../engine';
import { strength, bestSets, lifts, type Metric } from '../metrics';
import { Icon, Label, layout, PageHeader, Panel, dateText } from './common';
import { PrEditor } from './PrEditor';
import { Curve } from './Curve';

export function Total({ list, open }: { list: Workout[]; open: () => void }) {
  const {
    state: { catalog },
  } = useSelf();
  const c = useColors();
  const today = workoutDate();
  const data = useMemo(() => strength(list, catalog, [], false), [list, catalog]);
  const now = data.at(today);
  const previous = data.at(offsetDate(today, -28)).total;
  const start = offsetDate(today, -84);
  const { series, single } = data.chart('total', today, start);
  return (
    <Pressable
      testID="home-total"
      onPress={open}
      style={{ padding: 18, gap: 6, backgroundColor: c.surfaceCard, borderRadius: 16 }}
    >
      <View style={[layout.row, { flexWrap: 'wrap' }]}>
        <Label size={14.5} color={c.textSecondary}>
          {t('self.home.total')}
        </Label>
        <Help kind="e1rm" />
        <View style={{ flex: 1 }} />
        {!!now.total && !!previous && now.total > previous && (
          <View
            style={[
              layout.row,
              {
                borderRadius: 16,
                borderWidth: 1,
                borderColor: c.borderDefault,
                paddingHorizontal: 12,
                paddingVertical: 5,
              },
            ]}
          >
            <Label size={13}>{t('self.home.last4w')}</Label>
            <Label mono bold size={13} color={c.success}>
              +{(now.total - previous).toFixed(1)}
            </Label>
          </View>
        )}
      </View>
      {!!now.total && (
        <View style={layout.row}>
          <Label size={44} fit mono bold style={{ letterSpacing: -1.5 }}>
            {now.total.toFixed(1)}
          </Label>
          <Label size={18}>kg</Label>
        </View>
      )}
      <Curve mini ghost={single || !now.total} series={now.total ? series : []} today={today} />
      {!now.total && (
        <View style={[layout.row, { flexWrap: 'wrap', gap: 18 }]}>
          {lifts.map((lift) => (
            <View key={lift} style={layout.row}>
              <Icon
                name={now[lift] ? 'check-circle' : 'circle-outline'}
                color={now[lift] ? c.success : c.borderStrong}
                size={20}
              />
              <Label size={14}>{t(`self.dayName.${lift}`)}</Label>
            </View>
          ))}
        </View>
      )}
    </Pressable>
  );
}

function stamp(date: string, today: string) {
  return new Date(date + 'T12:00:00').toLocaleDateString(getLocale(), {
    day: 'numeric',
    month: 'short',
    year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  });
}

export function Trend({
  list,
  back,
  pr = false,
  initial = 'total',
}: {
  list: Workout[];
  back: () => void;
  pr?: boolean;
  initial?: Metric;
}) {
  const {
    state: { catalog, entries },
  } = useSelf();
  const c = useColors();
  const { fontScale, width } = useWindowDimensions();
  const stacked = width / fontScale < 340;
  const today = workoutDate();
  const [key, setKey] = useState<Metric>(initial);
  const [index, select] = useState<number>();
  const data = useMemo(() => strength(list, catalog, entries, pr), [list, catalog, entries, pr]);
  const { series, single } = useMemo(() => data.chart(key, today), [data, key, today]);
  const first = series[0];
  const selected = index !== undefined ? series[index] : undefined;
  const latest = series.at(-1);
  const current = data.at(today);
  const cleared =
    pr && current[key] === null && latest
      ? lifts
          .filter((l) => key === 'total' || key === l)
          .flatMap((l) =>
            data.points[l].filter(([d, v]) => v === null && String(d) > latest.date).map(([d]) => String(d)),
          )
          .sort()[0]
      : undefined;
  const value = selected?.value ?? (pr ? current[key] : (latest?.value ?? null));
  const values = selected ? data.at(selected.date) : latest && !pr ? data.at(latest.date) : current;
  const before = first ? data.at(first.date) : undefined;
  const delta = Number(((latest?.value ?? 0) - (first?.value ?? 0)).toFixed(1));
  const since = first ? stamp(first.date, today) : '';
  const diff = (delta > 0 ? '+' : '') + delta;
  const label = (k: Metric) => (k === 'total' ? t('self.trend.total') : t(`self.dayName.${k}`));
  const change = (next: Metric) => {
    select(undefined);
    setKey(next);
  };
  return (
    <Screen>
      <PageHeader title={pr ? 'PR' : 'e1RM'} back={back}>
        <Help kind={pr ? 'pr' : 'e1rm'} />
      </PageHeader>
      <ScrollView
        contentContainerStyle={[layout.page, { paddingTop: 4 }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[layout.row, { gap: 7, flexWrap: 'wrap' }]}>
          {(['total', ...lifts] as const).map((k) => (
            <Pressable
              key={k}
              accessibilityRole="tab"
              accessibilityState={{ selected: key === k }}
              testID={'trend-' + k}
              onPress={() => change(k)}
              style={[
                layout.middle,
                {
                  minHeight: 44,
                  flexGrow: 1,
                  flexBasis: stacked ? '46%' : '21%',
                  paddingVertical: 5,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: key === k ? c.gold500 : c.borderDefault,
                  backgroundColor: key === k ? c.selfAction : c.surfaceCard,
                },
              ]}
            >
              <Label bold color={key === k ? c.finishInk : c.textPrimary}>
                {label(k)}
              </Label>
            </Pressable>
          ))}
        </View>
        <Panel style={{ paddingHorizontal: 0, paddingTop: 18, paddingBottom: single ? 18 : 4 }}>
          {(value !== null || !!latest) && (
            <View style={[layout.row, { justifyContent: 'center', paddingHorizontal: 8 }]}>
              <Label size={stacked ? 38 : 58} fit mono bold style={{ letterSpacing: -1.3 }}>
                {value == null ? '—' : pr ? Number(value.toFixed(2)) : value.toFixed(1)}
              </Label>
              <Label size={17} color={c.textSecondary}>
                kg
              </Label>
            </View>
          )}
          {!single && (!cleared || selected) && (
            <Label
              bold
              style={{ textAlign: 'center', paddingHorizontal: 14 }}
              color={!selected && delta > 0 ? c.success : c.textSecondary}
            >
              {selected
                ? stamp(selected.date, today)
                : delta
                  ? t('self.trend.since', getLocale() === 'en' ? [diff, since] : [since, diff])
                  : t('self.trend.flat', [since])}
            </Label>
          )}
          <Curve
            ghost={single}
            series={series}
            today={today}
            endDate={pr ? cleared : latest?.date}
            index={index}
            select={select}
          />
          {single && (
            <Label style={{ textAlign: 'center', paddingHorizontal: 14 }}>
              {first
                ? t(pr ? 'self.trend.prOne' : 'self.trend.e1rmOne')
                : key === 'total'
                  ? t(pr ? 'self.trend.prTotalEmpty' : 'self.trend.e1rmTotalEmpty')
                  : t(pr ? 'self.trend.prEmpty' : 'self.trend.e1rmEmpty', [label(key)])}
            </Label>
          )}
        </Panel>
        {pr ? (
          <PrEditor values={current} initial={initial} back={back} />
        ) : key === 'total' ? (
          <Panel style={{ paddingVertical: 2, gap: 0 }}>
            {lifts.map((lift, i) => {
              const now = values[lift],
                base = before?.[lift];
              const gain = now && base ? Number((now - base).toFixed(1)) : 0;
              return (
                <Pressable
                  key={lift}
                  onPress={() => change(lift)}
                  style={[
                    layout.row,
                    {
                      minHeight: 58,
                      alignContent: 'center',
                      borderTopWidth: i ? 1 : 0,
                      borderColor: c.borderHairline,
                      flexWrap: 'wrap',
                    },
                  ]}
                >
                  <Label size={16.5} bold style={{ flexGrow: 1 }}>
                    {label(lift)}
                  </Label>
                  {!!gain && (
                    <Label mono size={13.5} color={gain > 0 ? c.success : c.textMuted}>
                      {gain > 0 ? '+' : ''}
                      {gain}
                    </Label>
                  )}
                  <Label size={now ? 20 : 15} mono={!!now} bold={!!now}>
                    {now?.toFixed(1) ?? t('self.trend.notYet')}
                  </Label>
                  <Icon name="chevron-right" size={16} color={c.textMuted} />
                </Pressable>
              );
            })}
          </Panel>
        ) : (
          !!first && (
            <Panel>
              <Label size={13.5} color={c.textSecondary}>
                {t('self.trend.best')}
              </Label>
              {bestSets(list, catalog, key).map(([reps, p]) => (
                <View key={reps} style={[layout.row, { flexWrap: 'wrap', minHeight: 36 }]}>
                  <Label>{t('self.trend.repsN', [reps])}</Label>
                  <Label mono bold size={18} style={{ flexGrow: 1 }}>
                    {p.value} kg
                  </Label>
                  <Label size={13}>{dateText(p.date)}</Label>
                </View>
              ))}
            </Panel>
          )
        )}
      </ScrollView>
    </Screen>
  );
}
