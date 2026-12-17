import type { NetInfoChangeHandler } from '@react-native-community/netinfo';
import { BUILD_TRACK } from '@/config/build-track';

// Importing NetInfo instantiates its native module. Only subscribe inside an active session.
export function listenForNetwork(listener: NetInfoChangeHandler) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const netInfoModule = require('@react-native-community/netinfo') as typeof import('@react-native-community/netinfo');
  const NetInfo = netInfoModule.default ?? netInfoModule;
  if (BUILD_TRACK !== 'china') return NetInfo.addEventListener(listener);
  // The CN patch tears down the singleton's native subscription when the last listener leaves.
  const subscribe: (handler: NetInfoChangeHandler, releaseWhenIdle?: boolean) => () => void = NetInfo.addEventListener;
  // Android initially reports UNKNOWN with false booleans before its first callback.
  // Keep the current UI and upload state until there is an actual network verdict.
  let initialized = false;
  return subscribe(state => {
    if (!initialized && state.type === 'unknown') return;
    initialized = true;
    listener(state);
  }, true);
}
