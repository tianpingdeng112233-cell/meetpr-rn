import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, spacing, typography } from '@/design/tokens';
import { startupLocale, t } from '@/i18n';
import terms from './terms-cn.json';
import privacy from './privacy-cn.json';

// Only local text before consent. Even creating a WebView can cause system queries.
export function OfflineDocument({ name, onClose }: { name: 'terms' | 'privacy'; onClose: () => void }) {
  const blocks = name === 'terms' ? terms : privacy;
  return <Modal visible onRequestClose={onClose}>
    <SafeAreaView style={styles.page}>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.back}>
        <Text style={styles.label}>← {t('student.feedbackInboxView.copy005', [], startupLocale())}</Text>
      </Pressable>
      <ScrollView contentContainerStyle={styles.content}>
        {blocks.map((block, index) => {
          if ('cells' in block && block.cells) {
            return <View key={index} style={styles.row}>
              {block.cells.map((cell, column) =>
                <Text key={column} style={column === 0 ? styles.label : styles.body}>{cell}</Text>)}
            </View>;
          }
          if ('level' in block && block.level) {
            const style = block.level === 1 ? typography.title2 : block.level === 2 ? typography.headline : typography.bodyEmphasis;
            return <Text key={index} accessibilityRole="header" style={[styles.heading, style]}>{block.text}</Text>;
          }
          return <Text key={index} style={styles.body}>{block.type === 'item' ? '• ' + block.text : block.text}</Text>;
        })}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bgBase },
  back: { padding: spacing.base },
  content: { paddingHorizontal: spacing.pageHorizontal, paddingBottom: spacing.xl, gap: spacing.md },
  heading: { marginTop: spacing.md, color: colors.textPrimary },
  label: { ...typography.bodyEmphasis, color: colors.textPrimary },
  body: { ...typography.body, lineHeight: 26, color: colors.textPrimary },
  row: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.borderDefault, paddingTop: spacing.md, gap: spacing.xs },
});
