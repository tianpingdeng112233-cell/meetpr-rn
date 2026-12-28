import { afterEach, expect, jest, test } from '@jest/globals';
import { AccessibilityInfo, Animated, Modal, ScrollView } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { ColorSchemeProvider } from '@/design/theme';
import { setLocaleOverride, type Locale } from '@/i18n';
import { updateNotes } from '../catalog';
import { UpdateNotesDialog } from '../UpdateNotesDialog';

jest.mock(
  'react-native-safe-area-context',
  () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: unknown }).default,
);
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@expo/vector-icons/Feather', () => 'Icon');

let tree: ReactTestRenderer;
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
  setLocaleOverride(null);
});
const finish = jest.fn();
const button = (label: string) => tree.root.findAll((n) => n.props.accessibilityLabel === label && n.props.onPress)[0];
const back = () =>
  act(() => {
    tree.root.findByType(Modal).props.onRequestClose();
  });
const press = (label: string) =>
  act(() => {
    button(label).props.onPress();
  });
async function mount(locale: Locale = 'en', count = 3, reduced = true) {
  finish.mockClear();
  setLocaleOverride(locale);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
  await act(async () => {
    tree = create(
      <ColorSchemeProvider scheme={locale === 'en' ? 'light' : 'dark'}>
        <UpdateNotesDialog pages={updateNotes.slice(0, count)} finish={finish} />
      </ColorSchemeProvider>,
    );
  });
}
test('one page has no dots, ignores Android back and keeps the action outside scrolling content', async () => {
  await mount('zh', 1);
  back();
  expect(finish).not.toHaveBeenCalled();
  expect(tree.root.findAllByProps({ accessibilityLabel: '第 1 页，共 1 页' })).toHaveLength(0);
  expect(tree.root.findByType(ScrollView).findAllByProps({ accessibilityRole: 'button' })).toHaveLength(0);
  press('知道了');
  expect(finish).toHaveBeenCalledTimes(1);
});
test('swipes and Android back page without acknowledgement, only the current page is accessible', async () => {
  await mount();
  const current = () => tree.root.findAll((n) => n.props.importantForAccessibility === 'yes' && n.props.accessible)[0].props.accessibilityLabel;
  // Gesture Handler registers the latest page callbacks on setImmediate.
  const drag = async (x: number) =>
    act(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      fireGestureHandler(getByGestureTestId('updates-swipe'), [{ translationX: 0 }, { translationX: x }]);
    });
  await drag(90);
  expect(current()).toMatch(/^Changing dates/);
  await drag(-90);
  expect(current()).toMatch(/^History is now/);
  press('Next');
  await drag(-90);
  expect(current()).toMatch(/^Add several/);
  back();
  expect(current()).toMatch(/^History is now/);
  await drag(90);
  expect(current()).toMatch(/^Changing dates/);
  expect(finish).not.toHaveBeenCalled();
});
test('reduced motion needs no animation loop and preserves the approved Traditional Chinese copy', async () => {
  const loops = jest.spyOn(Animated, 'loop');
  await mount('zh-Hant');
  press('下一頁');
  expect(tree.root.findAllByProps({ accessibilityLabel: '第 2 頁，共 3 頁' }).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({ accessibilityLabel: '歷史換成月曆了\n成長 → 歷史記錄\n雙指放大，看到動作和重量' }).length).toBeGreaterThan(
    0,
  );
  press('下一頁');
  press('知道了');
  expect(loops).not.toHaveBeenCalled();
});
test('each page stops its native loop on leaving, including unmount', async () => {
  const stop = jest.fn();
  const timing = jest.spyOn(Animated, 'timing');
  const loops = jest.spyOn(Animated, 'loop').mockImplementation(() => ({ start: jest.fn(), stop, reset: jest.fn() }));
  await mount('en', 3, false);
  expect(loops).toHaveBeenCalledTimes(1);
  const first = timing.mock.calls[0][0] as Animated.Value;
  first.setValue(0.42);
  press('Next');
  expect(stop).toHaveBeenCalledTimes(1);
  const frame = jest.fn();
  first.stopAnimation(frame);
  expect(frame).toHaveBeenCalledWith(0.42);
  press('Next');
  expect(stop).toHaveBeenCalledTimes(2);
  act(() => tree.unmount());
  expect(stop).toHaveBeenCalledTimes(3);
});
