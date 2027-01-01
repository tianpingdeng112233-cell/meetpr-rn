import { router } from 'expo-router';
import { useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react';
import { KeyboardAvoidingView, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { linkPhone, refreshAccount, requestAccountSms } from '@/api/domains/account';
import { ApiError } from '@/api/client';
import { useSessionStore } from '@/api/session';
import { AppButton, font, useColors } from '@/design';
import { GlobalAuthField } from '@/features/auth/GlobalAuthField';
import { CodeField, PhoneField, PhoneNotice, useAuthFailure, useCode } from '@/features/auth/PhoneFields';
import { isPhone, isValidExistingPassword } from '@/features/auth/validation';
import { maskedPhone } from '@/features/profile/model';
import { t } from '@/i18n';
import { useStudentFeedback } from '@/navigation/student-feedback';
import { Modal } from '@/navigation/student-visibility';

// Only the dialog that started a write may act on its result.
export function useSecuritySubmission(close: () => void) {
  const feedback = useStudentFeedback();
  const login = useSessionStore(s => s.user);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => () => { pending.current = false; }, []);
  async function run(write: () => Promise<void>, success: () => void, failure: (error: unknown) => void) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    let finish = success;
    try { await write(); }
    catch (error) { finish = () => failure(error); }
    if (!pending.current) return;
    pending.current = false;
    setBusy(false);
    finish();
  }
  function recover(error: unknown, failure: (error: unknown) => void, passwordless = false) {
    const stale = error instanceof ApiError && ((passwordless && error.code === 'PASSWORD_MISMATCH') || (error.status === 409 &&
      (error.code === 'PASSWORD_ALREADY_SET' || error.code === 'PHONE_ALREADY_BOUND' || error.code === 'PHONE_NOT_BOUND')));
    if (!login || !stale) {
      failure(error);
      return;
    }
    return run(async () => {
      if (!await refreshAccount(login)) throw error;
    }, () => {
      close();
      feedback.toast(t('phone.accountUpdated'), 'receipt');
    }, () => failure(error));
  }
  return { busy, run, recover };
}

export function SecurityDialog({ title, body, close, cancel, submit, action, valid, busy, children }: PropsWithChildren<{
  title: string; body?: string; close: () => void; cancel: string; submit: () => void;
  action: string; valid: boolean; busy: boolean;
}>) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const stack = fontScale > 1.25;
  const dismiss = () => { if (!busy) close(); };
  return <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
    <KeyboardAvoidingView behavior="height" style={{ flex: 1, backgroundColor: colors.numberPadScrim }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: 16, justifyContent: 'center', alignItems: 'center' }}>
        <View accessibilityViewIsModal style={{ width: '100%', maxWidth: 366, padding: 18, gap: 12, borderRadius: 24, backgroundColor: colors.surfaceCard }}>
          <Text accessibilityRole="header" style={{ ...font.body(20, 'bold'), color: colors.textPrimary }}>{title}</Text>
          {body && <Text style={{ ...font.body(15), color: colors.textSecondary }}>{body}</Text>}
          {children}
          <View style={{ flexDirection: stack ? 'column' : 'row', gap: 10, marginTop: 4 }}>
            <AppButton label={cancel} variant="secondary" disabled={busy} onPress={dismiss} style={{ flex: stack ? undefined : 1, paddingHorizontal: 8 }} />
            <AppButton label={action} loading={busy} disabled={!valid} onPress={submit} style={{ flex: stack ? undefined : 1, paddingHorizontal: 8 }} />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>;
}

export function PhoneDialog({ current, hasPassword = true, close }: {
  current?: string | null; hasPassword?: boolean; close: () => void;
}) {
  const feedback = useStudentFeedback();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const { fail, message, clearFailure: clear, taken, invalidCode, invalidCurrentCode } = useAuthFailure();
  const { busy, run, recover } = useSecuritySubmission(close);
  // No password field was shown, so another device must have set one meanwhile.
  const onFailure = (error: unknown) => recover(error, fail, !!current && !hasPassword);
  const otp = useCode();
  const old = useCode();
  const valid = isPhone(phone) && otp.code.length === 6 && !otp.sending && !old.sending &&
    (!current || (hasPassword ? isValidExistingPassword(password) : old.code.length === 6));
  function send(toOld = false) {
    clear();
    const state = toOld ? old : otp;
    void state.send(() => requestAccountSms(toOld ? 'current' : current ? 'change' : 'bind', phone), onFailure);
  }
  function submit() {
    if (!valid) return;
    clear();
    const proof = !current ? undefined : hasPassword ? { password } : { currentCode: old.code };
    return run(() => linkPhone(phone, otp.code, proof), () => {
      close();
      feedback.toast(t(current ? 'phone.changed' : 'phone.bound'), 'receipt');
    }, onFailure);
  }
  return <SecurityDialog title={t(current ? 'phone.changeTitle' : 'phone.addTitle')}
    body={current ? undefined : t('phone.addBody')} close={close} cancel={t(current ? 'phone.cancel' : 'phone.later')}
    submit={submit} action={t(current ? 'phone.change' : 'phone.add')} valid={valid} busy={busy}>
    {current && (hasPassword ?
      <GlobalAuthField label={t('phone.password')} placeholder={t('auth.loginPasswordPlaceholder')}
        secureTextEntry autoComplete="current-password" editable={!busy} value={password}
        onChangeText={value => { clear(); setPassword(value); }} /> :
      <CodeField label={t('phone.current', [maskedPhone(current)])} state={old} valid busy={busy} send={() => send(true)}
        clear={clear} error={invalidCurrentCode ? t('phone.invalidOtp') : undefined} />)}
    <PhoneField value={phone} change={value => { if (value !== phone) { otp.reset(); clear(); setPhone(value); } }}
      replacement={!!current} busy={busy} invalid={taken} />
    <PhoneNotice message={invalidCurrentCode || invalidCode ? null : message} action={taken ? 'phone.support' : undefined}
      onPress={() => { close(); router.push('/profile/feedback'); }} />
    <CodeField state={otp} valid={isPhone(phone)} busy={busy} send={() => send()} clear={clear}
      error={invalidCode ? t('phone.invalidOtp') : undefined} />
  </SecurityDialog>;
}
