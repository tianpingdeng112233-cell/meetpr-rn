import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { useSessionStore } from '@/api/session';
import { updateLaunch } from '../launch';
import type * as Hooks from '../use-update-notes';

jest.mock('expo-secure-store');
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
jest.mock('@/features/self-train/context', () => ({
  ...jest.requireActual<object>('@/features/self-train/context'), useSelfRoute: () => 'coached',
}));
jest.mock('../receipts', () => ({
  UpdateCheck: class { prepare = async () => 0; finish = async () => {}; },
}));
jest.mock('../history', () => ({ hasPriorTraining: async () => true }));
jest.mock('@/features/auth/PhoneConfig', () => ({ usePhoneConfig: () => ({ enabled: true, settled: true, offline: false }) }));

// Jest does not run React Compiler but the shipped bundle does, and only there were these reads cached.
function compiled(): typeof Hooks {
  const { transformSync } = jest.requireActual<typeof import('@babel/core')>('@babel/core');
  const { readFileSync } = jest.requireActual<typeof import('fs')>('fs');
  const filename = require.resolve('../use-update-notes');
  const result = transformSync(readFileSync(filename, 'utf8'), {
    filename, babelrc: false, configFile: false, presets: ['babel-preset-expo'],
    caller: { name: 'metro', platform: 'android', supportsReactCompiler: true } as never,
  });
  expect(result?.code).toContain('compiler-runtime');
  const output = { exports: {} };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const load = (id: string) => require(id.startsWith('./') ? `../${id.slice(2)}` : id);
  new Function('require', 'module', 'exports', result!.code!)(load, output, output.exports);
  return output.exports as typeof Hooks;
}

const student = { id: 'student', role: 'coached_student' } as never;
let tree: ReactTestRenderer;
beforeEach(() => {
  Object.assign(updateLaunch, { used: false, suppressPlan: false, restIntroShown: false, deferredPhone: new WeakSet() });
  useSessionStore.setState({ user: student, account: { id: 'student', phone: null } as never, justRegistered: false });
});
afterEach(async () => { await act(async () => tree.unmount()); });

it('keeps the phone prompt closed once dismissed', async () => {
  const { useTrainingPhonePrompt } = compiled();
  let phone: ReturnType<typeof useTrainingPhonePrompt>;
  function Probe() { phone = useTrainingPhonePrompt(true); return null; }
  await act(async () => { tree = create(<Probe />); });
  expect(phone).toBeDefined();
  await act(async () => phone!.close());
  expect(phone).toBeUndefined();
});

it('keeps the update notes closed once finished, and leaves the phone prompt for the next launch', async () => {
  const { useUpdateNotes } = compiled();
  let notes!: ReturnType<typeof useUpdateNotes>;
  function Probe() {
    notes = useUpdateNotes({ idle: true, emptyIdle: false, bound: true, deferred: false, planVisible: false });
    return null;
  }
  const client = new QueryClient();
  await act(async () => { tree = create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>); });
  expect(notes.updates?.pages.length).toBeGreaterThan(0);
  await act(async () => notes.updates!.finish());
  expect(notes.updates).toBeUndefined();
  expect(notes.phone).toBeUndefined();
});
