import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Text } from 'react-native';
import { font, radius, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';

export function TrainingAddButton({ kind, disabled, onPress }: {
  kind: 'warmup' | 'set' | 'exercise'; disabled?: boolean; onPress: () => void;
}) {
  const colors = useColors();
  const wide = kind === 'exercise';
  const label = t(wide ? 'student.added.addExercise' : kind === 'set' ? 'student.added.addSet'
    : disabled ? 'training.warmup.limit' : 'training.warmup.add');
  return <Pressable testID={'training-add-' + kind} accessibilityRole="button"
    accessibilityLabel={kind === 'set' ? '＋ ' + label : label} accessibilityState={{ disabled: !!disabled }}
    disabled={disabled} onPress={onPress} hitSlop={4} style={{ flexDirection: 'row', alignItems: 'center',
      justifyContent: 'center', alignSelf: wide ? 'stretch' : 'flex-start', flexShrink: 1, gap: 5,
      marginVertical: wide ? 0 : 4, minHeight: wide ? 50 : 40, paddingLeft: 13, paddingRight: 17,
      borderWidth: 1.3, borderRadius: radius.pill, borderColor: colors.gold500,
      backgroundColor: colors.surfaceCard, opacity: disabled ? 0.4 : 1 }}>
    <MaterialCommunityIcons name="plus" size={17} color={colors.goldText} />
    <Text style={{ flexShrink: 1, ...font.body(wide ? 16 : 15, 'semibold'), color: colors.goldText }}>{label}</Text>
  </Pressable>;
}
