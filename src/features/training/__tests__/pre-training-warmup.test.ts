import { expect, test } from '@jest/globals';
import { day, plan } from '@/domain/plan/test-fixtures';
import { preTrainingWarmup } from '../pre-training-warmup';

const exercise = { kind: 'exercise' as const, exercise_id: 'id', name: '死虫', volume: '4 次', note: '慢速' };
const heading = { kind: 'heading' as const, text: '激活' };
const current = day('today', { warmup: { keys: ['a', 'missing', 'b'], done_at: null } });
const contents = {
  b: { name: '隐藏', items: [heading, { ...exercise, exercise_id: 'gone', volume: null }] },
  a: { name: '通用', items: [exercise, heading, { ...exercise, volume: '', note: null }, heading] },
};

test('139 orders templates, numbers across headings and falls back to the supplied name', () => {
  const detail = plan([current], { warmup_contents: contents });
  expect(preTrainingWarmup(detail, current, id => id === 'id' ? 'Dead bug' : undefined)).toEqual({
    count: 3, done: false,
    sections: [
      { title: '通用', exercises: [{ number: 1, name: 'Dead bug', detail: '4 次 · 慢速' }] },
      { title: '激活', exercises: [{ number: 2, name: 'Dead bug', detail: '' }] },
      { title: '激活', exercises: [{ number: 3, name: '死虫', detail: '慢速' }] },
    ],
  });
  expect(preTrainingWarmup(detail, day('old'))).toBeNull();
  expect(preTrainingWarmup(plan([current]), current)).toBeNull();
  expect(preTrainingWarmup(detail, day('empty', { warmup: { keys: ['missing'], done_at: null } }))).toBeNull();
  expect(preTrainingWarmup(plan([current], { warmup_contents: { a: { name: '空', items: [heading] } } }), current)).toBeNull();
});
