import * as SecureStore from 'expo-secure-store';

import { createUUID } from '@/analytics/uuid';
import { isStudentRole, UserSchema, type User } from './auth';

// Local credential generation, independent of token rotation. Never sent to the server.
const GENERATION_KEY = 'credentialGeneration';
let credentialGeneration = createUUID();
export function credentialScope() { return credentialGeneration; }

export const TOKEN_STORE_KEYS = {
  accessToken: 'accessToken',
  refreshToken: 'refreshToken',
  cachedUser: 'cachedUser',
} as const;

export async function getAccessToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_STORE_KEYS.accessToken);
}

export async function getRefreshToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_STORE_KEYS.refreshToken);
}

export async function getCachedUser(): Promise<User | null> {
  const generation = credentialGeneration;
  const rawUser = await SecureStore.getItemAsync(TOKEN_STORE_KEYS.cachedUser);
  if (!rawUser) {
    return null;
  }

  try {
    const parsed = UserSchema.safeParse(JSON.parse(rawUser));
    if (!parsed.success || !isStudentRole(parsed.data.role)) return parsed.success ? parsed.data : null;
    const restored = await Promise.resolve(SecureStore.getItemAsync(GENERATION_KEY)).catch(() => null);
    if (generation === credentialGeneration) {
      if (restored) credentialGeneration = restored;
      else await Promise.resolve(SecureStore.setItemAsync(GENERATION_KEY, generation)).catch(() => undefined);
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export async function setTokens(accessToken: string, refreshToken: string): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(TOKEN_STORE_KEYS.accessToken, accessToken),
    SecureStore.setItemAsync(TOKEN_STORE_KEYS.refreshToken, refreshToken),
  ]);
}

export function setCachedUser(user: User) {
  return SecureStore.setItemAsync(TOKEN_STORE_KEYS.cachedUser, JSON.stringify(user));
}

export async function setSession(
  accessToken: string,
  refreshToken: string,
  user: User,
): Promise<void> {
  credentialGeneration = createUUID();
  await Promise.all([
    Promise.resolve(SecureStore.setItemAsync(GENERATION_KEY, credentialGeneration)).catch(() => undefined),
    SecureStore.setItemAsync(TOKEN_STORE_KEYS.accessToken, accessToken),
    SecureStore.setItemAsync(TOKEN_STORE_KEYS.refreshToken, refreshToken),
    setCachedUser(user),
  ]);
}

export async function clearSession(): Promise<void> {
  credentialGeneration = createUUID();
  await Promise.all([
    Promise.resolve(SecureStore.deleteItemAsync(GENERATION_KEY)).catch(() => undefined),
    SecureStore.deleteItemAsync(TOKEN_STORE_KEYS.accessToken),
    SecureStore.deleteItemAsync(TOKEN_STORE_KEYS.refreshToken),
    SecureStore.deleteItemAsync(TOKEN_STORE_KEYS.cachedUser),
  ]);
}
