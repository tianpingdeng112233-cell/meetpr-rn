import { StyleSheet, View } from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { radius, spacing, useColors } from '@/design';
import { t } from '@/i18n';

export function TrimPlayButton({ playing, disabled, onPress }: { playing: boolean; disabled: boolean; onPress: () => void }) {
  const colors = useColors();
  return <Pressable testID="trim-play-button" accessibilityRole="button"
    accessibilityLabel={t(playing ? 'student.videoTrimView.copy004' : 'student.videoTrimView.copy005')}
    disabled={disabled} onPress={onPress}
    style={{ width: spacing.minimumHitTarget, height: spacing.minimumHitTarget, borderRadius: radius.pill, backgroundColor: colors.numberPadScrim, alignItems: 'center', justifyContent: 'center' }}>
    <MaterialCommunityIcons testID="trim-play-icon" name={playing ? 'pause' : 'play'} size={24} color={colors.inkOnCTAFill} />
  </Pressable>;
}

export function TrimSurface({ playing, disabled, onPress }: Parameters<typeof TrimPlayButton>[0]) {
  const colors = useColors();
  return <Pressable feedback="none" accessibilityRole="button"
    accessibilityLabel={t(playing ? 'student.videoTrimView.copy004' : 'student.videoTrimView.copy005')}
    disabled={disabled} onPress={onPress} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
    {!playing && <View testID="trim-play-button" style={{ width: 60, height: 60, borderRadius: 30,
      backgroundColor: colors.numberPadScrim, borderWidth: 1, borderColor: '#FFFFFF2E', alignItems: 'center', justifyContent: 'center' }}>
      <MaterialCommunityIcons testID="trim-play-icon" name="play" size={32} color={colors.inkOnCTAFill} />
    </View>}
  </Pressable>;
}
