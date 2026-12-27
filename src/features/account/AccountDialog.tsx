import type { ReactNode } from 'react';
import { Modal } from '@/navigation/student-visibility';
import { Text, View } from 'react-native';
import { font, useColors } from '@/design';

export function AccountDialog({ title, message, close, children }: { title: string; message: ReactNode; close: () => void; children: ReactNode }) {
  const colors = useColors();
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32, backgroundColor: colors.numberPadScrim }}>
      <View accessibilityViewIsModal style={{ width: '100%', maxWidth: 420, padding: 20, gap: 12, borderRadius: 22, backgroundColor: colors.surfaceCard }}>
        <Text style={{ ...font.body(18, 'bold'), color: colors.textPrimary }}>{title}</Text>
        <Text style={{ ...font.body(15), lineHeight: 22, color: colors.textSecondary }}>{message}</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>{children}</View>
      </View>
    </View>
  </Modal>;
}
