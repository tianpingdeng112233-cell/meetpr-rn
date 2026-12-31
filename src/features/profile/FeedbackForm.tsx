import * as ImagePicker from 'expo-image-picker';
import { useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, ScrollView, Text, TextInput, ToastAndroid, View } from 'react-native';
import { BUILD_TRACK } from '@/config/build-track';
import { useSessionStore } from '@/api/session';
import { feedbackCategories } from '@/api/domains/student-feedback';
import { AppButton, font, radius, Screen, spacing, useColors } from '@/design';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { ProgressPageHeader } from '@/features/history/ProgressPageHeader';
import { MyProfileGroupCard, PreferenceChip } from '@/features/profile/components';
import { useFeedback, type FeedbackTopic } from '@/features/profile/useFeedback';
import { SettingsSectionTitle } from '@/features/settings/SettingsPage';
import { t } from '@/i18n';
import { useStudentFeedback } from '@/navigation/student-feedback';

export function FeedbackForm({ onBack, initialMessage, topic }: {
  onBack: () => void; initialMessage?: string; topic?: FeedbackTopic;
}) {
  const colors = useColors();
  const feedback = useStudentFeedback();
  const form = useFeedback(() => {
    onBack();
    const session = useSessionStore.getState();
    const phoneOnly = BUILD_TRACK === 'china' && !(session.account ?? session.user)?.email;
    feedback.android(t(phoneOnly ? 'phone.feedbackSent' : 'compliance.sent'), ToastAndroid.LONG);
  }, initialMessage, topic);
  const pickingRef = useRef(false);
  const [picking, setPicking] = useState(false);
  const remaining = 3 - form.screenshots.length;
  async function pick() {
    if (form.pending || pickingRef.current || !remaining) return;
    pickingRef.current = true;
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: remaining,
      });
      if (!result.canceled) form.setScreenshots(prev => [...prev, ...result.assets.map(asset => asset.uri)].slice(0, 3));
    } catch {
      feedback.android(t('compliance.failed'), ToastAndroid.LONG);
    } finally { pickingRef.current = false; setPicking(false); }
  }

  return <Screen><KeyboardAvoidingView style={{ flex: 1 }} behavior="height">
    <ProgressPageHeader title={t('compliance.feedback')} onBack={onBack} />
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.pageHorizontal, gap: spacing.md }}>
      <SettingsSectionTitle>{t('compliance.type')}</SettingsSectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
        {feedbackCategories.map(category => <PreferenceChip key={category} disabled={form.pending} label={category === 'catalog' ? t('self.feedback.catalog') : t(`compliance.${category}`)}
          selected={category === form.category} onPress={() => form.setCategory(category)} />)}
      </View>
      <SettingsSectionTitle>{t('compliance.description')}</SettingsSectionTitle>
      <MyProfileGroupCard><View style={{ padding: spacing.base }}>
        <TextInput multiline maxLength={500} editable={!form.pending} value={form.message} onChangeText={form.setMessage}
          accessibilityLabel={t('compliance.description')} placeholder={t(form.category === 'catalog' ? 'self.feedback.catalogHint' : 'compliance.placeholder')} placeholderTextColor={colors.textMuted}
          style={{ minHeight: 108, textAlignVertical: 'top', ...font.body(16), color: colors.textPrimary }} />
        <Text style={{ textAlign: 'right', ...font.mono(12), color: colors.textMuted }}>{form.message.length} / 500</Text>
      </View></MyProfileGroupCard>
      <SettingsSectionTitle>{t('compliance.screenshots')}</SettingsSectionTitle>
      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
        {form.screenshots.map((uri, index) => <View key={`${index}-${uri}`}>
          <Image source={{ uri }} style={{ width: 80, height: 80, borderRadius: radius.control }} />
          <FeedbackPressable accessibilityRole="button" accessibilityLabel={t('compliance.remove', [index + 1])} disabled={form.pending}
            onPress={() => form.setScreenshots(prev => prev.filter((_, i) => i !== index))}
            style={{ position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'flex-end' }}>
            <Text style={{ backgroundColor: colors.surfaceElevated, color: colors.textPrimary, width: 24, textAlign: 'center', borderRadius: 12, fontSize: 18 }}>×</Text>
          </FeedbackPressable>
        </View>)}
        {remaining > 0 && <FeedbackPressable accessibilityRole="button" accessibilityLabel={t('compliance.add')} disabled={form.pending || picking}
          onPress={() => void pick()} style={{ width: 80, height: 80, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control,
            borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: colors.surfaceCard }}>
          <Text style={{ ...font.body(26), color: colors.textMuted }}>+</Text>
        </FeedbackPressable>}
      </View>
      {form.failed && <Text accessibilityRole="alert" style={{ ...font.body(14), color: colors.danger }}>{t('compliance.failed')}</Text>}
    </ScrollView>
    <View style={{ padding: spacing.base }}><AppButton label={t('compliance.submit')} loading={form.pending}
      disabled={!form.category || !form.message.trim() || picking} onPress={() => void form.submit()} /></View>
  </KeyboardAvoidingView></Screen>;
}
