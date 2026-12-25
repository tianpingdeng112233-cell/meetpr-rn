import { Text, View } from 'react-native';
import type { PlanExercise } from '@/api/domains/plans';
import { font, useColors } from '@/design';
import { tempoParts } from '@/domain/plan/presentation';
import { getLocale, t } from '@/i18n';

export function trainingTempo(exercise: PlanExercise) {
  const tempo = tempoParts(exercise);
  if (!tempo) return null;
  const { label, multiple, text, value: badge } = tempo;
  const spoken = text
    ? t('training.tempo') + (getLocale() === 'en' ? ', ' : '，') + text
    : t('training.tempo') + ' ' + label.replace(/-/g, ' ');
  return { id: exercise.id, badge, multiple, text, spoken };
}

// Insert the word joiner after any visible space, only in rendered text.
function keepSecondsTogether(text: string) {
  return text.replace(/(\d *)(?=秒|s\b)/g, '$1\u2060');
}

export function TempoRow({ tempo, open }: { tempo: NonNullable<ReturnType<typeof trainingTempo>>; open: boolean }) {
  const colors = useColors();
  const { id, badge, multiple, text } = tempo;
  return <View testID={`all-day-tempo-${id}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7, marginTop: 4 }}>
    <View style={{ maxWidth: '100%', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 1, backgroundColor: colors.tempoBadge }}>
      <Text style={{ ...(multiple ? font.mono(13, 'semibold') : font.body(13, 'semibold')), lineHeight: 20,
        color: open ? colors.textPrimary : colors.textSecondary }}>{keepSecondsTogether(badge)}</Text>
    </View>
    {multiple && text ? <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }}>
      {/* Wrap the server's clauses as units, keeping commas with the preceding clause. */}
      {text.match(/[^，,]*[，,] *|[^，,]+$/g)?.map((clause, index) =>
        <Text key={index} style={{ maxWidth: '100%', ...font.body(13, open ? 'medium' : 'regular'), lineHeight: 22,
          color: open ? colors.textPrimary : colors.textMuted }}>{keepSecondsTogether(clause)}</Text>)}
    </View> : null}
  </View>;
}
