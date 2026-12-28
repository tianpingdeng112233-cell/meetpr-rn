import { Help } from '@/features/glossary';
import { useId, useMemo, useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { font, useColors, GradientFill } from '@/design';
import { RewardMedalMotion } from '@/design/TrainingRewardMotion';
import { CelebrationMedal } from '@/features/training/WorkoutCelebrationView';
import { mondayOf } from '@/domain/plan/week-strip';
import { t } from '@/i18n';
import { useSelf } from '../context';
import { trainingHistory } from '../store';
import { checked, durationMinutes, historyFor, type Workout } from '../engine';
import { topSet, totals } from '../calculations';
import { brokenPR, successful, newest } from '../history';
import { ActionButton, Label, layout, Panel, titleOf, dateText, exerciseTitle } from './common';

function Countdown({ home }: { home: () => void }) {
  const [left, set] = useState(5);
  useEffect(() => {
    if (!left) {
      home();
      return;
    }
    const timer = setTimeout(() => set(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left, home]);
  return (
    <Label size={13} style={{ textAlign: 'center', paddingVertical: 14 }}>
      {t('self.reward.autoClose', [left])}
    </Label>
  );
}
function Medal() {
  const c = useColors();
  const glow = useId();
  return (
    <View testID="self-medal" pointerEvents="none" style={[layout.middle, { height: 132 }]}>
      <Svg testID="self-medal-glow" width={360} height={360} style={{ position: 'absolute' }}>
        <Defs>
          <RadialGradient id={glow}>
            <Stop stopColor={c.gold300} stopOpacity={0.32} />
            <Stop offset={1} stopColor={c.gold500} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx={180} cy={180} r={180} fill={`url(#${glow})`} />
      </Svg>
      <RewardMedalMotion>
        {/* B15 has a 76dp disc. The shared medal draws a 58dp disc. */}
        <View style={{ transform: [{ scale: 76 / 58 }] }}>
          <CelebrationMedal />
        </View>
      </RewardMedalMotion>
    </View>
  );
}

export function Completion({
  notice,
  w,
  review,
  report,
  home,
}: {
  notice?: ReactNode;
  w: Workout;
  review: boolean;
  report: () => void;
  home: () => void;
}) {
  const { state, store } = useSelf();
  const c = useColors();
  const { catalog, entries } = state;
  const list = trainingHistory(state);
  const current = list.find((item) => item.id === w.id) ?? w;
  const { nth, sum, moves } = useMemo(() => {
    const others = list.filter((item) => item.id !== current.id);
    const prior = others.filter((x) => newest(x, current) > 0);
    const nth = prior.filter((x) => mondayOf(x.workout_date) === mondayOf(current.workout_date)).length + 1;
    const sum = totals(checked(current));
    const moves = current.exercises
      .filter((e) => e.sets.some((s) => s.completed_at))
      .map((e) => {
        const sets = e.sets.filter((s) => s.completed_at && !s.is_warmup);
        const top = topSet(sets.filter((s) => s.reps));
        const last = topSet(historyFor(prior, e.exercise_id)[0]?.sets.filter(successful) ?? []);
        const pr = brokenPR(e, others, catalog, entries, current);
        const delta = last && top ? Number(((top.weight_kg ?? 0) - (last.weight_kg ?? 0)).toFixed(2)) : null;
        const diff = delta
          ? t('self.review.vsLast', [(delta > 0 ? '+' : '') + delta])
          : last && top && top.reps! > last.reps!
            ? t('self.review.moreReps', [top.reps! - last.reps!])
            : '';
        return {
          name: exerciseTitle(catalog, e.exercise_id),
          sets,
          top,
          pr,
          diff,
          failed: sets.filter((s) => !s.reps).length,
        };
      });
    return { nth, sum, moves };
  }, [list, current, catalog, entries]);
  const avg = sum.average?.toFixed(1);
  const duration = durationMinutes(w);
  const name = titleOf(w, catalog);
  const summary = [
    t('self.reward.reps', [sum.reps]),
    avg && 'RPE ' + avg,
    ...moves.filter((m) => m.pr).map((m) => t('self.reward.pr', [m.name, m.top.weight_kg!])),
  ]
    .filter(Boolean)
    .join(' · ');
  if (!review)
    return (
      <>
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 24,
            gap: 22,
          }}
        >
          <Medal />
          <Label bold size={28} style={{ textAlign: 'center' }}>
            {t(w.backfilled ? 'self.reward.past' : 'self.reward.today')}
          </Label>
          <View style={layout.row}>
            <View style={{ flex: 1, alignItems: 'center', gap: 5 }}>
              <Label bold color={c.goldText} size={23} style={{ textAlign: 'center' }}>
                {name}
              </Label>
              <Label size={13}>{t('self.reward.nth', [nth])}</Label>
            </View>
            <View style={{ width: 1, height: 54, backgroundColor: c.borderDefault }} />
            <View style={{ flex: 1, alignItems: 'center', gap: 5 }}>
              <Label bold color={c.goldText} size={23}>
                {t('self.workout.sets', [sum.setCount])}
              </Label>
              <Label size={13}>
                {sum.failed
                  ? t('self.reward.failed', [sum.failed])
                  : t('self.reward.exercises', [moves.length])}
              </Label>
            </View>
          </View>
          <Label size={14} mono style={{ textAlign: 'center' }}>
            {summary}
          </Label>
          <ActionButton
            id="report"
            title={t('self.reward.report')}
            onPress={report}
            style={{ minWidth: 176 }}
          />
          <View style={{ alignItems: 'center' }}>
            <Pressable onPress={home} style={[layout.middle, { minHeight: 44 }]}>
              <Label>{t('self.reward.done')}</Label>
            </Pressable>
            <View style={{ minHeight: 44 }}>{notice}</View>
          </View>
        </ScrollView>
        <Countdown home={home} />
      </>
    );
  const metrics = [
    ['exercises', moves.length],
    ['sets', sum.setCount],
    ['reps', sum.reps],
    ['avgRpe', avg ?? '—'],
  ] as const;
  return (
    <>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={layout.page}>
        <Label size={20} bold>
          {t('self.review.title')}
        </Label>
        <Label size={13} color={c.textSecondary}>
          {[dateText(w.workout_date, true), name, duration && t('self.review.minutes', [duration])]
            .filter(Boolean)
            .join(' · ')}
        </Label>
        <Panel style={{ overflow: 'hidden', borderColor: c.coachRequestBorder, borderWidth: 1 }}>
          <GradientFill
            direction="vertical"
            stops={[
              { color: c.reviewHeroTop, offset: 0 },
              { color: c.finishBase, offset: 1 },
            ]}
          />
          <View style={layout.row}>
            <Label size={13} bold color={c.finishInk}>
              {t('self.review.volume')}
            </Label>
            <Help kind="volume" />
          </View>
          <Label size={34} mono bold>
            {sum.volume} <Label size={15}>kg</Label>
          </Label>
          <View style={[layout.row, { flexWrap: 'wrap' }]}>
            {metrics.map(([key, value]) => (
              <Panel
                key={key}
                style={{ flex: 1, minWidth: 60, alignItems: 'center', gap: 2, padding: 8, borderRadius: 10 }}
              >
                <Label mono bold>
                  {value}
                </Label>
                <Label size={11} style={{ textAlign: 'center' }}>
                  {t(`self.review.${key}`)}
                </Label>
              </Panel>
            ))}
          </View>
        </Panel>
        <Label size={14} color={c.textSecondary}>
          {t('self.review.performance')}
        </Label>
        {moves.map((m) => (
          <Panel key={m.name}>
            <View style={layout.row}>
              <Label bold style={{ flex: 1 }}>
                {m.name} {m.pr ? 'PR' : ''}
              </Label>
              <Label color={c.success}>{t('self.workout.sets', [m.sets.length])}</Label>
            </View>
            <View style={[layout.row, { flexWrap: 'wrap' }]}>
              {!m.sets.length ? (
                <Label>{t('self.review.onlyWarmup')}</Label>
              ) : m.top ? (
                <Label size={13}>
                  {m.top.weight_kg
                    ? t('self.review.top', [m.top.weight_kg, m.top.reps!])
                    : t('self.workout.bodyweight') + ' × ' + m.top.reps}
                  {m.top.rpe ? ' @' + m.top.rpe : ''}
                </Label>
              ) : null}
              {!!m.diff && (
                <Label size={13} color={c.success}>
                  {m.diff}
                </Label>
              )}
              {!!m.failed && <Label color={c.danger}>{t('self.reward.failed', [m.failed])}</Label>}
            </View>
          </Panel>
        ))}
        <Label size={14} color={c.textSecondary}>
          {t('self.review.reflect')}
        </Label>
        <Panel>
          {(['goal', 'achieved', 'improve'] as const).map((field) => (
            <View key={field}>
              <Label bold>{t(`self.review.${field}`)}</Label>
              <TextInput
                multiline
                defaultValue={w.reflection?.[field] ?? ''}
                maxLength={200}
                placeholder={t(`self.review.${field}Hint`)}
                placeholderTextColor={c.textMuted}
                style={{
                  minHeight: 46,
                  ...font.body(14),
                  color: c.textPrimary,
                  borderBottomWidth: 1,
                  borderColor: c.borderHairline,
                }}
                onChangeText={(value) => void store.reflect(w.id, field, value)}
              />
            </View>
          ))}
        </Panel>
      </ScrollView>
      <View style={{ padding: 16 }}>
        <ActionButton id="home" title={t('self.review.close')} onPress={home} />
      </View>
    </>
  );
}
