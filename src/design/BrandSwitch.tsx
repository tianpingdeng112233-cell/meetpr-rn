import { Switch, type SwitchProps } from 'react-native';
import { useColors } from './theme';

export function BrandSwitch({ thumbColor, ...props }: Omit<SwitchProps, 'trackColor' | 'ios_backgroundColor'>) {
  const colors = useColors();
  return <Switch {...props}
    trackColor={{ true: colors.gold500, false: colors.borderStrong }}
    thumbColor={thumbColor ?? (props.value ? colors.gold200 : colors.textMuted)}
    ios_backgroundColor={colors.borderStrong}
  />;
}
