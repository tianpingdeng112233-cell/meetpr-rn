import { it, expect } from '@jest/globals';
import { bestAttempt, glPoints, meetTotal } from '../scoring';

it.each([
  ['female', 'raw', 75.40, 512.5, '101.42'],
  ['male', 'raw', 83, 700, '96.90'],
  ['male', 'equipped', 105, 900, '91.99'],
  ['female', 'equipped', 63, 500, '90.27'],
] satisfies [string, 'raw' | 'equipped', number, number, string][])('matches the server GL reference for %s %s', (gender, equipment, weight, total, expected) => {
  expect(glPoints(total, weight, gender, equipment)).toBe(expected);
});

it('scores only competed attempts, using majority or manual decisions', () => {
  const attempts = [
    { weight_kg: '192.5', lights: 'rww', good: false },
    { weight_kg: '195', lights: 'wrr', good: true },
    { weight_kg: null, lights: 'www', good: true },
  ];
  expect(bestAttempt(attempts, true)).toBe(192.5);
  expect(bestAttempt(attempts, false)).toBe(195);
  expect(bestAttempt(attempts.slice(1), true)).toBeNull();
  expect(meetTotal({ squat: 192.5, bench: 100, deadlift: 220 })).toBe(512.5);
  expect(meetTotal({ squat: 192.5, bench: 100, deadlift: null })).toBeNull();
  expect(glPoints(null, 75.4, 'female', 'raw')).toBeNull();
  expect(glPoints(512.5, 75.4, 'other', 'raw')).toBeNull();
});
