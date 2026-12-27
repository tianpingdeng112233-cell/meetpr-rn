import { test, expect, jest, afterEach, beforeEach } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { setLocaleOverride } from '@/i18n';
import { SelfStore } from '../store';
import { demoState } from '../demo';
import { SelfContext } from '../context';
import { SelfRoot } from '../views/SelfRoot';
import { start } from '../engine';
import { ThemeProvider } from '@/design';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
let store: SelfStore, tree: ReactTestRenderer;
beforeEach(async () => {
  setLocaleOverride('zh');
  await AsyncStorage.clear();
  store = new SelfStore('demo', AsyncStorage, undefined, demoState('new'));
  await store.ready;
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  store.stop();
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
  await act(async () => {
    tree.root.findByProps({ accessibilityLabel: '5' }).props.onPress();
  });
  await press('pad-done');
  expect(store.snapshot().active?.exercises[0].sets[0].reps).toBe(5);
  if (!store.snapshot().active?.exercises[0].sets[0].completed_at) await press('check-0');
  await press('finish');
  await press('complete-all');
  expect(texts()).toContain('今日训练完成');
  await press('report');
  expect(texts()).toContain('训练反思');
  await press('home');
  await press('tab-history');
  expect(texts()).toContain('接着练');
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
  store = new SelfStore('regular', AsyncStorage, undefined, demoState('regular'));
  await store.ready;
  await mount();
  await press('tab-history');
  await press('repeat-demo18');
  const sets = () => store.snapshot().active!.exercises[0].sets;
  expect(sets().map((r) => r.weight_kg)).toEqual([100, 165, 165, 165]);
  expect(sets().every((r) => !r.completed_at && r.rpe === null)).toBe(true);
  await press('collapse');
  await press('tab-history');
  await press('repeat-demo11');
  expect(sets()[0].is_warmup).toBe(true);
  expect(sets()[1].weight_kg).toBe(160);
});

test('two finished workouts on one day stay distinct and continue reopens only the latest', async () => {
  await store.choose('self');
  const now = Date.parse('2026-12-26T12:00:00');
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
  expect(tree.root.findAllByProps({ testID: 'repeat-first' })).toHaveLength(0);
  expect(tree.root.findAllByProps({ testID: 'repeat-second' }).length).toBeGreaterThan(0);
  expect(await store.continue('second', now + 86400000)).toBe(false);
  await act(async () => {
    await store.continue('second', now + 120000);
  });
  expect(store.snapshot().active?.paused_seconds).toBe(50);
  expect(Object.keys(store.snapshot().workouts)).toEqual(['first']);
});
