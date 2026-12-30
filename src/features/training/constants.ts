// Spec 107 round 4: keep history suggestions available for a later opt-in.
export const HISTORY_WEIGHT_PREFILL_ENABLED: boolean = false;

// Spec 145 stays opt-in until device measurements have been verified.
export const VBT_ENABLED = process.env.EXPO_PUBLIC_VBT === '1';

export const TRAINING_LIMITS = Object.freeze({
  gymDayCutoffHour: 4,
  historyWindowDays: 84,
  restMaximumSeconds: 900,
  restStepSeconds: 15,
  prReplayDelayMs: 1_500,
  transientBannerMs: 3_000,
  barWeightKg: 20,
  collarWeightPerSideKg: 2.5,
  weightStepKg: 2.5,
  repsStep: 1,
});

export const RIR_KEYS = Object.freeze({
  5: 'student.setEntryRpe.copy001',
  5.5: 'student.setEntryRpe.copy002',
  6: 'student.setEntryRpe.copy003',
  6.5: 'student.setEntryRpe.copy004',
  7: 'student.setEntryRpe.copy005',
  7.5: 'student.setEntryRpe.copy006',
  8: 'student.setEntryRpe.copy007',
  8.5: 'student.setEntryRpe.copy008',
  9: 'student.setEntryRpe.copy009',
  9.5: 'student.setEntryRpe.copy010',
} as const);

export const STORAGE_KEYS = Object.freeze({
  collar: (studentId: string) => `setEntry.collarOn.${studentId}`,
  e1rm: 'training.e1rm.v1',
  restPreference: (studentId: string) => `restTimer.preference.${studentId}`,
  review: (studentId: string, date: string) => `sessionReview.${studentId}.${date}`,
});
