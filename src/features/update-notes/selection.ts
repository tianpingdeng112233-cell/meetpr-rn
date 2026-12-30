import type { Student, UpdatePage } from './catalog';

export function selectPages(pages: readonly UpdatePage[], seen: number, student: Student) {
  if (!student.returning) return [];
  return pages
    .filter((page) => page.version > seen && page.applies(student))
    .sort((a, b) => b.version - a.version)
    .slice(0, 5);
}

export function seenVersion(local: number, keys: readonly string[]) {
  return keys.reduce((max, key) => {
    const value = Number(/^student_update_([1-9]\d*)$/.exec(key)?.[1]);
    return Number.isSafeInteger(value) ? Math.max(max, value) : max;
  }, local);
}

export function chooseLaunchPrompt(input: {
  used: boolean; idle: boolean; planVisible: boolean; checked: boolean; updates: boolean; needsPhone: boolean;
}) {
  if (input.used || !input.idle) return null;
  if (input.planVisible) return 'plan';
  if (!input.checked) return null;
  if (input.updates) return 'updates';
  return input.needsPhone ? 'phone' : null;
}
