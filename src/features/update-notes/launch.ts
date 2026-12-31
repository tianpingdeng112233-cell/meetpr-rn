import { AppState } from 'react-native';

// Only presentation state lives here. Read receipts remain per account.
const freshLaunch = () => ({
  used: false,
  suppressPlan: false,
  restIntroShown: false,
  deferredPhone: new WeakSet<object>(),
});

export const updateLaunch = freshLaunch();

export function resetLaunchForLogin() {
  Object.assign(updateLaunch, freshLaunch());
}

// Rendering must read these through this hook: React Compiler caches a direct read of module state,
// so a dismissed prompt would still see `used: false` and open again.
export function useLaunchFlags(login: object | null = null) {
  'use no memo';
  const { used, suppressPlan, restIntroShown, deferredPhone } = updateLaunch;
  return {
    used, suppressPlan, restIntroShown,
    phoneDeferred: !!login && deferredPhone.has(login), background: AppState.currentState === 'background',
  };
}
