import { openBrowserAsync } from 'expo-web-browser';
import { Text } from 'react-native';
import { isAccountSuspended } from '@/api/client';
import { useSessionStore } from '@/api/session';
import { AppButton, useColors } from '@/design';
import { showToast } from '@/design/Toast';
import { AccountDialog } from '@/features/account/AccountDialog';
import GlobalLoginScreen from '@/features/auth/GlobalLoginScreen';
import { t } from '@/i18n';

const supportAddress = 'meetpr.cn/support/';

function SuspendedMessage({ onPress }: { onPress: () => void }) {
  const colors = useColors();
  const [beforeLink, afterLink] = t('account.suspended.body').split(supportAddress);
  return <>
    {beforeLink}
    <Text accessibilityRole="link" onPress={onPress} style={{ color: colors.goldText, textDecorationLine: 'underline' }}>
      {supportAddress}
    </Text>
    {afterLink}
  </>;
}

export default function LoginRoute() {
  const suspended = useSessionStore(state => isAccountSuspended(state.authenticationError));
  const dismiss = () => useSessionStore.setState({ authenticationError: null });
  const leaveMessage = () => {
    dismiss();
    void openBrowserAsync(`https://${supportAddress}`).catch(() => showToast(t('coach.profile.contactUnavailable')));
  };
  return <><GlobalLoginScreen />
    {suspended ? <AccountDialog title={t('account.suspended')} message={<SuspendedMessage onPress={leaveMessage} />} close={dismiss}>
      <AppButton label={t('account.suspended.ok')} variant="secondary" onPress={dismiss} style={{ flex: 1 }} />
      <AppButton label={t('account.suspended.leaveMessage')} onPress={leaveMessage} style={{ flex: 1.5, paddingHorizontal: 12 }} />
    </AccountDialog> : null}
  </>;
}
