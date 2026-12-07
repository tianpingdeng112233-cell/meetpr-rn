import { afterEach, expect, jest, test } from '@jest/globals';
import { redirectSystemPath } from '@/app/+native-intent';
import { debugStatus, debugTierFault, installUploadDebug, uploadNow } from '../debug';

const send = (query: string, initial = false) =>
  redirectSystemPath({ path: 'meetpr://dev-122?' + query, initial });

afterEach(() => {
  jest.restoreAllMocks();
});

test('cold and foreground upload commands run without navigating the current page', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  expect(send('cmd=fault&stage=part&status=503&part=2&times=1', true)).toBe('/');
  expect(send('cmd=fault&stage=abort&status=429')).toBeNull();
  const wake = jest.fn(),
    weak = jest.fn(),
    legacy = jest.fn(async () => {});
  const reminder = jest.fn(async () => 'scheduled');
  const uninstall = installUploadDebug(wake, legacy, weak, () => ({ videos: [] }), reminder);
  try {
    expect(debugStatus('abort')).toBe(429);
    expect(debugStatus('part', 1)).toBeUndefined();
    expect(debugStatus('part', 2)).toBe(503);
    expect(debugStatus('part', 2)).toBeUndefined();
    expect(send('cmd=fault&stage=complete&status=400')).toBeNull();
    expect(debugStatus('complete')).toBe(400);
    expect(debugStatus('complete')).toBe(400);
    send('cmd=clear&stage=complete');
    expect(debugStatus('complete')).toBeUndefined();
    const before = uploadNow();
    send('cmd=advance&minutes=35');
    expect(uploadNow() - before).toBeGreaterThanOrEqual(2_100_000);
    send('cmd=tier&value=unavailable');
    expect(debugTierFault()).toBe('unavailable');
    send('cmd=tier&value=failed');
    expect(debugTierFault()).toBe('failed');
    send('cmd=tier');
    expect(debugTierFault()).toBeUndefined();
    send('cmd=wake');
    expect(wake.mock.calls).toEqual([[false], [true]]);
    send('cmd=weak');
    expect(weak).toHaveBeenCalledTimes(1);
    send('cmd=legacy&networkSet=a%3Ab&failedSet=c');
    expect(legacy).toHaveBeenCalledWith('a:b', 'c');
    send('cmd=reminder');
    expect(reminder).toHaveBeenCalledTimes(1);
    send('cmd=state');
    expect(log).toHaveBeenCalledWith('[122] state', '{"videos":[]}');
    send('cmd=clear');
    expect(uploadNow() - Date.now()).toBe(0);
    expect(log.mock.calls.filter(([label]) => label === '[122] cmd')).toHaveLength(14);
    expect(redirectSystemPath({ path: 'meetpr://training', initial: false })).toBe(
      'meetpr://training',
    );
  } finally {
    uninstall?.();
  }
});
