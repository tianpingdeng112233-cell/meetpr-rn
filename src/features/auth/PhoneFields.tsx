import { useEffect, useRef, useState } from 'react';
import { AppState, Text, View, useWindowDimensions } from 'react-native';
import { ApiError, type ApiErrorCode } from '@/api/client';
import { font, useColors } from '@/design';
import { FeedbackPressable as Pressable } from '@/design/FeedbackPressable';
import { t, type TranslationKey } from '@/i18n';
import { authTypography } from './auth-typography';
import { AuthNotice } from './AuthForm';
import { GlobalAuthField } from './GlobalAuthField';
import { isPhone, isValidEmail } from './validation';
import { globalAuthErrorMessage } from './error-copy';

// A late config response may change a pristine form. Once typing begins,
// keep the available tabs for this visit, even if the user clears the draft.
export function useDraftPhoneMode(enabled: boolean, hasInput: boolean) {
  const [pinned, setPinned] = useState<boolean>();
  if (hasInput && pinned === undefined) setPinned(enabled);
  return pinned ?? enabled;
}

export function AuthModes({ labels, second, select, busy }: {
  labels: [string, string]; second: boolean; select: (second: boolean) => void; busy: boolean;
}) {
  const colors = useColors();
  return <View style={{ flexDirection: 'row', backgroundColor: colors.bgInset, padding: 4, borderRadius: 16 }}>
    {labels.map((label, index) => {
      const selected = second === !!index;
      return <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected, disabled: busy }}
        accessibilityLabel={label} disabled={busy} onPress={() => select(!!index)}
        style={{ flex: 1, borderRadius: 12, minHeight: 44, justifyContent: 'center', backgroundColor: selected ? colors.surfaceCard : 'transparent' }}>
        <Text style={{ ...font.body(15, 'semibold'), ...authTypography(), textAlign: 'center', color: selected ? colors.goldText : colors.textTertiary }}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}

export function PhoneField({ value, change, account, login, replacement, busy, invalid }: {
  value: string; change: (value: string) => void; account?: boolean; login?: boolean;
  replacement?: boolean; busy: boolean; invalid?: boolean;
}) {
  const colors = useColors();
  const [blurred, setBlurred] = useState(false);
  return <GlobalAuthField login={login} label={t(account ? 'auth.account' : replacement ? 'phone.new' : 'phone.number')}
    placeholder={t(account ? 'auth.accountPlaceholder' : 'phone.placeholder')}
    leading={!account && <Text style={{ ...font.body(16, 'semibold'), borderRightWidth: 1, borderRightColor: colors.borderDefault, paddingRight: 10, color: colors.textSecondary }}>+86</Text>}
    keyboardType={account ? 'email-address' : 'number-pad'} autoComplete={account ? 'username' : 'tel-national'}
    autoCorrect={false} autoCapitalize="none" editable={!busy} value={value}
    onChangeText={text => change(account ? text : text.replace(/^\+86/, '').replace(/\D/g, '').slice(0, 11))}
    invalid={invalid} onBlur={() => setBlurred(true)}
    error={account && blurred && value && !isPhone(value) && !isValidEmail(value) ? t('phone.invalid') : undefined} />;
}

export function useAuthFailure() {
  const [failure, setFailure] = useState<{ message: string | null; code?: ApiErrorCode }>();
  function fail(error: unknown, mode: 'email' | 'phone' | 'register' = 'phone') {
    setFailure({
      code: error instanceof ApiError ? error.code : undefined,
      message: mode === 'email' ? globalAuthErrorMessage(error) : phoneError(error, mode === 'register'),
    });
  }
  return {
    message: failure?.message ?? null, fail, clearFailure: () => setFailure(undefined),
    invalidCode: failure?.code === 'INVALID_OTP',
    invalidCurrentCode: failure?.code === 'INVALID_CURRENT_OTP',
    missing: failure?.code === 'STUDENT_NOT_FOUND',
    taken: failure?.code === 'STUDENT_PHONE_TAKEN',
  };
}

export function phoneError(error: unknown, register = false): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'STUDENT_NOT_FOUND': return t('phone.notFound');
      case 'STUDENT_PHONE_TAKEN': return t(register ? 'phone.registered' : 'phone.taken');
      case 'INVALID_CURRENT_OTP':
      case 'INVALID_OTP': return t('phone.invalidOtp');
      case 'PASSWORD_MISMATCH': return t('student.accountSecurityViewModels.copy005');
      case 'AUTH_INVALID_CREDENTIALS': return t('phone.credentials');
      case 'PHONE_ALREADY_BOUND':
      case 'PHONE_NOT_BOUND':
      case 'PASSWORD_ALREADY_SET': return t('phone.conflict');
    }
    if (error.status === 429) return t('phone.rate');
    if (error.status === 502) return t('phone.failed');
    if (error.code?.startsWith('AUTH_')) return globalAuthErrorMessage(error) ?? t('phone.unavailable');
  }
  return t('phone.unavailable');
}

export function PhoneNotice({ message, action, onPress }: {
  message: string | null; action?: TranslationKey; onPress?: () => void;
}) {
  const colors = useColors();
  if (!message) return null;
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
    <AuthNotice message={message} />
    {action && <Pressable accessibilityRole="button" accessibilityLabel={t(action)} onPress={onPress}
      style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.goldSoft }}>
      <Text style={{ ...font.body(14, 'semibold'), color: colors.goldText }}>{t(action)}</Text>
    </Pressable>}
  </View>;
}

// A send belongs to a particular destination. Editing it invalidates even an
// in-flight response. Use elapsed time so sleep/background cannot extend a wait.
export function useCode() {
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const generation = useRef(0);
  const pending = useRef(false);
  const deadline = useRef(0);
  const cooling = remaining > 0;
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => {
    if (!cooling) return;
    const update = () => setRemaining(Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000)));
    const timer = setInterval(update, 1000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearInterval(timer); listener.remove(); };
  }, [cooling]);
  const allowResend = () => {
    deadline.current = 0;
    setRemaining(0);
  };
  const reset = () => {
    generation.current++;
    pending.current = false;
    setSending(false);
    setCode('');
    setSent(false);
    allowResend();
  };
  async function send(request: () => Promise<unknown>, failure: (error: unknown) => void) {
    if (pending.current || Date.now() < deadline.current) return;
    const current = ++generation.current;
    pending.current = true;
    setSending(true);
    try {
      await request();
      if (current !== generation.current) return;
      setSent(true);
      deadline.current = Date.now() + 60000;
      setRemaining(60);
    } catch (error) {
      if (current === generation.current) failure(error);
    } finally {
      if (current === generation.current) {
        pending.current = false;
        setSending(false);
      }
    }
  }
  return { code, setCode, sent, sending, remaining, reset, send, allowResend };
}

export function CodeField({ state, valid, busy, send, label, helper, error, clear, login, invalid }: {
  state: ReturnType<typeof useCode>; valid: boolean; busy: boolean; send: () => void;
  label?: string; helper?: string; error?: string; clear: () => void; login?: boolean; invalid?: boolean;
}) {
  const colors = useColors();
  const { fontScale, width } = useWindowDimensions();
  const { remaining, sending, sent, code, setCode } = state;
  const text = remaining ? t('auth.resendCountdown', [remaining]) : t(sent ? 'auth.resend' : 'auth.getCode');
  const waiting = remaining > 0 || sending;
  const disabled = waiting || busy || !valid;
  const stack = fontScale > 1.2 || width < 350;
  const button = <Pressable accessibilityRole="button" accessibilityLabel={text}
    accessibilityState={{ disabled, busy: sending }} disabled={disabled} onPress={send}
    feedback={waiting ? 'none' : 'standard'}
    style={{ minHeight: 44, minWidth: 44, borderRadius: 10, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: disabled ? colors.surfaceRaised : colors.goldSoft }}>
    <Text style={{ ...font.body(13), ...authTypography(), color: waiting ? colors.textTertiary : disabled ? colors.textDisabled : colors.goldText }}>{text}</Text>
  </Pressable>;
  return <View style={{ gap: 4 }}>
    <GlobalAuthField login={login} label={label ?? t('auth.signupCode')} placeholder={t('auth.codePlaceholder')} mono
      keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" value={code} editable={!busy}
      onChangeText={value => { setCode(value.replace(/\D/g, '').slice(0, 6)); clear(); }}
      invalid={invalid} error={error} helper={helper} trailing={!stack && button} />
    {stack && button}
  </View>;
}

// Transfer only between the two auth routes, without putting a phone in a URL.
let transfer: { target: 'login' | 'register'; value: string } | undefined;
export function carryPhone(target: 'login' | 'register', value: string) {
  transfer = { target, value };
}

export function usePhoneDraft(target: 'login' | 'register') {
  const draft = useState(() => transfer?.target === target ? transfer.value : '');
  useEffect(() => {
    if (transfer?.target === target) transfer = undefined;
  }, [target]);
  return draft;
}
