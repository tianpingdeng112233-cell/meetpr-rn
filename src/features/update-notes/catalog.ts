import type { demos } from './demos';
import type { TranslationKey } from '@/i18n';

export type Student = { bound: boolean; coached: boolean; returning: boolean; daySkipEnabled?: boolean };
export type UpdatePage = {
  version: number;
  title: TranslationKey;
  description: TranslationKey;
  demo: keyof typeof demos;
  applies: (student: Student) => boolean;
};

const boundCoached = (s: Student) => s.bound && s.coached;
export const updateNotes: readonly UpdatePage[] = [
  { version: 1, title: 'updates.dates', description: 'updates.datesBody', demo: 'dates', applies: boundCoached },
  { version: 1, title: 'updates.history', description: 'updates.historyBody', demo: 'history', applies: boundCoached },
  { version: 1, title: 'updates.picker', description: 'updates.pickerBody', demo: 'picker', applies: boundCoached },
  { version: 2, title: 'updates.failureReps', description: 'updates.failureRepsBody', demo: 'failureReps', applies: boundCoached },
  { version: 2, title: 'updates.video', description: 'updates.videoBody', demo: 'video', applies: boundCoached },
  { version: 3, title: 'updates.daySkip', description: 'updates.daySkipBody', demo: 'daySkip', applies: s => boundCoached(s) && s.daySkipEnabled === true },
];

export const latestUpdate = Math.max(0, ...updateNotes.map((page) => page.version));
