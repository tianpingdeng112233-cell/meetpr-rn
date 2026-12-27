import { getLocale, t, type TranslationKey } from '@/i18n';
import { patterns, type Category, type PickerItem } from './model';

const categories: Record<Category, TranslationKey> = {
  frequent: 'picker.frequent', all: 'picker.all',
  squat: 'student.added.tag.squat', bench: 'student.added.tag.bench', deadlift: 'student.added.tag.deadlift',
  quad: 'student.added.tag.quads', glute: 'student.added.tag.glutes', hamstring: 'student.added.tag.hamstrings',
  adductor: 'student.added.tag.adductors', hip: 'student.added.tag.hips', hip_flexor: 'picker.hipFlexor',
  calf: 'student.added.tag.calves', tibialis: 'picker.tibialis', chest: 'student.added.tag.chest',
  shoulder: 'student.added.tag.shoulders', triceps: 'student.added.tag.triceps', back: 'student.added.tag.back',
  biceps: 'student.added.tag.biceps', trap: 'student.added.tag.traps', forearm: 'student.added.tag.forearms',
  grip: 'picker.grip', core: 'student.added.tag.core', mobility: 'picker.mobility', cardio: 'picker.cardio',
};

export function categoryName(category: Category) {
  return t(categories[category]);
}

export const equipment: Record<string, TranslationKey> = {
  barbell: 'coach.planning.equipment.barbell', dumbbell: 'coach.planning.equipment.dumbbell',
  machine: 'coach.planning.equipment.machine', cable: 'coach.planning.equipment.cable',
  bodyweight: 'picker.bodyweight', band: 'coach.planning.equipment.band',
  kettlebell: 'coach.planning.equipment.kettlebell', specialty_bar: 'coach.planning.equipment.specialtyBar',
  other: 'student.added.tag.other',
};
export const movement: Record<string, TranslationKey> = {
  squat: 'coach.planning.pattern.squat', hip_hinge: 'coach.planning.pattern.hipHinge',
  horizontal_push: 'coach.planning.pattern.horizontalPush', vertical_push: 'coach.planning.pattern.verticalPush',
  horizontal_pull: 'coach.planning.pattern.horizontalPull', vertical_pull: 'coach.planning.pattern.verticalPull',
  warm_up: 'coach.planning.pattern.warmUp', other: 'student.added.tag.other',
};

export function description(item: PickerItem) {
  const separator = getLocale() === 'en' ? ', ' : '、';
  return [
    item.equipment?.map(key => t(equipment[key] ?? equipment.other)).join(separator),
    patterns(item).filter(key => key !== 'warm_up' && key !== 'other' && movement[key]).map(key => t(movement[key])).join(separator),
    item.times ? t('picker.timesDone', [item.times]) : '',
  ].filter(Boolean).join(' · ');
}
