import { COACH_APP_ENABLED } from '@/config/coach-app';
import { z } from 'zod';

import { apiRequest } from './client';

// Tolerates the same wire variants as the iOS codec: full ISO8601 with or
// without fractional seconds, plus bare YYYY-MM-DD (UTC day-start).
const Iso8601DateTimeSchema = z.string().regex(
  /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/,
  'Expected an ISO8601 date-time or date',
);

export function isStudentRole(role: string | undefined): boolean {
  return role === 'coached_student' || role === 'self_train_student';
}

export function canUseCoachApp(role: string | undefined): boolean {
  return COACH_APP_ENABLED && role === 'coach';
}

// The backend responds in camelCase while requests are accepted in snake_case;
// iOS's convertFromSnakeCase decoder tolerates both, so we must too.
function tolerateCamelCase(aliases: Record<string, string>) {
  return (value: unknown): unknown => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return value;
    }
    const record = { ...(value as Record<string, unknown>) };
    for (const [snake, camel] of Object.entries(aliases)) {
      if (record[snake] === undefined && record[camel] !== undefined) {
        record[snake] = record[camel];
      }
    }
    return record;
  };
}

export const UserSchema = z.preprocess(
  tolerateCamelCase({ created_at: 'createdAt' }),
  z.object({
    id: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    phone: z.string().nullable().default(null),
    hasPassword: z.boolean().optional(),
    email: z.string().nullable().optional(),
    name: z.string().nullish(),
    // Preserve future server roles so session admission can reject and revoke them.
    role: z.string().min(1),
    created_at: Iso8601DateTimeSchema,
  }),
);

export const LoginRequestSchema = z.object({
  phone: z.string(),
  password: z.string(),
});

export const RefreshRequestSchema = z.object({
  refresh_token: z.string(),
});

export const AuthResponseSchema = z.preprocess(
  tolerateCamelCase({ access_token: 'accessToken', refresh_token: 'refreshToken' }),
  z.object({
    user: UserSchema,
    access_token: z.string(),
    refresh_token: z.string(),
  }),
);

export const RefreshResponseSchema = z.preprocess(
  tolerateCamelCase({ access_token: 'accessToken', refresh_token: 'refreshToken' }),
  z.object({
    access_token: z.string(),
    refresh_token: z.string(),
  }),
);

export type User = z.infer<typeof UserSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
export type RefreshResponse = z.infer<typeof RefreshResponseSchema>;

// Wire DTO convention: Decimal-valued fields in later domain DTOs are strings,
// never JavaScript numbers, so weights and other precision values are not rounded.

export function normalizeWirePhone(phone: string): string {
  return phone.startsWith('+') ? phone : `+86${phone}`;
}

export async function loginRequest(
  input: LoginRequest,
  signal?: AbortSignal,
): Promise<AuthResponse> {
  const body = LoginRequestSchema.parse({
    ...input,
    phone: normalizeWirePhone(input.phone),
  });

  return apiRequest('/auth/login', {
    method: 'POST',
    body,
    schema: AuthResponseSchema,
    signal,
  });
}

export async function refreshRequest(
  refreshToken: string,
  signal?: AbortSignal,
): Promise<RefreshResponse> {
  const body = RefreshRequestSchema.parse({ refresh_token: refreshToken });

  return apiRequest('/auth/refresh', {
    method: 'POST',
    body,
    schema: RefreshResponseSchema,
    signal,
  });
}

export type EmailCredentials = { email: string; password: string };
export type EmailRegistration = EmailCredentials & { timezone: string; code?: string };
export type GoogleSignIn = { idToken: string; nonce?: string; timezone: string };

export function fetchAuthChallenge() {
  return apiRequest('/auth/challenge', {
    method: 'POST',
    schema: z.object({ nonce: z.string(), expiresAt: Iso8601DateTimeSchema }),
  });
}

export function googleSignIn({ idToken, nonce, timezone }: GoogleSignIn): Promise<AuthResponse> {
  return apiRequest('/auth/google', {
    method: 'POST', body: { idToken, nonce, role: 'coached_student', timezone }, schema: AuthResponseSchema,
  });
}

export function emailRegister({ email, password, timezone, code }: EmailRegistration): Promise<AuthResponse> {
  return apiRequest('/auth/email/register', {
    method: 'POST', body: { email: email.trim(), password, role: 'coached_student', timezone, ...(code ? { code } : {}) }, schema: AuthResponseSchema,
  });
}

export function emailLogin({ email, password }: EmailCredentials): Promise<AuthResponse> {
  return apiRequest('/auth/email/login', {
    method: 'POST', body: { email: email.trim(), password }, schema: AuthResponseSchema,
  });
}

export async function requestPasswordReset({ email }: { email: string }): Promise<void> {
  await apiRequest('/auth/email/forgot', { method: 'POST', body: { email: email.trim() } });
}

export async function resetPassword({ email, code, newPassword }: { email: string; code: string; newPassword: string }): Promise<void> {
  await apiRequest('/auth/email/reset', { method: 'POST', body: { email: email.trim(), code, newPassword } });
}

export async function requestSignupCode({ email }: { email: string }): Promise<void> {
  await apiRequest('/auth/email/register/code', { method: 'POST', body: { email: email.trim() } });
}

export type PhoneCode = { phone: string; code: string };

export function requestStudentSms(phone: string, purpose: 'login' | 'register' | 'reset') {
  return apiRequest('/auth/student/sms', {
    method: 'POST', body: { phone: normalizeWirePhone(phone.trim()), purpose },
  });
}

export function smsLogin({ phone, code }: PhoneCode) {
  return apiRequest('/auth/student/sms-login', {
    method: 'POST', body: { phone: normalizeWirePhone(phone), code }, schema: AuthResponseSchema,
  });
}

export function phoneRegister({ phone, code }: PhoneCode, timezone: string) {
  return apiRequest('/auth/student/register', {
    method: 'POST', body: { phone: normalizeWirePhone(phone), code, agreed: true, timezone }, schema: AuthResponseSchema,
  });
}

export function phoneReset({ phone, code, password }: PhoneCode & { password: string }) {
  return apiRequest('/auth/student/reset-password', {
    method: 'POST', body: { phone: normalizeWirePhone(phone.trim()), code, password },
  });
}
