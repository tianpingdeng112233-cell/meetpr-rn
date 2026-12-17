import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Camera } from 'expo-camera';
import { BUILD_TRACK } from '@/config/build-track';
import * as Notifications from 'expo-notifications';
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useState } from 'react';
import { AppState, Linking, Platform, Text, View } from 'react-native';
import { font, spacing, useColors } from '@/design';
import { FeedbackPressable } from '@/design/FeedbackPressable';
import { MyProfileDivider, MyProfileGroupCard } from '@/features/profile/components';
import { ProfilePage } from '@/features/profile/ProfilePage';
import { canScheduleExactReminders, openExactReminderSettings } from '@/features/settings/training-reminder';
import { t } from '@/i18n';

const permissions = {
  camera: async () => (await Camera.getCameraPermissionsAsync()).granted,
  mic: async () => (await Camera.getMicrophonePermissionsAsync()).granted,
  photos: async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const MediaLibrary = require('expo-media-library') as typeof import('expo-media-library');
    return (await MediaLibrary.getPermissionsAsync(true, ['video'])).granted;
  },
  notifications: async () => (await Notifications.getPermissionsAsync()).granted,
  alarm: canScheduleExactReminders,
};
type Name = keyof typeof permissions;
const names = (Object.keys(permissions) as Name[]).filter(name =>
  (name !== 'photos' || BUILD_TRACK === 'global') &&
  (name !== 'alarm' || (Platform.OS === 'android' && Number(Platform.Version) >= 31)));

export default function PermissionsPage() {
  const colors = useColors();
  const [states, setStates] = useState<Partial<Record<Name, boolean>>>({});
  useFocusEffect(useCallback(() => {
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      const entries = await Promise.all(names.map(async name => [name, await permissions[name]().catch(() => false)]));
      if (current === revision) setStates(Object.fromEntries(entries));
    };
    void refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { revision++; sub.remove(); };
  }, []));
  return <ProfilePage title={t('compliance.permissions')}>
    <MyProfileGroupCard>{names.map((name, index) => <Fragment key={name}>
      {index > 0 && <MyProfileDivider inset />}
      <FeedbackPressable accessibilityRole="button" onPress={() => {
        if (name === 'alarm') void openExactReminderSettings();
        else void Linking.openSettings();
      }} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.base }}>
        <View style={{ flex: 1, gap: spacing.xs }}>
          <Text style={{ ...font.body(15, 'semibold'), color: colors.textPrimary }}>{t(`compliance.${name}`)}</Text>
          <Text style={{ ...font.body(13), color: colors.textSecondary }}>{t(`compliance.${name}.use`)}</Text>
        </View>
        {states[name] !== undefined && <Text style={{ ...font.body(13), color: states[name] ? colors.success : colors.textMuted }}>
          {t(states[name] ? 'compliance.allowed' : 'compliance.notAllowed')}
        </Text>}
        <MaterialCommunityIcons name="chevron-right" size={15} color={colors.textDim} />
      </FeedbackPressable>
    </Fragment>)}</MyProfileGroupCard>
  </ProfilePage>;
}
