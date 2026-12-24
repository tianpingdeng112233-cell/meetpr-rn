import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useColors } from '@/design';
import { hasVideoDeliveryFailure } from './delivery-failures';
import type { VideoUploadRecord } from './model';

export const setCameraTarget = { width: 56, height: 52 };
const camera = 'M6 1.4h20a4.7 4.7 0 0 1 4.7 4.7v17a4.7 4.7 0 0 1-4.7 4.7H6a4.7 4.7 0 0 1-4.7-4.7v-17A4.7 4.7 0 0 1 6 1.4ZM31 10.3l10.7-7.1q1.9-1.2 1.9 1.3v20q0 2.3-1.9 1.1L31 18.5Z';

type CameraState = 'empty' | 'sending' | 'delivered' | 'failed';

export function setVideoCameraState(record: VideoUploadRecord, delivered: boolean, preparing = false): CameraState {
  if (delivered) return 'delivered';
  if (hasVideoDeliveryFailure(record)) return 'failed';
  return record.status === 'none' && !preparing ? 'empty' : 'sending';
}

export function SetVideoCamera({ state, compact = false }: { state: CameraState; compact?: boolean }) {
  const colors = useColors();
  const width = compact ? 22 : 20;
  const color = state === 'delivered' ? colors.success : state === 'empty' ? colors.setCameraIcon : colors.textMuted;
  const backgroundColor = state === 'failed' ? colors.dangerSoft : state === 'delivered' ? `${colors.successRGB}24` : colors.setCameraBackground;
  return <View accessible={false} style={compact ? { width: 40, height: 40, borderRadius: 20, backgroundColor, alignItems: 'center', justifyContent: 'center' } : undefined}>
    {state === 'failed' ? <MaterialCommunityIcons name="alert" color={colors.videoFailure} size={width} /> :
    <Svg width={width} height={width * 29 / 45} viewBox={compact ? '-1 -1 47 31' : '0 0 45 29'} accessible={false}>
      <Path d={camera} stroke={color} strokeWidth={compact ? 3.6 : 2.6} strokeLinejoin="round" fill={state === 'empty' ? 'none' : color} />
    </Svg>}
  </View>;
}
