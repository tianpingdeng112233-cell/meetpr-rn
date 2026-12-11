import { Text } from 'react-native';
import { font, useColors } from '@/design';
import { t } from '@/i18n';

export function RemovedContent() {
  const colors = useColors();
  return <Text style={{ alignSelf: 'flex-start', ...font.body(14), color: colors.textMuted, backgroundColor: colors.surfaceRaised, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14 }}>{t('chat.removed')}</Text>;
}
