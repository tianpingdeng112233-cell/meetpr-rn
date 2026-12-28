import { test, expect, jest, afterEach, beforeEach } from '@jest/globals';
import * as preferences from '../../settings/storage';
import { NumberPad } from '@/design/NumberPad';
import { Path, Text as SvgText } from 'react-native-svg';
import { Curve } from '../views/Curve';
import { Swipe } from '../views/Swipe';
import { RestTimer } from '../../training/RestTimer';
import { RestRingIntroduction } from '../../training/rest-timer-session';
import { workoutDate } from '../calculations';
import { offsetDate } from '@/domain/plan/week-strip';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Dimensions, Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { setLocaleOverride, t } from '@/i18n';
import { SelfStore } from '../store';
import { demoState } from '../demo';
import { SelfContext } from '../context';
import { SelfRoot } from '../views/SelfRoot';
import { start, toWire } from '../engine';
import { selfApi } from '@/api/domains/self-train';
import { colors, font, ThemeProvider } from '@/design';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ExercisePicker } from '@/features/exercise-picker';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('@expo/vector-icons/Feather', () => 'Icon');
const write=jest.fn(async()=>{});
let store: SelfStore, tree: ReactTestRenderer;
beforeEach(async () => {
  jest.useFakeTimers({ now: new Date('2026-12-27T12:00:00') });
  setLocaleOverride('zh');
  await AsyncStorage.clear();
  store = new SelfStore('demo', {read:async()=>demoState('new'),write}, undefined, demoState('new'));
  await store.ready;
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  store.stop();
  jest.useRealTimers();
  setLocaleOverride();
});
async function mount() {
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <SelfContext.Provider value={store}>
          <SelfRoot />
        </SelfContext.Provider>
      </ThemeProvider>,
    );
  });
}
const texts = () =>
  tree.root
    .findAllByType(Text)
    .map((n) => n.props.children)
    .flat()
    .join(' ');
const screenText = (value: string) =>
  tree.root.findAllByType(Text).find((node) => [node.props.children].flat().join('') === value)!;

async function press(id: string) {
  await act(async () => {
    await tree.root.findByProps({ testID: id }).props.onPress();
  });
}
test('choice → home → workout → keyboard → check → medal → review → history → profile', async () => {
  await mount();
  expect(texts()).toContain('有教练带你吗');
  await press('mode-self');
  expect(texts()).toContain('深蹲卧推日');
  await press('play-day0');
  expect(texts()).toContain('加一组');
  await press('check-0');
  expect(texts()).toContain('改成热身组');
  await press('effort-preset-8');
  await act(async () => {
    tree.root.findByProps({ accessibilityLabel: '5' }).props.onPress();
  });
  await press('pad-done');
  expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(5);
  expect(store.snapshot().active?.exercises[0].sets[0].completed_at).toBeTruthy();
  await press('finish');
  await press('complete-all');
  expect(texts()).toContain('今日训练完成');
  expect(texts()).toContain('RPE 8.0');
  await press('report');
  expect(texts()).toContain('训练反思');
  expect(screenText('8.0')).toBeDefined();
  await press('home');
  await press('tab-history');
  await press('day-' + workoutDate());
  expect(texts()).toContain('接着练');
  await press('page-back');
  await press('tab-profile');
  expect(texts()).toContain('训练模式');
});
test('collapse shows active, pause and return resumes, backfill hides timer', async () => {
  await store.choose('self');
  await store.replace(start('a', ['demo-0'], Date.now(), []));
  await mount();
  await press('return');
  await press('collapse');
  await press('center');
  expect(texts()).toContain('已暂停');
  await press('return');
  expect(store.snapshot().active?.pausedAt).toBeNull();
  await press('collapse');
  await act(async () => {
    await store.discard();
    await store.replace(start('b', ['demo-0'], Date.now(), [], null, '2020-01-01'));
  });
  await press('return');
  expect(texts()).toContain('完成训练');
  expect(tree.root.findAllByProps({ testID: 'rest-ring' })).toHaveLength(0);
});

test('RPE toggles, checked edit stays checked, warm-up blocks switching until unchecked', async () => {
  await store.choose('self');
  await mount();
  await press('play-day0');
  await press('reps-0');
  await press('effort-preset-8');
  expect(store.snapshot().active?.exercises[0].sets[0].rpe).toBe(8);
  await press('effort-preset-8');
  expect(store.snapshot().active?.exercises[0].sets[0].rpe).toBeNull();
  await act(async () => {
    tree.root.findByProps({ accessibilityLabel: '5' }).props.onPress();
  });
  await press('pad-done');
  await press('reps-0');
  await act(async () => {
    tree.root.findByProps({ accessibilityLabel: '0' }).props.onPress();
  });
  await press('pad-done');
  expect(store.snapshot().active?.exercises[0].sets[0].completed_at).toBeTruthy();
  expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(0);
  await act(async () => {
    await store.act({ type: 'set', i: 0, j: 0, values: { is_warmup: true } });
  });
  await press('collapse');
  expect(tree.root.findAllByProps({ testID: 'play-day1' })).toHaveLength(0);
  await press('return');
  await press('check-0');
  await press('collapse');
  await press('play-day1');
  await press('undo');
  expect(store.snapshot().active?.dayId).toBe('day0');
  expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(0);
});

test('complete all, undo and independent reminder switch keep the draft', async () => {
  await store.choose('self');
  const initial = start('draft', ['demo-0'], Date.now(), []);
  await store.replace(initial);
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 4 } });
  await store.setAlways(true);
  await mount();
  await press('return');
  await press('finish');
  expect(texts()).toContain('已勾上其余 1 组');
  await press('undo');
  expect(store.snapshot().active?.exercises[0].sets[0].completed_at).toBeNull();
  await act(async () => {
    await store.setAlways(false);
  });
  await press('finish');
  expect(texts()).toContain('还有 1 组没打勾');
});

test('repeat uses selected workout including coached warmups, not a newer session', async () => {
  store.stop();
  store = new SelfStore('regular', undefined, undefined, demoState('regular'));
  await store.ready;
  await mount();
  await press('tab-history');
  await press('day-' + store.snapshot().workouts.demo18.workout_date);
  await press('repeat-demo18');
  const sets = () => store.snapshot().active!.exercises[0].sets;
  expect(sets().map((r) => r.weight_kg)).toEqual([100, 165, 165, 165]);
  expect(sets().every((r) => !r.completed_at && r.rpe === null)).toBe(true);
  await press('collapse');
  await press('tab-history');
  await press('day-' + store.snapshot().coached.find((w) => w.id === 'demo11')!.workout_date);
  await press('repeat-demo11');
  expect(sets()[0].is_warmup).toBe(true);
  expect(sets()[1].weight_kg).toBe(160);
});

test('two finished workouts on one day stay distinct and continue reopens only the latest', async () => {
  await store.choose('self');
  const now = Date.parse(workoutDate() + 'T12:00:00');
  for (const [id, time] of [
    ['first', now],
    ['second', now + 60000],
  ] as const) {
    await store.replace(start(id, ['demo-0'], time, []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } }, time);
    await store.complete(time + 10000);
  }
  expect(Object.keys(store.snapshot().workouts)).toHaveLength(2);
  await mount();
  await press('tab-history');
  await press('day-' + store.snapshot().workouts.second.workout_date);
  expect(tree.root.findAllByProps({ testID: 'repeat-first' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'repeat-second' }).length).toBeGreaterThan(0);
  expect(await store.continue('second', now + 86400000)).toBe(false);
  await act(async () => {
    await store.continue('second', now + 120000);
  });
  expect(store.snapshot().active?.paused_seconds).toBe(50);
  expect(Object.keys(store.snapshot().workouts)).toEqual(['first']);
});

test.each(['picker', 'terms', 'finish', 'countdown', 'profile'])(
  'rest notification dismisses %s and keeps the current numbers and countdown',
  async overlay => {
    await (await RestRingIntroduction.load(store.owner)).markSettingsShown();
    await store.choose('self');
    await mount();
    await press('play-day0');
    await press('reps-0');
    await act(async () => tree.root.findByProps({ accessibilityLabel: '5' }).props.onPress());
    await press('pad-done');
    const workout = store.snapshot().active!;
    expect(workout.rest).toBeTruthy();
    if (overlay === 'picker') {
      await press('add-exercise');
      await press('exercise-demo-2');
      expect(tree.root.findByType(ExercisePicker)).toBeDefined();
    } else if (overlay === 'terms') {
      await press('weight_kg-0');
      await act(async () => tree.root.findByProps({ accessibilityLabel: '7' }).props.onPress());
      await press('help-rpe');
      await press('all-terms');
      expect(texts()).toContain('英文缩写');
    } else if (overlay === 'finish') {
      await press('finish');
      expect(tree.root.findByProps({ testID: 'complete-all' })).toBeDefined();
    } else if (overlay === 'countdown') {
      await press('rest-ring');
      expect(texts()).toContain(t('training.restRing.collapse'));
    } else {
      await press('collapse');
      await press('tab-profile');
      await press('profile-terms');
      expect(texts()).toContain('英文缩写');
    }
    await act(async () => { await store.openRest(workout.id); await store.settled(); });
    expect(tree.root.findAllByType(ExercisePicker)).toHaveLength(0);
    expect(tree.root.findAllByProps({ testID: 'complete-all' })).toHaveLength(0);
    expect(texts()).not.toContain('英文缩写');
    expect(texts()).not.toContain(t('training.restRing.collapse'));
    expect(tree.root.findByProps({ testID: 'reps-0' }).findAllByType(Text)[0].props.children).toBe(5);
    if (overlay === 'terms') expect(store.snapshot().active!.exercises[0].sets[0].weight_kg).toBe(7);
    expect(store.snapshot().active).toMatchObject({ id: workout.id, rest: workout.rest });
    expect(store.snapshot().active!.exercises).toHaveLength(workout.exercises.length);
  },
);

test('rest notification leaves workout name editing', async () => {
  await (await RestRingIntroduction.load(store.owner)).markSettingsShown();
  const dismiss = jest.spyOn(Keyboard, 'dismiss');
  await store.choose('self');
  await mount();
  await press('play-day0');
  const ring = () => tree.root.findAllByProps({ testID: 'rest-ring' }).length;
  expect(ring()).toBeGreaterThan(0);
  const name = tree.root.findAll(x => x.props.onFocus && x.props.selectTextOnFocus && x.props.defaultValue)[0];
  await act(async () => name.props.onFocus());
  expect(ring()).toBe(0);
  dismiss.mockClear();
  await act(async () => { await store.openRest(store.snapshot().active!.id); await store.settled(); });
  expect(dismiss).toHaveBeenCalled();
  expect(ring()).toBeGreaterThan(0);
});

test('center starts the selected exercises, add blocks duplicates, exercises tab joins active', async () => {
  await store.choose('self');
  await mount();
  await press('center');
  expect(store.snapshot().active).toBeNull();
  await press('exercise-demo-1');
  await press('exercise-demo-0');
  await press('picker-confirm');
  expect(store.snapshot().active?.exercises.map((e) => e.exercise_id)).toEqual(['demo-1', 'demo-0']);
  await press('add-exercise');
  expect(texts()).toContain('已加');
  await press('exercise-demo-2');
  await press('picker-confirm');
  await press('collapse');
  await press('tab-exercises');
  await press('exercise-demo-3');
  await press('picker-confirm');
  expect(store.snapshot().active?.exercises.map((e) => e.exercise_id)).toEqual([
    'demo-1',
    'demo-0',
    'demo-2',
    'demo-3',
  ]);
});

test('new day follows selection, avoids duplicate names, delete and undo preserve position', async () => {
  await store.choose('self');
  await mount();
  await press('new-day');
  await press('exercise-demo-2');
  await press('picker-confirm');
  const created = store.snapshot().days[2];
  expect(created).toMatchObject({ name: '硬拉日 2', exercise_ids: ['demo-2'] });
  expect(store.snapshot().active).toBeNull();
  await act(async () =>
    tree.root
      .findByProps({ testID: 'day-row-' + created.id })
      .props.onAccessibilityAction({ nativeEvent: { actionName: 'delete' } }),
  );
  expect(store.snapshot().days).toHaveLength(2);
  await press('undo');
  expect(store.snapshot().days[2]).toEqual(created);
});

test('calendar empty, past picker, future disabled and history list failure', async () => {
  await store.choose('self');
  await mount();
  await press('tab-history');
  expect(texts()).toContain('还没有训练记录');
  const icon = tree.root.findByProps({ name: 'calendar-blank-outline' });
  expect(StyleSheet.flatten(icon.parent!.props.style)).toMatchObject({
    width: 44,
    height: 44,
    backgroundColor: colors.pickerTray,
  });
  const today = workoutDate();
  const past = offsetDate(today, -1);
  expect(tree.root.findByProps({ testID: 'day-' + offsetDate(today, 1) }).props.onPress).toBeUndefined();

  await press('day-' + past);
  await press('log-past');
  await press('exercise-demo-0');
  await press('picker-confirm');
  expect(store.snapshot().active?.workout_date).toBe(past);
  await act(async () => {
    await store.discard();
  });
  await act(async () => {
    await store.replace(start('failed', ['demo-0'], Date.now(), []));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 0, weight_kg: 150 } });
    await store.complete();
  });
  await press('calendar-mode');
  await press('mode-list');
  expect(texts()).toContain('150');
  expect(texts()).toContain('接着练');
});

test('stats by month, year and empty month, chart follows finger and returns to latest', async () => {
  store.stop();
  store = new SelfStore('stats', undefined, undefined, demoState('regular', '2026-12-27'));
  await store.ready;
  await mount();
  await press('tab-history');
  await press('stats');
  await press('help-volume');
  expect(texts()).toContain('热身组不算');
  await press('help-close');
  expect(texts()).toContain('每周明细');
  expect(screenText('1–6日')).toBeDefined();
  expect(screenText('次数')).toBeDefined();
  expect(screenText('训练容量').props.numberOfLines).toBe(1);
  await press('year');
  expect(texts()).toContain('每月明细');
  expect(texts()).toContain('78');
  await press('month');
  await press('stats-period');
  await press('stats-month-1');
  expect(texts()).toContain('这个月没有训练');
  await press('stats-period');
  await press('stats-month-12');
  await press('see-chart');
  const chart = () => tree.root.findByProps({ testID: 'trend-chart' }).props;
  const latest = texts();
  await act(async () => chart().onResponderGrant({ nativeEvent: { locationX: 0 } }));
  expect(texts()).not.toEqual(latest);
  await act(async () => chart().onResponderRelease());
  expect(texts()).toEqual(latest);
  await press('trend-bench');
  expect(texts()).toContain('最好成绩');
});

test('profile PR adds from 20, edits on blur, steps and clears, calculator and export available', async () => {
  await store.choose('self');
  await mount();
  await press('tab-profile');
  expect(texts()).toContain('导出数据');
  await press('profile-bench');
  const input = () => tree.root.findByProps({ testID: 'pr-bench' }).props;
  expect(input().autoFocus).toBe(true);
  await press('plus-bench');
  expect(input().value).toBe('20');
  await press('minus-bench');
  expect(input().value).toBe('17.5');
  await act(async () => input().onChangeText('87.5'));
  await act(async () => input().onBlur());
  expect(store.snapshot().entries[0].weight_kg).toBe(87.5);
  expect(texts()).toContain('下次破 PR 就有曲线');
  await act(async () => input().onChangeText(''));
  await act(async () => input().onBlur());
  expect(input().value).toBe('');
  expect(texts()).toContain('还没有卧推 PR');
  expect(texts()).toContain('e1RM 换算');
});

test('four explainers, all 17 terms and return to the live RPE keyboard', async () => {
  await store.choose('self');
  await mount();
  await press('help-e1rm');
  expect(texts()).toContain('极限大约 116 kg');
  await press('help-close');
  await press('tab-profile');
  await press('help-pr');
  expect(texts()).toContain('新 PR');
  await press('help-close');
  await press('profile-terms');
  const entries = tree.root.findAll(
    (node) => node.props.accessibilityRole === 'header' && node.type === Text,
  );
  expect(entries).toHaveLength(17);
  expect(texts()).not.toContain('self.terms.');
  await press('page-back');
  await press('tab-home');
  await press('play-day0');
  await press('reps-0');
  await press('help-rpe');
  expect(texts()).toContain(t('training.explainer.rpe.title'));
  await press('all-terms');
  expect(texts()).toContain('英文缩写');
  await press('page-back');
  await press('effort-preset-8');
  expect(store.snapshot().active?.exercises[0].sets[0].rpe).toBe(8);
});

test.each(['en', 'zh-Hant'] as const)(
  '%s dark large text, no days, no exercises, no stats and single e1RM',
  async (locale) => {
    setLocaleOverride(locale);
    await AsyncStorage.setItem('meetpr.appearance', 'dark');
    const dimensions = jest.spyOn(Dimensions, 'get');
    dimensions.mockReturnValue({ width: 360, height: 740, fontScale: 2, scale: 3 });
    try {
      await store.choose('self');
      await store.setDay('day0', null);
      await store.setDay('day1', null);
      await mount();
      expect(texts()).toContain(t('self.home.noDays'));
      await press('home-total');
      expect(texts()).toContain(t('self.trend.e1rmTotalEmpty'));
      await press('page-back');
      await press('tab-history');
      await press('stats');
      expect(texts()).toContain(t('self.history.empty'));
      await press('page-back');
      await press('tab-profile');
      expect(texts()).toContain(t('self.trend.fill'));
      await press('center');
      await press('exercise-demo-0');
      await press('picker-confirm');
      await act(async () => store.act({ type: 'remove', i: 0 }));
      expect(texts()).toContain(t('self.workout.noExercise'));
      expect(tree.root.findAllByProps({ testID: 'finish' })).toHaveLength(0);
      await press('add-exercise');
      await press('exercise-demo-0');
      await press('picker-confirm');
      await act(async () => {
        await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 100, reps: 5 } });
        await store.complete();
      });
      await press('tab-home');
      await press('home-total');
      await press('trend-squat');
      expect(texts()).toContain(t('self.trend.e1rmOne'));
    } finally {
      dimensions.mockRestore();
    }
  },
);

test('restore empty list mode with no button for a future date', async () => {
  await store.choose('self');
  await store.setCalendar('list');
  await mount();
  await press('tab-history');
  await press('day-2026-12-28');
  expect(texts()).toContain('没有训练');
  expect(texts()).not.toContain('开始训练');
  expect(texts()).not.toContain('补记这天');
});

test('return from PR commits the input even without native blur', async () => {
  await store.choose('self');
  await mount();
  await press('tab-profile');
  await press('profile-squat');
  await act(async () => tree.root.findByProps({ testID: 'pr-squat' }).props.onChangeText('115'));
  await press('page-back');
  expect(store.snapshot().entries[0]?.weight_kg).toBe(115);
});

test('continue can undo replacing an unchecked draft without erasing the completed workout', async () => {
  await store.choose('self');
  await store.replace(start('previous', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 3 } });
  await store.complete();
  await store.replace(start('draft', ['demo-1'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 7 } });
  await mount();
  await press('tab-history');
  await press('day-' + workoutDate());
  await press('repeat-previous');
  await press('undo');
  expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(7);
  expect(store.snapshot().workouts.previous.finished_at).toBeTruthy();
});

test('e1RM page keeps most recent valid record when the home window expires', async () => {
  await store.choose('self');
  await store.replace(start('old', ['demo-0'], Date.now(), [], null, '2026-05-01'));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 1, weight_kg: 121, rpe: 10 } });
  await store.complete();
  await mount();
  await press('home-total');
  await press('trend-squat');
  expect(texts()).toContain('121.0');
});

test('picker with a partial catalog can explicitly retry a failed load', async () => {
  await store.choose('self');
  const load = jest
    .spyOn(store, 'loadCatalog')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue(undefined);
  await mount();
  await press('center');
  expect(texts()).toContain('竞技深蹲');
  await press('retry-catalog');
  expect(load).toHaveBeenLastCalledWith(true);
});

test('demo picker includes equipment, movement and accessory category for automatic day names', async () => {
  await store.choose('self');
  await mount();
  await press('new-day');
  await press('category-back');
  await press('exercise-demo-3');
  expect(texts()).toContain('水平拉');
  await press('picker-confirm');
  expect(store.snapshot().days.at(-1)?.name).toBe('背日');
});

test('exercise tab has its own wordmark, feedback is blank unless reporting a missing search, profile links open existing routes', async () => {
  await store.choose('self');
  await mount();
  await press('tab-exercises');
  expect(tree.root.findAllByProps({ testID: 'exercise-wordmark' }).length).toBeGreaterThan(0);
  const picker = tree.root.findByType(ExercisePicker);
  expect(picker.props.header).toBeTruthy();
  expect(texts()).toContain('动作');
  await press('exercise-feedback');
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/profile/feedback', params: { from: 'picker' } });
  picker.props.onFeedback('Zercher');
  expect(mockPush).toHaveBeenLastCalledWith({
    pathname: '/profile/feedback',
    params: { missing: 'Zercher' },
  });
  await press('tab-profile');
  for (const [tool, route] of [
    ['bodyWeight', '/progress/body-weight'],
    ['meets', '/progress/meets'],
    ['convert', '/progress/calculator'],
    ['rpeTable', '/progress/rpe-table'],
    ['settings', '/profile/settings'],
  ]) {
    await press('profile-' + tool);
    expect(mockPush).toHaveBeenLastCalledWith(route);
  }
});
test('PR scrubbing restores the latest manual value and stats have an empty year', async () => {
  await store.choose('self');
  await store.setPR('bench', 100, new Date('2026-12-23T12:00:00'));
  await store.setPR('bench', 110, new Date('2026-12-26T12:00:00'));
  await store.replace(start('prev', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 3, weight_kg: 50 } });
  await store.complete();
  await mount();
  await press('tab-profile');
  await press('profile-pr');
  expect(texts()).toContain(t('self.trend.prTotalEmpty'));
  await press('trend-bench');
  const chart = () => tree.root.findByProps({ testID: 'trend-chart' }).props;
  const latest = texts();
  await act(async () => chart().onResponderMove({ nativeEvent: { locationX: 0 } }));
  expect(texts()).toContain('100');
  expect(texts()).not.toEqual(latest);
  await act(async () => chart().onResponderRelease());
  expect(texts()).toEqual(latest);
  await press('page-back');
  await press('tab-history');
  await press('stats');
  await press('year');
  await press('stats-period');
  await act(async () =>
    tree.root.findByProps({ accessibilityLabel: t('history.previousYear') }).props.onPress(),
  );
  await press('stats-month-12');
  expect(texts()).toContain(t('self.stats.emptyYear'));
});

test('P4 new day is disabled at fifty saved days and the store refuses another', async () => {
  await store.choose('self');
  const day = store.snapshot().days[0];
  for (let i = 2; i <= 50; i++) await store.setDay('day' + i, { ...day, id: 'day' + i });
  await mount();
  expect(tree.root.findByProps({ testID: 'new-day' }).props.disabled).toBe(true);
  expect(store.snapshot().days).toHaveLength(50);
});

test('P19 cleared PR stops at the clear date without a gain to today', async () => {
  await store.choose('self');
  for (const [date, kg] of [
    ['20', 100],
    ['21', 110],
    ['22', 0],
  ] as const)
    await store.setPR('bench', kg, new Date('2026-12-' + date + 'T12:00:00'));
  await mount();
  await press('tab-profile');
  await press('profile-pr');
  await press('trend-bench');
  expect(texts()).not.toContain('至今');
  expect(tree.root.findByType(Curve).props.endDate).toBe('2026-12-22');
});

test('A12 list groups only working sets with compact dividers, day detail still includes warm-ups', async () => {
  store.stop();
  const seed = demoState('regular');
  seed.calendar = 'list';
  const workout = seed.workouts.demo21;
  workout.exercises.push({ exercise_id: 'demo-1', note: null, sets: [{ ...workout.exercises[0].sets[0], key: 99 }] });
  store = new SelfStore('a12', undefined, undefined, seed);
  await store.ready;
  await mount();
  await press('tab-history');
  await press('day-' + workout.workout_date);
  expect(screenText('热')).toBeUndefined();
  expect(screenText('竞技卧推')).toBeUndefined();
  expect(screenText('竞技深蹲')).toBeDefined();
  expect(screenText('腿举')).toBeDefined();
  expect(tree.root.findAllByType(Text).filter(n => [n.props.children].flat().join('') === '140 × 5')).toHaveLength(4);
  expect(tree.root.findAllByType(Text).filter(n => [n.props.children].flat().join('') === '180 × 10')).toHaveLength(3);
  const blocks = tree.root.findAllByType(View).filter(node => {
    const style = StyleSheet.flatten(node.props.style);
    return style?.borderTopWidth === 1 && style.paddingVertical === 11 && style.gap === 8;
  });
  expect(blocks).toHaveLength(2);
  const groups = tree.root.findAllByType(View).filter(node => {
    const style = StyleSheet.flatten(node.props.style);
    return style?.flexWrap === 'wrap' && style.gap === 6 && style.alignContent === 'flex-start';
  });
  expect(groups).toHaveLength(2);
  await press('history-title-demo21');
  expect(screenText('热')).toBeDefined();
  expect(screenText('竞技卧推')).toBeDefined();
  expect(screenText('60 kg × 8')).toBeDefined();
});

test('P18 active list shows unchecked numbers and the title returns to training', async () => {
  await store.choose('self');
  await store.replace(start('active', ['demo-0'], Date.now(), [], 'Draft'));
  await store.act({ type: 'set', i: 0, j: 0, values: { weight_kg: 123, reps: 4 } });
  await mount();
  await press('tab-history');
  await press('calendar-mode');
  await press('mode-list');
  expect(texts()).toContain('123');
  await press('history-title-active');
  expect(texts()).toContain('加一组');
});

test('P20 selected RPE 6.5 explains remaining reps', async () => {
  await store.choose('self');
  await mount();
  await press('play-day0');
  await press('reps-0');
  await press('effort-preset-6.5');
  expect(texts()).toContain(t('student.setEntryRpe.copy004'));
});

test('S3 pressing Done in the same turn as the digit checks once', async () => {
  await store.choose('self');
  await mount();
  await press('play-day0');
  await press('reps-0');
  await act(async () => {
    tree.root.findByProps({ accessibilityLabel: '5' }).props.onPress();
    await tree.root.findByProps({ testID: 'pad-done' }).props.onPress();
  });
  const row = store.snapshot().active!.exercises[0].sets[0];
  expect(row.reps).toBe(5);
  expect(row.completed_at).toBeTruthy();
});

test('P6 keyboard keeps the second row through undo of the first', async () => {
  await store.choose('self');
  await store.replace(start('two', ['demo-0'], Date.now(), []));
  await store.act({ type: 'addSet', i: 0 });
  await mount();
  await press('return');
  await act(async () =>
    tree.root
      .findAllByType(Swipe)
      .find((node) => !node.props.move)!
      .props.remove(),
  );
  await press('reps-1');
  await press('undo');
  await act(async () => tree.root.findByProps({ accessibilityLabel: '5' }).props.onPress());
  await press('pad-done');
  const rows = store.snapshot().active!.exercises[0].sets;
  expect(rows.map((r) => r.reps)).toEqual([null, 5]);
  expect(rows[1].completed_at).toBeTruthy();
});

test('P7 undo completion and removal include edits queued just before the action', async () => {
  await store.choose('self');
  await store.replace(start('note', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 3 } });
  await store.setAlways(true);
  await mount();
  await press('return');
  const note = () =>
    tree.root.findAllByType(TextInput).find((n) => n.props.placeholder === t('self.workout.note'))!;
  await act(async () => {
    note().props.onChangeText('new');
    tree.root.findByProps({ testID: 'finish' }).props.onPress();
  });
  await press('undo');
  expect(store.snapshot().active?.exercises[0].note).toBe('new');
  await act(async () => {
    note().props.onChangeText('later');
    await tree.root
      .findAllByType(Swipe)
      .find((n) => n.props.move)!
      .props.remove();
  });
  await press('undo');
  expect(store.snapshot().active?.exercises[0].note).toBe('later');
});

test('P21 standby ring follows the expanded accessory', async () => {
  await store.choose('self');
  await store.replace(start('ring', ['demo-0', 'demo-3'], Date.now(), []));
  await mount();
  await press('return');
  await act(async () =>
    tree.root
      .findAllByType(Swipe)
      .filter((n) => n.props.move)[1]
      .props.toggle(),
  );
  expect(tree.root.findByType(RestTimer).props.accessory).toBe(true);
});

test('P14 a training day keeps its name even when only bench was trained', async () => {
  await store.choose('self');
  await mount();
  await press('play-day0');
  await act(async () => {
    await store.act({ type: 'set', i: 1, j: 0, values: { reps: 3 } });
  });
  await press('finish');
  await press('complete-all');
  expect(texts()).toContain('深蹲卧推日');
});

test('P7 switching and undo keep queued local edits', async () => {
  await store.choose('self');
  await mount();
  await press('play-day0');
  await press('collapse');
  await act(async () => {
    void store.act({ type: 'note', i: 0, note: 'queued' });
    await tree.root.findByProps({ testID: 'play-day1' }).props.onPress();
  });
  await press('undo');
  expect(store.snapshot().active!.exercises[0].note).toBe('queued');
});

test('S3 failed edit cannot check the old prefilled number', async () => {
  await store.choose('self');
  await mount();
  await press('play-day0');
  await act(async () => {
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  });
  await press('reps-0');
  write.mockRejectedValueOnce(Error('full'));
  await act(async () => {
    tree.root.findByProps({ accessibilityLabel: '7' }).props.onPress();
    await tree.root.findByProps({ testID: 'pad-done' }).props.onPress();
  });
  const row = store.snapshot().active!.exercises[0].sets[0];
  expect(row.completed_at && row.reps === 5).toBeFalsy();
});

test('P14 English generated day keeps its full saved name on partial completion', async () => {
  setLocaleOverride('en');
  await store.choose('self');
  await mount();
  await press('new-day');
  await press('exercise-demo-0');
  await press('exercise-demo-1');
  await press('picker-confirm');
  const day = store.snapshot().days.at(-1)!;
  await press('play-' + day.id);
  await act(async () => {
    await store.act({ type: 'set', i: 1, j: 0, values: { reps: 4 } });
  });
  await press('finish');
  await press('complete-all');
  expect(day.name).toBe('Squat & Bench Day');
  expect(texts()).toContain(day.name);
});

test('S3 complete all cannot tick an old number after failed input and closing the pad', async () => {
  await store.choose('self');
  await store.replace(start('failed', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await mount();
  await press('return');
  await press('reps-0');
  write.mockRejectedValueOnce(Error('full'));
  await act(async () => tree.root.findByProps({ accessibilityLabel: '7' }).props.onPress());
  await act(async () => tree.root.findByType(NumberPad).props.onCancel());
  await press('finish');
  await press('complete-all');
  expect(store.snapshot().active?.id).toBe('failed');
  expect(store.snapshot().workouts.failed).toBeUndefined();
  await act(async () => tree.root.findByType(NumberPad).props.onChangeText('7'));
  await press('pad-done');
  expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(7);
});

test('S3 immediately finishing after uncheck asks before refilling even with slow preferences', async () => {
  await store.choose('self');
  await store.replace(start('uncheck', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await store.act({ type: 'check', i: 0, j: 0, seconds: null });
  await mount();
  await press('return');
  const slow = jest.spyOn(preferences, 'readRestPreference').mockImplementation(() => new Promise(() => {}));
  await act(async () => {
    tree.root.findByProps({ testID: 'check-0' }).props.onPress();
    tree.root.findByProps({ testID: 'finish' }).props.onPress();
    await store.settled();
  });
  slow.mockRestore();
  expect(store.snapshot().active?.exercises[0].sets[0].completed_at).toBeNull();
  expect(texts()).toContain(t('self.finish.title', [1]));
});

test('P1 only today resume takes over a remote unfinished history item', async () => {
  const seed = demoState('regular');
  const remote = start('remote', ['demo-0'], Date.now(), []);
  Object.assign(remote.exercises[0].sets[0], { reps: 5, completed_at: new Date().toISOString() });
  seed.workouts = { remote };
  seed.active = null;
  store.stop();
  store = new SelfStore('p1', undefined, undefined, seed);
  await store.ready;
  await mount();
  await press('tab-history');
  await press('day-' + workoutDate());
  expect(texts()).toContain('接着练');
  await press('repeat-remote');
  expect(store.snapshot().active?.id).toBe('remote');
});

test('P17 curve and headline use today after the 28-day peak expires', async () => {
  await store.choose('self');
  for (const [date, weight_kg] of [
    ['2026-11-29', 150],
    ['2026-12-22', 140],
  ] as const) {
    await store.replace(start(date, ['demo-0'], Date.now(), [], null, date));
    await store.act({ type: 'set', i: 0, j: 0, values: { reps: 1, weight_kg, rpe: 10 } });
    await store.complete();
  }
  await mount();
  await press('home-total');
  await press('trend-squat');
  expect(tree.root.findAllByType(Curve).find((c) => !c.props.mini)!.props.series).toEqual([
    { date: '2026-11-29', value: 150 },
    { date: '2026-12-22', value: 150 },
    { date: '2026-12-27', value: 140 },
  ]);
  expect(texts()).toContain('140.0');
});

test.each<['zh' | 'en', number]>([
  ['zh', 12],
  ['en', 24],
])(
  'P14 %s caps day and workout inputs, clearing restores automatic naming',
  async (locale, limit) => {
    setLocaleOverride(locale);
    await store.choose('self');
    await mount();
    await press('new-day');
    await press('exercise-demo-0');
    await press('exercise-demo-1');
    const title = tree.root.findAllByType(TextInput).find((n) => n.props.maxLength)!;
    expect(title.props.maxLength).toBe(limit);
    const name = '123456789012345678901234';
    await act(async () => title.props.onChangeText(name));
    await press('picker-confirm');
    const day = store.snapshot().days.at(-1)!;
    expect(day.name).toBe(name.slice(0, limit));
    await press('play-' + day.id);
    const field = tree.root.findByProps({ accessibilityLabel: day.name });
    expect(field.props.maxLength).toBe(limit);
    expect(store.snapshot().active?.nameSource).toBe('day');
    await act(async () => {
      field.props.onChangeText('');
      await store.act({ type: 'set', i: 1, j: 0, values: { reps: 3 } });
    });
    expect(store.snapshot().active?.nameSource).toBe('automatic');
    await press('finish');
    await press('complete-all');
    expect(texts()).toContain(locale === 'zh' ? '卧推日' : 'Bench Day');
    expect(texts()).not.toContain(day.name);
  },
);

test('a late native deadline cannot erase the following rest', async () => {
  await store.choose('self');
  await store.replace(start('rests', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await store.act({ type: 'addSet', i: 0 });
  await store.act({ type: 'check', i: 0, j: 0, seconds: 60 });
  await mount();
  const stale = tree.root.findByType(RestTimer).props.onDeadline;
  await act(async () => {
    await store.act({ type: 'check', i: 0, j: 1, seconds: 90 });
    stale(null);
    await store.settled();
  });
  expect(store.snapshot().active?.rest?.trigger).toBe(1);
});

test('late discard confirmation never removes the replacement workout', async () => {
  await store.choose('self');
  await store.replace(start('first', ['demo-0'], Date.now(), []));
  await mount();
  await press('return');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await act(async () => tree.root.findByProps({ accessibilityLabel: t('chat.more') }).props.onPress());
  const discard = alert.mock.calls[0][2]![0].onPress!;
  alert.mockRestore();
  await act(async () => {
    await store.replace(start('second', ['demo-0'], Date.now(), []));
  });
  await act(async () => {
    await discard();
  });
  expect(store.snapshot().active?.id).toBe('second');
});

test('S3 check time stays at tap while rest preference loads before completion', async () => {
  await store.choose('self');
  await store.replace(start('tap', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await mount();
  await press('return');
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const original = preferences.readRestPreference;
  const slow = jest.spyOn(preferences, 'readRestPreference').mockImplementation(async (id) => {
    await waiting;
    return original(id);
  });
  const now = new Date().toISOString();
  await act(async () => {
    tree.root.findByProps({ testID: 'check-0' }).props.onPress();
    tree.root.findByProps({ testID: 'finish' }).props.onPress();
    await Promise.resolve();
    jest.setSystemTime(Date.now() + 5000);
    release();
    await store.settled();
  });
  slow.mockRestore();
  const done = store.snapshot().workouts.tap;
  expect(done.exercises[0].sets[0].completed_at).toBe(now);
  expect(done.finished_at).toBe(now);
});

test('P14 double confirm creates one day with a unique name and current position', async () => {
  await store.choose('self');
  await mount();
  await press('new-day');
  await press('exercise-demo-0');
  const confirm = tree.root.findByType(ExercisePicker).props.onConfirm;
  const prior = store.snapshot().days.length;
  await act(async () => {
    void store.setDay('other', { id: 'other', exercise_ids: ['demo-0'], name: '深蹲日', position: 8 });
    await Promise.all([confirm(['demo-0']), confirm(['demo-0'])]);
  });
  const days = store.snapshot().days;
  expect(days).toHaveLength(prior + 2);
  expect(days.at(-1)).toMatchObject({ name: '深蹲日 2', position: 9 });
});

test('walkthrough complete all saves warmups, undo restores them, ordinary finish skips them', async () => {
  await store.choose('self');
  await store.replace(start('warm', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5, is_warmup: true } });
  await store.act({ type: 'addSet', i: 0 });
  await mount();
  await press('return');
  await press('finish');
  expect(texts()).toContain(t('self.finish.title', [1]));
  await press('complete-all');
  expect(texts()).toContain(t('self.workout.filled', [1]));
  expect(store.snapshot().workouts.warm.exercises[0].sets.map(s => s.key)).toEqual([0, 1]);
  await press('undo');
  expect(store.snapshot().active!.exercises[0].sets.every(s => !s.completed_at)).toBe(true);
  await press('check-1');
  await press('finish');
  expect(store.snapshot().workouts.warm.exercises[0].sets.map((s) => s.key)).toEqual([1]);
});

test('P17 draw about fourteen segments without losing intermediate drag targets', async () => {
  const select = jest.fn();
  const series = Array.from({ length: 57 }, (_, i) => ({
    date: offsetDate('2026-12-27', i - 56),
    value: 100 + i,
  }));
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <Curve series={series} today="2026-12-27" select={select} />
      </ThemeProvider>,
    );
  });
  const line = tree.root.findAllByType(Path).find((n) => n.props.fill === 'none')!;
  expect(line.props.d.match(/C /g)).toHaveLength(14);
  await act(async () =>
    tree.root
      .findByProps({ testID: 'trend-chart' })
      .props.onResponderMove({ nativeEvent: { locationX: 18 + 318 / 56 } }),
  );
  expect(select).toHaveBeenCalledWith(1);
});

test('home keeps saved days first and orders distinct history by oldest last workout', async () => {
  store.stop();
  const state = demoState('regular');
  state.days = demoState('new').days;
  store = new SelfStore('home-order', undefined, undefined, state);
  await store.ready;
  await mount();
  const plays = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID?.startsWith('play-'));
  expect(plays.map((n) => n.props.testID)).toEqual(['play-day0', 'play-day1', 'play-demo21', 'play-demo23']);
});

test.each<['zh' | 'en', string, string, string]>([
  ['zh', '深蹲日', '深蹲卧推日', '卧推日'],
  ['en', 'Squat Day', 'Squat & Bench Day', 'Bench Day'],
])(
  'new day in %s suggests a live name without overwriting user input',
  async (locale, squat, both, bench) => {
    setLocaleOverride(locale);
    await store.choose('self');
    await mount();
    await press('new-day');
    const title = () => tree.root.findByProps({ testID: 'picker-title' }).props;
    await press('exercise-demo-0');
    expect(title()).toMatchObject({ value: '', placeholder: squat });
    await act(async () => title().onChangeText('   '));
    await press('exercise-demo-1');
    expect(title()).toMatchObject({ value: '', placeholder: both });
    await act(async () => title().onChangeText('A'));
    await press('exercise-demo-0');
    expect(title().value).toBe('A');
    await act(async () => title().onChangeText(''));
    expect(title()).toMatchObject({ value: '', placeholder: bench });
    await press('picker-confirm');
    expect(store.snapshot().days.at(-1)?.name).toBe(bench);
  },
);

test('training keeps the count right and distinguishes prefilled and committed numbers', async () => {
  store.stop();
  store = new SelfStore('training-layout', undefined, undefined, demoState('regular'));
  await store.ready;
  await mount();
  await press('play-demo21');
  const weight = () => tree.root.findByProps({ testID: 'weight_kg-0' }).findAllByType(Text)[0];
  expect(StyleSheet.flatten(weight().props.style)).toMatchObject({
    color: colors.pickerMuted,
    fontFamily: font.mono(18).fontFamily,
  });
  expect(StyleSheet.flatten(screenText('0/7').props.style)).toMatchObject({ textAlign: 'right' });
  await press('check-0');
  expect(StyleSheet.flatten(weight().props.style)).toMatchObject({
    color: colors.textPrimary,
    fontFamily: font.mono(18, 'bold').fontFamily,
  });
});

test('keyboard switches from optional exercise context to a gold RPE hint and set number', async () => {
  await store.choose('self');
  await mount();
  await press('play-day0');
  await press('reps-0');
  const context = () =>
    tree.root
      .findByType(NumberPad)
      .findAllByType(Text)
      .map((node) => [node.props.children].flat().join(''));
  expect(context()).toEqual(expect.arrayContaining(['RPE', '选填', '竞技深蹲 · 第 1 组', '改成热身组']));
  for (const direction of ['向上', '向下']) {
    const key = tree.root.findByProps({ accessibilityLabel: '一键改' + direction });
    expect(key.findAllByType(Text).map((n) => n.props.children)).toEqual(['一键改', direction]);
  }
  await press('effort-preset-8');
  expect(context()).toContain('第 1 组');
  expect(context()).not.toContain('选填');
  expect(context().join('')).not.toContain('竞技深蹲');
  expect(StyleSheet.flatten(screenText(t('student.setEntryRpe.copy007')).props.style)).toMatchObject({
    fontFamily: font.body(13, 'bold').fontFamily,
    color: colors.goldText,
  });
  const chip = tree.root
    .findByProps({ testID: 'weight_kg-0' })
    .findAllByType(View)
    .find((n) => n.findAllByType(Text).length === 1 && n.findByType(Text).props.children === 'RPE 8')!;
  expect(StyleSheet.flatten(chip.props.style).backgroundColor).toBe(colors.gold500);
  expect(StyleSheet.flatten(screenText('RPE 8').props.style).color).toBe(colors.inkOnCTAFill);
  await press('effort-preset-8');
  expect(context()).toContain('竞技深蹲 · 第 1 组');
});

test('PR and e1RM curve keeps a year label at the left edge clear of the next month', async () => {
  const series = [
    { date: '2026-01-01', value: 150 },
    { date: '2026-06-27', value: 160 },
  ];
  await act(async () => {
    tree = create(
      <ThemeProvider>
        <Curve series={series} today="2026-06-27" />
      </ThemeProvider>,
    );
  });
  const ticks = () =>
    tree.root
      .findAllByType(SvgText)
      .map((node) => node.props)
      .sort((a, b) => a.x - b.x);
  expect(ticks()[0]).toMatchObject({ children: '2026年', x: 18, textAnchor: 'start' });
  expect(ticks()[1].x - ticks()[0].x).toBeGreaterThanOrEqual(60);
  await act(async () =>
    tree.root.findByProps({ testID: 'trend-chart' }).props.onLayout({
      nativeEvent: { layout: { width: 250 } },
    }),
  );
  expect(ticks().length).toBeGreaterThanOrEqual(2);
  for (const [i, tick] of ticks().entries()) {
    if (i) expect(tick.x - ticks()[i - 1].x).toBeGreaterThanOrEqual(44);
  }
});

test('P31 yesterday alone still shows the single-record hint with a valid estimate today',async()=>{
  await store.choose('self');
  await store.replace(start('only',['demo-0'],Date.now(),[],null,'2026-12-26'));
  await store.act({type:'set',i:0,j:0,values:{reps:1,weight_kg:100,rpe:10}});
  await store.complete();
  await mount();
  await press('home-total');
  await press('trend-squat');
  expect(texts()).toContain(t('self.trend.e1rmOne'));
  expect(texts()).toContain('100.0');
});
test('P32 active move survives collapse, return and a self-root remount',async()=>{
  await store.choose('self');
  await store.replace(start('move',['demo-0','demo-1'],Date.now(),[]));
  await mount();
  await press('return');
  await act(async()=>tree.root.findAllByType(Swipe).filter(n=>n.props.move)[1].props.toggle());
  await press('collapse');
  expect(tree.root.findByProps({testID:'return'}).findAllByType(Text).flatMap(n=>n.props.children)).toContain('竞技卧推');
  await act(async()=>tree.unmount());
  await mount();
  await press('return');
  expect(tree.root.findByProps({testID:'check-1'})).toBeTruthy();
});
test('checking an empty set focuses reps even when the weight is empty',async()=>{
  await store.choose('self');
  await mount();
  await press('play-day0');
  await press('check-0');
  expect(tree.root.findByType(NumberPad).props.field).toBe('reps');
});

test.each([
  [393, 852, 1], [360, 640, 1], [393, 852, 2], [360, 640, 2],
])('walkthrough pad %i×%i at fontScale %i reserves the key grid before the workout list', async (width, height, fontScale) => {
  const dimensions = jest.spyOn(Dimensions, 'get').mockReturnValue({ width, height, fontScale, scale: 3 });
  try {
    await regularHome();
    await press('play-demo21');
    await press('weight_kg-5');
    const [list, pad] = tree.root.findAllByType(ScrollView);
    // RN's vertical ScrollView defaults to grow AND shrink, with content-sized basis.
    // A long list must never take space from the pad.
    expect(StyleSheet.flatten(pad.props.style)).toMatchObject({ flexGrow: 0, flexShrink: 0 });
    expect(StyleSheet.flatten(list.props.style)).toMatchObject({ flexBasis: 0, flexGrow: 1 });
    expect(pad.props.scrollEnabled).not.toBe(false);
    expect(pad.props.keyboardShouldPersistTaps).toBe('handled');
    const body = height - 80 - 64 * fontScale;
    const limit = parseFloat(StyleSheet.flatten(pad.props.style).maxHeight) * body / 100;
    expect(body - limit).toBeGreaterThanOrEqual(56 * fontScale);
    // Four 52dp rows and their 8dp gaps fit together even when the header has to scroll.
    expect(limit).toBeGreaterThanOrEqual(4 * 52 + 3 * 8 + 22);
    if (height === 852 && fontScale === 1) expect(limit).toBeGreaterThanOrEqual(414);
    for (const accessibilityLabel of [
      ...'0123456789', t('designSystem.numberPad.decimalPoint'), t('designSystem.numberPad.backspace'),
      t('training.pad.addSet'), t('training.pad.fillUp'), t('training.pad.fillDown'), t('training.pad.hide'),
      ...[6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10].map(n => 'RPE ' + n), t('self.workout.complete'),
    ]) {
      const key = pad.findByProps({ accessibilityLabel });
      expect(key.props.disabled).not.toBe(true);
      expect(key.props.onPress).toEqual(expect.any(Function));
      if (fontScale === 2) {
        for (const label of key.findAllByType(Text)) {
          expect(label.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
        }
      }
    }
    expect(pad.findByProps({ testID: 'help-rpe' }).props.onPress).toEqual(expect.any(Function));
    await press('self-pad-toggle');
    expect(store.snapshot().active!.exercises[0].sets[5].is_warmup).toBe(true);
    await press('self-pad-toggle');
    await press('pad-done');
    expect(store.snapshot().active!.exercises[0].sets[5].completed_at).toBeTruthy();
    expect(tree.root.findAllByType(NumberPad)).toHaveLength(0);
  } finally {
    dimensions.mockRestore();
  }
});

test('walkthrough pad follows measured rows on resize and when switching sets without a resize', async () => {
  const scroll = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
  try {
    await regularHome();
    await press('play-demo21');
    await press('weight_kg-5');
    const list = tree.root.findAllByType(ScrollView)[0];
    const rows = tree.root.findAllByType(View).filter(n => n.props.testID?.startsWith('self-row-'));
    expect(rows).toHaveLength(6);
    for (const [index, row] of rows.entries()) {
      row.instance.measureLayout = jest.fn((...args: unknown[]) =>
        (args[1] as (x: number, y: number, width: number, height: number) => void)(0, 240 + index * 116, 296, 112),
      );
    }
    // Supply the native content host omitted by Jest's ScrollView mock.
    list.props.innerViewRef.current = rows[0].instance;
    const visible = (top: number, height: number) => {
      const offset = (scroll.mock.calls.at(-1)?.[0] as { y: number }).y;
      expect(offset).toBeLessThanOrEqual(top);
      expect(offset + height).toBeGreaterThanOrEqual(top + 112);
    };
    await act(async () => list.props.onLayout({ nativeEvent: { layout: { height: 138 } } }));
    visible(820, 138);
    await press('reps-2');
    visible(472, 138);
  } finally {
    scroll.mockRestore();
  }
});

test('walkthrough hides a covered self root and removes home targets during training', async () => {
  await store.choose('self');
  const screen = (focused: boolean) => (
    <ThemeProvider><SelfContext.Provider value={store}><SelfRoot focused={focused} /></SelfContext.Provider></ThemeProvider>
  );
  await act(async () => { tree = create(screen(true)); });
  await act(async () => tree.update(screen(false)));
  const surface = () => tree.root.findByProps({ testID: 'self-surface' }).props;
  expect(surface()).toMatchObject({ importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true });
  await act(async () => tree.update(screen(true)));
  expect(surface().importantForAccessibility).toBe('auto');
  await press('play-day0');
  expect(tree.root.findAllByProps({ testID: 'tab-home' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'play-day0' })).toHaveLength(0);
  expect(tree.root.findByProps({ testID: 'self-tabs' }).props.importantForAccessibility).toBe('no-hide-descendants');
  await press('collapse');
  expect(tree.root.findByProps({ testID: 'self-tabs' }).props.importantForAccessibility).toBe('auto');
  expect(tree.root.findByProps({ testID: 'tab-home' })).toBeDefined();
});

async function regularHome() {
  store.stop();
  store = new SelfStore('walkthrough', undefined, undefined, demoState('regular'));
  await store.ready;
  await mount();
}

test('walkthrough shows the training day top set on one line', async () => {
  await regularHome();
  expect(screenText('140 kg × 5')?.props.numberOfLines).toBe(1);
});

test('walkthrough English week labels keep the first word and truncate only at the edge', async () => {
  setLocaleOverride('en');
  await regularHome();
  for (const word of ['Squat', 'Bench', 'Deadlift']) {
    expect(screenText(word)?.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: false });
  }
});

test('walkthrough centers all wrapped lines of each e1RM breakdown row', async () => {
  await regularHome();
  await press('home-total');
  const rows = tree.root.findAll(n => !!n.props.onPress && StyleSheet.flatten(n.props.style)?.minHeight === 58);
  expect(rows).toHaveLength(3);
  for (const row of rows) {
    expect(StyleSheet.flatten(row.props.style)).toMatchObject({ alignItems: 'center', alignContent: 'center' });
  }
});

test('walkthrough day subtitle separates the Chinese date and weekday', async () => {
  await regularHome();
  await press('day-row-demo23');
  expect(screenText('12月23日 周三')).toBeDefined();
});

test('walkthrough B15 keeps a wide glow and puts undo directly below Done in the reward scroll', async () => {
  await regularHome();
  await press('play-demo21');
  await press('finish');
  await press('complete-all');
  const reward = tree.root.findByType(ScrollView);
  expect(reward.findAllByProps({ testID: 'undo' }).length).toBeGreaterThan(0);
  const medal = reward.findByProps({ testID: 'self-medal' });
  expect(StyleSheet.flatten(medal.props.style).height).toBe(132);
  expect(medal.findByProps({ testID: 'self-medal-glow' }).props.width).toBeGreaterThanOrEqual(320);
});

test('walkthrough leaves an extra ring diameter after Add Exercise only for a live workout', async () => {
  await regularHome();
  await press('play-demo21');
  const padding = () => StyleSheet.flatten(tree.root.findByType(ScrollView).props.contentContainerStyle).paddingBottom;
  const ring = tree.root.findByProps({ testID: 'rest-ring-anchor' });
  expect(padding()).toBe(104 + StyleSheet.flatten(ring.props.style).height);
  await press('collapse');
  await act(async () => {
    await store.discard();
    await store.replace(start('past', ['demo-0'], Date.now(), [], null, '2026-12-19'));
  });
  await press('return');
  expect(padding()).toBe(104);
});

test('walkthrough complete all still offers undo when only a warmup has reps', async () => {
  await store.choose('self');
  await store.replace(start('warm-only', ['demo-0', 'demo-1'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { is_warmup: true, reps: 8 } });
  await mount();
  await press('return');
  await press('finish');
  await press('complete-all');
  expect(store.snapshot().workouts['warm-only'].exercises).toHaveLength(1);
  expect(texts()).not.toContain(t('self.workout.filled', [1]));
  await press('undo');
  expect(store.snapshot().active!.exercises[0].sets[0].completed_at).toBeNull();
});

test.each(['report', 'detail'])('P33 losing the last checked row closes %s and stays closed', async page => {
  store.stop();
  const state = { ...demoState('new'), choice: false, mode: 'self' as const };
  const workouts = jest.fn<typeof selfApi.workouts>();
  store = new SelfStore('report', { read: async () => state, write }, {
    ...selfApi, workouts, put: async (id, body) => ({ ...body, id, sync_seq: 1 }),
  });
  await store.ready;
  await store.replace(start('one', ['demo-0'], Date.now(), []));
  await store.act({ type: 'set', i: 0, j: 0, values: { reps: 5 } });
  await mount();
  await press('return');
  await press('finish');
  await press('complete-all');
  await act(async () => { await store.flush(); });
  await press('report');
  if (page === 'detail') {
    await press('home');
    await press('tab-history');
    await press('day-' + workoutDate());
  }
  const label = page === 'report' ? '训练反思' : '接着练';
  expect(texts()).toContain(label);
  const wire = { ...toWire(store.snapshot().workouts.one), id: 'one', revision: 20, sync_seq: 5 };
  workouts.mockResolvedValueOnce({ workouts: [{ ...wire, exercises: [], finished_at: null }], next: 5, has_more: false });
  await act(async () => { await store.pull(); });
  expect(tree.root.findAllByProps({ testID: 'page-back' })).toHaveLength(0);
  workouts.mockResolvedValueOnce({ workouts: [{ ...wire, revision: 21 }], next: 6, has_more: false });
  await act(async () => { await store.pull(); });
  expect(texts()).not.toContain(label);
});

test('queued PR steps use the latest saved weight even before rerender', async () => {
  await store.choose('self');
  await mount();
  await press('tab-profile');
  await press('profile-bench');
  const plus = tree.root.findByProps({ testID: 'plus-bench' }).props.onPress;
  await act(async () => { await Promise.all([plus(), plus(), plus()]); });
  expect(store.snapshot().entries.map(p => p.weight_kg)).toEqual([25]);
});

test.each(['undo', 'start'])('queued training day %s uses the latest template inside the write', async action => {
  await store.choose('self');
  await mount();
  const updated = { ...store.snapshot().days[0], name: 'latest', exercise_ids: ['demo-2'] };
  const remove = tree.root.findByProps({ testID: 'day-row-day0' }).props.onAccessibilityAction;
  const play = tree.root.findByProps({ testID: 'play-day0' }).props.onPress;
  await act(async () => {
    void store.setDay('day0', updated);
    if (action === 'undo') await remove({ nativeEvent: { actionName: 'delete' } });
    else await play();
  });
  if (action === 'undo') {
    await press('undo');
    expect(store.snapshot().days[0]).toEqual(updated);
  } else {
    expect(store.snapshot().active?.name).toBe('latest');
    expect(store.snapshot().active?.exercises.map(e => e.exercise_id)).toEqual(['demo-2']);
  }
});

test('queued pause then return resumes the same workout before showing it', async () => {
  await store.choose('self');
  await store.replace(start('one', ['demo-0'], Date.now(), []));
  await mount();
  await act(async () => {
    void tree.root.findByProps({ testID: 'center' }).props.onPress();
    await tree.root.findByProps({ testID: 'return' }).props.onPress();
    await store.settled();
  });
  expect(store.snapshot().active?.pausedAt).toBeNull();
});

test('failed removal undo keeps the action available until the write succeeds', async () => {
  await store.choose('self');
  await store.replace(start('one', ['demo-0'], Date.now(), []));
  await mount();
  await press('return');
  await act(async () => {
    await tree.root.findAllByType(Swipe).find(node => node.props.move)!.props.remove();
    await store.settled();
  });
  write.mockRejectedValueOnce(Error('full'));
  await press('undo');
  expect(tree.root.findAllByProps({ testID: 'undo' }).length).toBeGreaterThan(0);
  await press('undo');
  expect(store.snapshot().active?.exercises).toHaveLength(1);
});
