import { test, expect, jest } from '@jest/globals';
import type { Exercise } from '@/api/domains/exercises';
import { prLift } from '../history';
jest.mock('@/i18n', () => ({ ...jest.requireActual<typeof import('@/i18n')>('@/i18n'), t: () => 'demo' }));
test('S5 PR lifts remain stable when demo translations change', () => {
  expect(
    ['竞技深蹲', '竞技卧推', '传统硬拉', '相扑硬拉', 'demo'].map((name) =>
      prLift({ name, created_by_coach_id: null } as Exercise),
    ),
  ).toEqual(['squat', 'bench', 'deadlift', null, null]);
});
