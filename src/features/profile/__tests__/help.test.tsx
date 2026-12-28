import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import HelpPage from '@/app/profile/help';
import { SelfContext } from '@/features/self-train/context';
import type { SelfStore } from '@/features/self-train/store';
import { initial } from '@/features/self-train/sync';
import { t } from '@/i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
let tree: ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });

test.each<['self' | 'coached' | null, boolean]>([['self', false], ['coached', true], [null, true]])('help offers coach binding and uploads in %s mode: %s', (mode, shown) => {
  const state = { ...initial(), ready: true, choice: false, mode: mode ?? 'coached' };
  const store = mode === null ? null : { subscribe: () => () => {}, snapshot: () => state } as unknown as SelfStore;
  act(() => { tree = create(<SelfContext.Provider value={store}><HelpPage /></SelfContext.Provider>); });
  const texts = tree.root.findAllByType(Text).map(node => String(node.props.children));
  expect(texts.includes(t('compliance.bind.q'))).toBe(shown);
  expect(texts.includes(t('compliance.video.q'))).toBe(shown);
  expect(texts).toContain(t('compliance.data.q'));
  if (!shown) expect(texts.filter(text => /教练|coach/i.test(text))).toEqual([]);
});
