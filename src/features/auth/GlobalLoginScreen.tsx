import { isAccountSuspended } from '@/api/client';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';

import { getLocale, t } from '@/i18n';
import { BUILD_TRACK } from '@/config/build-track';
import { CoachAppBlockedError, useSessionStore } from '@/api/session';
import { font, useColors } from '@/design';

import { authTypography } from './auth-typography';
import { AuthConsent, useAuthConsent } from './AuthConsent';
import { AuthForm, AuthNotice, EmailField } from './AuthForm';
import { GlobalAuthButton } from './GlobalAuthButton';
import { GlobalAuthField } from './GlobalAuthField';
import { useGoogleOAuth } from './google-oauth';
import { requestStudentSms } from '@/api/auth';
import { usePhoneConfig } from './PhoneConfig';
import { AuthModes, CodeField, PhoneField, PhoneNotice, carryPhone, useDraftPhoneMode, usePhoneDraft, useAuthFailure, useCode } from './PhoneFields';
import { isPhone, isValidEmail, isValidExistingPassword, isValidPassword } from './validation';

export default function GlobalLoginScreen() {
  const colors = useColors();
  const consent = useAuthConsent();
  const coachBlocked = useSessionStore(state => state.authenticationError instanceof CoachAppBlockedError);
  const clearCoachNotice = () => {
    if (coachBlocked) useSessionStore.setState({ authenticationError: null });
  };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const { fail, message, clearFailure, missing, invalidCode } = useAuthFailure();
  const { passwordReset } = useLocalSearchParams<{ passwordReset?: string }>();
  const china = BUILD_TRACK === 'china';
  const [passwordMode, setPasswordMode] = useState(passwordReset === '1');
  const [phone, setPhone] = usePhoneDraft('login');
  const otp = useCode();
  const enabled = useDraftPhoneMode(usePhoneConfig().enabled, !!(phone || otp.code || email || password));
  const sms = enabled && !passwordMode;
  const passwordValid = china ? isValidExistingPassword(password) : isValidPassword(password);
  const valid = sms ? isPhone(phone) && otp.code.length === 6 :
    (isValidEmail(email) || (china && isPhone(email))) && passwordValid;
  const [passwordResetNotice, setPasswordResetNotice] = useState(passwordReset === '1');
  const submitting = useRef(false);
  useEffect(() => {
    if (passwordReset !== '1') return;
    router.setParams({ passwordReset: undefined });
  }, [passwordReset]);
  const run = async (operation: () => Promise<unknown>) => {
    if (submitting.current) return;
    clearCoachNotice();
    clearFailure();
    setPasswordResetNotice(false);
    if (!consent.validate()) return;
    submitting.current = true;
    setBusy(true);
    try { await operation(); } catch (error) {
      if (!(error instanceof CoachAppBlockedError) && !isAccountSuspended(error)) fail(error, china ? 'phone' : 'email');
    }
    finally { submitting.current = false; setBusy(false); }
  };
  const navigate = (path: '/register' | '/forgot-password') => {
    consent.reset();
    router.push(path);
  };
  const clear = () => {
    clearCoachNotice();
    clearFailure();
    setPasswordResetNotice(false);
  };
  const send = () => {
    clear();
    if (!consent.validate()) return;
    void otp.send(() => requestStudentSms(phone, 'login'), fail);
  };
  const submit = () => {
    const session = useSessionStore.getState();
    if (sms) return session.loginWithCode({ phone, code: otp.code });
    if (china && isPhone(email)) return session.login({ phone: email.trim(), password });
    return session.loginWithEmail({ email, password });
  };
  return <AuthForm login footer={
    <Pressable accessibilityRole="link" accessibilityLabel={t('auth.registerButton')} disabled={busy}
      onPress={() => navigate('/register')} style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
      <Text style={{ ...font.body(15), ...authTypography(), color: colors.textTertiary }}>
        {t('auth.noAccount')}<Text style={{ ...font.body(15, 'semibold'), ...authTypography(), color: colors.goldCTA }}>{t('auth.registerButton')}</Text>
      </Text>
    </Pressable>
  }>
    {enabled && <View style={{ marginBottom: 18 }}>
      <AuthModes labels={[t('phone.codeLogin'), t('phone.passwordLogin')]} second={passwordMode}
        busy={busy || otp.sending} select={mode => { clear(); setPasswordMode(mode); }} />
    </View>}
    {sms ? <View style={{ gap: 14, marginBottom: 14 }}>
      <PhoneField login value={phone} busy={busy} invalid={!!message && !invalidCode}
        change={value => { if (phone !== value) { clear(); otp.reset(); setPhone(value); } }} />
      <CodeField login state={otp} valid={isPhone(phone)} busy={busy} send={send} clear={clear} invalid={invalidCode} />
    </View> : <>
    <View style={{ gap: 18 }}>
      {china ? <PhoneField account login value={email} change={value => { clear(); setEmail(value); }} busy={busy} /> :
      <EmailField login value={email} onChangeText={value => { clearCoachNotice(); setEmail(value); }} editable={!busy} />}
      <GlobalAuthField login label={t('auth.password')} placeholder={getLocale() !== 'en' ? t('auth.loginPasswordPlaceholder') : undefined} error={password.length > 0 && !passwordValid ? t('auth.invalidPassword') : undefined}
        secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" value={password} onChangeText={value => { clearCoachNotice(); setPassword(value); }} editable={!busy} />
    </View>
    <Pressable accessibilityRole="link" accessibilityLabel={t('auth.forgotLink')} disabled={busy}
      onPress={() => navigate('/forgot-password')} style={{ minHeight: 44, alignSelf: 'flex-end', justifyContent: 'center' }}>
      <Text style={{ ...font.body(14, 'semibold'), ...authTypography(), color: colors.goldCTA }}>{t('auth.forgotLink')}</Text>
    </Pressable>
    </>}
    {coachBlocked ? <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6 }}>
      <AuthNotice message={t('auth.coachAppBlocked')} />
      <Pressable accessibilityRole="link" accessibilityLabel={t('auth.registerStudent')} onPress={() => navigate('/register')} hitSlop={8}>
        <Text style={{ ...font.body(13, 'semibold'), ...authTypography(), color: colors.goldText }}>{t('auth.registerStudent')}</Text>
      </Pressable>
    </View> : sms && missing ?
      <PhoneNotice message={message} action="phone.signup" onPress={() => { carryPhone('register', phone); navigate('/register'); }} />
      : <AuthNotice success={passwordResetNotice} message={passwordResetNotice ? t('auth.passwordUpdated') : message ?? consent.hint} />}
    <View style={{ marginTop: 6, gap: 5 }}>
      <GlobalAuthButton login label={t('auth.signIn')} loading={busy} disabled={!valid || otp.sending}
        onPress={() => void run(submit)} />
      <AuthConsent required={china && !!consent.hint} checked={consent.checked} toggle={consent.toggle} disabled={busy} onError={error => {
        setPasswordResetNotice(false);
        fail(error, china ? 'phone' : 'email');
      }} />
    </View>
    {BUILD_TRACK === 'global' ? <View style={{ gap: 14, marginTop: 10 }}>
      <GoogleLoginAction busy={busy} run={run} />
    </View> : null}
  </AuthForm>;
}

function GoogleLoginAction({ busy, run }: { busy: boolean; run: (operation: () => Promise<unknown>) => Promise<void> }) {
  const colors = useColors();
  const googleOAuth = useGoogleOAuth();
  return <>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.borderSubtle }} />
      <Text style={{ ...font.mono(12), color: colors.textMuted }}>{t('auth.or')}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.borderSubtle }} />
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel={t('auth.google')} accessibilityState={{ disabled: busy }} disabled={busy}
      style={{ minHeight: 52, backgroundColor: colors.surfaceCard, borderRadius: 14, borderWidth: 1, borderColor: colors.borderSubtle, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}
      onPress={() => void run(async () => {
        const idToken = await googleOAuth();
        if (idToken) await useSessionStore.getState().loginWithGoogle({ idToken });
      })}>
      <Svg width={18} height={18} viewBox="0 0 24 24" accessible={false}>
        <Circle cx={12} cy={12} r={9} stroke={colors.textPrimary} strokeWidth={1.8} fill="none" />
        <Ellipse cx={12} cy={12} rx={4} ry={9} stroke={colors.textPrimary} strokeWidth={1.8} fill="none" />
        <Path d="M3 12H21" stroke={colors.textPrimary} strokeWidth={1.8} />
      </Svg>
      <Text style={{ ...font.body(16, 'bold'), flexShrink: 1, color: colors.textPrimary }}>{t('auth.google')}</Text>
    </Pressable>
  </>;
}
