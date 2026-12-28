import { test, expect, jest } from '@jest/globals';
import { act } from 'react-test-renderer';
import { ScrollView } from 'react-native';
import { render, renderer, button, texts, seedPoints } from '../test-support/progress-screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { plansRepository } from '@/api/domains/plans';
import { setsRepository } from '@/api/domains/sets';
import { day, plan, set } from '@/domain/plan/test-fixtures';
import { RPETableScreen } from '../RPETableScreen';

test('opening the RPE table directly includes a six-rep deadlift missing from local estimates', async () => {
  jest.spyOn(plansRepository, 'handoff').mockResolvedValue({ current_plan_id: null, plans: [] });
  const six = {
    id: 'six', student_id: 'student', exercise_id: 'deadlift', plan_exercise_id: null, set_index: 0,
    weight_kg: '157.2', reps: 6, rpe: '8', completed: true, failed: false, assumed: false, adhoc: true,
    logged_date: '2026-11-23', logged_at: '2026-11-23T12:00:00Z',
  };
  jest.mocked(setsRepository.range).mockResolvedValue({ logs: [
    { ...six, id: 'other', student_id: 'other', weight_kg: '200', logged_at: '2026-11-22T12:00:00Z' },
    six,
  ] });
  // The server already returned this set, but the previous app still has its sync receipt.
  const key = 'training.set-sync.v1.student';
  await AsyncStorage.setItem(key, JSON.stringify({ pending: [], confirmed: { six: { log: six, remove: false } } }));
  try {
    await render(<RPETableScreen />);
    act(() => button('Deadlift').props.onPress());
    expect(texts()).toContain('200');
  } finally {
    await AsyncStorage.removeItem(key);
  }
});

test('defaults to the most frequent planned competition lift and switches all four segments', async () => {
  const p = plan([day('d', { exercises: ['deadlift', 'deadlift', 'squat'].map((family, index) => ({ id: String(index), plan_day_id: 'd', exercise_id: family, is_main_lift: false, sort_order: index, notes: null, sets: [set()] })) })]);
  jest.spyOn(plansRepository, 'handoff').mockResolvedValue({ current_plan_id: p.id, plans: [{ ...p, handoff_status: 'current', completed_training_days: 0, total_training_days: 1 }] });
  jest.spyOn(plansRepository, 'detail').mockResolvedValue(p);
  seedPoints();
  await render(<RPETableScreen />);
  expect(button('Deadlift').props.accessibilityState.selected).toBe(true);
  expect(texts()).toContain('210');
  for (const label of ['Squat', 'Bench', 'Deadlift', '%']) {
    act(() => button(label).props.onPress());
    expect(button(label).props.accessibilityState.selected).toBe(true);
  }
  expect(texts()).toContain('100%');
  const horizontal = renderer.root.findAllByType(ScrollView).find(node => node.props.horizontal)!;
  expect(horizontal.findAllByProps({ testID: 'rpe-table-reps' })).toHaveLength(0);
  expect(renderer.root.findAllByProps({ testID: 'rpe-table-reps' }).length).toBeGreaterThan(0);
});

test('without a plan or estimates defaults to squat and percentages', async () => {
  jest.spyOn(plansRepository, 'handoff').mockResolvedValue({ current_plan_id: null, plans: [] });
  await render(<RPETableScreen />);
  expect(button('Squat').props.accessibilityState.selected).toBe(true);
  expect(texts()).toContain('100%');
});
