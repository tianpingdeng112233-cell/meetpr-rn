import { expect, jest, test } from '@jest/globals';
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import * as buildTrack from '@/config/build-track';
import { listenForNetwork } from '../network';

jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(() => () => {}) }));

test.each(['china', 'global'] as const)('%s network events preserve real outages and only CN ignores initial UNKNOWN', track => {
  const original = jest.replaceProperty(buildTrack, 'BUILD_TRACK', track);
  const visible: boolean[] = [];
  const unsubscribe = listenForNetwork(state => visible.push(state.isConnected !== false));
  try {
    const emit = jest.mocked(NetInfo.addEventListener).mock.calls.at(-1)![0];
    const send = (type: string, connected: boolean) =>
      emit({ type, isConnected: connected, isInternetReachable: connected } as NetInfoState);
    send('unknown', false);
    send('unknown', false);
    send('wifi', true);
    expect(visible).toEqual(track === 'china' ? [true] : [false, false, true]);
    send('none', false);
    send('cellular', true);
    expect(visible.slice(-2)).toEqual([false, true]);
  } finally { unsubscribe(); original.restore(); }
});
