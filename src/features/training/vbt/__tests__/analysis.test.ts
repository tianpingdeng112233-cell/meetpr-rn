import { expect, test } from '@jest/globals';
import { analyse, type AnalysisState } from '../engine';
import { sampleEngine } from '../sample-engine';

const input = {
  uri: 'file:///original', startSeconds: 2, endSeconds: 27, lift: 'squat' as const,
  circle: { time: 3, x: .38, y: .33, radius: .15 }, diameterM: .45, expectedReps: 5,
};

test.each(['normal', 'partial', 'compressed'] as const)('%s leads to replay with engine confidence intact', async scenario => {
  const states: AnalysisState[] = [];
  await analyse(sampleEngine(scenario, async () => {}), input, new AbortController().signal, state => states.push(state));
  expect(states[0]).toEqual({ page: 'analysing', progress: 0 });
  expect(states).toContainEqual({ page: 'analysing', progress: 1 });
  const last = states[states.length - 1];
  if (last.page !== 'replay') throw new Error(last.page);
  expect(last.result.reps).toHaveLength(5);
  expect(last.result.reps[0].meanSpeed).toBe(.608);
  expect(last.result.reps.filter(rep => rep.reason)).toHaveLength(scenario === 'partial' ? 2 : 0);
  expect(last.result.reason).toBe(scenario === 'compressed' ? 'compressed' : null);
  expect(last.result.frames.length).toBeGreaterThan(100);
});

test('cancel during progress returns to circle and ignores late completion', async () => {
  const states: AnalysisState[] = [];
  const controller = new AbortController();
  await analyse(sampleEngine('normal', async () => {}), input, controller.signal, state => {
    states.push(state);
    if (state.page === 'analysing' && state.progress > 0) controller.abort();
  });
  expect(states.at(-1)).toEqual({ page: 'circle' });
  expect(states.some(state => state.page === 'replay')).toBe(false);
});

test('failure leaves the selection available to retry', async () => {
  const states: AnalysisState[] = [];
  await analyse(sampleEngine('failure', async () => {}), input, new AbortController().signal, state => states.push(state));
  expect(states.at(-1)).toEqual({ page: 'circle', failed: true });
});

test('analysis timestamps are relative to the selected clip, independent of its offset', async () => {
  const engine = sampleEngine('normal', async () => {});
  const run = (startSeconds: number) => engine.analyse({ ...input, startSeconds, endSeconds: startSeconds + 4,
    circle: { ...input.circle, time: startSeconds + 1 } }, new AbortController().signal, () => {});
  const shifted = await run(12);
  expect(shifted).toEqual(await run(0));
  expect(shifted.reps[0].start).toBeGreaterThanOrEqual(0);
  expect(shifted.reps.at(-1)!.end).toBeLessThanOrEqual(4);
  expect(shifted.frames.every(point => point.time >= 0 && point.time <= 4)).toBe(true);
});
