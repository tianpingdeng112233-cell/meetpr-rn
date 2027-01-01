import { afterEach, beforeEach, jest, expect, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { plansRepository } from '@/api/domains/plans';
import { UpdateCheck } from '../receipts';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const launch = (owner = 'one', history = async () => true) => new UpdateCheck(owner, () => true, history);
beforeEach(() => {
  jest.spyOn(plansRepository, 'seenIntros').mockResolvedValue({ seen: [] });
  jest.spyOn(plansRepository, 'acknowledgeUpdate').mockResolvedValue(undefined);
});
afterEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
});

test.each([400, 503])('only completion saves locally, retries %i once next launch and isolates accounts', async (status) => {
  expect(await launch().prepare()).toBe(0);
  const next = launch();
  expect(await next.prepare()).toBe(0);
  expect(plansRepository.acknowledgeUpdate).not.toHaveBeenCalled();
  jest.mocked(plansRepository.acknowledgeUpdate).mockRejectedValueOnce({ status });
  await next.finish(3);
  expect(plansRepository.acknowledgeUpdate).toHaveBeenCalledWith(3);
  expect(await launch('two').prepare()).toBe(0);
  const restart = launch();
  expect(await restart.prepare()).toBeUndefined();
  await restart.prepare();
  expect(plansRepository.acknowledgeUpdate).toHaveBeenCalledTimes(2);
});

test.each(['broken', '-1', '1.5', 'Infinity', '9007199254740992', '0x10'])(
  'invalid local receipt %s is unread and never sent',
  async (stored) => {
    await AsyncStorage.setItem('training.update-notes.v1.one', stored);
    expect(await launch().prepare()).toBe(0);
    expect(plansRepository.acknowledgeUpdate).not.toHaveBeenCalled();
  },
);

test('a first day account skips this release even after training and restarting', async () => {
  expect(await launch('new', async () => false).prepare()).toBeUndefined();
  expect(plansRepository.acknowledgeUpdate).toHaveBeenCalledWith(3);
  expect(await launch('new').prepare()).toBeUndefined();
});
test('history or receipt failure stays quiet across remounts, without recording progress', async () => {
  jest.mocked(plansRepository.seenIntros).mockRejectedValueOnce(Error('offline'));
  const first = launch();
  await Promise.all([first.prepare(), first.prepare()]);
  expect(await first.prepare()).toBeUndefined();
  expect(plansRepository.seenIntros).toHaveBeenCalledTimes(1);
  expect(
    await launch('one', async () => {
      throw Error('offline');
    }).prepare(),
  ).toBeUndefined();
  expect(plansRepository.acknowledgeUpdate).not.toHaveBeenCalled();
});
test('server progress on a second device skips history and is mirrored locally', async () => {
  jest.mocked(plansRepository.seenIntros).mockResolvedValueOnce({ seen: ['student_update_3'] });
  const history = jest.fn(async () => true);
  expect(await launch('other', history).prepare()).toBeUndefined();
  expect(history).not.toHaveBeenCalled();
  expect(await launch('other').prepare()).toBeUndefined();
});

test('a login change during a history read cannot acknowledge for the new account', async () => {
  let active = true;
  const check = new UpdateCheck(
    'previous',
    () => active,
    async () => {
      active = false;
      return false;
    },
  );
  expect(await check.prepare()).toBeUndefined();
  expect(plansRepository.acknowledgeUpdate).not.toHaveBeenCalled();
  expect(await launch('previous').prepare()).toBe(0);
});
