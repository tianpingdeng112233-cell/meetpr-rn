/** Keep the direct env access for Expo's build-time substitution; callable for Jest toggling. */
export function isDemoMode(): boolean {
  return process.env.EXPO_PUBLIC_DEMO_MODE === '1' || selfDemo() !== null;
}

export function isFailureRepsDemo(): boolean {
  return process.env.EXPO_PUBLIC_DEMO_MODE === '1' && process.env.EXPO_PUBLIC_DEMO_FAILURE_REPS === '1';
}

export function isDaySkipDemo(): boolean {
  return process.env.EXPO_PUBLIC_DEMO_MODE === '1' && process.env.EXPO_PUBLIC_DEMO_DAY_SKIP === '1';
}

export function isUpdateNotesDemo(): boolean {
  return process.env.EXPO_PUBLIC_DEMO_MODE === '1' && process.env.EXPO_PUBLIC_DEMO_UPDATE_NOTES === '1';
}

export function selfDemo() {
  // A persona alone is a development shortcut. Release demos must opt in.
  if (process.env.EXPO_PUBLIC_DEMO_MODE !== '1' && (!__DEV__ || process.env.EXPO_PUBLIC_DEMO_MODE != null)) {
    return null;
  }
  const value = process.env.EXPO_PUBLIC_DEMO_SELF_TRAIN;
  return value === 'new' || value === 'regular' || value === 'coached' ? value : null;
}

export function isPhoneBindDemo(): boolean {
  return process.env.EXPO_PUBLIC_DEMO_MODE === '1' && process.env.EXPO_PUBLIC_DEMO_PHONE_BIND === '1';
}
