import { fetchWithConsent, privacySignal } from '@/api/privacy-requests';
import { z } from 'zod';
import { isDemoMode } from '@/demo/mode';

import { getLocaleHeader } from '@/i18n';
import { DEFAULT_API_BASE_URL } from '@/config/build-track';

export { DEFAULT_API_BASE_URL } from '@/config/build-track';

export const API_BASE_URL = (
  process.env.EXPO_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL
).replace(/\/+$/, '');

const ErrorEnvelopeSchema = z.object({
  current: z.unknown().optional(),
  error: z.string(),
  reason: z.unknown().optional(),
  fields: z.array(z.string()).optional(),
  missing_fields: z.array(z.string()).optional(),
  status: z.string().optional(),
  issues: z
    .array(
      z.object({
        path: z.array(z.union([z.string(), z.number()])),
        message: z.string(),
      }),
    )
    .optional(),
});

export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;
export type ApiErrorKind = 'backend' | 'server' | 'network';

export const KNOWN_BACKEND_ERROR_CODES = [
  'SELF_WORKOUT_STALE',
  'SELF_DAY_LIMIT',
  'ACCOUNT_SUSPENDED',
  'CONTENT_BLOCKED',
  'AUTH_INVALID_CREDENTIALS',
  'INVALID_TIMEZONE',
  'AUTH_INVALID_IDENTITY_TOKEN',
  'AUTH_EMAIL_TAKEN',
  'AUTH_INVALID_RESET_CODE',
  'AUTH_INVALID_SIGNUP_CODE',
  'AUTH_REGISTRATION_DISABLED',
  'AUTH_REGISTRATION_NOT_ALLOWED',
  'AUTH_PROVIDER_NOT_CONFIGURED',
  'AUTH_PROVIDER_UNAVAILABLE',
  'AUTH_INVALID_REFRESH',
  'AUTH_INVALID_TOKEN',
  'AUTH_PHONE_TAKEN',
  'STUDENT_NOT_FOUND',
  'STUDENT_PHONE_TAKEN',
  'INVALID_OTP',
  'INVALID_CURRENT_OTP',
  'SMS_RATE_LIMITED',
  'SMS_SEND_FAILED',
  'PHONE_ALREADY_BOUND',
  'PHONE_NOT_BOUND',
  'PASSWORD_ALREADY_SET',
  'AUTHORIZATION_FORBIDDEN',
  'RATE_LIMITED',
  'AUTH_REFRESH_EXPIRED',
  'VALIDATION_ERROR',
  'VALIDATION_FAILED',
  'PLAN_NOT_FOUND',
  'PLAN_NOT_ACTIVE',
  'PLAN_DAY_REST',
  'DAY_SKIP_DISABLED',
  'DAY_COMPLETED',
  'DAY_HAS_RECORDS',
  'DAY_NOT_SKIPPABLE',
  'DAY_ALREADY_SKIPPED',
  'NOT_PLAN_STUDENT',
  'UNDO_WINDOW_PASSED',
  'NOT_LATEST_COMPLETION',
  'NO_COMPLETION_TO_UNDO',
  'WARMUP_NOT_AVAILABLE',
  'SETS_PLAN_EXERCISE_NOT_PUBLISHED',
  'SETS_PLAN_DAY_NOT_PUBLISHED',
  'SETS_ADHOC_DAY_CONFLICT',
  'SET_NOT_STUDENT_ADDED',
  'SET_HAS_ATTACHMENT',
  'SET_HAS_COACH_FEEDBACK',
  'SET_NOT_FOUND',
  'SETS_EXERCISE_NOT_FOUND',
  'FEEDBACK_NOT_FOUND',
  'UPLOADS_NOT_CONFIGURED',
  'UPLOAD_CONTENT_TYPE_MISMATCH',
  'UPLOAD_TOO_LARGE',
  'SET_LOG_NOT_FOUND',
  'UPLOAD_QUOTA_EXCEEDED',
  'UPLOAD_INVALID_STATE',
  'UPLOAD_SIZE_MISMATCH',
  'UPLOAD_INVALID_PARTS',
  'UPLOAD_SIZE_VERIFICATION_FAILED',
  'UPLOAD_ABORT_FAILED',
  'ATTACHMENT_NOT_FOUND',
  'ATTACHMENT_NOT_READY',
  'INVITE_CODE_INVALID',
  'BIND_REQUEST_ALREADY_PENDING',
  'BIND_ALREADY_BOUND',
  'NO_ACTIVE_BINDING',
  'BINDING_CHANGED',
  'CHAT_BIND_REQUIRED',
  'BIND_REQUEST_EXPIRED',
  'BIND_REQUEST_NOT_FOUND',
  'BIND_REQUEST_NOT_PENDING',
  'ONBOARDING_NOT_FOUND',
  'BODY_WEIGHT_DATE_OUT_OF_RANGE',
  'BODY_WEIGHT_NOT_FOUND',
  'ONE_RM_LOCKED',
  'ONBOARDING_INCOMPLETE',
  'PASSWORD_MISMATCH',
] as const;

export type ApiErrorCode = (typeof KNOWN_BACKEND_ERROR_CODES)[number];

const knownBackendCodes = new Set<string>(KNOWN_BACKEND_ERROR_CODES);

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly code?: ApiErrorCode;
  readonly envelope?: ErrorEnvelope;
  override readonly cause?: unknown;

  constructor(
    kind: ApiErrorKind,
    message: string,
    options: {
      status?: number;
      code?: ApiErrorCode;
      envelope?: ErrorEnvelope;
      cause?: unknown;
    } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = options.status;
    this.code = options.code;
    this.envelope = options.envelope;
    this.cause = options.cause;
  }
}

export type ApiRequestOptions<T> = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  accessToken?: string;
  schema?: z.ZodType<T>;
  signal?: AbortSignal;
};

function parseJson(text: string): unknown {
  if (!text) {
    return undefined;
  }

  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function apiRequest<T = unknown>(
  path: string,
  options: ApiRequestOptions<T> = {},
): Promise<T> {
  if (privacySignal()?.aborted) throw new ApiError('network', 'Privacy consent withdrawn');
  const headers: Record<string, string> = {
    accept: 'application/json',
    'X-MeetPR-Locale': getLocaleHeader(),
    'X-MeetPR-Caps': 'set-weight-nullable,tempo,warmup',
  };

  if (/^\/(?:plans|students\/[^/]+\/(?:plans|plan-handoff))(?:[/?]|$)/.test(path)) {
    headers['X-MeetPR-Targets'] = '3';
  }
  const multipart = options.body instanceof FormData ? options.body : undefined;
  if (options.body !== undefined && !multipart) {
    headers['content-type'] = 'application/json';
  }

  if (options.accessToken) {
    headers.authorization = `Bearer ${options.accessToken}`;
  }

  let response: Pick<Response, 'ok' | 'status' | 'text'>;
  try {
    response = isDemoMode()
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      ? await (require('@/demo/backend') as typeof import('@/demo/backend')).demoResponse(path, options)
      : await fetchWithConsent(`${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`, {
      method: options.method ?? 'GET',
      headers,
      body: multipart ?? JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (cause) {
    throw new ApiError('network', 'Network request failed', { cause });
  }

  let responseText: string;
  try {
    responseText = await response.text();
  } catch (cause) {
    throw new ApiError('network', 'Could not read the server response', {
      status: response.status,
      cause,
    });
  }

  const payload = parseJson(responseText);

  if (!response.ok) {
    const envelopeResult = ErrorEnvelopeSchema.safeParse(payload);
    if (envelopeResult.success && knownBackendCodes.has(envelopeResult.data.error)) {
      throw new ApiError('backend', envelopeResult.data.error, {
        status: response.status,
        code: envelopeResult.data.error as ApiErrorCode,
        envelope: envelopeResult.data,
      });
    }

    if (response.status >= 500) {
      throw new ApiError('server', `Server returned ${response.status}`, {
        status: response.status,
      });
    }

    throw new ApiError('network', `Unexpected HTTP response ${response.status}`, {
      status: response.status,
    });
  }

  if (!options.schema) {
    return payload as T;
  }

  const parsed = options.schema.safeParse(payload);
  if (!parsed.success) {
    throw new ApiError('network', 'Server response did not match the expected DTO', {
      status: response.status,
      cause: parsed.error,
    });
  }

  return parsed.data;
}

export function isUnauthorizedError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 401;
}

export function isAccountSuspended(error: unknown): boolean {
  return error instanceof ApiError && (
    error.code === 'ACCOUNT_SUSPENDED' ||
    (error.status === 401 && error.code === 'AUTH_INVALID_REFRESH' && error.envelope?.reason === 'ACCOUNT_SUSPENDED')
  );
}

export function isContentBlocked(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'CONTENT_BLOCKED';
}
