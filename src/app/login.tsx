import { openBrowserAsync } from 'expo-web-browser';
import { isAccountSuspended } from '@/api/client';
import { useSessionStore } from '@/api/session';
import { AppButton } from '@/design';
import { showToast } from '@/design/Toast';
import { AccountDialog } from '@/features/account/AccountDialog';
import GlobalLoginScreen from '@/features/auth/GlobalLoginScreen';
import { t } from '@/i18n';

export default function LoginRoute() {
  const suspended = useSessionStore(state => isAccountSuspended(state.authenticationError));
  const dismiss = () => useSessionStore.setState({ authenticationError: null });
  const leaveMessage = () => {
    dismiss();
    void openBrowserAsync('https://meetpr.cn/support/').catch(() => showToast(t('coach.profile.contactUnavailable')));
  };
  return <><GlobalLoginScreen />
    {suspended ? <AccountDialog title={t('account.suspended')} message={t('account.suspended.body')} close={dismiss}>
      <AppButton label={t('account.suspended.ok')} variant="secondary" onPress={dismiss} style={{ flex: 1 }} />
      <AppButton label={t('account.suspended.leaveMessage')} onPress={leaveMessage} style={{ flex: 1.5, paddingHorizontal: 12 }} />
    </AccountDialog> : null}
  </>;
}
