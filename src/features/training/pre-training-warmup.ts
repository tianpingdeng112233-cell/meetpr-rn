import type { PlanDay, PlanDetail } from '@/api/domains/plans';

type Section = { title: string; exercises: { number: number; name: string; detail: string }[] };

export function preTrainingWarmup(
  plan: Pick<PlanDetail, 'warmup_contents'>, day: Pick<PlanDay, 'warmup'>,
  exerciseName?: (id: string) => string | undefined,
) {
  const sections: Section[] = [];
  let count = 0;
  for (const key of day.warmup?.keys ?? []) {
    const template = plan.warmup_contents?.[key];
    if (!template?.items) continue;
    let title = template.name;
    let section: Section | undefined;
    for (const item of template.items) {
      if (item.kind === 'heading') {
        title = item.text;
        section = undefined;
      } else if (item.kind === 'exercise') {
        if (!section) {
          section = { title, exercises: [] };
          sections.push(section);
        }
        section.exercises.push({
          number: ++count,
          name: exerciseName?.(item.exercise_id) ?? item.name,
          detail: [item.volume, item.note].filter(Boolean).join(' · '),
        });
      }
    }
  }
  return count ? { count, sections, done: Boolean(day.warmup?.done_at) } : null;
}

export type PreTrainingWarmup = NonNullable<ReturnType<typeof preTrainingWarmup>>;
