import type { MeetSummary } from '@/api/domains/meet-results';
import type { MeetEvent } from '@/domain/meet/event';

const coefficients = {
  male: { raw: [1199.72839, 1025.18162, 0.00921], equipped: [1236.25115, 1449.21864, 0.01644] },
  female: { raw: [610.32796, 1045.59282, 0.03048], equipped: [758.63878, 949.31382, 0.02435] },
} as const;

const benchCoefficients = {
  male: { raw: [320.98041, 281.40258, 0.01008], equipped: [381.22073, 733.79378, 0.02398] },
  female: { raw: [142.40398, 442.52671, 0.04724], equipped: [221.82209, 357.00377, 0.02937] },
} as const;

export function glPoints(result: number | null, bodyweight: number, gender: string | null,
  equipment: MeetSummary['equipment'], event: MeetEvent = 'three_lift') {
  if (event === 'deadlift' || result === null || !(bodyweight > 0) || (gender !== 'male' && gender !== 'female')) return null;
  const [a, b, c] = (event === 'bench' ? benchCoefficients : coefficients)[gender][equipment];
  return (result * 100 / (a - b * Math.exp(-c * bodyweight))).toFixed(2);
}

type Decision = { weight_kg: string | null; lights: string | null; good: boolean | null };
export function isGood(attempt: Decision, lightsRecorded: boolean) {
  if (!attempt.weight_kg) return false;
  if (!lightsRecorded) return attempt.good === true;
  return (attempt.lights?.match(/w/g)?.length ?? 0) >= 2;
}

export function bestAttempt(attempts: readonly Decision[], lightsRecorded: boolean) {
  const successful = attempts.filter(attempt => isGood(attempt, lightsRecorded)).map(attempt => Number(attempt.weight_kg));
  return successful.length ? Math.max(...successful) : null;
}

export function meetTotal(best: Record<'squat' | 'bench' | 'deadlift', number | null>) {
  const { squat, bench, deadlift } = best;
  return squat !== null && bench !== null && deadlift !== null ? squat + bench + deadlift : null;
}

export function validLift(text: string) {
  const value = Number(text);
  return /^\d+(\.\d+)?$/.test(text) && value > 0 && value <= 600 && Number.isInteger(value * 2);
}
