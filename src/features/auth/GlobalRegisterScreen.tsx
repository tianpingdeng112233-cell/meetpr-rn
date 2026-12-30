import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Text } from 'react-native';

import { requestStudentSms, requestSignupCode } from '@/api/auth';
import { ApiError } from '@/api/client';
import { useSessionStore } from '@/api/session';
import { BUILD_TRACK } from '@/config/build-track';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t } from '@/i18n';

import { AuthConsent, useAuthConsent } from './AuthConsent';
import { AuthForm, AuthNotice, EmailField } from './AuthForm';
import { GlobalAuthButton } from './GlobalAuthButton';
import { GlobalAuthField } from './GlobalAuthField';
import { authTypography } from './auth-typography';
import { globalAuthErrorMessage } from './error-copy';
import { usePhoneConfig } from './PhoneConfig';
import { AuthModes, CodeField, PhoneField, PhoneNotice, useAuthFailure, useCode, carryPhone, useDraftPhoneMode, usePhoneDraft } from './PhoneFields';
import { isPhone, isValidEmail, isValidPassword, isValidResetCode } from './validation';

export default function GlobalRegisterScreen() {
  const consent = useAuthConsent();
  const china = BUILD_TRACK === 'china';
  const colors = useColors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [mail, setMail] = useState(false);
  const [phone, setPhone] = usePhoneDraft('register');
  const emailCode = useCode();
  const phoneCode = useCode();
  const enabled = useDraftPhoneMode(usePhoneConfig().enabled, !!(phone || phoneCode.code || email || emailCode.code || password || confirmation));
  const sms = enabled && !mail;
  const otp = sms ? phoneCode : emailCode;
  const { code } = otp;
  const [confirmationBlurred, setConfirmationBlurred] = useState(false);
  const [busy, setBusy] = useState(false);
  const { fail, message, clearFailure, taken, invalidCode } = useAuthFailure();
  const [codeError, setCodeError] = useState<string>();
  const [emailTaken, setEmailTaken] = useState(false);
  const submitting = useRef(false);
  const sentEmail = !sms && otp.sent ? email.trim() : '';
  const clear = () => {
    clearFailure();
    setCodeError(undefined);
    setEmailTaken(false);
  };
  const reset = () => {
    clear();
    otp.reset();
  };
  const send = () => {
    clear();
    if (sms && !consent.validate()) return;
    void otp.send(() => sms ? requestStudentSms(phone, 'register') : requestSignupCode({ email }),
      error => fail(error, sms ? 'register' : 'email'));
  };
  const changeEmail = (value: string) => {
    if (value === email) return;
    setEmail(value);
    if (china) reset();
  };
  const mismatch = confirmation !== password && (confirmationBlurred || (confirmation.length > 0 && password.length > 0));
  const valid = sms ? isPhone(phone) && isValidResetCode(code) && !taken : isValidEmail(email) && isValidPassword(password) && (!china || (isValidResetCode(code) && confirmation === password));

  const submit = async () => {
    if (submitting.current || !valid) return;
    clearFailure();
    setEmailTaken(false);
    if (!consent.validate()) return;
    submitting.current = true; setBusy(true);
    try {
      if (sms) await useSessionStore.getState().registerWithPhone({ phone, code });
      else await useSessionStore.getState().registerWithEmail({ email, password, ...(china ? { code } : {}) }); }
    catch (error) {
      if (sms) { fail(error, 'register'); return; }
      if (china && error instanceof ApiError && error.code === 'AUTH_INVALID_SIGNUP_CODE') {
        setCodeError(globalAuthErrorMessage(error) ?? undefined);
        otp.allowResend();
      } else {
        fail(error, 'email');
        setEmailTaken(china && error instanceof ApiError && error.code === 'AUTH_EMAIL_TAKEN');
      }
    }
    finally { submitting.current = false; setBusy(false); }
  };
  return <AuthForm title={t('auth.registerTitle')} subtitle={china ? undefined : t('auth.registerSubtitle')} footer={china && sentEmail ? <Pressable accessibilityRole="link" accessibilityLabel={t('auth.signupHelp')} onPress={() => router.replace('/login')}
      style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ ...font.body(12), ...authTypography(), color: colors.textMuted, textAlign: 'center' }}>
        {t('auth.signupHelpPrefix')}<Text style={{ color: colors.goldText, textDecorationLine: 'underline' }}>{t('auth.signupHelpAction')}</Text>{t('auth.signupHelpSuffix')}
      </Text>
    </Pressable> : null}>
    {enabled && <AuthModes labels={[t('phone.phoneSignup'), t('phone.emailSignup')]} second={mail}
      select={second => { if (second !== mail) { setMail(second); reset(); } }} busy={busy || otp.sending} />}
    {sms ? <>
      <PhoneField value={phone} change={value => { if (phone !== value) { reset(); setPhone(value); } }}
        busy={busy} invalid={!!message && !invalidCode} />
      <PhoneNotice message={invalidCode ? null : message} action={taken ? 'auth.goSignIn' : undefined}
        onPress={() => { carryPhone('login', phone); router.replace('/login'); }} />
      <CodeField state={otp} valid={isPhone(phone)} busy={busy} send={send} clear={clear}
        error={invalidCode ? message ?? undefined : undefined} />
    </> : <>
    <EmailField value={email} onChangeText={changeEmail} editable={!busy} />
    {china && <CodeField state={otp} valid={isValidEmail(email)} busy={busy} send={send}
      clear={() => setCodeError(undefined)} error={codeError} helper={sentEmail ? t('auth.signupSent', [sentEmail]) : undefined} />}
    <GlobalAuthField label={t('auth.password')} placeholder={t('auth.passwordPlaceholder')} helper={t('auth.passwordHelper')} error={password.length > 0 && !isValidPassword(password) ? t('auth.invalidPassword') : undefined}
      value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" autoCapitalize="none" autoCorrect={false} editable={!busy} />
    {china ? <GlobalAuthField label={t('auth.confirmPassword')} placeholder={t('auth.confirmPlaceholder')}
      value={confirmation} onChangeText={setConfirmation} onBlur={() => setConfirmationBlurred(true)}
      error={mismatch ? t('auth.passwordMismatch') : undefined} secureTextEntry autoComplete="new-password" autoCapitalize="none" autoCorrect={false} editable={!busy} /> : null}
    </>}
    <AuthNotice message={sms ? consent.hint : message ?? consent.hint} />
    {emailTaken ? <Pressable accessibilityRole="link" accessibilityLabel={t('auth.goSignIn')} onPress={() => router.replace('/login')}
      style={{ minHeight: 44, justifyContent: 'center' }}>
      <Text style={{ ...font.body(13), ...authTypography(), color: colors.goldText }}>{t('auth.goSignIn')}</Text>
    </Pressable> : null}
    <GlobalAuthButton label={t('auth.registerButton')} loading={busy} login={china} disabled={!valid || otp.sending} onPress={() => void submit()} />
    <AuthConsent required={china && !!consent.hint} checked={consent.checked} toggle={consent.toggle} disabled={busy} onError={error => fail(error, 'email')} />
  </AuthForm>;
}
