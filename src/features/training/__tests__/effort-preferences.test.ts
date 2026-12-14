import { beforeEach, expect, jest, test } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SetLog } from '@/api/domains/sets';
import { historicalEffortChoices, readEffortChoices, writeEffortChoice } from '../effort-preferences';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
beforeEach(async () => { await AsyncStorage.clear(); });

test('remembered types survive reload, isolate accounts and variations, and keep the latest choice', async () => {
  await writeEffortChoice('student-a', 'squat', 'rir');
  await writeEffortChoice('student-a', 'bench', 'rpe');
  expect(await readEffortChoices('student-a', ['squat', 'bench', 'pause-squat'])).toEqual({ squat: 'rir', bench: 'rpe' });
  expect(await readEffortChoices('student-b', ['squat'])).toEqual({});
  await writeEffortChoice('student-a', 'squat', 'rpe');
  expect(await readEffortChoices('student-a', ['squat'])).toEqual({ squat: 'rpe' });
});

test('an upgrade selects the last real effort per exercise without repeatedly parsing timestamps', () => {
  let reads = 0;
  const point = (second: number, fields: Partial<SetLog> = {}) => Object.defineProperty({
    logged_date: '2026-12-10', student_id: 'student', exercise_id: 'squat', rpe: '7', ...fields,
  }, 'logged_at', { get() { reads++; return `2026-12-10T12:00:0${second}Z`; } }) as SetLog;
  const logs = [point(3), point(1), point(3, { actual_rir: 2 }), point(2), point(2, { exercise_id: 'row' }),
    point(5, { student_id: 'other' }), point(7, { logged_date: '2026-12-11' }), point(8, { assumed: true })];
  expect(historicalEffortChoices(logs, 'student', '2026-12-11')).toEqual({ squat: 'rir', row: 'rpe' });
  expect(reads).toBeLessThanOrEqual(logs.length);
});
