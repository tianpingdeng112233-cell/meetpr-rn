import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as SecureStore from 'expo-secure-store';
import { getCachedUser } from '@/api/token-store';
import { AccountSecuritySection } from '@/features/account/AccountSecuritySection';
import { Toast, dismissToast } from '@/design/Toast';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo, { NetInfoStateType } from '@react-native-community/netinfo';
import { StartupOverlayContext } from '@/navigation/startup-overlay';
import { UnboundShellContext } from '@/navigation/unbound-shell';
import Training from '@/app/(student)/training';
import { RestTimer } from '@/features/training/RestTimer';
import { updateLaunch } from '@/features/update-notes/use-update-notes';
import { AppState, Modal, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as api from '@/api/client';
import { resetSessionForTests, useSessionStore } from '@/api/session';
import { setLocaleOverride } from '@/i18n';
import { router } from 'expo-router';
import Register from '../GlobalRegisterScreen';
import Forgot from '../GlobalForgotPasswordScreen';
import Login from '../GlobalLoginScreen';
import { PhoneConfigProvider } from '../PhoneConfig';

jest.mock('@/config/build-track', () => ({ BUILD_TRACK: 'china', DEFAULT_API_BASE_URL: 'https://example.test' }));
jest.mock('expo-secure-store');
jest.mock('react-native-safe-area-context', () => (jest.requireActual('react-native-safe-area-context/jest/mock') as { default: unknown }).default);
jest.mock('react-native-compressor', () => ({}));
jest.mock('react-native-video', () => 'Video');
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true, default: jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
}));
jest.mock('@react-native-community/netinfo', () =>
  jest.requireActual('@react-native-community/netinfo/jest/netinfo-mock'));
let mockParams: { passwordReset?: string } = {};
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useIsFocused: () => true, useRouter: () => ({}), router: { push: jest.fn(), replace: jest.fn(), setParams: jest.fn() }, useLocalSearchParams: () => mockParams }));
jest.mock('../google-oauth', () => ({}));

const user = { id: '00000000-0000-4000-8000-000000000001', role: 'coached_student', created_at: '2026-09-04' };
const session = { user, access_token: 'access', refresh_token: 'refresh' };
const phone = '13800138000';
let tree: ReactTestRenderer;
const originalAppState = AppState.currentState;
const control = (label: string) => tree.root.findAll(n => n.props?.accessibilityLabel === label && n.props.onPress)[0];
const press = async (label: string) => act(async () => {
  expect(control(label).props.disabled).not.toBe(true);
  await control(label).props.onPress();
});
const field = (index: number) => tree.root.findAllByType(TextInput)[index].props;
const fill = (index: number, value: string) => act(() => field(index).onChangeText(value));
const agree = () => act(() => tree.root.findAllByProps({ accessibilityRole: 'checkbox' })[0].props.onPress());
const copy = () => tree.root.findAllByType(Text).map(node => node.props.children);
const open = async (screen: React.ReactElement) => act(async () => { tree = create(screen); });
beforeEach(async () => {
  mockParams = {};
  jest.clearAllMocks();
  updateLaunch.used = false;
  updateLaunch.suppressPlan = false;
  updateLaunch.restIntroShown = false;
  resetSessionForTests();
  const credentials = new Map<string, string>();
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async key => credentials.get(key) ?? null);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => { credentials.set(key, value); });
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async key => { credentials.delete(key); });
  setLocaleOverride('zh');
  await AsyncStorage.clear();
  jest.spyOn(api, 'apiRequest').mockResolvedValue(undefined);
});
afterEach(() => {
  act(() => tree?.unmount());
  dismissToast();
  AppState.currentState = originalAppState;
  jest.restoreAllMocks();
  jest.useRealTimers();
  setLocaleOverride(null);
});

test('B1 SMS requires consent, keeps both forms and resets the countdown on edit', async () => {
  jest.useFakeTimers();
  await open(<Login />);
  expect(field(0).keyboardType).toBe('number-pad');
  expect(field(1).autoComplete).toBe('one-time-code');
  fill(0, phone);
  fill(1, '123456');
  await press('获取验证码');
  await press('登录');
  expect(api.apiRequest).not.toHaveBeenCalled();
  agree();
  await press('获取验证码');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/student/sms', expect.objectContaining({ body: { phone: '+8613800138000', purpose: 'login' } }));
  expect(control('60 秒后重发').props.disabled).toBe(true);
  await press('密码登录');
  fill(0, 'student@example.test');
  await press('验证码登录');
  expect(field(1).value).toBe('123456');
  act(() => jest.advanceTimersByTime(60000));
  await press('重新获取');
  fill(0, '13800138001');
  expect(field(1).value).toBe('');
  expect(control('获取验证码').props.disabled).toBe(false);
  await press('密码登录');
  expect(field(0).value).toBe('student@example.test');
  await press('验证码登录');
  fill(1, '123456');
  jest.mocked(api.apiRequest).mockResolvedValueOnce(session);
  await press('登录');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/student/sms-login', expect.objectContaining({ body: { phone: '+8613800138001', code: '123456' } }));
  expect(useSessionStore.getState().user?.id).toBe(user.id);
});

test.each([{}, { studentPhoneAuth: false }])('B7 %j falls back to password and accepts legacy phones', async flag => {
  jest.mocked(api.apiRequest).mockResolvedValueOnce(flag);
  await open(<PhoneConfigProvider><Login /></PhoneConfigProvider>);
  expect(copy()).not.toContain('验证码登录');
  expect(field(0).placeholder).toBe('手机号 / 邮箱');
  fill(0, phone);
  fill(1, 'password8');
  agree();
  jest.mocked(api.apiRequest).mockResolvedValueOnce(session);
  await press('登录');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/login', expect.objectContaining({ body: { phone: '+8613800138000', password: 'password8' } }));
});

test('B1, B4 unregistered and taken numbers transfer between screens without automatic login', async () => {
  await open(<Login />);
  fill(0, phone);
  agree();
  const apiMock = jest.mocked(api.apiRequest);
  apiMock.mockRejectedValueOnce(new api.ApiError('backend', '', { status: 404, code: 'STUDENT_NOT_FOUND' }));
  await press('获取验证码');
  expect(copy()).toContain('这个手机号还没注册');
  await press('去注册');
  expect(router.push).toHaveBeenCalledWith('/register');
  act(() => tree.update(<Register />));
  expect(field(0).value).toBe(phone);
  await press('获取验证码');
  expect(apiMock).toHaveBeenCalledTimes(1);
  agree();
  apiMock.mockRejectedValueOnce(new api.ApiError('backend', '', { status: 409, code: 'STUDENT_PHONE_TAKEN' }));
  await press('获取验证码');
  expect(copy()).toContain('这个手机号已经注册过');
  await press('去登录');
  expect(router.replace).toHaveBeenCalledWith('/login');
  act(() => tree.update(<Login />));
  expect(field(0).value).toBe(phone);
  expect(field(1).value).toBe('');
  expect(useSessionStore.getState().user).toBeNull();
});

test('B1 phone signup without password, sign out and sign back in', async () => {
  await open(<Register />);
  fill(0, phone);
  agree();
  await press('获取验证码');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/student/sms', expect.objectContaining({ body: { phone: '+8613800138000', purpose: 'register' } }));
  fill(1, '123456');
  jest.mocked(api.apiRequest).mockResolvedValueOnce(session);
  await press('注册');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/student/register', expect.objectContaining({
    body: { phone: '+8613800138000', code: '123456', agreed: true, timezone: expect.any(String) },
  }));
  expect(useSessionStore.getState().user?.id).toBe(user.id);
  await act(async () => useSessionStore.getState().logout());
  act(() => tree.update(<Login />));
  fill(0, phone);
  fill(1, '123456');
  agree();
  jest.mocked(api.apiRequest).mockResolvedValueOnce(session);
  await press('登录');
  expect(useSessionStore.getState().user?.id).toBe(user.id);
});

test('B3 SMS reset uses the password field and returns to password login', async () => {
  await open(<Forgot />);
  fill(0, phone);
  await press('获取验证码');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/student/sms', expect.objectContaining({ body: { phone: '+8613800138000', purpose: 'reset' } }));
  fill(1, '123456');
  fill(2, 'password8');
  await press('重置密码');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/student/reset-password', expect.objectContaining({ body: { phone: '+8613800138000', code: '123456', password: 'password8' } }));
  expect(router.replace).toHaveBeenCalledWith({ pathname: '/login', params: { passwordReset: '1' } });
  mockParams = { passwordReset: '1' };
  act(() => tree.update(<Login />));
  expect(field(0).accessibilityLabel).toBe('账号');
  fill(0, phone);
  fill(1, 'password8');
  agree();
  jest.mocked(api.apiRequest).mockResolvedValueOnce(session);
  await press('登录');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/login', expect.objectContaining({ body: { phone: '+8613800138000', password: 'password8' } }));
  expect(useSessionStore.getState().user?.id).toBe(user.id);
});

async function settings(me: { phone: string | null; hasPassword?: boolean }) {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce({ ...session, user: { ...user, phone: null } });
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  request.mockImplementation(async path => (path === '/me' ? { user: { id: user.id, ...me } } : { studentPhoneAuth: true }) as never);
  await open(<PhoneConfigProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}>
    <AccountSecuritySection studentId={user.id} /><Toast />
  </QueryClientProvider></PhoneConfigProvider>);
  expect(request).toHaveBeenCalledWith('/me', expect.objectContaining({ accessToken: 'access' }));
  return request;
}

test.each<[api.ApiErrorCode, string]>([
  ['PHONE_ALREADY_BOUND', '绑定'],
  ['PHONE_ALREADY_BOUND', '获取验证码'],
  ['PHONE_NOT_BOUND', '更换'],
  ['PHONE_NOT_BOUND', '获取验证码'],
  ['PASSWORD_ALREADY_SET', '保存'],
  ['PASSWORD_MISMATCH', '更换'],
])('146R4 %s from %s replaces cached account and opens the updated action', async (code, action) => {
  const bind = code === 'PHONE_ALREADY_BOUND';
  const password = code === 'PASSWORD_ALREADY_SET';
  const request = await settings({ phone: bind ? null : '+8613800138000', hasPassword: false });
  await press(password ? '设置密码' : bind ? '手机号, 去绑定' : '手机号, 138****8000');
  if (password) {
    fill(0, 'password8');
    fill(1, 'password8');
  } else {
    if (!bind) fill(0, '654321');
    fill(bind ? 0 : 1, '13800138001');
    fill(bind ? 1 : 2, '123456');
  }
  const mismatch = code === 'PASSWORD_MISMATCH';
  const updated = { phone: bind || password || mismatch ? '+8613800138002' : null, hasPassword: true };
  request.mockRejectedValueOnce(new api.ApiError('backend', '', { status: mismatch ? 403 : 409, code }))
    .mockResolvedValueOnce({ user: { id: user.id, ...updated } });
  await press(action);
  expect(request.mock.calls.filter(([path]) => path === '/me')).toHaveLength(2);
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(copy()).toContain('账号信息已更新');
  expect(await getCachedUser()).toMatchObject(updated);
  expect(copy()).toContain('改密码');
  await press(password ? '改密码' : bind || mismatch ? '手机号, 138****8002' : '手机号, 去绑定');
  if (password) expect(tree.root.findAllByType(TextInput)).toHaveLength(3);
  else expect(field(0).accessibilityLabel).toBe(bind || mismatch ? '登录密码' : '手机号');
});

test('a saved change stays a success when the local cache write fails', async () => {
  const request = await settings({ phone: '+8613800138000', hasPassword: false });
  await press('设置密码');
  fill(0, 'password8');
  fill(1, 'password8');
  request.mockResolvedValueOnce(undefined);
  jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('disk full'));
  await press('保存');
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(copy()).toContain('改密码');
});

test('a late reset reply leaves the page opened afterwards alone', async () => {
  let reply = (): void => undefined;
  jest.mocked(api.apiRequest).mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => new Promise<never>(resolve => { reply = () => resolve(undefined as never); }));
  await open(<Forgot />);
  fill(0, phone);
  await press('获取验证码');
  fill(1, '123456');
  fill(2, 'password8');
  await press('重置密码');
  await act(async () => { tree.unmount(); });
  await act(async () => { reply(); });
  expect(router.replace).not.toHaveBeenCalled();
});

test('146R4 an automatic binding conflict closes with a receipt after the account refresh', async () => {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  request.mockImplementation(async path => (path === '/me' ? { user: { phone: null } } : { studentPhoneAuth: true }) as never);
  await open(<>{training()}<Toast /></>);
  expect(copy()).toContain('绑定手机号');
  fill(0, phone);
  request.mockRejectedValueOnce(new api.ApiError('backend', '', { status: 409, code: 'PHONE_ALREADY_BOUND' }))
    .mockResolvedValueOnce({ user: { phone: '+8613800138001' } });
  await press('获取验证码');
  expect(copy()).not.toContain('绑定手机号');
  expect(copy()).toContain('账号信息已更新');
  expect(await getCachedUser()).toMatchObject({ phone: '+8613800138001', hasPassword: true });
});

test('146R4 a failed conflict refresh preserves cached data and never announces success', async () => {
  const request = await settings({ phone: null });
  await press('手机号, 去绑定');
  fill(0, phone);
  request.mockRejectedValueOnce(new api.ApiError('backend', '', { status: 409, code: 'PHONE_ALREADY_BOUND' }))
    .mockRejectedValueOnce(new api.ApiError('network', 'offline'));
  await press('获取验证码');
  expect(copy()).not.toContain('账号信息已更新');
  expect(copy()).toContain('账号信息已变化，请重新登录');
  expect((await getCachedUser())?.phone).toBeNull();
  await press('下次再说');
});

test('B8 /me wins over login, old code and new code are independent, setting a password persists', async () => {
  const request = await settings({ phone: '+8613800138000', hasPassword: false });
  await press('手机号, 138****8000');
  await press('获取验证码');
  expect(request).toHaveBeenCalledWith('/me/phone/sms', expect.objectContaining({ body: { purpose: 'current' } }));
  fill(0, '654321');
  fill(1, '13800138001');
  await press('获取验证码');
  expect(request).toHaveBeenCalledWith('/me/phone/sms', expect.objectContaining({ body: { phone: '+8613800138001', purpose: 'change' } }));
  fill(2, '123456');
  request.mockResolvedValueOnce({ phone: '+8613800138001' });
  await press('更换');
  expect(request).toHaveBeenCalledWith('/me/phone', expect.objectContaining({ method: 'PUT', body: {
    phone: '+8613800138001', code: '123456', currentCode: '654321',
  } }));
  expect(copy()).toContain('138****8001');
  await press('设置密码');
  fill(0, 'password8');
  fill(1, 'password8');
  await press('保存');
  expect(request).toHaveBeenCalledWith('/me/password', expect.objectContaining({ method: 'POST', body: { newPassword: 'password8' } }));
  expect(await getCachedUser()).toMatchObject({ phone: '+8613800138001', hasPassword: true });
  expect(useSessionStore.getState().status).toBe('authenticated');
});

test('B5, B8 bind and change with password when old /me omits hasPassword', async () => {
  const request = await settings({ phone: null });
  await press('手机号, 去绑定');
  fill(0, phone);
  await press('获取验证码');
  expect(request).toHaveBeenCalledWith('/me/phone/sms', expect.objectContaining({ body: { purpose: 'bind', phone: '+8613800138000' } }));
  fill(1, '123456');
  request.mockResolvedValueOnce({ phone: '+8613800138000' });
  await press('绑定');
  expect(request).toHaveBeenCalledWith('/me/phone', expect.objectContaining({ method: 'POST', body: { phone: '+8613800138000', code: '123456' } }));
  expect(await getCachedUser()).toMatchObject({ phone: '+8613800138000', hasPassword: true });
  await press('手机号, 138****8000');
  fill(0, 'password8');
  fill(1, '13800138001');
  fill(2, '123456');
  request.mockResolvedValueOnce({ phone: '+8613800138001' });
  await press('更换');
  expect(request).toHaveBeenCalledWith('/me/phone', expect.objectContaining({ method: 'PUT', body: {
    phone: '+8613800138001', code: '123456', password: 'password8',
  } }));
});

function training() {
  return <PhoneConfigProvider>
    <UnboundShellContext.Provider value={{ pending: null, openDetails: jest.fn() }}>
      <Training />
    </UnboundShellContext.Provider>
  </PhoneConfigProvider>;
}

test.each(['automatic', 'manual'])('B5 only automatic rest settings defer phone binding for this launch (%s)', async mode => {
  AppState.currentState = 'active';
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  request.mockImplementation(async path => (path === '/me' ? { user: { phone: null } } : { studentPhoneAuth: true }) as never);
  if (mode === 'manual') await AsyncStorage.setItem('meetpr.rest-ring.intro.v1.' + user.id, '{"settingsSeen":true}');
  await open(<RestTimer studentId={user.id} visible accessory={false} />);
  if (mode === 'manual') await act(async () => tree.root.findAll(n => n.props.testID === 'rest-ring' && n.props.onPress)[0].props.onPress());
  await act(async () => tree.root.findByType(Modal).props.onShow());
  await act(async () => tree.root.findByType(Modal).props.onRequestClose());
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(updateLaunch.used).toBe(false);
  expect(updateLaunch.suppressPlan).toBe(false);
  await act(async () => tree.update(training()));
  expect(copy().includes('绑定手机号')).toBe(mode === 'manual');
});

test('B5 password login offers linking once on the training preview, dismiss survives foreground and remount', async () => {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  request.mockImplementation(async path => (path === '/me' ? { user: { phone: null } } : { studentPhoneAuth: true }) as never);
  const listeners = jest.spyOn(AppState, 'addEventListener');
  await open(training());
  expect(copy()).toContain('绑定手机号');
  await press('下次再说');
  act(() => {
    for (const [key, listener] of listeners.mock.calls) if (key === 'change') {
      listener('background');
      listener('active');
    }
  });
  expect(copy()).not.toContain('绑定手机号');
  act(() => tree.unmount());
  await open(training());
  expect(copy()).not.toContain('绑定手机号');
  expect(useSessionStore.getState().status).toBe('authenticated');
});

test.each(['existing', 'offline', 'missing', 'disabled', 'registered', 'used'])('B5 no prompt when %s', async scenario => {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  const credentials = { email: 'student@example.test', password: 'password8' };
  if (scenario === 'registered') await useSessionStore.getState().registerWithEmail({ ...credentials, code: '123456' });
  else await useSessionStore.getState().loginWithEmail(credentials);
  updateLaunch.used = scenario === 'used';
  request.mockImplementation(async path => {
    if (path === '/app/config') return { studentPhoneAuth: scenario !== 'disabled' } as never;
    if (scenario === 'offline') throw new api.ApiError('network', 'offline');
    return { user: scenario === 'missing' ? {} : { phone: scenario === 'existing' ? '+8613800138000' : null } } as never;
  });
  await open(training());
  expect(copy()).not.toContain('绑定手机号');
  expect(useSessionStore.getState().status).toBe('authenticated');
});

test('B2 signup and recovery by email still use email code paths', async () => {
  const email = 'student@example.test';
  await open(<Register />);
  await press('邮箱注册');
  fill(0, email);
  await press('获取验证码');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/email/register/code', expect.objectContaining({ body: { email } }));
  fill(1, '123456');
  fill(2, 'password8');
  fill(3, 'password8');
  agree();
  jest.mocked(api.apiRequest).mockResolvedValueOnce(session);
  await press('注册');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/email/register', expect.objectContaining({
    body: { email, code: '123456', password: 'password8', role: 'coached_student', timezone: expect.any(String) },
  }));
  await act(async () => useSessionStore.getState().logout());
  act(() => tree.update(<Forgot />));
  fill(0, email);
  await press('获取验证码');
  expect(copy()).toContain('如果这个邮箱注册过，验证码已经发出。');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/email/forgot', expect.objectContaining({ body: { email } }));
  act(() => tree.update(<Login />));
  await press('密码登录');
  fill(0, email);
  fill(1, 'password8');
  agree();
  jest.mocked(api.apiRequest).mockResolvedValueOnce(session);
  await press('登录');
  expect(api.apiRequest).toHaveBeenCalledWith('/auth/email/login', expect.objectContaining({ body: { email, password: 'password8' } }));
});

test('B7 the last explicit value survives missing fields and outages, a fresh outage defaults on', async () => {
  for (const [flag, expected] of [[null, true], [false, false], [null, false], [undefined, false], [true, true], [undefined, true]] as const) {
    const request = jest.mocked(api.apiRequest);
    if (flag === null) request.mockRejectedValueOnce(new api.ApiError('network', 'offline'));
    else request.mockResolvedValueOnce({ studentPhoneAuth: flag });
    await open(<PhoneConfigProvider><Register /></PhoneConfigProvider>);
    expect(!!control('手机号注册')).toBe(expected);
    act(() => tree.unmount());
  }
});

test.each<[number, api.ApiErrorCode, string]>([
  [422, 'INVALID_OTP', '验证码不对或已过期'],
  [429, 'SMS_RATE_LIMITED', '发送太频繁，请稍后再试'],
  [502, 'SMS_SEND_FAILED', '短信没发出去，请稍后再试'],
])('B8 %s announces the failure inline', async (status, code, message) => {
  await open(<Login />);
  fill(0, phone);
  agree();
  fill(1, '123456');
  jest.mocked(api.apiRequest).mockRejectedValueOnce(new api.ApiError('backend', '', { status, code }));
  await press(status === 422 ? '登录' : '获取验证码');
  expect(tree.root.findAllByType(Text).find(n => n.props.children === message)?.props.accessibilityRole).toBe('alert');
});

test('B8 a failed /me never offers a speculative link or change based on /auth', async () => {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  request.mockImplementation(async path => {
    if (path === '/me') throw new api.ApiError('network', 'offline');
    return { studentPhoneAuth: true } as never;
  });
  await open(<PhoneConfigProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}>
    <AccountSecuritySection studentId={user.id} />
  </QueryClientProvider></PhoneConfigProvider>);
  expect(copy()).not.toContain('手机号');
});

test('146R4 B7 a late switch-off keeps SMS signup and manual switching never transfers its code or cooldown', async () => {
  jest.useFakeTimers();
  let disable!: () => void;
  jest.mocked(api.apiRequest).mockReturnValueOnce(new Promise(resolve => {
    disable = () => resolve({ studentPhoneAuth: false });
  }));
  await open(<PhoneConfigProvider><Register /></PhoneConfigProvider>);
  fill(0, phone);
  agree();
  await press('获取验证码');
  fill(1, '123456');
  await act(async () => disable());
  expect(field(0).value).toBe(phone);
  expect(field(1).value).toBe('123456');
  expect(control('60 秒后重发')).toBeDefined();
  await press('邮箱注册');
  expect(field(0).accessibilityLabel).toBe('邮箱');
  expect(field(1).value).toBe('');
  expect(control('获取验证码')).toBeDefined();
});

test.each<['login' | 'register', boolean, 'draft' | 'cleared' | 'empty']>([
  ['login', true, 'draft'], ['login', false, 'draft'], ['register', true, 'draft'], ['register', false, 'draft'],
  ['login', true, 'cleared'], ['register', false, 'cleared'],
  ['login', true, 'empty'], ['login', false, 'empty'], ['register', true, 'empty'], ['register', false, 'empty'],
])('146R4 %s starting with phone %s responds to late config for %s', async (screen, enabled, edit) => {
  await AsyncStorage.setItem('meetpr.studentPhoneAuth', String(enabled));
  let change!: () => void;
  jest.mocked(api.apiRequest).mockReturnValueOnce(new Promise(resolve => {
    change = () => resolve({ studentPhoneAuth: !enabled });
  }));
  await open(<PhoneConfigProvider />);
  const login = screen === 'login';
  act(() => tree.update(<PhoneConfigProvider>{login ? <Login /> : <Register />}</PhoneConfigProvider>));
  const label = (sms: boolean) => sms ? '手机号' : login ? '账号' : '邮箱';
  expect(field(0).accessibilityLabel).toBe(label(enabled));
  const index = !enabled && !login ? 3 : 1;
  const value = enabled ? '123' : 'partial';
  if (edit !== 'empty') fill(index, value);
  if (edit === 'cleared') fill(index, '');
  await act(async () => change());
  expect(field(0).accessibilityLabel).toBe(label(edit === 'empty' ? !enabled : enabled));
  if (edit === 'draft') expect(field(index).value).toBe(value);
});

test('B5 losing connectivity while covered prevents a delayed prompt', async () => {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  request.mockImplementation(async path => (path === '/me' ? { user: { phone: null } } : { studentPhoneAuth: true }) as never);
  const layout = (covered: boolean) => <StartupOverlayContext.Provider value={covered}>{training()}</StartupOverlayContext.Provider>;
  await open(layout(true));
  expect(copy()).not.toContain('绑定手机号');
  const listener = jest.mocked(NetInfo.addEventListener).mock.calls.at(-1)![0];
  act(() => listener({ type: NetInfoStateType.none, isConnected: false, isInternetReachable: false, details: null }));
  act(() => tree.update(layout(false)));
  expect(copy()).not.toContain('绑定手机号');
});

test('B5 taken phone offers feedback without changing accounts', async () => {
  const request = await settings({ phone: null });
  await press('手机号, 去绑定');
  fill(0, phone);
  request.mockRejectedValueOnce(new api.ApiError('backend', '', { status: 409, code: 'STUDENT_PHONE_TAKEN' }));
  await press('获取验证码');
  expect(copy()).toContain('这个手机号已有账号');
  expect(request.mock.calls.filter(([path]) => path === '/me')).toHaveLength(1);
  await press('联系客服');
  expect(router.push).toHaveBeenCalledWith('/profile/feedback');
  expect((await getCachedUser())?.phone).toBeNull();
});

test('B5 a bound student without a published plan can still link after the update check', async () => {
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  request.mockImplementation(async path => {
    if (path === '/me') return { user: { phone: null } } as never;
    if (path === '/app/config') return { studentPhoneAuth: true } as never;
    if (path === '/me/intros') return { seen: ['student_update_1'] } as never;
    if (path === '/bind-requests/mine') return { bind_request: {
      id: '00000000-0000-4000-8000-000000000002', student_id: user.id, status: 'accepted',
    } } as never;
    if (path.endsWith('/plan-handoff')) return { current_plan_id: null, plans: [] } as never;
    if (path.includes('/sets')) return { logs: [] } as never;
    if (path === '/exercises') return { exercises: [] } as never;
    if (path.endsWith('/onboarding')) return null as never;
    throw new api.ApiError('network', 'unavailable');
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  await open(<PhoneConfigProvider><QueryClientProvider client={client}><Training /></QueryClientProvider></PhoneConfigProvider>);
  for (let tick = 0; tick < 8 && !control('下次再说'); tick++) {
    await act(async () => jest.advanceTimersToNextTimerAsync());
  }
  expect(copy()).toContain('绑定手机号');
  await press('下次再说');
  act(() => tree.unmount());
  client.clear();
});

test.each(['network', 'foreground', 'overlap'])('146R3 retry missing /me on %s once without opening phone binding', async trigger => {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  resetSessionForTests();
  request.mockRejectedValueOnce(new api.ApiError('network', 'offline'));
  await useSessionStore.getState().bootstrap();
  expect(useSessionStore.getState().status).toBe('authenticated');
  let reads = 0;
  let failOfflineRead!: () => void;
  request.mockImplementation(async path => {
    if (path !== '/me') return { studentPhoneAuth: true } as never;
    if (++reads === 1) throw new api.ApiError('network', 'offline');
    if (trigger === 'overlap' && reads === 2) {
      await new Promise<void>(resolve => { failOfflineRead = resolve; });
      throw new api.ApiError('network', 'offline');
    }
    return { user: { phone: null, hasPassword: false } } as never;
  });
  const listeners = jest.spyOn(AppState, 'addEventListener');
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  await open(<PhoneConfigProvider>
    <QueryClientProvider client={client}><AccountSecuritySection studentId={user.id} /></QueryClientProvider>
    <UnboundShellContext.Provider value={{ pending: null, openDetails: jest.fn() }}><Training /></UnboundShellContext.Provider>
  </PhoneConfigProvider>);
  expect(reads).toBe(1);
  expect(copy()).not.toContain('去绑定');
  const network = jest.mocked(NetInfo.addEventListener).mock.calls.at(-1)![0];
  const reconnect = () => act(async () => {
    network({ type: NetInfoStateType.none, isConnected: false, isInternetReachable: false, details: null });
    network({ type: NetInfoStateType.other, isConnected: true, isInternetReachable: true, details: { isConnectionExpensive: false } });
  });
  const resume = () => act(async () => {
    for (const [event, listener] of listeners.mock.calls) if (event === 'change') {
      listener('background');
      listener('active');
    }
  });
  await (trigger === 'network' ? reconnect() : resume());
  expect(reads).toBe(2);
  if (trigger === 'overlap') {
    await reconnect();
    expect(reads).toBe(2);
    await act(async () => failOfflineRead());
    expect(reads).toBe(3);
  }
  expect(copy()).toEqual(expect.arrayContaining(['去绑定', '设置密码']));
  expect(copy()).not.toContain('绑定手机号');
  await resume();
  await reconnect();
  expect(reads).toBe(trigger === 'overlap' ? 3 : 2);
  expect(copy()).not.toContain('绑定手机号');
});

test('146R3 launch budget survives session restoration but resets on the next successful login', async () => {
  const request = jest.mocked(api.apiRequest);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().loginWithEmail({ email: 'student@example.test', password: 'password8' });
  resetSessionForTests();
  const spent = { used: true, suppressPlan: true, restIntroShown: true };
  Object.assign(updateLaunch, spent);
  request.mockResolvedValueOnce(session);
  await useSessionStore.getState().bootstrap();
  expect(useSessionStore.getState().status).toBe('authenticated');
  expect(updateLaunch).toMatchObject(spent);
  await useSessionStore.getState().logout();
  request.mockRejectedValueOnce(new api.ApiError('network', 'offline'));
  await expect(useSessionStore.getState().loginWithCode({ phone, code: '123456' })).rejects.toThrow();
  expect(updateLaunch).toMatchObject(spent);
  request.mockResolvedValueOnce({ ...session, user: { ...user, id: '00000000-0000-4000-8000-000000000002' } });
  await useSessionStore.getState().loginWithEmail({ email: 'another@example.test', password: 'password8' });
  expect(updateLaunch).toMatchObject({ used: false, suppressPlan: false, restIntroShown: false });
  request.mockImplementation(async path => (path === '/me' ? { user: { phone: null } } : { studentPhoneAuth: true }) as never);
  await open(training());
  expect(copy()).toContain('绑定手机号');
});

test.each(['绑定', '更换', '保存'])('146R3 security dialog blocks dismiss until %s settles', async action => {
  const request = await settings({ phone: action === '绑定' ? null : '+8613800138000', hasPassword: action !== '保存' });
  const cancel = action === '绑定' ? '下次再说' : '取消';
  await press(action === '保存' ? '设置密码' : action === '绑定' ? '手机号, 去绑定' : '手机号, 138****8000');
  if (action === '保存') {
    fill(0, 'password8');
    fill(1, 'password8');
  } else {
    if (action === '更换') fill(0, 'password8');
    fill(action === '更换' ? 1 : 0, '13800138001');
    fill(action === '更换' ? 2 : 1, '123456');
  }
  let reject!: (error: Error) => void;
  request.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  await act(async () => { void control(action).props.onPress(); });
  expect(control(cancel).props.disabled).toBe(true);
  act(() => tree.root.findByType(Modal).props.onRequestClose());
  expect(control(cancel)).toBeDefined();
  await act(async () => reject(new api.ApiError('network', 'offline')));
  await press(cancel);
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
});

test('146R3 stale security dialog response cannot dismiss a different action', async () => {
  const request = await settings({ phone: null });
  await press('手机号, 去绑定');
  fill(0, phone);
  fill(1, '123456');
  let complete!: () => void;
  request.mockReturnValueOnce(new Promise(resolve => { complete = () => resolve({ phone: '+8613800138000' }); }));
  await act(async () => { void control('绑定').props.onPress(); });
  // Simulate a different action replacing the first modal while its request is pending.
  await press('改密码');
  expect(tree.root.findAllByType(Modal)).toHaveLength(1);
  await act(async () => complete());
  expect(tree.root.findAllByType(Modal)).toHaveLength(1);
});

test.each(['INVALID_CURRENT_OTP', 'INVALID_OTP'] as const)('146R3 %s only marks the corresponding OTP during a phone change', async code => {
  const request = await settings({ phone: '+8613800138000', hasPassword: false });
  await press('手机号, 138****8000');
  fill(0, '123456');
  fill(1, '13800138001');
  fill(2, '654321');
  const colors = () => [0, 1, 2].map(index => tree.root.findAllByType(Text)
    .find(n => n.props.children === field(index).accessibilityLabel)!.props.style.color);
  const initial = colors();
  request.mockRejectedValueOnce(new api.ApiError('backend', '', { status: 422, code }));
  await press('更换');
  expect(copy().filter(value => value === '验证码不对或已过期')).toHaveLength(1);
  expect(colors().map((color, i) => color !== initial[i])).toEqual([code === 'INVALID_CURRENT_OTP', false, code === 'INVALID_OTP']);
});

test.each([true, false])('146R3 recovery keeps its initial mode (phone enabled %s) and draft despite late config', async enabled => {
  await AsyncStorage.setItem('meetpr.studentPhoneAuth', String(enabled));
  let change!: () => void;
  jest.mocked(api.apiRequest).mockReturnValueOnce(new Promise(resolve => {
    change = () => resolve({ studentPhoneAuth: !enabled });
  }));
  await open(<PhoneConfigProvider />);
  act(() => tree.update(<PhoneConfigProvider><Forgot /></PhoneConfigProvider>));
  const identity = enabled ? phone : 'student@example.test';
  fill(0, identity);
  if (enabled) fill(1, '123456');
  await act(async () => change());
  expect(field(0).value).toBe(identity);
  expect(field(0).accessibilityLabel).toBe(enabled ? '账号' : '邮箱');
  if (enabled) expect(field(1).value).toBe('123456');
});

test.each(['登录', '更换', '保存'])('146R3 legacy password length for %s respects UTF-8 and keeps new passwords stricter', async action => {
  const login = action === '登录';
  const change = action === '更换';
  if (login) {
    await open(<Login />);
    await press('密码登录');
    fill(0, phone);
    agree();
  } else {
    await settings({ phone: '+8613800138000', hasPassword: change });
    await press(change ? '手机号, 138****8000' : '设置密码');
    if (change) {
      fill(1, '13800138001');
      fill(2, '123456');
    }
  }
  const password = (value: string) => {
    fill(login ? 1 : 0, value);
    if (!login && !change) fill(1, value);
    return control(action).props.disabled;
  };
  expect(password('😀'.repeat(18) + 'a')).toBe(true);
  expect(password('😀'.repeat(18))).toBe(false);
  expect(password('😀😀😀a')).toBe(true);
  expect(password('😀😀😀😀')).toBe(action === '保存');
  if (login) expect(field(1).accessibilityHint).toBeUndefined();
});
