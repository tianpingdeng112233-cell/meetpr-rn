import { test, expect, jest } from '@jest/globals';
import { history } from '../store';
import { demoState } from '../demo';
import { isDemoMode } from '@/demo/mode';
import { FeedbackRequest, feedbackCategories } from '@/api/domains/student-feedback';
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
test('demo flag is standalone, three personas and feedback contract', () => {
  process.env.EXPO_PUBLIC_DEMO_SELF_TRAIN = 'new';
  try {
    expect(isDemoMode()).toBe(true);
    expect(demoState('new').choice).toBe(true);
    expect(demoState('new').days).toHaveLength(2);
    expect(history(demoState('regular'))).toHaveLength(78);
    expect(demoState('coached').mode).toBe('coached');
    expect(feedbackCategories[0]).toBe('catalog');
    expect(FeedbackRequest.parse({ category: 'catalog', message: 'X', screenshots: [] }).category).toBe('catalog');
  } finally {
    delete process.env.EXPO_PUBLIC_DEMO_SELF_TRAIN;
  }
});
jest.mock('react-native-compressor', () => ({}));
