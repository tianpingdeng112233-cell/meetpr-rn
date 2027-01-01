import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { normalizeWirePhone, type User } from '../auth';
import { authenticatedRequest, saveAccount, useSessionStore } from '../session';

export const ChangePasswordRequestSchema = z
  .object({
    old_password: z.string(),
    new_password: z.string(),
  })
  .strict();

export type ChangePasswordRequest = z.infer<
  typeof ChangePasswordRequestSchema
>;

async function changePassword(input: ChangePasswordRequest): Promise<void> {
  const body = ChangePasswordRequestSchema.parse(input);
  await authenticatedRequest('/me/password', {
    method: 'PUT',
    body,
  });
}

async function deleteAccount(): Promise<void> {
  await authenticatedRequest('/me', { method: 'DELETE' });
}

export const accountRepository = { changePassword, deleteAccount,
  unbind: (bindingId: string) => authenticatedRequest<void>('/student/unbind', {
    method: 'POST', body: { expected_binding_id: z.string().min(1).parse(bindingId) },
  }),
};

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: accountRepository.changePassword,
    onSuccess: () => queryClient.clear(),
  });
}

export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: accountRepository.deleteAccount,
    onSuccess: () => queryClient.clear(),
  });
}

const accountSchema = z.object({
  user: z.object({ id: z.string().optional(), phone: z.string().nullable(), hasPassword: z.boolean().optional() }),
});

export async function refreshAccount(login: User) {
  const { account } = useSessionStore.getState();
  const { user } = await authenticatedRequest('/me', { schema: accountSchema });
  if ((user.id && user.id !== login.id) || user.phone === undefined) return false;
  await saveAccount(login, { phone: user.phone, hasPassword: user.hasPassword ?? true }, { account });
  return useSessionStore.getState().user === login;
}

export function requestAccountSms(purpose: 'bind' | 'change' | 'current', phone: string) {
  return authenticatedRequest('/me/phone/sms', {
    method: 'POST', body: purpose === 'current' ? { purpose } : { purpose, phone: normalizeWirePhone(phone) },
  });
}

type Proof = { password: string } | { currentCode: string };
export async function linkPhone(phone: string, code: string, proof?: Proof) {
  const login = useSessionStore.getState().user;
  if (!login) return;
  const result = await authenticatedRequest('/me/phone', {
    method: proof ? 'PUT' : 'POST', body: { phone: normalizeWirePhone(phone), code, ...proof },
    schema: z.object({ phone: z.string() }),
  });
  await saveAccount(login, { phone: result.phone });
}

export async function setFirstPassword(newPassword: string) {
  const login = useSessionStore.getState().user;
  if (!login) return;
  await authenticatedRequest('/me/password', { method: 'POST', body: { newPassword } });
  await saveAccount(login, { hasPassword: true });
}
