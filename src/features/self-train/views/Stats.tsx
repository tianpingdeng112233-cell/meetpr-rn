import { Help } from '@/features/glossary';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Screen, useColors } from '@/design';
import { getLocale, t } from '@/i18n';
import { workoutDate } from '../calculations';
import { useSelf } from '../context';
import type { Workout } from '../engine';
import { estimates } from '../history';
import { periodStats } from '../metrics';
import { ActionButton, Icon, Label, layout, PageHeader, Panel } from './common';

function Table({ header, rows, change = false }: { header: string[]; rows: string[][]; change?: boolean }) {
  const c = useColors();
  const { fontScale, width } = useWindowDimensions();
  const table = (
    <View style={{ minWidth: Math.min(330, width - 68) * Math.max(1, fontScale) }}>
      {[header, ...rows].map((row, i) => (
        <View
          key={i}
          style={[
            layout.row,
            { borderTopWidth: i ? 1 : 0, borderColor: c.borderDefault, paddingVertical: i ? 11 : 6 },
          ]}
        >
          {row.map((cell, j) => (
            <Label
              key={j}
              size={i ? 15 : 12.5}
              bold={change && i === rows.length}
              style={{ flex: j ? 1 : 1.25, textAlign: j ? 'right' : 'left', fontVariant: ['tabular-nums'] }}
              color={!i ? c.textSecondary : change && cell.startsWith('+') ? c.success : c.textPrimary}
            >
              {cell}
            </Label>
          ))}
        </View>
      ))}
    </View>
  );
  return fontScale > 1.1 || width < 355 ? <ScrollView horizontal>{table}</ScrollView> : table;
}

export function Stats({
  list,
  initial,
  back,
  chart,
  start,
}: {
  list: Workout[];
  initial: string;
  back: () => void;
  chart: () => void;
  start: () => void;
}) {
  const {
    state: { catalog, active },
  } = useSelf();
  const [month, setMonth] = useState(initial);
  const [annual, setAnnual] = useState(false);
  const [year, pick] = useState<number>();
  const today = workoutDate();
  const c = useColors();
  const { fontScale, width } = useWindowDimensions();
  const stacked = width / fontScale < 350;
  const points = useMemo(() => estimates(list, catalog), [list, catalog]);
  const stats = periodStats(list, points, month, annual, today);
  const title = new Date(month + '-01T12:00:00').toLocaleDateString(getLocale(), {
    year: 'numeric',
    month: annual ? undefined : 'short',
  });
  const time = (n: number | null) => (n ? t('self.review.minutes', [n]) : '—');
  const choose = (n: number) => {
    setMonth(year + '-' + String(n).padStart(2, '0'));
    pick(undefined);
  };
  return (
    <Screen>
      <PageHeader title={t('self.stats.title')} back={back} />
      <ScrollView contentContainerStyle={[layout.page, { paddingTop: 0, gap: 14 }]}>
        <View style={[layout.row, { flexWrap: 'wrap' }]}>
          <Pressable
            testID="stats-period"
            onPress={() => pick(Number(month.slice(0, 4)))}
            style={[layout.row, { minHeight: 44, flexGrow: 1 }]}
          >
            <Label size={22} bold>
              {title}
            </Label>
            <Icon name="chevron-down" size={18} color={c.textSecondary} />
          </Pressable>
          <View style={[layout.row, { backgroundColor: c.bgDeep, padding: 3, borderRadius: 20, gap: 0 }]}>
            {(['month', 'year'] as const).map((key) => (
              <Pressable
                key={key}
                testID={key}
                onPress={() => setAnnual(key === 'year')}
                style={[
                  layout.middle,
                  {
                    minWidth: 54,
                    minHeight: 40,
                    borderRadius: 18,
                    paddingHorizontal: 10,
                    backgroundColor: annual === (key === 'year') ? c.surfaceCard : undefined,
                  },
                ]}
              >
                <Label bold={annual === (key === 'year')}>{t(`self.stats.${key}`)}</Label>
              </Pressable>
            ))}
          </View>
        </View>
        {!stats.count ? (
          <Panel style={{ alignItems: 'center', gap: 16, paddingVertical: 32 }}>
            <Icon name="calendar-blank-outline" size={32} color={c.goldText} />
            <Label bold>
              {t(
                !list.length
                  ? 'self.history.empty'
                  : annual
                    ? 'self.stats.emptyYear'
                    : 'self.stats.emptyMonth',
              )}
            </Label>
            {!list.length && !active && <ActionButton title={t('self.history.start')} onPress={start} />}
          </Panel>
        ) : (
          <>
            <Panel style={{ flexDirection: stacked ? 'column' : 'row', padding: 14 }}>
              {(['volume', 'count', 'avgTime'] as const).map((key, i) => (
                <View
                  key={key}
                  style={{
                    flex: stacked ? undefined : i ? 1 : 1.45,
                    borderLeftWidth: !stacked && i ? 1 : 0,
                    borderColor: c.borderDefault,
                    paddingLeft: i && !stacked ? 10 : 0,
                  }}
                >
                  <View style={[layout.row, { minHeight: 32, gap: 0 }]}>
                    <Label size={12.5} color={c.textSecondary}>
                      {t(`self.stats.${key}`)}
                    </Label>
                    {i === 0 && <Help kind="volume" />}
                  </View>
                  <View style={[layout.row, { gap: 3, flexWrap: 'wrap' }]}>
                    <Label size={21} bold>
                      {[stats.volume, stats.count, stats.average ?? '—'][i]}
                    </Label>
                    <Label size={12}>
                      {i === 0
                        ? 'kg'
                        : i === 1
                          ? t('self.stats.times')
                          : stats.average
                            ? t('self.stats.min')
                            : ''}
                    </Label>
                  </View>
                </View>
              ))}
            </Panel>
            <Panel>
              <View style={[layout.row, { flexWrap: 'wrap' }]}>
                <Label bold size={17}>
                  {t('self.stats.e1rmChange')}
                </Label>
                <Help kind="e1rm" />
                <View style={{ flex: 1 }} />
                <Pressable testID="see-chart" onPress={chart} style={[layout.row, { minHeight: 44 }]}>
                  <Label bold color={c.goldText}>
                    {t('self.stats.curve')}
                  </Label>
                  <Icon name="chevron-right" size={16} color={c.goldText} />
                </Pressable>
              </View>
              <Table
                change
                header={[
                  t('self.stats.lift'),
                  t('self.stats.first'),
                  t('self.stats.lastV'),
                  t('self.stats.change'),
                ]}
                rows={stats.changes.map(({ key, first, last }) => [
                  key === 'total' ? t('self.stats.total') : t(`self.dayName.${key}`),
                  first?.toFixed(1) ?? '—',
                  last?.toFixed(1) ?? '—',
                  first && last ? (last > first ? '+' : '') + (last - first).toFixed(1) : '—',
                ])}
              />
            </Panel>
            <Panel>
              <Label bold size={17}>
                {t(annual ? 'self.stats.monthly' : 'self.stats.weekly')}
              </Label>
              <Table
                header={[
                  t('self.stats.date'),
                  t('self.stats.volumeKg'),
                  t('self.stats.times') || t('self.stats.count'),
                  t('self.stats.avgTime'),
                ]}
                rows={stats.rows.map((row) => [
                  t(annual ? 'student.calendar.monthLabel' : 'student.calendar.daysLabel', [row.period]),
                  String(row.volume),
                  String(row.count),
                  time(row.average),
                ])}
              />
            </Panel>
          </>
        )}
      </ScrollView>
      {year !== undefined && (
        <Modal transparent onRequestClose={() => pick(undefined)}>
          <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: c.numberPadScrim }}>
            <Pressable style={{ flex: 1 }} onPress={() => pick(undefined)} />
            <ScrollView
              style={{ maxHeight: '85%', flexGrow: 0, backgroundColor: c.bgBase, borderRadius: 22 }}
              contentContainerStyle={layout.page}
            >
              <View style={layout.row}>
                {([-1, 1] as const).map((step) => (
                  <Pressable
                    key={step}
                    accessibilityLabel={t(step < 0 ? 'history.previousYear' : 'history.nextYear')}
                    onPress={() => pick(year + step)}
                    style={[
                      layout.middle,
                      { width: 44, height: 44, borderRadius: 22, backgroundColor: c.surfaceCard },
                    ]}
                  >
                    <Icon
                      name={step < 0 ? 'chevron-left' : 'chevron-right'}
                      size={21}
                      color={c.textPrimary}
                    />
                  </Pressable>
                ))}
                <Label bold size={19} style={{ flex: 1 }}>
                  {t('history.yearLabel', [year])}
                </Label>
                <ActionButton
                  secondary
                  style={{ minHeight: 44 }}
                  title={t('history.close')}
                  onPress={() => pick(undefined)}
                />
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  rowGap: 10,
                }}
              >
                {Array.from({ length: 12 }, (_, i) => (
                  <ActionButton
                    key={i}
                    id={'stats-month-' + (i + 1)}
                    secondary={year !== Number(month.slice(0, 4)) || i + 1 !== Number(month.slice(5))}
                    title={t('student.calendar.monthLabel', [i + 1])}
                    style={{ width: stacked ? '48%' : '23%', borderRadius: 12, paddingHorizontal: 2 }}
                    onPress={() => choose(i + 1)}
                  />
                ))}
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}
    </Screen>
  );
}
