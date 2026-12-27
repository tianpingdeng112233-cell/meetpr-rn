import { useSessionStore } from '@/api/session';
import type { SelfStore } from '@/features/self-train/store';

// Changing mode unmounts the originating listener. Check the account again after the stack updates.
export async function openStudentNotification(self: SelfStore | null, owner: string, navigate: () => void) {
  if (self && (self.snapshot().mode === 'self' || self.snapshot().choice)) {
    await self.choose('coached');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    if (self.snapshot().mode !== 'coached' || self.snapshot().choice) return false;
  }
  const { status, user } = useSessionStore.getState();
  if (status !== 'authenticated' || user?.id !== owner) return false;
  navigate();
  return true;
}
