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
