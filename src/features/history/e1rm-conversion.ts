import { calculateE1RM, rtsIntensity } from '@/domain/e1rm/calculator';
import { RPE_TABLE_COLUMNS } from '@/domain/e1rm/rpe-table';
import { POUNDS_PER_KG } from '@/domain/measurement';

export function convertSet(weightKg: number, reps: number, rpe: number, unit: 'kg' | 'lb' = 'kg') {
  const kg = calculateE1RM(weightKg, reps, rpe);
  const intensity = rtsIntensity(reps, rpe);
  return {
    estimate: kg == null ? null : Number((kg * (unit === 'lb' ? POUNDS_PER_KG : 1)).toFixed(1)),
    percent: intensity == null ? '—' : `${Math.round(intensity * 1000) / 10}%`,
    reps,
    column: RPE_TABLE_COLUMNS.indexOf(rpe),
  };
}
