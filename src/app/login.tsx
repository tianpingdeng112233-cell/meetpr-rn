import { isAccountSuspended } from '@/api/client';
import { useSessionStore } from '@/api/session';
import { AppButton } from '@/design';
import { AccountDialog } from '@/features/account/AccountDialog';
import GlobalLoginScreen from '@/features/auth/GlobalLoginScreen';
import { t } from '@/i18n';

export default function LoginRoute() {
  const suspended = useSessionStore(state => isAccountSuspended(state.authenticationError));
  const dismiss = () => useSessionStore.setState({ authenticationError: null });
  return <><GlobalLoginScreen />
    {suspended ? <AccountDialog title={t('account.suspended')} message={t('account.suspended.body')} close={dismiss}>
      <AppButton label={t('account.suspended.ok')} onPress={dismiss} style={{ flex: 1 }} />
    </AccountDialog> : null}
  </>;
}
