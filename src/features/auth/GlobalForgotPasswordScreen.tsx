import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';

import { getLocale, t } from '@/i18n';
import { usePhoneConfig } from './PhoneConfig';
import { carryPhone, CodeField, PhoneField, PhoneNotice, useAuthFailure, useCode } from './PhoneFields';
import { phoneReset, requestStudentSms, requestPasswordReset, resetPassword } from '@/api/auth';
import { font, useColors } from '@/design';

import { authTypography } from './auth-typography';
import { AuthForm, AuthNotice, EmailField } from './AuthForm';
import { GlobalAuthButton } from './GlobalAuthButton';
import { GlobalAuthField } from './GlobalAuthField';
import { globalAuthErrorMessage } from './error-copy';
import { isPhone, isValidEmail, isValidPassword, isValidResetCode } from './validation';

export default function GlobalForgotPasswordScreen() {
  const { enabled } = usePhoneConfig();
  const [phoneAtEntry] = useState(enabled);
  return phoneAtEntry ? <PhoneOrEmailReset /> : <EmailReset />;
}

function EmailReset() {
  const colors = useColors();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const submitting = useRef(false);
  const valid = sent ? isValidResetCode(code) && isValidPassword(password) : isValidEmail(email);
  const submit = async () => {
    if (submitting.current || !valid) return;
    submitting.current = true; setBusy(true); setMessage(null);
    try {
      if (!sent) { await requestPasswordReset({ email }); setSent(true); }
      else {
        await resetPassword({ email, code, newPassword: password });
        router.replace({ pathname: '/login', params: { passwordReset: '1' } });
      }
    } catch (error) { setMessage(globalAuthErrorMessage(error)); }
    finally { submitting.current = false; setBusy(false); }
  };
  return <AuthForm title={t(sent ? 'auth.resetTitle' : 'auth.forgotTitle')} subtitle={sent ? undefined : t('auth.forgotSubtitle')}>
    {sent ? <>
      <Text style={{ ...font.body(13, 'semibold'), ...authTypography(), color: colors.textTertiary }}>{t('auth.resetSent')}</Text>
      <GlobalAuthField mono label={getLocale() !== 'en' ? t('auth.signupCode') : undefined} placeholder={t('auth.codePlaceholder')} accessibilityLabel={t('auth.codePlaceholder')} keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} value={code} onChangeText={value => setCode(value.replace(/[^0-9]/g, '').slice(0, 6))} editable={!busy} />
      <GlobalAuthField label={t('auth.newPassword')} placeholder={t('auth.newPasswordPlaceholder')} helper={t('auth.passwordHelper')} error={password.length > 0 && !isValidPassword(password) ? t('auth.invalidPassword') : undefined}
        value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" autoCapitalize="none" autoCorrect={false} editable={!busy} />
    </> : <EmailField value={email} onChangeText={setEmail} editable={!busy} />}
    <AuthNotice message={message} />
    <GlobalAuthButton label={t(sent ? 'auth.resetButton' : 'auth.sendCode')} loading={busy} disabled={!valid} onPress={() => void submit()} />
  </AuthForm>;
}

function PhoneOrEmailReset() {
  const [account, setAccount] = useState('');
  const [password, setPassword] = useState('');
  const { fail, message, clearFailure, missing, invalidCode } = useAuthFailure();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  const otp = useCode();
  const phone = isPhone(account);
  const valid = phone || isValidEmail(account);
  const failed = (error: unknown) => fail(error, phone ? 'phone' : 'email');
  const send = () => {
    clearFailure();
    void otp.send(() => phone ? requestStudentSms(account, 'reset') : requestPasswordReset({ email: account }), failed);
  };
  const submit = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    clearFailure();
    try {
      if (phone) await phoneReset({ phone: account, code: otp.code, password });
      else await resetPassword({ email: account, code: otp.code, newPassword: password });
      // A late reply must not replace whatever page the user opened after leaving.
      if (mounted.current) router.replace({ pathname: '/login', params: { passwordReset: '1' } });
    } catch (error) { if (mounted.current) failed(error); }
    finally { submitting.current = false; if (mounted.current) setBusy(false); }
  };
  return <AuthForm title={t('auth.resetTitle')}>
    <PhoneField account busy={busy} value={account} invalid={missing}
      change={value => { if (account !== value) { setAccount(value); clearFailure(); otp.reset(); } }} />
    <PhoneNotice message={invalidCode ? null : message} action={missing ? 'phone.signup' : undefined}
      onPress={() => { carryPhone('register', account.trim()); router.push('/register'); }} />
    <CodeField state={otp} valid={valid} busy={busy} send={send} clear={clearFailure}
      error={invalidCode ? message ?? undefined : undefined} helper={!phone && otp.sent ? t('auth.resetSent') : undefined} />
    <GlobalAuthField label={t('auth.newPassword')} placeholder={t('phone.minimum')}
      error={password && !isValidPassword(password) ? t('auth.invalidPassword') : undefined}
      value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" autoCapitalize="none" autoCorrect={false} editable={!busy} />
    <GlobalAuthButton login label={t('auth.resetButton')} loading={busy}
      disabled={!valid || otp.sending || !isValidResetCode(otp.code) || !isValidPassword(password)} onPress={() => void submit()} />
  </AuthForm>;
}
